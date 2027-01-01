// Settings: theme radios (covered in shell), motion, language segmented
// control and auto-detect, toggles, index, copy rows, reset stats, about grid
// and settings persistence failure rollback.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  seedReady,
  openView,
  dismissToasts,
  shotPair,
  auditIcons,
} from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

test('settings layout: index anchors, theme choices, toggles, about grid and versions', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings');
  assert.equal(await page.locator('#view-settings').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('#topbar-title').innerText(), 'Preferensi');
  assert.deepEqual(await page.locator('.settings-index a').allInnerTexts(), [
    'Tampilan',
    'Aplikasi',
    'Penghubung',
    'Tentang',
  ]);
  assert.equal(
    await page.locator('.settings-index a.is-active').getAttribute('href'),
    '#set-appearance',
  );
  await auditIcons(page, 'settings');
  await page.evaluate(() => {
    const m = document.querySelector('#main');
    if (m) m.scrollTop = 0;
  });
  await page.waitForTimeout(220);
  await shotPair(page, 'settings-top');
  // Index anchors scroll to their section and mark aria-current.
  await page.click('.settings-index a[href="#set-about"]');
  await page.waitForTimeout(420);
  assert.equal(
    await page.locator('.settings-index a[href="#set-about"]').getAttribute('aria-current'),
    'true',
  );
  assert.equal(
    await page.locator('.settings-index a[href="#set-appearance"]').getAttribute('aria-current'),
    null,
  );
  assert.equal(
    await page
      .locator('.settings-index a[href="#set-about"]')
      .evaluate((el) => el.classList.contains('is-active')),
    true,
  );
  assert.match(
    await page.locator('#set-about .settings-storage-row').innerText(),
    /Database\s*SQLite$/,
    'Database row reads Database SQLite',
  );
  assert.equal(
    await page.locator('#set-about .about-grid > div').count(),
    5,
    'Database sits as a fifth cell in the About grid',
  );
  assert.equal(await page.locator('#settings-version').innerText(), '0.0.2');
  assert.equal(await page.locator('#settings-ext-version').innerText(), '0.0.2');
  await shotPair(page, 'settings-about');
  await page.click('.settings-index a[href="#set-bridge"]');
  await page.waitForTimeout(420);
  assert.equal(
    await page.locator('#set-bridge [data-open-url]').count(),
    0,
    'no external links in bridge settings',
  );
  assert.equal(
    await page.locator('#set-bridge #btn-reset-stats').count(),
    1,
    'Reset statistics stays in bridge settings',
  );
  assert.equal(
    await page.locator('#set-bridge #data-clear').count(),
    1,
    'Clear data stays in bridge settings',
  );
  await page.evaluate(() => {
    const m = document.querySelector('#main');
    m.scrollTop = m.scrollHeight;
  });
  await page.waitForTimeout(220);
  await shotPair(page, 'settings-bottom');
  // Toggles persist through save_settings_cmd.
  for (const key of ['notifications', 'autostart', 'minimize_to_tray']) {
    const before = await page.evaluate((k) => window.__mock.state.settings[k], key);
    await page.click(`[data-setting-toggle="${key}"]`);
    await page.waitForFunction(({ k, v }) => window.__mock.state.settings[k] === v, {
      k: key,
      v: !before,
    });
    await page.waitForTimeout(120);
    assert.equal(
      await page.locator(`[data-setting-toggle="${key}"]`).getAttribute('aria-checked'),
      String(!before),
    );
  }
  const saves = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'save_settings_cmd').map((c) => c[1].settings),
  );
  assert.ok(
    saves.some((s) => s.notifications === false),
    'notifications toggle saved',
  );
  assert.ok(
    saves.some((s) => s.autostart === true),
    'autostart toggle saved',
  );
  assert.ok(
    saves.some((s) => s.minimize_to_tray === false),
    'minimize_to_tray toggle saved',
  );
  await dismissToasts(page);
  finishApp(app);
});

test('motion segmented control switches full/reduced and persists', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings');
  assert.equal(
    await page.locator('[data-motion-choice="full"]').getAttribute('aria-pressed'),
    'true',
    'motion segmented exposes aria-pressed',
  );
  await page.click('[data-motion-choice="reduced"]');
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'reduced');
  assert.equal(
    await page.locator('[data-motion-choice="reduced"]').getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    await page.locator('[data-motion-choice="full"]').getAttribute('aria-pressed'),
    'false',
  );
  assert.equal(await page.evaluate(() => window.__mock.state.settings.motion), 'reduced');
  const sidebarDuration = await page.evaluate(() => {
    const raw = getComputedStyle(document.querySelector('.shell'))
      .transitionDuration.split(',')[0]
      .trim();
    const value = parseFloat(raw);
    return raw.endsWith('ms') ? value : value * 1000;
  });
  assert.ok(sidebarDuration < 1, `reduced motion sidebar transition ${sidebarDuration}ms`);
  await page.click('[data-motion-choice="full"]');
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'full');
  assert.equal(await page.evaluate(() => window.__mock.state.settings.motion), 'full');
  const fullDuration = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector('.shell')).transitionDuration.split(',')[0]),
  );
  assert.ok(fullDuration > 0.05, 'full motion restores sidebar transition');
  finishApp(app);
});

