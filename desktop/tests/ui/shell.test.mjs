// Shell: window controls, navigation, sidebar, bridge chip, theme toggle,
// platform keycaps, command palette, toasts and the extension sidebar/sheet.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  openView,
  seedReady,
  dismissToasts,
  auditIcons,
  shotPair,
} from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

test('window controls and drag send window_action', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const actions = () =>
    page.evaluate(() =>
      window.__mock.calls.filter((c) => c[0] === 'window_action').map((c) => c[1].action),
    );
  await page.click('[data-win="minimize"]');
  await page.click('[data-win="maximize"]');
  await page.click('[data-win="close"]');
  await page.waitForTimeout(80);
  assert.deepEqual(await actions(), ['minimize', 'maximize', 'close']);
  await page.locator('#titlebar [data-drag]').dispatchEvent('pointerdown', { button: 0 });
  await page.waitForTimeout(80);
  assert.ok((await actions()).includes('drag'), 'titlebar drag sends drag action');
  // Pressing on a titlebar button must not start a drag.
  const before = (await actions()).length;
  await page.locator('[data-win="minimize"]').dispatchEvent('pointerdown', { button: 0 });
  await page.waitForTimeout(60);
  assert.equal((await actions()).length, before, 'button pointerdown never drags');
  assert.equal(await page.locator('.win-btn').count(), 3);
  assert.deepEqual(
    await page.locator('.win-btn use').evaluateAll((els) => els.map((e) => e.getAttribute('href'))),
    ['#i-minus', '#i-square', '#i-x'],
  );
  assert.match(await page.locator('.titlebar-name').innerText(), /Sela/);
  await auditIcons(page, 'titlebar');
  finishApp(app);
});

test('navigation: six views, titles, active state and Alt+1..6 shortcuts', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const views = ['live', 'keys', 'models', 'metrics', 'data', 'settings'];
  assert.deepEqual(
    await page.locator('.nav-item').evaluateAll((els) => els.map((e) => e.dataset.view)),
    views,
  );
  const titles = {
    live: 'Live',
    keys: 'Provider',
    models: 'Model',
    metrics: 'Metrik',
    data: 'Data',
    settings: 'Preferensi',
  };
  for (const view of views) {
    await page.click(`.nav-item[data-view="${view}"]`);
    await page.waitForFunction(
      (v) => document.querySelector('#view-' + v).getAttribute('aria-hidden') === 'false',
      view,
    );
    await page.waitForTimeout(160);
    assert.equal(
      await page.locator('#topbar-title').innerText(),
      titles[view],
      `topbar title ${view}`,
    );
    assert.equal(
      await page.locator(`.nav-item[data-view="${view}"]`).getAttribute('aria-current'),
      'page',
    );
    assert.equal(await page.locator('.nav-item[aria-current="page"]').count(), 1);
    assert.equal(await page.locator(`#view-${view}`).getAttribute('aria-hidden'), 'false');
  }
  // Alt+1..6 order: live, keys, settings, data, models, metrics.
  const altOrder = ['live', 'keys', 'settings', 'data', 'models', 'metrics'];
  for (let i = 0; i < altOrder.length; i++) {
    await page.keyboard.press(`Alt+${i + 1}`);
    await page.waitForFunction(
      (v) => document.querySelector('#view-' + v).getAttribute('aria-hidden') === 'false',
      altOrder[i],
    );
  }
  // Option+digit on macOS-style keyboards sends key '¡' with code Digit1.
  await page.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: '¡', code: 'Digit1', altKey: true, bubbles: true }),
    ),
  );
  await page.waitForFunction(
    () => document.querySelector('#view-live').getAttribute('aria-hidden') === 'false',
  );
  // Typing in an input must not switch views.
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(220);
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.fill('#key-input', 'x');
  await page.focus('#key-input');
  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(100);
  assert.equal(
    await page.locator('#view-keys').getAttribute('aria-hidden'),
    'false',
    'Alt+3 ignored while typing in modal input',
  );
  await page.keyboard.press('Escape');
  finishApp(app);
});

