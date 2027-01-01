// Error/edge branches of extension/audio.js capture() and the PCM worklet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { capture } from '../audio.js';
import { Framer } from '../frames.js';

const ext = resolve(import.meta.dirname, '..');

function setup(overrides = {}) {
  const events = [];
  const track = new EventTarget();
  track.readyState = 'live';
  track.stop = () => {
    track.readyState = 'ended';
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const destination = {};
  const taps = [];
  const env = {
    chrome: {
      tabCapture: {
        getMediaStreamId: async () => ('streamId' in overrides ? overrides.streamId : 'id-1'),
      },
      runtime: { getURL: (p) => p },
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          if (overrides.getUserMedia) return overrides.getUserMedia({ track, stream });
          return stream;
        },
      },
    },
    AudioContext: class {
      destination = destination;
      state = overrides.state || 'running';
      audioWorklet = { addModule: async (p) => events.push('module:' + p) };
      createBiquadFilter() {
        return {
          type: '',
          frequency: { value: 0 },
          Q: { value: 0 },
          connect() {},
          disconnect() {
            events.push('filter:off');
          },
        };
      }
      createMediaStreamSource() {
        return { connect() {}, disconnect() {} };
      }
      async resume() {
        events.push('resume');
      }
      async close() {
        events.push('closed');
      }
    },
    AudioWorkletNode: class {
      constructor() {
        const port = { close: () => events.push('port:close') };
        this.port = port;
        if (!overrides.skipTap) taps.push(this);
      }
      connect() {}
      disconnect() {}
    },
  };
  return {
    env,
    events,
    track,
    stream,
    taps,
    calls: { frames: [] },
    args: {
      onFrame: (_pcm, _peak) => {},
    },
  };
}

test('capture rejects with TAB when the stream id is empty or missing', async () => {
  for (const streamId of ['', null, undefined]) {
    const f = setup({ streamId });
    await assert.rejects(
      capture(
        42,
        () => {},
        () => {},
        new AbortController().signal,
        f.env,
      ),
      /TAB/,
    );
  }
});

test('capture propagates getUserMedia failure and releases nothing early', async () => {
  const f = setup({
    getUserMedia: async () => {
      throw new Error('NotAllowedError');
    },
  });
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      new AbortController().signal,
      f.env,
    ),
    /NotAllowedError/,
  );
});

test('capture rejects with AUDIO when the track is not live', async () => {
  const f = setup({
    getUserMedia: ({ stream }) => {
      stream.getAudioTracks()[0].readyState = 'ended';
      return stream;
    },
  });
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      new AbortController().signal,
      f.env,
    ),
    /AUDIO/,
  );
});

test('capture refuses an already-aborted signal before touching tabCapture', async () => {
  const f = setup();
  let touched = 0;
  f.env.chrome.tabCapture.getMediaStreamId = async () => {
    touched++;
    return 'id';
  };
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      ac.signal,
      f.env,
    ),
    { name: 'AbortError' },
  );
  assert.equal(touched, 0);
});

test('suspended AudioContext is resumed and the worklet module is loaded by name', async () => {
  const f = setup({ state: 'suspended' });
  const stop = await capture(
    42,
    () => {},
    () => {},
    new AbortController().signal,
    f.env,
  );
  assert.ok(f.events.includes('resume'), 'suspended context resumes');
  assert.ok(f.events.includes('module:worklet.js'), 'worklet module path');
  stop();
  assert.deepEqual(
    f.events.filter((e) => e === 'closed'),
    ['closed'],
    'context closes once',
  );
  stop();
  assert.equal(f.events.filter((e) => e === 'closed').length, 1, 'stop is idempotent');
  assert.ok(f.events.includes('port:close'));
});

test('track ended and processor error both call onEnd; frames stop after stop()', async () => {
  const ended = [];
  let frames = 0;
  const f = setup();
  const stop = await capture(
    42,
    () => frames++,
    () => ended.push('end'),
    new AbortController().signal,
    f.env,
  );
  const tap = f.taps[0];
  tap.port.onmessage({ data: { pcm: new ArrayBuffer(3200), peak: 0.5 } });
  assert.equal(frames, 1);
  f.track.dispatchEvent(new Event('ended'));
  assert.deepEqual(ended, ['end'], 'track ended notifies onEnd');
  // The ended path now stops capture itself (stream/context released); the
  // processor-error path is covered on a fresh capture.
  assert.ok(f.events.includes('port:close'), 'track ended releases the pipeline');
  const f2 = setup();
  const ended2 = [];
  await capture(
    42,
    () => frames++,
    () => ended2.push('end'),
    new AbortController().signal,
    f2.env,
  );
  const tap2 = f2.taps[0];
  tap2.onprocessorerror();
  assert.deepEqual(ended2, ['end'], 'processor errors also notify onEnd');
  assert.ok(f2.events.includes('port:close'), 'processor error releases the pipeline');
  stop();
  assert.equal(tap.port.onmessage, null, 'port handler detached');
});

