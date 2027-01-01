// Native TikTok LIVE composer (2026-12-22) reproduced from live DevTools:
// outer row p-8 gap-8 (315px), pill 251x40 rounded-[20px], editor 38px tall;
// light theme: bare outline Emoji 24, hidden Send 24 rgba(0,0,0,.12), Love 38
// subtle disc; typing multiline: editor full width (273), footer counter below
// editor, absolute controls row at bottom-right (24px buttons, inset 8).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());

const EMOJI_SVG =
  '<svg fill="currentColor" class="text-color-UIShapeSecondary" font-size="24px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><path d="M17 22c1.66 0 3-1.8 3-4s-1.34-4-3-4-3 1.8-3 4 1.34 4 3 4ZM31 22c1.66 0 3-1.8 3-4s-1.34-4-3-4-3 1.8-3 4 1.34 4 3 4ZM24 35c-4.42 0-8-4.53-8-7.66 0-3.12 16-3.12 16 0 0 3.13-3.58 7.66-8 7.66Z"></path><path fill-rule="evenodd" clip-rule="evenodd" d="M46 24a22 22 0 1 1-44 0 22 22 0 0 1 44 0Zm-4 0a18 18 0 1 1-36 0 18 18 0 0 1 36 0Z"></path></svg>';
const SEND_SVG =
  '<svg fill="currentColor" font-size="14px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><path d="m21.88 3.88-15.3 15.3a1 1 0 0 0 0 1.4L9.4 23.4a1 1 0 0 0 1.43-.02L21 12.74V43a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V12.74l10.17 10.64a1 1 0 0 0 1.43.02l2.81-2.81a1 1 0 0 0 0-1.42L26.12 3.87a3 3 0 0 0-4.24 0Z"></path></svg>';
const HEART_SVG =
  '<svg fill="currentColor" class="text-color-UIShapePrimary" font-size="24px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><path d="M24 9.44c3.2-4.03 7.61-5.56 12-4.67 2.31.47 5.59 2.28 7.75 5.48 2.26 3.32 3.21 7.99.98 13.85-1.75 4.57-5.5 8.83-9.28 12.2a56.6 56.6 0 0 1-10.52 7.47l-.93.49-.93-.49a56.6 56.6 0 0 1-10.52-7.47c-3.78-3.37-7.53-7.63-9.28-12.2-2.24-5.86-1.28-10.53.98-13.85C6.4 7.05 9.69 5.24 12 4.77c4.39-.9 8.8.64 12 4.67Z"></path></svg>';

const LONG = 'z'.repeat(112);