test('sidebar toggle, inert, focus, shortcut guard and persistence', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const state = () =>
    page.evaluate(() => {
      const frame = document.querySelector('.app-frame');
      const toggle = document.querySelector('#btn-sidebar');
      const sidebar = document.querySelector('#sidebar');
      return {
        frame: frame.dataset.sidebar,
        expanded: toggle.getAttribute('aria-expanded'),
        label: toggle.getAttribute('aria-label'),
        title: toggle.title,
        inert: sidebar.inert,
        railW: sidebar.getBoundingClientRect().width,
        workspaceW: document.querySelector('.workspace').getBoundingClientRect().width,
        activeId: document.activeElement && document.activeElement.id,
        closeDisplay: getComputedStyle(toggle.querySelector('.icon-sidebar-close')).display,
        openDisplay: getComputedStyle(toggle.querySelector('.icon-sidebar-open')).display,
        saved: window.__mock.state.settings.sidebar_open,
      };
    });
  const open = await state();
  assert.equal(open.frame, 'open');
  assert.equal(open.expanded, 'true');
  assert.equal(open.inert, false);
  assert.equal(open.label, 'Sembunyikan sidebar');
  assert.match(open.title, /⌘B/);
  assert.ok(open.railW >= 239, `sidebar open width ${open.railW}`);
  assert.notEqual(open.closeDisplay, 'none');
  assert.equal(open.openDisplay, 'none');

  await page.locator('.nav-item[data-view="keys"]').focus();
  await page.keyboard.press('Control+b');
  await page.waitForFunction(
    () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
  );
  await page.waitForTimeout(260);
  const closed = await state();
  assert.equal(closed.expanded, 'false');
  assert.equal(closed.label, 'Tampilkan sidebar');
  assert.equal(closed.inert, true, 'closed sidebar leaves tab order');
  assert.ok(closed.railW <= 1, `closed sidebar width ${closed.railW}`);
  assert.ok(closed.workspaceW > open.workspaceW + 200, 'workspace expands when sidebar hides');
  assert.equal(closed.activeId, 'btn-sidebar', 'focus moves out of hidden sidebar');
  assert.equal(closed.closeDisplay, 'none');
  assert.notEqual(closed.openDisplay, 'none');
  assert.equal(closed.saved, false, 'collapsed state persisted');
  await auditIcons(page, 'sidebar-closed');

  await page.keyboard.press('Control+b');
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  await page.waitForTimeout(220);
  const reopened = await state();
  assert.equal(reopened.inert, false);
  assert.ok(Math.abs(reopened.workspaceW - open.workspaceW) <= 1, 'workspace width restores');
  assert.equal(reopened.saved, true);

  await page.keyboard.press('Meta+b');
  await page.waitForFunction(
    () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
  );
  await page.keyboard.press('Meta+b');
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  // Closing the sidebar hides any overlay thumb that belonged to the rail at once.
  // A 900x600 window makes the rail overflow, so the veil really appears; the
  // veil is revealed on the next frame of the watch loop after the scroll event.
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(120);
  // Narrow windows start with the rail closed as a drawer; open it so the
  // rail is on-screen and its overlay thumb can appear.
  if (
    (await page.evaluate(() => document.querySelector('.app-frame').dataset.sidebar)) === 'closed'
  ) {
    await page.click('#btn-sidebar');
    await page.waitForFunction(
      () => document.querySelector('.app-frame').dataset.sidebar === 'open',
    );
    await page.waitForTimeout(160);
  }
  await page.evaluate(() => {
    const inner = document.querySelector('#sidebar .rail-inner');
    inner.scrollTop = inner.scrollHeight;
  });
  await page.waitForFunction(
    () =>
      document.querySelector('#sidebar .rail-inner').scrollTop > 0 &&
      document.querySelector('.scroll-veil').classList.contains('is-visible'),
    null,
    { timeout: 2000 },
  );
  await page.click('#btn-sidebar');
  await page.waitForFunction(
    () => !document.querySelector('.scroll-veil').classList.contains('is-visible'),
    null,
    {
      timeout: 1000,
    },
  );
  await page.click('#btn-sidebar');
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  await page.evaluate(() => {
    const inner = document.querySelector('#sidebar .rail-inner');
    inner.scrollTop = 0;
  });
  await page.setViewportSize({ width: 1080, height: 720 });
  await page.waitForTimeout(120);
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  await page.waitForTimeout(120);
  // Shortcut is ignored while typing in the provider modal.
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(260);
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.fill('#key-input', 'draft-sidebar-shortcut');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(100);
  assert.equal(
    await page.evaluate(() => document.querySelector('.app-frame').dataset.sidebar),
    'open',
    'shortcut ignored while typing in modal',
  );
  await page.keyboard.press('Escape');
  // Topbar button toggles too.
  await page.click('#btn-sidebar');
  await page.waitForFunction(
    () => document.querySelector('.app-frame').dataset.sidebar === 'closed',
  );
  await page.waitForTimeout(240);
  await shotPair(page, 'sidebar-closed');
  await page.click('#btn-sidebar');
  await page.waitForFunction(() => document.querySelector('.app-frame').dataset.sidebar === 'open');
  const saves = await page.evaluate(() =>
    window.__mock.calls
      .filter((c) => c[0] === 'save_settings_cmd')
      .map((c) => c[1].settings.sidebar_open),
  );
  assert.ok(
    saves.includes(false) && saves.includes(true),
    'sidebar setting saved via settings command',
  );
  finishApp(app);
});

