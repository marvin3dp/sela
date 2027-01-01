import test from 'node:test';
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
    captureArgs = [],
    injected = [],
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
      connect: (id, opts) => {
        assert.equal(id, tab.id);
        assert.equal(opts.name, 'sela');
        return port;
      },
    },
    sidePanel: { onClosed: eventTarget() },
    scripting: {
      executeScript: async (req) => {
        injected.push(req);
        return [];
      },
    },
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
      this.onmessage?.({ data: JSON.stringify(data) });
    },
  };
  const openSocket = (url) => {
    sockets.push(url);
    return sock;
  };
  const audio = async (...args) => {
    captureArgs.push(args);
    return () => {};
  };
  const session = new Session({
    emit: (e) => outputs.push(e),
    api,
    openSocket,
    audio,
    ...overrides.session,
  });
  t.after(() => session.stop());
  async function start(options = {}) {
    await session.start(preferences(options));
    sock.open();
    sock.feed({ type: 'ready' });
    await wait(1);
    port.onMessage.fire({ type: 'room', video: true, chat: true });
  }
  return {
    tab,
    outputs,
    commands,
    sent,
    captureArgs,
    injected,
    sockets,
    session,
    port,
    sock,
    api,
    start,
    openSocket,
  };
}
test('wrong tab rejected before capture, injection or opening bridge', async (t) => {
  const f = setup(t, { tab: { url: 'https://www.tiktok.com/for-you' } });
  await f.session.start(preferences());
  assert.deepEqual(f.sockets, []);
  assert.deepEqual(f.injected, []);
  assert.equal(f.captureArgs.length, 0);
  assert.equal(f.outputs.at(-1).code, 'ROOM');
});
test('chat only, no capture, no names in bridge packets and no voice overlays', async (t) => {
  const f = setup(t);
  await f.start({ audio: false });
  assert.equal(f.captureArgs.length, 0);
  assert.equal(f.sent[0].audio, false);
  assert.deepEqual(f.sockets, [LOCAL_URL]);
  assert.deepEqual(f.injected[0].files, ['captions.js', 'i18n.js', 'content.js']);
  f.port.onMessage.fire({ type: 'rows', rows: [{ author: 'Buddy', text: 'hi there' }] });
  assert.deepEqual(f.sent[1], { type: 'chat', rows: [{ id: 'c1', text: 'hi there' }] });
  assert.equal(f.outputs.find((e) => e.type === 'rows').rows[0].author, 'Buddy');
  f.sock.feed({ type: 'result', id: 'c1', text: 'hai' });
  assert.ok(!f.commands.some((m) => m.type === 'caption'));
  assert.equal(f.outputs.at(-1).text, 'hai');
});
test('only confirmed host translation is overlaid; PCM from same tab; navigation releases everything', async (t) => {
  const f = setup(t);
  await f.start({ chat: false });
  assert.equal(f.captureArgs.length, 1);
  const [id, frame, , signal] = f.captureArgs[0];
  assert.equal(id, 7);
  assert.ok(f.commands.find((m) => m.type === 'watch' && !m.chat));
  f.port.onMessage.fire({ type: 'rows', rows: [{ author: 'private', text: 'skip' }] });
  const pcm = new ArrayBuffer(3200);
  frame(pcm, 0.04);
  assert.equal(f.sent.at(-1), pcm);
  assert.equal(f.sent.length, 2);
  f.sock.feed({ type: 'interim', text: 'provis!' });
  f.sock.feed({ type: 'host', id: 'h1', text: 'hello' });
  assert.equal(f.commands.length, 1);
  f.sock.feed({ type: 'result', id: 'h1', text: 'Halo.' });
  assert.equal(f.commands.at(-1).text, 'Halo.');
  assert.equal(f.commands.at(-1).lang, 'id');
  assert.equal(f.commands.at(-1).type, 'caption');
  f.api.tabs.onUpdated.fire(11, { status: 'loading' });
  assert.equal(signal.aborted, false);
  f.api.tabs.onUpdated.fire(7, { url: 'https://www.tiktok.com/@sarah/live' });
  assert.equal(f.sock.readyState, 3);
  assert.equal(signal.aborted, true);
  assert.equal(f.api.tabs.onUpdated.size(), 0);
  assert.equal(f.outputs.at(-1).code, 'LEFT');
  const n = f.outputs.length;
  f.sock.feed({ type: 'result', id: 'h1', text: 'NO' });
  frame(pcm, 0.04);
  assert.equal(f.outputs.length, n);
  assert.ok(f.sent.filter((e) => e instanceof ArrayBuffer).length === 1);
});
test('pending setup cancels cleanly before late permission even if no new API callback', async (t) => {
  let resolve;
  const f = setup(t, { session: { audio: () => new Promise((r) => (resolve = r)) } });
  await f.session.start(preferences());
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  await wait(1);
  f.session.stop();
  resolve(() => {});
  await wait(5);
  assert.equal(f.sock.readyState, 3);
  assert.equal(f.outputs.at(-1).type, 'ended');
  assert.ok(!f.commands.some((m) => m.type === 'watch'));
});
test('session ends on panel closure, port loss, tab switch, vanished source or socket disconnect', async (t) => {
  for (const end of [
    (f) => f.api.sidePanel.onClosed.fire({ windowId: 4 }),
    (f) => f.port.disconnect(),
    (f) => f.api.tabs.onActivated.fire({ windowId: 4, tabId: 44 }),
    (f) => f.api.tabs.onRemoved.fire(7),
    (f) => f.captureArgs[0][2](),
    (f) => f.sock.close(),
  ]) {
    const f = setup(t);
    await f.start();
    end(f);
    assert.equal(f.outputs.at(-1).type, 'ended');
    assert.equal(f.captureArgs[0][3].aborted, true);
    assert.equal(f.sock.readyState, 3);
  }
});
test('tab change before Gemini is ready blocks capture', async (t) => {
  const f = setup(t);
  await f.session.start(preferences());
  f.tab.url = 'https://www.tiktok.com/@b/live';
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  await wait(3);
  assert.equal(f.captureArgs.length, 0);
  assert.equal(f.sock.readyState, 3);
});
test('connection check sends no media, only a local check', async (t) => {
  const f = setup(t);
  const probe = checkBridge(f.openSocket);
  f.sock.open();
  f.sock.feed({ type: 'available' });
  assert.equal(await probe, true);
  assert.deepEqual(f.sent, [{ type: 'check' }]);
  assert.equal(f.sock.readyState, 3);
});
test('short consecutive host results in one burst remain readable together, without stale or unknown captions', async (t) => {
  const f = setup(t);
  await f.start();
  const feed = (type, id, text) => f.sock.feed({ type, id, text });
  feed('host', 'h1', 'Good evening!');
  feed('host', 'h2', 'Welcome.');
  feed('result', 'h1', 'Selamat malam!');
  feed('result', 'h2', 'Selamat datang.');
  assert.equal(f.commands.at(-1).text, 'Selamat malam! Selamat datang.');
  feed('host', 'h3', 'Today.');
  feed('host', 'h4', 'Tomorrow.');
  feed('result', 'h4', 'Besok.');
  feed('result', 'h3', 'Hari ini.');
  feed('result', 'h4', 'Ganda.');
  feed('result', 'h99', 'Tidak dikenal.');
  assert.equal(f.commands.at(-1).text, 'Besok.');
  assert.ok(f.outputs.some((e) => e.type === 'result' && e.id === 'h3' && e.text === 'Hari ini.'));
  assert.equal(f.outputs.filter((e) => e.type === 'result' && e.id === 'h4').length, 1);
  assert.equal(
    f.outputs.some((e) => e.id === 'h99'),
    false,
  );
  f.session.setView({ overlay: false, size: 'medium' });
  assert.equal(f.commands.at(-1).text, '');
  f.session.setView({ overlay: true, size: 'large' });
  feed('host', 'h5', 'Now.');
  feed('result', 'h5', 'Sekarang.');
  assert.equal(f.commands.at(-1).text, 'Sekarang.');
});

