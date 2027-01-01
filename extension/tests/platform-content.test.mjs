// Twitch and YouTube LIVE DOMs: rows are read with the site selectors and the
// translate-comment button is inserted into the native composer row at native
// size. YouTube chat runs in the /live_chat iframe and relays to the main
// frame over a MessageChannel.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ext = resolve(import.meta.dirname, '..');
const captions = readFileSync(resolve(ext, 'captions.js'), 'utf8');
const i18n = readFileSync(resolve(ext, 'i18n.js'), 'utf8');
const content = readFileSync(resolve(ext, 'content.js'), 'utf8');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());

const TWITCH_HTML = `<!doctype html><html class="tw-root--theme-light"><head><meta charset="utf-8"></head><body>
<video style="width:400px;height:225px;display:block"></video>
<div data-test-selector="chat-room-component-layout">
  <div data-test-selector="chat-scrollable-area__message-container">
    <div class="chat-line__message" data-a-target="chat-line-message">
      <img data-test-selector="chat-message-thumb" src="https://static-cdn.jtvnw.net/jtv_user_pictures/abc-48x48.png" width="24" height="24">
      <span class="chat-author__display-name">SomeViewer</span>
      <span data-a-target="chat-line-message-body">
        <span class="text-fragment">hello </span><span class="chat-line__message--emote-button"><div><div><button class="tw-interactable"><div><img alt="Kappa" class="chat-line__message--emote" src="https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0"></div></button></div></div></span>
        <span class="text-fragment"> world</span>
      </span>
    </div>
    <div class="chat-line__message" data-a-target="chat-line-message">
      <span class="chat-author__display-name">EmoteOnly</span>
      <span data-a-target="chat-line-message-body"><span class="chat-line__message--emote-button"><div><div><button class="tw-interactable"><div><img alt="KappaEpic" class="chat-line__message--emote" src="https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0"></div></button></div></div></span></span>
    </div>
  </div>
  <div class="chat-input">
    <div data-a-target="chat-input" class="chat-wysiwyg-input__editor" contenteditable="true" aria-label="Send a message" style="width:249px;height:41px"></div>
    <div class="chat-input__buttons-container" style="display:flex;gap:8px;height:32px;align-items:center">
      <div class="buttons-left" style="width:111px;height:32px"></div>
      <div class="bits" style="width:48px;height:32px"><button>Bits</button></div>
      <div class="send-wrap" style="height:32px"><button data-a-target="chat-send-button" style="height:32px;border-radius:9999px;background:rgb(145,71,255);color:#fff">Chat</button></div>
    </div>
  </div>
</div>
</body></html>`;

const YT_MAIN = `<!doctype html><html><body>
<div id="movie_player"><video style="width:400px;height:225px"></video></div>
<ytd-live-chat-frame><iframe src="https://www.youtube.com/live_chat?continuation=abc" style="width:410px;height:600px;border:0"></iframe></ytd-live-chat-frame>
</body></html>`;

const YT_CHAT = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<yt-live-chat-app><yt-live-chat-renderer><yt-live-chat-item-list-renderer>
  <div id="items">
    <yt-live-chat-text-message-renderer>
      <div id="author-photo"><img id="img" src="https://yt4.ggpht.com/abc" width="24" height="24"></div>
      <span id="author-name">@Jozef</span>
      <span id="message">that's a <img alt="🔥" class="emoji" src="x"> repeat</span>
    </yt-live-chat-text-message-renderer>
    <yt-live-chat-text-message-renderer>
      <div id="author-photo"><img id="img" src="https://yt3.ggpht.com/def" width="24" height="24"></div>
      <span id="author-name">@Emoji</span>
      <span id="message">a<img class="emoji" title="custom-wave" src="x">b <img class="emoji" src="no-alt"> ok</span>
    </yt-live-chat-text-message-renderer>
    <yt-live-chat-text-message-renderer is-deleted>
      <span id="author-name">@Gone</span>
      <span id="deleted-state">Message deleted</span>
    </yt-live-chat-text-message-renderer>
  </div>
