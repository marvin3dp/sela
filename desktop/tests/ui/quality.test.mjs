// Cross-cutting quality gates: icon alignment/spacing audits on every view,
// popup close contract, WCAG AA contrast tokens, local fonts, off-demand
// engine gating, performance smoke, on-demand scroll and screenshot inventory.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  startHarness,
  finishApp,
  seedReady,
  emitLive,
  openView,
  applyTheme,
  debug,
  auditIcons,
  auditSpacing,
  assertPopupClose,
  contrast,
  UI_SHOTS_DIR,
  ROOT_DIR,
  SHOT_PATTERN,
} from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

test('icon alignment audit covers every view, modal, sheet and palette', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  assert.ok((await auditIcons(page, 'live')) > 8);
  await openView(page, 'keys');
  await auditIcons(page, 'keys');
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  await auditIcons(page, 'provider-detail');
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  await auditIcons(page, 'provider-modal');
  await page.keyboard.press('Escape');
  await openView(page, 'models');
  await auditIcons(page, 'models');
  await page.click('#models-tab-stt');
  await page.waitForTimeout(140);
  await auditIcons(page, 'models-stt');
  await openView(page, 'metrics', 460);
  await auditIcons(page, 'metrics');
  await page.click('#latency-expand');
  await page.waitForTimeout(240);
  await auditIcons(page, 'latency-fullscreen');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  await page.click('#router-expand');
  await page.waitForTimeout(240);
  await auditIcons(page, 'router-fullscreen');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  await openView(page, 'data', 380);
  await auditIcons(page, 'data');
  await page.click('#data-export');
  await page.waitForTimeout(140);
  await auditIcons(page, 'data-export-menu');
  await page.keyboard.press('Escape');
  await openView(page, 'settings');
  await auditIcons(page, 'settings');
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(120);
  await auditIcons(page, 'palette');
  await page.keyboard.press('Escape');
  await page.click('#btn-ext-open');
  await page.waitForTimeout(160);
  await auditIcons(page, 'ext-sheet');
  await page.keyboard.press('Escape');
  await dismissAll(page);
  await page.evaluate(() =>
    window.__SELA_APP__.showToast('ok', 'Kunci disimpan', 'Kunci tersimpan aman dan siap dipakai.'),
  );
  await page.waitForTimeout(140);
  await auditIcons(page, 'toast');
  finishApp(app);
});

async function dismissAll(page) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.click()));
  await page.waitForTimeout(280);
}

test('popup close button contract on modal, clear dialog and extension sheet', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(160);
  await assertPopupClose(page, '#modal-root', '#modal-close', 'provider modal (dark)');
  await applyTheme(page, 'light');
  const light = await assertPopupClose(
    page,
    '#modal-root',
    '#modal-close',
    'provider modal (light)',
  );
  const card = await page.evaluate(
    () => getComputedStyle(document.querySelector('#modal-root .key-sheet')).backgroundColor,
  );
  assert.notEqual(light.bg, card, 'light close button surface differs from the dialog');
  await applyTheme(page, 'dark');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  await openView(page, 'settings');
  await page.evaluate(() => document.querySelector('#set-bridge').scrollIntoView());
  await page.click('#data-clear');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  await assertPopupClose(page, '#data-clear-root', '#data-clear-close', 'clear data dialog');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  await assertPopupClose(page, '#ext-sheet-root', '#ext-sheet-close', 'extension sheet');
  await page.keyboard.press('Escape');
  finishApp(app);
});

