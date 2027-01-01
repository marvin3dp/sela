// Shared harness for Sela desktop UI tests and contact-sheet capture.
// Serves desktop/ui on loopback, opens fresh Playwright contexts with the Tauri
// mock injected, and provides the audit/screenshot helpers used across suites.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { mockScript } from './mock.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const UI_DIR = path.resolve(__dirname, '../ui');
export const UI_SHOTS_DIR = path.join(ROOT_DIR, 'screenshots', 'ui');
export const SHEET_SHOTS_DIR = path.join(ROOT_DIR, 'screenshots', 'sheets');
export const SHOT_PATTERN = /^screenshot-desktop-[a-z0-9]+(?:-[a-z0-9]+)*-(dark|light)\.png$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function cleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

export async function startHarness() {
  const server = http.createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const rel = urlPath === '/' ? '/index.html' : urlPath;
      const file = path.resolve(UI_DIR, '.' + rel);
      if (!file.startsWith(UI_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      fs.createReadStream(file).pipe(res);
    } catch {
      res.writeHead(500);
      res.end('error');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });

  // openApp returns a fresh context/page. Errors recorded on it are asserted by
  // finishApp(ctx, t) so each test owns its own error list.
  async function openApp(t, opts = {}) {
    const context = await browser.newContext({
      viewport: opts.viewport || { width: 1080, height: 720 },
      colorScheme: opts.colorScheme || 'dark',
      reducedMotion: opts.reducedMotion || 'no-preference',
      deviceScaleFactor: 1,
      locale: opts.locale || 'id-ID',
    });
    const page = await context.newPage();
    const errors = { console: [], page: [], external: [] };
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.console.push(msg.text());
    });
    page.on('pageerror', (err) => errors.page.push(String(err)));
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:'))
        errors.external.push(url);
    });
    if (opts.platform) {
      const platform = opts.platform;
      await context.addInitScript((p) => {
        Object.defineProperty(Navigator.prototype, 'platform', {
          configurable: true,
          get: () => p,
        });
      }, platform);
    }
    if (opts.initScript) await context.addInitScript(opts.initScript);
    await context.addInitScript(mockScript);
    await page.addInitScript(() => {
      window.__longTasks = [];
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__longTasks.push(entry.duration);
        }).observe({ entryTypes: ['longtask'] });
      } catch (_) {
        /* not supported */
      }
    });
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.booted === 'true');
    await page.waitForTimeout(opts.settle ?? 320);
    if (t && typeof t.after === 'function') t.after(() => context.close().catch(() => {}));
    return { context, page, errors };
  }

  return {
    base,
    browser,
    openApp,
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}

// Assert a finished page had no console errors, page errors or external requests.
export function finishApp(app, opts = {}) {
  const { errors } = app;
  if (!opts.allowConsole)
    assert.deepEqual(errors.console, [], `console errors: ${errors.console.join(' | ')}`);
  if (!opts.allowPageErrors)
    assert.deepEqual(errors.page, [], `page errors: ${errors.page.join(' | ')}`);
  if (!opts.allowExternal)
    assert.deepEqual(errors.external, [], `external requests: ${errors.external.join(', ')}`);
}

/* ------------------------------------------------------------- app helpers */

export const debug = (page) => page.evaluate(() => window.__SELA_APP__.getDebug());
export const view = (page, name) => page.evaluate((v) => window.__SELA_APP__.switchView(v), name);

export async function dismissToasts(page) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.click()));
  await page.waitForTimeout(280);
}

export async function openView(page, name, wait = 340) {
  await view(page, name);
  await page.waitForTimeout(wait);
}

// Pick an option from a styled filter select: open the trigger, click the
// option in its .menu-pop listbox, then let the change handler settle.
export async function pickOption(page, selectId, value) {
  await page.click(`[data-select-trigger="${selectId}"]`);
  await page.waitForFunction((id) => {
    const menu = document.querySelector(`[data-select-menu="${id}"]`);
    return menu && !menu.hidden;
  }, selectId);
  await page.click(`[data-select-menu="${selectId}"] [data-value="${value}"]`);
  await page.waitForTimeout(120);
}