test('caption motion and revisions are local, never part of the start packet for the bridge', async (t) => {
  const f = setup(t);
  await f.start({ motion: 'letter', position: 'high', pace: 'slow', size: 'large' });
  assert.deepEqual(Object.keys(f.sent[0]).sort(), [
    'audio',
    'chat',
    'host',
    'room',
    'target',
    'terms',
    'type',
  ]);
  assert.deepEqual(f.injected[0].files, ['captions.js', 'i18n.js', 'content.js']);
  f.sock.feed({ type: 'host', id: 'h1', text: 'Love this song.' });
  f.sock.feed({ type: 'result', id: 'h1', text: 'Suka lagu ini.' });
  const first = f.commands.at(-1);
  assert.deepEqual(
    [first.motion, first.position, first.pace, first.size],
    ['letter', 'high', 'slow', 'large'],
  );
  f.session.setView(preferences({ motion: 'word', position: 'low', pace: 'fast' }));
  assert.deepEqual(f.commands.at(-1), {
    type: 'style',
    size: 'medium',
    motion: 'word',
    position: 'low',
    pace: 'fast',
  });
  f.sock.feed({ type: 'host', id: 'h2', text: 'Thank you.' });
  f.sock.feed({ type: 'result', id: 'h2', text: 'Terima kasih.' });
  assert.equal(f.commands.at(-1).motion, 'word');
  assert.equal(f.commands.at(-1).append, 'Terima kasih.');
  assert.equal(f.sent.length, 1);
});

