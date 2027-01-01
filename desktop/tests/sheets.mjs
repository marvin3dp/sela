// Contact sheets for every desktop screen at four viewports in both themes,
// plus the layout/size assertions (taken out of the UI tests on purpose:
// sheets is the single place that owns viewport sizes).
// Output: screenshots/sheets/screenshot-desktop-sheet-<w>[-overlays]-<theme>.png
// Run: node desktop/tests/sheets.mjs [only=900,1080,...] [theme=dark|light]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  startHarness,
  cleanDir,
  SHEET_SHOTS_DIR,
  seedReady,
  emitLive,
  dismissToasts,
  view,
  pickOption,
} from './harness.mjs';

const h = await startHarness();
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sela-sheet-shots-'));
const VIEWPORTS = [
  [900, 600],
  [1080, 720],
  [1280, 800],
  [1920, 1080],
];
const THEMES = ['dark', 'light'];
const arg = (name) => {
  const a = process.argv.find((x) => x.startsWith(name + '='));
  return a ? a.slice(name.length + 1).split(',') : null;
};
const only = arg('only');
const onlyTheme = arg('theme');
const plans = VIEWPORTS.filter(([w]) => !only || only.includes(String(w)));
const themes = THEMES.filter((th) => !onlyTheme || onlyTheme.includes(th));
cleanDir(SHEET_SHOTS_DIR);

const SECTIONS = ['Onboarding', 'Live', 'Providers', 'Models', 'Metrics', 'Data', 'Settings'];
const shots = [];
let seq = 0;

async function capture(page, label, group, section, opts = {}) {
  seq += 1;
  const file = path.join(
    TMP_DIR,
    `${String(seq).padStart(3, '0')}-${group}-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`,
  );
  await page.waitForTimeout(opts.wait ?? 260);
  await page.screenshot({ path: file, fullPage: false });
  shots.push({ file, label, group, section });
  return file;
}