// Switch theme through the saved preference so the toggle/radio state follows.
export async function applyTheme(page, theme) {
  await page.evaluate(async (th) => {
    const status = window.__mock.setSettings({ theme: th });
    window.__SELA_APP__.applyStatus(status);
    window.__SELA_APP__.renderAll();
  }, theme);
  await page.waitForFunction((th) => document.documentElement.dataset.theme === th, theme);
  await page.waitForTimeout(160);
}

// A ready key so the Live view (not onboarding) is shown after boot.
export async function seedReady(page) {
  await page.evaluate(() => {
    window.__mock.state.keys = [
      {
        key: 1,
        tail: '…aaaa',
        ready: true,
        cooldown_ms: 0,
        quota: 0,
        ok: 2,
        models: [
          {
            model: 'gemini-3.5-flash-lite',
            ready: true,
            inflight: 0,
            hits_last_minute: 1,
            day_hits: 3,
            cooldown_ms: 0,
            quota: 0,
          },
        ],
      },
    ];
    window.__SELA_APP__.state.onboardingSkipped = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(240);
}

// Full live session with host caption, comments, draft and metrics.
export async function emitLive(page, opts = {}) {
  await page.evaluate(async (o) => {
    if (!window.__mock.state.running) {
      window.__mock.state.running = true;
      window.__SELA_APP__.applyStatus(window.__mock.status());
    }
    const emit = (ev) => window.__mock.emit(ev);
    emit({ type: 'session', active: true, host: 'id', target: 'en', audio: true, chat: true });
    emit({ type: 'level', level: 0.45 });
    emit({
      type: 'host',
      id: 'h1',
      text: 'Halo semuanya, selamat malam. Malam ini kita bahas tiga lagu baru.',
    });
    emit({
      type: 'result',
      id: 'h1',
      kind: 'host',
      original: 'Halo semuanya, selamat malam. Malam ini kita bahas tiga lagu baru.',
      text: 'Hello everyone, good evening. Tonight we are talking about three new songs.',
    });
    emit({
      type: 'result',
      id: 'c1',
      kind: 'chat',
      original: 'Lagunya bagus banget, harga tiketnya Rp 250.000 ya?',
      text: 'The song is really good, is the ticket price Rp 250.000?',
    });
    emit({
      type: 'result',
      id: 'c2',
      kind: 'chat',
      original: 'Halo kak, lagunya enak banget! 🔥',
      text: 'Hi, the song is so good! 🔥',
    });
    emit({
      type: 'result',
      id: 'c3',
      kind: 'chat',
      original: 'Semangat terus ya, kami suka sekali.',
      text: 'Keep going, we really love it.',
    });
    emit({
      type: 'composed',
      id: 'd1',
      original: 'Semangat terus ya, lagunya keren!',
      text: 'Keep up the great work, the song is awesome!',
      lang: 'en',
    });
    emit({ type: 'metrics', requests: 18, quota: 0, latency_p50_ms: 412, queued: 1, dropped: 2 });
    if (o.level !== undefined) emit({ type: 'level', level: o.level });
  }, opts);
  await page.waitForTimeout(420);
}

/* ---------------------------------------------------------------- screenshots */

// Capture a dark + light pair into screenshots/ui. Both files must exist and
// both themes must actually have rendered before the file is accepted.
export async function shotPair(page, slug, opts = {}) {
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `bad screenshot slug: ${slug}`);
  fs.mkdirSync(UI_SHOTS_DIR, { recursive: true });
  // Let an opening dialog/sheet finish its enter animation (sheet-in 200ms,
  // backdrop-in 160ms) before the frame is captured: a mid-animation capture
  // shows the dialog semi-transparent with the page bleeding through it.
  await page.evaluate(() => {
    // Finite entrance animations only: an infinite pulse (live dot, toast
    // progress) never finishes and would hang the shot.
    const running = document.getAnimations
      ? document.getAnimations().filter((a) => {
          if (a.playState !== 'running' || !a.effect || !a.effect.getTiming) return false;
          const t = a.effect.getTiming();
          return (
            t.duration >= 100 && Number.isFinite(t.iterations || 1) && t.iterations !== Infinity
          );
        })
      : [];
    const finish = running.map((a) => a.finished.catch(() => {}));
    return Promise.race([Promise.all(finish), new Promise((r) => setTimeout(r, 600))]);
  });
  await page.waitForTimeout(240);
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const theme of ['dark', 'light']) {
    if (before !== theme) {
      await page.evaluate((th) => {
        document.documentElement.dataset.theme = th;
        const settings = window.__mock.state.settings;
        settings.theme = th;
        window.__SELA_APP__.applyStatus(window.__mock.status());
        window.__SELA_APP__.renderAll();
      }, theme);
      await page.waitForTimeout(opts.settle ?? 180);
    }
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.theme),
      theme,
      `theme ${theme} before ${slug}`,
    );
    const file = path.join(UI_SHOTS_DIR, `screenshot-desktop-${slug}-${theme}.png`);
    await page.screenshot({ path: file, fullPage: false });
    assert.ok(fs.statSync(file).size > 0, `screenshot written: ${file}`);
    assert.match(path.basename(file), SHOT_PATTERN, `screenshot name: ${file}`);
  }
  // Restore the original theme through the same path so persisted state stays consistent.
  await page.evaluate((th) => {
    document.documentElement.dataset.theme = th;
    window.__mock.state.settings.theme = th;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  }, before);
  await page.waitForTimeout(120);
}

