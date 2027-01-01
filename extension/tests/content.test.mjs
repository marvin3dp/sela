import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ext = resolve(import.meta.dirname, '..');
const fixture = readFileSync(resolve(import.meta.dirname, 'fixture.html'), 'utf8');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());
async function open(t, chat = true, delayWatch = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto('https://www.tiktok.com/@tester/live');
  await page.evaluate(() => {
    // Hold a test reference only: a page in production receives no access
    // to the closed shadow containing translations.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const shadow = attach.call(this, options);
      if (this.hasAttribute('data-sela-captions')) window.subRoot = shadow;
      if (this.hasAttribute('data-sela-compose')) window.composeRoot = shadow;
      if (this.hasAttribute('data-sela-picker')) window.pickerRoot = shadow;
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
    window.connectSela = () => connect.forEach((f) => f(port));
    window.command = (m) => receive.forEach((f) => f(m));
    window.disconnectSela = () => port.disconnect();
    window.rows = () => events.filter((e) => e.type === 'rows').flatMap((e) => e.rows);
  });
  await page.addScriptTag({ path: resolve(ext, 'captions.js') });
  await page.addScriptTag({ path: resolve(ext, 'content.js') });
  await page.addScriptTag({ path: resolve(ext, 'captions.js') });
  await page.addScriptTag({ path: resolve(ext, 'content.js') });
  await page.evaluate(() => window.connectSela());
  if (!delayWatch) {
    await page.evaluate(
      (chat) => window.command({ type: 'watch', chat, path: location.pathname }),
      chat,
    );
    await page.waitForFunction(() => events.some((e) => e.type === 'room'));
  }
  return page;
}
test('different visible layouts keep author local and emoji, ignore gifts, notices, hidden text and drafts', async (t) => {
  const p = await open(t);
  await p.waitForFunction(() => rows().length >= 4);
  const result = await p.evaluate(() => ({
    first: events.find((e) => e.type === 'room'),
    rows: rows(),
  }));
  assert.ok(result.first.video && result.first.chat);
  assert.deepEqual(result.rows, [
    { author: 'Mina', text: 'Can I order two? 💚' },
    { author: 'Mei', text: 'あしたも配信しますか？' },
    { author: 'Anna', text: '¿Qué hora es?' },
    { author: 'Alya', text: 'Hello world 🌻' },
  ]);
});
test('late text, reused nodes, identical DOM redraw and added rows are handled once', async (t) => {
  const p = await open(t);
  await p.waitForFunction(() => rows().length >= 4);
  await p.evaluate(() => {
    const one = document.querySelector('#one');
    one.replaceWith(one.cloneNode(true));
    document.querySelector('#waiting').innerHTML =
      '<span data-e2e="message-owner-name">Jia</span><span data-e2e="chat-message-text">Vale!</span>';
    const div = document.createElement('div');
    div.className = 'live-shared-ui-chat-list-chat-message';
    div.innerHTML =
      '<span data-e2e="message-owner-name">Joy</span><span class="live-shared-ui-chat-list-chat-message-comment">Merci beaucoup</span>';
    document.querySelector('section').append(div);
  });
  await p.waitForFunction(() => rows().some((r) => r.text === 'Merci beaucoup'));
  await p.evaluate(
    () =>
      (document.querySelector('#waiting [data-e2e=chat-message-text]').firstChild.data = 'Encore!'),
  );
  await p.waitForFunction(() => rows().some((r) => r.text === 'Encore!'));
  const list = await p.evaluate(() => rows());
  assert.equal(list.length, 7);
  assert.equal(list.at(-1).author, 'Jia');
});
test('no scanning before explicit watch, no chat when disabled, correct video overlay and clean teardown on room change', async (t) => {
  const p = await open(t, false, true);
  assert.equal(await p.evaluate(() => events.length), 0);
  await p.evaluate(() => {
    command({ type: 'watch', chat: false, path: location.pathname });
    command({
      type: 'caption',
      text: '<img onerror="evil()"> Mulai sekarang.',
      lang: 'id',
      size: 'medium',
    });
  });
  const overlay = p.locator('[data-sela-captions]');
  await overlay.waitFor({ state: 'attached' });
  const box = await overlay.boundingBox();
  assert.ok(box.x < 400 && box.x > 0 && box.width < 730);
  assert.equal(await p.locator('img[onerror]').count(), 0);
  assert.deepEqual(await p.evaluate(() => rows()), []);
  await p.evaluate(() => history.pushState({}, '', '/@other/live'));
  await p.waitForFunction(() => events.some((e) => e.type === 'leave'));
  assert.equal(await overlay.count(), 0);
});
test('comment area can mount later; disconnect removes overlay and stops observing', async (t) => {
  const p = await open(t, true, true);
  await p.evaluate(() => {
    window.list = document.querySelector('section');
    list.remove();
    command({ type: 'watch', chat: true, path: location.pathname });
  });
  await p.waitForFunction(() => events.some((e) => e.type === 'room' && !e.chat));
  await p.evaluate(() => document.querySelector('main').append(list));
  await p.waitForFunction(() => rows().length >= 4);
  await p.evaluate(() => {
    command({ type: 'caption', text: 'Selamat datang!' });
    disconnectSela();
    document.querySelector('#plain').textContent = 'bye';
  });
  await p.waitForTimeout(270);
  assert.equal(await p.locator('[data-sela-captions]').count(), 0);
  assert.equal(await p.evaluate(() => rows().length), 4);
});
test('wrong room path during setup refuses to start scanning', async (t) => {
  const p = await open(t, true, true);
  await p.evaluate(() => command({ type: 'watch', chat: true, path: '/@different/live' }));
  await p.waitForFunction(() => events.some((e) => e.type === 'leave'));
  assert.deepEqual(await p.evaluate(() => rows()), []);
});