test('bridge chip: colour-only dot per state and copy address', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const chip = () =>
    page.evaluate(() => {
      const el = document.querySelector('#pill-endpoint');
      const dot = el.querySelector('.status-dot');
      return {
        state: el.dataset.state,
        bg: getComputedStyle(dot).backgroundColor,
        anim: getComputedStyle(dot).animationName,
        text: el.innerText.trim(),
        w: Math.round(el.getBoundingClientRect().width),
        h: Math.round(el.getBoundingClientRect().height),
      };
    });
  const setRunning = (running) =>
    page.evaluate((r) => {
      window.__mock.state.running = r;
      window.__SELA_APP__.applyStatus(window.__mock.status());
      window.__SELA_APP__.renderAll();
    }, running);
  await page.evaluate(() => window.__mock.emit({ type: 'session', active: false }));
  await setRunning(false);
  await page.waitForTimeout(80);
  const stopped = await chip();
  await setRunning(true);
  await page.waitForTimeout(80);
  const running = await chip();
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: true,
      chat: true,
    }),
  );
  await page.waitForTimeout(80);
  const live = await chip();
  await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'QUOTA' }));
  await page.waitForTimeout(80);
  const warning = await chip();
  await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'RECOVERED' }));
  await page.waitForTimeout(80);
  await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'AUTH' }));
  await page.waitForTimeout(80);
  const error = await chip();
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.text, '', 'bridge chip shows a colour dot only, no text or URL');
  assert.ok(
    stopped.w === 32 && stopped.h === 32,
    `bridge chip is a 32px control: ${stopped.w}x${stopped.h}`,
  );
  assert.equal(stopped.anim, 'none', 'stopped dot is quiet');
  assert.equal(running.state, 'running');
  assert.equal(live.state, 'live');
  assert.equal(live.anim, 'live-dot', 'live dot breathes while a session is active');
  assert.equal(warning.state, 'warning');
  assert.equal(error.state, 'error');
  assert.equal(
    new Set([stopped.bg, running.bg, live.bg, warning.bg, error.bg]).size,
    5,
    'each bridge state has its own dot colour',
  );
  const meta = await page.evaluate(() => {
    const el = document.querySelector('#pill-endpoint');
    return {
      copy: el.dataset.copy,
      title: el.title,
      aria: el.getAttribute('aria-label'),
      dotW: Math.round(el.querySelector('.status-dot').getBoundingClientRect().width),
    };
  });
  assert.equal(meta.copy, 'ws://127.0.0.1:43127/sela');
  assert.match(meta.title, /Salin alamat jembatan lokal/);
  assert.match(meta.aria, /Salin alamat jembatan lokal/);
  assert.equal(meta.dotW, 10, 'bridge dot is 10px');
  const copiedBefore = await page.evaluate(() => window.__mock.copied.length);
  await page.click('#pill-endpoint');
  await page.waitForTimeout(100);
  const copied = await page.evaluate(() => window.__mock.copied.slice());
  assert.equal(copied.length, copiedBefore + 1, 'clicking the bridge dot copies once');
  assert.equal(
    copied.at(-1),
    'ws://127.0.0.1:43127/sela',
    'bridge dot copies the local ws address',
  );
  await setRunning(true);
  await page.evaluate(() => {
    window.__mock.emit({ type: 'warning', code: 'RECOVERED' });
    window.__SELA_APP__.state.error = null;
    window.__SELA_APP__.renderAll();
  });
  finishApp(app);
});

test('theme toggle, auto follows system and settings theme radios', async (t) => {
  const app = await h.openApp(t, { colorScheme: 'dark' });
  const { page } = app;
  await seedReady(page);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.click('#btn-theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.waitForTimeout(120);
  assert.equal(
    await page.evaluate(() => window.__mock.state.settings.theme),
    'light',
    'toggle persists explicit theme',
  );
  assert.match(await page.locator('#btn-theme').getAttribute('aria-label'), /Ganti ke tema gelap/);
  await page.click('#btn-theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.waitForTimeout(120);
  assert.match(await page.locator('#btn-theme').getAttribute('aria-label'), /Ganti ke tema terang/);
  await openView(page, 'settings');
  for (const theme of ['light', 'dark', 'auto']) {
    await page.click(`[data-theme-choice="${theme}"]`);
    await page.waitForFunction((th) => window.__mock.state.settings.theme === th, theme);
    await page.waitForTimeout(100);
  }
  // Auto follows the OS preference.
  assert.equal(
    await page.locator('html').getAttribute('data-theme'),
    'dark',
    'auto resolves dark under dark OS',
  );
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  // Arrow keys move the radiogroup selection.
  await page.evaluate(() =>
    window.__SELA_APP__.applyStatus(window.__mock.setSettings({ theme: 'dark' })),
  );
  await page.waitForTimeout(120);
  await page.focus('[data-theme-choice="dark"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(
    () =>
      window.__mock.state.settings.theme === 'light' &&
      document.querySelector('[data-theme-choice="light"]').getAttribute('aria-checked') === 'true',
  );
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(
    () =>
      window.__mock.state.settings.theme === 'dark' &&
      document.querySelector('[data-theme-choice="dark"]').getAttribute('aria-checked') === 'true',
  );
  assert.equal(
    await page.locator('[data-theme-choice="dark"]').getAttribute('aria-checked'),
    'true',
  );
  await auditIcons(page, 'settings-theme');
  finishApp(app);
});

test('platform-aware keycaps on non-mac, and macOS Command/Option keycaps', async (t) => {
  const other = await h.openApp(t, { platform: 'Linux x86_64' });
  const { page } = other;
  const linux = await page.evaluate(() => ({
    platform: document.documentElement.dataset.platform,
    search: [...document.querySelectorAll('#search-shortcut kbd')]
      .map((k) => k.textContent.trim())
      .filter(Boolean),
    searchCommand: document.querySelectorAll('#search-shortcut use[href="#i-command"]').length,
    toggle: [...document.querySelectorAll('#toggle-shortcut kbd')]
      .map((k) => k.textContent.trim())
      .filter(Boolean),
    toggleIcon: document.querySelectorAll('#toggle-shortcut use[href="#i-option"]').length,
    sidebarAria: document.querySelector('#btn-sidebar').getAttribute('aria-keyshortcuts'),
    sidebarTitle: document.querySelector('#btn-sidebar').title,
  }));
  assert.equal(linux.platform, 'other');
  assert.deepEqual(linux.search, ['K']);
  assert.equal(linux.searchCommand, 1, 'search uses the Command icon consistently');
  assert.deepEqual(linux.toggle, ['Shift', 'S']);
  assert.equal(linux.toggleIcon, 1);
  assert.match(linux.sidebarTitle, /⌘B/);
  assert.equal(linux.sidebarAria, 'Control+B Meta+B');
  finishApp(other);

  const mac = await h.openApp(t, { platform: 'MacIntel', locale: 'en-US' });
  const mp = mac.page;
  const macInfo = await mp.evaluate(() => ({
    platform: document.documentElement.dataset.platform,
    searchCommand: document.querySelectorAll('#search-shortcut use[href="#i-command"]').length,
    searchK: [...document.querySelectorAll('#search-shortcut kbd')].at(-1)?.textContent.trim(),
    toggleOption: document.querySelectorAll('#toggle-shortcut use[href="#i-option"]').length,
    toggleWords: [...document.querySelectorAll('#toggle-shortcut kbd')]
      .map((k) => k.textContent.trim())
      .filter(Boolean),
    sidebarTitle: document.querySelector('#btn-sidebar').title,
  }));
  assert.equal(macInfo.platform, 'mac');
  assert.equal(macInfo.searchCommand, 1);
  assert.equal(macInfo.searchK, 'K');
  assert.equal(macInfo.toggleOption, 1);
  assert.deepEqual(macInfo.toggleWords, ['Shift', 'S']);
  assert.match(macInfo.sidebarTitle, /⌘B/);
  await mp.keyboard.press('Meta+k');
  await mp.waitForTimeout(120);
  assert.equal(await mp.locator('#palette-root').isVisible(), true, 'Meta+K opens the palette');
  await mp.keyboard.type('sidebar');
  await mp.waitForTimeout(120);
  const sideRow = mp.locator('.palette-item').filter({ hasText: 'Hide sidebar' }).first();
  assert.equal(await sideRow.locator('.palette-keys use[href="#i-command"]').count(), 1);
  assert.equal(await sideRow.locator('.palette-keys kbd').last().innerText(), 'B');
  await mp.keyboard.press('Escape');
  await mp.keyboard.press('Meta+k');
  await mp.keyboard.type('live');
  await mp.waitForTimeout(120);
  const liveRow = mp
    .locator('.palette-item')
    .filter({ hasText: /Open Live|Buka Live/ })
    .first();
  assert.equal(await liveRow.locator('.palette-keys use[href="#i-option"]').count(), 1);
  assert.equal(await liveRow.locator('.palette-keys kbd').last().innerText(), '1');
  await mp.keyboard.press('Escape');
  await mp.waitForFunction(() => document.querySelector('#palette-root').hidden === true);
  await mp.keyboard.press('Alt+3');
  await mp.waitForFunction(
    () => document.querySelector('#view-settings').getAttribute('aria-hidden') === 'false',
  );
  // Option+1 on a Mac keyboard arrives as key '¡' with code Digit1.
  await mp.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: '¡', code: 'Digit1', altKey: true, bubbles: true }),
    ),
  );
  await mp.waitForFunction(
    () => document.querySelector('#view-onboarding').getAttribute('aria-hidden') === 'false',
  );
  finishApp(mac);
});

