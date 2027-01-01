// Regression replica of the user's live composer (2026-12-21 screenshots):
// the disc is painted by a WRAPPER, the <button> inside is transparent and
// smaller, and the row is a flex container with the default align-items:stretch
// so the send disc comes out as an ellipse (38 x 40 CSS).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const ext = resolve(import.meta.dirname, '..');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());

const PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#121212;font:14px system-ui;color:#eee}
#wrap{width:760px;margin:40px}
#bar{display:flex;align-items:stretch;gap:6px;padding:11px 14px;background:#3b3b3b;border:1px solid #7a7a7a;border-radius:999px}
#input{flex:1;min-width:80px;height:44px;outline:none;font-size:20px;line-height:44px}
.disc{display:flex;align-items:center;justify-content:center;border-radius:50%;flex:0 0 auto}
#emojiDisc{width:35px;height:35px;background:#d9d9d9}
#sendDisc{width:38px;background:#fe2c55}
.disc>button{padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center}
#emojiBtn{width:22px;height:22px;color:#1a1a1a}
#chatPost{width:24px;height:24px;color:#fff}
</style>
<div id="wrap"><div id="bar" data-e2e="live-chat-input-container">
  <div id="input" contenteditable="plaintext-only"></div>
  <div class="disc" id="emojiDisc"><button id="emojiBtn" data-e2e="comment-emoji" aria-label="Emoji">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8.4 14.4a4.4 4.4 0 0 0 7.2 0"/><circle cx="9.1" cy="9.6" r="1" fill="currentColor" stroke="none"/><circle cx="14.9" cy="9.6" r="1" fill="currentColor" stroke="none"/></svg>
  </button></div>
  <div class="disc" id="sendDisc"><button id="chatPost" data-e2e="comment-post" aria-label="Kirim">
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V6"/><path d="m6 11 6-6 6 6"/></svg>
  </button></div>
