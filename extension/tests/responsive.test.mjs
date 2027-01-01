// Responsive regression: the shipped offline demo and the unpacked extension
// are measured in real Chrome at each device class, in both themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '../..');
const folder = mkdtempSync(resolve(tmpdir(), 'sela-responsive-'));
const python = process.platform === 'win32' ? 'python' : 'python3';
const build = spawnSync(python, [resolve(root, 'tools/pack.py'), '--out', folder], {
  cwd: root,
  encoding: 'utf8',
});
const source = readFileSync(
  process.env.SELA_RESPONSIVE_PREVIEW || resolve(folder, 'sela-demo.html'),
  'utf8',
);
test.after(() => rmSync(folder, { recursive: true, force: true }));

// name, width, height, shape: stacked portrait scrolling or one-screen landscape
const sizes = [
  ['tiny phone', 245, 480, 'stack'],
  ['small phone', 280, 600, 'stack'],
  ['phone 320', 320, 568, 'stack'],
  ['phone 360', 360, 640, 'stack'],
  ['phone 390', 390, 844, 'stack'],
  ['phone 414', 414, 896, 'stack'],
  ['tablet portrait', 768, 1024, 'stack'],
  ['tablet tall', 820, 1180, 'stack'],
  ['tablet landscape', 1024, 768, 'fit'],
  ['laptop', 1280, 720, 'fit'],
  ['desktop', 1366, 768, 'fit'],
  ['macbook 1440', 1440, 900, 'fit'],
  ['wide desktop', 1920, 1080, 'fit'],
  ['qhd desktop', 2560, 1440, 'fit'],
  ['embedded preview', 872, 503, 'fit'],
  ['embedded tall', 913, 710, 'fit'],
  ['short tablet landscape', 820, 380, 'fit'],
  ['tiny landscape', 672, 300, 'fit'],
  ['short desktop', 1180, 440, 'fit'],
  ['wide short', 1366, 496, 'fit'],
  ['phone landscape', 844, 390, 'fit'],
  ['small phone landscape', 667, 375, 'fit'],
  ['zoomed laptop', 640, 360, 'fit'],
  ['zoomed phone', 320, 457, 'stack'],
];
const box = `(ids)=>{const out={};for(const id of ids){const n=document.getElementById(id);if(!n){out[id]=null;continue;}
 const r=n.getBoundingClientRect();out[id]=[r.x,r.y,r.width,r.height,r.bottom,r.right];}return out;}`;
async function demo(scheme = 'light') {
  const browser = await chromium.launch({
    channel: 'chromium',
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: scheme });
  p.setDefaultTimeout(3500);
  await p.setContent(
    '<style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100dvh}</style><iframe sandbox="allow-scripts"></iframe>',
  );
  await p.evaluate((s) => (document.querySelector('iframe').srcdoc = s), source);
  const f = p.frames()[1];
  await f.locator('#subtitle').waitFor();
  await f.locator('#playerPause').click();
  await f.locator('#timeline').evaluate((n) => {
    n.value = 42000;
    n.dispatchEvent(new Event('input'));
  });
  return { browser, p, f };
}
function inside(b, w, h) {
  return b && b[2] > 0 && b[3] > 0 && b[0] >= -1 && b[1] >= -1 && b[4] <= h + 1 && b[5] <= w + 1;
}