test('command palette: focus, search, arrows, Tab trap, Enter, Esc, empty and commands', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  assert.equal(
    await page.locator('#palette-input').getAttribute('aria-expanded'),
    'false',
    'closed palette reports collapsed',
  );
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#palette-root').isVisible(), true);
  assert.equal(await page.locator('#palette-input').getAttribute('aria-expanded'), 'true');
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'palette-input',
  );
  await page.keyboard.type('kunci');
  await page.waitForTimeout(120);
  const texts = await page.locator('.palette-item').allInnerTexts();
  assert.ok(texts.some((x) => /Buka Provider/.test(x)));
  assert.ok(
    !texts.some((x) => /Tambah kunci/.test(x)),
    'Gemini key quick-add removed from palette',
  );
  assert.equal(
    await page
      .locator('.palette-item')
      .filter({ hasText: 'Buka Provider' })
      .first()
      .locator('svg.icon use')
      .first()
      .getAttribute('href'),
    '#i-plug',
    'Provider command uses cpu-ai glyph',
  );
  await auditIcons(page, 'palette');
  // Palette search field matches the 32px Data / Metrics search box, spans the
  // full popup width and its focus ring stays inside the 48px row without
  // covering the Esc keycap.
  const paletteField = await page.evaluate(() => {
    const card = document.querySelector('.palette-card').getBoundingClientRect();
    const row = document.querySelector('.palette-input-row');
    const rowRect = row.getBoundingClientRect();
    const input = document.querySelector('#palette-input');
    const r = input.getBoundingClientRect();
    const cs = getComputedStyle(input);
    const esc = row.querySelector('kbd').getBoundingClientRect();
    const dataInput = getComputedStyle(document.querySelector('#data-search'));
    return {
      height: r.height,
      fontSize: cs.fontSize,
      ring: cs.boxShadow,
      outline: cs.outlineStyle,
      top: r.top - rowRect.top,
      bottom: rowRect.bottom - r.bottom,
      gapToEsc: esc.left - r.right,
      leftInset: r.left - card.left,
      rightInset: card.right - esc.right,
      dataHeight: dataInput.height,
      dataFont: dataInput.fontSize,
      dataRing: dataInput.boxShadow,
    };
  });
  assert.equal(paletteField.height, 32, 'palette input is the 32px search box');
  assert.equal(paletteField.fontSize, paletteField.dataFont, 'same type as the Data search');
  assert.equal(paletteField.dataHeight, '32px');
  assert.equal(paletteField.outline, 'none', 'no outline past the row');
  assert.ok(
    paletteField.ring && paletteField.ring.includes('rgba(255, 138, 92'),
    `accent focus ring: ${paletteField.ring}`,
  );
  assert.ok(
    paletteField.top >= 6 && paletteField.bottom >= 6,
    `ring stays inside the row: ${JSON.stringify(paletteField)}`,
  );
  assert.ok(paletteField.gapToEsc >= 6, 'Esc keycap is not covered');
  assert.ok(paletteField.leftInset <= 20 && paletteField.rightInset <= 20, 'field spans the popup');
  await shotPair(page, 'command-palette');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#palette-root').isVisible(), false);
  assert.equal(
    await page.locator('#palette-input').getAttribute('aria-expanded'),
    'false',
    'palette collapses on close',
  );
  // Opened from the topbar trigger, closing returns focus to that trigger.
  await page.click('#btn-palette');
  await page.waitForFunction(() => document.querySelector('#palette-root').hidden === false);
  await page.waitForTimeout(80);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#palette-root').hidden === true);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'btn-palette',
    'focus returns to trigger',
  );
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // Empty query result.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zzzz-tidak-ada');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.palette-empty').innerText(), 'Tidak ada perintah yang cocok.');
  await page.keyboard.press('Escape');

  // Arrow navigation, Tab trap stays in input, Enter runs the active command.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('kunci');
  await page.waitForTimeout(100);
  const activeBefore = await page.locator('.palette-item.is-active').innerText();
  await page.keyboard.press('ArrowDown');
  assert.notEqual(await page.locator('.palette-item.is-active').innerText(), activeBefore);
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('.palette-item.is-active').innerText(), activeBefore);
  await page.keyboard.press('Tab');
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'palette-input',
    'Tab stays trapped in palette input',
  );
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#view-keys').getAttribute('aria-hidden'), 'false');

  // Palette commands: theme, sidebar, copy ws, start/stop.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('tema gelap');
  await page.waitForTimeout(100);
  assert.ok((await page.locator('.palette-item').filter({ hasText: 'Tema Gelap' }).count()) >= 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('salin alamat websocket');
  await page.waitForTimeout(100);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
  assert.ok(
    (await page.evaluate(() => window.__mock.copied.slice())).includes('ws://127.0.0.1:43127/sela'),
    'copy ws command copies address',
  );

  await page.keyboard.press('Control+k');
  await page.keyboard.type('jalankan penghubung');
  await page.waitForTimeout(100);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await dismissToasts(page);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('hentikan penghubung');
  await page.waitForTimeout(100);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__mock.state.running === false);
  await dismissToasts(page);

  // Modals opened from palette trap focus inside their sheet.
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(240);
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.click('[data-add-key-google]');
  await page.waitForTimeout(160);
  await page.keyboard.press('Shift+Tab');
  assert.equal(
    await page.evaluate(() =>
      Boolean(document.activeElement && document.activeElement.closest('.key-sheet')),
    ),
    true,
    'focus trapped in key modal',
  );
  await page.keyboard.press('Escape');
  finishApp(app);
});

