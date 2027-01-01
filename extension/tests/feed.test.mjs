// Exercise the real panel with controlled events in place of paid translation
// and Chrome tab capture. No scroll, DOM, font, or clock API is stubbed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const ext = resolve(import.meta.dirname, '..');
let browser;
before(async () => {
  browser = await chromium.launch({
    channel: 'chromium',
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
});
after(() => browser?.close());
async function open(t, options = {}) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 551 },
    locale: 'id-ID',
    ...options,
  });
  t.after(() => page.close());
  page.setDefaultTimeout(2500);
  await page.addInitScript(() => {
    const ignore = { addListener() {} };
    chrome.runtime = { onMessage: ignore };
    chrome.tabs = { query: async () => [], onActivated: ignore, onUpdated: ignore };
    chrome.storage = { local: { get: async () => ({}), set: async () => {} } };
  });
  await page.route('**/*', (route) => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/session.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
      export class Session {
        constructor({emit}){window.dispatchToPanel=emit;}
        start(){dispatchToPanel({type:'running',name:'@test'});}
        setView(){}
        stop(){dispatchToPanel({type:'ended'});}
      }
      export const checkBridge=async()=>false;
    `,
      });
    return route.fulfill({ path: resolve(ext, '.' + name) });
  });
  await page.goto('https://sela.test/panel.html', { timeout: 15000 });
  await page.locator('#mainAction').click();
  await page.locator('#feed').waitFor();
  const rows = (first, count = 1) =>
    page.evaluate(
      ({ first, count }) => {
        const rows = Array.from({ length: count }, (_, i) => ({
          id: `c${first + i}`,
          author: `User ${first + i}`,
          text: `Thanks ${first + i}!`,
        }));
        dispatchToPanel({ type: 'rows', rows });
        for (const row of rows)
          dispatchToPanel({ type: 'result', id: row.id, text: `Terima kasih ${row.id}!` });
      },
      { first, count },
    );
  const pinned = () =>
    // The follower eases to the bottom over several frames; a loaded CI runner
    // needs more than the default test timeout to settle after a burst of rows.
    page.waitForFunction(
      () => {
        const f = document.querySelector('#feed');
        return f.scrollHeight - f.scrollTop - f.clientHeight < 2;
      },
      null,
      { timeout: 6000 },
    );
  const gap = () =>
    page
      .locator('#feed')
      .evaluate((f) => Math.round(f.scrollHeight - f.scrollTop - f.clientHeight));
  await rows(1, 15);
  await pinned();
  return { page, rows, pinned, gap, feed: page.locator('#feed'), jump: page.locator('#jump') };
}

test('the last message stays visible as the host, the translation and the viewport change height', async (t) => {
  const { page, pinned, gap } = await open(t);
  await page.evaluate(() => {
    dispatchToPanel({ type: 'host', id: 'h1', text: 'I have a little surprise!' });
    dispatchToPanel({
      type: 'result',
      id: 'h1',
      text: 'Aku punya kejutan untuk kalian yang sudah menonton hampir setiap malam selama dua minggu terakhir ini.',
    });
  });
  // Wait for the follower to settle (slow CI runners can lag past 370ms).
  await page.waitForFunction(
    () => {
      const f = document.querySelector('#feed');
      return f.scrollHeight - f.scrollTop - f.clientHeight < 2;
    },
    null,
    { timeout: 2500 },
  );
  assert.ok((await gap()) <= 2, `last message is ${await gap()}px below the viewing area`);
  await page.evaluate(() =>
    dispatchToPanel({
      type: 'result',
      id: 'c15',
      text: 'Aku ingin mendengarkan konser selanjutnya juga! '.repeat(3),
    }),
  );
  await pinned();
  await page.setViewportSize({ width: 320, height: 505 });
  await pinned();
  assert.ok((await gap()) <= 2);
  await page.evaluate(() => {
    const p = document.querySelector('.post:last-child .translation');
    p.style.lineHeight = '2.6';
  });
  await pinned();
  assert.ok((await gap()) <= 2, 'late layout without a new WebSocket event');
});

test('going up to read pauses follow, coming back to the bottom follows new messages automatically', async (t) => {
  const { page, feed, jump, rows, pinned, gap } = await open(t);
  await feed.hover();
  await page.mouse.wheel(0, -235);
  await jump.waitFor();
  await page.waitForFunction(() => document.querySelector('#feed').scrollTop > 5);
  await page.mouse.wheel(0, 1000);
  await pinned();
  await page.waitForTimeout(150);
  assert.ok(!(await jump.isVisible()), 'returning manually should clear the paused state');
  await rows(16, 4);
  await pinned();
  assert.ok((await gap()) <= 2);
  await feed.focus();
  await page.keyboard.press('PageUp');
  await jump.waitFor();
  await page.keyboard.press('End');
  await pinned();
  await jump.waitFor({ state: 'hidden' });
  await rows(20, 2);
  await pinned();
});

test('explicit pause preserves the reading position and counts messages, not translation events', async (t) => {
  const { page, feed, jump, rows, pinned, gap } = await open(t);
  await page.locator('#scrollToggle').click();
  const y = await feed.evaluate((f) => f.scrollTop);
  await rows(16, 3);
  await page.waitForTimeout(300);
  assert.match(await jump.innerText(), /3\b/);
  assert.ok(Math.abs((await feed.evaluate((f) => f.scrollTop)) - y) < 3);
  assert.ok((await gap()) > 120);
  await jump.click();
  await pinned();
  assert.ok(!(await jump.isVisible()));
  await rows(19);
  await pinned();
  await page.locator('#mainAction').click();
  await page.locator('#mainAction').click();
  assert.equal(await page.locator('.post').count(), 0);
  assert.ok(!(await jump.isVisible()));
});

test('trimming a busy feed to the newest 100 rows keeps the last visible and a non-scrollable wheel never disables follow', async (t) => {
  const { page, feed, jump, rows, pinned, gap } = await open(t, { reducedMotion: 'reduce' });
  await rows(16, 126);
  await pinned();
  assert.equal(await page.locator('.post').count(), 100);
  assert.match(await page.locator('.post').last().innerText(), /User 141/);
  assert.ok((await gap()) <= 2);
  await page.locator('#mainAction').click();
  await page.locator('#mainAction').click();
  await rows(1);
  await feed.hover();
  await page.mouse.wheel(0, -40);
  await page.waitForTimeout(160);
  assert.equal(await jump.isVisible(), false);
  await rows(2, 12);
  await pinned();
});

test('unread control never covers a reply and reading keeps its place while old chat is trimmed', async (t) => {
  const { page, feed, jump, rows, pinned } = await open(t);
  await rows(16, 85);
  await pinned();
  await page.waitForTimeout(280);
  await feed.evaluate((f) => (f.scrollTop -= 440));
  await jump.waitFor();
  const atReadingLine = () =>
    feed.evaluate((f) => {
      const r = f.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + 30)?.closest('.post')?.innerText;
    });
  const before = await atReadingLine();
  assert.ok(before);
  await rows(101, 4);
  await page.waitForTimeout(280);
  assert.equal(await atReadingLine(), before);
  assert.match(await jump.innerText(), /4\b/);
  const [a, b] = await Promise.all([feed.boundingBox(), jump.boundingBox()]);
  assert.ok(
    b.y + b.height <= a.y || b.y >= a.y + a.height,
    'unread messages must not cover the text being read',
  );
  await jump.click();
  await pinned();
});

test('simultaneous trimming and voice reflow do not impersonate a user scrolling up', async (t) => {
  const { page, feed, rows, pinned, gap } = await open(t);
  await rows(16, 85);
  await pinned();
  const before = await page.evaluate(async () => {
    const f = document.querySelector('#feed');
    for (let n = 101; n < 124; n++) {
      dispatchToPanel({
        type: 'rows',
        rows: [{ id: 'c' + n, author: 'Ana', text: n % 3 === 0 ? 'Hello '.repeat(33) : 'short' }],
      });
      dispatchToPanel({ type: 'host', id: 'h' + n, text: 'Let me see it.' });
      dispatchToPanel({
        type: 'result',
        id: 'h' + n,
        text:
          n % 2 === 0
            ? 'Tolong tunjukkan di mana aku bisa membeli lagu ini. '.repeat(2)
            : 'Coba lihat.',
      });
      await new Promise((r) => requestAnimationFrame(r));
      dispatchToPanel({
        type: 'result',
        id: 'c' + n,
        text: n % 4 === 0 ? 'Halo semua '.repeat(10) : 'Halo!',
      });
      if (f.dataset.follow !== 'follow') return n;
    }
  });
  assert.equal(before, undefined, `stopped at reply ${before}`);
  await pinned();
  await page.evaluate(() => {
    document.querySelector('#originalButton').click();
    void document.querySelector('#feed').scrollTop;
    document.querySelector('#originalButton').click();
  });
  await page.waitForTimeout(380);
  assert.equal(await feed.getAttribute('data-follow'), 'follow');
  assert.ok((await gap()) <= 2);
  // Deliberate reading must still interrupt following during new traffic.
  await feed.hover();
  await rows(124);
  await page.mouse.wheel(0, -210);
  await page.waitForFunction(() => document.querySelector('#feed').dataset.follow === 'reading');
  await rows(125, 2);
  assert.match(await page.locator('#jump').innerText(), /2 komentar baru/);
});

const bar = (loc) =>
  loc.evaluate((v) => ({
    active: v.hasAttribute('data-scrolling'),
    thumb: getComputedStyle(v, '::-webkit-scrollbar-thumb').backgroundColor,
    top: v.hasAttribute('data-fade-top'),
    bottom: v.hasAttribute('data-fade-bottom'),
    width: v.clientWidth,
    scroll: v.scrollTop,
  }));
const transparent = 'rgba(0, 0, 0, 0)';

test(
  'live traffic keeps a quiet rail, physical input reveals it for two seconds from last use, without shifting chat',
  { timeout: 13000 },
  async (t) => {
    const { page, rows, pinned, feed } = await open(t);
    const end = async () => {
      // Wait for the panel clock's hostStatus rewrite (running+1000ms changes
      // #hostCard height and restarts the easing loop) to settle: the feed
      // keeps the bottom pixel through the easing run and only then reports
      // no fade at the bottom.
      await page.waitForFunction(
        () => {
          const f = document.querySelector('#feed');
          return (
            f.scrollHeight - f.clientHeight - f.scrollTop === 0 &&
            !f.hasAttribute('data-fade-bottom') &&
            !f.dataset.scrolling
          );
        },
        null,
        { timeout: 6000 },
      );
      // The thumb colours via a 260ms --rail-ink transition after the attribute
      // drops; wait until the transition actually finished.
      await page.waitForFunction(
        (want) => {
          const f = document.querySelector('#feed');
          return getComputedStyle(f, '::-webkit-scrollbar-thumb').backgroundColor === want;
        },
        transparent,
        { timeout: 4000 },
      );
      const state = await bar(feed);
      assert.equal(state.active, false);
      assert.equal(state.thumb, transparent);
      assert.equal(state.top, true, 'more messages above');
      assert.equal(state.bottom, false, 'latest reply clear');
      return state;
    };
    const before = await end();
    await rows(16, 3);
    await end();
    await feed.hover();
    await page.mouse.wheel(0, -153);
    await page.waitForFunction(() => document.querySelector('#feed').dataset.follow === 'reading');
    await page.waitForTimeout(240);
    const during = await bar(feed);
    assert.ok(during.active && during.top && during.bottom);
    assert.notEqual(during.thumb, transparent);
    assert.equal(during.width, before.width);
    await page.waitForTimeout(1030);
    await page.mouse.wheel(0, -95);
    await page.waitForTimeout(1010);
    assert.equal((await bar(feed)).active, true, 'the second event restarts the timeout');
    const position = (await bar(feed)).scroll;
    await rows(19, 3);
    // The 2s auto-hide timer plus the 260ms --rail-ink transition can run late
    // on slow CI runners; wait for the thumb to actually fade out.
    await page.waitForFunction(
      (want) => {
        const f = document.querySelector('#feed');
        return (
          !f.hasAttribute('data-scrolling') &&
          getComputedStyle(f, '::-webkit-scrollbar-thumb').backgroundColor === want
        );
      },
      transparent,
      { timeout: 5000 },
    );
    const after = await bar(feed);
    assert.equal(
      after.active,
      false,
      'a stationary pointer and new messages must not pin the thumb',
    );
    assert.equal(after.thumb, transparent);
    assert.equal(after.width, before.width);
    assert.equal(after.scroll, position);
    await feed.focus();
    await page.keyboard.press('End');
    // Wait for the End key to put the feed back in follow mode before rows
    // arrive (on a slow runner the key event can land after the next batch).
    await page
      .waitForFunction(() => document.querySelector('#feed').dataset.follow === 'follow', null, {
        timeout: 3000,
      })
      .catch(() => {});
    await pinned();
    assert.equal((await bar(feed)).active, true);
    await rows(22, 4);
    await pinned();
    await page.waitForFunction(
      () => !document.querySelector('#feed').hasAttribute('data-scrolling'),
      null,
      { timeout: 5000 },
    );
    await end();
  },
);

test(
  'the native thumb can be found, held and dragged and still pauses auto-follow',
  { timeout: 9000 },
  async (t) => {
    const { page, feed, jump, rows } = await open(t, { reducedMotion: 'reduce' });
    const r = await feed.boundingBox(),
      x = r.x + r.width - 4,
      y = r.y + r.height - 15;
    await page.mouse.move(r.x + 30, r.y + 10);
    await page.mouse.move(x, y, { steps: 5 });
    assert.ok((await bar(feed)).active);
    assert.notEqual((await bar(feed)).thumb, transparent);
    await page.mouse.down();
    await page.waitForTimeout(2150);
    assert.equal((await bar(feed)).active, true, 'holding the thumb is active use');
    await page.mouse.move(x, y - 80, { steps: 8 });
    await page.mouse.up();
    await jump.waitFor();
    await rows(16, 2);
    assert.equal(await feed.getAttribute('data-follow'), 'reading');
    assert.match(await jump.innerText(), /2 komentar baru/);
    await page.waitForTimeout(2200);
    assert.equal((await bar(feed)).thumb, transparent);
    await jump.click();
    await page.waitForTimeout(340);
    assert.equal(
      (await bar(feed)).active,
      false,
      'automatic return to live does not show the thumb',
    );
  },
);

test('long speech fades independently, text reflow clears its cue, and keyboard use never wakes the comments track', async (t) => {
  const { page, feed, pinned } = await open(t, { reducedMotion: 'reduce' });
  const voice = page.locator('#voiceScroll');
  const speak = async (id, n) =>
    page.evaluate(
      ([id, n]) => {
        dispatchToPanel({ type: 'host', id, text: 'Original.' });
        dispatchToPanel({
          type: 'result',
          id,
          text: 'Kalimat yang perlu dibaca seluruhnya. '.repeat(n),
        });
      },
      [id, n],
    );
  await speak('h1', 18);
  await pinned();
  await page.waitForTimeout(160);
  const first = await bar(voice);
  assert.equal(first.top, false);
  assert.equal(first.bottom, true);
  assert.equal(first.active, false);
  await voice.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(() => {
    const v = document.querySelector('#voiceScroll');
    return v.scrollHeight - v.clientHeight - v.scrollTop < 1;
  });
  // The scroll edge watcher updates fade attributes on the scroll event; wait
  // for it before reading the bar state on a slow runner.
  await page.waitForFunction(
    () => {
      const v = document.querySelector('#voiceScroll');
      return v.hasAttribute('data-fade-top') && !v.hasAttribute('data-fade-bottom');
    },
    null,
    { timeout: 2000 },
  );
  const end = await bar(voice);
  assert.equal(end.top, true);
  assert.equal(end.bottom, false);
  assert.equal(end.active, true);
  assert.notEqual(end.thumb, transparent);
  assert.equal((await bar(feed)).active, false);
  assert.equal((await bar(page.locator('#panel'))).active, false);
  await speak('h2', 1);
  await page.waitForTimeout(180);
  const last = await bar(voice);
  assert.ok(!last.top && !last.bottom && !last.active);
  assert.equal(last.scroll, 0);
  assert.equal(last.width, first.width);
  assert.equal(await feed.getAttribute('data-follow'), 'follow');
});

test('following short events actually reaches the final pixel, leaving only a fade above', async (t) => {
  const { page, feed, rows, pinned } = await open(t);
  // The panel clock rewrites #hostStatus at running+1000ms (changing #hostCard's
  // height and restarting the easing loop): let that first tick happen before
  // measuring, so the loop below sees a stable layout.
  await page.waitForFunction(
    () => !document.querySelector('#hostStatus').textContent.startsWith('Menunggu'),
    null,
    { timeout: 4000 },
  );
  await page.waitForTimeout(250);
  for (let k = 16; k <= 20; k++) {
    await rows(k);
    await pinned();
    await page.waitForFunction(
      () => {
        const f = document.querySelector('#feed');
        return (
          f.scrollHeight - f.clientHeight - f.scrollTop === 0 && !f.hasAttribute('data-fade-bottom')
        );
      },
      null,
      { timeout: 6000 },
    );
    const state = await bar(feed);
    const left = await feed.evaluate((n) => n.scrollHeight - n.clientHeight - n.scrollTop);
    assert.equal(left, 0, 'no partial last pixel at ' + k);
    assert.ok(state.top && !state.bottom);
  }
});