test('non-live result from getUserMedia still closes the context when later steps throw', async () => {
  const f = setup({ skipTap: true });
  f.env.AudioWorkletNode = class {
    constructor() {
      throw new Error('no worklet');
    }
  };
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      new AbortController().signal,
      f.env,
    ),
    /no worklet/,
  );
  assert.ok(f.events.includes('closed'), 'context closed on failure');
  assert.equal(f.track.readyState, 'ended', 'track stopped on failure');
});

test('worklet registers sela-pcm, ignores empty input and posts 3200-byte frames through Framer', async () => {
  const processors = {};
  const posted = [];
  class Base {
    constructor() {
      this.port = { postMessage: (msg, transfer) => posted.push({ msg, transfer }) };
    }
  }
  // The worklet is a native ES module; strip its import and inject Framer instead.
  const src = readFileSync(resolve(ext, 'worklet.js'), 'utf8')
    .replace("import { Framer } from './frames.js';", '')
    .replace('class SelaPCM', 'globalThis.SelaPCM = class SelaPCM');
  const ctx = vm.createContext({
    AudioWorkletProcessor: Base,
    registerProcessor: (name, cls) => {
      processors[name] = cls;
    },
    sampleRate: 16000,
    Framer,
    DataView,
    ArrayBuffer,
    Math,
    Uint8Array,
  });
  vm.runInContext(src, ctx);
  assert.deepEqual(Object.keys(processors), ['sela-pcm']);
  const sock = new processors['sela-pcm']();
  assert.equal(sock.process([]), true);
  assert.equal(sock.process([[]]), true);
  assert.equal(posted.length, 0, 'empty input emits nothing');
  assert.equal(sock.process([[new Float32Array(1600).fill(0.5)]]), true);
  assert.equal(posted.length, 1, '100ms of 16k mono = one 3200-byte frame');
  assert.equal(posted[0].msg.pcm.byteLength, 3200);
  assert.ok(Math.abs(posted[0].msg.peak - 0.5) < 0.01);
  assert.equal(posted[0].transfer.length, 1);
  assert.equal(posted[0].transfer[0].byteLength, 3200, 'buffer is transferred, not copied');
  sock.process([[new Float32Array(128).fill(-0.25)]]);
  assert.equal(posted.length, 1, 'partial blocks do not emit');
  for (let i = 0; i < 20; i++) sock.process([[new Float32Array(128)]]);
  assert.equal(posted.length, 2, 'the next 100ms emits the second frame');
  // Flush: a partial frame is emitted zero-padded when capture stops.
  sock.process([[new Float32Array(400).fill(0.5)]]);
  assert.equal(posted.length, 2, 'partial frame still buffered');
  sock.port.onmessage({ data: { type: 'flush' } });
  assert.equal(posted.length, 3, 'flush emits the buffered partial frame');
  assert.equal(posted[2].msg.pcm.byteLength, 3200);
  assert.ok(Math.abs(posted[2].msg.peak - 0.5) < 0.01, 'flush carries the frame peak');
  const pcm = new Int16Array(posted[2].msg.pcm);
  // Buffered before flush: the -0.25 block lands in the second full frame;
  // 1088 zero samples then 400 samples of 0.5 at indices 1088..1487; the rest
  // of the 1600-sample frame is zero padding.
  assert.equal(pcm[0], 0);
  assert.equal(pcm[1087], 0);
  assert.ok(pcm[1088] > 16000 && pcm[1487] > 16000, 'flushed frame keeps the buffered speech');
  assert.equal(pcm[1488], 0, 'the flushed frame is zero-padded');
  sock.port.onmessage({ data: { type: 'flush' } });
  assert.equal(posted.length, 3, 'an empty buffer flushes nothing');
});
