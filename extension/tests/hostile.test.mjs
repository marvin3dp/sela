// The composer as the user's screenshots actually show it (2026-12-21):
//   * the row is a flex line with align-items:stretch, so Kirim is a 38x40
//     ellipse and Emoji a 34.5px disc;
//   * the page re-renders the row and silently drops the styles we pinned on
//     Emoji/Kirim, leaving two native buttons and one Sela;
//   * the page is zoomed (the 250% screenshot), which changes every box;
//   * Emoji paints a solid #c1c1c1 disc, so a translucent chip looks foreign.
// These tests hold the button to "one circle, one size, one centre line" under
// all four conditions at once.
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
body{margin:0;background:#0f0f0f;font:14px system-ui;color:#eee}
#bar{display:flex;align-items:stretch;gap:8px;padding:16px 18px;background:#2b2b2b;border-radius:26px;line-height:38px}
#input{flex:1;min-width:80px;height:38px;outline:none}
.disc{display:flex;align-items:center;justify-content:center;border-radius:50%;flex:0 0 auto}
#emojiDisc{width:34.5px;height:34.5px;background:#c1c1c1}
#sendDisc{width:38px;background:#4a4a4a}
.disc>button{padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center}
#emojiBtn{width:22px;height:22px;color:#1a1a1a}
#chatPost{width:24px;height:24px;color:#fff}
</style>
<div id="bar" data-e2e="live-chat-input-container">
  <div id="input" contenteditable="plaintext-only"></div>
  <div class="disc" id="emojiDisc"><button id="emojiBtn" aria-label="Emoji">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8.4 14.4a4.4 4.4 0 0 0 7.2 0"/></svg>
  </button></div>
  <div class="disc" id="sendDisc"><button id="chatPost" data-e2e="comment-post" aria-label="Kirim">
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V6"/><path d="m6 11 6-6 6 6"/></svg>
  </button></div>
</div>`;

async function open(t, page = PAGE, opts = {}) {
  const p = await browser.newPage({ viewport: { width: 1100, height: 700 }, ...opts });
  t.after(() => p.close());
  p.setDefaultTimeout(4000);
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: page }));
  await p.goto('https://www.tiktok.com/@tester/live');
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
  await p.waitForTimeout(300);
  return p;
}

const NATIVE = () => {
  const box = (id) => {
    const el = document.getElementById(id) || window.composeRoot?.querySelector(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      w: +r.width.toFixed(2),
      h: +r.height.toFixed(2),
      cx: +(r.left + r.width / 2).toFixed(2),
      cy: +(r.top + r.height / 2).toFixed(2),
    };
  };
  const el = (id) => document.getElementById(id);
  const chip = window.composeRoot?.querySelector('button.selaBtn');
  const cb = chip ? getComputedStyle(chip, '::before') : null;
  return {
    emojiDisc: box('emojiDisc'),
    sendDisc: box('sendDisc'),
    emojiBtn: box('emojiBtn'),
    chatPost: box('chatPost'),
    chip: box('button.selaBtn'),
    emojiStyle: el('emojiDisc')?.getAttribute('style') || null,
    sendStyle: el('sendDisc')?.getAttribute('style') || null,
    emojiBtnStyle: el('emojiBtn')?.getAttribute('style') || null,
    postStyle: el('chatPost')?.getAttribute('style') || null,
    peerMarks: document.querySelectorAll('[data-sela-peer]').length,
    bg: cb ? cb.backgroundColor : null,
    color: chip ? getComputedStyle(chip).color : null,
    border: cb ? cb.borderTopWidth : null,
    mode: chip?.dataset.mode || null,
  };
};

test('a stretched native row keeps its own controls while Sela fits the native Emoji box', async (t) => {
  const p = await open(t);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'native Emoji/Kirim are never marked or boxified');
  assert.equal(m.emojiStyle, null, 'native Emoji wrapper keeps its inline style');
  assert.equal(m.sendStyle, null, 'native Send wrapper keeps its inline style');
  assert.equal(m.postStyle, null, 'native Send button keeps its inline style');
  assert.equal(m.emojiDisc.w, 34.5, 'native Emoji disc stays 34.5px');
  assert.equal(m.sendDisc.w, 38, 'native Send disc stays 38px');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela stays round');
  assert.ok(Math.abs(m.chip.w - 34.5) <= 0.8, `Sela follows the native Emoji disc (${m.chip.w}px)`);
  assert.equal(m.mode, 'disc', 'dark row uses a native disc for Sela');
});

test('a re-render that drops our inline geometry never causes native controls to be resized', async (t) => {
  const p = await open(t);
  await p.evaluate(() => {
    for (const id of ['emojiDisc', 'sendDisc']) {
      const old = document.getElementById(id);
      const size = old.getBoundingClientRect().width;
      const fresh = old.cloneNode(true);
      fresh.removeAttribute('style');
      fresh.id = id;
      fresh.style.width = size + 'px';
      fresh.style.height = size + 'px';
      old.replaceWith(fresh);
    }
  });
  await p.waitForTimeout(450);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 're-rendered native controls stay unmarked');
  assert.ok(
    !/important/i.test(m.emojiStyle || '') && !/important/i.test(m.sendStyle || ''),
    're-rendered native styles stay untouched',
  );
  assert.equal(m.emojiDisc.w, 34.5, 're-rendered Emoji keeps its size');
  assert.equal(m.sendDisc.w, 38, 're-rendered Send keeps its size');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela still round after re-render');
  assert.ok(
    Math.abs(m.chip.w - 34.5) <= 0.8,
    'Sela still matches native Emoji box after re-render',
  );
});

test('native controls stay untouched and Sela stays native-sized at 250% zoom', async (t) => {
  const p = await open(t);
  await p.evaluate(async () => {
    document.body.style.zoom = '2.5';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 120));
  });
  await p.waitForTimeout(350);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'zoom never enrolls native controls');
  assert.ok(Math.abs(m.emojiDisc.w / 2.5 - 34.5) <= 0.8, 'native Emoji stays 34.5 CSS px');
  assert.ok(Math.abs(m.sendDisc.w / 2.5 - 38) <= 0.8, 'native Send stays 38 CSS px');
  assert.ok(
    Math.abs(m.chip.w / 2.5 - 34.5) <= 0.8,
    `Sela stays native-sized at zoom (${(m.chip.w / 2.5).toFixed(2)})`,
  );
});

test('the dark Sela disc wears the native neutral surface with a legible mark', async (t) => {
  const p = await open(t);
  const m = await p.evaluate(NATIVE);
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const bg = rgb(m.bg),
    fg = rgb(m.color);
  assert.equal(bg.length, 3, `dark Sela disc is opaque neutral, got ${m.bg}`);
  const nearSend =
    Math.abs(bg[0] - 74) <= 14 && Math.abs(bg[1] - 74) <= 14 && Math.abs(bg[2] - 74) <= 14;
  assert.ok(nearSend, `dark Sela copies the native Send disc #4a4a4a, got ${m.bg}`);
  assert.equal(m.border, '0px', 'Sela adds no ring around the disc');
  assert.ok(
    Math.abs(lum(bg) - lum(fg)) > 0.35,
    `Sela mark contrasts with disc (${m.color} on ${m.bg})`,
  );
});

test('a disc painted inside a transparent native button stays intact and Sela fits it', async (t) => {
  const page = PAGE.replace(
    '<div class="disc" id="emojiDisc"><button id="emojiBtn" aria-label="Emoji">',
    '<button id="emojiBtn" aria-label="Emoji" style="width:24px;height:24px"><span id="emojiDisc" style="display:grid;place-items:center;width:34.5px;height:34.5px;border-radius:50%;background:#c1c1c1">',
  ).replace('</svg>\n  </button></div>', '</svg>\n  </span></button>');
  const p = await open(t, page);
  await p.waitForTimeout(250);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'nested native disc is not enrolled');
  assert.match(m.emojiStyle || '', /width:34\.5px/, 'nested native disc keeps its size');
  assert.ok(!/important/i.test(m.emojiStyle || ''), 'nested native disc style is not overridden');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela stays round');
  assert.ok(Math.abs(m.chip.w - 34.5) <= 0.8, 'Sela follows the nested native disc');
});

test('an oval native Send wrapper is preserved and Sela stays a circle', async (t) => {
  const page = PAGE.replace(
    '#emojiDisc{width:34.5px;height:34.5px;background:#c1c1c1}',
    '#emojiDisc{width:39px;height:40px;background:#c1c1c1}',
  )
    .replace(
      '#sendDisc{width:38px;background:#4a4a4a}',
      '#sendDisc{width:43px;height:45px;background:#fe2c55}',
    )
    .replace(
      '#chatPost{width:24px;height:24px;color:#fff}',
      '#chatPost{width:100%;height:100%;color:#fff}',
    );
  const p = await open(t, page);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'oval native Send is not enrolled');
  assert.ok(
    Math.abs(m.sendDisc.w - 43) <= 0.5 && Math.abs(m.sendDisc.h - 45) <= 0.5,
    `native Send keeps its 43x45 shape: ${JSON.stringify(m.sendDisc)}`,
  );
  assert.ok(
    Math.abs(m.emojiDisc.w - 39) <= 0.5 && Math.abs(m.emojiDisc.h - 40) <= 0.5,
    `native Emoji keeps its 39x40 shape: ${JSON.stringify(m.emojiDisc)}`,
  );
  assert.equal(m.sendStyle, null, 'oval native Send style is untouched');
  assert.equal(m.emojiStyle, null, 'native Emoji style is untouched');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela itself stays round');
});

test('a native control that is not a button is left intact', async (t) => {
  const page = PAGE.replace(
    '<div class="disc" id="emojiDisc"><button id="emojiBtn" aria-label="Emoji">',
    '<div class="disc" id="emojiDisc"><span id="emojiBtn" role="presentation">',
  ).replace('</svg>\n  </button></div>', '</svg>\n  </span></div>');
  const p = await open(t, page);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'span native control is not enrolled');
  assert.equal(m.emojiDisc.w, 34.5, 'native span wrapper stays 34.5px');
  assert.equal(m.emojiStyle, null, 'native span wrapper style untouched');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela stays round');
});

test('an Emoji whose face is the native disc stays intact while Sela fits', async (t) => {
  const face = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10.5"/><path d="M8.4 14.4a4.4 4.4 0 0 0 7.2 0"/></svg>`;
  const page = PAGE.replace(
    '<div class="disc" id="emojiDisc"><button id="emojiBtn" aria-label="Emoji">',
    `<div id="emojiDisc" style="display:grid;place-items:center;width:39px;height:40px;background:none;color:#c1c1c1"><span id="emojiBtn" role="presentation">`,
  )
    .replace(
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8.4 14.4a4.4 4.4 0 0 0 7.2 0"/></svg>',
      face,
    )
    .replace('</svg>\n  </span></div>', '</svg>\n  </span></div>');
  const p = await open(t, page);
  const m = await p.evaluate(NATIVE);
  assert.equal(m.peerMarks, 0, 'native face disc is not enrolled');
  assert.match(m.emojiStyle || '', /width:39px/, 'native face disc keeps its authored width');
  assert.match(m.emojiStyle || '', /height:40px/, 'native face disc keeps its authored height');
  assert.ok(!/important/i.test(m.emojiStyle || ''), 'native face disc style not overridden');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela stays round');
});