/* -------------------------------------------------------------------- audits */

// Every visible .icon must be centred on its 16px box, sit on the 24-grid symbol
// centre, and align with paired text/container within tolerance. iconOnly hosts
// are compared against their own box, not their text.
export async function auditIcons(page, label) {
  const result = await page.evaluate(() => {
    const failures = [];
    const symbols = {};
    const icons = Array.from(document.querySelectorAll('svg.icon')).filter((svg) => {
      if (svg.closest('.provider-open, .key-toggle, .onboard-provider')) return false; // trailing chevrons, not label-aligned icons
      // Dropdown carets rotate 180deg while expanded; their symbol bounds are
      // measured unrotated, so skip them during an open menu.
      if (svg.matches('.menu-caret, .select-chevron-icon')) return false;
      const r = svg.getBoundingClientRect();
      if (r.top + r.height < 0 || r.top > window.innerHeight) return false; // scrolled out of view
      return r.width > 0 && r.height > 0 && svg.offsetParent !== null;
    });
    const iconOnly = [
      'icon-btn',
      'copy-btn',
      'key-glyph',
      'icon-box',
      'wire-copy',
      'reveal-btn',
      'add-ring',
      'key-remove',
      'banner-dismiss',
      'win-btn',
      'theme-check',
    ];
    for (const icon of icons) {
      const use = icon.querySelector('use');
      const name = ((use && use.getAttribute('href')) || '').replace('#i-', '');
      const ir = icon.getBoundingClientRect();
      // Chevron-down symbols animate their path on select focus; skip offscreen
      // instances whose transformed path would report shifted bounds.
      const offscreen =
        ir.bottom < 0 || ir.top > window.innerHeight || ir.right < 0 || ir.left > window.innerWidth;
      // A chevron mid-articulation (its nudge animation shifts the path up to 2px)
      // reports shifted bounds; skip it while the animation is running.
      const animating = name.startsWith('chevron') && use && use.hasAttribute('data-icon');
      if (name && use && !offscreen && !animating) {
        try {
          const b = use.getBBox();
          const ncx = 12 + ((b.x + b.width / 2 - ir.width / 2) * 24) / ir.width;
          const ncy = 12 + ((b.y + b.height / 2 - ir.height / 2) * 24) / ir.height;
          const dev = Math.abs(ncx - 12) + Math.abs(ncy - 12);
          if (!symbols[name] || dev > symbols[name].dev) symbols[name] = { cx: ncx, cy: ncy, dev };
        } catch (e) {
          if (!symbols[name]) symbols[name] = { error: String(e) };
        }
      }
      const icx = ir.left + ir.width / 2;
      const icy = ir.top + ir.height / 2;
      const host =
        icon.closest(
          '.btn, .tag, .sheet-copy, .cmd-trigger, .palette-item, .toast-glyph, .nav-item, .route, .icon-btn, .copy-btn, .key-glyph, .icon-box, .wire-copy, .reveal-btn, .add-ring, .key-remove, .banner-dismiss, .win-btn, .theme-check',
        ) || icon.parentElement;
      let target = null;
      let mode = 'container';
      if (!iconOnly.some((c) => host.classList.contains(c)) && !host.classList.contains('route')) {
        mode = 'text';
        let el = null;
        if (host.classList.contains('nav-item')) el = host.querySelector('.nav-label');
        else if (host.classList.contains('toast')) el = host.querySelector('.toast-text strong');
        else if (host.classList.contains('cmd-trigger')) {
          const label = host.querySelector('.cmd-trigger-label');
          if (label && getComputedStyle(label).display !== 'none') el = label;
        }
        if (el) target = el.getBoundingClientRect();
        else {
          const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            if (node.textContent.trim() && !icon.contains(node)) {
              const range = document.createRange();
              range.selectNodeContents(node);
              const rects = Array.from(range.getClientRects());
              if (rects.length) {
                target = rects[0];
                break;
              }
            }
          }
        }
      }
      if (!target) target = host.getBoundingClientRect();
      const dx = Math.abs(icx - (target.left + target.width / 2));
      const dy = Math.abs(icy - (target.top + target.height / 2));
      const tol = mode === 'container' ? 0.8 : 1.25;
      const checkX = mode === 'container' && !host.classList.contains('route');
      if ((checkX && dx > tol) || dy > tol) {
        failures.push({
          icon: name,
          host: host.className.split(' ')[0] || host.tagName,
          mode,
          dx: +dx.toFixed(2),
          dy: +dy.toFixed(2),
          tol,
        });
      }
    }
    const badSymbols = [];
    for (const [name, b] of Object.entries(symbols)) {
      if (b.error) {
        badSymbols.push({ name, error: b.error });
        continue;
      }
      if (name === 'play') {
        if (Math.abs(b.cy - 12) > 0.9 || b.cx < 12.4 || b.cx > 13.7)
          badSymbols.push({ name, cx: +b.cx.toFixed(2), cy: +b.cy.toFixed(2) });
      } else if (Math.abs(b.cx - 12) > 0.9 || Math.abs(b.cy - 12) > 0.9) {
        badSymbols.push({ name, cx: +b.cx.toFixed(2), cy: +b.cy.toFixed(2) });
      }
    }
    return { failures, badSymbols, count: icons.length };
  });
  assert.deepEqual(result.failures, [], `${label}: icon alignment failures`);
  assert.deepEqual(result.badSymbols, [], `${label}: icon symbol bounds off-centre`);
  return result.count;
}