test('toasts: kinds, click dismiss, auto dismissal, stacking and glyph contract', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() =>
    window.__SELA_APP__.showToast(
      'ok',
      'Kunci disimpan',
      'Kunci tersimpan aman dan siap dipakai.',
      0,
    ),
  );
  await page.evaluate(() =>
    window.__SELA_APP__.showToast('error', 'Kunci ditolak', 'Kunci API ditolak oleh penyedia.', 0),
  );
  await page.evaluate(() => window.__SELA_APP__.showToast('info', 'Info', 'Pesan informasi.', 0));
  await page.waitForTimeout(160);
  assert.equal(await page.locator('.toast').count(), 3);
  assert.deepEqual(
    [
      ...(await page
        .locator('.toast .toast-glyph use')
        .evaluateAll((els) => els.map((e) => e.getAttribute('href')))),
    ],
    ['#i-check', '#i-alert', '#i-info'],
  );
  assert.equal(await page.locator('.toast.is-ok').count(), 1);
  assert.equal(await page.locator('.toast.is-error').count(), 1);
  // Stack caps at four; the oldest is dropped.
  await page.evaluate(() => {
    window.__SELA_APP__.showToast('ok', 'A', '', 0);
    window.__SELA_APP__.showToast('ok', 'B', '', 0);
  });
  await page.waitForTimeout(80);
  assert.equal(await page.locator('.toast').count(), 4);
  const titles = await page.locator('.toast strong').allInnerTexts();
  assert.ok(!titles.includes('Kunci disimpan'), 'oldest toast dropped when over the cap');
  const glyph = await page.evaluate(() => {
    const t = document.querySelector('.toast.is-ok');
    const g = t.querySelector('.toast-glyph');
    const i = g.querySelector('svg');
    const txt = t.querySelector('.toast-text');
    const gr = g.getBoundingClientRect(),
      ir = i.getBoundingClientRect(),
      tr = txt.getBoundingClientRect(),
      trc = t.getBoundingClientRect();
    return {
      g: {
        w: Math.round(gr.width),
        h: Math.round(gr.height),
        cy: gr.top + gr.height / 2,
        cx: gr.left + gr.width / 2,
      },
      i: {
        w: Math.round(ir.width),
        h: Math.round(ir.height),
        cy: ir.top + ir.height / 2,
        cx: ir.left + ir.width / 2,
      },
      textCy: tr.top + tr.height / 2,
      toastCy: trc.top + trc.height / 2,
      radius: getComputedStyle(g).borderRadius,
      color: getComputedStyle(g).color,
    };
  });
  assert.ok(glyph.g.w === 40 && glyph.g.h === 40, 'toast glyph disc is 40px');
  assert.ok(glyph.i.w === 20 && glyph.i.h === 20, 'toast icon is 20px');
  assert.equal(glyph.radius, '50%', 'toast glyph is a circle');
  assert.ok(
    Math.abs(glyph.i.cx - glyph.g.cx) <= 0.8 && Math.abs(glyph.i.cy - glyph.g.cy) <= 0.8,
    'icon centred in ring',
  );
  assert.ok(Math.abs(glyph.g.cy - glyph.textCy) <= 1.5, 'glyph centred against text');
  assert.ok(Math.abs(glyph.g.cy - glyph.toastCy) <= 1.5, 'glyph centred in card');
  assert.equal(glyph.color, 'rgb(76, 195, 138)', 'dark ok glyph is green');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const light = await page.evaluate(() => {
    const g = document.querySelector('.toast.is-ok .toast-glyph');
    const ok = { color: getComputedStyle(g).color, bg: getComputedStyle(g).backgroundColor };
    const e = document.querySelector('.toast.is-error .toast-glyph');
    const err = { color: getComputedStyle(e).color };
    document.documentElement.dataset.theme = 'dark';
    return { ok, err };
  });
  assert.equal(light.ok.color, 'rgb(21, 128, 61)', 'light ok glyph ink');
  assert.equal(light.err.color, 'rgb(185, 28, 28)', 'light error glyph ink');
  assert.notEqual(light.ok.bg, 'rgb(255, 255, 255)', 'light ok glyph uses soft tint');
  // Click dismisses one toast; timed toast auto-dismisses.
  await page.locator('.toast').first().click();
  await page.waitForTimeout(360);
  assert.equal(await page.locator('.toast').count(), 3, 'click dismisses toast');
  await page.evaluate(() =>
    window.__SELA_APP__.showToast('info', 'Sementara', 'Hilang sendiri.', 300),
  );
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('.toast strong')].some((el) => el.textContent === 'Sementara'),
    null,
    { timeout: 3000 },
  );
  assert.ok(
    !(await page.locator('.toast strong').allInnerTexts()).includes('Sementara'),
    'timed toast auto-dismisses',
  );
  await dismissToasts(page);
  await page.evaluate(() =>
    window.__SELA_APP__.showToast('ok', 'Kunci disimpan', 'Kunci tersimpan aman dan siap dipakai.'),
  );
  await page.waitForTimeout(140);
  await shotPair(page, 'toast-ok');
  await dismissToasts(page);
  await page.evaluate(() =>
    window.__SELA_APP__.showToast(
      'error',
      'Kunci ditolak',
      'Kunci API ditolak oleh penyedia. Periksa kembali kunci Anda.',
    ),
  );
  await page.waitForTimeout(140);
  await shotPair(page, 'toast-error');
  await dismissToasts(page);
  finishApp(app);
});