// The 2026 TikTok deploy (this is the shape their own DM sends use): the disc
// is not a CSS background at all - it is a filled <svg>, and the control IS
// that svg. Two discs at 60x61 and 61x61 then read as two different sizes, and
// a surface sampler that only reads backgroundColor sees nothing at all.
const SVG_PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#0f0f0f;font:14px system-ui;color:#eee}
#bar{display:flex;align-items:stretch;gap:8px;padding:16px 18px;background:#3b3b3b;border-radius:26px;line-height:38px}
#input{flex:1;min-width:80px;height:38px;outline:none}
button{padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center}
</style>
<div id="bar" data-e2e="live-chat-input-container">
  <div id="input" contenteditable="plaintext-only"></div>
  <button id="emojiBtn" aria-label="Emoji"><svg id="emojiDisc" viewBox="0 0 60 61" width="60" height="61"><circle cx="30" cy="30.5" r="28" fill="#c1c1c1"/><path d="M20 36a11 11 0 0 0 20 0" fill="none" stroke="#1a1a1a" stroke-width="2.4" stroke-linecap="round"/></svg></button>
  <button id="chatPost" data-e2e="comment-post" aria-label="Kirim"><svg id="sendDisc" viewBox="0 0 61 61" width="61" height="61"><circle cx="30.5" cy="30.5" r="30.5" fill="#606060"/><path d="M30.5 44V18M20 28l10.5-10L41 28" fill="none" stroke="#f0f0f0" stroke-width="3" stroke-linecap="round"/></svg></button>
</div>`;

test('native SVG discs stay untouched while Sela borrows their neutral paint', async (t) => {
  const p = await open(t, SVG_PAGE);
  await p.waitForTimeout(350);
  const m = await p.evaluate(() => {
    const box = (x) => {
      const b = x.getBoundingClientRect();
      return {
        w: +b.width.toFixed(2),
        h: +b.height.toFixed(2),
        cx: +(b.left + b.width / 2).toFixed(2),
        cy: +(b.top + b.height / 2).toFixed(2),
      };
    };
    const emojiSvg = document.getElementById('emojiDisc'),
      sendSvg = document.getElementById('sendDisc');
    const chip = window.composeRoot.querySelector('button.selaBtn');
    const cs = getComputedStyle(chip),
      before = getComputedStyle(chip, '::before');
    return {
      emoji: box(emojiSvg),
      send: box(sendSvg),
      chip: box(chip),
      emojiStyle: emojiSvg.getAttribute('style'),
      sendStyle: sendSvg.getAttribute('style'),
      peerMarks: document.querySelectorAll('[data-sela-peer]').length,
      chipBg: before.backgroundColor,
      border: before.borderTopWidth,
      color: cs.color,
    };
  });
  assert.equal(m.peerMarks, 0, 'native SVG discs are not enrolled');
  assert.equal(m.emojiStyle, null, 'native Emoji SVG keeps its style');
  assert.equal(m.sendStyle, null, 'native Send SVG keeps its style');
  assert.ok(
    Math.abs(m.emoji.w - 60) <= 0.5 && Math.abs(m.emoji.h - 61) <= 0.5,
    `native Emoji SVG stays 60x61: ${JSON.stringify(m.emoji)}`,
  );
  assert.ok(
    Math.abs(m.send.w - 61) <= 0.5 && Math.abs(m.send.h - 61) <= 0.5,
    `native Send SVG stays 61x61: ${JSON.stringify(m.send)}`,
  );
  assert.ok(
    Math.abs(m.chip.w - m.chip.h) <= 0.6,
    `Sela itself stays round (${m.chip.w}x${m.chip.h})`,
  );
  assert.ok(
    m.chip.w >= 20 && m.chip.w <= 40.5,
    `Sela stays within native control range, got ${m.chip.w}`,
  );
  assert.equal(
    m.chipBg,
    'rgb(96, 96, 96)',
    `Sela borrows Kirim's svg paint #606060, got ${m.chipBg}`,
  );
  assert.ok(
    m.border === '0px' || /rgba\(0, 0, 0, 0\)/.test(m.border),
    `no ring on Sela, got ${m.border}`,
  );
  assert.match(m.color, /rgba\(255, 255, 255/, 'Sela mark is light on the dark disc');
});

test('a planted margin on native controls is preserved by the native-blend mode', async (t) => {
  const page = PAGE.replace('align-items:stretch', 'align-items:flex-start').replace(
    '#sendDisc{width:38px;background:#4a4a4a}',
    '#sendDisc{width:38px;background:#4a4a4a;margin-top:6px}',
  );
  const p = await open(t, page);
  await p.waitForTimeout(350);
  const m = await p.evaluate(NATIVE);
  const margin = await p.evaluate(
    () => getComputedStyle(document.getElementById('sendDisc')).marginTop,
  );
  assert.equal(m.peerMarks, 0, 'native controls are not enrolled');
  assert.equal(margin, '6px', `native planted margin stays untouched, got ${margin}`);
  assert.equal(m.sendStyle, null, 'native Send wrapper style stays untouched');
  assert.equal(m.sendDisc.w, 38, 'native Send width stays 38px');
  assert.ok(m.chip && Math.abs(m.chip.w - m.chip.h) <= 0.5, 'Sela stays round');
});

// The 2026-12-22 composer: the trailing slot is TWO different controls at
// different moments - a bare heart OUTSIDE the pill when the field is empty,
// and an arrow disc INSIDE the pill once there is text. Reshaping the heart,
// or eating the send control's own inset, is what broke the love and clipped
// the arrow.
const LOVE_PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1e1e1e;font:14px system-ui;color:#eee}
#bar{display:flex;align-items:center;gap:8px;width:640px;padding:8px 10px;background:#1e1e1e}
#pill{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;background:#3b3b3b;border-radius:999px;padding:4px 8px}
#input{flex:1 1 auto;min-width:0;height:30px;outline:none}
button{padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
#sendBtn{width:25px;height:25px;margin-right:6px}
#likeBtn{width:24px;height:24px}
</style>
<div id="bar" data-e2e="live-chat-input-container">
  <div id="pill"><div id="input" contenteditable="plaintext-only"></div>
    <button id="emojiBtn" aria-label="Emoji"><svg id="emojiDisc" viewBox="0 0 60 61" width="60" height="61"><circle cx="30" cy="30.5" r="30" fill="#c1c1c1"/><path d="M20 37a11 11 0 0 0 20 0" fill="none" stroke="#1a1a1a" stroke-width="3" stroke-linecap="round"/><circle cx="22" cy="24" r="2.6" fill="#1a1a1a"/><circle cx="38" cy="24" r="2.6" fill="#1a1a1a"/></svg></button>
  </div>
  <button id="likeBtn" data-e2e="room-chat-like-btn" aria-label="Suka"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 21s-7.5-4.6-9.3-9A5.6 5.6 0 0 1 12 6.6 5.6 5.6 0 0 1 21.3 12c-1.8 4.4-9.3 9-9.3 9z" fill="#fe2c55"/></svg></button>
</div>`;

const typeSend = () => {
  const pill = document.getElementById('pill');
  const btn = document.createElement('button');
  btn.id = 'sendBtn';
  btn.dataset.e2e = 'comment-post';
  btn.setAttribute('aria-label', 'Kirim');
  btn.innerHTML =
    '<svg id="sendDisc" viewBox="0 0 61 61" width="25" height="25"><circle cx="30.5" cy="30.5" r="30.5" fill="#606060"/><path d="M30.5 44V18M20 28l10.5-10L41 28" fill="none" stroke="#f0f0f0" stroke-width="4" stroke-linecap="round"/></svg>';
  pill.appendChild(btn);
  document.getElementById('likeBtn').style.display = 'none';
  document.querySelector('[data-sela-compose]'); // chip host stays where it is
};
const typeClear = () => {
  document.getElementById('sendBtn')?.remove();
  // remove the attribute rather than setting display:'' - an empty style
  // attribute would make the "heart keeps its own style" check lie
  document.getElementById('likeBtn').removeAttribute('style');
};

test('the like button is never resized, moved or claimed by us', async (t) => {
  const p = await open(t, LOVE_PAGE);
  await p.waitForTimeout(300);
  const before = await p.evaluate(() => {
    const r = document.getElementById('likeBtn').getBoundingClientRect();
    return {
      w: +r.width.toFixed(1),
      h: +r.height.toFixed(1),
      cx: +(r.left + r.width / 2).toFixed(1),
      cy: +(r.top + r.height / 2).toFixed(1),
      style: document.getElementById('likeBtn').getAttribute('style'),
      peer: document.getElementById('likeBtn').hasAttribute('data-sela-peer'),
    };
  });
  await p.evaluate(typeSend);
  await p.waitForTimeout(400);
  await p.evaluate(typeClear);
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => {
    const r = document.getElementById('likeBtn').getBoundingClientRect();
    return {
      w: +r.width.toFixed(1),
      h: +r.height.toFixed(1),
      cx: +(r.left + r.width / 2).toFixed(1),
      cy: +(r.top + r.height / 2).toFixed(1),
      style: document.getElementById('likeBtn').getAttribute('style'),
      peer: document.getElementById('likeBtn').hasAttribute('data-sela-peer'),
    };
  });
  assert.equal(after.peer, false, 'the heart must never carry our peer marker');
  // no inline declaration of ours may appear on it; an empty style attribute
  // left behind by the test's own hide/unhide is equivalent to none at all
  const decl = (s) => String(s || '').trim();
  assert.equal(
    decl(after.style),
    decl(before.style),
    `the heart must keep its own style: ${before.style} -> ${after.style}`,
  );
  assert.ok(
    !/width|height|margin|padding|display/.test(decl(after.style)),
    `the heart must not receive geometry from us: ${after.style}`,
  );
  for (const k of ['w', 'h', 'cx', 'cy']) {
    assert.ok(
      Math.abs(after[k] - before[k]) <= 0.5,
      `the heart ${k} moved: ${before[k]} -> ${after[k]}`,
    );
  }
});

test('the send disc keeps TikTok own inset inside the pill', async (t) => {
  const p = await open(t, LOVE_PAGE);
  await p.waitForTimeout(300);
  await p.evaluate(typeSend);
  await p.waitForTimeout(450);
  const m = await p.evaluate(() => {
    const pill = document.getElementById('pill').getBoundingClientRect();
    const disc = document.getElementById('sendDisc').getBoundingClientRect();
    const chip = window.composeRoot.querySelector('button.selaBtn').getBoundingClientRect();
    return {
      pillRight: +pill.right.toFixed(1),
      discRight: +disc.right.toFixed(1),
      inset: +(pill.right - disc.right).toFixed(1),
      disc: +disc.width.toFixed(1),
      discH: +disc.height.toFixed(1),
      chip: +chip.width.toFixed(1),
      chipCy: +(chip.top + chip.height / 2).toFixed(1),
      discCy: +(disc.top + disc.height / 2).toFixed(1),
    };
  });
  assert.ok(m.inset >= 4, `the send disc must stay inside the pill, inset ${m.inset}px`);
  assert.ok(Math.abs(m.disc - 25) <= 0.6, `native Send keeps its 25px width, got ${m.disc}`);
  assert.ok(Math.abs(m.disc - m.discH) <= 0.6, `native Send stays round, got ${m.disc}x${m.discH}`);
  assert.ok(m.chip >= 20 && m.chip <= 40.5, `Sela follows the native control scale (${m.chip}px)`);
  assert.ok(
    Math.abs(m.discCy - m.chipCy) <= 0.6,
    `Sela sits on Send's centre line: disc ${m.discCy} vs chip ${m.chipCy}`,
  );
});