test(
  'offline demo adapts to every device shape: no sideways scroll, one-screen landscape, stacked portrait',
  { timeout: 90000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    for (const scheme of ['light', 'dark']) {
      const { browser, p, f } = await demo(scheme);
      t.after(() => browser.close());
      for (const [name, w, h, shape] of sizes) {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(65);
        const m = await f.evaluate(
          ({ box }) => {
            const b = eval(box)([
              'showcase',
              'stage',
              'panel',
              'feed',
              'timeline',
              'playerPause',
              'styleButton',
              'ccButton',
              'installGuide',
              'settingsButton',
              'mainAction',
              'previewFooter',
              'demoCommentForm',
              'demoTranslateBtn',
              'demoSendBtn',
            ]);
            return {
              x: document.documentElement.scrollWidth - innerWidth,
              y: document.documentElement.scrollHeight - innerHeight,
              b,
              stack: getComputedStyle(document.querySelector('.deck')).display === 'flex',
              rail: getComputedStyle(document.querySelector('#panel')).overflowY,
              cut: [...document.querySelectorAll('#showcase,#panel,#feed,#messages')].map(
                (n) => n.scrollWidth - n.clientWidth,
              ),
            };
          },
          { box },
        );
        assert.ok(m.x <= 1, `${scheme} ${name}: sideways overflow ${m.x}`);
        assert.ok(
          m.cut.every((n) => n <= 6),
          `${scheme} ${name}: clipped columns ${m.cut}`,
        );
        assert.ok(
          m.b.demoCommentForm && m.b.demoTranslateBtn[5] <= m.b.demoSendBtn[0] + 6,
          `${scheme} ${name}: demo Auto Translate must stay left of Kirim`,
        );
        for (const id of [
          'stage',
          'timeline',
          'playerPause',
          'styleButton',
          'installGuide',
          'settingsButton',
        ]) {
          assert.ok(
            inside(m.b[id], w, h),
            `${scheme} ${name}: #${id} outside the viewport ${JSON.stringify(m.b[id])}`,
          );
        }
        assert.ok(m.b.panel[5] <= w + 1, `${scheme} ${name}: panel wider than the screen`);
        if (shape === 'fit') {
          assert.ok(
            m.b.panel[1] >= -1 && m.b.panel[4] <= h + m.y + 1,
            `${scheme} ${name}: panel outside a one-screen layout`,
          );
          assert.ok(
            m.y <= 60,
            `${scheme} ${name}: ${m.y}px of hidden page scroll on a short landscape screen`,
          );
          assert.equal(m.stack, false, `${scheme} ${name}: player and panel must be side by side`);
          assert.ok(
            m.b.panel[0] > m.b.stage[0],
            `${scheme} ${name}: panel must sit beside the player`,
          );
          assert.ok(
            inside(m.b.mainAction, w, h),
            `${scheme} ${name}: primary action must stay visible`,
          );
          if (h >= 600) {
            assert.ok(
              m.y <= 2,
              `${scheme} ${name}: desktop/laptop (${w}x${h}) should have zero vertical scroll, got ${m.y}px`,
            );
            assert.ok(
              inside(m.b.demoCommentForm, w, h),
              `${scheme} ${name}: #demoCommentForm must fit above the fold`,
            );
          }
          assert.ok(
            m.b.stage[2] >= 200 && m.b.panel[2] >= 230,
            `${scheme} ${name}: one column became too narrow`,
          );
        } else {
          assert.ok(m.y > 0, `${scheme} ${name}: narrow portrait needs normal page scrolling`);
          assert.equal(m.stack, true, `${scheme} ${name}: narrow portrait uses a stacked deck`);
          assert.ok(m.b.stage[1] < h, `${scheme} ${name}: player is not reachable`);
          assert.ok(
            m.b.panel[1] < h && m.b.mainAction[4] <= h + m.y + 1,
            `${scheme} ${name}: panel and its primary action must be reachable by scrolling`,
          );
        }
      }
    }
  },
);