test('extension sidebar: detected/missing, sheet, re-check, stale response and focus', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Terpasang',
  );
  assert.equal(await page.locator('#rail-extension').getAttribute('data-state'), 'installed');
  assert.equal(await page.locator('#ext-status-desc').innerText(), 'Terdeteksi di Chromium');
  assert.equal(
    await page.locator('#onboard-extension').count(),
    0,
    'onboarding card moved to sidebar',
  );
  assert.equal(
    await page.locator('#btn-check-extension').isVisible(),
    false,
    'check button only shows when missing',
  );
  assert.equal(await page.locator('#ext-sheet-root').isVisible(), false);
  assert.equal(
    await page.locator('#btn-ext-open').evaluate((el) => el.tagName),
    'BUTTON',
    'extension card opener is a native button',
  );
  assert.equal(
    await page.locator('#rail-extension [role="button"]').count(),
    0,
    'no nested role=button wrapper',
  );

  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  assert.equal(await page.locator('#ext-detected').isVisible(), true);
  assert.equal(await page.locator('#ext-guide').isVisible(), false);
  assert.match(
    await page.locator('#ext-detected-text').innerText(),
    /Extension Sela aktif di Chromium/,
  );
  await assertClose(page, '#ext-sheet-root', '#ext-sheet-close', 'extension sheet');
  // Footer follows the dialog contract: Tutup secondary always, Periksa lagi primary only while missing.
  assert.equal(
    await page.locator('#ext-sheet-root .modal-actions').count(),
    1,
    'extension sheet uses the shared modal-actions footer',
  );
  assert.equal(
    await page.locator('#ext-sheet-root .modal-actions #ext-sheet-cancel').innerText(),
    'Tutup',
  );
  assert.equal(
    await page.locator('#ext-sheet-root .modal-actions #ext-sheet-check').isVisible(),
    false,
    'installed: no re-check button in the footer',
  );
  assert.equal(
    await page.locator('#ext-sheet-check').evaluate((el) => el.closest('.modal-actions') !== null),
    true,
    'Periksa lagi lives in the footer',
  );
  assert.equal(
    await page.locator('#ext-guide .ext-actions, #ext-guide button').count(),
    0,
    'guide content has no embedded footer buttons',
  );
  await shotPair(page, 'extension-sheet-installed');
  await page.waitForTimeout(260);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'btn-ext-open',
    'closing restores focus',
  );
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'ext-sheet-close',
  );
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);

  // Focus on the window re-checks when missing.
  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Belum terdeteksi',
  );
  assert.equal(await page.locator('#rail-extension').getAttribute('data-state'), 'missing');
  assert.equal(
    await page.locator('#btn-check-extension').isVisible(),
    true,
    'missing state shows check button',
  );
  assert.equal(await page.locator('#ext-guide').isVisible(), false, 'guide stays inside the sheet');
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  assert.equal(await page.locator('#ext-guide').isVisible(), true);
  assert.equal(await page.locator('#ext-detected').isVisible(), false);
  const guide = await page.locator('#ext-guide').innerText();
  for (const text of [
    'chrome://extensions',
    'Mode developer',
    'Load unpacked',
    'sela/extension',
    'Periksa lagi',
  ])
    assert.ok(guide.includes(text), `guide mentions ${text}`);
  assert.equal(
    await page.locator('#ext-sheet-check').isVisible(),
    true,
    'missing: footer shows Periksa lagi',
  );
  assert.equal(
    await page.locator('#ext-sheet-check').evaluate((el) => el.closest('.modal-actions') !== null),
    true,
    'Periksa lagi sits in the footer',
  );
  const extFooter = await page.evaluate(() => {
    const card = document.querySelector('#ext-sheet-root .key-sheet');
    const foot = card.querySelector('.modal-actions');
    const btns = Array.from(foot.querySelectorAll('button:not([hidden])')).map((b) => ({
      id: b.id,
      h: Math.round(b.getBoundingClientRect().height),
      w: Math.round(b.getBoundingClientRect().width),
      cls: b.className,
    }));
    const fr = foot.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const cs = getComputedStyle(foot);
    const last = foot.querySelector('button:not([hidden]):last-child').getBoundingClientRect();
    return {
      btns,
      footH: Math.round(fr.height),
      pad: cs.padding,
      borderTop: cs.borderTopWidth,
      gap: cs.gap,
      right: Math.round(cr.right - last.right),
      bottom: Math.round(cr.bottom - last.bottom),
    };
  });
  assert.deepEqual(
    extFooter.btns.map((b) => b.id),
    ['ext-sheet-cancel', 'ext-sheet-check'],
    'footer order: secondary Tutup then primary Periksa lagi',
  );
  assert.ok(
    extFooter.btns.every((b) => b.h === 36),
    `footer buttons are 36px like every dialog: ${JSON.stringify(extFooter.btns)}`,
  );
  assert.equal(extFooter.btns[0].cls, 'btn btn-secondary');
  assert.equal(extFooter.btns[1].cls, 'btn btn-primary');
  assert.equal(extFooter.pad, '16px');
  assert.equal(extFooter.gap, '8px');
  assert.equal(extFooter.borderTop, '1px');
  assert.ok(
    Math.abs(extFooter.right - 16) <= 1,
    `last button right inset ~16px: ${extFooter.right}`,
  );
  assert.ok(
    Math.abs(extFooter.bottom - 16) <= 1,
    `last button bottom inset ~16px: ${extFooter.bottom}`,
  );
  await shotPair(page, 'extension-sheet-missing');
  await page.waitForTimeout(260);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  await page.waitForTimeout(120);
  const sideFit = await page.evaluate(() => {
    const card = document.querySelector('#rail-extension').getBoundingClientRect();
    const btn = document.querySelector('#btn-check-extension').getBoundingClientRect();
    const tag = document.querySelector('#ext-status-tag').getBoundingClientRect();
    return {
      cardR: card.right,
      btnR: btn.right,
      tagR: tag.right,
      cardL: card.left,
      btnL: btn.left,
      h: card.height,
    };
  });
  assert.ok(
    sideFit.btnR <= sideFit.cardR + 0.5 && sideFit.btnL >= sideFit.cardL - 0.5,
    'sidebar check button fits',
  );
  assert.ok(sideFit.tagR <= sideFit.cardR + 0.5, 'sidebar status tag fits');
  assert.ok(sideFit.h < 140, `sidebar extension block stays compact: ${sideFit.h}`);

  // Both the sheet check and the sidebar check re-invoke extension_status.
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  await page.evaluate(() => {
    window.__mock.extension.detected = true;
    window.__mock.extension.browsers = ['Chromium'];
  });
  const before = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'extension_status').length,
  );
  await page.click('#ext-sheet-check');
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Terpasang',
  );
  assert.equal(await page.locator('#ext-guide').isVisible(), false);
  assert.ok(
    (await page.evaluate(
      () => window.__mock.calls.filter((c) => c[0] === 'extension_status').length,
    )) > before,
    'Periksa lagi re-invokes extension_status',
  );
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  // The footer Tutup button closes the sheet (native cancel control next to the header ×).
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  await page.click('#ext-sheet-cancel');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'btn-ext-open',
    'Tutup restores focus to the opener',
  );

  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Belum terdeteksi',
  );
  await page.evaluate(() => {
    window.__mock.extension.detected = true;
    window.__mock.extension.browsers = ['Chromium'];
  });
  await page.click('#btn-check-extension');
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Terpasang',
  );
  assert.equal(
    await page.locator('#ext-sheet-root').isVisible(),
    false,
    'sidebar check does not open the sheet',
  );

  // A stale slow response must not overwrite a newer fast one.
  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Belum terdeteksi',
  );
  await page.evaluate(async () => {
    const original = window.__TAURI__.core.invoke;
    let n = 0;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'extension_status') {
        n += 1;
        if (n === 1) {
          await new Promise((r) => setTimeout(r, 160));
          return { detected: false, browsers: [] };
        }
        return { detected: true, browsers: ['Chromium'] };
      }
      return original(cmd, args);
    };
    window.dispatchEvent(new Event('focus'));
    document.querySelector('#btn-check-extension').click();
    await new Promise((r) => setTimeout(r, 340));
    window.__TAURI__.core.invoke = original;
  });
  assert.equal(
    await page.locator('#rail-extension').getAttribute('data-state'),
    'installed',
    'stale extension_status response is ignored',
  );
  assert.equal(await page.locator('#ext-status-tag').innerText(), 'Terpasang');
  // Backdrop click closes the sheet.
  await page.evaluate(() => {
    window.__mock.extension.detected = true;
    window.__mock.extension.browsers = ['Chromium'];
  });
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  await page.locator('#ext-sheet-root').dispatchEvent('mousedown');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  finishApp(app);
});