test('only rendered chat in the visible part of a nested scroller is sent', async (t) => {
  const p = await open(t, true, true);
  await p.evaluate(() => {
    document.querySelector('section').innerHTML = `
      <div data-e2e="chat-message"><span data-e2e="message-owner-name">Hidden</span>
        <div aria-hidden="true"><span data-e2e="chat-message-text">Hidden body</span></div>
      </div>
      <div data-e2e="chat-message"><span data-e2e="message-owner-name">Hidden</span>
        <div style="display:none"><span data-e2e="chat-message-text">Not rendered</span></div>
      </div>
      <div id="scrollBox" style="height:33px;overflow:auto">
        <div data-e2e="chat-message" style="height:42px"><span data-e2e="message-owner-name">Mei</span><span data-e2e="chat-message-text">Hello!</span></div>
        <div data-e2e="chat-message" style="height:30px"><span data-e2e="message-owner-name">Ari</span><span data-e2e="chat-message-text">Later</span></div>
      </div>`;
    command({ type: 'watch', chat: true, path: location.pathname });
  });
  await p.waitForFunction(() => rows().some((row) => row.text === 'Hello!'));
  assert.deepEqual(await p.evaluate(() => rows()), [{ author: 'Mei', text: 'Hello!' }]);
  await p.evaluate(() => {
    document.querySelector('#scrollBox').scrollTop = 41;
  });
  await p.waitForFunction(() => rows().length === 2);
  assert.deepEqual(await p.evaluate(() => rows()[1]), { author: 'Ari', text: 'Later' });
});

test('live subtitle sits on the portrait image without a box, follows style and font changes, and fully releases on stop', async (t) => {
  const p = await open(t, false, true);
  await p.evaluate(
    (font) => {
      const v = document.querySelector('#stream');
      Object.defineProperties(v, { videoWidth: { value: 540 }, videoHeight: { value: 1080 } });
      v.style.cssText = 'width:508px;height:480px;object-fit:contain';
      command({ type: 'watch', path: location.pathname, chat: false, font });
      command({
        type: 'caption',
        text: 'Aku suka sekali. Apa ini lagumu? Keren sekali.',
        lang: 'id',
        size: 'medium',
        motion: 'word',
      });
    },
    readFileSync(resolve(ext, 'assets/lora.ttf'), 'base64'),
  );
  const overlay = p.locator('[data-sela-captions]');
  await overlay.waitFor({ state: 'attached' });
  await p.waitForTimeout(230);
  const data = await p.evaluate(() => {
    const css = getComputedStyle(subRoot.firstElementChild);
    const bits = Array.from(subRoot.querySelectorAll('[data-bit]'));
    return {
      bg: css.backgroundColor,
      box: css.boxShadow,
      loaded: [...document.fonts].some((f) => f.family.includes('Lora') && f.status === 'loaded'),
      ink: bits.filter((e) => Number(getComputedStyle(e).opacity) > 0.1).length,
      all: bits.length,
      px: parseFloat(css.fontSize),
    };
  });
  assert.equal(data.bg, 'rgba(0, 0, 0, 0)');
  assert.equal(data.box, 'none');
  assert.ok(data.loaded);
  assert.ok(data.ink > 0 && data.ink < data.all);
  const box = await overlay.boundingBox();
  assert.ok(box.width <= 380 && box.width >= 214);
  assert.ok(Math.abs(box.x + box.width / 2 - 284) <= 1);
  assert.ok(box.y + box.height < 465);
  await p.evaluate(() =>
    command({ type: 'style', size: 'large', motion: 'instant', pace: 'normal', position: 'high' }),
  );
  await p.waitForTimeout(90);
  const high = await overlay.boundingBox();
  assert.ok(high.y + high.height < box.y + box.height - 20);
  assert.ok(
    await p.evaluate(
      (px) => parseFloat(getComputedStyle(subRoot.firstElementChild).fontSize) > px,
      data.px,
    ),
  );
  await p.evaluate(() => {
    document.querySelector('#stream').style.marginLeft = '35px';
    dispatchEvent(new Event('resize'));
  });
  await p.waitForTimeout(90);
  const moved = await overlay.boundingBox();
  assert.ok(Math.abs(moved.x + 0.5 * moved.width - 319) <= 1);
  await p.evaluate(() => command({ type: 'stop' }));
  assert.equal(await overlay.count(), 0);
  assert.equal(
    await p.evaluate(
      () => [...document.fonts].filter((f) => f.family.includes('Sela Lora')).length,
    ),
    0,
  );
});

test('new cues catch up promptly and a cleared or disconnected caption cannot return', async (t) => {
  const p = await open(t, false);
  await p.evaluate(() => {
    command({
      type: 'caption',
      text: 'Kalimat pertama yang panjang dan cukup rumit untuk dituliskan satu per satu.',
      motion: 'letter',
      lang: 'id',
      pace: 'slow',
    });
  });
  await p.waitForTimeout(190);
  await p.evaluate(() =>
    command({ type: 'caption', text: 'Kalimat kedua.', motion: 'word', lang: 'id' }),
  );
  await p.waitForFunction(() => window.subRoot?.textContent.includes('Kalimat kedua.'), null, {
    timeout: 1700,
  });
  await p.evaluate(() => {
    command({ type: 'caption', text: 'Belum terlihat' });
    command({ type: 'caption', text: '' });
  });
  await p.waitForTimeout(500);
  assert.equal(await p.locator('[data-sela-captions]').count(), 0);
  await p.evaluate(() => {
    command({ type: 'caption', text: 'Halo.' });
    disconnectSela();
  });
  assert.equal(await p.locator('[data-sela-captions]').count(), 0);
});

test('optional local Thai fallback is loaded with Lora and removed when leaving', async (t) => {
  const p = await open(t, false, true);
  await p.evaluate(
    ([font, thaiFont]) => {
      command({ type: 'watch', path: location.pathname, chat: false, font, thaiFont });
      command({
        type: 'caption',
        text: 'สวัสดีตอนเย็นครับวันนี้เป็นอย่างไรบ้าง',
        lang: 'th',
        motion: 'word',
      });
    },
    ['lora.ttf', 'noto-thai.woff2'].map((name) =>
      readFileSync(resolve(ext, 'assets', name), 'base64'),
    ),
  );
  await p.waitForFunction(() => window.subRoot?.querySelector('[data-bit]'));
  const families = () =>
    p.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
  assert.ok((await families()).some((x) => x.includes('Thai')));
  assert.match(
    await p.evaluate(() => getComputedStyle(subRoot.firstElementChild).fontFamily),
    /Thai/,
  );
  await p.evaluate(() => disconnectSela());
  assert.deepEqual(await families(), []);
});

