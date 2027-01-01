import { test } from 'node:test';
import assert from 'node:assert/strict';
import { room, preferences, HOSTS, TARGETS, detectLanguage, clampComment } from '../shared.js';
import { Framer } from '../frames.js';
import { capture } from '../audio.js';

test('only explicit secure TikTok LIVE rooms, even with language and query string', () => {
  assert.equal(room('https://www.tiktok.com/@mae_22/live/?_r=1'), '@mae_22');
  assert.equal(room('https://tiktok.com/id-ID/@test.hari/live#abc'), '@test.hari');
  assert.equal(room('https://www.tiktok.com/@%E5%85%94/live'), '@兔');
  for (const url of [
    'https://www.tiktok.com.evil.test/@a/live',
    'http://www.tiktok.com/@a/live',
    'https://www.tiktok.com@evil.test/@a/live',
    'https://a@tiktok.com/@b/live',
    'https://www.tiktok.com:444/@a/live',
    'https://www.tiktok.com/@me/video/939',
    'https://www.tiktok.com/live',
    'https://www.tiktok.com/@a%2Fb/live',
    'about:blank',
    undefined,
    'https://www.tiktok.com/@foo/live/bigger',
    'https://www.tiktok.com/@%ff/live',
  ]) {
    assert.equal(room(url), '', String(url));
  }
});

test('Indonesian target, optional separate host hint, no microphone or accidental channel', () => {
  const prefs = preferences({
    audio: false,
    chat: true,
    host: 'ko',
    target: '__proto__',
    token: 'TEST',
  });
  assert.equal(prefs.audio, false);
  assert.equal(prefs.chat, true);
  assert.equal(prefs.host, 'ko');
  assert.equal(prefs.target, 'id');
  assert.equal(HOSTS.ko.locale, 'ko-KR');
  assert.equal(TARGETS.id.name, 'Indonesian');
  assert.ok(!('token' in prefs));
  assert.equal(preferences(null).host, 'auto');
  assert.equal(preferences({ host: 'constructor' }).host, 'auto');
  assert.equal(preferences({ audio: false, chat: false }).audio, false);
  assert.equal(preferences({ size: '<xx>' }).size, 'medium');
  assert.deepEqual(preferences({ terms: '  Keiko, Es Krim , Keiko ,  , 🏠' }).terms, [
    'Keiko',
    'Es Krim',
  ]);
  assert.deepEqual(preferences(prefs), prefs);
});

for (const rate of [16000, 32000, 44100, 48000, 96000])
  test(`${rate} Hz Web Audio blocks make ten 100 ms PCM16LE frames in a second`, () => {
    const frames = [];
    const f = new Framer(rate, (pcm, peak) => frames.push({ pcm, peak }));
    const block = new Float32Array(rate).fill(0.25);
    for (let i = 0; i < rate; i += 128) f.push(block.subarray(i, i + 128));
    assert.equal(frames.length, 10);
    for (const { pcm, peak } of frames) {
      assert.ok(pcm instanceof ArrayBuffer);
      assert.equal(pcm.byteLength, 3200);
      assert.equal(new DataView(pcm).getInt16(0, true), 8192);
      assert.ok(Math.abs(peak - 0.25) < 0.001);
    }
    assert.notEqual(frames[0].pcm, frames[1].pcm);
  });