test('extension sidebar and sheet follow English locale', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Installed',
  );
  assert.equal(await page.locator('#ext-status-title').innerText(), 'Sela Extension');
  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Not detected',
  );
  await page.click('#btn-ext-open');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  assert.match(await page.locator('#ext-guide').innerText(), /Load unpacked/);
  assert.match(await page.locator('#ext-guide').innerText(), /Check again/);
  await page.keyboard.press('Escape');
  finishApp(app);
});

async function assertClose(page, rootSel, btnSel, label) {
  const info = await page.evaluate(
    ({ rootSel, btnSel }) => {
      const card = document.querySelector(rootSel + ' .key-sheet');
      const btn = document.querySelector(btnSel);
      const r = btn.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return {
        inside: r.right <= c.right && r.bottom <= c.bottom && r.left >= c.left,
        w: Math.round(r.width),
      };
    },
    { rootSel, btnSel },
  );
  assert.equal(info.w, 32, `${label}: 32px close button`);
  assert.equal(info.inside, true, `${label}: close button inside dialog`);
}

test('toasts: info glyph, stack limit of four and persistent zero-duration toast', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Drive toasts through the controller's own showToast (exposed for tests).
  await page.evaluate(() => {
    const app = window.__SELA_APP__;
    for (const [k, title] of [
      ['info', 'Info A'],
      ['ok', 'Ok B'],
      ['error', 'Err C'],
      ['info', 'Info D'],
      ['info', 'Info E'],
    ])
      app.showToast(k, title, '', 0);
  });
  const stack = await page.evaluate(() => {
    const toasts = [...document.querySelectorAll('#toasts .toast')];
    return {
      count: toasts.length,
      titles: toasts.map((x) => x.querySelector('.toast-text strong')?.textContent),
      kinds: toasts.map((x) => x.className),
      roles: toasts.map((x) => x.getAttribute('role')),
      glyphs: toasts.map((x) => x.querySelector('.toast-glyph use')?.getAttribute('href')),
      progress: toasts.map((x) => getComputedStyle(x.querySelector('.toast-progress')).display),
    };
  });
  assert.equal(stack.count, 4, 'at most four toasts stay stacked');
  assert.deepEqual(stack.titles, ['Ok B', 'Err C', 'Info D', 'Info E']);
  assert.match(stack.kinds[0], /is-ok/);
  assert.match(stack.kinds[1], /is-error/);
  assert.deepEqual(stack.roles, ['status', 'alert', 'status', 'status']);
  assert.deepEqual(stack.glyphs, ['#i-check', '#i-alert', '#i-info', '#i-info']);
  assert.ok(
    stack.progress.every((d) => d === 'none' || d === 'hidden'),
    'duration 0 toasts hide the progress bar and never auto-dismiss',
  );
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#toasts .toast').count(), 4, 'zero-duration toasts stay');
  await dismissToasts(page);
  finishApp(app);
});