async function sheet(name, items, cols) {
  assert.ok(items.length, `sheet ${name} has cells`);
  const width = cols === 2 ? 1400 : 1800;
  const toData = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const rows = [];
  for (const section of new Set(items.map((s) => s.section))) {
    const cells = items.filter((s) => s.section === section);
    rows.push(
      `<section><h2>${section}<span>${cells.length}</span></h2><div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cells.map((c, i) => `<figure><figcaption><b>${String(i + 1).padStart(2, '0')}</b>${c.label}</figcaption><img src="${toData(c.file)}" alt=""></figure>`).join('')}</div></section>`,
    );
  }
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#0b0b0c;color:#ededed;font:500 13px/1.3 "DM Sans",system-ui,sans-serif;padding:20px 20px 24px}
    header{display:flex;align-items:baseline;gap:12px;margin:0 0 14px}
    header h1{margin:0;font:600 20px/1.2 "DM Sans",system-ui,sans-serif}header span{color:#8f8f97;font-size:12px}
    section{margin:0 0 22px}
    section h2{display:flex;align-items:center;gap:8px;margin:0 0 10px;font:600 13px/1.2 "DM Sans",system-ui,sans-serif;letter-spacing:.02em}
    section h2 span{padding:1px 7px;border:1px solid rgba(237,237,237,.18);border-radius:999px;font-size:11px;color:#8f8f97}
    .grid{display:grid;gap:12px;align-items:start}
    figure{margin:0;border:1px solid rgba(237,237,237,.12);border-radius:10px;overflow:hidden;background:#141415}
    figcaption{display:flex;gap:8px;align-items:center;padding:7px 10px;border-bottom:1px solid rgba(237,237,237,.08);font-size:12px;color:#b4b4ba;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    figcaption b{font:500 11px/1 "DM Mono",ui-monospace,monospace;color:#7d7d85}
    img{display:block;width:100%;height:auto}
  </style>
  <header><h1>${name}</h1><span>${items.length} screens</span></header>
  ${rows.join('')}`;
  const sheetCtx = await h.browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
  });
  const sheetPage = await sheetCtx.newPage();
  await sheetPage.setContent(html, { waitUntil: 'load' });
  const height = await sheetPage.evaluate(() => document.documentElement.scrollHeight);
  await sheetPage.setViewportSize({ width, height });
  const file = path.join(SHEET_SHOTS_DIR, `screenshot-desktop-sheet-${name}.png`);
  await sheetPage.screenshot({ path: file, fullPage: true });
  await sheetCtx.close();
  assert.ok(fs.statSync(file).size > 0, `sheet written: ${file}`);
  console.log(`sheet ${name}: ${items.length} shots`);
}

/* ------------------------------------------------------- size assertions */

async function assertViewSizes(page, width) {
  const views = ['live', 'keys', 'models', 'metrics', 'data', 'settings'];
  const narrow = width <= 1000;
  // Provider detail (Google STT): the longest endpoint URL must not widen the
  // grid at any viewport — ellipsized inside its card, no horizontal scroll.
  await view(page, 'keys');
  await page.waitForTimeout(260);
  await page.locator('#providers-stt-grid [data-open-provider="google-stt"]').click();
  await page.waitForTimeout(220);
  const sttUrl = await page.evaluate(() => {
    const code = document.querySelector('.provider-endpoint-url');
    const card = document
      .querySelector('#providers-stt-grid .provider-detail')
      .getBoundingClientRect();
    const r = code.getBoundingClientRect();
    return {
      cardW: Math.round(card.width),
      cardRight: Math.round(card.right),
      urlRight: Math.round(r.right),
      mainOverflow:
        document.querySelector('#main').scrollWidth - document.querySelector('#main').clientWidth,
      clipped: code.scrollWidth > code.clientWidth + 1 || r.right <= card.right - 15,
    };
  });
  assert.ok(
    sttUrl.mainOverflow <= 1,
    `google-stt detail main overflow at ${width}: ${JSON.stringify(sttUrl)}`,
  );
  assert.ok(
    sttUrl.urlRight <= sttUrl.cardRight - 15,
    `google-stt endpoint URL stays inside its card at ${width}: ${JSON.stringify(sttUrl)}`,
  );
  assert.equal(sttUrl.clipped, true, `google-stt endpoint URL is contained at ${width}`);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(200);
  for (const v of views) {
    await view(page, v);
    await page.waitForTimeout(340);
    const fit = await page.evaluate(() => {
      const main = document.querySelector('#main');
      const active = document.querySelector('.view.is-active');
      return {
        doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        main: main.scrollWidth - main.clientWidth,
        viewRight: active ? active.getBoundingClientRect().right : 0,
        mainRight: main.getBoundingClientRect().right,
        topbar: document.querySelector('.topbar').getBoundingClientRect().height,
      };
    });
    assert.ok(fit.doc <= 1, `${v} doc overflow at ${width}: ${fit.doc}`);
    assert.ok(fit.main <= 1, `${v} main overflow at ${width}: ${fit.main}`);
    assert.ok(
      fit.viewRight <= fit.mainRight + 1,
      `${v} view clipped at ${width}: ${fit.viewRight} > ${fit.mainRight}`,
    );
    assert.equal(
      Math.round(fit.topbar),
      narrow ? 48 : width >= 1500 ? 64 : 56,
      `${v} topbar height at ${width}`,
    );
    if (narrow) {
      // With the drawer open the content underneath must not reflow.
      const before = await page.evaluate(() => {
        const r = document.querySelector('.view.is-active').getBoundingClientRect();
        return { width: r.width, left: r.left };
      });
      await page.click('#btn-sidebar');
      await page.waitForFunction(
        () => document.querySelector('.app-frame').dataset.sidebar === 'open',
      );
      await page.waitForTimeout(240);
      const open = await page.evaluate(() => {
        const r = document.querySelector('.view.is-active').getBoundingClientRect();
        return {
          width: r.width,
          left: r.left,
          mainOverflow:
            document.querySelector('#main').scrollWidth -
            document.querySelector('#main').clientWidth,
        };
      });
      assert.ok(
        Math.abs(open.width - before.width) <= 1 && Math.abs(open.left - before.left) <= 1,
        `${v} ${width} drawer open keeps view box: ${JSON.stringify(open)}`,
      );
      assert.ok(
        open.mainOverflow <= 1,
        `${v} ${width} drawer open main overflow: ${open.mainOverflow}`,
      );
      await page.click('#btn-sidebar');
      await page.waitForFunction(
        () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
      );
      await page.waitForTimeout(180);
    }
  }
}

async function assertLiveLayout(page, width) {
  await view(page, 'live');
  await page.waitForTimeout(340);
  const layout = await page.evaluate(() => {
    const cap = document.querySelector('#caption-card').getBoundingClientRect();
    const chat = document.querySelector('#chat-card').getBoundingClientRect();
    const rail = document.querySelector('#sidebar').getBoundingClientRect();
    return {
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      mainOverflow:
        document.querySelector('#main').scrollWidth - document.querySelector('#main').clientWidth,
      cap: { x: cap.x, y: cap.y, w: cap.width, h: cap.height },
      chat: { x: chat.x, y: chat.y, w: chat.width, h: chat.height },
      workspace: document.querySelector('.workspace').getBoundingClientRect().width,
      railRight: rail.right,
    };
  });
  assert.ok(layout.docOverflow <= 1, `live doc overflow at ${width}: ${layout.docOverflow}`);
  assert.ok(layout.mainOverflow <= 1, `live main overflow at ${width}: ${layout.mainOverflow}`);
  const sideBySide = layout.chat.x >= layout.cap.x + layout.cap.w - 1;
  if (width >= 1080) assert.ok(sideBySide, `caption and chat side by side at ${width}`);
  else
    assert.ok(
      layout.chat.y >= layout.cap.y + layout.cap.h - 1,
      `caption and chat stack at ${width}`,
    );
  if (width <= 1000) {
    assert.ok(
      layout.workspace >= width - 1,
      `narrow workspace takes full width: ${layout.workspace}`,
    );
    assert.ok(layout.railRight <= 1, `narrow rail starts offscreen: ${layout.railRight}`);
    await page.click('#btn-sidebar');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'open',
    );
    await page.waitForTimeout(260);
    // Scrolling the drawer shows the rail's overlay thumb; closing the drawer
    // hides that thumb at once (it is fixed, so it must not linger on screen).
    const railVeil = await page.evaluate(async () => {
      const inner = document.querySelector('#sidebar .rail-inner');
      inner.scrollTop = inner.scrollHeight;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        scrolled: inner.scrollTop > 0,
        visible: document.querySelector('.scroll-veil').classList.contains('is-visible'),
      };
    });
    if (railVeil.scrolled)
      assert.equal(railVeil.visible, true, 'rail overlay thumb shows while scrolling');
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
    );
    assert.equal(
      await page.evaluate(() =>
        document.querySelector('.scroll-veil').classList.contains('is-visible'),
      ),
      false,
      'closing the drawer hides its overlay thumb immediately',
    );
    await page.click('#btn-sidebar');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'open',
    );
    await page.waitForTimeout(120);
    await page.evaluate(() => {
      document.querySelector('#sidebar .rail-inner').scrollTop = 0;
    });
    await page.waitForTimeout(80);
    const drawer = await page.evaluate(() => ({
      workspace: document.querySelector('.workspace').getBoundingClientRect().width,
      railLeft: document.querySelector('#sidebar').getBoundingClientRect().left,
      railWidth: document.querySelector('#sidebar').getBoundingClientRect().width,
      railInner: getComputedStyle(document.querySelector('#sidebar .rail-inner')).opacity,
      backdrop: !document.querySelector('#rail-backdrop').hidden,
    }));
    assert.ok(
      drawer.railWidth >= 239 && drawer.railLeft >= -1,
      `narrow drawer visible: ${JSON.stringify(drawer)}`,
    );
    assert.equal(drawer.railInner, '1', 'drawer content is opaque');
    assert.ok(
      drawer.workspace >= width - 1,
      `narrow drawer does not shrink the workspace: ${drawer.workspace}`,
    );
    assert.equal(drawer.backdrop, true, 'narrow drawer shows the backdrop');
    // Esc, backdrop and nav selection all close the drawer.
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
    );
    await page.click('#btn-sidebar');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'open',
    );
    await page.waitForTimeout(120);
    await page.locator('#rail-backdrop').click({ position: { x: 600, y: 300 } });
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
    );
    await page.click('#btn-sidebar');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'open',
    );
    await page.waitForTimeout(200);
    await page.click('.nav-item[data-view="data"]');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
    );
    await page.waitForFunction(
      () => document.querySelector('#view-data').getAttribute('aria-hidden') === 'false',
    );
    await view(page, 'live');
    await page.waitForTimeout(240);
  }
}

async function assertLargeScreen(page, width) {
  if (width === 1920) {
    await view(page, 'live');
    await page.waitForTimeout(420);
    const wide = await page.evaluate(() => {
      const px = (sel, prop) => parseFloat(getComputedStyle(document.querySelector(sel))[prop]);
      return {
        railW: Math.round(px('.rail-inner', 'width')),
        titlebarH: Math.round(px('.titlebar', 'height')),
        topbarH: Math.round(px('.topbar', 'height')),
        viewW: Math.round(document.querySelector('#view-live').getBoundingClientRect().width),
        mainPad: Math.round(px('#main', 'paddingTop')),
        mainPadL: Math.round(px('#main', 'paddingLeft')),
        statStrong: px('.stat-value strong', 'fontSize'),
        statCardH: Math.round(document.querySelector('.stat-card').getBoundingClientRect().height),
        captionFont: px('.caption-original', 'fontSize'),
        cardHeaderH: Math.round(
          document.querySelector('#chat-card .card-header').getBoundingClientRect().height,
        ),
        navH: Math.round(document.querySelector('.nav-item').getBoundingClientRect().height),
      };
    });
    assert.ok(wide.railW >= 263, `wide rail grows to 264px: ${wide.railW}`);
    assert.ok(wide.titlebarH >= 47, `wide titlebar grows to 48px: ${wide.titlebarH}`);
    assert.equal(wide.topbarH, 64, `wide topbar is 64px: ${wide.topbarH}`);
    assert.ok(wide.viewW >= 1300, `wide view uses the extra room: ${wide.viewW}`);
    assert.ok(
      wide.mainPad >= 36 && wide.mainPadL >= 48,
      `wide main padding grows: ${wide.mainPad}/${wide.mainPadL}`,
    );
    assert.ok(wide.statStrong >= 24, `wide stat figures grow: ${wide.statStrong}`);
    assert.ok(wide.statCardH >= 88, `wide stat cards grow: ${wide.statCardH}`);
    assert.ok(wide.captionFont >= 20, `wide caption preview grows: ${wide.captionFont}`);
    assert.ok(wide.cardHeaderH >= 52, `wide card headers grow: ${wide.cardHeaderH}`);
    assert.ok(wide.navH >= 39, `wide nav rows grow: ${wide.navH}`);
  }
  // Header consistency by type at this size (the Live view must be active for its DOM to be laid out).
  await view(page, 'live');
  await page.waitForTimeout(320);
  const heads = await page.evaluate(() => {
    const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    return {
      caption: h('#caption-card .caption-head'),
      chat: h('#chat-card .card-header'),
      activity: h('#view-live .activity-card .card-header'),
    };
  });
  await view(page, 'models');
  await page.waitForTimeout(320);
  heads.models = await page.evaluate(() =>
    Math.round(
      document.querySelector('#view-models .models-tabs-head').getBoundingClientRect().height,
    ),
  );
  await view(page, 'metrics');
  await page.waitForTimeout(460);
  Object.assign(
    heads,
    await page.evaluate(() => {
      const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
      return {
        router: h('#router-card .card-header'),
        latency: h('#latency-percentiles .latency-head'),
      };
    }),
  );
  if (width >= 1500) {
    assert.ok(
      heads.caption === 76 && heads.chat === 76 && heads.models === 76,
      `${width} no-description headers are 76px: ${JSON.stringify(heads)}`,
    );
    assert.ok(
      heads.activity === 86 && heads.router === 86 && heads.latency === 45,
      `${width} headers match by type: ${JSON.stringify(heads)}`,
    );
  } else if (width === 1080) {
    assert.ok(
      heads.caption === 64 && heads.chat === 64 && heads.models === 64,
      `${width} no-description headers are 64px: ${JSON.stringify(heads)}`,
    );
    assert.ok(
      heads.activity === 75 && heads.router === 75 && heads.latency === 42,
      `${width} headers match by type: ${JSON.stringify(heads)}`,
    );
  }
  const legend = await page.evaluate(() => ({
    tags: Array.from(document.querySelectorAll('#view-live .trace-legend .tag')).map((el) =>
      el.innerText.replace(/\s+/g, ' ').trim(),
    ),
    inHeader: Boolean(
      document.querySelector('#view-live .activity-card .card-header .trace-legend'),
    ),
  }));
  assert.deepEqual(
    legend.tags,
    ['Speech-to-Text', 'Terjemahan'],
    'activity legend labels are badges',
  );
  assert.equal(legend.inHeader, true, 'legend sits inside the activity card header');
}

async function assertRailScroll(page) {
  // At the compact minimum the rail scrolls inside itself instead of clipping items.
  await view(page, 'live');
  await page.waitForTimeout(260);
  await page.click('#btn-sidebar');
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  await page.waitForTimeout(300);
  const rail = await page.evaluate(async () => {
    const inner = document.querySelector('#sidebar .rail-inner');
    const before = {
      sh: inner.scrollHeight,
      ch: inner.clientHeight,
      overflowY: getComputedStyle(inner).overflowY,
      gutter:
        inner.offsetWidth -
        inner.clientWidth -
        parseFloat(getComputedStyle(inner).borderRightWidth),
    };
    inner.scrollTop = inner.scrollHeight;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const veil = document.querySelector('.scroll-veil');
    const vr = veil ? veil.getBoundingClientRect() : null;
    const br = inner.getBoundingClientRect();
    const ext = document.querySelector('#rail-extension').getBoundingClientRect();
    const card = document.querySelector('#rail-card').getBoundingClientRect();
    const box = inner.getBoundingClientRect();
    return {
      ...before,
      moved: inner.scrollTop,
      active: Boolean(veil && veil.classList.contains('is-visible')),
      veil: vr
        ? {
            w: Math.round(vr.width),
            h: Math.round(vr.height),
            inside:
              vr.left >= br.left - 1 &&
              vr.right <= br.right + 1 &&
              vr.top >= br.top - 1 &&
              vr.bottom <= br.bottom + 1,
          }
        : null,
      extBottom: Math.round(ext.bottom),
      cardBottom: Math.round(card.bottom),
      boxBottom: Math.round(box.bottom),
    };
  });
  assert.equal(rail.overflowY, 'auto', 'rail scrolls vertically when its items overflow');
  assert.ok(rail.sh > rail.ch, `rail content overflows at 900×600: ${rail.sh} > ${rail.ch}`);
  assert.ok(rail.moved > 0, 'rail scroll position moves');
  assert.equal(
    rail.gutter,
    0,
    `rail keeps its full width (no reserved scrollbar gutter): ${rail.gutter}`,
  );
  assert.equal(rail.active, true, 'overlay thumb appears while scrolling');
  assert.ok(
    rail.veil && rail.veil.w === 6 && rail.veil.h >= 28 && rail.veil.inside,
    `overlay thumb sits inside the rail: ${JSON.stringify(rail.veil)}`,
  );
  assert.ok(
    rail.cardBottom <= rail.boxBottom + 1 && rail.extBottom <= rail.boxBottom + 1,
    `rail bottom items reachable after scrolling: ${JSON.stringify(rail)}`,
  );
  await page.waitForTimeout(1100);
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('.scroll-veil').classList.contains('is-visible'),
    ),
    false,
    'overlay thumb hides again when idle',
  );
  await page.evaluate(() => {
    document.querySelector('#sidebar .rail-inner').scrollTop = 0;
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
  );
  await page.waitForTimeout(200);
}

async function assertOnboardingCompact(page, width) {
  if (width > 1000) return;
  // Onboarding at the compact minimum: no horizontal overflow on any step, stacked copyright, scrollable long forms.
  const ctx = await h.openApp(null, { viewport: { width, height: 600 }, settle: 260 });
  try {
    const p = ctx.page;
    const measure = () =>
      p.evaluate(() => {
        const top = document.querySelector('.onboard-top');
        const onboard = document.querySelector('.onboard');
        const main = document.querySelector('#main');
        return {
          doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          main: main.scrollWidth - main.clientWidth,
          viewRight: document.querySelector('#view-onboarding').getBoundingClientRect().right,
          mainRight: main.getBoundingClientRect().right,
          topbar: document.querySelector('.topbar').getBoundingClientRect().height,
          topWidth: top ? top.getBoundingClientRect().width : 0,
          onboardWidth: onboard ? onboard.getBoundingClientRect().width : 0,
        };
      });
    const fit = await measure();
    assert.ok(fit.doc <= 1, `onboarding doc overflow at ${width}: ${fit.doc}`);
    assert.ok(fit.main <= 1, `onboarding main overflow at ${width}: ${fit.main}`);
    assert.ok(fit.viewRight <= fit.mainRight + 1, `onboarding view clipped at ${width}`);
    assert.equal(Math.round(fit.topbar), 48, `onboarding compact topbar at ${width}`);
    assert.ok(
      Math.abs(fit.topWidth - fit.onboardWidth) <= 1,
      `onboarding step row lines up with the stacked card at ${width}: ${fit.topWidth} vs ${fit.onboardWidth}`,
    );
    // No nested scroller on onboarding: the content scrolls inside #main with the
    // shared auto-hide overlay veil, and no is-scrollable class thrashes.
    const scrollOwner = await p.evaluate(async () => {
      const ob = document.querySelector('#view-onboarding');
      const main = document.querySelector('#main');
      const body = ob.querySelector('.onboard');
      const samples = [];
      for (let i = 0; i < 20; i++) {
        samples.push(ob.classList.contains('is-scrollable'));
        await new Promise((r) => requestAnimationFrame(r));
      }
      return {
        bodyOverflowY: getComputedStyle(body).overflowY,
        mainOverflowY: getComputedStyle(main).overflowY,
        stable: samples.every((v) => v === samples[0]),
        mainScrollable: main.scrollHeight > main.clientHeight + 1,
      };
    });
    assert.equal(scrollOwner.bodyOverflowY, 'visible', 'onboard content is not a nested scroller');
    assert.equal(scrollOwner.mainOverflowY, 'auto', 'onboarding scrolls in #main');
    assert.equal(scrollOwner.stable, true, 'no is-scrollable thrash');
    assert.equal(
      scrollOwner.mainScrollable,
      true,
      'compact onboarding overflows #main and can scroll',
    );
    const note = await p.evaluate(() => {
      const n = document.querySelector('#view-onboarding .onboard-note').getBoundingClientRect();
      const c = document.querySelector('#onboard-pick').getBoundingClientRect();
      return {
        noteTop: n.top,
        cardBottom: c.bottom,
        noteCy: n.left + n.width / 2,
        cardCx: c.left + c.width / 2,
      };
    });
    assert.ok(note.noteTop >= note.cardBottom - 1, 'compact copyright sits under the stacked card');
    assert.ok(
      Math.abs(note.noteCy - note.cardCx) <= 2,
      'compact copyright centred under the stack',
    );
    for (const pickId of ['google', 'deepseek', 'custom']) {
      await p.locator(`#onboard-pick-${pickId}`).evaluate((el) => el.click());
      await p.waitForTimeout(620);
      const step = await measure();
      const card = await p.evaluate(() => {
        const el = document.querySelector('.onboard-side form:not([hidden])');
        return el ? { overflow: el.scrollWidth - el.clientWidth } : null;
      });
      assert.ok(
        step.doc <= 1 && step.main <= 1,
        `onboarding ${pickId} at ${width}: doc ${step.doc} main ${step.main}`,
      );
      assert.ok(!card || card.overflow <= 1, `onboarding ${pickId} card overflow at ${width}`);
      assert.ok(
        Math.abs(step.topWidth - step.onboardWidth) <= 1,
        `onboarding ${pickId} step row width at ${width}`,
      );
      if (pickId === 'custom') {
        const scrolled = await p.evaluate(async () => {
          const ob = document.querySelector('#view-onboarding');
          const main = document.querySelector('#main');
          main.scrollTop = main.scrollHeight;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          main.scrollTop = main.scrollHeight;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const veil = document.querySelector('.scroll-veil');
          const vr = veil ? veil.getBoundingClientRect() : null;
          const mr = main.getBoundingClientRect();
          const submit = ob.querySelector('.onboard-side form:not([hidden]) button[type="submit"]');
          const sr = submit ? submit.getBoundingClientRect() : null;
          const box = main.getBoundingClientRect();
          return {
            moved: main.scrollTop,
            visible: Boolean(veil && veil.classList.contains('is-visible')),
            veilAtRight: Boolean(vr && Math.abs(mr.right - vr.right - 2) <= 1.5),
            submitInView: Boolean(sr && sr.bottom <= box.bottom + 1 && sr.top >= box.top - 1),
          };
        });
        assert.ok(scrolled.moved > 0, `compact ${pickId} onboarding scroll moves #main`);
        assert.equal(
          scrolled.visible,
          true,
          `compact ${pickId} overlay scrollbar shows while scrolling`,
        );
        assert.equal(
          scrolled.veilAtRight,
          true,
          `compact ${pickId} overlay scrollbar sits at the right edge`,
        );
        assert.ok(scrolled.submitInView, `compact ${pickId} submit button reachable by scroll`);
        await p.waitForTimeout(1100);
        assert.equal(
          await p.evaluate(() =>
            document.querySelector('.scroll-veil').classList.contains('is-visible'),
          ),
          false,
          'compact onboarding overlay scrollbar auto-hides',
        );
      }
      await p.goto(h.base);
      await p.waitForFunction(() => document.documentElement.dataset.booted === 'true');
      await p.waitForTimeout(300);
    }
  } finally {
    await ctx.context.close();
  }
}

async function assertFullscreenSizes(page) {
  // Fullscreen latency at minimum width: legend wraps to three columns, no overflow.
  // Reset both zoom docks first: the overlay screenshots above leave them at 120%.
  await page.evaluate(() => {
    window.__SELA_APP__.state.zoom = { router: 1, latency: 1 };
  });
  await view(page, 'metrics');
  await page.waitForTimeout(460);
  await page.click('#latency-expand');
  await page.waitForTimeout(360);
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(360);
  const min = await page.evaluate(() => ({
    overflow:
      document.querySelector('#latency-fullscreen').scrollWidth -
      document.querySelector('#latency-fullscreen').clientWidth,
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    legendCols: getComputedStyle(
      document.querySelector('#latency-legend'),
    ).gridTemplateColumns.split(' ').length,
    svgW: document.querySelector('#latency-chart-svg').getBoundingClientRect().width,
    chartW: document.querySelector('#latency-chart').getBoundingClientRect().width,
    viewBoxW: document.querySelector('#latency-chart-svg').viewBox.baseVal.width,
  }));
  assert.ok(min.overflow <= 1 && min.doc <= 1, `900px fullscreen latency: ${JSON.stringify(min)}`);
  assert.equal(min.legendCols, 3, 'percentile rail wraps to three columns at 900px');
  assert.ok(min.svgW <= min.chartW + 1, `chart svg stays inside its card: ${JSON.stringify(min)}`);
  assert.ok(
    Math.abs(min.viewBoxW - min.svgW) <= 2,
    'viewBox matches rendered pixel width so text stays crisp',
  );
  // Standard desktop sizes, portrait-ish tall window and a very wide monitor.
  for (const size of [
    { width: 900, height: 700 },
    { width: 1280, height: 800 },
    { width: 1400, height: 900 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(280);
    const snap = await page.evaluate(() => ({
      overflow:
        document.querySelector('#latency-fullscreen').scrollWidth -
        document.querySelector('#latency-fullscreen').clientWidth,
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cards: document.querySelectorAll('#latency-legend .latency-fs-card').length,
      cols: getComputedStyle(document.querySelector('#latency-legend')).gridTemplateColumns.split(
        ' ',
      ).length,
      chartH: document.querySelector('#latency-chart').getBoundingClientRect().height,
      svgW: Math.round(document.querySelector('#latency-chart-svg').getBoundingClientRect().width),
      viewBoxW: document.querySelector('#latency-chart-svg').viewBox.baseVal.width,
    }));
    assert.ok(
      snap.overflow <= 1 && snap.doc <= 1,
      `${size.width}x${size.height} fullscreen latency: ${JSON.stringify(snap)}`,
    );
    assert.equal(snap.cards, 5, `${size.width}x${size.height} shows all five percentile cells`);
    assert.ok(
      snap.chartH >= 180,
      `${size.width}x${size.height} chart keeps room to draw: ${snap.chartH}`,
    );
    assert.ok(
      Math.abs(snap.viewBoxW - snap.svgW) <= 2,
      `${size.width}x${size.height} viewBox follows rendered width`,
    );
    if (size.width <= 900)
      assert.equal(snap.cols, 3, `${size.width}px wraps percentile rail to three columns`);
    if (size.width >= 1280)
      assert.equal(snap.cols, 5, `${size.width}px keeps five percentile cells in one row`);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
}

/* ------------------------------------------------------------ per viewport */

async function runViewport(width, height, theme) {
  const group = `${width}-${theme}`;
  const app = await h.openApp(null, {
    viewport: { width, height },
    colorScheme: theme,
    settle: 380,
  });
  const page = app.page;
  page.on('console', (msg) => {
    if (msg.type() === 'error') app.errors.console.push(msg.text());
  });
  const narrow = width <= 1000;
  try {
    // Onboarding screens
    await capture(page, 'onboarding pick', group, 'Onboarding');
    const pickOnboard = (id) => page.locator(id).evaluate((el) => el.click());
    await pickOnboard('#onboard-pick-google');
    await capture(page, 'onboarding google key', group, 'Onboarding', { wait: 520 });
    await page
      .locator('#view-onboarding [data-onboard-back]:visible')
      .first()
      .evaluate((el) => el.click());
    await page.waitForTimeout(460);
    await pickOnboard('#onboard-pick-deepseek');
    await capture(page, 'onboarding deepseek key', group, 'Onboarding', { wait: 520 });
    await page
      .locator('#view-onboarding [data-onboard-back]:visible')
      .first()
      .evaluate((el) => el.click());
    await page.waitForTimeout(460);
    await pickOnboard('#onboard-pick-custom');
    await capture(page, 'onboarding custom AI', group, 'Onboarding', { wait: 560 });
    await page.fill('#onboard-name', 'Anthropic');
    await page.fill('#onboard-prefix', 'anthropic');
    await page.fill('#onboard-ai-model', 'claude-sonnet-5-6');
    await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
    await page.click('#onboard-custom-submit');
    await page.waitForFunction(() => document.querySelector('#onboard-stt-form').hidden === false);
    await capture(page, 'onboarding custom STT', group, 'Onboarding', { wait: 560 });
    // Back on the picker, in the requested theme, with a ready key: Live view.
    await page.locator('#view-onboarding [data-onboard-back-ai]').evaluate((el) => el.click());
    await page.waitForFunction(
      () => document.querySelector('#onboard-custom-form').hidden === false,
    );
    await page.waitForTimeout(420);
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
      window.__mock.setSettings({ theme: th });
      window.__SELA_APP__.applyStatus(window.__mock.status());
      window.__SELA_APP__.renderAll();
    }, theme);
    await seedReady(page);
    await view(page, 'live');
    await page.waitForTimeout(240);

    // --- size assertions (live, all views, large-screen scale, rail scroll)
    await assertLiveLayout(page, width);
    await assertViewSizes(page, width);
    await assertLargeScreen(page, width);
    if (width === 900) await assertRailScroll(page);

    // --- screenshots: Live
    await view(page, 'live');
    await capture(page, 'Live · idle (stopped bridge)', group, 'Live', { wait: 380 });
    await emitLive(page);
    await dismissToasts(page);
    await capture(page, 'Live · active session', group, 'Live', { wait: 440 });
    await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'QUOTA' }));
    await capture(page, 'Live · banner QUOTA', group, 'Live', { wait: 200 });
    await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'AUTH' }));
    await capture(page, 'Live · banner AUTH error', group, 'Live', { wait: 200 });
    await dismissToasts(page);
    await page.evaluate(() => {
      window.__SELA_APP__.state.error = null;
      window.__SELA_APP__.state.warning = null;
      window.__mock.emit({ type: 'session', active: false });
      window.__SELA_APP__.renderAll();
    });

    // --- Providers
    await view(page, 'keys');
    await capture(page, 'Providers · grid', group, 'Providers', { wait: 420 });
    await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
    await capture(page, 'Providers · Google detail', group, 'Providers', { wait: 380 });
    await page.click('[data-provider-back]');
    await page.waitForTimeout(220);
    await page.click('#providers-ai-group [data-add-provider-role="ai"]');
    await capture(page, 'Providers · add provider popup (AI)', group, 'Providers', { wait: 360 });
    await page.click('.provider-sheet [data-provider-role="stt"]');
    await capture(page, 'Providers · add provider popup (STT)', group, 'Providers', { wait: 300 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    // A custom provider exposes "Tambah model": its popup opens the provider modal prefilled.
    await page.evaluate(async () => {
      const status = await window.__TAURI__.core.invoke('add_provider', {
        input: {
          name: 'OpenAI',
          prefix: 'openai',
          role: 'ai',
          format: 'openai',
          base_url: 'https://api.openai.com/v1',
          models: ['gpt-6.2-sol', 'gpt-5'],
          keys: 'sk-test-aaaa1111',
        },
      });
      window.__SELA_APP__.applyStatus(status);
      window.__SELA_APP__.renderAll();
    });
    await page.waitForTimeout(160);
    await page.locator('#providers-ai-grid [data-open-provider="p-custom1"]').click();
    await capture(page, 'Providers · custom detail', group, 'Providers', { wait: 360 });
    await page.locator('[data-provider-menu="p-custom1"]').click();
    await capture(page, 'Providers · provider menu', group, 'Providers', { wait: 260 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(160);
    await page.locator('.provider-detail [data-manage-models]').click();
    await capture(page, 'Providers · manage models', group, 'Providers', { wait: 360 });
    await page.locator('[data-add-model]').click();
    await capture(page, 'Providers · add model popup', group, 'Providers', { wait: 340 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(160);
    await page.locator('.provider-model-row [data-model-check]').last().click();
    await page.waitForTimeout(300);
    await dismissToasts(page);
    await capture(page, 'Providers · manage models checked', group, 'Providers', { wait: 260 });
    await page.locator('.provider-model-row .model-remove').last().click();
    await capture(page, 'Providers · remove model dialog', group, 'Providers', { wait: 320 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(160);
    await page.click('[data-models-back]');
    await page.waitForTimeout(160);
    await page.click('[data-provider-back]');
    await page.waitForTimeout(200);
    await page.evaluate(async () => {
      const status = await window.__TAURI__.core.invoke('remove_provider', { id: 'p-custom1' });
      window.__SELA_APP__.applyStatus(status);
      window.__SELA_APP__.renderAll();
    });
    await page.waitForTimeout(200);
    await dismissToasts(page);

    // --- Models
    await view(page, 'models');
    await capture(page, 'Models · Translation tab', group, 'Models', { wait: 420 });
    await page.click('#models-tab-stt');
    await capture(page, 'Models · Speech-to-Text tab', group, 'Models', { wait: 340 });
    await page.click('#models-tab-ai');
    await page.waitForTimeout(200);

    // --- Metrics
    await view(page, 'metrics');
    await capture(page, 'Metrics · top', group, 'Metrics', { wait: 520 });
    await page.evaluate(() => {
      document.querySelector('#main').scrollTop = 700;
    });
    await capture(page, 'Metrics · table', group, 'Metrics', { wait: 320 });
    await page.evaluate(() => {
      document.querySelector('#main').scrollTop = 0;
    });
    await page.waitForTimeout(160);
    await page.click('[data-select-trigger="metrics-role"]');
    await capture(page, 'Metrics · filter menu', group, 'Metrics', { wait: 260 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(140);

    // --- Data
    await view(page, 'data');
    await capture(page, 'Data · history', group, 'Data', { wait: 520 });
    await page.click('[data-select-trigger="data-source"]');
    await capture(page, 'Data · filter menu', group, 'Data', { wait: 260 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(140);
    await pickOption(page, 'data-source', 'usage');
    await capture(page, 'Data · usage', group, 'Data', { wait: 480 });
    await page.click('#data-export');
    await capture(page, 'Data · export menu', group, 'Data', { wait: 260 });
    await page.keyboard.press('Escape');
    await pickOption(page, 'data-source', 'history');
    await page.waitForTimeout(280);

    // --- Settings
    await view(page, 'settings');
    await capture(page, 'Settings · top', group, 'Settings', { wait: 440 });
    await page.evaluate(() => {
      const m = document.querySelector('#main');
      m.scrollTop = m.scrollHeight;
    });
    await capture(page, 'Settings · bottom', group, 'Settings', { wait: 340 });
    await page.evaluate(() => {
      document.querySelector('#main').scrollTop = 0;
    });

    // --- Overlays (separate sheet)
    await view(page, 'keys');
    await page.waitForTimeout(260);
    await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
    await page.waitForTimeout(200);
    await page.click('[data-add-key-google]');
    await capture(page, 'key modal', group, 'Overlays', { wait: 300 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('[data-provider-back]');
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      window.__mock.extension.detected = false;
      window.__mock.extension.browsers = [];
    });
    // At compact widths the rail is a closed overlay drawer; click through the DOM.
    await page.locator('#btn-ext-open').evaluate((el) => el.click());
    await capture(page, 'extension sheet missing', group, 'Overlays', { wait: 320 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      window.__mock.extension.detected = true;
      window.__mock.extension.browsers = ['Chromium'];
    });
    await page.locator('#btn-ext-open').evaluate((el) => el.click());
    await capture(page, 'extension sheet installed', group, 'Overlays', { wait: 320 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await view(page, 'settings');
    await page.waitForTimeout(260);
    await page.evaluate(() => document.querySelector('#set-bridge').scrollIntoView());
    await page.waitForTimeout(160);
    await page.click('#data-clear');
    await capture(page, 'clear data dialog', group, 'Overlays', { wait: 300 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);
    await page.evaluate(() => window.__SELA_APP__.switchView('live'));
    await page.waitForTimeout(280);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('kunci');
    await capture(page, 'command palette', group, 'Overlays', { wait: 240 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(160);
    await view(page, 'metrics');
    await page.waitForTimeout(420);
    await page.click('#latency-expand');
    await capture(page, 'latency fullscreen', group, 'Overlays', { wait: 420 });
    await page.click('#latency-fullscreen .zoom-dock [data-zoom-step="in"]');
    await capture(page, 'latency fullscreen zoom', group, 'Overlays', { wait: 300 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(220);
    await page.click('#router-expand');
    await capture(page, 'router fullscreen', group, 'Overlays', { wait: 480 });
    await page.click('#router-fullscreen .zoom-dock [data-zoom-step="in"]');
    await capture(page, 'router fullscreen zoom', group, 'Overlays', { wait: 300 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(220);
    // Toasts and empty data.
    await page.evaluate(() => window.__SELA_APP__.switchView('live'));
    await page.waitForTimeout(280);
    await page.evaluate(() =>
      window.__SELA_APP__.showToast(
        'ok',
        'Kunci disimpan',
        'Kunci tersimpan aman dan siap dipakai.',
      ),
    );
    await capture(page, 'toast ok', group, 'Overlays', { wait: 220 });
    await dismissToasts(page);
    await page.evaluate(() =>
      window.__SELA_APP__.showToast(
        'error',
        'Kunci ditolak',
        'Kunci API ditolak oleh penyedia. Periksa kembali kunci Anda.',
      ),
    );
    await capture(page, 'toast error', group, 'Overlays', { wait: 220 });
    await dismissToasts(page);
    await page.evaluate(() => {
      window.__mock.history.length = 0;
      window.__mock.usage.length = 0;
    });
    await view(page, 'data');
    await capture(page, 'data empty', group, 'Overlays', { wait: 520 });
    if (narrow) {
      await page.evaluate(() => window.__SELA_APP__.switchView('live'));
      await page.waitForTimeout(320);
      await page.click('#btn-sidebar');
      await capture(page, 'compact drawer open', group, 'Overlays', { wait: 360 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(220);
    } else {
      await page.click('#btn-sidebar');
      await capture(page, 'sidebar closed', group, 'Overlays', { wait: 360 });
      await page.click('#btn-sidebar');
      await page.waitForTimeout(260);
    }
    await assertFullscreenSizes(page);
    if (width === 900) {
      await page.setViewportSize({ width: 1080, height: 720 });
      await assertOnboardingCompact(page, 900);
    }
    assert.deepEqual(
      app.errors.console,
      [],
      `[${group}] console errors: ${app.errors.console.join(' | ')}`,
    );
    assert.deepEqual(app.errors.page, [], `[${group}] page errors: ${app.errors.page.join(' | ')}`);
    assert.deepEqual(app.errors.external, [], `[${group}] external requests`);
  } finally {
    await app.context.close();
  }
}

const captured = { main: {}, overlays: {} };
try {
  for (const theme of themes) {
    for (const [w, h] of plans) {
      shots.length = 0;
      await runViewport(w, h, theme);
      const key = `${w}-${theme}`;
      captured.main[key] = shots.filter((s) => SECTIONS.includes(s.section)).map((s) => s.label);
      captured.overlays[key] = shots
        .filter((s) => !SECTIONS.includes(s.section))
        .map((s) => s.label);
      await sheet(
        key,
        shots.filter((s) => SECTIONS.includes(s.section)),
        3,
      );
      await sheet(
        `${key}-overlays`,
        shots.filter((s) => !SECTIONS.includes(s.section)),
        2,
      );
    }
  }
} finally {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  await h.close();
}
// Both themes capture the same screens in the same order.
for (const [w] of plans) {
  if (captured.main[`${w}-dark`] && captured.main[`${w}-light`]) {
    assert.deepEqual(
      captured.main[`${w}-light`],
      captured.main[`${w}-dark`],
      `${w}: main screens match across themes`,
    );
    assert.deepEqual(
      captured.overlays[`${w}-light`],
      captured.overlays[`${w}-dark`],
      `${w}: overlay screens match across themes`,
    );
  }
}

// Cross-check the UI screenshot set: every dark/light pair valid, all sections present.
if (!only && !onlyTheme) {
  const UI_DIR = path.join(path.dirname(SHEET_SHOTS_DIR), 'ui');
  const files = fs.existsSync(UI_DIR)
    ? fs.readdirSync(UI_DIR).filter((f) => f.endsWith('.png'))
    : [];
  assert.ok(files.length > 0, 'screenshots/ui has screenshots (run npm run test:ui first)');
  const themes = new Map();
  for (const file of files) {
    assert.match(
      file,
      /^screenshot-desktop-[a-z0-9]+(?:-[a-z0-9]+)*-(dark|light)\.png$/,
      `screenshot name: ${file}`,
    );
    const m = file.match(/^(.*)-(dark|light)\.png$/);
    if (!themes.has(m[1])) themes.set(m[1], new Set());
    themes.get(m[1]).add(m[2]);
  }
  for (const [slug, set] of themes)
    assert.deepEqual([...set].sort(), ['dark', 'light'], `both themes for ${slug}`);
  const bases = [...themes.keys()].map((k) => k.replace(/^screenshot-desktop-/, ''));
  for (const section of [
    'onboarding',
    'live',
    'providers',
    'models',
    'metrics',
    'data',
    'settings',
    'command-palette',
    'toast',
    'sidebar-closed',
    'extension',
  ]) {
    assert.ok(
      bases.some((k) => k.includes(section)),
      `screenshot set covers ${section}`,
    );
  }
  assert.ok(
    files.length >= 60,
    `expected at least 60 UI screenshots (30 pairs), got ${files.length}`,
  );
}
console.log(`captured ${plans.length * themes.length} sheets`);