test('4px spacing rhythm and toolbar control sizes across views', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  for (const view of ['live', 'keys', 'models', 'metrics', 'data', 'settings']) {
    await openView(page, view, view === 'metrics' ? 460 : 320);
    await auditSpacing(page, view);
  }
  await openView(page, 'data', 380);
  const controls = await page.evaluate(() => {
    const round = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    return {
      search: round('#data-search'),
      select: round('[data-select-trigger="data-filter"]'),
      source: round('[data-select-trigger="data-source"]'),
      refresh: round('#data-refresh'),
      pageSize: round('[data-select-trigger="data-page-size"]'),
      pageBtn: round('[data-page-nav="first"]'),
      header: getComputedStyle(document.querySelector('.data-table th')),
      toolbar: getComputedStyle(document.querySelector('.data-toolbar')),
      tabs: document.querySelectorAll('[data-data-tab]').length,
    };
  });
  assert.ok(
    controls.search === 32 &&
      controls.select === 32 &&
      controls.source === 32 &&
      controls.refresh === 32,
    `data controls share 32px: ${JSON.stringify(controls)}`,
  );
  assert.equal(controls.tabs, 0, 'data tabs are folded into the toolbar source select');
  assert.ok(
    controls.pageSize === 28 && controls.pageBtn === 28,
    `data footer controls share 28px: ${JSON.stringify(controls)}`,
  );
  assert.equal(controls.header.paddingTop, '12px');
  assert.equal(controls.header.paddingBottom, '12px');
  assert.equal(controls.header.paddingLeft, '16px', 'table header inset matches body inset');
  assert.equal(controls.toolbar.paddingTop, '16px');
  assert.equal(controls.toolbar.paddingBottom, '16px');
  assert.equal(controls.toolbar.paddingLeft, '16px', 'toolbar padding equal on top and sides');
  // Card insets are equal on all four sides.
  const insets = await page.evaluate(() => {
    const pad = (sel) => {
      const cs = getComputedStyle(document.querySelector(sel));
      return ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map((k) =>
        parseFloat(cs[k]),
      );
    };
    return {
      stat: pad('#view-live .stat-card'),
      toolbar: pad('#view-data .data-toolbar'),
      foot: pad('#view-data .data-foot'),
      cell: pad('#data-body tr td'),
      header: pad('#view-live #chat-card .card-header'),
      body: pad('#view-live .caption-card .card-body'),
      safety: [
        parseFloat(getComputedStyle(document.querySelector('#view-keys .safety-card')).paddingTop),
        parseFloat(
          getComputedStyle(document.querySelector('#view-keys .safety-card')).paddingRight,
        ),
      ],
    };
  });
  assert.deepEqual(insets.stat, [16, 16, 16, 16], 'stat card inset equal on all sides');
  assert.deepEqual(insets.toolbar, [16, 16, 16, 16], 'toolbar inset equal on all sides');
  assert.deepEqual(insets.foot, [16, 16, 16, 16], 'footer inset equal on all sides');
  assert.deepEqual(insets.cell, [16, 16, 16, 16], 'table cell inset equal on all sides');
  assert.deepEqual(insets.header, [16, 16, 16, 16], 'card header rhythm');
  assert.deepEqual(insets.body, [16, 16, 16, 16], 'card body rhythm');
  assert.deepEqual(insets.safety, [16, 16], 'safety card rhythm');
  // Style-system consistency: one card-header rhythm and one card-body inset
  // across Model, Live, Providers detail and Settings(group) headers.
  await openView(page, 'models', 300);
  const rhythm = await page.evaluate(() => {
    const pad = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map((k) =>
        parseFloat(cs[k]),
      );
    };
    const h3 = (sel) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).fontSize : null;
    };
    return {
      modelsBody: pad('#view-models .model-panel-body'),
      modelsHead: pad('#view-models .models-tabs-head'),
      modelsH3: h3('#view-models .models-tabs-head .models-tab'),
      modelsSub: getComputedStyle(document.querySelector('#view-models .model-rotation-label'))
        .fontSize,
    };
  });
  assert.deepEqual(
    rhythm.modelsBody,
    [16, 16, 16, 16],
    'model panel body uses the 16px card inset',
  );
  assert.deepEqual(
    rhythm.modelsHead,
    [16, 16, 16, 16],
    'model panel header uses the 16px card inset',
  );
  assert.equal(rhythm.modelsSub, '12px', 'model helper labels share the 12px meta size');
  await openView(page, 'settings', 300);
  const setrhythm = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.setting-group-head h3'));
    const p = getComputedStyle(document.querySelector('.setting-group-head p'));
    return { h3: cs.fontSize, p: p.fontSize };
  });
  assert.equal(setrhythm.h3, '14px', 'settings group titles match card-header titles');
  assert.equal(setrhythm.p, '13px', 'settings group descriptions match card-desc');
  await openView(page, 'keys', 300);
  const keyrhythm = await page.evaluate(() => {
    const head = getComputedStyle(document.querySelector('.provider-group-title h3'));
    const safety = getComputedStyle(document.querySelector('.safety-head h3'));
    return { head: head.fontSize, safety: safety.fontSize };
  });
  assert.equal(keyrhythm.head, '14px', 'provider group titles match card-header titles');
  assert.equal(keyrhythm.safety, '14px', 'safety card title matches card-header titles');
  await openView(page, 'metrics', 460);
  const mControls = await page.evaluate(() => {
    const round = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    return {
      search: round('#metrics-search'),
      role: round('[data-select-trigger="metrics-role"]'),
      status: round('[data-select-trigger="metrics-status"]'),
      placeholder: document.querySelector('#metrics-search').getAttribute('placeholder'),
      pad: getComputedStyle(document.querySelector('#view-metrics .data-toolbar')).padding,
    };
  });
  assert.ok(
    mControls.search === 32 && mControls.role === 32 && mControls.status === 32,
    `metrics toolbar matches 32px controls: ${JSON.stringify(mControls)}`,
  );
  assert.equal(mControls.pad, '16px');
  assert.match(mControls.placeholder, /Cari model, provider/);
  finishApp(app);
});