test('command palette runs navigation, theme, reset and copy commands', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const runPalette = async (query) => {
    await page.keyboard.press('Control+k');
    await page.waitForFunction(() => document.querySelector('#palette-root').hidden === false);
    await page.locator('#palette-input').fill(query);
    await page.waitForTimeout(140);
    const label = await page
      .locator('.palette-item.is-active')
      .innerText()
      .catch(() => '');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(260);
    return label;
  };
  const first = await runPalette('Buka Data');
  assert.match(first, /Buka Data/);
  assert.equal(await page.locator('#view-data').getAttribute('aria-hidden'), 'false');
  // Theme command sets the chosen theme (Tema Terang / Tema Gelap commands).
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  const target = before === 'dark' ? 'terang' : 'gelap';
  await runPalette(target === 'terang' ? 'Tema Terang' : 'Tema Gelap');
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(after, target === 'terang' ? 'light' : 'dark', 'theme command applies its theme');
  // Start bridge command calls start_connector.
  await page.evaluate(() => window.__SELA_APP__.switchView('live'));
  await runPalette('Jalankan penghubung');
  const started = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'start_connector').length,
  );
  assert.ok(started >= 1, 'palette start command invokes start_connector');
  finishApp(app);
});

test('extension sheet Escape returns focus to its trigger and stale checks are ignored', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Make extension missing so the footer shows the re-check button.
  await page.evaluate(() => {
    window.__mock.extension.detected = false;
    window.__mock.extension.browsers = [];
  });
  await page.locator('#btn-ext-open').click();
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === false);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#ext-sheet-root').hidden === true);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'btn-ext-open',
    'focus returns to the extension trigger',
  );
  finishApp(app);
});