</yt-live-chat-item-list-renderer>
<yt-live-chat-message-input-renderer>
  <div id="input-panel">
    <div id="input-container">
      <yt-live-chat-text-input-field-renderer><div id="input" class="yt-live-chat-text-input-field-renderer" contenteditable="true" style="min-height:24px;width:300px"></div></yt-live-chat-text-input-field-renderer>
    </div>
    <div id="picker-buttons" style="display:flex;height:32px;align-items:center">
      <yt-live-chat-icon-toggle-button-renderer style="display:inline-block;width:32px;height:32px"><button style="width:32px;height:32px">🙂</button></yt-live-chat-icon-toggle-button-renderer>
    </div>
    <div id="send-button" style="height:36px"><button style="height:32px">Send</button></div>
  </div>
</yt-live-chat-message-input-renderer>
</yt-live-chat-renderer></yt-live-chat-app>
</body></html>`;

async function openTwitch(t) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: TWITCH_HTML }));
  await page.goto('https://www.twitch.tv/xqc');
  await page.evaluate(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const shadow = attach.call(this, options);
      if (this.hasAttribute('data-sela-compose')) window.composeRoot = shadow;
      return shadow;
    };
    const connect = [],
      onDisconnect = [],
      receive = [];
    window.events = [];
    window.chrome.runtime = { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } };
    const port = {
      name: 'sela',
      sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
      postMessage: (m) => window.events.push(m),
      onMessage: { addListener: (f) => receive.push(f) },
      onDisconnect: { addListener: (f) => onDisconnect.push(f) },
      disconnect: () => onDisconnect.forEach((f) => f()),
    };
    window.command = (m) => receive.forEach((f) => f(m));
    window.connectSela = () => connect.forEach((f) => f(port));
  });
  await page.addScriptTag({ content: captions });
  await page.addScriptTag({ content: i18n });
  await page.addScriptTag({ content });
  await page.evaluate(() => window.connectSela());
  await page.evaluate(() =>
    window.command({ type: 'watch', chat: true, path: location.pathname, uiLang: 'en' }),
  );
  return page;
}

test('Twitch rows read author, text, emote alt and avatar; the composer chip sits left of Chat at 32px', async (t) => {
  const page = await openTwitch(t);
  await page.waitForFunction(() => window.events.some((e) => e.type === 'rows'));
  const out = await page.evaluate(() => {
    const rows = events.filter((e) => e.type === 'rows').flatMap((e) => e.rows);
    const btn = window.composeRoot?.querySelector('.selaBtn');
    const host = btn?.getRootNode().host;
    const send = document.querySelector('[data-a-target="chat-send-button"]');
    const row = document.querySelector('.chat-input__buttons-container');
    const br = btn?.getBoundingClientRect();
    const sr = send.getBoundingClientRect();
    return {
      rows,
      room: events.find((e) => e.type === 'room'),
      inRow: host?.parentElement === row,
      beforeSend: host?.nextElementSibling === send.closest('.send-wrap'),
      size: br && [Math.round(br.width), Math.round(br.height)],
      gap: br && Math.round(sr.left - br.right),
      centered: br && Math.abs(br.top + br.height / 2 - (sr.top + sr.height / 2)) < 2,
      active: events.some((e) => e.type === 'composer' && e.active),
      light: host?.dataset.light,
      fg: host?.style.getPropertyValue('--sela-fg'),
    };
  });
  assert.ok(out.room.video && out.room.chat);
  assert.deepEqual(out.rows[0], {
    author: 'SomeViewer',
    text: 'hello Kappa world',
    avatar: 'https://static-cdn.jtvnw.net/jtv_user_pictures/abc-48x48.png',
  });
  assert.deepEqual(out.rows[1], { author: 'EmoteOnly', text: 'KappaEpic' });
  assert.equal(out.inRow, true, 'chip lives in the native actions row');
  assert.equal(out.beforeSend, true, 'chip sits immediately left of the Chat button');
  assert.deepEqual(out.size, [32, 32]);
  assert.ok(out.gap >= 0 && out.gap <= 10, `gap ${out.gap}`);
  assert.equal(out.centered, true);
  assert.equal(out.active, true);
  assert.equal(out.light, '1', 'Twitch light theme marks the chip light');
  assert.match(out.fg, /^rgba\(22,24,35/, 'chip ink is dark on the light composer');
});

async function openYouTube(t) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: r.request().url().includes('/live_chat') ? YT_CHAT : YT_MAIN,
    }),
  );
  await page.addInitScript(() => {
    window.__picked = [];
  });
  await page.goto('https://www.youtube.com/watch?v=hLJcoWuwiXo');
  await page.evaluate(() => {
    const connect = [],
      onDisconnect = [],
      receive = [];
    window.events = [];
    window.chrome.runtime = { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } };
    const port = {
      name: 'sela',
      sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
      postMessage: (m) => window.events.push(m),
      onMessage: { addListener: (f) => receive.push(f) },
      onDisconnect: { addListener: (f) => onDisconnect.push(f) },
      disconnect: () => onDisconnect.forEach((f) => f()),
    };
    window.command = (m) => receive.forEach((f) => f(m));
    window.connectSela = () => connect.forEach((f) => f(port));
  });
  // Inject the same content script into both frames, like executeScript
  // allFrames. The iframe is a content-script context without chrome.runtime,
  // so give it the same stub the main frame gets.
  const frame = page.frames().find((f) => f.url().includes('/live_chat'));
  assert.ok(frame, 'live chat iframe exists');
  await frame.evaluate(() => {
    window.chrome = {
      runtime: {
        id: 'sela',
        onConnect: { addListener: () => {} },
      },
    };
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const shadow = attach.call(this, options);
      if (this.hasAttribute('data-sela-compose')) window.composeRoot = shadow;
      return shadow;
    };
  });
  await page.addScriptTag({ content: captions });
  await page.addScriptTag({ content: i18n });
  await page.addScriptTag({ content });
  await frame.addScriptTag({ content: captions });
  await frame.addScriptTag({ content: i18n });
  await frame.addScriptTag({ content });
  await page.evaluate(() => {
    window.connectSela();
    window.command({ type: 'watch', chat: true, path: location.pathname, uiLang: 'en' });
  });
  return { page, frame };
}

test('YouTube chat iframe relays rows with avatar and emoji; the chip sits in #picker-buttons at native size', async (t) => {
  const { page, frame } = await openYouTube(t);
  await page.waitForFunction(() => window.events.some((e) => e.type === 'rows'), null, {
    timeout: 5000,
  });
  const out = await page.evaluate(() => {
    const rows = events.filter((e) => e.type === 'rows').flatMap((e) => e.rows);
    return { rows, room: events.find((e) => e.type === 'room') };
  });
  assert.ok(out.room.video && out.room.chat);
  assert.deepEqual(out.rows[0], {
    author: '@Jozef',
    text: "that's a 🔥 repeat",
    avatar: 'https://yt4.ggpht.com/abc',
  });
  assert.equal(out.rows.length, 2, 'the deleted stub row is skipped');
  assert.deepEqual(out.rows[1], {
    author: '@Emoji',
    text: 'a custom-wave b ok',
    avatar: 'https://yt3.ggpht.com/def',
  });
  const chip = await frame.evaluate(() => {
    const btn = window.composeRoot?.querySelector('.selaBtn');
    const host = btn?.getRootNode().host;
    const picker = document.querySelector('#picker-buttons');
    const r = btn?.getBoundingClientRect();
    return {
      inPicker: host?.parentElement === picker,
      last: host?.nextElementSibling === null,
      size: r && [Math.round(r.width), Math.round(r.height)],
    };
  });
  assert.equal(chip.inPicker, true);
  assert.equal(chip.last, true);
  assert.deepEqual(chip.size, [32, 32]);
});

test('YouTube signed-out chat (Sign in to chat) shows no composer button', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  const signedOut = `<!doctype html><html><body><yt-live-chat-app><yt-live-chat-renderer>
    <yt-live-chat-item-list-renderer><div id="items"></div></yt-live-chat-item-list-renderer>
    <yt-live-chat-message-input-renderer><div id="input-panel">
      <yt-live-chat-message-renderer><yt-formatted-string id="text">Sign in to chat</yt-formatted-string></yt-live-chat-message-renderer>
    </div></yt-live-chat-message-input-renderer>
  </yt-live-chat-renderer></yt-live-chat-app></body></html>`;
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: signedOut }));
  await page.goto('https://www.youtube.com/live_chat?continuation=abc');
  await page.evaluate(() => {
    window.chrome = { runtime: { id: 'sela', onConnect: { addListener() {} } } };
  });
  await page.addScriptTag({ content: captions });
  await page.addScriptTag({ content: i18n });
  await page.addScriptTag({ content });
  await page.waitForTimeout(400);
  const present = await page.evaluate(() => !!document.querySelector('[data-sela-compose]'));
  assert.equal(present, false, 'no editor -> no chip');
});

test('Twitch compose round-trip: typing a draft, chip click posts compose, composed replaces the editor text', async (t) => {
  const page = await openTwitch(t);
  await page.waitForFunction(() => window.events.some((e) => e.type === 'composer' && e.active));
  // Type into the Slate-like contenteditable through the selection + execCommand path.
  await page.evaluate(() => {
    const ed = document.querySelector('.chat-wysiwyg-input__editor');
    ed.focus();
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, 'Halo semuanya apa kabar');
  });
  // Host language comes from the session (voice-detected); feed English target.
  await page.evaluate(() =>
    window.command({ type: 'hostLang', lang: 'en', label: 'English', source: 'voice' }),
  );
  const btn = page.locator('[data-sela-compose]');
  // Click the chip inside the closed shadow: use the captured root.
  await page.evaluate(() => {
    const b = window.composeRoot.querySelector('.selaBtn');
    b.click();
  });
  await page.waitForFunction(() => window.events.some((e) => e.type === 'compose'));
  const compose = await page.evaluate(() => window.events.find((e) => e.type === 'compose'));
  assert.equal(compose.text, 'Halo semuanya apa kabar');
  assert.equal(compose.to, 'en');
  await page.evaluate(
    (id) =>
      window.command({
        type: 'composed',
        id,
        text: 'Hello everyone how are you',
        lang: 'en',
        label: 'English',
      }),
    compose.id,
  );
  const after = await page.evaluate(() => {
    const ed = document.querySelector('.chat-wysiwyg-input__editor');
    const b = window.composeRoot.querySelector('.selaBtn');
    return { text: (ed.innerText || ed.textContent || '').trim(), state: b.dataset.state };
  });
  assert.equal(after.text, 'Hello everyone how are you');
  assert.equal(after.state, 'undo');
  await btn.count();
});

test('YouTube late-mounted chat iframe: main frame asks the panel for a re-injection (needFrame)', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  const mainNoChat = `<!doctype html><html><head><meta charset="utf-8"></head><body>
    <div id="movie_player"><video style="width:400px;height:225px"></video></div>
    <div id="chat-slot"></div></body></html>`;
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: r.request().url().includes('/live_chat') ? YT_CHAT : mainNoChat,
    }),
  );
  await page.goto('https://www.youtube.com/watch?v=hLJcoWuwiXo');
  await page.evaluate(() => {
    const connect = [],
      onDisconnect = [],
      receive = [];
    window.events = [];
    window.chrome = { runtime: { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } } };
    const port = {
      name: 'sela',
      sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
      postMessage: (m) => window.events.push(m),
      onMessage: { addListener: (f) => receive.push(f) },
      onDisconnect: { addListener: (f) => onDisconnect.push(f) },
      disconnect: () => onDisconnect.forEach((f) => f()),
    };
    window.command = (m) => receive.forEach((f) => f(m));
    window.connectSela = () => connect.forEach((f) => f(port));
  });
  await page.addScriptTag({ content: captions });
  await page.addScriptTag({ content: i18n });
  await page.addScriptTag({ content });
  await page.evaluate(() => {
    window.connectSela();
    window.command({ type: 'watch', chat: true, path: location.pathname, uiLang: 'en' });
  });
  // The iframe mounts after watch: the main frame cannot link and requests a frame injection.
  await page.evaluate(() => {
    const f = document.createElement('iframe');
    f.id = 'chatframe';
    f.src = 'https://www.youtube.com/live_chat?continuation=abc';
    f.style.cssText = 'width:410px;height:600px;border:0';
    document.querySelector('#chat-slot').append(f);
  });
  await page.waitForFunction(() => window.events.some((e) => e.type === 'needFrame'), null, {
    timeout: 6000,
  });
  // No rows/room chat until a frame script links; room reports video present.
  const room = await page.evaluate(() => window.events.find((e) => e.type === 'room'));
  assert.ok(room.video);
  // Now simulate the panel's re-injection into the fresh iframe and verify the link works.
  const frame = page.frames().find((f) => f.url().includes('/live_chat'));
  assert.ok(frame);
  await frame.evaluate(() => {
    window.chrome = { runtime: { id: 'sela', onConnect: { addListener: () => {} } } };
  });
  await frame.addScriptTag({ content: captions });
  await frame.addScriptTag({ content: i18n });
  await frame.addScriptTag({ content });
  await page.waitForFunction(() => window.events.some((e) => e.type === 'rows'), null, {
    timeout: 6000,
  });
  const rows = await page.evaluate(() =>
    window.events.filter((e) => e.type === 'rows').flatMap((e) => e.rows),
  );
  assert.equal(rows[0].author, '@Jozef');
});

test('two Twitch composers on one page: the chip attaches to the visible composer only and its own send button', async (t) => {
  const two = `<!doctype html><html class="tw-root--theme-dark"><head><meta charset="utf-8"></head><body>
  <video style="width:400px;height:225px;display:block"></video>
  <div class="chat-input" id="hiddenComposer" style="display:none">
    <div data-a-target="chat-input" class="chat-wysiwyg-input__editor" contenteditable="true"></div>
    <div class="chat-input__buttons-container" style="display:flex;height:32px">
      <div class="send-wrap"><button data-a-target="chat-send-button" id="hiddenSend" style="height:32px">Chat</button></div>
    </div>
  </div>
  <div class="chat-input" id="realComposer">
    <div data-a-target="chat-input" class="chat-wysiwyg-input__editor" contenteditable="true" style="width:249px;height:41px"></div>
    <div class="chat-input__buttons-container" style="display:flex;gap:8px;height:32px;align-items:center">
      <div class="bits" style="width:48px;height:32px"><button>Bits</button></div>
      <div class="send-wrap"><button data-a-target="chat-send-button" id="realSend" style="height:32px;border-radius:9999px">Chat</button></div>
    </div>
  </div>
  <div class="chat-input" id="laterComposer" style="display:none">
    <div data-a-target="chat-input" class="chat-wysiwyg-input__editor" contenteditable="true" style="width:249px;height:41px"></div>
    <div class="chat-input__buttons-container" style="display:flex;gap:8px;height:32px;align-items:center">
      <div class="send-wrap"><button data-a-target="chat-send-button" id="laterSend" style="height:32px">Chat</button></div>
    </div>
  </div>
  </body></html>`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: two }));
  await page.goto('https://www.twitch.tv/xqc');
  await page.evaluate(() => {
    const connect = [],
      onDisconnect = [],
      receive = [];
    window.events = [];
    window.chrome = { runtime: { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } } };
    const port = {
      name: 'sela',
      sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
      postMessage: (m) => window.events.push(m),
      onMessage: { addListener: (f) => receive.push(f) },
      onDisconnect: { addListener: (f) => onDisconnect.push(f) },
      disconnect: () => onDisconnect.forEach((f) => f()),
    };
    window.command = (m) => receive.forEach((f) => f(m));
    window.connectSela = () => connect.forEach((f) => f(port));
  });
  await page.addScriptTag({ content: captions });
  await page.addScriptTag({ content: i18n });
  await page.addScriptTag({ content });
  await page.evaluate(() => {
    window.connectSela();
    window.command({ type: 'watch', chat: true, path: location.pathname, uiLang: 'en' });
  });
  await page.waitForFunction(() => window.events.some((e) => e.type === 'composer' && e.active));
  const out = await page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-sela-compose]');
    return {
      count: hosts.length,
      id: hosts[0]?.closest('.chat-input')?.id,
      next: hosts[0]?.nextElementSibling?.querySelector('button')?.id,
      hiddenHasChip: !!document.querySelector('#hiddenComposer [data-sela-compose]'),
    };
  });
  assert.equal(out.count, 1, 'only one composer gets the chip');
  assert.equal(out.id, 'realComposer');
  assert.equal(out.next, 'realSend', 'chip sits next to its own send button');
  assert.equal(out.hiddenHasChip, false);
});