test('the same live subtitle follows the full-screen player wrapper and returns to the page on exit', async (t) => {
  const p = await open(t, false);
  await p.evaluate(async () => {
    command({ type: 'caption', text: 'Malam ini di Tokyo.', motion: 'word', lang: 'id' });
    await document.querySelector('main').requestFullscreen();
  });
  const player = p.locator('#stream'),
    sub = p.locator('[data-sela-captions]');
  const check = async () => {
    const a = await player.boundingBox(),
      b = await sub.boundingBox();
    assert.equal(await sub.count(), 1);
    assert.ok(b.y >= a.y && b.y + b.height < a.y + a.height);
    assert.ok(Math.abs(a.x + a.width * 0.5 - b.x - b.width * 0.5) < 1);
  };
  await p.waitForFunction(() => document.fullscreenElement?.contains(subRoot.host));
  await check();
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForFunction(() => subRoot.host.parentElement === document.documentElement);
  await check();
});

test('an interrupted long subtitle finishes just the current phrase, never a rapid flash of later pages', async (t) => {
  const p = await open(t, false);
  await p.evaluate(() => {
    const v = document.querySelector('#stream');
    v.style.cssText = 'width:280px;height:505px';
    command({
      type: 'caption',
      text: 'Kalian ingin mendengarkan lagu yang mana? Aku juga mempunyai beberapa lagu baru. Apakah kalian ingin mendengar lagu terbaru? Aku siap bermain untuk kalian semua. Tunggu sebentar, ya.',
      motion: 'letter',
      pace: 'slow',
      lang: 'id',
    });
  });
  await p.waitForTimeout(210);
  await p.evaluate(() => {
    window.framesSeen = [subRoot.textContent];
    new MutationObserver(() => {
      if (framesSeen.at(-1) !== subRoot.textContent) framesSeen.push(subRoot.textContent);
    }).observe(subRoot, { subtree: true, childList: true });
    command({ type: 'caption', text: 'Ini dia!', lang: 'id', motion: 'word' });
  });
  await p.waitForFunction(() => subRoot.textContent === 'Ini dia!', null, { timeout: 1350 });
  const frames = await p.evaluate(() => framesSeen);
  assert.equal(frames.length, 2, frames.join(' / '));
});