const LIVE_2026_PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#f8f8f8;color:#161823;font:14px Arial,Tahoma,sans-serif}
*,:after,:before{box-sizing:border-box}
.flex{display:flex}.items-center{align-items:center}.justify-between{justify-content:space-between}.justify-center{justify-content:center}
.p-8{padding:8px}.gap-8{gap:8px}.relative{position:relative}.absolute{position:absolute}
.w-40{width:40px}.h-40{height:40px}.w-24{width:24px}.h-24{height:24px}
.rounded-full{border-radius:9999px}
.composer-col{display:flex;flex-direction:column;min-width:0;width:min(315px,calc(100vw - 16px))}
#outerRow{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px}
#leftWrap{min-width:0;transition:width 300ms linear}
#pill{position:relative;display:flex;flex-direction:column;min-height:40px;border:1px solid transparent;border-radius:20px;padding:0 12px;background:rgba(0,0,0,.05)}
#editorWrap{flex:1 1 auto;min-width:0}
#editorWrap.me-20{margin-right:20px}
#input{display:block;width:100%;min-height:38px;padding:10px 0;border:0;outline:none;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-all;font:14px/18px Arial,Tahoma,sans-serif;color:#161823;caret-color:#161823}
#input:empty::before{content:attr(placeholder);color:#8a8b91;display:block}
#footer{display:none;justify-content:space-between;align-items:center;width:100%;margin-bottom:8px}
#footer.show{display:flex}
#counter{margin-top:10px;font-size:12px;line-height:18px;color:#8a8b91}
#controls{display:flex;gap:8px;align-items:center;position:absolute;bottom:16px;right:32px;transform:translateX(0px);transition:transform 300ms linear}
#emojiBtn{width:24px;height:24px;cursor:pointer;color:#161823}
#emojiBtn svg{display:block}
#sendBtn{width:24px;height:24px;border-radius:9999px;background:rgba(0,0,0,.12);color:#161823;display:flex;align-items:center;justify-content:center;cursor:pointer}
#sendBtn.active{background:#fe2c55;color:#fff}
#sendBtn svg{display:block;font-size:14px}
#sendBtn.invisible{visibility:hidden}
#likeCol{flex:0 0 auto}
#likeSlot40{width:40px;height:40px;position:relative}
#likeBtn{width:38px;height:38px;border-radius:9999px;background:rgba(0,0,0,.05);color:#fe2c55;display:flex;justify-content:center;align-items:center;cursor:pointer}
#likeBtn svg{display:inline}
.hidden{display:none!important}
body.dark{background:#161823;color:#f1f1f1}
body.dark #pill{background:#3b3b3b}
body.dark #input{color:#ededed;caret-color:#ededed}
body.dark #emojiBtn{color:#c1c1c1}
body.dark #sendBtn{background:#606060;color:#fff}
body.dark #likeBtn{background:#3b3b3b}
</style>
<body>
<div class="composer-col">
  <div id="outerRow" class="flex items-center justify-between p-8 gap-8" data-e2e="live-chat-input-container">
    <div id="leftWrap" style="width: calc(100% - 40px);">
      <div>
        <div id="pill" class="relative flex flex-col rounded-[20px] px-12">
          <div id="editorWrap" class="flex-1 h-auto me-20" tabindex="0">
            <div id="input" contenteditable="plaintext-only" data-e2e="room-chat-input-field" maxlength="150" placeholder="Type..."></div>
          </div>
          <div id="footer" class="flex justify-between items-center w-full mb-8"><div id="counter">0/150</div></div>
        </div>
        <div id="controls" class="flex gap-8 absolute" style="transform: translateX(0px); transition: transform 300ms linear;">
          <div id="emojiBtn" data-e2e="room-chat-emoji-btn" aria-expanded="false" aria-haspopup="dialog">${EMOJI_SVG}</div>
          <div id="sendBtn" data-e2e="room-chat-send-btn" class="w-24 h-24 rounded-full flex justify-center items-center invisible">${SEND_SVG}</div>
        </div>
      </div>
    </div>
    <div id="likeCol">
      <div id="likeSlot40" class="relative w-40 h-40" style="z-index: 15;">
        <div id="likeRipple" class="absolute" style="z-index: -1;"></div>
        <div id="likeHidden" class="hidden" aria-expanded="false" aria-haspopup="dialog"><div class="w-[38px] h-[38px] rounded-full flex justify-center items-center" data-e2e="room-chat-like-btn"><div style="width: 24px; height: 24px; transform: none;">${HEART_SVG}</div></div></div>
        <div id="likeHole" aria-expanded="false" aria-haspopup="dialog"><div id="likeBtn" class="w-[38px] h-[38px] rounded-full flex justify-center items-center" data-e2e="room-chat-like-btn"><div id="likeIconWrap" style="width: 24px; height: 24px; transform: none;">${HEART_SVG}</div></div></div>
      </div>
    </div>
  </div>
</div>
<script>
window.__likes=0;window.__sends=0;
document.getElementById('likeBtn').addEventListener('click',()=>window.__likes++);
document.getElementById('controls').addEventListener('click',e=>{if(e.target.closest?.('#sendBtn'))window.__sends++;});
window.__setTyping=(text)=>{
  const has=!!text;
  const input=document.getElementById('input');
  const send=document.getElementById('sendBtn');
  const likeCol=document.getElementById('likeCol');
  const left=document.getElementById('leftWrap');
  const footer=document.getElementById('footer');
  const editorWrap=document.getElementById('editorWrap');
  const controls=document.getElementById('controls');
  if(has){
    input.textContent=text;
    input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
    send.classList.remove('invisible');send.classList.add('active');
    likeCol.classList.add('hidden');
    left.style.width='100%';
    footer.classList.add('show');
    editorWrap.classList.remove('me-20');
    document.getElementById('counter').textContent=text.length+'/150';
    controls.style.transform='translateX(16px)';
  } else {
    input.textContent='';
    input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));
    send.classList.add('invisible');send.classList.remove('active');
    likeCol.classList.remove('hidden');
    left.style.width='calc(100% - 40px)';
    footer.classList.remove('show');
    editorWrap.classList.add('me-20');
    document.getElementById('counter').textContent='0/150';
    controls.style.transform='translateX(0px)';
  }
};
</script>
</body>`;

const DARK_PAGE = LIVE_2026_PAGE.replace('<body', '<body class="dark"');

async function open(
  t,
  { dark = false, ext = true, beforeWatch = null, reducedMotion = null } = {},
) {
  const ctx = reducedMotion
    ? await browser.newContext({ viewport: { width: 900, height: 520 }, reducedMotion })
    : null;
  const p = ctx
    ? await ctx.newPage()
    : await browser.newPage({ viewport: { width: 900, height: 520 } });
  t.after(async () => {
    await p.close();
    if (ctx) await ctx.close();
  });
  p.setDefaultTimeout(5000);
  await p.route('**/*', (r) =>
    r.fulfill({ contentType: 'text/html', body: dark ? DARK_PAGE : LIVE_2026_PAGE }),
  );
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
  if (ext) {
    await p.addScriptTag({ path: resolve(import.meta.dirname, '../captions.js') });
    await p.addScriptTag({ path: resolve(import.meta.dirname, '../content.js') });
  }
  await p.evaluate(() => {
    const ids = [
      'pill',
      'input',
      'editorWrap',
      'controls',
      'emojiBtn',
      'sendBtn',
      'likeCol',
      'likeSlot40',
      'likeBtn',
      'likeIconWrap',
      'leftWrap',
    ];
    window.__orig = Object.fromEntries(
      ids.map((id) => [id, document.getElementById(id)?.getAttribute('style')]),
    );
    window.__origSvg = Object.fromEntries(
      ['emojiSvg', 'sendSvg', 'likeSvg'].map((k) => [
        k,
        document
          .querySelector(
            k === 'emojiSvg' ? '#emojiBtn svg' : k === 'sendSvg' ? '#sendBtn svg' : '#likeBtn svg',
          )
          ?.getAttribute('style'),
      ]),
    );
  });
  if (beforeWatch) await p.evaluate(beforeWatch);
  if (ext) {
    await p.evaluate(() => {
      connectSela();
      command({ type: 'watch', chat: true, path: location.pathname });
    });
    await p.waitForSelector('[data-sela-compose]', { state: 'attached' });
    await p.waitForTimeout(500);
  }
  return p;
}

const MEASURE = () => {
  const box = (el) => {
    if (!el) return null;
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
  const inkBox = (node, svg) => {
    if (!node || !svg) return null;
    const r = svg.getBoundingClientRect(),
      vb = svg.viewBox.baseVal;
    let bb = null;
    try {
      bb = node.getBBox();
    } catch {
      return null;
    }
    if (!vb || !vb.width || !vb.height || !bb || !bb.width || !bb.height) return null;
    const sx = r.width / vb.width,
      sy = r.height / vb.height;
    const cs = getComputedStyle(node),
      sw = cs.stroke && cs.stroke !== 'none' ? parseFloat(cs.strokeWidth) || 0 : 0;
    const x = r.left + (bb.x - sw / 2) * sx,
      y = r.top + (bb.y - sw / 2) * sy,
      w = (bb.width + sw) * sx,
      h = (bb.height + sw) * sy;
    return { left: x, top: y, right: x + w, bottom: y + h, w, h, cx: x + w / 2, cy: y + h / 2 };
  };
  const pill = document.getElementById('pill'),
    ed = document.getElementById('input');
  const emojiEl = document.getElementById('emojiBtn'),
    sendEl = document.getElementById('sendBtn');
  const host = document.querySelector('[data-sela-compose]'),
    chip = window.composeRoot?.querySelector('button.selaBtn');
  const likeEl = document.getElementById('likeBtn'),
    row = document.getElementById('controls');
  const icon = chip
    ? [...chip.querySelectorAll('svg[data-mark]')].find(
        (x) => getComputedStyle(x).display !== 'none',
      )
    : null;
  const emojiSvg = emojiEl?.querySelector('svg'),
    sendSvg = sendEl?.querySelector('svg'),
    likeSvg = likeEl?.querySelector('svg');
  const ring =
    emojiSvg?.querySelector('path[fill-rule="evenodd"]') || emojiSvg?.querySelector('path');
  const ecs = emojiEl ? getComputedStyle(emojiEl) : null;
  const before = chip ? getComputedStyle(chip, '::before') : null;
  return {
    pill: box(pill),
    ed: box(ed),
    footer: box(document.getElementById('footer')),
    counter: box(document.getElementById('counter')),
    emoji: box(emojiEl),
    send: box(sendEl),
    host: box(host),
    chip: box(chip),
    like: box(likeEl),
    likeSlot: box(document.getElementById('likeSlot40')),
    heart: box(likeSvg?.querySelector('path')),
    emojiInk:
      ring && emojiSvg
        ? (() => {
            const r = emojiSvg.getBoundingClientRect(),
              vb = emojiSvg.viewBox.baseVal,
              bb = ring.getBBox();
            const sx = r.width / vb.width,
              sy = r.height / vb.height;
            const w = bb.width * sx,
              h = bb.height * sy,
              x = r.left + bb.x * sx,
              y = r.top + bb.y * sy;
            return {
              left: x,
              top: y,
              right: x + w,
              bottom: y + h,
              w,
              h,
              cx: x + w / 2,
              cy: y + h / 2,
            };
          })()
        : null,
    chipInk: icon ? inkBox(icon, icon) : null,
    sendInk: sendSvg ? inkBox(sendSvg.querySelector('path'), sendSvg) : null,
    chipBg: before ? before.backgroundColor : null,
    chipColor: chip ? getComputedStyle(chip).color : null,
    chipSize: before
      ? { w: parseFloat(before.width), h: parseFloat(before.height), radius: before.borderRadius }
      : null,
    chipMode: chip?.dataset.mode || null,
    chipState: chip?.dataset.state || null,
    chipAria: chip?.getAttribute('aria-expanded') || null,
    emojiColor: ecs ? ecs.color : null,
    emojiBg: ecs ? ecs.backgroundColor : null,
    sendBg: sendEl ? getComputedStyle(sendEl).backgroundColor : null,
    sendVisible:
      !!sendEl &&
      getComputedStyle(sendEl).visibility !== 'hidden' &&
      sendEl.getClientRects().length > 0,
    likeVisible: !!likeEl && likeEl.getClientRects().length > 0,
    emojiStyle: emojiEl?.getAttribute('style'),
    sendStyle: sendEl?.getAttribute('style'),
    likeStyle: likeEl?.getAttribute('style'),
    emojiSvgStyle: emojiSvg?.getAttribute('style'),
    sendSvgStyle: sendSvg?.getAttribute('style'),
    edStyle: ed?.getAttribute('style'),
    edPadR: ed ? parseFloat(getComputedStyle(ed).paddingRight) || 0 : 0,
    rowStyle: row?.getAttribute('style'),
    controlsInline: row?.style.transform || '',
    hostBeforeSend: host?.nextElementSibling === sendEl,
    counterText: document.getElementById('counter')?.textContent,
    emojiAttrs: [...emojiEl.attributes].map((a) => a.name).filter((n) => n.startsWith('data-sela')),
    sendAttrs: [...sendEl.attributes].map((a) => a.name).filter((n) => n.startsWith('data-sela')),
    pillAttrs: [...pill.attributes].map((a) => a.name).filter((n) => n.startsWith('data-sela')),
  };
};

function assertUntouchedNative(m, label) {
  assert.ok(
    Math.abs(m.emoji.w - 24) <= 0.25,
    `${label}: native Emoji stays 24px, got ${m.emoji.w}`,
  );
  assert.ok(Math.abs(m.emoji.h - 24) <= 0.25, `${label}: native Emoji stays 24px high`);
  assert.ok(Math.abs(m.send.w - 24) <= 0.25, `${label}: native Send stays 24px, got ${m.send.w}`);
  assert.ok(Math.abs(m.send.h - 24) <= 0.25, `${label}: native Send stays 24px high`);
  assert.equal(m.emojiStyle, null, `${label}: Emoji receives no inline geometry`);
  assert.equal(m.sendStyle, null, `${label}: Send receives no inline geometry`);
  assert.equal(m.emojiSvgStyle, null, `${label}: Emoji SVG style untouched`);
  assert.equal(m.sendSvgStyle, null, `${label}: Send SVG style untouched`);
  assert.equal(m.emojiAttrs.length, 0, `${label}: Emoji has no peer markers`);
  assert.equal(m.sendAttrs.length, 0, `${label}: Send has no peer markers`);
  if (m.likeVisible) {
    assert.ok(
      !/width|height/.test(String(m.likeStyle || '')),
      `${label}: Love keeps native 38px size (${m.likeStyle})`,
    );
    assert.ok(
      Math.abs(m.like.w - 38) <= 0.25,
      `${label}: native Love disc stays 38px, got ${m.like.w}`,
    );
    assert.ok(Math.abs(m.like.h - 38) <= 0.25, `${label}: native Love disc stays 38px high`);
  }
}

function assertGhost(m, label, zoom = 1) {
  assert.equal(m.chipMode, 'ghost', `${label}: light theme uses ghost mode`);
  assert.equal(
    m.chipBg,
    'rgba(0, 0, 0, 0)',
    `${label}: ghost surface is transparent at rest, got ${m.chipBg}`,
  );
  assert.match(
    m.chipColor,
    /rgba?\(22, 24, 35/,
    `${label}: ghost icon uses native dark ink, got ${m.chipColor}`,
  );
  assert.ok(m.chipInk, `${label}: Sela icon present`);
  const ink = Math.max(m.chipInk.w, m.chipInk.h) / zoom;
  assert.ok(
    ink >= 18.5 && ink <= 21.5,
    `${label}: ghost 文A ink ${ink.toFixed(2)}px must match native icon weight (~20px)`,
  );
  assert.ok(Math.abs(m.chipInk.cx - m.host.cx) <= 0.75 * zoom, `${label}: ghost icon centred x`);
  assert.ok(Math.abs(m.chipInk.cy - m.host.cy) <= 0.75 * zoom, `${label}: ghost icon centred y`);
}

test('light empty: native Emoji/Send/Love are untouched and Sela blends as a 24px ghost icon', async (t) => {
  const p = await open(t);
  const m = await p.evaluate(MEASURE);
  assertUntouchedNative(m, 'light empty');
  assert.ok(
    Math.abs(m.host.w - 24) <= 0.25,
    `Sela host matches native control box 24px, got ${m.host.w}`,
  );
  assert.ok(
    Math.abs(m.host.h - 24) <= 0.25,
    `Sela host matches native control box 24px high, got ${m.host.h}`,
  );
  assert.ok(Math.abs(m.chipSize.w - 24) <= 0.25, 'painted Sela box is 24px');
  assert.equal(m.hostBeforeSend, true, 'Sela sits immediately before Send');
  assertGhost(m, 'light empty');
  assert.ok(
    Math.abs(m.host.left - m.emoji.right - 8) <= 0.85,
    `Emoji↔Sela gap ${(m.host.left - m.emoji.right).toFixed(2)}px`,
  );
  assert.ok(
    Math.abs(m.pill.right - m.host.right - 8) <= 0.85,
    `Sela↔form edge gap ${(m.pill.right - m.host.right).toFixed(2)}px`,
  );
  assert.ok(Math.abs(m.host.cy - m.emoji.cy) <= 0.6, 'Sela shares the native control centre line');
  assert.ok(Math.abs(m.host.cy - m.pill.cy) <= 0.6, 'Sela on pill centre line');
  assert.ok(
    m.edPadR > 0 && m.edPadR < 50,
    `single-line overlay reserves a small right pad (${m.edPadR}px)`,
  );
  const padProbe = await p.evaluate(() => ({
    right:
      document.getElementById('input').getBoundingClientRect().right -
      (parseFloat(getComputedStyle(document.getElementById('input')).paddingRight) || 0),
    emojiLeft: document.getElementById('emojiBtn').getBoundingClientRect().left,
  }));
  assert.ok(
    padProbe.right <= padProbe.emojiLeft - 7.5,
    `single-line text stops before Sela/Emoji (${padProbe.right.toFixed(1)} vs ${padProbe.emojiLeft.toFixed(1)})`,
  );
  assert.equal(m.sendVisible, false, 'Send hidden while empty');
  assert.equal(m.likeVisible, true, 'Love visible while empty');

  // Hover reveals a soft native-like disc and press scales in place.
  await p.locator('[data-sela-compose]').hover();
  await p.waitForTimeout(240);
  const hover = await p.evaluate(MEASURE);
  assert.equal(
    hover.chipBg,
    'rgba(22, 24, 35, 0.06)',
    `hover disc must appear, got ${hover.chipBg}`,
  );
  assert.deepEqual(hover.chip, hover.host, 'hover must not move/resize the button');
  const hb = await p.evaluate(() => {
    const r = document.querySelector('[data-sela-compose]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.mouse.move(hb.x, hb.y);
  await p.mouse.down();
  await p.waitForTimeout(190);
  const pressed = await p.evaluate(() => {
    const h = document.querySelector('[data-sela-compose]').getBoundingClientRect();
    return {
      host: [h.left, h.top, h.width, h.height],
      transform: getComputedStyle(composeRoot.querySelector('button.selaBtn')).transform,
      bg: getComputedStyle(composeRoot.querySelector('button.selaBtn'), '::before').backgroundColor,
    };
  });
  await p.mouse.up();
  assert.notEqual(pressed.transform, 'none', 'press gives a tactile scale');
  assert.match(
    pressed.transform,
    /matrix\(0\.9|matrix\(0\.89|matrix\(0\.91/,
    'press scales to ~0.92',
  );
  assert.deepEqual(
    pressed.host.map((v) => +v.toFixed(1)),
    [+m.host.left.toFixed(1), +m.host.top.toFixed(1), 24, 24],
    'press transform never shifts layout box',
  );
  assert.equal(pressed.bg, 'rgba(22, 24, 35, 0.1)', 'pressed ghost reveals the stronger disc');
  await p.keyboard.press('Escape'); // empty click opened the picker; close it before checking rest
  await p.mouse.move(10, 10);
  await p.waitForTimeout(300);
  const rest = await p.evaluate(MEASURE);
  assert.equal(rest.chipBg, 'rgba(0, 0, 0, 0)', 'hover disc fades back out');
  await p.evaluate(() => window.__setTyping(''));
});

test('light typing multiline matches native OFF layout while Sela rides in the footer', async (t) => {
  const off = await open(t, { ext: false });
  await off.evaluate((text) => window.__setTyping(text), LONG);
  await off.waitForTimeout(450);
  const o = await off.evaluate(MEASURE);

  const on = await open(t);
  await on.evaluate((text) => window.__setTyping(text), LONG);
  await on.waitForTimeout(650);
  const m = await on.evaluate(MEASURE);
  assertUntouchedNative(m, 'light typing');
  assert.equal(m.sendVisible, true, 'Send visible while typing');
  assert.equal(m.likeVisible, false, 'Love hidden while typing');
  // Form geometry, text width, footer and counter must equal native OFF.
  for (const k of ['pill', 'ed', 'footer', 'counter']) {
    for (const side of ['left', 'top', 'right', 'bottom', 'w', 'h']) {
      assert.ok(
        Math.abs(m[k][side] - o[k][side]) <= 0.8,
        `multiline ${k}.${side} must match native OFF (${m[k][side].toFixed(2)} vs ${o[k][side].toFixed(2)})`,
      );
    }
  }
  assert.equal(m.counterText, o.counterText, 'counter text matches native');
  assert.equal(m.edPadR, 0, `multiline editor must not get padding-right (got ${m.edPadR})`);
  assert.equal(m.edStyle, o.edStyle, 'editor inline style matches native OFF');
  assert.ok(
    m.host.top >= m.ed.bottom - 1,
    `Sela sits in the footer below the editor (host top ${m.host.top} vs editor bottom ${m.ed.bottom})`,
  );
  assert.ok(
    Math.abs(m.host.cy - m.send.cy) <= 0.6,
    'Sela shares Send footer centre line, not form centre',
  );
  assert.ok(Math.abs(m.send.left - o.send.left) <= 0.8, 'Send keeps its native position');
  assert.ok(
    Math.abs(m.emoji.left - (o.emoji.left - 32)) <= 0.8,
    `Emoji shifts left by Sela 24 + gap 8 only (${m.emoji.left} vs ${o.emoji.left})`,
  );
  assert.ok(Math.abs(m.host.left - m.emoji.right - 8) <= 0.85, 'Emoji↔Sela gap 8px');
  assert.ok(Math.abs(m.send.left - m.host.right - 8) <= 0.85, 'Sela↔Send gap 8px');
  assert.ok(Math.abs(m.pill.right - m.send.right - 8) <= 0.85, 'Send↔pill edge inset 8px');
  assert.ok(
    Math.abs(m.host.w - 24) <= 0.25 && Math.abs(m.host.h - 24) <= 0.25,
    'Sela stays native 24px in multiline',
  );
  assertGhost(m, 'light typing');
  assert.match(m.sendBg, /rgb\(254, 44, 85\)/, 'native Send active pink circle untouched');

  // Send click still lands on TikTok's handler, Sela does not trigger Send.
  await on.evaluate(() => {
    window.__sends = 0;
  });
  await on.mouse.click(m.send.cx, m.send.cy);
  await on.waitForTimeout(60);
  assert.equal(await on.evaluate(() => window.__sends), 1, 'Send click arrives');
  await on.evaluate(() => window.__setTyping(''));
  await on.waitForTimeout(500);
  const back = await on.evaluate(MEASURE);
  assert.equal(back.likeVisible, true, 'Love returns when empty');
  assert.ok(Math.abs(back.pill.h - 40) <= 0.8, 'pill returns to 40px native single-line');
  assert.ok(
    back.edPadR > 0 && back.edPadR < 50,
    `single-line editor reserve returns (${back.edPadR}px)`,
  );
  const backPad = await on.evaluate(() => ({
    right:
      document.getElementById('input').getBoundingClientRect().right -
      (parseFloat(getComputedStyle(document.getElementById('input')).paddingRight) || 0),
    emojiLeft: document.getElementById('emojiBtn').getBoundingClientRect().left,
  }));
  assert.ok(
    backPad.right <= backPad.emojiLeft - 7.5,
    'single-line text stops before buttons after clear',
  );
});

test('dark mode: Sela is a native-size neutral disc and stays consistent across empty/typing', async (t) => {
  const p = await open(t, { dark: true });
  const idle = await p.evaluate(MEASURE);
  assertUntouchedNative(idle, 'dark empty');
  assert.ok(Math.abs(idle.host.w - 24) <= 0.25, 'dark Sela matches native 24px control box');
  assert.equal(idle.chipMode, 'disc', 'dark theme uses native disc mode');
  assert.equal(
    idle.chipBg,
    'rgb(96, 96, 96)',
    `dark Sela copies Send neutral #606060, got ${idle.chipBg}`,
  );
  assert.match(idle.chipColor, /rgba\(255, 255, 255/, 'dark Sela icon is light');
  assert.ok(
    idle.chipInk &&
      Math.max(idle.chipInk.w, idle.chipInk.h) >= 13 &&
      Math.max(idle.chipInk.w, idle.chipInk.h) <= 15,
    `darkSela icon ~14px, got ${idle.chipInk?.w}`,
  );
  assert.ok(
    Math.abs(idle.chipInk.cx - idle.host.cx) <= 0.75 &&
      Math.abs(idle.chipInk.cy - idle.host.cy) <= 0.75,
    'dark icon centred',
  );

  await p.evaluate((text) => window.__setTyping(text), LONG);
  await p.waitForTimeout(650);
  const typing = await p.evaluate(MEASURE);
  assertUntouchedNative(typing, 'dark typing');
  assert.ok(Math.abs(typing.host.w - 24) <= 0.25, 'dark Sela stays 24px in footer');
  assert.equal(typing.chipMode, 'disc');
  assert.equal(
    typing.chipBg,
    'rgb(96, 96, 96)',
    `dark Sela surface stays #606060 while Send turns pink, got ${typing.chipBg}`,
  );
  assert.equal(typing.edPadR, 0, 'dark multiline never narrows the editor');
  assert.ok(
    Math.abs(typing.host.cy - typing.send.cy) <= 0.6,
    'dark Sela stays on native footer line',
  );
  await p.evaluate(() => window.__setTyping(''));
});