// The 2026-12-21 real TikTok LIVE screenshot (@user6816510888241/live):
//   * #bar is a flex-start row holding #pill (32px tall, rgba(255,255,255,.13))
//     on the left and a separate circular Like disc (30x29.5px, same translucent
//     dark surface) on the right;
//   * the Like control is a plain <div> with hashed classes (no aria-label or
//     data-e2e), and its <svg> carries an invisible <rect width="24" height="24"
//     fill="none"/> plus a <path> heart shifted right (+0.5u) and up (-0.4u);
//   * inside #pill, Emoji is a <div> whose <svg fill="#fff"> paints a #c1c1c1
//     face, and no Send button exists until text is typed.
const REAL_2026_LIKE_PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1e1e1e;font:14px system-ui;color:#eee}
#bar{display:flex;align-items:flex-start;gap:6px;width:237px;padding:10px;background:#1e1e1e}
#pill{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;height:32px;box-sizing:border-box;background:rgba(255,255,255,.13);border-radius:999px;padding:0 7px 0 12px}
#input{flex:1 1 auto;min-width:0;height:20px;line-height:20px;outline:none}
#emojiSlot{display:flex;align-items:center;justify-content:center;flex:0 0 auto;cursor:pointer}
#likeSlot{display:flex;align-items:center;justify-content:center;width:30px;height:29.5px;border-radius:50%;background:rgba(255,255,255,.13);flex:0 0 auto;cursor:pointer}
#sendBtn{padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;flex:0 0 auto;cursor:pointer}
</style>
<div id="bar" data-e2e="live-chat-input-container">
  <div id="pill">
    <div id="input" contenteditable="plaintext-only"></div>
    <div id="emojiSlot" class="tiktok-1x9emoji"><svg id="emojiSvg" viewBox="0 0 24 24" width="21" height="21" fill="#ffffff"><rect width="24" height="24" fill="none"/><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-3.2 6.8a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zm6.4 0a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM12 17.5c-2.3 0-4.2-1.5-4.7-3.5h9.4c-.5 2-2.4 3.5-4.7 3.5z" fill="#c1c1c1"/></svg></div>
  </div>
  <div id="likeSlot" class="tiktok-8k2like"><svg id="likeSvg" viewBox="0 0 24 24" width="19" height="19" fill="none"><rect width="24" height="24" fill="none"/><path id="heartPath" d="M12.55 19.35s-7.45-4.55-9.25-8.95a5.45 5.45 0 0 1 9.25-4.75 5.45 5.45 0 0 1 9.25 4.75c-1.8 4.4-9.25 8.95-9.25 8.95z" fill="#fe2c55"/></svg></div>
</div>`;

const measureRealLike = () => {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      w: r.width,
      h: r.height,
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
    };
  };
  const pill = box(document.getElementById('pill'));
  const emojiSlot = box(document.getElementById('emojiSlot'));
  const emojiPath = box(document.querySelector('#emojiSvg path'));
  const chipEl = window.composeRoot.querySelector('button.selaBtn');
  const chip = box(chipEl);
  const chipBg = getComputedStyle(chipEl, '::before').backgroundColor;
  const hostInPill = document
    .getElementById('pill')
    .contains(document.querySelector('[data-sela-compose]'));
  const likeDisc = box(document.getElementById('likeSlot'));
  const heart = box(document.getElementById('heartPath'));
  return { pill, emojiSlot, emojiPath, chip, chipBg, hostInPill, likeDisc, heart };
};

test('the circular like button aligns with the pill and centres its heart optically and horizontally, at 1x and 337.5% zoom', async (t) => {
  const p = await open(t, REAL_2026_LIKE_PAGE);
  await p.waitForTimeout(350);
  for (const [label, zoom] of [
    ['1x', 1],
    ['337.5% zoom', 3.375],
  ]) {
    if (zoom !== 1) {
      await p.evaluate(async (z) => {
        document.body.style.zoom = String(z);
        window.dispatchEvent(new Event('resize'));
        await new Promise((r) => setTimeout(r, 150));
      }, zoom);
      await p.waitForTimeout(350);
    }
    const m = await p.evaluate(measureRealLike);
    const tol = 0.65 * zoom;
    assert.equal(
      m.hostInPill,
      true,
      `${label}: Sela chip must mount inside #pill, never next to #likeSlot`,
    );
    assert.equal(
      m.chipBg,
      'rgb(193, 193, 193)',
      `${label}: Sela chip must wear Emoji's #c1c1c1 disc, not ${m.chipBg}`,
    );
    assert.ok(
      Math.abs(m.chip.w - m.emojiSlot.w) <= 0.9 * zoom,
      `${label}: Sela (${m.chip.w.toFixed(2)}) follows the native Emoji control box (${m.emojiSlot.w.toFixed(2)})`,
    );
    assert.ok(
      Math.abs(m.likeDisc.w - m.likeDisc.h) <= tol,
      `${label}: Like disc must be round, got ${m.likeDisc.w.toFixed(2)}x${m.likeDisc.h.toFixed(2)}`,
    );
    assert.ok(
      m.likeDisc.w >= 28 * zoom && m.likeDisc.w <= 33 * zoom,
      `${label}: Like disc keeps its own outer scale, got ${m.likeDisc.w.toFixed(2)}`,
    );
    assert.ok(
      Math.abs(m.likeDisc.cy - m.pill.cy) <= tol,
      `${label}: Like disc cy (${m.likeDisc.cy.toFixed(2)}) must sit on pill cy (${m.pill.cy.toFixed(2)})`,
    );
    assert.ok(
      Math.abs(m.heart.cx - m.likeDisc.cx) <= tol,
      `${label}: Heart cx (${m.heart.cx.toFixed(2)}) must sit on Like disc cx (${m.likeDisc.cx.toFixed(2)})`,
    );
    const wantHeartCy = m.likeDisc.cy + 0.03 * m.heart.h;
    assert.ok(
      Math.abs(m.heart.cy - wantHeartCy) <= 0.85 * zoom,
      `${label}: Heart cy (${m.heart.cy.toFixed(2)}) must sit on optical centre (${wantHeartCy.toFixed(2)}), disc cy=${m.likeDisc.cy.toFixed(2)}`,
    );
  }
});

test('like heart stays centred across type/send-swap/clear re-renders and restores cleanly on stop', async (t) => {
  const p = await open(t, REAL_2026_LIKE_PAGE);
  await p.waitForTimeout(350);
  // Simulate typing: Send disc mounts inside #pill, Like slot hides
  await p.evaluate(() => {
    const pill = document.getElementById('pill');
    const btn = document.createElement('button');
    btn.id = 'sendBtn';
    btn.dataset.e2e = 'comment-post';
    btn.setAttribute('aria-label', 'Kirim');
    btn.innerHTML =
      '<svg id="sendDisc" viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="12" fill="#fe2c55"/><path d="M12 17V7M8 11l4-4 4 4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
    pill.appendChild(btn);
    document.getElementById('likeSlot').style.display = 'none';
  });
  await p.waitForTimeout(350);
  // Simulate clearing text: Send unmounts, React replaces #likeSlot with a fresh node
  await p.evaluate(() => {
    document.getElementById('sendBtn')?.remove();
    const old = document.getElementById('likeSlot');
    const fresh = old.cloneNode(true);
    fresh.removeAttribute('style');
    for (const n of fresh.querySelectorAll('*')) n.removeAttribute('style');
    old.replaceWith(fresh);
  });
  await p.waitForTimeout(400);
  const m = await p.evaluate(measureRealLike);
  assert.equal(m.hostInPill, true, 'chip stays inside #pill after clear');
  assert.ok(
    Math.abs(m.likeDisc.cy - m.pill.cy) <= 0.65,
    `Like disc cy ${m.likeDisc.cy.toFixed(2)} vs pill cy ${m.pill.cy.toFixed(2)}`,
  );
  assert.ok(
    Math.abs(m.heart.cx - m.likeDisc.cx) <= 0.65,
    `Heart cx ${m.heart.cx.toFixed(2)} vs disc cx ${m.likeDisc.cx.toFixed(2)}`,
  );
  assert.ok(
    Math.abs(m.heart.cy - (m.likeDisc.cy + 0.03 * m.heart.h)) <= 0.85,
    'Heart optical cy preserved after React node swap',
  );
  // Stop session -> all inline overrides on #likeSlot and its SVG are cleanly removed
  await p.evaluate(() => command({ type: 'stop' }));
  await p.waitForTimeout(250);
  const clean = await p.evaluate(() => ({
    slotStyle: document.getElementById('likeSlot').getAttribute('style'),
    svgStyle: document.getElementById('likeSvg').getAttribute('style'),
    pathStyle: document.getElementById('heartPath').getAttribute('style'),
  }));
  assert.deepEqual(clean, { slotStyle: null, svgStyle: null, pathStyle: null });
});