test('every popup shares one header/content/footer contract', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const probe = async (rootSel) =>
    page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const card = root.querySelector('.key-sheet') || root.querySelector('.palette-card');
      const head = card.querySelector('.modal-head, .palette-input-row');
      const body = card.querySelector('.modal-body, .palette-results');
      const foot = card.querySelector('.modal-actions, .palette-foot');
      const cs = (el) => (el ? getComputedStyle(el) : null);
      const btn = (b) => ({
        t: b.innerText.replace(/\s+/g, ' ').trim(),
        h: Math.round(b.getBoundingClientRect().height),
        cls: b.className,
      });
      return {
        cardBg: cs(card).backgroundColor,
        cardRadius: cs(card).borderTopLeftRadius,
        cardBorder: cs(card).borderTopWidth,
        head: head
          ? {
              pad: cs(head).padding,
              h: Math.round(head.getBoundingClientRect().height),
              iconBox: Boolean(card.querySelector('.modal-head .icon-box')),
              title: Boolean(card.querySelector('.modal-head h3')),
              desc: Boolean(card.querySelector('.modal-head .card-desc')),
              close: Boolean(card.querySelector('.modal-head .icon-btn')),
            }
          : null,
        body: body ? { pad: cs(body).padding } : null,
        foot: foot
          ? {
              pad: cs(foot).padding,
              border: cs(foot).borderTopWidth,
              gap: cs(foot).gap,
              btns: Array.from(foot.querySelectorAll('button:not([hidden])')).map(btn),
            }
          : null,
      };
    }, rootSel);
  // Provider / key modal (add provider)
  await openView(page, 'keys');
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(220);
  const modal = await probe('#modal-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // Clear-data dialog
  await openView(page, 'settings');
  await page.evaluate(() => document.querySelector('#set-bridge').scrollIntoView());
  await page.click('#data-clear');
  await page.waitForTimeout(220);
  const clear = await probe('#data-clear-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // Extension sheet (missing so the footer shows both buttons). openExtSheet re-checks.
  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
  });
  await page.click('#btn-ext-open');
  await page.waitForFunction(
    () =>
      document.querySelector('#ext-guide').hidden === false &&
      document.querySelector('#ext-sheet-root').hidden === false,
  );
  await page.waitForTimeout(220);
  const ext = await probe('#ext-sheet-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // Add-model popup (2 buttons: Batal + Simpan model).
  await openView(page, 'keys');
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-manage-models]').click();
  await page.waitForTimeout(180);
  await page.locator('[data-add-model]').click();
  await page.waitForTimeout(200);
  const modelAdd = await probe('#model-add-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // Remove-model confirm popup (2 buttons: Batal + Hapus model).
  await page.locator('.provider-model-row .model-remove').last().click();
  await page.waitForTimeout(200);
  const modelRemove = await probe('#model-remove-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // Provider remove confirm popup (2 buttons: Batal + Hapus provider).
  // Leave the manage-models sub-page first so the detail grid shows the card.
  await page.click('[data-models-back]');
  await page.waitForTimeout(140);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(140);
  await page.evaluate(async () => {
    const st = await window.__TAURI__.core.invoke('add_provider', {
      input: {
        name: 'Temp GW',
        prefix: 'tmpgw',
        role: 'ai',
        format: 'openai',
        base_url: 'https://gateway.example/v1',
        models: ['gpt-6.2-sol'],
        keys: 'sk-test-aaaa1111',
      },
    });
    window.__SELA_APP__.applyStatus(st);
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(160);
  await page.locator('#providers-ai-grid [data-open-provider="p-custom1"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-provider-menu="p-custom1"]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="p-custom1"] [data-delete-provider]').click();
  await page.waitForTimeout(200);
  const providerRemove = await probe('#provider-remove-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  // 1-button popup: extension sheet installed (only Tutup).
  await page.evaluate(() => {
    window.__mock.extension.detected = true;
    window.__mock.extension.browsers = ['Chromium'];
  });
  await page.locator('#btn-ext-open').evaluate((el) => el.click());
  await page.waitForFunction(
    () =>
      document.querySelector('#ext-detected').hidden === false &&
      document.querySelector('#ext-sheet-root').hidden === false,
  );
  await page.waitForTimeout(220);
  const extOne = await probe('#ext-sheet-root');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  for (const [name, p] of [
    ['provider modal', modal],
    ['clear dialog', clear],
    ['extension sheet', ext],
    ['add-model popup', modelAdd],
    ['remove-model popup', modelRemove],
    ['remove-provider popup', providerRemove],
    ['extension sheet (1 button)', extOne],
  ]) {
    assert.ok(p.head, `${name}: header present`);
    assert.equal(p.head.pad, '16px', `${name}: header padding 16px`);
    assert.equal(p.head.iconBox, true, `${name}: header icon box`);
    assert.equal(p.head.title, true, `${name}: header title`);
    assert.equal(p.head.desc, true, `${name}: header description`);
    assert.equal(p.head.close, true, `${name}: header close button`);
    if (p.body) assert.equal(p.body.pad, '16px', `${name}: body padding 16px`);
    else
      assert.equal(
        /clear dialog|remove-model popup|remove-provider popup/.test(name),
        true,
        `${name}: only a confirm dialog may omit the body`,
      );
    assert.ok(p.foot, `${name}: footer present`);
    assert.equal(p.foot.pad, '16px', `${name}: footer padding 16px`);
    assert.equal(p.foot.border, '1px', `${name}: footer top hairline`);
    assert.equal(p.foot.gap, '8px', `${name}: footer gap 8px`);
    assert.ok(p.foot.btns.length >= 1, `${name}: footer has buttons`);
    for (const b of p.foot.btns) {
      assert.equal(b.h, 36, `${name}: footer button "${b.t}" is 36px`);
      assert.match(b.cls, /\bbtn\b/, `${name}: footer button "${b.t}" uses the shared .btn base`);
    }
    if (p.foot.btns.length === 1) {
      // A one-button popup offers only the dismiss action (secondary), never a
      // primary CTA squeezed next to nothing.
      assert.equal(
        p.foot.btns[0].cls.includes('btn-secondary'),
        true,
        `${name}: lone footer button is secondary`,
      );
      assert.equal(
        p.foot.btns[0].cls.includes('btn-primary'),
        false,
        `${name}: no lone primary CTA`,
      );
    } else {
      assert.equal(
        p.foot.btns.at(-1).cls.includes('btn-primary') ||
          p.foot.btns.at(-1).cls.includes('btn-danger'),
        true,
        `${name}: last footer button is the primary/destructive action`,
      );
      assert.equal(
        p.foot.btns[0].cls.includes('btn-secondary'),
        true,
        `${name}: first footer button is secondary`,
      );
    }
  }
  assert.deepEqual(
    ext.foot.btns.map((b) => b.t),
    ['Tutup', 'Periksa lagi'],
    'extension footer: Tutup then Periksa lagi',
  );
  assert.deepEqual(
    modal.foot.btns.map((b) => b.t),
    ['Batal', 'Simpan provider'],
    'provider modal footer: Batal then Simpan provider',
  );
  assert.deepEqual(
    clear.foot.btns.map((b) => b.cls.includes('btn-danger')),
    [false, true],
    'clear dialog footer: Batal then destructive confirm',
  );
  assert.deepEqual(
    modelAdd.foot.btns.map((b) => b.t),
    ['Batal', 'Simpan model'],
    'add-model popup footer: Batal then Simpan model',
  );
  assert.deepEqual(
    modelRemove.foot.btns.map((b) => b.cls.includes('btn-danger')),
    [false, true],
    'remove-model popup footer: Batal then destructive confirm',
  );
  assert.deepEqual(
    providerRemove.foot.btns.map((b) => b.cls.includes('btn-danger')),
    [false, true],
    'remove-provider popup footer: Batal then destructive confirm',
  );
  assert.deepEqual(
    providerRemove.foot.btns.map((b) => b.t),
    ['Batal', 'Hapus provider'],
    'remove-provider popup footer: Batal then Hapus provider',
  );
  assert.deepEqual(
    extOne.foot.btns.map((b) => b.t),
    ['Tutup'],
    'one-button popup footer carries only Tutup',
  );
  finishApp(app);
});

test('WCAG AA contrast on Graphite & Ember tokens in both themes', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const groups = await page.evaluate(() => {
    const read = (theme) => {
      document.documentElement.dataset.theme = theme;
      const s = getComputedStyle(document.documentElement);
      const get = (name) => s.getPropertyValue(name).trim();
      return {
        theme,
        pairs: [
          ['ink/card', get('--ink'), get('--card')],
          ['ink-2/card', get('--ink-2'), get('--card')],
          ['muted/card', get('--muted'), get('--card')],
          ['muted/bg', get('--muted'), get('--bg')],
          ['muted/raised', get('--muted'), get('--raised')],
          ['accent/card', get('--accent'), get('--card')],
          ['accent/bg', get('--accent'), get('--bg')],
          ['btn-fg/btn-bg', get('--btn-fg'), get('--btn-bg')],
          ['success/card', get('--success'), get('--card')],
          ['warning/card', get('--warning'), get('--card')],
          ['danger/card', get('--danger'), get('--card')],
          ['danger/raised', get('--danger'), get('--raised')],
          ['warning/raised', get('--warning'), get('--raised')],
          ['btn-danger', theme === 'light' ? '#ffffff' : '#171717', get('--danger')],
        ],
      };
    };
    const out = [read('dark'), read('light')];
    document.documentElement.dataset.theme = 'dark';
    return out;
  });
  for (const group of groups) {
    for (const [label, fg, bg] of group.pairs) {
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= 4.5, `${group.theme} ${label} contrast ${ratio.toFixed(2)} < 4.5`);
    }
  }
  finishApp(app);
});

test('fonts are local DM Sans and Lora, no external requests', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const fonts = await page.evaluate(async () => {
    await Promise.all([document.fonts.load('14px "DM Sans"'), document.fonts.load('20px "Lora"')]);
    return {
      dm: document.fonts.check('14px "DM Sans"'),
      lora: document.fonts.check('20px "Lora"'),
    };
  });
  assert.ok(fonts.dm && fonts.lora, `fonts not loaded: ${JSON.stringify(fonts)}`);
  assert.equal(app.errors.external.length, 0, 'no external requests');
  finishApp(app);
});