test('reduced motion: meter updates without animation frames, full motion resumes smoothing', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings');
  await page.click('[data-motion-choice="reduced"]');
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'reduced');
  await openView(page, 'live');
  const d = await page.evaluate(() => window.__SELA_APP__.getDebug());
  assert.equal(d.engine.reduced, true);
  assert.equal(d.engine.rafRunning, false);
  const frames = d.engine.frameCount;
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.8 }));
  await page.waitForTimeout(100);
  const readBars = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('#level-bars span')).map((el) =>
        el.style.getPropertyValue('--b'),
      ),
    );
  const bars = await readBars();
  assert.ok(Math.max(...bars.map(Number)) > 0.1, 'reduced mode still reflects real level');
  await page.waitForTimeout(300);
  assert.deepEqual(await readBars(), bars, 'reduced motion freezes meter between events');
  assert.equal(
    (await page.evaluate(() => window.__SELA_APP__.getDebug())).engine.frameCount,
    frames,
    'no animation frames in reduced motion',
  );
  await openView(page, 'settings');
  await page.click('[data-motion-choice="full"]');
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'full');
  await openView(page, 'live');
  assert.equal((await page.evaluate(() => window.__SELA_APP__.getDebug())).engine.reduced, false);
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.8 }));
  await page.waitForTimeout(90);
  const after = await page.evaluate(() => window.__SELA_APP__.getDebug());
  assert.ok(after.engine.frameCount > frames, 'full motion resumes level smoothing');
  assert.ok(after.engine.rafRunning, 'rAF runs while meter is settling');
  finishApp(app);
});

test('icon motion: press articulation, ripple, cleanup and reduced-motion suppression', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const iconState = (sel) =>
    page.evaluate((s) => {
      const host = document.querySelector(s);
      const use = host && host.querySelector('svg.icon use');
      const cs = use ? getComputedStyle(use) : null;
      const r = host ? host.getBoundingClientRect() : null;
      return {
        href: use ? use.getAttribute('href') : null,
        kind: use ? use.getAttribute('data-icon') : null,
        anim: cs ? cs.animationName : 'none',
        time: cs ? parseFloat(cs.animationDuration) : 0,
        tap: host ? host.hasAttribute('data-tap') : false,
        ripple: host ? getComputedStyle(host, '::before').animationName : 'none',
        box: r
          ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
          : null,
      };
    }, sel);
  await openView(page, 'live');
  // Theme toggle flips and cleans up.
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.click('#btn-theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.waitForTimeout(70);
  assert.equal((await iconState('#btn-theme')).kind, 'flip', 'theme button flips on state change');
  await page.waitForFunction(() => !document.querySelector('#btn-theme use[data-icon]'), null, {
    timeout: 3000,
  });
  assert.equal((await iconState('#btn-theme')).kind, null, 'icon animation flag cleans itself up');
  await page.click('#btn-theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.waitForTimeout(520);
  // Palette button articulates the same Lucide glyph with a clipped ripple.
  const searchBefore = await iconState('#btn-palette');
  await page.click('#btn-palette');
  await page.waitForFunction(() => document.querySelector('#palette-root').hidden === false);
  await page.waitForTimeout(60);
  const mid = await iconState('#btn-palette');
  assert.equal(mid.href, '#i-search', 'press never swaps the glyph');
  assert.equal(mid.kind, 'tap');
  assert.equal(mid.anim, 'icon-tap', 'search icon uses icon-tap articulation');
  assert.equal(mid.ripple, 'sela-ripple', 'press leaves a clipped ripple');
  assert.equal(mid.tap, true);
  assert.ok(mid.time >= 0.38 && mid.time <= 0.52, `press time ~0.44s, got ${mid.time}`);
  assert.deepEqual(mid.box, searchBefore.box, 'press motions never shift the button box');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#palette-root').hidden === true);
  await page.waitForTimeout(620);
  const settled = await iconState('#btn-palette');
  assert.equal(settled.kind, null, 'icon data-icon cleaned after settle');
  assert.equal(settled.tap, false, 'data-tap cleaned after settle');
  // Settings gear articulates its inner pivot when pressed.
  await page
    .locator('.nav-item[data-view="settings"]')
    .dispatchEvent('pointerdown', { button: 0, isPrimary: true });
  const gear = await page.evaluate(() =>
    document
      .querySelector('.nav-item[data-view="settings"] svg.icon use')
      .getAttribute('data-icon'),
  );
  assert.equal(gear, 'gear', 'settings gear articulates its pivot');
  await page.waitForTimeout(720);
  await openView(page, 'settings');
  // Reduced motion suppresses press marks, ripples and icon articulation.
  await page.click('[data-motion-choice="reduced"]');
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'reduced');
  await page.waitForTimeout(120);
  await page.click('#btn-palette');
  await page.waitForFunction(() => document.querySelector('#palette-root').hidden === false);
  const reduced = await iconState('#btn-palette');
  assert.equal(reduced.tap, false, 'reduced motion skips press flags');
  assert.equal(reduced.kind, null, 'reduced motion skips icon articulation');
  assert.equal(reduced.ripple, 'none', 'reduced motion has no ripple');
  await page.keyboard.press('Escape');
  finishApp(app);
});