// Exact verbatim HTML inspected via Chrome DevTools on live TikTok LIVE
// (`tiktok.com/@purxviola_/live`, 2026-12-21):
//   * Outer row `div.flex.items-center.justify-between.p-8.gap-8` has NO
//     `data-e2e="live-chat-input-container"` attribute;
//   * Native TikTok puts `w-[38px] h-[38px]` (`[data-e2e="room-chat-like-btn"]`)
//     inside uncentred block wrappers `div.relative.w-40.h-40` (40x40) ->
//     `div[aria-haspopup="dialog"]` (40x38), shifting the disc -1px left and
//     -1px up in native TikTok itself;
//   * Inner wrapper carries inline `style="width: 24px; height: 24px; transform: none;"`
//     (and React re-applies it on state ticks), while `<svg width="1em" height="1em"
//     font-size="24px" viewBox="0 0 48 48">` defaults to inline layout;
//   * Emoji inside the pill uses `fill="currentColor"` with Tailwind class
//     `text-color-UIShapeSecondary` (`#c1c1c1`).
const LIVE_DEVTOOLS_LIKE_PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1e1e1e;font:14px Arial,Tahoma,sans-serif;color:#eee}
*,:after,:before{box-sizing:border-box}
.composer-col{display:flex;flex-direction:column;min-width:0;flex:1;width:336px}
.flex{display:flex}.items-center{align-items:center}.justify-between{justify-content:space-between}.justify-center{justify-content:center}
.p-8{padding:8px}.gap-8{gap:8px}.relative{position:relative}.absolute{position:absolute}.top-0{top:0}.left-0{left:0}.w-full{width:100%}.h-full{height:100%}
.w-40{width:40px}.h-40{height:40px}.w-\\[38px\\]{width:38px}.h-\\[38px\\]{height:38px}.rounded-full{border-radius:9999px}.cursor-pointer{cursor:pointer}
.bg-UIShapeNeutral4{background-color:rgba(255,255,255,.12)}
[class*="hover:bg-UIShapeNeutral3"]:hover{background-color:rgba(255,255,255,.18)}
.text-color-UIShapePrimary{color:#fe2c55}
.text-color-UIShapeSecondary{color:#c1c1c1}
#pill{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;height:40px;background:rgba(255,255,255,.12);border-radius:9999px;padding:0 10px 0 14px}
#input{flex:1 1 auto;min-width:0;height:22px;line-height:22px;outline:none}
#emojiWrap{display:flex;align-items:center;justify-content:center;width:24px;height:24px;cursor:pointer}
/* Hostile TikTok utility/animation rule trying to skew SVG even with !important */
[data-e2e="room-chat-like-btn"] svg{display:inline!important;margin-left:1.5px!important;margin-top:-1px!important}
</style>
<div class="composer-col">
  <div id="outerRow" class="flex items-center justify-between p-8 gap-8">
    <div id="pill" class="DivChatInput">
      <div id="input" class="DivEditor" contenteditable="plaintext-only"></div>
      <div id="emojiGroup" style="display:flex;align-items:center"><div id="emojiWrap" style="width: 24px; height: 24px;"><svg id="emojiSvg" fill="currentColor" class="text-color-UIShapeSecondary" font-size="22px" viewBox="0 0 24 24" width="1em" height="1em"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-3.2 6.8a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zm6.4 0a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM12 17.5c-2.3 0-4.2-1.5-4.7-3.5h9.4c-.5 2-2.4 3.5-4.7 3.5z"></path></svg></div></div>
    </div>
    <div id="likeCol">
      <div id="likeSlot40" class="relative w-40 h-40" style="z-index: 15;">
        <div id="likeRippleBg" class="absolute top-0 left-0 w-full h-full" style="z-index: -1;"></div>
        <div class="" aria-expanded="false" aria-haspopup="dialog"><div class="w-[38px] h-[38px] rounded-full flex justify-center items-center bg-UIShapeNeutral4 hover:bg-UIShapeNeutral3 cursor-pointer" data-e2e="room-chat-like-btn"><div style="width: 24px; height: 24px; transform: none;"><svg fill="currentColor" class="text-color-UIShapePrimary" font-size="24px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><path d="M24 9.44c3.2-4.03 7.61-5.56 12-4.67 2.31.47 5.59 2.28 7.75 5.48 2.26 3.32 3.21 7.99.98 13.85-1.75 4.57-5.5 8.83-9.28 12.2a56.6 56.6 0 0 1-10.52 7.47l-.93.49-.93-.49a56.6 56.6 0 0 1-10.52-7.47c-3.78-3.37-7.53-7.63-9.28-12.2-2.24-5.86-1.28-10.53.98-13.85C6.4 7.05 9.69 5.24 12 4.77c4.39-.9 8.8.64 12 4.67Z"></path></svg></div></div></div>
      </div>
    </div>
  </div>
</div>`;

test('overwrites native off-centre TikTok [data-e2e="room-chat-like-btn"] DOM using !important across zooms and React inline-style resets', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  const measure = () =>
    p.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const pill = box(document.getElementById('pill'));
      const slot40 = box(document.getElementById('likeSlot40'));
      const ripple = box(document.getElementById('likeRippleBg'));
      const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const iconBoxEl = discEl.firstElementChild;
      const svgEl = discEl.querySelector('svg');
      const pathEl = svgEl.querySelector('path');
      const chipEl = window.composeRoot.querySelector('button.selaBtn');
      const likeStyle = document.querySelector('style[data-sela-like-style]');
      const cssRules = likeStyle?.sheet ? Array.from(likeStyle.sheet.cssRules) : [];
      const cssImportant =
        cssRules.length > 0 &&
        cssRules.every(
          (r) =>
            !r.style ||
            Array.from(r.style).every((p) => r.style.getPropertyPriority(p) === 'important'),
        );
      return {
        pill,
        slot40,
        ripple,
        disc: box(discEl),
        iconBox: box(iconBoxEl),
        svg: box(svgEl),
        heart: box(pathEl),
        chipBg: getComputedStyle(chipEl, '::before').backgroundColor,
        hostInPill: document
          .getElementById('pill')
          .contains(document.querySelector('[data-sela-compose]')),
        discWidthPriority: discEl.style.getPropertyPriority('width'),
        discHeightPriority: discEl.style.getPropertyPriority('height'),
        discDisplay: getComputedStyle(discEl).display,
        iconBoxDisplay: getComputedStyle(iconBoxEl).display,
        discTranslatePriority: discEl.style.getPropertyPriority('translate'),
        cssImportant,
        svgDisplay: getComputedStyle(svgEl).display,
        svgMarginLeft: getComputedStyle(svgEl).marginLeft,
        svgTransformPriority: svgEl.style.getPropertyPriority('transform'),
        svgTranslatePriority: svgEl.style.getPropertyPriority('translate'),
      };
    });

  for (const [label, zoom] of [
    ['80% zoom (@purxviola_)', 0.8],
    ['100% zoom', 1],
    ['202% zoom (@lxyals)', 2.02],
  ]) {
    await p.evaluate(async (z) => {
      document.body.style.zoom = String(z);
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 150));
    }, zoom);
    await p.waitForTimeout(250);
    const m = await measure();
    const tol = 0.55 * zoom;
    assert.equal(m.hostInPill, true, `${label}: Sela chip stays inside #pill`);
    assert.equal(
      m.chipBg,
      'rgb(193, 193, 193)',
      `${label}: Sela adopts Emoji currentColor #c1c1c1, got ${m.chipBg}`,
    );
    assert.equal(m.discWidthPriority, '', `${label}: native square Love keeps its own width`);
    assert.equal(m.discHeightPriority, '', `${label}: native square Love keeps its own height`);
    assert.ok(
      Math.abs(m.disc.w - m.disc.h) <= 0.5 * zoom && Math.abs(m.disc.w / zoom - 38) <= 0.6,
      `${label}: native 38x38 Love disc stays untouched, got ${m.disc.w}x${m.disc.h}`,
    );
    assert.equal(m.discDisplay, 'flex', `${label}: native disc flex layout is preserved`);
    assert.equal(
      m.iconBoxDisplay,
      'block',
      `${label}: Sela must not override the icon wrapper display`,
    );
    assert.equal(
      m.discTranslatePriority,
      'important',
      `${label}: disc alignment must use translate !important`,
    );
    assert.equal(
      m.cssImportant,
      true,
      `${label}: every injected stylesheet declaration must carry !important`,
    );
    assert.equal(
      m.svgDisplay,
      'inline',
      `${label}: Sela must not override the SVG display (hide/show stays native)`,
    );
    assert.equal(
      m.svgMarginLeft,
      '0px',
      `${label}: hostile margin-left on SVG must be zeroed with !important`,
    );
    assert.equal(
      m.svgTranslatePriority,
      'important',
      `${label}: heart optical offset must use translate !important`,
    );
    assert.equal(m.svgTransformPriority, '', `${label}: Sela must leave transform to TikTok`);
    assert.ok(
      Math.abs(m.ripple.w - m.slot40.w) <= 0.5 * zoom &&
        Math.abs(m.ripple.h - m.slot40.h) <= 0.5 * zoom,
      `${label}: absolute z-index:-1 ripple layer keeps full 40x40 slot size`,
    );
    assert.ok(
      Math.abs(m.disc.cx - m.slot40.cx) <= tol,
      `${label}: 38px disc cx (${m.disc.cx.toFixed(2)}) must be centred inside 40px slot cx (${m.slot40.cx.toFixed(2)})`,
    );
    assert.ok(
      Math.abs(m.disc.cy - m.pill.cy) <= tol,
      `${label}: 38px disc cy (${m.disc.cy.toFixed(2)}) must sit on 40px pill cy (${m.pill.cy.toFixed(2)})`,
    );
    assert.ok(
      Math.abs(m.heart.cx - m.disc.cx) <= tol,
      `${label}: heart ink cx (${m.heart.cx.toFixed(2)}) must sit dead-centre on disc cx (${m.disc.cx.toFixed(2)})`,
    );
    const wantCy = m.disc.cy + 0.03 * m.heart.h;
    assert.ok(
      Math.abs(m.heart.cy - wantCy) <= 0.65 * zoom,
      `${label}: heart ink cy (${m.heart.cy.toFixed(2)}) must sit on optical centre (${wantCy.toFixed(2)}), disc cy=${m.disc.cy.toFixed(2)}`,
    );
  }

  // Simulate React/Framer-Motion re-writing inline style="width: 24px; height: 24px; transform: none;"
  await p.evaluate(() => {
    document.body.style.zoom = '1';
    window.dispatchEvent(new Event('resize'));
    const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const iconWrap = discEl.firstElementChild;
    iconWrap.setAttribute('style', 'width: 24px; height: 24px; transform: none;');
  });
  await p.waitForTimeout(250);
  const afterReact = await measure();
  assert.ok(
    Math.abs(afterReact.disc.cx - afterReact.slot40.cx) <= 0.55,
    'disc stays centred in 40x40 slot after React inline style reset',
  );
  assert.ok(
    Math.abs(afterReact.disc.cy - afterReact.pill.cy) <= 0.55,
    'disc stays centred on pill after React inline style reset',
  );
  assert.ok(
    Math.abs(afterReact.heart.cx - afterReact.disc.cx) <= 0.55,
    'heart cx stays centred after React inline style reset',
  );
  assert.ok(
    Math.abs(afterReact.heart.cy - (afterReact.disc.cy + 0.03 * afterReact.heart.h)) <= 0.65,
    'heart optical cy stays centred after React inline style reset',
  );

  // Clean teardown on stop: restores TikTok's exact original attributes
  await p.evaluate(() => command({ type: 'stop' }));
  await p.waitForTimeout(250);
  const restored = await p.evaluate(() => {
    const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const iconWrap = discEl.firstElementChild;
    const svgEl = discEl.querySelector('svg');
    return {
      styleTag: Boolean(document.querySelector('style[data-sela-like-style]')),
      likeAttrs: document.querySelectorAll(
        '[data-sela-like-slot],[data-sela-like-wrap],[data-sela-like-disc],[data-sela-like-icon-box],[data-sela-like-svg]',
      ).length,
      discStyle: discEl.getAttribute('style'),
      iconWrapStyle: iconWrap.getAttribute('style'),
      svgStyle: svgEl.getAttribute('style'),
      slot40Style: document.getElementById('likeSlot40').getAttribute('style'),
    };
  });
  assert.equal(restored.styleTag, false, 'injected <style data-sela-like-style> removed on stop');
  assert.equal(restored.likeAttrs, 0, 'all data-sela-like-* markers removed on stop');
  assert.equal(restored.discStyle, null, 'disc inline style cleanly removed');
  assert.equal(restored.svgStyle, null, 'svg inline style cleanly removed');
  assert.equal(restored.slot40Style, 'z-index: 15;', 'slot40 keeps its original z-index: 15;');
  assert.equal(
    restored.iconWrapStyle,
    'width: 24px; height: 24px; transform: none;',
    'iconWrap keeps TikTok original inline style',
  );
});