test('signal engine is on-demand: no rAF off Lives and no DOM growth under 10 Hz level events', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  // Correct frame count and no idle loop.
  await page.waitForTimeout(1200);
  const idle = await debug(page);
  assert.equal(idle.engine.rafRunning, false, 'idle Live does not run a decorative loop');
  // Offscreen gating: no frames on Keys; resume on Live with pending level.
  await openView(page, 'keys');
  const onKeys = await debug(page);
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.8 }));
  await page.waitForTimeout(260);
  const stillKeys = await debug(page);
  assert.equal(stillKeys.engine.rafRunning, false, 'signal engine has no loop on Keys');
  assert.equal(
    stillKeys.engine.frameCount,
    onKeys.engine.frameCount,
    'signal engine frames stop on Keys',
  );
  await page.evaluate(() => window.__SELA_APP__.switchView('live'));
  // A level emitted while the view is off-screen is dropped by the engine, so
  // emit a fresh one after returning to Live: its smoothed bars must drive
  // the rAF settling loop, and an assertive check (no swallowed timeout) proves
  // the loop really resumes instead of passing vacuously.
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.8 }));
  await page.waitForFunction(
    (n) => window.__SELA_APP__.getDebug().engine.frameCount > n,
    stillKeys.engine.frameCount,
    { timeout: 1500 },
  );
  let d = await debug(page);
  assert.ok(d.engine.frameCount > stillKeys.engine.frameCount, 'meter smoothing resumes on Live');
  // The frame can land after the settle goal has decayed: the loop may have
  // already stopped, so only the frame progress is asserted here.
  assert.ok(
    d.engine.rafRunning || d.engine.frameCount > stillKeys.engine.frameCount,
    'signal engine runs its settling loop on Live after a fresh level',
  );
  // Smoothing decays exponentially (~1.5s from level 0.8 to rest): wait on the
  // condition rather than a fixed sleep so the stop is real.
  await page.waitForFunction(() => !window.__SELA_APP__.getDebug().engine.rafRunning, null, {
    timeout: 4000,
  });
  d = await debug(page);
  assert.equal(d.engine.rafRunning, false, 'idle Live does not run after settling');
  // Performance smoke: 12 level events at 10 Hz add no DOM nodes and no long task.
  await dismissAll(page);
  const perfBefore = await page.evaluate(() => {
    window.__longTasks.length = 0;
    return { nodes: document.querySelectorAll('*').length };
  });
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      window.__mock.emit({ type: 'level', level: 0.25 + (i % 5) * 0.12 });
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await page.waitForTimeout(160);
  const perfAfter = await page.evaluate(() => ({
    nodes: document.querySelectorAll('*').length,
    traceRects: document.querySelectorAll('#signal-trace rect, #signal-trace line').length,
    longTasks: window.__longTasks.slice(),
  }));
  assert.equal(
    perfAfter.nodes,
    perfBefore.nodes,
    'canvas engine adds no DOM nodes during audio updates',
  );
  assert.equal(perfAfter.traceRects, 0, 'trace draws on canvas, not with SVG nodes');
  assert.ok(
    perfAfter.longTasks.every((x) => x < 120),
    `long tasks during audio updates: ${perfAfter.longTasks.join(', ')}`,
  );
  finishApp(app);
});