test('CC resumes a recent phrase locally without replaying it in the panel or merging it with the next', async (t) => {
  const f = setup(t);
  await f.start();
  const deliver = (id, source, text) => {
    f.sock.feed({ type: 'host', id, text: source });
    f.sock.feed({ type: 'result', id, text });
  };
  deliver('h1', 'Thank you.', 'Terima kasih.');
  const count = f.outputs.length;
  f.session.setView({ overlay: false });
  assert.equal(f.commands.at(-1).text, '');
  f.session.setView({ overlay: true, size: 'large' });
  const resumed = f.commands.at(-1);
  assert.equal(resumed.type, 'caption');
  assert.equal(resumed.text, 'Terima kasih.');
  assert.equal(resumed.size, 'large');
  assert.ok(resumed.age >= 0);
  assert.equal(count, f.outputs.length);
  deliver('h2', 'You too.', 'Kamu juga.');
  assert.equal(f.commands.at(-1).text, 'Kamu juga.');
  f.session.setView({ overlay: false });
  deliver('h3', 'See you.', 'Sampai nanti!');
  assert.equal(f.commands.at(-1).text, '');
  f.session.setView({ overlay: true });
  assert.equal(f.commands.at(-1).text, 'Sampai nanti!');
  assert.equal(f.sent.length, 1);
});

test('Session detects host language from speech or chat fallback and routes comment compose requests cleanly', async (t) => {
  const f = setup(t);
  await f.start({ host: 'auto', target: 'id', uiLang: 'id' });
  // Before composer mounts, no extra port commands are pushed
  f.sock.feed({ type: 'host', id: 'h1', text: '今夜まだ起きているみんなに、この曲を。' });
  assert.ok(
    f.outputs.some((e) => e.type === 'hostLang' && e.lang === 'ja' && e.source === 'voice'),
  );
  assert.ok(!f.commands.some((m) => m.type === 'hostLang'));
  // Once content.js reports a comment composer, Session pushes detected host language and routes compose -> composed
  f.port.onMessage.fire({ type: 'composer', active: true });
  assert.deepEqual(f.commands.at(-1), {
    type: 'hostLang',
    lang: 'ja',
    label: 'Jepang',
    source: 'voice',
  });
  f.port.onMessage.fire({ type: 'compose', id: 'd1', text: 'Lagunya enak banget!' });
  assert.deepEqual(f.sent.at(-1), {
    type: 'compose',
    id: 'd1',
    text: 'Lagunya enak banget!',
    to: 'ja',
  });
  f.sock.feed({ type: 'composed', id: 'd1', text: 'めっちゃいい曲！', lang: 'ja' });
  assert.deepEqual(f.commands.at(-1), {
    type: 'composed',
    id: 'd1',
    text: 'めっちゃいい曲！',
    lang: 'ja',
    label: 'Jepang',
  });

  // Manual override from panel or picker updates both panel & content composer, and resets cleanly back to auto
  f.session.setCommentLang('ko');
  assert.deepEqual(f.commands.at(-1), {
    type: 'hostLang',
    lang: 'ko',
    label: 'Korea',
    source: 'manual',
  });
  f.session.setCommentLang('');
  assert.deepEqual(f.commands.at(-1), {
    type: 'hostLang',
    lang: 'ja',
    label: 'Jepang',
    source: 'voice',
  });

  // Comment-only fallback: majority foreign chat language becomes 'chat' fallback
  const chatOnly = setup(t);
  await chatOnly.start({ audio: false, chat: true, host: 'auto', target: 'id', uiLang: 'id' });
  chatOnly.port.onMessage.fire({ type: 'composer', active: true });
  assert.equal(chatOnly.commands.at(-1).lang, '');
  chatOnly.port.onMessage.fire({
    type: 'rows',
    rows: [
      { author: 'Mei', text: 'あしたも配信しますか？' },
      { author: 'Yuki', text: '声にすごく癒される' },
    ],
  });
  assert.deepEqual(chatOnly.commands.at(-1), {
    type: 'hostLang',
    lang: 'ja',
    label: 'Jepang',
    source: 'chat',
  });
});