test('regressions: mounting mid-multiline stays 24px; React resets, zoom, widths and cleanup hold', async (t) => {
  // Extension mounts when the form is already multiline (>80px pill).
  const late = await open(t, { beforeWatch: () => window.__setTyping('z'.repeat(112)) });
  const lm = await late.evaluate(MEASURE);
  assert.ok(lm.pill.h > 80, `fixture is genuinely multiline (${lm.pill.h}px)`);
  assert.ok(Math.abs(lm.host.w - 24) <= 0.25, 'late mount still uses 24px native box, never 36px');
  assert.ok(Math.abs(lm.host.h - 24) <= 0.25, 'late mount stays 24px high');
  assert.equal(lm.edPadR, 0, 'late mount adds no editor padding');
  assertGhost(lm, 'late mount');
  assert.equal(lm.counterText, LONG.length + '/150', 'counter untouched');
  await late.evaluate(() => window.__setTyping(''));

  // React drops row style + host; the watcher restores Sela & alignment.
  const p = await open(t);
  await p.evaluate((text) => window.__setTyping(text), LONG);
  await p.waitForTimeout(600);
  await p.evaluate(() => {
    document
      .getElementById('controls')
      .setAttribute('style', 'transform: translateX(16px); transition: transform 300ms linear;');
    document.querySelector('[data-sela-compose]').remove();
  });
  await p.waitForTimeout(650);
  const rr = await p.evaluate(MEASURE);
  assert.ok(rr.host, 'Sela remounts after React removes it');
  assert.ok(Math.abs(rr.host.w - 24) <= 0.25, 'remounted Sela stays 24px');
  assert.ok(Math.abs(rr.send.left - rr.host.right - 8) <= 0.85, 'remounted row keeps 8px gap');
  assert.ok(rr.edPadR === 0, 'remount adds no multiline padding');

  // Zoom 337.5%: CSS metrics stay native, icons stay centred.
  await p.evaluate(async () => {
    document.body.style.zoom = '3.375';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 120));
  });
  await p.waitForTimeout(450);
  const zoomed = await p.evaluate(MEASURE);
  const z = 3.375;
  assert.ok(
    Math.abs(zoomed.host.w / z - 24) <= 0.8,
    `zoomed Sela stays 24 CSS px (${(zoomed.host.w / z).toFixed(2)})`,
  );
  assert.ok(Math.abs(zoomed.emoji.w / z - 24) <= 0.8, 'zoomed Emoji stays native 24 CSS px');
  assert.ok(
    Math.abs(zoomed.chipInk.cx - zoomed.host.cx) <= 0.9 * z &&
      Math.abs(zoomed.chipInk.cy - zoomed.host.cy) <= 0.9 * z,
    'zoomed icon centred',
  );
  await p.evaluate(async () => {
    document.body.style.zoom = '1';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 120));
  });
  await p.waitForTimeout(350);

  // Responsive widths: no horizontal overflow, Sela stays matched to native.
  for (const [w, h] of [
    [1366, 768],
    [768, 800],
    [390, 844],
    [320, 640],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(260);
    const m = await p.evaluate(MEASURE);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= w + 1, `${w}px: no horizontal overflow (${sw})`);
    assert.ok(Math.abs(m.host.w - 24) <= 0.25, `${w}px: Sela 24px`);
    assert.ok(Math.abs(m.host.cy - m.send.cy) <= 0.65, `${w}px: Sela on footer line`);
    assert.ok(Math.abs(m.send.left - m.host.right - 8) <= 0.85, `${w}px: 8px gap`);
  }

  // Stop: restore every inline style on connected and detached nodes, remove markers.
  await p.setViewportSize({ width: 900, height: 520 });
  await p.evaluate(() => window.__setTyping(''));
  await p.waitForTimeout(450);
  await p.evaluate(() => {
    window.__detachedSend = document.getElementById('sendBtn');
    window.__detachedSend.remove();
    command({ type: 'stop' });
  });
  await p.waitForTimeout(300);
  const clean = await p.evaluate(() => ({
    composes: document.querySelectorAll('[data-sela-compose]').length,
    markers: document.querySelectorAll(
      '[data-sela-compose],[data-sela-peer],[data-sela-like-disc],[data-sela-like-slot],[data-sela-like-wrap],[data-sela-like-icon-box],[data-sela-like-svg]',
    ).length,
    styles: document.querySelectorAll('style[data-sela-like-style],style[data-sela-peer-style]')
      .length,
    orig: window.__orig,
    origSvg: window.__origSvg,
    now: Object.fromEntries(
      Object.keys(window.__orig).map((id) => [
        id,
        document.getElementById(id)?.getAttribute('style'),
      ]),
    ),
    nowSvg: Object.fromEntries(
      Object.keys(window.__origSvg).map((k) => [
        k,
        document
          .querySelector(
            k === 'emojiSvg' ? '#emojiBtn svg' : k === 'sendSvg' ? '#sendBtn svg' : '#likeBtn svg',
          )
          ?.getAttribute('style'),
      ]),
    ),
    detachedSendStyle: window.__detachedSend?.getAttribute('style'),
    detachedSendSvg: window.__detachedSend?.querySelector('svg')?.getAttribute('style'),
  }));
  assert.equal(clean.composes, 0, 'chip removed on stop');
  assert.equal(clean.markers, 0, 'all Sela markers removed');
  assert.equal(clean.styles, 0, 'injected stylesheets removed');
  assert.equal(clean.detachedSendStyle, clean.orig.sendBtn, 'detached Send style restored');
  assert.equal(clean.detachedSendSvg, null, 'detached Send SVG untouched');
  const parse = (s) =>
    Object.fromEntries(
      String(s || '')
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => {
          const i = x.indexOf(':');
          return [x.slice(0, i).trim(), x.slice(i + 1).trim()];
        }),
    );
  for (const id of Object.keys(clean.orig)) {
    if (id === 'likeIconWrap') continue;
    assert.deepEqual(parse(clean.now[id]), parse(clean.orig[id]), `${id}: inline style restored`);
  }
  for (const k of Object.keys(clean.origSvg)) {
    if (k === 'sendSvg') continue; // inside detached Send, asserted above
    assert.equal(clean.nowSvg[k], clean.origSvg[k], `${k}: SVG untouched`);
  }
});

