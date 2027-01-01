// Edge coverage for Session/checkBridge: bridge probe outcomes, compose
// roundtrip, host-language fallback, comment language, UI language updates,
// unknown events and teardown.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Session, checkBridge } from '../session.js';
import { preferences, LOCAL_URL } from '../shared.js';

function eventTarget() {
  const listeners = new Set();
  return {
    addListener: (f) => listeners.add(f),
    removeListener: (f) => listeners.delete(f),
    fire: (...v) => listeners.forEach((f) => f(...v)),
    size: () => listeners.size,
  };
}

function setup(t, overrides = {}) {
  const tab = {
    id: 7,
    windowId: 4,
    url: 'https://www.tiktok.com/@taro/live?lang=en',
    active: true,
    ...overrides.tab,
  };
  const outputs = [],
    commands = [],
    sent = [],
    sockets = [];
  const port = {
    onDisconnect: eventTarget(),
    onMessage: eventTarget(),
    postMessage: (m) => commands.push(m),
    disconnect: () => port.onDisconnect.fire(),
  };
  const api = {
    tabs: {
      onUpdated: eventTarget(),
      onActivated: eventTarget(),
      onRemoved: eventTarget(),
      query: async () => [tab],
      connect: () => port,
    },
    sidePanel: { onClosed: eventTarget() },
    scripting: { executeScript: async () => [] },
    runtime: {},
  };
  const sock = {
    readyState: 0,
    bufferedAmount: 0,
    url: LOCAL_URL,
    send: (x) => sent.push(typeof x === 'string' ? JSON.parse(x) : x),
    close() {
      this.readyState = 3;
      this.onclose?.();
    },
    open() {
      this.readyState = 1;
      this.onopen?.();
    },
    feed(data) {
      this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
    },
  };
  const session = new Session({
    emit: (e) => outputs.push(e),
    api,
    openSocket: (url) => {
      sockets.push(url);
      return sock;
    },
    audio: async () => () => {},
  });
  t.after(() => session.stop());
  async function start(options = {}) {
    await session.start(preferences(options));
    sock.open();
    sock.feed({ type: 'ready' });
    for (let i = 0; i < 40 && !port.onMessage.size(); i++) await wait(1);
    port.onMessage.fire({ type: 'room', video: true, chat: true });
    for (let i = 0; i < 40 && !session.current?.live; i++) await wait(1);
  }
  return { outputs, commands, sent, sockets, session, port, sock, start };
}

test('checkBridge reports available only for an explicit available reply', async () => {
  const probe = (reply) => {
    const ws = {
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send() {},
      close() {},
    };
    const promise = checkBridge(() => ws);
    queueMicrotask(() => {
      if (reply === 'open-error') return ws.onerror();
      if (reply === 'open-close') return ws.onclose();
      ws.onopen();
      if (reply === 'available') ws.onmessage({ data: JSON.stringify({ type: 'available' }) });
      if (reply === 'other') ws.onmessage({ data: JSON.stringify({ type: 'busy' }) });
      if (reply === 'bad-json') ws.onmessage({ data: 'not json' });
    });
    return promise;
  };
  assert.equal(await probe('available'), true);
  assert.equal(await probe('other'), false);
  assert.equal(await probe('bad-json'), false);
  assert.equal(await probe('open-error'), false);
  assert.equal(await probe('open-close'), false);
});

test('checkBridge handles a synchronous socket constructor throw', async () => {
  const result = await checkBridge(() => {
    throw new Error('blocked');
  });
  assert.equal(result, false);
});

test('start rejects unknown bridge error codes and emits warning events verbatim', async (t) => {
  const f = setup(t);
  await f.start();
  f.sock.feed({ type: 'warning', code: 'RECONNECT' });
  assert.ok(f.outputs.some((e) => e.type === 'warning' && e.code === 'RECONNECT'));
  f.sock.feed({ type: 'error', code: 'AUTH' });
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'AUTH' });
});

test('invalid JSON from the bridge stops the session with PROTOCOL', async (t) => {
  const f = setup(t);
  await f.start();
  f.sock.feed('{oops');
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'PROTOCOL' });
});

test('compose requests round-trip to the panel and bilingual labels follow uiLang', async (t) => {
  const f = setup(t);
  await f.start({ host: 'auto', target: 'id' });
  f.port.onMessage.fire({ type: 'composer', active: true });
  f.port.onMessage.fire({
    type: 'compose',
    id: 'd1',
    text: 'Keranjang kuning di mana?',
    to: 'ja',
  });
  const req = f.sent.find((m) => m.type === 'compose');
  assert.ok(req, 'compose is forwarded to the bridge');
  assert.equal(req.id, 'd1');
  assert.equal(req.text, 'Keranjang kuning di mana?');
  assert.equal(req.to, 'ja');
  f.sock.feed({ type: 'composed', id: 'd1', text: '黄色いバスケットはどこ？', lang: 'ja' });
  const reply = f.commands.find((m) => m.type === 'composed');
  assert.deepEqual(reply, {
    type: 'composed',
    id: 'd1',
    text: '黄色いバスケットはどこ？',
    lang: 'ja',
    label: 'Japanese',
  });
  f.sock.feed({ type: 'composed', id: 'd2', reason: '' });
  assert.deepEqual(
    f.commands.filter((m) => m.type === 'composed').at(-1),
    { type: 'composed', id: 'd2', reason: 'FORMAT' },
    'missing reason defaults to FORMAT',
  );
});