test('Session forwards sanitized commenter avatars locally while stripping author and avatar from all bridge WebSocket packets', async (t) => {
  const f = setup(t);
  await f.start({ audio: false, chat: true });
  const cdnUrl = 'https://p16-sign-sg.tiktokcdn.com/tos-alisg-avt-0068/abc123~c5_100x100.webp';
  f.port.onMessage.fire({
    type: 'rows',
    rows: [
      { author: 'RASYID', text: 'Semangat!', avatar: cdnUrl },
      { author: 'Anima', text: 'Halo', avatar: 'javascript:alert(1)' },
      { author: 'Shisuy', text: 'Pagi' },
    ],
  });
  assert.deepEqual(f.sent.at(-1), {
    type: 'chat',
    rows: [
      { id: 'c1', text: 'Semangat!' },
      { id: 'c2', text: 'Halo' },
      { id: 'c3', text: 'Pagi' },
    ],
  });
  assert.deepEqual(f.outputs.find((e) => e.type === 'rows').rows, [
    { id: 'c1', author: 'RASYID', text: 'Semangat!', avatar: cdnUrl },
    { id: 'c2', author: 'Anima', text: 'Halo' },
    { id: 'c3', author: 'Shisuy', text: 'Pagi' },
  ]);
  f.port.onMessage.fire({
    type: 'avatars',
    items: [
      { author: 'Anima', avatar: cdnUrl },
      { author: 'Bad', avatar: 'http://insecure.example/a.jpg' },
    ],
  });
  assert.deepEqual(f.outputs.at(-1), {
    type: 'avatars',
    items: [{ author: 'Anima', avatar: cdnUrl }],
  });
  assert.equal(f.sent.length, 2, 'avatars update never sends WebSocket traffic');
});

test('failed compose requests always answer with a reason so the content button leaves busy state', async (t) => {
  const f = setup(t);
  await f.start({ audio: false, chat: true });
  f.port.onMessage.fire({ type: 'composer', active: true });
  const sentBefore = f.sent.length;

  // Empty draft -> FORMAT, no bridge traffic.
  f.port.onMessage.fire({ type: 'compose', id: 'd1', text: '   ' });
  assert.deepEqual(f.commands.at(-1), { type: 'composed', id: 'd1', reason: 'FORMAT' });
  assert.equal(f.sent.length, sentBefore);

  // Bridge socket not open -> NETWORK, no bridge traffic.
  f.sock.readyState = 0;
  f.port.onMessage.fire({ type: 'compose', id: 'd2', text: 'Halo semua!' });
  assert.deepEqual(f.commands.at(-1), { type: 'composed', id: 'd2', reason: 'NETWORK' });
  assert.equal(f.sent.length, sentBefore);

  // Once the socket is open, a valid draft is forwarded and answered normally.
  f.sock.readyState = 1;
  f.port.onMessage.fire({ type: 'compose', id: 'd3', text: 'Halo semua!', to: 'ja' });
  assert.deepEqual(f.sent.at(-1), { type: 'compose', id: 'd3', text: 'Halo semua!', to: 'ja' });
  f.sock.feed({ type: 'composed', id: 'd3', text: 'みなさん、こんにちは！', lang: 'ja' });
  assert.equal(f.commands.at(-1).type, 'composed');
  assert.equal(f.commands.at(-1).id, 'd3');
  assert.equal(f.commands.at(-1).text, 'みなさん、こんにちは！');

  // Without a mounted composer, failures stay silent rather than queue commands.
  const silent = setup(t);
  await silent.start({ audio: false, chat: true });
  const before = silent.commands.length;
  silent.port.onMessage.fire({ type: 'compose', id: 'd4', text: '' });
  silent.sock.readyState = 0;
  silent.port.onMessage.fire({ type: 'compose', id: 'd5', text: 'Halo' });
  assert.equal(silent.commands.length, before);
});