test('auto-translate button mounts natively left of Submit without bloating the pill, portals its language picker above TikTok notices/overflow, supports Undo, and scales cleanly across viewports', async (t) => {
  const p = await open(t, true);
  const host = p.locator('[data-sela-compose]');
  await host.waitFor({ state: 'attached' });
  // A native-looking circular icon button: one diameter in every state, sized
  // like the Emoji button beside it and sitting on the same centre line.
  const layout = await p.evaluate(() => {
    const pill = document.getElementById('inputPill');
    const emoji = document.getElementById('emojiBtn');
    const h = document.querySelector('[data-sela-compose]'),
      post = document.getElementById('chatPost');
    const btn = composeRoot.querySelector('button.selaBtn');
    if (!btn) return { missingParts: true };
    const pr = pill.getBoundingClientRect(),
      er = emoji.getBoundingClientRect();
    const br = btn.getBoundingClientRect(),
      pb = post.getBoundingClientRect(),
      bs = getComputedStyle(btn);
    const icon = btn.querySelector('svg[data-mark]');
    const ib = icon ? icon.getBoundingClientRect() : null;
    return {
      nextIsPost: h.nextElementSibling === post,
      emojiLeftOfBtn: er.right <= br.left + 1,
      btnLeftOfPost: br.right <= pb.left + 1,
      round:
        Math.abs(br.width - br.height) <= 0.5 &&
        parseFloat(bs.borderTopLeftRadius) >= br.height / 2 - 0.5,
      noSep: !composeRoot.querySelector('.sep'),
      noCode: !composeRoot.querySelector('.code'),
      iconSquare: ib ? Math.abs(ib.width - ib.height) <= 0.5 : false,
      centreY: Math.abs((br.top + br.bottom) / 2 - (pb.top + pb.bottom) / 2) <= 1,
      emojiLine: Math.abs((br.top + br.bottom) / 2 - (er.top + er.bottom) / 2) <= 1.5,
      evenGap: Math.abs(br.left - er.right - (pb.left - br.right)) <= 2,
      sizeOk: br.width >= 20 && br.width <= Math.min(pb.width, pb.height) + 0.5,
      matchesEmoji: Math.abs(br.width - er.width) <= 1,
      pillUnbloated: pr.height <= 34,
      announced: events.some((e) => e.type === 'composer' && e.active),
    };
  });
  assert.deepEqual(layout, {
    nextIsPost: true,
    emojiLeftOfBtn: true,
    btnLeftOfPost: true,
    round: true,
    noSep: true,
    noCode: true,
    iconSquare: true,
    centreY: true,
    emojiLine: true,
    evenGap: true,
    sizeOk: true,
    matchesEmoji: true,
    pillUnbloated: true,
    announced: true,
  });

  // Every icon is dead centre in its own button, and the button itself is dead
  // centre in the bar: measured from the rendered boxes, not from the source.
  const centring = await p.evaluate(async () => {
    const out = [];
    const bar = document.getElementById('inputPill').getBoundingClientRect();
    const b = composeRoot.querySelector('button.selaBtn');
    for (const st of ['idle', 'busy', 'error', 'undo']) {
      b.setAttribute('data-state', st);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const br = b.getBoundingClientRect();
      const vis = [...b.querySelectorAll('svg[data-mark]')].find(
        (x) => x.getBoundingClientRect().width > 0,
      );
      if (!vis) {
        out.push({ st, missing: true });
        continue;
      }
      const r = vis.getBoundingClientRect(),
        bb = vis.getBBox();
      out.push({
        st,
        dx: +(r.left + r.width / 2 - (br.left + br.width / 2)).toFixed(2),
        dy: +(r.top + r.height / 2 - (br.top + br.height / 2)).toFixed(2),
        inkx: +(bb.x + bb.width / 2 - 12).toFixed(2),
        inky: +(bb.y + bb.height / 2 - 12).toFixed(2),
        barTop: +(br.top - bar.top - (bar.bottom - br.bottom)).toFixed(2),
      });
    }
    b.setAttribute('data-state', 'idle');
    return out;
  });
  for (const c of centring) {
    assert.ok(!c.missing, `${c.st}: no icon rendered`);
    assert.ok(Math.abs(c.dx) <= 0.5, `${c.st}: the icon sits ${c.dx}px off the horizontal centre`);
    assert.ok(Math.abs(c.dy) <= 0.5, `${c.st}: the icon sits ${c.dy}px off the vertical centre`);
    assert.ok(Math.abs(c.inkx) <= 0.5, `${c.st}: the drawn ink is ${c.inkx} units off centre`);
    assert.ok(
      Math.abs(c.inky) <= 0.5,
      `${c.st}: the drawn ink is ${c.inky} units off the centre line`,
    );
    assert.ok(
      Math.abs(c.barTop) <= 1,
      `${c.st}: the button is ${c.barTop}px off the middle of the bar`,
    );
  }
  await p.waitForTimeout(240); // let state colour transitions settle back to idle

  // Sela blends with the native row: Emoji and Kirim stay untouched, Sela's
  // box follows the Emoji control box, and its mark is centred.
  const peers = await p.evaluate(() => {
    const ink = (x) => {
      const el = x.querySelector('svg,img,canvas');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (el.tagName.toLowerCase() === 'svg' && el.viewBox.baseVal.width) {
        const vb = el.viewBox.baseVal,
          bb = el.getBBox();
        const sx = r.width / vb.width,
          sy = r.height / vb.height;
        return {
          w: +(bb.width * sx).toFixed(2),
          h: +(bb.height * sy).toFixed(2),
          cx: +(r.left + (bb.x + bb.width / 2) * sx).toFixed(2),
          cy: +(r.top + (bb.y + bb.height / 2) * sy).toFixed(2),
        };
      }
      return {
        w: +r.width.toFixed(2),
        h: +r.height.toFixed(2),
        cx: +(r.left + r.width / 2).toFixed(2),
        cy: +(r.top + r.height / 2).toFixed(2),
      };
    };
    const box = (x) => {
      const b = x.getBoundingClientRect();
      return {
        w: +b.width.toFixed(2),
        h: +b.height.toFixed(2),
        cx: +(b.left + b.width / 2).toFixed(2),
        cy: +(b.top + b.height / 2).toFixed(2),
      };
    };
    const chip = composeRoot.querySelector('button.selaBtn');
    const em = document.getElementById('emojiBtn'),
      post = document.getElementById('chatPost');
    return {
      emoji: box(em),
      send: box(post),
      chip: box(chip),
      marked: em.hasAttribute('data-sela-peer') || post.hasAttribute('data-sela-peer'),
      emStyle: em.getAttribute('style'),
      postStyle: post.getAttribute('style'),
      sendRadius: getComputedStyle(post).borderTopLeftRadius,
      chipBg: getComputedStyle(chip, '::before').backgroundColor,
      chipColor: getComputedStyle(chip).color,
      mode: chip.dataset.mode,
      ink: { chip: ink(chip) },
    };
  });
  assert.equal(peers.marked, false, 'native Emoji/Kirim must not be enrolled or restyled');
  assert.ok(!/important/i.test(peers.emStyle || ''), 'native Emoji keeps its own inline style');
  assert.ok(!/important/i.test(peers.postStyle || ''), 'native Kirim keeps its own inline style');
  assert.equal(peers.emoji.w, 20, 'native Emoji stays 20px in the fixture');
  assert.equal(peers.send.w, 22, 'native Send stays 22px in the fixture');
  assert.ok(
    Math.abs(peers.chip.w - peers.emoji.w) <= 0.6,
    `Sela follows the native Emoji box (${peers.chip.w} vs ${peers.emoji.w})`,
  );
  assert.ok(Math.abs(peers.chip.h - peers.emoji.h) <= 0.6, 'Sela matches native Emoji height');
  assert.ok(
    Math.abs(peers.emoji.cy - peers.chip.cy) <= 0.6 &&
      Math.abs(peers.send.cy - peers.chip.cy) <= 0.6,
    `Sela sits on the native row centre line: ${JSON.stringify(peers)}`,
  );
  assert.equal(peers.sendRadius, '50%', 'native Kirim stays round');
  assert.equal(peers.mode, 'disc', 'dark fixture uses the native disc treatment');
  assert.match(peers.chipColor, /rgba\(255, 255, 255/, 'dark Sela mark is light');
  assert.ok(peers.ink.chip, `chip icon present`);
  assert.ok(Math.abs(peers.ink.chip.cx - peers.chip.cx) <= 0.7, `chip ink centred x`);
  assert.ok(Math.abs(peers.ink.chip.cy - peers.chip.cy) <= 0.7, `chip ink centred y`);

  // Button and portal never leak into scanned chat rows
  await p.waitForFunction(() => rows().length >= 4);
  assert.ok(
    !(await p.evaluate(() => rows().some((r) => /JA|KO|Asli|Terjemah|Jepang/i.test(r.text)))),
  );

  await p.evaluate(() => {
    window.inputCount = 0;
    window.submitted = 0;
    document.getElementById('chatInput').addEventListener('input', () => window.inputCount++);
    document.getElementById('chatPost').addEventListener('click', () => window.submitted++);
  });

  // When host language is not yet detected, clicking opens the portaled language picker above overflow:hidden and high-z notices
  await p.evaluate(() => {
    const inp = document.getElementById('chatInput');
    inp.textContent = 'Lagunya enak banget! 🎸';
    composeRoot.querySelector('button.selaBtn').click();
  });
  const portalCheck = await p.evaluate(() => {
    const portalHost = document.querySelector('[data-sela-picker]');
    const card = window.pickerRoot?.querySelector('.picker');
    if (!portalHost || !card || card.hidden) return null;
    const cr = card.getBoundingClientRect();
    const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    return {
      inRoot: portalHost.parentElement === document.documentElement,
      fixed: getComputedStyle(portalHost).position === 'fixed',
      zIndex: Number(getComputedStyle(portalHost).zIndex),
      visibleWidth: cr.width > 150 && cr.height > 80,
      inViewport: cr.left >= 0 && cr.top >= 0 && cr.right <= innerWidth && cr.bottom <= innerHeight,
      topMostHit: hit === portalHost,
    };
  });
  assert.ok(portalCheck, 'portaled picker mounted and visible');
  assert.equal(
    portalCheck.inRoot,
    true,
    'picker portaled to documentElement, outside overflow:hidden pill',
  );
  assert.equal(portalCheck.fixed, true);
  assert.ok(
    portalCheck.zIndex >= 2147483640,
    'picker z-index sits above TikTok join/gift notice banners',
  );
  assert.equal(portalCheck.visibleWidth, true);
  assert.equal(portalCheck.inViewport, true);
  assert.equal(
    portalCheck.topMostHit,
    true,
    'picker is hit-testable above high-z liveNoticeBanner',
  );

  // Picking Japanese ('ja') sends compose request with to:'ja'
  await p.evaluate(() => pickerRoot.querySelector('[data-lang="ja"]').click());
  const req = await p.evaluate(() => events.findLast((e) => e.type === 'compose'));
  assert.equal(req.text, 'Lagunya enak banget! 🎸');
  assert.equal(req.to, 'ja');

  // Deliver composed response -> replaces editor text, fires input event, never clicks Submit, keeps compact width
  await p.evaluate(
    (id) =>
      command({ type: 'composed', id, text: 'めっちゃいい曲！ 🎸', lang: 'ja', label: 'Jepang' }),
    req.id,
  );
  const afterTranslate = await p.evaluate(() => {
    const btn = composeRoot.querySelector('button.selaBtn');
    const r = btn.getBoundingClientRect();
    const icon = [...btn.querySelectorAll('svg[data-mark]')].find(
      (x) => getComputedStyle(x).display !== 'none',
    );
    const bb = icon.getBBox();
    return {
      value: document.getElementById('chatInput').textContent,
      inputs: window.inputCount,
      submitted: window.submitted,
      mode: btn.dataset.state,
      btnWidth: r.width,
      btnHeight: r.height,
      iconName: icon.dataset.mark,
      iconDx: +(bb.x + bb.width / 2 - 12).toFixed(2),
      iconDy: +(bb.y + bb.height / 2 - 12).toFixed(2),
      undoWidth: document.querySelector('[data-sela-compose]').getBoundingClientRect().width,
    };
  });
  assert.equal(afterTranslate.value, 'めっちゃいい曲！ 🎸');
  assert.ok(afterTranslate.inputs >= 1, 'page editor receives input event');
  assert.equal(afterTranslate.submitted, 0, 'never auto-submits comment');
  assert.equal(afterTranslate.mode, 'undo');
  assert.ok(
    afterTranslate.btnWidth <= 44 && afterTranslate.undoWidth <= 56,
    `undo state must stay compact inside pill, got ${afterTranslate.undoWidth}px`,
  );
  // Undo is the same circle as idle, with its arrow drawn dead centre - the
  // text glyph used to sit 3-4px above the centre line.
  assert.ok(
    Math.abs(afterTranslate.btnWidth - afterTranslate.btnHeight) <= 0.5,
    `the undo button must be a circle, got ${afterTranslate.btnWidth}x${afterTranslate.btnHeight}`,
  );
  assert.equal(afterTranslate.iconName, 'undo', 'the undo state swaps in the vector arrow');
  assert.ok(
    Math.abs(afterTranslate.iconDx) <= 0.6 && Math.abs(afterTranslate.iconDy) <= 0.6,
    `the undo arrow must be centred, got dx ${afterTranslate.iconDx} dy ${afterTranslate.iconDy}`,
  );

  // Clicking again before editing restores original Indonesian draft (Undo) without a second compose call
  const composeCountBeforeUndo = await p.evaluate(
    () => events.filter((e) => e.type === 'compose').length,
  );
  await p.evaluate(() => composeRoot.querySelector('button.selaBtn').click());
  assert.equal(
    await p.evaluate(() => document.getElementById('chatInput').textContent),
    'Lagunya enak banget! 🎸',
  );
  assert.equal(
    await p.evaluate(() => events.filter((e) => e.type === 'compose').length),
    composeCountBeforeUndo,
  );
  const idleAgain = await p.evaluate(() => {
    const r = composeRoot.querySelector('button.selaBtn').getBoundingClientRect();
    return { w: +r.width.toFixed(2), h: +r.height.toFixed(2) };
  });
  assert.ok(
    Math.abs(idleAgain.w - afterTranslate.btnWidth) <= 0.5,
    `the circle must keep one diameter across states: undo ${afterTranslate.btnWidth} vs idle ${idleAgain.w}`,
  );
  assert.ok(
    Math.abs(idleAgain.w - idleAgain.h) <= 0.5,
    `idle must be a circle too, got ${idleAgain.w}x${idleAgain.h}`,
  );

  // Receiving live hostLang update sets badge to KO; right-clicking opens language picker even when language is known
  await p.evaluate(() =>
    command({ type: 'hostLang', lang: 'ko', label: 'Korea', source: 'voice' }),
  );
  assert.match(
    await p.evaluate(() => composeRoot.querySelector('button.selaBtn').title),
    /Korea/,
    'the button names the target language even without a printed code',
  );
  assert.equal(
    await p.evaluate(() => composeRoot.querySelector('.code')),
    null,
    'no language code inside the circle',
  );
  await p.evaluate(() =>
    composeRoot
      .querySelector('button.selaBtn')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
  );
  assert.equal(
    await p.evaluate(() => !pickerRoot.querySelector('.picker').hidden),
    true,
    'contextmenu opens language selector',
  );

  // Responsive check across laptop (1366x768) and desktop (1920x1080): picker stays anchored and inside viewport
  for (const [vw, vh] of [
    [1366, 768],
    [1920, 1080],
    [900, 600],
  ]) {
    await p.setViewportSize({ width: vw, height: vh });
    await p.waitForTimeout(40);
    const anchored = await p.evaluate(() => {
      const b = document.querySelector('[data-sela-compose]').getBoundingClientRect();
      const c = pickerRoot.querySelector('.picker').getBoundingClientRect();
      return c.left >= 4 && c.right <= innerWidth - 4 && c.top >= 4 && c.bottom <= b.top + 2;
    });
    assert.equal(anchored, true, `picker stays cleanly anchored at ${vw}x${vh}`);
  }

  // Wide two-letter codes (EN, ZH, KO, TH, RU, ID, JA) maintain >=5.5px horizontal end-cap cushion even inside a narrow right-action wrapper
  const capsuleMetrics = await p.evaluate(async () => {
    const pill = document.getElementById('inputPill');
    const before = pill.getAttribute('style');
    const emoji = document.getElementById('emojiBtn'),
      postBtn = document.getElementById('chatPost'),
      sela = document.querySelector('[data-sela-compose]');
    const anchor = postBtn.nextSibling; // original pill slot for the controls
    pill.style.width = '236px';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:none;background:#3b3b3b';
    pill.insertBefore(wrap, emoji);
    wrap.append(emoji, sela, postBtn);
    window.dispatchEvent(new Event('resize'));
    // One circle for every language: the code no longer stretches the button,
    // and the globe's drawn ink sits dead centre on both axes.
    const out = [];
    for (const [lang, label] of [
      ['en', 'Inggris'],
      ['zh', 'Mandarin'],
      ['ko', 'Korea'],
      ['th', 'Thai'],
      ['ru', 'Rusia'],
      ['id', 'Indonesia'],
      ['ja', 'Jepang'],
    ]) {
      command({ type: 'hostLang', lang, label, source: 'voice' });
      await new Promise((r) => setTimeout(r, 20));
      const btn = composeRoot.querySelector('button.selaBtn');
      const b = btn.getBoundingClientRect();
      const svg = btn.querySelector('svg[data-mark="translate"]');
      const bb = svg.getBBox();
      out.push({
        lang,
        w: +b.width.toFixed(2),
        h: +b.height.toFixed(2),
        iconDx: +(bb.x + bb.width / 2 - 12).toFixed(2),
        iconDy: +(bb.y + bb.height / 2 - 12).toFixed(2),
        compact: btn.hasAttribute('data-compact'),
      });
    }
    // Put the row back exactly as the fixture had it: the later scale checks
    // measure the bare pill, and a leftover wrapper shrinks the native Emoji
    // button below its own 20px box (the 236px wrapper rule).
    pill.insertBefore(emoji, anchor);
    pill.insertBefore(sela, anchor);
    pill.insertBefore(postBtn, anchor);
    wrap.remove();
    if (before === null) pill.removeAttribute('style');
    else pill.setAttribute('style', before);
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 60));
    return out;
  });
  for (const m of capsuleMetrics) {
    assert.equal(
      m.compact,
      false,
      `236px outer pill must not shrink ${m.lang} into ultra-compact mode: ${JSON.stringify(m)}`,
    );
    assert.ok(
      Math.abs(m.w - m.h) <= 0.5,
      `${m.lang}: the button must be a circle, got ${JSON.stringify(m)}`,
    );
    assert.ok(
      Math.abs(m.w - capsuleMetrics[0].w) <= 0.5,
      `${m.lang}: the diameter must not change with the language, got ${JSON.stringify(m)}`,
    );
    assert.ok(Math.abs(m.iconDx) <= 0.6, `${m.lang}: the globe sits ${m.iconDx} units off centre`);
    assert.ok(
      Math.abs(m.iconDy) <= 0.6,
      `${m.lang}: the globe sits ${m.iconDy} units off the centre line`,
    );
  }

  // Sela follows the native Emoji control box, not the form height. Native
  // Kirim can grow independently and keeps its own shape.
  const scaling = await p.evaluate(async () => {
    const post = document.getElementById('chatPost');
    const emoji = document.getElementById('emojiBtn');
    document.getElementById('chatInput').textContent = '';
    const out = [];
    const bar = post.parentElement;
    const pill = document.querySelector('[data-e2e="live-chat-input-container"]') || bar;
    const sendDisc = post.closest('.disc'),
      emojiDisc = emoji.closest('.disc');
    for (const h of [22, 30, 38, 44]) {
      const icon = Math.round(h * 0.92);
      post.style.width = h + 'px';
      post.style.height = h + 'px';
      emoji.style.width = icon + 'px';
      emoji.style.height = icon + 'px';
      if (sendDisc) {
        sendDisc.style.width = h + 'px';
        sendDisc.style.height = h + 'px';
      }
      if (emojiDisc) {
        emojiDisc.style.width = icon + 'px';
        emojiDisc.style.height = icon + 'px';
      }
      bar.style.height = h + 18 + 'px';
      bar.style.alignItems = 'center';
      if (pill !== bar) {
        pill.style.height = h + 18 + 'px';
        pill.style.alignItems = 'center';
      }
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 90));
      const b = composeRoot.querySelector('button.selaBtn');
      const br = b.getBoundingClientRect();
      const svg = b.querySelector('svg[data-mark="translate"]');
      const bb = svg.getBBox();
      const cs = getComputedStyle(svg);
      const sw = cs.stroke && cs.stroke !== 'none' ? parseFloat(cs.strokeWidth) || 0 : 0;
      const sr = svg.getBoundingClientRect();
      const unit = sr.width / 24;
      out.push({
        post: h,
        sendW: post.getBoundingClientRect().width,
        chipW: +br.width.toFixed(1),
        chipH: +br.height.toFixed(1),
        iconInk: +((Math.max(bb.width, bb.height) + sw) * unit).toFixed(1),
        emoji: +emoji.getBoundingClientRect().width.toFixed(1),
        bar: +pill.getBoundingClientRect().height.toFixed(1),
        iconDx: +(bb.x + bb.width / 2 - 12).toFixed(2),
        iconDy: +(bb.y + bb.height / 2 - 12).toFixed(2),
      });
    }
    post.style.width = '';
    post.style.height = '';
    emoji.style.width = '';
    emoji.style.height = '';
    if (sendDisc) {
      sendDisc.style.width = '';
      sendDisc.style.height = '';
    }
    if (emojiDisc) {
      emojiDisc.style.width = '';
      emojiDisc.style.height = '';
    }
    bar.style.height = '';
    if (pill !== bar) pill.style.height = '';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 60));
    return out;
  });
  for (const s of scaling) {
    assert.ok(
      Math.abs(s.chipW - s.emoji) <= 0.8,
      `the Sela box follows native Emoji (${s.chipW} vs ${s.emoji}) ${JSON.stringify(s)}`,
    );
    assert.equal(s.sendW, s.post, `native Kirim keeps its own size (${s.sendW} vs ${s.post})`);
    assert.ok(
      Math.abs(s.chipW - s.chipH) <= 0.5,
      `the chip must be a circle at a ${s.post}px Send: ${JSON.stringify(s)}`,
    );
    const ratio = s.iconInk / s.chipW;
    assert.ok(
      ratio >= 0.52 && ratio <= 0.6,
      `the mark keeps its native-disc weight, got ${s.iconInk}px ink in ${s.chipW}px at ${s.post}px`,
    );
    assert.ok(
      Math.abs(s.iconDx) <= 0.6 && Math.abs(s.iconDy) <= 0.6,
      `the mark must be centred in its box at ${s.post}px: ${JSON.stringify(s)}`,
    );
  }

  // A chip taller than the Send button makes the composer row grow, and a row
  // that grows is what turns TikTok's round controls into ovals. Mounting the
  // chip must leave the bar's height untouched at every control size.
  const rowLog = [];
  for (const size of [22, 28, 34, 40]) {
    const row = await p.evaluate(async (size) => {
      const pill = document.querySelector('[data-e2e="live-chat-input-container"]');
      const post = document.getElementById('chatPost');
      const host = document.querySelector('[data-sela-compose]');
      const before = { pill: pill.getAttribute('style'), post: post.getAttribute('style') };
      // An empty draft: the bar's height is then decided by its buttons alone.
      const ed = document.getElementById('chatInput');
      const draft = ed.textContent;
      ed.textContent = '';
      pill.style.height = '';
      pill.style.padding = '9px 12px';
      pill.style.alignItems = 'center';
      post.style.cssText = `width:${size}px;height:${size}px;padding:0;border-radius:50%;border:0;background:#fe2c55;color:#fff`;
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 160));
      const btnEl = composeRoot.querySelector('button.selaBtn');
      const b = btnEl.getBoundingClientRect(),
        p = post.getBoundingClientRect(),
        pl = pill.getBoundingClientRect();
      const emoji = document.getElementById('emojiBtn').getBoundingClientRect();
      const withChip = {
        chipW: +b.width.toFixed(1),
        chipH: +b.height.toFixed(1),
        gapY: +((b.top + b.bottom) / 2 - (p.top + p.bottom) / 2).toFixed(2),
        barH: +pl.height.toFixed(1),
        alignSelf: getComputedStyle(btnEl.getRootNode().host).alignSelf,
        emojiW: +emoji.width.toFixed(1),
        postW: +p.width.toFixed(1),
        postH: +p.height.toFixed(1),
      };
      const was = host.style.display;
      host.style.display = 'none';
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 120));
      const without = {
        barH: +pill.getBoundingClientRect().height.toFixed(1),
        postW: +post.getBoundingClientRect().width.toFixed(1),
        postH: +post.getBoundingClientRect().height.toFixed(1),
      };
      host.style.display = was;
      ed.textContent = draft;
      pill.setAttribute('style', before.pill);
      post.setAttribute('style', before.post);
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 90));
      return { size, withChip, without };
    }, size);
    rowLog.push(row);
    const { withChip, without } = row;
    assert.equal(
      withChip.alignSelf,
      'center',
      `the chip host must not stretch with the row at ${size}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      Math.abs(withChip.barH - without.barH) <= 0.5,
      `mounting the chip must not change the bar height at ${size}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      Math.abs(withChip.emojiW - withChip.chipW) <= 0.6,
      `Sela follows native Emoji at ${size}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      Math.abs(withChip.postW - withChip.postH) <= 0.5,
      `native Send stays untouched/round at ${size}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      withChip.chipH <= withChip.postH + 0.5,
      `the chip is never taller than native Send at ${size}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      Math.abs(withChip.gapY) <= 1,
      `the chip sits on the native row centre line at ${size}px: ${JSON.stringify(row)}`,
    );
  }
  assert.equal(rowLog.length, 4);
  // If the host page already stretched its Send button (34 wide, 40 tall), the
  // chip follows the 80%-of-form rule instead of copying either the stretched
  // height or the native width: it stays a crisp circle and never becomes oval.
  const oval = await p.evaluate(async () => {
    const pill = document.querySelector('[data-e2e="live-chat-input-container"]');
    const post = document.getElementById('chatPost');
    const before = { pill: pill.getAttribute('style'), post: post.getAttribute('style') };
    pill.style.height = '';
    pill.style.padding = '9px 12px';
    post.style.cssText =
      'width:34px;height:40px;padding:0;border-radius:50%;border:0;background:#fe2c55;color:#fff';
    window.dispatchEvent(new Event('resize'));
    // Wait until the chip has actually adopted the native Emoji box at the new
    // Send size instead of sampling a fixed 160ms window (the sync runs on its
    // own frame and can lag under parallel test load).
    const readOut = () => {
      const b = composeRoot.querySelector('button.selaBtn').getBoundingClientRect();
      const pp = post.getBoundingClientRect(),
        ee = document.getElementById('emojiBtn').getBoundingClientRect();
      return {
        chipW: +b.width.toFixed(1),
        chipH: +b.height.toFixed(1),
        sendW: +pp.width.toFixed(1),
        sendH: +pp.height.toFixed(1),
        emojiW: +ee.width.toFixed(1),
      };
    };
    let out = readOut();
    for (let i = 0; i < 30 && Math.abs(out.chipW - out.emojiW) > 0.6; i++) {
      await new Promise((r) => setTimeout(r, 30));
      out = readOut();
    }
    pill.setAttribute('style', before.pill);
    post.setAttribute('style', before.post);
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 90));
    return out;
  });
  assert.ok(
    Math.abs(oval.sendW - 34) <= 0.5 && Math.abs(oval.sendH - 40) <= 0.5,
    `a stretched native Send is left untouched: ${JSON.stringify(oval)}`,
  );
  assert.ok(
    Math.abs(oval.chipW - oval.chipH) <= 0.5,
    `Sela stays a circle, not copying the oval Send: ${JSON.stringify(oval)}`,
  );
  assert.ok(
    Math.abs(oval.chipW - oval.emojiW) <= 0.8,
    `Sela follows native Emoji (${JSON.stringify(oval)})`,
  );

  // TikTok can change the composer without firing window.resize; Sela tracks
  // the native Emoji box, not the form height, so it stays matched.
  const observed = await p.evaluate(async () => {
    const post = document.getElementById('chatPost');
    const pill = document.querySelector('[data-e2e="live-chat-input-container"]');
    post.style.width = '34px';
    post.style.height = '34px';
    pill.style.height = '58px';
    pill.style.alignItems = 'center';
    await new Promise((r) => setTimeout(r, 160)); // no resize event on purpose
    const h = composeRoot.querySelector('button.selaBtn').getBoundingClientRect().height;
    const em = document.getElementById('emojiBtn').getBoundingClientRect().height;
    post.style.width = '';
    post.style.height = '';
    pill.style.height = '';
    await new Promise((r) => setTimeout(r, 160));
    return { h: +h.toFixed(1), em: +em.toFixed(1) };
  });
  assert.ok(
    Math.abs(observed.h - observed.em) <= 0.8,
    `Sela keeps matching native Emoji after a silent change: ${JSON.stringify(observed)}`,
  );

  // Stopping removes both the injected button and the body-level picker portal cleanly
  await p.evaluate(() => command({ type: 'stop' }));
  assert.equal(await host.count(), 0);
  assert.equal(await p.locator('[data-sela-picker]').count(), 0);
});

test('chat scanner extracts real commenter profile pictures, ignores level/fan badges, inline emotes and default silhouettes, and emits lazy-loaded avatar updates once', async (t) => {
  const p = await open(t);
  await p.evaluate(() => command({ type: 'watch', chat: true, path: location.pathname }));
  await p.waitForFunction(() => rows().length >= 4);
  const avatarPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAADklEQVR42mNk+M9QzwAEAAmGAYCF+yOnAAAAAElFTkSuQmCC';
  const lazyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAADklEQVR42mP8z8BQzwAEAAmGAf+988b7AAAAAElFTkSuQmCC';
  const spacerGif =
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  await p.evaluate(
    ({ avatarPng, spacerGif }) => {
      const chat = document.querySelector('[data-e2e="live-chat-container"]');
      chat.insertAdjacentHTML(
        'beforeend',
        `
      <div data-e2e="chat-message" id="avPhoto">
        <span class="SpanAvatar"><img src="${avatarPng}" style="width:28px;height:28px"></span>
        <span class="SpanBadge"><img src="https://p16-sign-sg.tiktokcdn.com/badge_level_24.png" style="width:34px;height:14px"></span>
        <span data-e2e="message-owner-name">RASYID</span>
        <span class="break-words align-middle">Semangat kak <img alt="🔥" src="https://p16-sign-sg.tiktokcdn.com/emote_fire.png"></span>
      </div>
      <div data-e2e="chat-message" id="avDefault">
        <span class="SpanAvatar"><svg width="28" height="28"><circle cx="14" cy="14" r="14"/></svg><img src="https://p16-sign-sg.tiktokcdn.com/tos-maliva-avt-0068/default_avatar.png"></span>
        <span class="SpanLevelBadge"><img src="${avatarPng}" style="width:32px;height:14px"></span>
        <span data-e2e="message-owner-name">Shisuy Uchiha</span>
        <span class="break-words align-middle">Halo semua</span>
      </div>
      <div data-e2e="chat-message" id="avLazy">
        <span data-e2e="message-avatar"><img id="lazyImg" src="${spacerGif}" style="width:28px;height:28px"></span>
        <span data-e2e="message-owner-name">sayadimm</span>
        <span class="break-words align-middle">Hadir bang</span>
      </div>
    `,
      );
    },
    { avatarPng, spacerGif },
  );
  await p.waitForFunction(() => rows().some((r) => r.author === 'sayadimm'));
  const batch = await p.evaluate(() =>
    rows().filter((r) => ['RASYID', 'Shisuy Uchiha', 'sayadimm'].includes(r.author)),
  );
  assert.deepEqual(batch, [
    { author: 'RASYID', text: 'Semangat kak 🔥', avatar: avatarPng },
    { author: 'Shisuy Uchiha', text: 'Halo semua' },
    { author: 'sayadimm', text: 'Hadir bang' },
  ]);
  const rowsBefore = await p.evaluate(() => rows().length);
  await p.evaluate((url) => {
    document.getElementById('lazyImg').src = url;
  }, lazyPng);
  await p.waitForFunction(
    () => events.some((e) => e.type === 'avatars' && e.items?.some((i) => i.author === 'sayadimm')),
    null,
    { timeout: 1500 },
  );
  const lazyEvent = await p.evaluate(() =>
    events.find((e) => e.type === 'avatars' && e.items?.some((i) => i.author === 'sayadimm')),
  );
  assert.deepEqual(lazyEvent.items, [{ author: 'sayadimm', avatar: lazyPng }]);
  assert.equal(
    await p.evaluate(() => rows().length),
    rowsBefore,
    'lazy avatar update must not duplicate chat rows',
  );
});

test('more than 20 new comments in one scan are split across messages without loss or duplicates', async (t) => {
  const p = await open(t, true, true);
  await p.evaluate(() => {
    const chat = document.querySelector('section');
    chat.innerHTML = '';
    chat.style.maxHeight = 'none';
    chat.style.overflow = 'visible';
    command({ type: 'watch', chat: true, path: location.pathname });
  });
  await p.waitForFunction(() => events.some((e) => e.type === 'room'));
  // Let the initial empty scan finish, then add 25 new rows at once.
  await p.waitForTimeout(250);
  await p.evaluate(() => {
    const chat = document.querySelector('section');
    chat.insertAdjacentHTML(
      'beforeend',
      Array.from(
        { length: 25 },
        (_, i) =>
          `<div data-e2e="chat-message" style="margin:0"><span data-e2e="message-owner-name">U${i + 1}</span><span data-e2e="chat-message-text">Pesan ${i + 1}</span></div>`,
      ).join(''),
    );
  });
  await p.waitForFunction(() => rows().length >= 25, null, { timeout: 4000 });
  // Give the scheduler a moment to make sure no duplicate batch follows.
  await p.waitForTimeout(300);
  const out = await p.evaluate(() => ({
    batches: events.filter((e) => e.type === 'rows').map((e) => e.rows.length),
    rows: rows(),
  }));
  assert.equal(out.rows.length, 25, 'every comment delivered exactly once');
  assert.deepEqual(
    out.rows.map((r) => r.text).sort(),
    Array.from({ length: 25 }, (_, i) => `Pesan ${i + 1}`).sort(),
  );
  assert.ok(out.batches.length >= 2, `split across at least two messages: ${out.batches}`);
  assert.ok(
    out.batches.every((n) => n <= 20),
    `no rows message may exceed 20 rows: ${out.batches}`,
  );
  assert.equal(new Set(out.rows.map((r) => r.text)).size, 25, 'no duplicate delivery');
});