test('compose result reports a host-language fallback when the chat reveals it', async (t) => {
  const f = setup(t);
  await f.start({ host: 'auto', target: 'id' });
  f.port.onMessage.fire({ type: 'composer', active: true });
  f.port.onMessage.fire({ type: 'compose', id: 'd1', text: 'hi', to: 'auto' });
  f.outputs.length = 0;
  f.sock.feed({ type: 'composed', id: 'd1', text: 'こんにちは', lang: 'ja' });
  const hostLang = f.outputs.find((m) => m.type === 'hostLang');
  assert.ok(hostLang, 'host language emitted from compose fallback');
  assert.equal(hostLang.lang, 'ja');
  assert.equal(hostLang.source, 'chat');
});

test('setCommentLang emits host payload for manual target and resets to auto', async (t) => {
  const f = setup(t);
  await f.start({ host: 'ja', target: 'id' });
  f.port.onMessage.fire({ type: 'composer', active: true });
  f.commands.length = 0;
  f.outputs.length = 0;
  f.session.setCommentLang('en');
  const manual = f.commands.filter((m) => m.type === 'hostLang').at(-1);
  assert.ok(manual, 'hostLang message posted to the content script');
  assert.equal(manual.lang, 'en');
  assert.equal(f.outputs.filter((e) => e.type === 'hostLang').at(-1).lang, 'en');
  f.session.setCommentLang('auto');
  const auto = f.outputs.filter((e) => e.type === 'hostLang').at(-1);
  assert.equal(auto.lang, 'ja', 'auto falls back to the detected host language');
  f.session.setCommentLang('__proto__');
  assert.equal(f.outputs.filter((e) => e.type === 'hostLang').at(-1).lang, 'ja');
});

test('setView forwards uiLang and overlay changes only when they matter', async (t) => {
  const f = setup(t);
  await f.start({ host: 'ja', target: 'id', uiLang: 'system' });
  f.commands.length = 0;
  f.session.setView({ uiLang: 'en' });
  assert.deepEqual(f.commands.filter((m) => m.type === 'uiLang').at(-1), {
    type: 'uiLang',
    lang: 'en',
  });
  f.commands.length = 0;
  f.session.setView({ motion: 'letter', pace: 'fast' });
  assert.equal(f.commands.at(-1).type, 'style');
  f.commands.length = 0;
  f.session.setView({ overlay: false });
  assert.ok(
    f.commands.some((m) => m.type === 'caption' && m.text === ''),
    'hiding overlay clears caption while it was visible',
  );
  f.sock.feed({ type: 'host', id: 'h1', text: 'こんにちは' });
  f.sock.feed({ type: 'result', id: 'h1', text: 'Halo' });
  f.commands.length = 0;
  f.session.setView({ overlay: true });
  assert.equal(f.commands.at(-1).type, 'caption', 'overlay on restores the recent caption');
  assert.equal(f.commands.at(-1).text, 'Halo');
});

test('unknown events and pre-ready messages are ignored without stopping', async (t) => {
  const f = setup(t);
  await f.session.start(preferences({ host: 'ja', target: 'id' }));
  f.outputs.length = 0;
  f.sock.open();
  f.sock.feed({ type: 'mystery', payload: 1 });
  assert.equal(f.outputs.length, 0, 'messages before ready produce no output');
  f.sock.feed({ type: 'ready' });
  await wait(1);
  f.port.onMessage.fire({ type: 'room', video: true, chat: true });
  await wait(1);
  f.sock.feed({ type: 'unknown-kind' });
  f.sock.feed({ type: 'interim', text: 'konnichiwa' });
  assert.equal(f.outputs.at(-1).type, 'interim');
  assert.equal(
    f.outputs.some((e) => e.type === 'ended'),
    false,
    'unknown events never end the session',
  );
});

test('stop sends stop over the bridge, disconnects the port and is idempotent', async (t) => {
  const f = setup(t);
  await f.start();
  f.sent.length = 0;
  f.session.stop('LEFT');
  assert.ok(
    f.sent.some((m) => m.type === 'stop'),
    'bridge receives stop while socket is open',
  );
  assert.ok(
    f.commands.some((m) => m.type === 'stop'),
    'content port receives stop',
  );
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'LEFT' });
  const count = f.outputs.length;
  f.session.stop('LEFT');
  assert.equal(f.outputs.length, count, 'second stop is a no-op');
});

test('panel closure stops the session without an error code', async (t) => {
  const { outputs, start, port } = setup(t);
  await start();
  port.disconnect();
  assert.deepEqual(outputs.at(-1), { type: 'ended', code: 'LEFT' });
});

test('the session times out when the bridge never becomes ready', async (t) => {
  // Exercise the real 47s setup guard with fake timers: no manual stop().
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const f = setup(t);
  await f.session.start(preferences());
  f.sock.open();
  // No 'ready' arrives: the bridge accepts the socket but never becomes ready.
  mock.timers.tick(46999);
  assert.notEqual(f.outputs.at(-1)?.code, 'TIMEOUT', 'timer has not fired before 47s');
  mock.timers.tick(2);
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'TIMEOUT' });
  // A ready session cancels the guard: no TIMEOUT after 47s.
  const f2 = setup(t);
  await f2.session.start(preferences());
  f2.sock.open();
  f2.sock.feed({ type: 'ready' });
  await wait(1);
  // The capture pipeline reports the room on the port, which clears the guard.
  for (let i = 0; i < 40 && !f2.port.onMessage.size(); i++) await wait(1);
  f2.port.onMessage.fire({ type: 'room', video: true, chat: true });
  mock.timers.tick(48000);
  assert.notEqual(f2.outputs.at(-1)?.code, 'TIMEOUT', 'ready session never times out');
});