test('like heart keeps native transform animation alive and centres with translate, not transform', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  const rest = await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild;
    const svg = disc.querySelector('svg');
    const slot40 = document.getElementById('likeSlot40');
    return {
      svgTransformPriority: svg.style.getPropertyPriority('transform'),
      svgTranslatePriority: svg.style.getPropertyPriority('translate'),
      svgTranslate: svg.style.getPropertyValue('translate'),
      svgDisplay: getComputedStyle(svg).display,
      svgMarginLeft: getComputedStyle(svg).marginLeft,
      iconDisplay: getComputedStyle(icon).display,
      iconTransformPriority: icon.style.getPropertyPriority('transform'),
      slotTransformPriority: slot40.style.getPropertyPriority('transform'),
      discTransformPriority: disc.style.getPropertyPriority('transform'),
      discTranslatePriority: disc.style.getPropertyPriority('translate'),
      discTranslate: disc.style.getPropertyValue('translate'),
    };
  });
  assert.equal(
    rest.svgTransformPriority,
    '',
    'Sela must not write transform with !important on the heart SVG',
  );
  assert.equal(
    rest.svgTranslatePriority,
    'important',
    'Sela must apply the optical nudge through translate !important',
  );
  assert.match(rest.svgTranslate, /px/, 'heart SVG carries a measured translate offset');
  assert.equal(
    rest.svgDisplay,
    'inline',
    'Sela must not override the hostile SVG display; hide/show stays native',
  );
  assert.equal(
    rest.svgMarginLeft,
    '0px',
    'CSS !important must neutralise the hostile !important margin rule',
  );
  assert.equal(rest.iconDisplay, 'block', 'Sela must not override the icon wrapper display');
  assert.equal(
    rest.iconTransformPriority,
    '',
    'Sela must leave the icon wrapper transform free for TikTok animation',
  );
  assert.equal(rest.slotTransformPriority, '', 'Sela must not override the 40x40 slot transform');
  assert.equal(rest.discTransformPriority, '', 'Sela must not override the disc transform');
  assert.equal(
    rest.discTranslatePriority,
    'important',
    'disc alignment is applied with the individual translate property',
  );
  assert.match(
    rest.discTranslate,
    /^(none|.*px)$/,
    'disc translate is either a measured offset or an explicit none (40px disc fills the 40px slot)',
  );

  // Native click + hover + the burst-heart sibling seen in Screenshot-685 stay alive.
  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    window.__likeClicks = 0;
    disc.addEventListener('click', () => {
      window.__likeClicks++;
    });
    const burst = document.createElement('div');
    burst.id = 'likeBurst';
    burst.style.cssText =
      'position:absolute;left:50%;top:-22px;width:17px;height:14px;transform:translateX(-50%);pointer-events:none;';
    burst.innerHTML =
      '<svg viewBox="0 0 17 14" width="17" height="14"><path d="M8.5 13S1 8.6.3 4.8A3.7 3.7 0 0 1 8.5 3a3.7 3.7 0 0 1 8.2 1.8C16 8.6 8.5 13 8.5 13Z" fill="#fe2c55"/></svg>';
    document.getElementById('likeSlot40').append(burst);
  });
  await p.click('[data-e2e="room-chat-like-btn"]');
  await p.mouse.move(0, 0);
  await p.waitForTimeout(100);
  const beforeHover = await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    return getComputedStyle(disc).backgroundColor;
  });
  await p.hover('[data-e2e="room-chat-like-btn"]');
  const fx = await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const burst = document.getElementById('likeBurst');
    const slot40 = document.getElementById('likeSlot40');
    return {
      clicks: window.__likeClicks,
      hoverBg: getComputedStyle(disc).backgroundColor,
      burstW: burst.getBoundingClientRect().width,
      burstTop: burst.getBoundingClientRect().top,
      slotTop: slot40.getBoundingClientRect().top,
      overflow: getComputedStyle(slot40).overflow,
    };
  });
  assert.equal(fx.clicks, 1, 'click still reaches the like control');
  assert.notEqual(fx.hoverBg, beforeHover, 'native hover background still changes');
  assert.ok(fx.burstW >= 16, 'burst heart renders at full size');
  assert.ok(fx.burstTop < fx.slotTop, 'burst heart is not clipped into the disc');
  assert.equal(fx.overflow, 'visible', 'slot keeps overflow visible for the burst heart');

  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild;
    window.__likeAnim = icon.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
      { duration: 900, iterations: Infinity },
    );
  });
  await p.waitForTimeout(180);
  const mid = await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild;
    const anims = icon.getAnimations();
    const tf = getComputedStyle(icon).transform;
    const m = tf && tf !== 'none' ? tf.match(/matrix\(([^)]+)\)/) : null;
    return {
      transform: tf,
      animations: anims.length,
      running: anims.some((a) => a.playState === 'running'),
      scale: m ? Number(m[1].split(',')[0]) : null,
    };
  });
  assert.ok(mid.animations >= 1 && mid.running, 'the native like animation must keep running');
  assert.notEqual(
    mid.transform,
    'none',
    '!important overrides must not freeze the like transform animation',
  );
  assert.ok(
    mid.scale !== null && mid.scale > 1.02,
    `mid-animation scale should be visible, got ${mid.transform}`,
  );

  await p.evaluate(() => {
    window.__likeAnim?.cancel();
    delete window.__likeAnim;
  });
  await p.waitForTimeout(150);

  const measure = () =>
    p.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const svgEl = discEl.querySelector('svg');
      return {
        disc: box(discEl),
        heart: box(svgEl.querySelector('path')),
        slot40: box(document.getElementById('likeSlot40')),
        pill: box(document.getElementById('pill')),
        svgTranslate: svgEl.style.getPropertyValue('translate'),
        svgTranslatePriority: svgEl.style.getPropertyPriority('translate'),
        svgTransformPriority: svgEl.style.getPropertyPriority('transform'),
      };
    });
  const afterAnim = await measure();
  assert.ok(
    Math.abs(afterAnim.disc.cx - afterAnim.slot40.cx) <= 0.5,
    'disc stays centred in its 40x40 slot',
  );
  assert.ok(
    Math.abs(afterAnim.disc.cy - afterAnim.pill.cy) <= 0.5,
    'disc stays on the pill centre line',
  );
  assert.ok(
    Math.abs(afterAnim.heart.cx - afterAnim.disc.cx) <= 0.5,
    'heart stays horizontally centred after animation',
  );
  assert.ok(
    Math.abs(afterAnim.heart.cy - (afterAnim.disc.cy + 0.03 * afterAnim.heart.height)) <= 0.5,
    'heart stays optically centred after animation',
  );

  // A deliberately displaced heart must be pulled back by the closed loop.
  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const svg = disc.querySelector('svg');
    svg.querySelector('path').setAttribute('transform', 'translate(6 -8)');
    svg.setAttribute('style', ''); // simulate React dropping our inline correction
    window.dispatchEvent(new Event('resize'));
  });
  await p.waitForTimeout(250);
  const shifted = await measure();
  assert.ok(
    Math.abs(shifted.heart.cx - shifted.disc.cx) <= 0.25,
    `displaced heart cx must be corrected to <=0.25px, off by ${(shifted.heart.cx - shifted.disc.cx).toFixed(2)}`,
  );
  assert.ok(
    Math.abs(shifted.heart.cy - (shifted.disc.cy + 0.03 * shifted.heart.height)) <= 0.25,
    `displaced heart cy must be corrected to <=0.25px, off by ${(shifted.heart.cy - (shifted.disc.cy + 0.03 * shifted.heart.height)).toFixed(2)}`,
  );
  assert.equal(shifted.svgTranslatePriority, 'important');
  assert.equal(shifted.svgTransformPriority, '');
});

test('like sync settles without a self-triggered MutationObserver loop and idle style churn', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(400);
  const report = await p.evaluate(async () => {
    const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = discEl.firstElementChild;
    const svg = discEl.querySelector('svg');
    const slot40 = document.getElementById('likeSlot40');
    icon.setAttribute('style', 'width: 24px; height: 24px; transform: none;');
    svg.setAttribute('style', ''); // both must be repaired, then everything must go quiet
    await new Promise((r) => setTimeout(r, 160));
    let mutations = 0;
    const seen = [];
    const mo = new MutationObserver((records) => {
      mutations += records.length;
      if (seen.length < 6)
        for (const r of records)
          seen.push(`${r.type}:${r.target.tagName || ''}.${r.attributeName || ''}`);
    });
    mo.observe(slot40, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    await new Promise((r) => setTimeout(r, 400));
    mo.disconnect();
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
      };
    };
    return {
      mutations,
      seen,
      disc: box(discEl),
      heart: box(svg.querySelector('path')),
      slot40: box(slot40),
      pill: box(document.getElementById('pill')),
      svgTranslatePriority: svg.style.getPropertyPriority('translate'),
    };
  });
  assert.ok(
    report.mutations <= 2,
    `sync must settle after React restyles; saw ${report.mutations} style mutations (${report.seen.join(', ')})`,
  );
  assert.ok(
    Math.abs(report.disc.cx - report.slot40.cx) <= 0.55,
    'disc remains centred in the 40x40 slot after settling',
  );
  assert.ok(
    Math.abs(report.disc.cy - report.pill.cy) <= 0.55,
    'disc remains on the pill centre line after settling',
  );
  assert.ok(
    Math.abs(report.heart.cx - report.disc.cx) <= 0.55,
    'heart remains horizontally centred after settling',
  );
  assert.ok(
    Math.abs(report.heart.cy - (report.disc.cy + 0.03 * report.heart.height)) <= 0.65,
    'heart remains optically centred after settling',
  );
  assert.equal(
    report.svgTranslatePriority,
    'important',
    'inline translate correction is restored by the sync',
  );
});

test('fallback like detection without data-e2e still finds and centres the painted heart disc', async (t) => {
  const page = LIVE_DEVTOOLS_LIKE_PAGE.replace(' data-e2e="room-chat-like-btn"', '');
  const p = await open(t, page);
  await p.waitForTimeout(400);
  const m = await p.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
      };
    };
    const discEl = document.querySelector('#likeSlot40 [aria-haspopup="dialog"] > div');
    const svgEl = discEl.querySelector('svg');
    return {
      disc: box(discEl),
      slot40: box(document.getElementById('likeSlot40')),
      pill: box(document.getElementById('pill')),
      heart: box(svgEl.querySelector('path')),
      hasLikeAttr: discEl.hasAttribute('data-sela-like-disc'),
      svgTranslatePriority: svgEl.style.getPropertyPriority('translate'),
      svgTransformPriority: svgEl.style.getPropertyPriority('transform'),
    };
  });
  assert.equal(m.hasLikeAttr, true, 'fallback scan must still identify the painted like disc');
  assert.ok(Math.abs(m.disc.cx - m.slot40.cx) <= 0.5, 'fallback disc is centred in its 40x40 slot');
  assert.ok(Math.abs(m.disc.cy - m.pill.cy) <= 0.5, 'fallback disc sits on the pill centre line');
  assert.ok(Math.abs(m.heart.cx - m.disc.cx) <= 0.5, 'fallback heart is horizontally centred');
  assert.ok(
    Math.abs(m.heart.cy - (m.disc.cy + 0.03 * m.heart.height)) <= 0.5,
    'fallback heart is optically centred',
  );
  assert.equal(m.svgTranslatePriority, 'important');
  assert.equal(m.svgTransformPriority, '');
});