test('animation: click/state kicks run on the icon and reduced-motion disables them', async (t) => {
  const p = await open(t);
  await p.evaluate(() => {
    command({ type: 'hostLang', lang: 'id', label: 'Indonesia', source: 'voice' });
    window.__setTyping('Halo apa kabar');
  });
  await p.waitForTimeout(500);
  const scan = await p.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.mouse.click(scan.x, scan.y);
  // The click must have reached the chip before reading its state (a slow VM
  // can deliver the click after a fixed 80ms wait).
  await p
    .waitForFunction(
      () => composeRoot?.querySelector('button.selaBtn')?.dataset.state === 'busy',
      null,
      { timeout: 2000 },
    )
    .catch(() => {});
  const busy = await p.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const dots = [...btn.querySelectorAll('svg[data-mark="busy"] circle')];
    return {
      state: btn.dataset.state,
      anim: dots.map((c) => getComputedStyle(c).animationName),
      anims: dots.reduce((n, c) => n + c.getAnimations().length, 0),
    };
  });
  assert.equal(busy.state, 'busy', 'click starts translation');
  assert.ok(busy.anim.every((n) => n === 'selaDot') && busy.anims > 0, 'busy dots animate');
  // Simulate a successful response → undo state triggers the icon kick.
  const req = await p.evaluate(() => window.events.findLast((e) => e.type === 'compose'));
  await p.evaluate(
    (req) =>
      command({
        type: 'composed',
        id: req.id,
        text: 'Halo apa kabar?',
        lang: 'id',
        label: 'Indonesia',
      }),
    req,
  );
  await p.waitForTimeout(70);
  const undo = await p.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const ic = btn.querySelector('svg[data-mark="undo"]');
    return {
      state: btn.dataset.state,
      kick: ic.classList.contains('kick'),
      anim: getComputedStyle(ic).animationName,
    };
  });
  assert.equal(undo.state, 'undo', 'successful response shows undo');
  assert.ok(undo.kick || undo.anim === 'selaUndoKick', `undo icon kicks (${JSON.stringify(undo)})`);
  await p.waitForTimeout(550);
  const settled = await p.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const ic = btn.querySelector('svg[data-mark="undo"]');
    return { kick: ic.classList.contains('kick'), transform: getComputedStyle(ic).transform };
  });
  assert.equal(settled.kick, false, 'kick class cleans up after animation');
  assert.equal(settled.transform, 'none', 'icon settles without residual transform');

  // Reduced motion: transitions/animations disabled, interaction still works.
  const rp = await open(t, { reducedMotion: 'reduce' });
  const rm = await rp.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const svg = btn.querySelector('svg[data-mark="translate"]');
    return {
      btnTd: getComputedStyle(btn).transitionDuration,
      svgAnim: getComputedStyle(svg).animationName,
    };
  });
  assert.match(rm.btnTd, /^0s/, 'reduced motion disables transitions');
  assert.equal(rm.svgAnim, 'none', 'reduced motion disables icon animations');
  await rp.evaluate(() => window.__setTyping('Halo'));
  await rp.waitForTimeout(400);
  const center = await rp.evaluate(() => {
    const r = document.querySelector('[data-sela-compose]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await rp.mouse.click(center.x, center.y);
  await rp.waitForTimeout(80);
  const after = await rp.evaluate(() => ({
    aria: composeRoot.querySelector('button.selaBtn').getAttribute('aria-expanded'),
    state: composeRoot.querySelector('button.selaBtn').dataset.state,
  }));
  assert.ok(
    after.aria === 'true' || after.state === 'idle',
    `reduced motion still opens picker/acts (${JSON.stringify(after)})`,
  );
});