</div></div>`;

async function open(t, page = null) {
  const p = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  t.after(() => p.close());
  p.setDefaultTimeout(3000);
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: page || PAGE }));
  await p.goto('https://www.tiktok.com/@tester/live');
  await p.evaluate(() => {
    const g = (n) => {
      if (!n) return null;
      const r = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      return [r.width, r.height, cs.display, cs.borderRadius, cs.padding];
    };
    window.__orig = {
      emoji: g(document.getElementById('emojiDisc')),
      send: g(document.getElementById('sendDisc')),
      icon: g(document.querySelector('#emojiDisc svg')),
    };
  });
  await p.evaluate(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (o) {
      const s = attach.call(this, o);
      if (this.hasAttribute('data-sela-compose')) window.composeRoot = s;
      return s;
    };
    const c = [],
      r = [];
    window.events = [];
    window.chrome.runtime = { id: 'sela', onConnect: { addListener: (f) => c.push(f) } };
    const port = {
      name: 'sela',
      sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
      postMessage: (m) => window.events.push(m),
      onMessage: { addListener: (f) => r.push(f) },
      onDisconnect: { addListener: () => {} },
      disconnect() {},
    };
    window.connectSela = () => c.forEach((f) => f(port));
    window.command = (m) => r.forEach((f) => f(m));
  });
  await p.addScriptTag({ path: resolve(ext, 'captions.js') });
  await p.addScriptTag({ path: resolve(ext, 'content.js') });
  await p.evaluate(() => {
    window.connectSela();
    command({ type: 'watch', chat: true, path: '/@tester/live' });
  });
  await p.waitForSelector('[data-sela-compose]', { state: 'attached' });
  await p.waitForTimeout(250);
  return p;
}

test('wrapped native discs stay untouched while Sela follows the native Emoji box', async (t) => {
  const p = await open(t);
  const m = await p.evaluate(() => {
    const box = (x) => {
      const b = x.getBoundingClientRect();
      return { w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
    };
    const chip = composeRoot.querySelector('button.selaBtn');
    const em = document.getElementById('emojiDisc'),
      sd = document.getElementById('sendDisc');
    return {
      emoji: box(em),
      send: box(sd),
      chip: box(chip),
      emojiStyle: em.getAttribute('style'),
      sendStyle: sd.getAttribute('style'),
      peerMarks: document.querySelectorAll('[data-sela-peer]').length,
      mode: chip.dataset.mode,
    };
  });
  assert.equal(m.peerMarks, 0, 'native wrappers are not enrolled or resized');
  assert.equal(m.emojiStyle, null, 'native Emoji wrapper style untouched');
  assert.equal(m.sendStyle, null, 'native Send wrapper style untouched');
  assert.ok(
    Math.abs(m.emoji.w - 35) <= 0.5 && Math.abs(m.emoji.h - 35) <= 0.5,
    `native Emoji disc stays 35x35: ${JSON.stringify(m.emoji)}`,
  );
  assert.ok(
    Math.abs(m.send.w - 38) <= 0.5,
    `native Send width stays 38px: ${JSON.stringify(m.send)}`,
  );
  assert.ok(Math.abs(m.chip.w - m.chip.h) <= 0.5, `Sela is round: ${JSON.stringify(m.chip)}`);
  assert.ok(
    Math.abs(m.chip.w - m.emoji.w) <= 0.8,
    `Sela follows the native Emoji control box: ${JSON.stringify(m)}`,
  );
  // the emoji icon must still be visible: a wrapper with overflow:hidden must not clip it
  const vis = await p.evaluate(() => {
    const s = document.querySelector('#emojiDisc svg');
    const r = s.getBoundingClientRect();
    const cs = getComputedStyle(s);
    return { w: r.width, h: r.height, opacity: cs.opacity, display: cs.display };
  });
  assert.ok(
    vis.w > 8 && vis.h > 8 && vis.display !== 'none' && vis.opacity !== '0',
    `the emoji icon must stay visible: ${JSON.stringify(vis)}`,
  );
});

test('a control whose icon is only a CSS background is boxed but never gutted', async (t) => {
  const page = PAGE.replace(
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8.4 14.4a4.4 4.4 0 0 0 7.2 0"/><circle cx="9.1" cy="9.6" r="1" fill="currentColor" stroke="none"/><circle cx="14.9" cy="9.6" r="1" fill="currentColor" stroke="none"/></svg>',
    '',
  ).replace('</style>', '#emojiBtn{background:#1a1a1a !important;border-radius:50%}</style>');
  const p = await open(t, page);
  const m = await p.evaluate(() => {
    const d = document.getElementById('emojiDisc').getBoundingClientRect();
    const b = document.getElementById('emojiBtn');
    return {
      disc: [+d.width.toFixed(1), +d.height.toFixed(1)],
      bg: getComputedStyle(b).backgroundColor,
      w: +b.getBoundingClientRect().width.toFixed(1),
    };
  });
  assert.ok(m.disc[0] >= 30, `the disc is still sized: ${JSON.stringify(m)}`);
  assert.equal(m.bg, 'rgb(26, 26, 26)', 'the background icon is untouched');
});

test('dispose restores every original inline style', async (t) => {
  const p = await open(t);
  await p.evaluate(() => command({ type: 'stop' }));
  await p.waitForTimeout(300);
  const after = await p.evaluate(() => {
    const g = (n) => {
      if (!n) return null;
      const r = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      return [r.width, r.height, cs.display, cs.borderRadius, cs.padding];
    };
    return {
      emoji: g(document.getElementById('emojiDisc')),
      send: g(document.getElementById('sendDisc')),
      icon: g(document.querySelector('#emojiDisc svg')),
      orig: window.__orig,
    };
  });
  for (const k of ['emoji', 'send', 'icon']) {
    const a = after[k],
      o = after.orig[k];
    if (!a || !o) continue;
    assert.ok(
      Math.abs(a[0] - o[0]) <= 0.5 && Math.abs(a[1] - o[1]) <= 0.5,
      `${k} size must go back: ${JSON.stringify(a)} vs ${JSON.stringify(o)}`,
    );
    assert.equal(a[2], o[2], `${k} display must go back`);
  }
});

test('a native off-centre icon is left untouched while Sela marks itself centred', async (t) => {
  // an inner span (which Sela does not style) pushes the native icon 8px right
  const page = PAGE.replace(
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"',
    '<span style="display:block;margin-left:8px"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"',
  ).replace('</svg></button></div>', '</svg></span></button></div>');
  const p = await open(t, page);
  const m = await p.evaluate(() => {
    const svg = document.querySelector('#emojiDisc svg');
    const chip = composeRoot.querySelector('button.selaBtn');
    const br = chip.getBoundingClientRect();
    const ic = chip.querySelector('svg[data-mark="translate"]');
    const ir = ic.getBoundingClientRect(),
      bb = ic.getBBox(),
      vb = ic.viewBox.baseVal;
    const sx = ir.width / vb.width,
      sy = ir.height / vb.height;
    return {
      transform: getComputedStyle(svg).transform,
      wrapMargin: getComputedStyle(svg.parentElement).marginLeft,
      chipDx: +(ir.left + (bb.x + bb.width / 2) * sx - (br.left + br.width / 2)).toFixed(2),
      chipDy: +(ir.top + (bb.y + bb.height / 2) * sy - (br.top + br.height / 2)).toFixed(2),
    };
  });
  assert.equal(m.transform, 'none', 'native icon transform is untouched');
  assert.equal(m.wrapMargin, '8px', 'native wrapper spacing is preserved');
  assert.ok(
    Math.abs(m.chipDx) <= 0.8 && Math.abs(m.chipDy) <= 0.8,
    `Sela's own icon is centred: ${JSON.stringify(m)}`,
  );
});