test('silence is preserved and PCM clips without wraparound', () => {
  const samples = new Float32Array(3200);
  samples.set([1.5, -1.5, 0, 0.5]);
  const peaks = [];
  new Framer(16000, (pcm, peak) => {
    if (!peaks.length) assert.deepEqual([...new Uint8Array(pcm, 0, 6)], [255, 127, 0, 128, 0, 0]);
    peaks.push(peak);
  }).push(samples);
  assert.deepEqual(peaks, [1, 0]);
});
function fakeAudio(mediaReady) {
  const track = new EventTarget();
  track.readyState = 'live';
  track.stop = () => {
    track.readyState = 'ended';
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const events = [];
  const destination = {};
  const env = {
    chrome: {
      tabCapture: {
        getMediaStreamId: async ({ targetTabId }) => {
          assert.equal(targetTabId, 42);
          return 'only-42';
        },
      },
      runtime: { getURL: (path) => path },
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async (request) => {
          assert.equal(request.video, false);
          assert.deepEqual(request.audio.mandatory, {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: 'only-42',
          });
          if (mediaReady) await mediaReady();
          return stream;
        },
      },
    },
    AudioContext: class {
      destination = destination;
      state = 'running';
      audioWorklet = { addModule: async (path) => assert.equal(path, 'worklet.js') };
      createBiquadFilter() {
        const f = {
          isFilter: true,
          type: '',
          frequency: { value: 0 },
          Q: { value: 0 },
          connect(out) {
            events.push(out.isFilter ? 'filter' : out === destination ? 'playback' : 'tap');
            return out;
          },
          disconnect() {},
        };
        return f;
      }
      createMediaStreamSource(input) {
        assert.equal(input, stream);
        return {
          connect(out) {
            events.push(out === destination ? 'playback' : out.isFilter ? 'filter' : 'tap');
            return out;
          },
          disconnect() {},
        };
      }
      resume() {}
      async close() {
        events.push('closed');
      }
    },
    AudioWorkletNode: class {
      port = { close() {} };
      connect() {
        return this;
      }
      disconnect() {}
    },
  };
  return { env, events, track };
}
test('tab audio is routed to speakers exactly once; shutdown is idempotent', async () => {
  const { env, events, track } = fakeAudio();
  const ac = new AbortController();
  const stop = await capture(
    42,
    () => {},
    () => {},
    ac.signal,
    env,
  );
  assert.deepEqual(
    events,
    ['playback', 'filter', 'tap'],
    'playback untouched, rumble filtered before the model',
  );
  ac.abort();
  stop();
  assert.equal(track.readyState, 'ended');
  assert.deepEqual(events, ['playback', 'filter', 'tap', 'closed']);
});
test('a 120 Hz high-pass keeps bass-heavy music away from the recognizer', async () => {
  const { env } = fakeAudio();
  const ac = new AbortController();
  let filter;
  const make = env.AudioContext.prototype.createBiquadFilter;
  env.AudioContext.prototype.createBiquadFilter = function () {
    filter = make.call(this);
    return filter;
  };
  const stop = await capture(
    42,
    () => {},
    () => {},
    ac.signal,
    env,
  );
  assert.equal(filter.type, 'highpass');
  assert.equal(filter.frequency.value, 120);
  assert.ok(filter.Q.value <= 0.8, 'gentle slope, no resonance ringing');
  stop();
});
test('Stop while media permission is settling immediately releases late tracks', async () => {
  const ac = new AbortController();
  const { env, track } = fakeAudio(() => ac.abort());
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      ac.signal,
      env,
    ),
    { name: 'AbortError' },
  );
  assert.equal(track.readyState, 'ended');
});
test('worklet failure closes media and context without muting the tab', async () => {
  const { env, events, track } = fakeAudio();
  env.AudioWorkletNode = class {
    constructor() {
      throw new Error('worklet');
    }
  };
  await assert.rejects(
    capture(
      42,
      () => {},
      () => {},
      new AbortController().signal,
      env,
    ),
    /worklet/,
  );
  assert.equal(track.readyState, 'ended');
  assert.ok(events.includes('closed'));
});

test('old preferences opt into natural words; cue controls normalize and never change source selection', () => {
  const p = preferences({ original: false, size: 'small', audio: false });
  assert.deepEqual([p.motion, p.pace, p.position], ['word', 'normal', 'auto']);
  const next = preferences({ ...p, motion: 'letter', pace: 'fast', position: 'high' });
  assert.deepEqual(
    [next.motion, next.pace, next.position, next.audio, next.original, next.size],
    ['letter', 'fast', 'high', false, false, 'small'],
  );
  assert.equal(preferences({ motion: 'instant' }).motion, 'instant');
  assert.deepEqual(preferences({ motion: '<script>', pace: 0, position: 'src' }), preferences());
});

test('detectLanguage identifies non-Latin scripts and common Latin languages without guessing neutral tokens', () => {
  assert.equal(detectLanguage('今夜まだ起きているみんなに、この曲を。'), 'ja');
  assert.equal(detectLanguage('어쿠스틱 버전 너무 좋아요!'), 'ko');
  assert.equal(detectLanguage('晚上聽這首歌剛剛好'), 'zh');
  assert.equal(detectLanguage('ชอบเรื่องนี้จัง'), 'th');
  assert.equal(detectLanguage('مرحبا بكم في البث المباشر'), 'ar');
  assert.equal(detectLanguage('Спасибо большое за песню'), 'ru');
  assert.equal(detectLanguage('यह गाना बहुत सुंदर है'), 'hi');
  assert.equal(detectLanguage('Bài hát này hay quá cảm ơn bạn'), 'vi');
  assert.equal(detectLanguage('Lagunya enak banget terima kasih kak'), 'id');
  assert.equal(detectLanguage('What is the name of this song?'), 'en');
  assert.equal(detectLanguage('123 🔥💜 @aoi.music'), '');
  assert.equal(detectLanguage('OK'), '');
});

test('clampComment trims safely within 150 graphemes without splitting combined emoji', () => {
  const base = 'A'.repeat(148) + '👨‍👩‍👧‍👦🔥';
  const clamped = clampComment(base, 150);
  const segs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(clamped)];
  assert.ok(segs.length <= 150);
  assert.ok(!clamped.includes('\uFFFD'));
  assert.equal(clampComment('  Halo   dunia\nbaru  '), 'Halo dunia baru');
});

test('detectLanguage handles accented words with Unicode word boundaries', () => {
  // ASCII \b failed on words that start/end with non-ASCII letters.
  assert.equal(detectLanguage('çok güzel bir şarkı'), 'tr');
  assert.equal(detectLanguage('esta canción es muy buena'), 'es');
  assert.equal(detectLanguage('qu\u00e9 bueno'), 'es');
  assert.equal(detectLanguage('obrigado pela música'), 'pt');
});