test(
  'dialogs stay centered, scrollable and on screen across device sizes and themes',
  { timeout: 45000 },
  async (t) => {
    const { browser, p, f } = await demo('dark');
    t.after(() => browser.close());
    for (const [name, w, h] of [
      ['tiny', 245, 480],
      ['phone', 390, 844],
      ['tablet', 768, 1024],
      ['short landscape', 672, 300],
      ['embedded preview', 872, 503],
      ['phone landscape', 844, 390],
    ]) {
      await p.setViewportSize({ width: w, height: h });
      await f.locator('#settingsButton').evaluate((n) => n.click());
      await f
        .locator('#settings')
        .evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
      const m = await f.evaluate(() => {
        const d = document.getElementById('settings'),
          view = document.getElementById('settingsContent');
        const r = d.getBoundingClientRect(),
          save = document.getElementById('saveSettings').getBoundingClientRect();
        return {
          x: Math.abs(r.left + r.right - innerWidth) / 2,
          y: Math.abs(r.top + r.bottom - innerHeight) / 2,
          save: save.bottom <= innerHeight && save.top >= 0,
          wide: view.scrollWidth - view.clientWidth,
          extra: view.scrollHeight - view.clientHeight,
          faded: view.hasAttribute('data-fade-top') || view.hasAttribute('data-fade-bottom'),
          page: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.ok(m.x <= 0.6 && m.y <= 0.6, `${name}: off center ${JSON.stringify(m)}`);
      assert.ok(m.save, `${name}: save action off screen`);
      assert.equal(m.wide, 0, `${name}: horizontal scroll inside the dialog`);
      assert.equal(m.page, 0, `${name}: sideways page scroll`);
      assert.equal(
        m.extra > 0,
        m.faded,
        `${name}: a clipped edge needs a fade, a fit one must not`,
      );
      await p.keyboard.press('Escape');
      await f.locator('#installGuide').evaluate((n) => n.click());
      assert.equal(await f.locator('#help').evaluate((n) => n.open), true);
      assert.ok(
        await f
          .locator('#help')
          .evaluate(
            (n) =>
              Math.abs(
                n.getBoundingClientRect().left + n.getBoundingClientRect().right - innerWidth,
              ) /
                2 <=
              0.6,
          ),
      );
      await p.keyboard.press('Escape');
    }
  },
);

test(
  'touch devices get tap-sized controls, no permanent scrollbar gutter and no hover-only UI',
  { timeout: 35000 },
  async (t) => {
    const browser = await chromium.launch({ channel: 'chromium' });
    t.after(() => browser.close());
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const p = await context.newPage();
    p.setDefaultTimeout(3500);
    // Serve the demo over http instead of file://: some managed Chromium
    // builds (macOS CI VMs) block file:// navigation with ERR_BLOCKED_BY_ADMINISTRATOR.
    await p.route('https://sela.test/demo.html', (r) =>
      r.fulfill({ contentType: 'text/html; charset=utf-8', body: source }),
    );
    await p.goto('https://sela.test/demo.html');
    await p.locator('#subtitle').waitFor();
    const m = await p.evaluate(() => {
      const rail = getComputedStyle(document.querySelector('#feed')),
        icon = document.querySelector('#settingsButton').getBoundingClientRect(),
        play = document.getElementById('playerPause').getBoundingClientRect(),
        guide = document.getElementById('installGuide').getBoundingClientRect();
      return {
        coarse: matchMedia('(pointer:coarse)').matches,
        rail: rail.getPropertyValue('--rail').trim(),
        gutter: getComputedStyle(document.querySelector('#idle')).scrollbarGutter,
        icon: [icon.width, icon.height],
        play: [play.width, play.height],
        guide: guide.height,
        x: document.documentElement.scrollWidth - innerWidth,
      };
    });
    if (!m.coarse) {
      // Some Chromium builds (macOS CI VMs) do not flip (pointer: coarse) under
      // Playwright's hasTouch/isMobile emulation; the touch layout cannot apply.
      t.skip('this Chromium does not emulate pointer: coarse');
      return;
    }
    assert.equal(m.rail, '0px', 'touch devices must not reserve a desktop thumb track');
    assert.match(m.gutter, /auto/);
    assert.ok(m.icon[0] >= 34 && m.icon[1] >= 34, `icon tap target ${m.icon}`);
    assert.ok(m.play[0] >= 32 && m.play[1] >= 32, `player tap target ${m.play}`);
    assert.ok(m.guide >= 36, `guide tap target ${m.guide}`);
    assert.equal(m.x, 0);
    for (const [w, h] of [
      [844, 390],
      [320, 568],
      [390, 844],
    ]) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitForTimeout(80);
      const r = await p.evaluate(() => {
        const b = (id) => {
          const q = document.getElementById(id).getBoundingClientRect();
          return [q.x, q.y, q.right, q.bottom];
        };
        return {
          x: document.documentElement.scrollWidth - innerWidth,
          stage: b('stage'),
          guide: b('installGuide'),
          play: b('playerPause'),
          style: b('styleButton'),
          theme: getComputedStyle(document.querySelector('#panel')).backgroundColor,
        };
      });
      assert.equal(r.x, 0, `touch ${w}×${h}: sideways overflow`);
      for (const id of ['stage', 'guide', 'play', 'style']) {
        const q = r[id];
        assert.ok(
          q[0] >= -1 && q[1] >= -1 && q[2] <= w + 1 && q[3] <= h + 1,
          `touch ${w}×${h}: #${id} off screen ${q}`,
        );
      }
    }
  },
);

test(
  'unpacked extension panel keeps its header, action and inner scroll at every viewport',
  { timeout: 45000 },
  async (t) => {
    const ext = resolve(root, 'extension');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    t.after(() => context.close());
    const p = await context.newPage();
    p.setDefaultTimeout(3000);
    await p.goto('chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb/panel.html');
    await p.waitForSelector('#host option', { state: 'attached', timeout: 8000 }).catch(() => {});
    await p
      .waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
        timeout: 8000,
      })
      .catch(() => {});
    for (const [name, w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h });
      // Layout (fonts, wrapping) settles asynchronously after a resize; wait
      // for two stable reads before checking the fade attributes.
      await p
        .waitForFunction(
          () => {
            const v = document.getElementById('idle');
            const snap = `${v.scrollHeight}:${v.clientHeight}`;
            const ok =
              v.scrollHeight - v.clientHeight > 0 ===
              (v.hasAttribute('data-fade-top') || v.hasAttribute('data-fade-bottom'));
            if (window.__respSnap === snap && ok) return true;
            window.__respSnap = snap;
            return false;
          },
          null,
          { timeout: 1500, polling: 60 },
        )
        .catch(() => {});
      await p.waitForTimeout(45);
      const m = await p.evaluate(
        ({ box }) => {
          const b = eval(box)([
            'panel',
            'idle',
            'host',
            'target',
            'settingsButton',
            'mainAction',
            'tryDemo',
          ]);
          const v = document.getElementById('idle');
          return {
            b,
            x: document.documentElement.scrollWidth - innerWidth,
            y: document.documentElement.scrollHeight - innerHeight,
            extra: v.scrollHeight - v.clientHeight,
            faded: [v.hasAttribute('data-fade-top'), v.hasAttribute('data-fade-bottom')],
            wide: [...document.querySelectorAll('#panel,#idle')].map(
              (n) => n.scrollWidth - n.clientWidth,
            ),
          };
        },
        { box },
      );
      assert.equal(m.x, 0, `${name}: sideways overflow`);
      assert.equal(m.y, 0, `${name}: a popup must not scroll as a page`);
      assert.ok(
        m.wide.every((n) => n <= 1),
        `${name}: clipped setup content`,
      );
      for (const id of ['panel', 'settingsButton', 'mainAction', 'host', 'target']) {
        assert.ok(
          inside(m.b[id], w, h),
          `${name}: #${id} outside the popup ${JSON.stringify(m.b[id])}`,
        );
      }
      assert.equal(
        m.extra > 0,
        m.faded[0] || m.faded[1],
        `${name}: fade must follow real clipping`,
      );
    }
    await p.setViewportSize({ width: 320, height: 568 });
    await p.locator('#settingsButton').click();
    assert.ok(
      await p
        .locator('#settings')
        .evaluate(
          (n) =>
            Math.abs(
              n.getBoundingClientRect().left + n.getBoundingClientRect().right - innerWidth,
            ) /
              2 <=
            0.6,
        ),
    );
    await p.keyboard.press('Escape');
  },
);