test('interface language: manual switch, saved preference, attributes, palette and native language', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings');
  assert.equal(await page.locator('html').getAttribute('lang'), 'id');
  await page.click('[data-language-choice="en"]');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#topbar-title').innerText(), 'Preferences');
  assert.equal(await page.locator('#settings-title').innerText(), 'Settings');
  assert.equal(
    await page.locator('[data-language-choice="en"]').getAttribute('aria-pressed'),
    'true',
  );
  assert.match(
    await page.locator('[data-language-choice="en"]').getAttribute('class'),
    /is-active/,
  );
  assert.equal(await page.locator('#btn-sidebar').getAttribute('aria-label'), 'Hide sidebar');
  assert.equal(
    await page.locator('.nav-item[data-view="keys"] .nav-label').innerText(),
    'Provider',
  );
  assert.match(
    await page.locator('#view-settings .view-lede').innerText(),
    /appearance|window|device/i,
  );
  await dismissToasts(page);
  await shotPair(page, 'settings-language-en');
  const native = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'set_native_language').map((c) => c[1].language),
  );
  assert.ok(native.includes('en'), `native tray language follows UI: ${native.join(',')}`);
  await openView(page, 'keys', 260);
  assert.equal(await page.locator('#providers-ai-group h3').innerText(), 'AI provider');
  assert.equal(
    await page.locator('#providers-ai-group [data-add-provider-role="ai"]').innerText(),
    'Add AI provider',
  );
  await auditIcons(page, 'keys-en');
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#palette-input').getAttribute('placeholder'), 'Search commands');
  await page.keyboard.type('keys');
  await page.waitForTimeout(100);
  const palette = await page.locator('.palette-item').allInnerTexts();
  assert.ok(
    palette.some((x) => /Open Providers/.test(x)),
    `English palette: ${palette.join(' | ')}`,
  );
  await page.keyboard.press('Escape');
  await openView(page, 'settings', 260);
  await page.click('[data-language-choice="id"]');
  await page.waitForFunction(() => document.documentElement.lang === 'id');
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('#btn-sidebar').getAttribute('aria-label'),
    'Sembunyikan sidebar',
  );
  assert.equal(
    await page.locator('.nav-item[data-view="keys"] .nav-label').innerText(),
    'Provider',
  );
  const saved = await page.evaluate(() =>
    window.__mock.calls
      .filter((c) => c[0] === 'save_settings_cmd')
      .map((c) => c[1].settings.ui_language),
  );
  assert.ok(saved.includes('en') && saved.includes('id'), 'manual UI language saved');
  // "Ikuti sistem" returns to the locale-driven language.
  await page.click('[data-language-choice="system"]');
  await page.waitForFunction(() => window.__mock.state.settings.ui_language === 'system');
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('html').getAttribute('lang'),
    'id',
    'system preference resolves to id-ID in this context',
  );
  finishApp(app);
});

test('system locale en-US boots in English and static dictionary is complete', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.match(await page.locator('#onboard-title').innerText(), /Bring the same language/);
  assert.equal(await page.locator('#btn-sidebar').getAttribute('aria-label'), 'Hide sidebar');
  assert.match(await page.locator('#onboard-keys').getAttribute('placeholder'), /Paste API key/);
  const missing = await page.evaluate(() =>
    window.SelaI18n.missing().filter(
      (text) =>
        !['Sela — Signal Desk', '00:00:00', '127.0.0.1:43127', '/ 0'].includes(text) &&
        !/^v?\d+\.\d+\.\d+$/.test(text),
    ),
  );
  assert.deepEqual(missing, [], `untranslated desktop static strings: ${missing.join(' | ')}`);
  assert.equal(
    await page.evaluate(() => window.SelaI18n.t('Speech-to-Text')),
    'Speech-to-Text',
    'Speech-to-Text keeps its spelling in English',
  );
  const dynamic = await page.evaluate(() => ({
    late: window.SelaI18n.t('Dilewati saat ramai'),
    aborted: window.SelaI18n.t('Dibatalkan'),
    noLang: window.SelaI18n.t('Bahasa host belum diketahui'),
    exportWrite: window.SelaI18n.t(
      'Berkas ekspor tidak dapat ditulis. Periksa ruang disk dan izin folder.',
    ),
  }));
  assert.deepEqual(dynamic, {
    late: 'Skipped while busy',
    aborted: 'Cancelled',
    noLang: 'Host language unknown',
    exportWrite: 'The export file could not be written. Check disk space and folder permissions.',
  });
  finishApp(app);
});