test('main scroll container uses an autohide overlay scrollbar with no gutter', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings', 360);
  const layout = await page.evaluate(() => {
    const m = document.querySelector('#main');
    const view = document.querySelector('.view.is-active');
    return {
      gutter: m.offsetWidth - m.clientWidth - parseFloat(getComputedStyle(m).borderRightWidth),
      viewW: Math.round(view.getBoundingClientRect().width),
      visible: document.querySelector('.scroll-veil').classList.contains('is-visible'),
      scrollbarWidth: getComputedStyle(document.documentElement).getPropertyValue(
        'scrollbar-width',
      ),
    };
  });
  assert.equal(layout.gutter, 0, 'main reserves no scrollbar gutter');
  assert.equal(layout.scrollbarWidth, 'none', 'native scrollbars removed via scrollbar-width');
  assert.equal(layout.visible, false, 'veil hidden when idle');
  await page.evaluate(() => {
    document.querySelector('#main').scrollTop = 240;
  });
  await page.waitForTimeout(150);
  const shown = await page.evaluate(() => {
    const m = document.querySelector('#main');
    const view = document.querySelector('.view.is-active');
    const v = document.querySelector('.scroll-veil');
    const vr = v.getBoundingClientRect();
    const mr = m.getBoundingClientRect();
    return {
      visible: v.classList.contains('is-visible'),
      viewW: Math.round(view.getBoundingClientRect().width),
      w: Math.round(vr.width),
      h: Math.round(vr.height),
      inside:
        vr.left >= mr.left &&
        vr.right <= mr.right + 1 &&
        vr.top >= mr.top &&
        vr.bottom <= mr.bottom + 1,
    };
  });
  assert.equal(shown.visible, true, 'scrolling reveals the overlay thumb');
  assert.equal(shown.viewW, layout.viewW, 'overlay thumb never changes the view width');
  assert.ok(
    shown.w === 6 && shown.h >= 28 && shown.inside,
    `overlay thumb stays inside main: ${JSON.stringify(shown)}`,
  );
  await page.waitForFunction(
    () => !document.querySelector('.scroll-veil').classList.contains('is-visible'),
    null,
    { timeout: 3000 },
  );
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('.scroll-veil').classList.contains('is-visible'),
    ),
    false,
    'overlay thumb hides again after the idle window',
  );
  await page.evaluate(() => {
    document.querySelector('#main').scrollTop = 0;
  });
  finishApp(app);
});