test(
  'the restart control keeps one shape at every width: 12px pill with a label, or a square icon button',
  { timeout: 60000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    const { browser, p, f } = await demo();
    t.after(() => browser.close());
    for (const [name, w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitForTimeout(50);
      const s = await f.evaluate(() => {
        const el = document.getElementById('restartDemo'),
          cs = getComputedStyle(el),
          r = el.getBoundingClientRect();
        const label = getComputedStyle(el.querySelector('span')).display !== 'none';
        return {
          w: r.width,
          h: r.height,
          x: r.x,
          right: r.right,
          radius: cs.borderRadius,
          label,
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.equal(s.radius, '12px', `${name}: a circle or a lozenge crept back in (${s.radius})`);
      assert.ok(Math.abs(s.h - (s.label ? 38 : s.h)) < 1, `${name}: labelled pill is 38px tall`);
      if (s.label) assert.ok(s.w > s.h + 10, `${name}: labelled pill must be wider than tall`);
      else
        assert.ok(
          Math.abs(s.w - s.h) <= 1,
          `${name}: icon-only button must be square, got ${s.w}x${s.h}`,
        );
      assert.ok(s.h >= 30 && s.h <= 40, `${name}: restart height ${s.h} is off the 32-38px scale`);
      assert.ok(s.right <= w + 1 && s.x >= -1, `${name}: restart button leaves the viewport`);
    }
  },
);

test(
  'the comment translate chip is one crisp circle with a centred globe at every size',
  { timeout: 60000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    const { browser, p, f } = await demo();
    t.after(() => browser.close());
    for (const [name, w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitForTimeout(45);
      const m = await f.evaluate(() => {
        const b = document.getElementById('demoTranslateBtn');
        if (!b) return { missing: true };
        const g = b.querySelector('svg[data-mark="translate"]');
        const s = document.getElementById('demoSendBtn').getBoundingClientRect();
        if (!g) return { missing: true };
        const br = b.getBoundingClientRect(),
          gr = g.getBoundingClientRect();
        const bb = g.getBBox();
        return {
          w: br.width,
          h: br.height,
          iconW: gr.width,
          iconH: gr.height,
          iconDx: +(bb.x + bb.width / 2 - 12).toFixed(2),
          iconDy: +(bb.y + bb.height / 2 - 12).toFixed(2),
          dy: +(br.top + br.height / 2 - (s.top + s.height / 2)).toFixed(2),
          onLine: Math.abs((br.top + br.bottom) / 2 - (s.top + s.bottom) / 2) <= 1,
        };
      });
      assert.ok(!m.missing, `${name}: the translate globe is gone from the comment chip`);
      assert.ok(
        Math.abs(m.w - m.h) <= 0.5,
        `${name}: the chip must be a circle, got ${m.w}x${m.h}`,
      );
      assert.ok(m.w >= 20 && m.w <= 36, `${name}: chip diameter ${m.w}px is off the 20-36px scale`);
      assert.ok(
        Math.abs(m.iconW - m.iconH) <= 0.5,
        `${name}: globe must be square (${m.iconW}x${m.iconH})`,
      );
      assert.ok(
        m.iconW >= 10 && m.iconW <= 20,
        `${name}: mark size ${m.iconW}px is off the 10-20px scale`,
      );
      assert.ok(
        Math.abs(m.iconDx) <= 0.6 && Math.abs(m.iconDy) <= 0.6,
        `${name}: globe ink sits ${m.iconDx}/${m.iconDy} units off the centre`,
      );
      assert.ok(m.onLine, `${name}: chip is ${m.dy}px off the Kirim centre line`);
    }
  },
);