test('recovers after full React style resets and node replacement, then cleans every override on stop', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild,
      svg = disc.querySelector('svg'),
      path = svg.querySelector('path');
    const aria = disc.closest('[aria-haspopup="dialog"]');
    disc.setAttribute('style', '');
    icon.setAttribute('style', 'width: 24px; height: 24px; transform: none;');
    svg.setAttribute('style', '');
    path.setAttribute('style', '');
    aria.setAttribute('style', '');
    document.getElementById('likeSlot40').setAttribute('style', 'z-index: 15;');
  });
  await p.waitForTimeout(260);
  const measure = () =>
    p.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const svgEl = discEl.querySelector('svg');
      return {
        disc: box(discEl),
        heart: box(svgEl.querySelector('path')),
        slot40: box(document.getElementById('likeSlot40')),
        pill: box(document.getElementById('pill')),
        svgTranslatePriority: svgEl.style.getPropertyPriority('translate'),
        svgTransformPriority: svgEl.style.getPropertyPriority('transform'),
      };
    });
  const reset = await measure();
  assert.ok(
    Math.abs(reset.disc.cx - reset.slot40.cx) <= 0.55,
    'disc centred after full style reset',
  );
  assert.ok(
    Math.abs(reset.disc.cy - reset.pill.cy) <= 0.55,
    'disc on pill centre line after full style reset',
  );
  assert.ok(
    Math.abs(reset.heart.cx - reset.disc.cx) <= 0.55,
    'heart centred after full style reset',
  );
  assert.ok(
    Math.abs(reset.heart.cy - (reset.disc.cy + 0.03 * reset.heart.height)) <= 0.65,
    'heart optical centre restored after full style reset',
  );
  assert.equal(reset.svgTranslatePriority, 'important');
  assert.equal(reset.svgTransformPriority, '');

  await p.evaluate(() => {
    const old = document.getElementById('likeSlot40');
    const fresh = old.cloneNode(true);
    const markerNames = [
      'data-sela-like-slot',
      'data-sela-like-wrap',
      'data-sela-like-disc',
      'data-sela-like-icon-box',
      'data-sela-like-svg',
    ];
    for (const el of [fresh, ...fresh.querySelectorAll('*')]) {
      for (const a of markerNames) el.removeAttribute(a);
      if (el === fresh) el.setAttribute('style', 'z-index: 15;');
      else if (el.id === 'likeRippleBg') el.setAttribute('style', 'z-index: -1;');
      else if (
        el.hasAttribute('aria-haspopup') ||
        el.hasAttribute('data-e2e') ||
        el.tagName === 'svg' ||
        el.tagName === 'path'
      )
        el.removeAttribute('style');
      else if (el.matches('[data-e2e] > div'))
        el.setAttribute('style', 'width: 24px; height: 24px; transform: none;');
    }
    old.replaceWith(fresh);
  });
  await p.waitForTimeout(320);
  const replaced = await measure();
  assert.ok(
    Math.abs(replaced.disc.cx - replaced.slot40.cx) <= 0.55,
    'disc centred after node replacement',
  );
  assert.ok(
    Math.abs(replaced.disc.cy - replaced.pill.cy) <= 0.55,
    'disc on pill centre line after node replacement',
  );
  assert.ok(
    Math.abs(replaced.heart.cx - replaced.disc.cx) <= 0.55,
    'heart centred after node replacement',
  );
  assert.ok(
    Math.abs(replaced.heart.cy - (replaced.disc.cy + 0.03 * replaced.heart.height)) <= 0.65,
    'heart optical centre restored after node replacement',
  );

  await p.evaluate(() => command({ type: 'stop' }));
  await p.waitForTimeout(250);
  const rest = await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild,
      svg = disc.querySelector('svg'),
      path = svg.querySelector('path');
    const aria = disc.closest('[aria-haspopup="dialog"]');
    return {
      styleTag: Boolean(document.querySelector('style[data-sela-like-style]')),
      attrs: document.querySelectorAll(
        '[data-sela-like-slot],[data-sela-like-wrap],[data-sela-like-disc],[data-sela-like-icon-box],[data-sela-like-svg]',
      ).length,
      discStyle: disc.getAttribute('style'),
      iconStyle: icon.getAttribute('style'),
      svgStyle: svg.getAttribute('style'),
      pathStyle: path.getAttribute('style'),
      ariaStyle: aria.getAttribute('style'),
      colStyle: document.getElementById('likeCol').getAttribute('style'),
      slot40Style: document.getElementById('likeSlot40').getAttribute('style'),
    };
  });
  assert.equal(rest.styleTag, false, 'style tag removed on stop');
  assert.equal(rest.attrs, 0, 'all like markers removed on stop');
  assert.equal(rest.discStyle, null, 'disc style restored');
  assert.equal(
    rest.iconStyle,
    'width: 24px; height: 24px; transform: none;',
    'icon wrapper keeps its native inline style',
  );
  assert.equal(rest.svgStyle, null, 'svg translate removed');
  assert.equal(rest.pathStyle, null, 'path style restored');
  assert.equal(rest.ariaStyle, null, 'aria wrapper style restored');
  assert.equal(rest.colStyle, null, 'slot translate removed');
  assert.equal(rest.slot40Style, 'z-index: 15;', 'slot40 native inline style preserved');
});

test('like centring stays exact at deviceScaleFactor 1.25 and 2', async (t) => {
  for (const dpr of [1.25, 2]) {
    const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE, { deviceScaleFactor: dpr });
    await p.waitForTimeout(350);
    const m = await p.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          width: r.width,
          height: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const svgEl = discEl.querySelector('svg');
      return {
        dpr: window.devicePixelRatio,
        disc: box(discEl),
        heart: box(svgEl.querySelector('path')),
        slot40: box(document.getElementById('likeSlot40')),
        pill: box(document.getElementById('pill')),
      };
    });
    assert.ok(Math.abs(m.dpr - dpr) < 0.01, `devicePixelRatio should be ${dpr}, got ${m.dpr}`);
    assert.ok(
      Math.abs(m.disc.width - 38) <= 0.6,
      `native 38px Love disc stays untouched at DPR ${dpr}, got ${m.disc.width}`,
    );
    assert.ok(
      Math.abs(m.slot40.width - 40) <= 0.6,
      `slot stays 40 CSS px at DPR ${dpr}, got ${m.slot40.width}`,
    );
    assert.ok(
      Math.abs(m.disc.cx - m.slot40.cx) <= 0.35 * Math.min(1, dpr),
      `disc cx centred at DPR ${dpr}`,
    );
    assert.ok(
      Math.abs(m.disc.cy - m.pill.cy) <= 0.35 * Math.min(1, dpr),
      `disc cy centred at DPR ${dpr}`,
    );
    assert.ok(
      Math.abs(m.heart.cx - m.disc.cx) <= 0.35 * Math.min(1, dpr),
      `heart cx centred at DPR ${dpr}`,
    );
    assert.ok(
      Math.abs(m.heart.cy - (m.disc.cy + 0.03 * m.heart.height)) <= 0.45 * Math.min(1, dpr),
      `heart optical cy at DPR ${dpr}`,
    );
  }
});

test('a persistent transform on the icon wrapper never disables the centring correction', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild;
    // Framer Motion / TikTok often leave an identity or translate matrix on the
    // animated wrapper. It must not make Sela think a transform animation is
    // still running and skip the measured correction forever.
    icon.setAttribute('style', 'width: 24px; height: 24px; transform: translateX(-2px)');
    window.dispatchEvent(new Event('resize'));
  });
  await p.waitForTimeout(320);
  const m = await p.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height };
    };
    const discEl = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = discEl.firstElementChild,
      svg = discEl.querySelector('svg');
    return {
      disc: box(discEl),
      heart: box(svg.querySelector('path')),
      iconTransform: getComputedStyle(icon).transform,
      svgTranslate: svg.style.getPropertyValue('translate'),
      svgTranslatePriority: svg.style.getPropertyPriority('translate'),
      svgTransformPriority: svg.style.getPropertyPriority('transform'),
    };
  });
  assert.ok(
    Math.abs(m.heart.cx - m.disc.cx) <= 0.35,
    `heart cx must stay centred even with a persistent wrapper transform; off by ${(m.heart.cx - m.disc.cx).toFixed(2)}px (translate=${m.svgTranslate})`,
  );
  assert.ok(
    Math.abs(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)) <= 0.5,
    `heart optical cy must stay centred; off by ${(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)).toFixed(2)}px`,
  );
  assert.match(
    m.iconTransform,
    /matrix\([^)]*-2/,
    'the wrapper transform is preserved, not overwritten',
  );
  assert.equal(m.svgTranslatePriority, 'important');
  assert.equal(m.svgTransformPriority, '');
});

const LIVE_TYPING_PAGE = LIVE_DEVTOOLS_LIKE_PAGE.replace(
  '</style>',
  `#sendBtn{flex:0 0 auto;width:38px;height:38px;padding:0;border:0;border-radius:9999px;background:#fe2c55;display:flex;align-items:center;justify-content:center;cursor:pointer}
.is-hidden{display:none!important}
</style>`,
);

async function installTypingDriver(p) {
  await p.evaluate(() => {
    window.__sends = 0;
    window.__likes = 0;
    const pill = document.getElementById('pill');
    const col = document.getElementById('likeCol');
    const slot = document.getElementById('likeSlot40');
    const aria = slot.querySelector('[aria-haspopup="dialog"]');
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const input = document.getElementById('input');
    disc.addEventListener('click', () => {
      window.__likes++;
    });
    pill.addEventListener('click', (e) => {
      if (e.target.closest?.('#sendBtn')) window.__sends++;
    });
    window.__setTyping = (mode, text = 'dddd') => {
      col.style.display = '';
      slot.style.display = '';
      aria.style.display = '';
      disc.style.display = '';
      col.classList.remove('is-hidden');
      col.hidden = false;
      document.getElementById('sendBtn')?.remove();
      if (!mode) {
        input.textContent = '';
        input.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }),
        );
        return;
      }
      input.textContent = text;
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
      );
      const btn = document.createElement('button');
      btn.id = 'sendBtn';
      btn.type = 'button';
      btn.dataset.e2e = 'comment-post';
      btn.setAttribute('aria-label', 'Kirim');
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="12" fill="#fe2c55"/><path d="M12 17V8M8 12l4-4 4 4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      pill.appendChild(btn);
      if (mode === 'col-inline') col.style.display = 'none';
      else if (mode === 'slot-inline') slot.style.display = 'none';
      else if (mode === 'aria-inline') aria.style.display = 'none';
      else if (mode === 'disc-inline') disc.style.display = 'none';
      else if (mode === 'col-class') col.classList.add('is-hidden');
      else if (mode === 'col-hidden') col.hidden = true;
    };
  });
}