test('settings rows copy bridge values, reset stats clears the engine trace and errors roll back', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.5 }));
  // A translated/composed event records a trace tick (a level alone never does),
  // so the reset assertion below is not vacuous.
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'composed',
      id: 'd1',
      text: 'Halo',
      lang: 'id',
      reason: null,
    }),
  );
  await page.waitForTimeout(120);
  const before = await page.evaluate(() => window.__SELA_APP__.getDebug());
  assert.ok(before.engine.traceTicks > 0, 'a translation records a trace tick');
  await openView(page, 'settings', 300);
  // Copy WebSocket and Origin rows.
  await page.locator('#set-bridge .copy-btn').nth(0).click();
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate(() => window.__mock.copied.at(-1)), 'ws://127.0.0.1:43127/sela');
  await page.locator('#set-bridge .copy-btn').nth(1).click();
  await page.waitForTimeout(80);
  assert.equal(
    await page.evaluate(() => window.__mock.copied.at(-1)),
    'chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb',
  );
  // Reset statistics invokes reset_stats and zeroes the signal trace.
  await page.click('#btn-reset-stats');
  await page.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'reset_stats'));
  await page.waitForTimeout(140);
  const d = await page.evaluate(() => window.__SELA_APP__.getDebug());
  assert.equal(d.engine.traceTicks, 0, 'reset clears the trace');
  await dismissToasts(page);
  // A failing save rolls the setting back and shows a localized toast.
  await page.evaluate(async () => {
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'save_settings_cmd') throw 'SETTINGS_WRITE';
      return original(cmd, args);
    };
    document.querySelector('[data-setting-toggle="notifications"]').click();
    await new Promise((r) => setTimeout(r, 180));
    window.__TAURI__.core.invoke = original;
  });
  await page.waitForTimeout(120);
  assert.equal(
    await page.evaluate(() => window.__SELA_APP__.state.settings.notifications),
    true,
    'failed save rolls the toggle back',
  );
  const toast = await page.locator('.toast').last().innerText();
  assert.match(toast, /Berkas pengaturan tidak dapat ditulis/);
  assert.ok(!toast.includes('SETTINGS_WRITE'), 'raw error code never reaches a toast');
  await dismissToasts(page);
  finishApp(app);
});

test('settings toggles persist through save_settings_cmd and roll back on failure', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings', 340);
  const saved = () =>
    page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'save_settings_cmd'));
  for (const key of ['notifications', 'autostart', 'minimize_to_tray']) {
    const before = await page
      .locator(`[data-setting-toggle="${key}"]`)
      .getAttribute('aria-checked');
    const count = (await saved()).length;
    await page.click(`[data-setting-toggle="${key}"]`);
    await page.waitForFunction(
      ({ k, b }) =>
        document.querySelector(`[data-setting-toggle="${k}"]`).getAttribute('aria-checked') !== b,
      { k: key, b: before },
    );
    const calls = await saved();
    assert.ok(calls.length > count, `${key}: toggle triggers save_settings_cmd`);
    const last = calls.at(-1)[1].settings;
    assert.equal(typeof last[key], 'boolean', `${key}: saved as boolean`);
    assert.equal(last[key], before !== 'true', `${key}: saved value equals the new state`);
  }
  finishApp(app);
});

test('settings index anchors keep aria-current on the active section while scrolling', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings', 340);
  const links = page.locator('.settings-index a');
  const hrefs = await links.evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  assert.deepEqual(hrefs, ['#set-appearance', '#set-app', '#set-bridge', '#set-about']);
  for (const href of hrefs) {
    await page.click(`.settings-index a[href="${href}"]`);
    await page.waitForTimeout(360);
    assert.equal(
      await page.locator(`.settings-index a[href="${href}"]`).getAttribute('aria-current'),
      'true',
      `${href} marked current`,
    );
    const others = await page
      .locator('.settings-index a[aria-current="true"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    assert.deepEqual(others, [href], `only ${href} is current`);
  }
  finishApp(app);
});