// Popup close button contract: 32x32, visible surface + border, Lucide X, inset
// 12-24px from the card top/right, aligned with the header icon box.
export async function assertPopupClose(page, rootSel, btnSel, label) {
  const info = await page.evaluate(
    ({ rootSel, btnSel }) => {
      const card = document.querySelector(rootSel + ' .key-sheet');
      const btn = document.querySelector(btnSel);
      const iconBox = card && card.querySelector('.modal-head .icon-box');
      if (!card || !btn) return null;
      const cs = getComputedStyle(btn);
      const r = btn.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const ib = iconBox ? iconBox.getBoundingClientRect() : null;
      const svg = btn.querySelector('svg.icon use');
      return {
        bg: cs.backgroundColor,
        border: cs.borderTopColor,
        borderW: cs.borderTopWidth,
        w: r.width,
        h: r.height,
        insetRight: c.right - r.right,
        insetTop: r.top - c.top,
        iconTop: ib ? Math.abs(r.top - ib.top) : 0,
        inside: r.right <= c.right && r.bottom <= c.bottom && r.left >= c.left,
        href: svg ? svg.getAttribute('href') : '',
        transparentBg:
          cs.backgroundColor === 'rgba(0, 0, 0, 0)' || cs.backgroundColor === 'transparent',
      };
    },
    { rootSel, btnSel },
  );
  assert.ok(info, `${label}: close button present`);
  assert.equal(info.href, '#i-x', `${label}: close uses Lucide X`);
  assert.ok(!info.transparentBg, `${label}: close button has visible background (${info.bg})`);
  assert.ok(
    parseFloat(info.borderW) >= 1 && info.border !== info.bg,
    `${label}: close button has visible border (${info.border})`,
  );
  assert.ok(
    Math.abs(info.w - 32) <= 0.5 && Math.abs(info.h - 32) <= 0.5,
    `${label}: close button is 32x32 (${info.w}x${info.h})`,
  );
  assert.ok(info.inside, `${label}: close button inside dialog`);
  assert.ok(
    info.insetRight >= 12 && info.insetRight <= 24,
    `${label}: close button inset from right (${info.insetRight})`,
  );
  assert.ok(
    info.insetTop >= 12 && info.insetTop <= 24,
    `${label}: close button inset from top (${info.insetTop})`,
  );
  assert.ok(info.iconTop <= 1, `${label}: close button aligns with header icon (${info.iconTop})`);
  return info;
}