test('when typing a comment the like button hides, the pill expands, and Emoji/Sela/Send remain usable', async (t) => {
  const p = await open(t, LIVE_TYPING_PAGE);
  await p.waitForTimeout(400);
  await installTypingDriver(p);
  const base = await p.evaluate(() => {
    const style = document.querySelector('style[data-sela-like-style]');
    return { styleText: style?.textContent || '' };
  });
  assert.doesNotMatch(
    base.styleText,
    /display\s*:/i,
    'Sela like CSS must never override display, or TikTok cannot hide the like button',
  );

  const measure = () =>
    p.evaluate(() => {
      const box = (el) => {
        if (!el) return { left: 0, top: 0, right: 0, bottom: 0, w: 0, h: 0, cx: 0, cy: 0 };
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const pill = document.getElementById('pill'),
        outer = document.getElementById('outerRow');
      const emoji = document.getElementById('emojiWrap');
      const host = document.querySelector('[data-sela-compose]');
      const send = document.getElementById('sendBtn');
      const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const slot = document.getElementById('likeSlot40');
      const svgEl = disc.querySelector('svg'),
        pathEl = svgEl.querySelector('path');
      const sr = box(send);
      const hit = sr.w > 0 ? document.elementFromPoint(sr.cx, sr.cy) : null;
      return {
        pill: box(pill),
        outer: box(outer),
        emoji: box(emoji),
        host: box(host),
        send: box(send),
        likeVisible: disc.getClientRects().length > 0 && box(disc).w > 0,
        like: box(disc),
        slot: box(slot),
        heart: box(pathEl),
        emojiInPill: pill.contains(emoji),
        hostInPill: pill.contains(host),
        sendInPill: !!send && pill.contains(send),
        hostKind: host ? host.tagName : null,
        hitIsSend: !!(hit && send && (hit === send || send.contains(hit))),
        hitTag: hit ? `${hit.tagName}#${hit.id || ''}` : null,
        sends: window.__sends,
        likes: window.__likes,
      };
    });

  for (const mode of [
    'col-inline',
    'slot-inline',
    'aria-inline',
    'disc-inline',
    'col-class',
    'col-hidden',
  ]) {
    await p.evaluate((m) => {
      window.__sends = 0;
      window.__likes = 0;
      window.__setTyping(m);
    }, mode);
    await p.waitForTimeout(420);
    const m = await measure();
    assert.equal(
      m.likeVisible,
      false,
      `${mode}: the like button must be hidden while typing (like rect ${m.like.w}x${m.like.h})`,
    );
    assert.ok(
      m.send.w > 0 && m.host.w > 0 && m.emoji.w > 0,
      `${mode}: Emoji, Sela and Send must all be visible`,
    );
    assert.ok(
      m.emojiInPill && m.hostInPill && m.sendInPill,
      `${mode}: Emoji, Sela and Send must all sit inside the pill`,
    );
    if (mode.startsWith('col')) {
      assert.ok(
        m.pill.right >= m.outer.right - 9,
        `${mode}: the pill must expand full width when the like column hides (pill right ${m.pill.right.toFixed(1)} vs outer right ${m.outer.right.toFixed(1)})`,
      );
    }
    const rects = [m.emoji, m.host, m.send].sort((a, b) => a.left - b.left);
    for (let i = 0; i < rects.length; i++) {
      assert.ok(
        rects[i].left >= m.pill.left - 1 && rects[i].right <= m.pill.right + 1,
        `${mode}: control ${i} must stay inside the pill`,
      );
      if (i < rects.length - 1)
        assert.ok(
          rects[i].right <= rects[i + 1].left + 1,
          `${mode}: controls must not overlap (${rects[i].right} > ${rects[i + 1].left})`,
        );
    }
    assert.equal(
      m.hitIsSend,
      true,
      `${mode}: Send must be the topmost hit target, got ${m.hitTag}`,
    );
    await p.mouse.click(m.send.cx, m.send.cy);
    await p.waitForTimeout(80);
    const afterClick = await measure();
    assert.equal(afterClick.sends, 1, `${mode}: clicking Send must reach its handler`);
    assert.equal(afterClick.likes, 0, `${mode}: clicking Send must not hit the like control`);

    await p.evaluate(() => window.__setTyping(''));
    await p.waitForTimeout(420);
    const back = await measure();
    assert.equal(back.likeVisible, true, `${mode}: like returns when the form is empty again`);
    assert.ok(
      Math.abs(back.like.cx - back.slot.cx) <= 0.55,
      `${mode}: like stays centred after returning`,
    );
    assert.ok(
      Math.abs(back.like.cy - back.pill.cy) <= 0.55,
      `${mode}: like stays on the pill centre line after returning`,
    );
    assert.ok(
      Math.abs(back.heart.cx - back.like.cx) <= 0.55,
      `${mode}: heart stays centred after returning`,
    );
    assert.ok(
      Math.abs(back.heart.cy - (back.like.cy + 0.03 * back.heart.h)) <= 0.65,
      `${mode}: heart optical centre stays centred after returning`,
    );
  }
});

test('centring stays accurate while a transform animation is running on the icon wrapper', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  await p.evaluate(() => {
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild;
    window.__driftAnim = icon.animate(
      [
        { transform: 'translateX(-2px) scale(1)' },
        { transform: 'translateX(-2px) scale(1.1)' },
        { transform: 'translateX(-2px) scale(1)' },
      ],
      { duration: 900, iterations: Infinity },
    );
  });
  const measure = () =>
    p.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      };
      const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const icon = disc.firstElementChild,
        svg = disc.querySelector('svg'),
        path = svg.querySelector('path');
      const anims = icon.getAnimations();
      return {
        disc: box(disc),
        heart: box(path),
        transform: getComputedStyle(icon).transform,
        running: anims.some((a) => a.playState === 'running'),
        svgTranslatePriority: svg.style.getPropertyPriority('translate'),
        svgTransformPriority: svg.style.getPropertyPriority('transform'),
        svgTranslate: svg.style.getPropertyValue('translate'),
      };
    });
  for (const wait of [260, 320]) {
    await p.waitForTimeout(wait);
    const m = await measure();
    assert.equal(m.running, true, 'native transform animation must keep running');
    assert.notEqual(m.transform, 'none', 'Sela must not overwrite the running transform');
    assert.ok(
      Math.abs(m.heart.cx - m.disc.cx) <= 0.4,
      `heart cx must be compensated during animation; off by ${(m.heart.cx - m.disc.cx).toFixed(2)}px (${m.svgTranslate})`,
    );
    assert.ok(
      Math.abs(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)) <= 0.5,
      `heart optical cy must hold during animation; off by ${(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)).toFixed(2)}px`,
    );
    assert.equal(m.svgTranslatePriority, 'important');
    assert.equal(m.svgTransformPriority, '');
  }
  await p.evaluate(() => window.__driftAnim?.cancel());
  await p.waitForTimeout(420);
  const rest = await measure();
  assert.ok(
    Math.abs(rest.heart.cx - rest.disc.cx) <= 0.3,
    `heart cx must settle at centre, off by ${(rest.heart.cx - rest.disc.cx).toFixed(2)}px`,
  );
  assert.ok(
    Math.abs(rest.heart.cy - (rest.disc.cy + 0.03 * rest.heart.h)) <= 0.5,
    'heart optical cy must settle after animation',
  );
  assert.equal(rest.running, false);
});

test('individual translate and scale on the icon wrapper are compensated without being overwritten', async (t) => {
  const p = await open(t, LIVE_DEVTOOLS_LIKE_PAGE);
  await p.waitForTimeout(350);
  await p.evaluate(() => {
    const icon = document.querySelector('[data-e2e="room-chat-like-btn"]').firstElementChild;
    icon.style.setProperty('translate', '2px 0px');
    icon.style.setProperty('scale', '1.1');
  });
  await p.waitForTimeout(500);
  const m = await p.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
    const icon = disc.firstElementChild,
      svg = disc.querySelector('svg');
    const cs = getComputedStyle(icon);
    return {
      disc: box(disc),
      heart: box(svg.querySelector('path')),
      iconTranslate: cs.translate,
      iconScale: cs.scale,
      iconTransform: cs.transform,
      svgTranslate: svg.style.getPropertyValue('translate'),
      svgTranslatePriority: svg.style.getPropertyPriority('translate'),
      svgTransformPriority: svg.style.getPropertyPriority('transform'),
    };
  });
  assert.match(m.iconTranslate, /2px/, 'TikTok/Tailwind individual translate is preserved');
  assert.match(m.iconScale, /1\.1/, 'TikTok/Tailwind individual scale is preserved');
  assert.ok(
    Math.abs(m.heart.cx - m.disc.cx) <= 0.3,
    `heart cx must be compensated under individual translate+scale; off by ${(m.heart.cx - m.disc.cx).toFixed(2)}px (svg translate=${m.svgTranslate})`,
  );
  assert.ok(
    Math.abs(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)) <= 0.45,
    `heart optical cy must hold under individual translate+scale; off by ${(m.heart.cy - (m.disc.cy + 0.03 * m.heart.h)).toFixed(2)}px`,
  );
  assert.equal(m.svgTranslatePriority, 'important');
  assert.equal(m.svgTransformPriority, '');
});

const FORM_BUTTON_VARIANTS = [
  [
    'oval-button',
    `<button id="sendBtn" data-e2e="comment-post" aria-label="Kirim" style="width:24px;height:25.5px;padding:0;border:0;border-radius:50%;background:#606060;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 18V6M6 12l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`,
  ],
  [
    'pseudo-inset',
    `<button id="sendBtn" class="pseudoDisc" data-e2e="comment-post" aria-label="Kirim" style="position:relative;width:24px;height:25.5px;padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 18V6M6 12l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`,
  ],
  [
    'pseudo-fixed',
    `<button id="sendBtn" class="pseudoFixed" data-e2e="comment-post" aria-label="Kirim" style="position:relative;width:24px;height:24px;padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 18V6M6 12l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`,
  ],
  [
    'svg-none',
    `<button id="sendBtn" data-e2e="comment-post" aria-label="Kirim" style="width:24px;height:25.5px;padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg id="sendSvg" viewBox="0 0 24 24" preserveAspectRatio="none" width="24" height="25.5"><circle cx="12" cy="12" r="12" fill="#606060"/><path d="M12 18V6M6 12l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`,
  ],
  [
    'oval-wrapper',
    `<button id="sendBtn" data-e2e="comment-post" aria-label="Kirim" style="padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><div class="sendDisc" style="width:24px;height:25.5px;border-radius:50%;background:#606060;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 18V6M6 12l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div></button>`,
  ],
];