test('screenshot inventory: every UI shot has a dark/light pair, valid name and no legacy files', async () => {
  assert.ok(fs.existsSync(UI_SHOTS_DIR), 'screenshots/ui exists');
  const files = fs
    .readdirSync(UI_SHOTS_DIR)
    .filter((x) => x.endsWith('.png'))
    .sort();
  assert.ok(files.length > 0, 'screenshots/ui holds screenshots');
  for (const file of files) {
    assert.match(
      file,
      SHOT_PATTERN,
      `screenshot name follows screenshot-desktop-<section>-<theme>.png: ${file}`,
    );
    assert.doesNotMatch(file, /^bukti-|-\d+\.\d+\.\d+-/, `no legacy/versioned name: ${file}`);
  }
  const themes = new Map();
  for (const file of files) {
    const m = file.match(/^(.*)-(dark|light)\.png$/);
    assert.ok(m, `file has theme suffix: ${file}`);
    if (!themes.has(m[1])) themes.set(m[1], new Set());
    themes.get(m[1]).add(m[2]);
  }
  for (const [slug, set] of themes) {
    assert.deepEqual(
      [...set].sort(),
      ['dark', 'light'],
      `slug ${slug} has both dark and light screenshots`,
    );
  }
  // Explicit slug set: a dropped or renamed screenshot must fail the inventory
  // (not just "some files exist"); screenshots/ui is produced by test:desktop.
  const EXPECTED_SLUGS = [
    'command-palette',
    'data-clear-dialog',
    'data-empty',
    'data-export-menu',
    'data-history',
    'data-history-extra',
    'data-usage',
    'extension-sheet-installed',
    'extension-sheet-missing',
    'live-active',
    'live-banner-error',
    'live-banner-quota',
    'live-empty-idle',
    'live-open-menu',
    'metrics-latency-fullscreen',
    'metrics-latency-fullscreen-zoom',
    'metrics-router-fullscreen',
    'metrics-router-fullscreen-zoom',
    'metrics-table',
    'metrics-top',
    'models-ai',
    'models-stt',
    'onboarding-custom-ai',
    'onboarding-custom-stt',
    'onboarding-deepseek',
    'onboarding-google',
    'onboarding-pick',
    'providers-add-model',
    'providers-detail-custom',
    'providers-detail-google',
    'providers-grid',
    'providers-manage-models',
    'providers-modal-ai',
    'providers-modal-key',
    'providers-modal-stt',
    'providers-provider-menu',
    'settings-about',
    'settings-bottom',
    'settings-language-en',
    'settings-top',
    'sidebar-closed',
    'toast-error',
    'toast-ok',
  ];
  const slugs = new Set([...themes.keys()].map((k) => k.replace(/^screenshot-desktop-/, '')));
  const missing = EXPECTED_SLUGS.filter((slug) => !slugs.has(slug));
  assert.deepEqual(missing, [], `expected screenshot slugs missing: ${missing.join(', ')}`);

  // Coverage of every section is asserted by sheets.mjs at the end of the full
  // run: quality.test.mjs can execute before later suites write their shots.
  const rootPngs = fs.readdirSync(ROOT_DIR).filter((x) => x.endsWith('.png'));
  assert.deepEqual(rootPngs, [], 'legacy screenshots removed from repo root');
  const sheetsDir = path.join(ROOT_DIR, 'screenshots', 'sheets');
  assert.ok(fs.existsSync(sheetsDir), 'screenshots/sheets exists (committed contact sheets)');
  assert.ok(fs.readdirSync(sheetsDir).length > 0, 'screenshots/sheets is not empty');
  for (const file of fs.readdirSync(sheetsDir)) {
    assert.match(
      file,
      /^screenshot-desktop-sheet-\d+-(dark|light)(-overlays)?\.png$/,
      `sheet name convention: ${file}`,
    );
  }
});