test('YouTube LIVE attaches with allFrames, tracks the video id and stops when it changes', async (t) => {
  const f = setup(t, {
    tab: { url: 'https://www.youtube.com/watch?v=hLJcoWuwiXo' },
  });
  await f.session.start(preferences({ audio: false, chat: true }));
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  for (let i = 0; i < 40 && !f.injected.length; i++) await wait(1);
  assert.deepEqual(f.injected[0].target, { tabId: f.tab.id, allFrames: true });
  assert.equal(f.sent[0].room, 'youtube:hLJcoWuwiXo');
  f.port.onMessage.fire({ type: 'room', video: true, chat: true });
  assert.ok(f.outputs.some((e) => e.type === 'running' && e.name === 'youtube:hLJcoWuwiXo'));

  // A different video id is not a stop yet; same room stays running.
  f.api.tabs.onUpdated.fire(f.tab.id, { url: 'https://www.youtube.com/watch?v=hLJcoWuwiXo' });
  assert.equal(f.outputs.at(-1).type, 'running');

  // A different video id is a different room: stop with LEFT.
  f.tab.url = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  f.api.tabs.onUpdated.fire(f.tab.id, { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' });
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'LEFT' });
});

test('YouTube LIVE stops before attach if the tab moved to another video id', async (t) => {
  const f = setup(t, {
    tab: { url: 'https://www.youtube.com/watch?v=hLJcoWuwiXo' },
  });
  await f.session.start(preferences({ audio: false, chat: true }));
  // The tab changed while the bridge handshake was in flight.
  f.tab.url = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  for (let i = 0; i < 40 && !f.outputs.some((e) => e.type === 'ended'); i++) await wait(1);
  assert.deepEqual(f.injected, []);
  assert.deepEqual(f.outputs.at(-1), { type: 'ended', code: 'LEFT' });
});

test('YouTube needFrame asks for a throttled all-frames re-injection', async (t) => {
  const f = setup(t, {
    tab: { url: 'https://www.youtube.com/watch?v=hLJcoWuwiXo' },
  });
  await f.session.start(preferences({ audio: false, chat: true }));
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  for (let i = 0; i < 40 && !f.injected.length; i++) await wait(1);
  const first = f.injected.length;
  f.port.onMessage.fire({ type: 'room', video: true, chat: true });
  f.port.onMessage.fire({ type: 'needFrame' });
  await wait(5);
  assert.equal(f.injected.length, first + 1);
  assert.deepEqual(f.injected.at(-1).target, { tabId: f.tab.id, allFrames: true });
  // Throttled: a second immediate request is ignored.
  f.port.onMessage.fire({ type: 'needFrame' });
  await wait(5);
  assert.equal(f.injected.length, first + 1);
  // A TikTok room ignores needFrame entirely.
  const tik = setup(t);
  await tik.session.start(preferences({ audio: false, chat: true }));
  tik.sock.open();
  tik.sock.feed({ type: 'ready' });
  for (let i = 0; i < 40 && !tik.injected.length; i++) await wait(1);
  const before = tik.injected.length;
  tik.port.onMessage.fire({ type: 'needFrame' });
  await wait(5);
  assert.equal(tik.injected.length, before);
});

test('YouTube /live/<id> canonicalized to /watch?v=<id> stays in the same session', async (t) => {
  const f = setup(t, { tab: { url: 'https://www.youtube.com/live/hLJcoWuwiXo' } });
  await f.session.start(preferences({ audio: false, chat: true }));
  f.sock.open();
  f.sock.feed({ type: 'ready' });
  for (let i = 0; i < 40 && !f.injected.length; i++) await wait(1);
  f.port.onMessage.fire({ type: 'room', video: true, chat: true });
  assert.ok(f.outputs.some((e) => e.type === 'running'));
  f.tab.url = 'https://www.youtube.com/watch?v=hLJcoWuwiXo';
  f.api.tabs.onUpdated.fire(f.tab.id, { url: 'https://www.youtube.com/watch?v=hLJcoWuwiXo' });
  assert.equal(f.outputs.at(-1).type, 'running');
  assert.ok(!f.outputs.some((e) => e.type === 'ended'));
});