function formButtonsPage(variant) {
  const send = FORM_BUTTON_VARIANTS.find((v) => v[0] === variant)[1];
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1e1e1e;font:14px Arial,sans-serif;color:#eee}
*,:after,:before{box-sizing:border-box}
.composer-col{display:flex;flex-direction:column;width:360px}
.flex{display:flex}.items-center{align-items:center}.p-8{padding:8px}.gap-8{gap:8px}
#pill{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;height:40px;background:rgba(255,255,255,.12);border-radius:9999px;padding:0 10px 0 14px}
#input{flex:1 1 auto;min-width:0;height:22px;line-height:22px;outline:none}
#emojiWrap{display:flex;align-items:center;justify-content:center;flex:0 0 auto;width:24px;height:24px}
#emojiDisc{width:24px;height:24px;border-radius:50%;background:#c1c1c1}
.pseudoDisc::before{content:'';position:absolute;inset:0;border-radius:50%;background:#606060}
.pseudoFixed::before{content:'';position:absolute;left:50%;top:50%;width:24px;height:25.5px;transform:translate(-50%,-50%);border-radius:50%;background:#606060}
</style><div class="composer-col"><div id="outerRow" class="flex items-center p-8 gap-8">
<div id="pill" class="DivChatInput"><div id="input" class="DivEditor" contenteditable="plaintext-only"></div>
<div id="emojiWrap"><div id="emojiDisc"></div></div>${send}</div></div></div>`;
}

test('Emoji, Sela and Send share one round diameter and centre line for every Send paint layer', async (t) => {
  for (const [variant] of FORM_BUTTON_VARIANTS) {
    const p = await open(t, formButtonsPage(variant));
    await p.waitForTimeout(550);
    await p.evaluate(() => {
      window.__sends = 0;
      const pill = document.getElementById('pill');
      pill.addEventListener('click', (e) => {
        if (e.target.closest?.('#sendBtn')) window.__sends++;
      });
    });
    const m = await p.evaluate((variant) => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const pillEl = document.getElementById('pill');
      const emoji = document.getElementById('emojiDisc');
      const host = document.querySelector('[data-sela-compose]');
      const send = document.getElementById('sendBtn');
      let painted;
      if (variant === 'oval-wrapper') painted = box(send.querySelector('.sendDisc'));
      else if (variant === 'pseudo-inset' || variant === 'pseudo-fixed') {
        const before = getComputedStyle(send, '::before');
        painted = { w: parseFloat(before.width), h: parseFloat(before.height) };
      } else if (variant === 'svg-none') painted = box(send.querySelector('svg'));
      else painted = box(send);
      const sr = box(send);
      const hit = document.elementFromPoint(sr.cx, sr.cy);
      return {
        pill: box(pillEl),
        emoji: box(emoji),
        host: box(host),
        send: sr,
        painted,
        sendStyle: send.getAttribute('style'),
        emojiStyle: emoji.getAttribute('style'),
        hostBeforeSend: !!host && host.nextElementSibling === send,
        hitIsSend: !!(hit && (hit === send || send.contains(hit))),
        sends: window.__sends,
      };
    }, variant);
    const d = Math.max(m.emoji.w, m.emoji.h);
    assert.ok(
      Math.abs(m.emoji.w - m.emoji.h) <= 0.35,
      `${variant}: Emoji must be round, got ${m.emoji.w}x${m.emoji.h}`,
    );
    assert.ok(Math.abs(d - 24) <= 0.4, `${variant}: native Emoji stays 24px, got ${d}`);
    assert.ok(
      Math.abs(m.host.w - m.host.h) <= 0.35,
      `${variant}: Sela must be round, got ${m.host.w}x${m.host.h}`,
    );
    assert.ok(
      Math.abs(m.host.w - d) <= 0.4,
      `${variant}: Sela diameter ${m.host.w} must match native Emoji ${d}`,
    );
    assert.ok(
      !/important/i.test(m.sendStyle || ''),
      `${variant}: native Send inline style must stay untouched (${m.sendStyle})`,
    );
    assert.ok(
      !/important/i.test(m.emojiStyle || ''),
      `${variant}: native Emoji inline style must stay untouched`,
    );
    for (const [name, b] of [
      ['Emoji', m.emoji],
      ['Sela', m.host],
      ['Send', m.send],
    ]) {
      assert.ok(
        Math.abs(b.cy - m.pill.cy) <= 0.5,
        `${variant}: ${name} cy ${b.cy.toFixed(2)} must sit on the pill centre ${m.pill.cy.toFixed(2)}`,
      );
      assert.ok(
        b.left >= m.pill.left - 1 && b.right <= m.pill.right + 1,
        `${variant}: ${name} must sit inside the pill`,
      );
    }
    assert.ok(
      m.emoji.right <= m.host.left + 1 && m.host.right <= m.send.left + 1,
      `${variant}: Emoji, Sela and Send must not overlap`,
    );
    assert.equal(m.hostBeforeSend, true, `${variant}: Sela must be mounted directly before Kirim`);
    assert.equal(m.hitIsSend, true, `${variant}: Send must be the topmost hit target`);
    await p.mouse.click(m.send.cx, m.send.cy);
    await p.waitForTimeout(60);
    const sends = await p.evaluate(() => window.__sends);
    assert.equal(sends, 1, `${variant}: clicking Send must reach its handler`);
  }
});

test('comment form and like button stay centred and uniform across desktop, tablet and phone widths', async (t) => {
  const page = LIVE_TYPING_PAGE.replace('width:336px}', 'width:min(336px,calc(100vw - 16px))}');
  const p = await open(t, page);
  await p.waitForTimeout(400);
  await installTypingDriver(p);
  const viewports = [
    [1920, 1080],
    [1366, 768],
    [1280, 800],
    [1024, 768],
    [820, 1180],
    [768, 1024],
    [430, 932],
    [390, 844],
    [360, 800],
    [320, 640],
  ];
  for (const [w, h] of viewports) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(220);
    await p.evaluate(() => window.__setTyping(''));
    await p.waitForTimeout(360);
    const empty = await p.evaluate(() => {
      const box = (el) => {
        if (!el) return { left: 0, top: 0, right: 0, bottom: 0, w: 0, h: 0, cx: 0, cy: 0 };
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const pill = document.getElementById('pill'),
        disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const heart = disc.querySelector('path');
      return {
        pill: box(pill),
        disc: box(disc),
        slot: box(document.getElementById('likeSlot40')),
        heart: box(heart),
        visible: disc.getClientRects().length > 0 && box(disc).w > 0,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      };
    });
    assert.equal(empty.visible, true, `${w}px: like visible when form empty`);
    assert.ok(
      empty.scrollW <= empty.innerW + 1,
      `${w}px: no horizontal overflow when empty (${empty.scrollW}>${empty.innerW})`,
    );
    assert.ok(Math.abs(empty.disc.cx - empty.slot.cx) <= 0.55, `${w}px: like disc centred in slot`);
    assert.ok(
      Math.abs(empty.disc.cy - empty.pill.cy) <= 0.55,
      `${w}px: like disc on pill centre line`,
    );
    assert.ok(Math.abs(empty.heart.cx - empty.disc.cx) <= 0.55, `${w}px: heart centred in disc`);
    assert.ok(
      Math.abs(empty.heart.cy - (empty.disc.cy + 0.03 * empty.heart.h)) <= 0.7,
      `${w}px: heart optical centre`,
    );

    await p.evaluate(() => {
      window.__sends = 0;
      window.__likes = 0;
      window.__setTyping('col-inline');
    });
    await p.waitForTimeout(420);
    const typed = await p.evaluate(() => {
      const box = (el) => {
        if (!el) return { left: 0, top: 0, right: 0, bottom: 0, w: 0, h: 0, cx: 0, cy: 0 };
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      };
      const pillEl = document.getElementById('pill'),
        pill = box(pillEl),
        outer = box(document.getElementById('outerRow'));
      const emoji = box(document.getElementById('emojiWrap')),
        host = box(document.querySelector('[data-sela-compose]')),
        send = box(document.getElementById('sendBtn'));
      const disc = document.querySelector('[data-e2e="room-chat-like-btn"]');
      const hit = send.w > 0 ? document.elementFromPoint(send.cx, send.cy) : null;
      const sendEl = document.getElementById('sendBtn');
      return {
        pill,
        outer,
        emoji,
        host,
        send,
        likeVisible: disc.getClientRects().length > 0 && box(disc).w > 0,
        hitIsSend: !!(hit && sendEl && (hit === sendEl || sendEl.contains(hit))),
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        inPill:
          pillEl.contains(document.getElementById('emojiWrap')) &&
          pillEl.contains(document.querySelector('[data-sela-compose]')) &&
          !!sendEl &&
          pillEl.contains(sendEl),
      };
    });
    assert.equal(typed.likeVisible, false, `${w}px: like hidden while typing`);
    assert.ok(typed.inPill, `${w}px: Emoji, Sela and Send are inside the pill`);
    assert.ok(
      typed.pill.left >= -1 && typed.pill.right <= typed.innerW + 1,
      `${w}px: pill fits the viewport`,
    );
    assert.ok(
      typed.scrollW <= typed.innerW + 1,
      `${w}px: no horizontal overflow while typing (${typed.scrollW}>${typed.innerW})`,
    );
    for (const [name, b] of [
      ['Emoji', typed.emoji],
      ['Sela', typed.host],
      ['Send', typed.send],
    ]) {
      assert.ok(b.w > 0 && b.h > 0, `${w}px: ${name} visible`);
      assert.ok(Math.abs(b.w - b.h) <= 0.5, `${w}px: ${name} round (${b.w}x${b.h})`);
      assert.ok(Math.abs(b.cy - typed.pill.cy) <= 0.5, `${w}px: ${name} on pill centre line`);
      assert.ok(
        b.left >= typed.pill.left - 1 && b.right <= typed.pill.right + 1,
        `${w}px: ${name} inside pill`,
      );
    }
    assert.ok(
      Math.abs(typed.host.w - typed.emoji.w) <= 0.5,
      `${w}px: Sela matches native Emoji (${typed.host.w} vs ${typed.emoji.w})`,
    );
    assert.ok(
      Math.abs(typed.send.w - 38) <= 0.5,
      `${w}px: native Send keeps its 38px size (${typed.send.w})`,
    );
    assert.ok(
      typed.emoji.right <= typed.host.left + 1 && typed.host.right <= typed.send.left + 1,
      `${w}px: controls do not overlap`,
    );
    assert.equal(typed.hitIsSend, true, `${w}px: Send is topmost hit target`);
    await p.mouse.click(typed.send.cx, typed.send.cy);
    await p.waitForTimeout(50);
    const counts = await p.evaluate(() => ({ s: window.__sends, l: window.__likes }));
    assert.equal(counts.s, 1, `${w}px: Send click arrives`);
    assert.equal(counts.l, 0, `${w}px: Send click does not hit like`);
  }
});

test('a foreign port (wrong name, sender id or http tab url) is rejected before any DOM work', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  t.after(() => p.close());
  p.setDefaultTimeout(4000);
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
  await p.goto('https://www.tiktok.com/@tester/live');
  const accepted = await p.evaluate(() => {
    const c = [];
    window.chrome.runtime = { id: 'sela', onConnect: { addListener: (f) => c.push(f) } };
    const tryPort = (name, sender) => {
      let messages = 0;
      const port = {
        name,
        sender,
        postMessage: () => messages++,
        onMessage: { addListener: () => {} },
        onDisconnect: { addListener: () => {} },
        disconnect: () => {},
      };
      c.forEach((f) => f(port));
      return messages;
    };
    // Wrong name, foreign sender id, and a page-context sender: all rejected.
    tryPort('other', { id: 'sela', tab: { url: 'https://www.tiktok.com/@tester/live' } });
    tryPort('sela', { id: 'evil' });
    tryPort('sela', { id: 'sela', tab: { url: 'https://www.tiktok.com/@tester/live' } });
    tryPort('sela', undefined);
    return document.querySelectorAll('[data-sela-captions],[data-sela-compose]').length;
  });
  assert.equal(accepted, 0, 'rejected ports never mount captions or the composer');
});