// 4px padding rhythm across cards, tables, modals, settings rows and pickers.
// 2px is allowed only on tight segmented tracks (1px border + 2px track = nested radius).
export async function auditSpacing(page, label) {
  const bad = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        cs.visibility !== 'hidden' &&
        cs.display !== 'none' &&
        !el.closest('[hidden]')
      );
    };
    const selectors = [
      '.card',
      '.card-header',
      '.card-body',
      '.modal-head',
      '.modal-body',
      '.modal-actions',
      '.setting-row',
      '.setting-group-head',
      '.setting-block',
      '.data-toolbar',
      '.data-foot',
      '.kv-row',
      '.provider-endpoint',
      '.setup-block',
      '.kcard',
      '.onboard-provider',
      '.model-rot-row',
      '.model-avail-row',
      '.theme-choice',
      '.segmented',
      '.palette-card',
      '.latency-fs-card',
      '.data-table th',
      '.data-table td',
    ];
    const out = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (!visible(el)) continue;
        const cs = getComputedStyle(el);
        const micro = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].filter(
          (prop) => {
            const v = parseFloat(cs[prop]);
            if (!Number.isFinite(v) || v % 4 === 0) return false;
            return !(
              v === 2 &&
              (sel === '.segmented' || sel === '.models-tabs' || sel === '.modal-role')
            );
          },
        );
        for (const prop of micro) out.push(`${sel} ${prop}=${parseFloat(cs[prop])}`);
      }
    }
    return out;
  });
  assert.deepEqual(bad, [], `${label}: non-4px padding ${bad.slice(0, 8).join(', ')}`);
}

/* ------------------------------------------------------------------ contrast */

const parseColour = (value) => {
  const v = String(value || '').trim();
  if (v.startsWith('#')) {
    let h = v.slice(1);
    if (h.length === 3)
      h = h
        .split('')
        .map((c) => c + c)
        .join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error('unsupported colour ' + v);
  return m[1]
    .split(',')
    .slice(0, 3)
    .map((x) => Number(x.trim()));
};
const luminance = (rgb) => {
  const c = rgb
    .map((x) => x / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a, b) => {
  const la = luminance(parseColour(a));
  const lb = luminance(parseColour(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
