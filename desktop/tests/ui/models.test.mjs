// Models: merged AI/STT tablist, rotation order, toggle on/off, move up/down,
// add-provider from the tab header and empty states.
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

test('models page: merged card, AI/STT tablist with arrow keys and add button', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Put a DeepSeek AI model in the active rotation so the provider-brand check
  // below is unconditional (mock defaults leave deepseek active list empty).
  await page.evaluate(() => {
    window.__mock.state.activeModels.deepseek = ['deepseek-flash'];
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await openView(page, 'models');
  assert.equal(await page.locator('#view-models').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('#topbar-title').innerText(), 'Model');
  assert.ok(
    (await page.locator('#models-ai-active .model-rot-row').count()) >= 1,
    'AI rotation rows',
  );
  assert.ok(
    (await page.locator('#models-stt-active .model-rot-row').count()) >= 1,
    'STT rotation rows',
  );
  assert.equal(await page.locator('#view-models .model-panel').count(), 1, 'one merged model card');
  assert.equal(await page.locator('#models-ai-panel').isVisible(), true);
  assert.equal(await page.locator('#models-stt-panel').isVisible(), false);
  assert.equal(await page.locator('#models-tab-ai').getAttribute('aria-selected'), 'true');
  assert.equal(
    await page.locator('#view-models [data-add-provider-role]').count(),
    1,
    'one add-provider button shared by both tabs',
  );
  assert.equal(
    await page.locator('#models-add-provider').getAttribute('data-add-provider-role'),
    'ai',
  );
  assert.equal(await page.locator('#models-add-label').innerText(), 'Tambah provider AI');
  assert.equal(await page.locator('#models-tab-ai').innerText(), 'Terjemahan');
  assert.equal(
    await page.locator('#models-tab-stt').innerText(),
    'Speech-to-Text',
    'models tab spells out Speech-to-Text',
  );
  assert.equal(await page.locator('#models-tab-ai use').getAttribute('href'), '#i-languages');
  assert.equal(await page.locator('#models-tab-stt use').getAttribute('href'), '#i-wave');
  await shotPair(page, 'models-ai');
  // Click the STT tab.
  await page.click('#models-tab-stt');
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#models-stt-panel').isVisible(),
    true,
    'STT tab shows STT panel',
  );
  assert.equal(await page.locator('#models-ai-panel').isVisible(), false, 'STT tab hides AI panel');
  assert.equal(await page.locator('#models-tab-stt').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#models-tab-ai').getAttribute('aria-selected'), 'false');
  assert.equal(
    await page.locator('#models-add-provider').getAttribute('data-add-provider-role'),
    'stt',
  );
  assert.equal(await page.locator('#models-add-label').innerText(), 'Tambah provider STT');
  await shotPair(page, 'models-stt');
  // Arrow keys move selection and focus.
  await page.locator('#models-tab-ai').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  assert.equal(
    await page.locator('#models-tab-stt').getAttribute('aria-selected'),
    'true',
    'ArrowRight switches tabs',
  );
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'models-tab-stt',
    'focus follows the active tab',
  );
  await page.keyboard.press('Home');
  await page.waitForTimeout(100);
  assert.equal(
    await page.locator('#models-ai-panel').isVisible(),
    true,
    'Home returns to first tab',
  );
  await page.keyboard.press('End');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#models-stt-panel').isVisible(), true, 'End jumps to last tab');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#models-ai-panel').isVisible(), true, 'ArrowLeft returns to AI');
  // Models wear their owning provider logo, never the wire format logo.
  const dsRow = page
    .locator('#models-ai-active .model-rot-row', { hasText: 'ai/deepseek/' })
    .first();
  assert.ok(await dsRow.count(), 'seeded DeepSeek AI rotation row is present');
  assert.equal(
    await dsRow.locator('.provider-avatar use').getAttribute('href'),
    '#b-deepseek',
    'DeepSeek AI row uses DeepSeek logo',
  );
  const dsAvail = page
    .locator('#models-ai-available .model-avail-row', { hasText: 'ai/deepseek/' })
    .first();
  assert.ok(await dsAvail.count(), 'DeepSeek available row is present');
  assert.equal(
    await dsAvail.locator('.provider-avatar use').getAttribute('href'),
    '#b-deepseek',
    'DeepSeek available row uses DeepSeek logo',
  );
  await auditIcons(page, 'models');
  finishApp(app);
});

test('model rotation: toggle on/off, move up/down and empty states', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models');
  const beforeCount = await page.locator('#models-ai-active .model-rot-row').count();
  const firstAvailable = page.locator('#models-ai-available [data-toggle-model="on"]').first();
  const availModel = await firstAvailable.getAttribute('data-model');
  await firstAvailable.click();
  await page.waitForFunction(
    (m) =>
      window.__mock.calls.some(
        (c) => c[0] === 'toggle_model' && c[1].input.enabled && c[1].input.model === m,
      ),
    availModel,
  );
  await page.waitForTimeout(200);
  const addCall = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'toggle_model').at(-1)[1].input,
  );
  assert.equal(addCall.enabled, true);
  assert.equal(addCall.role, 'ai');
  assert.equal(addCall.provider, 'google');
  assert.equal(
    await page.locator('#models-ai-active .model-rot-row').count(),
    beforeCount + 1,
    'toggled model joins AI rotation',
  );
  // The newly enabled model now sits in the active list; move it up.
  const activeNames = () =>
    page.locator('#models-ai-active .model-rot-row .model-rot-copy strong').allInnerTexts();
  const names = await activeNames();
  assert.ok(names.length >= 2);
  const lastRow = page.locator('#models-ai-active .model-rot-row').last();
  const lastModel = await lastRow
    .locator('.model-move[data-model-move="up"]')
    .getAttribute('data-model');
  await lastRow.locator('.model-move[data-model-move="up"]').click();
  await page.waitForFunction((m) => {
    const c = window.__mock.calls.filter((x) => x[0] === 'toggle_model').at(-1)[1].input;
    return c.model === m && c.enabled === true && typeof c.position === 'number';
  }, lastModel);
  await page.waitForTimeout(200);
  const moveCall = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'toggle_model').at(-1)[1].input,
  );
  assert.equal(moveCall.role, 'ai');
  assert.equal(moveCall.model, lastModel);
  assert.ok(moveCall.position < names.length - 1, 'move sends the target position');
  // Simulate the backend response order and confirm the UI reorders the list.
  await page.evaluate((m) => {
    const list = window.__mock.state.activeModels.google;
    const i = list.indexOf(m);
    if (i > 0) {
      list.splice(i, 1);
      list.splice(i - 1, 0, m);
    }
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  }, lastModel);
  await page.waitForTimeout(200);
  assert.ok((await activeNames()).includes(lastModel), 'moved model stays in rotation');
  assert.equal(
    await page.locator('#models-ai-active .model-rot-row').count(),
    names.length,
    'rotation count unchanged after move',
  );
  // Remove a model from rotation.
  await page.locator('#models-ai-active [data-toggle-model="off"]').last().click();
  await page.waitForFunction(
    (n) => document.querySelectorAll('#models-ai-active .model-rot-row').length === n,
    beforeCount,
  );
  await page.waitForTimeout(120);
  const offCall = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'toggle_model').at(-1)[1].input,
  );
  assert.equal(offCall.enabled, false);
  assert.equal(
    await page.locator('#models-ai-active .model-rot-row').count(),
    beforeCount,
    'removed model leaves the rotation',
  );
  // First row is primary and cannot move up; last row cannot move down.
  assert.equal(
    await page
      .locator('#models-ai-active .model-rot-row')
      .first()
      .evaluate((el) => el.classList.contains('is-primary')),
    true,
    'first row marked primary',
  );
  assert.equal(
    await page
      .locator('#models-ai-active .model-rot-row')
      .first()
      .locator('[data-model-move="up"]')
      .isDisabled(),
    true,
    'top model cannot move up',
  );
  assert.equal(
    await page
      .locator('#models-ai-active .model-rot-row')
      .last()
      .locator('[data-model-move="down"]')
      .isDisabled(),
    true,
    'bottom model cannot move down',
  );
  // STT panel has its own move/toggle controls.
  await page.click('#models-tab-stt');
  await page.waitForTimeout(140);
  assert.ok((await page.locator('#models-stt-active .model-rot-row').count()) >= 1);
  await auditIcons(page, 'models-stt');
  finishApp(app);
});

test('models empty states show when no model is available or active', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models');
  // Disable every active AI model through the UI.
  let guard = 0;
  while (
    (await page.locator('#models-ai-active [data-toggle-model="off"]').count()) &&
    guard++ < 10
  ) {
    await page.locator('#models-ai-active [data-toggle-model="off"]').first().click();
    await page.waitForTimeout(220);
  }
  assert.equal(await page.locator('#models-ai-active .model-empty').count(), 1);
  assert.equal(
    await page.locator('#models-ai-active .model-empty').innerText(),
    'Belum ada model dipilih. Tambahkan dari daftar di bawah.',
  );
  await dismissToasts(page);
  finishApp(app);
});

test('add-provider from the models header opens the matching role modal', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models');
  await page.click('#models-add-provider');
  await page.waitForTimeout(140);
  assert.equal(await page.locator('#modal-root').isVisible(), true);
  assert.equal(await page.locator('#modal-title').innerText(), 'Tambah provider AI');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  await page.click('#models-tab-stt');
  await page.waitForTimeout(140);
  await page.click('#models-add-provider');
  await page.waitForTimeout(140);
  assert.equal(await page.locator('#modal-title').innerText(), 'Tambah provider STT');
  assert.equal(
    await page.locator('[data-provider-role="stt"]').getAttribute('aria-pressed'),
    'true',
  );
  await page.keyboard.press('Escape');
  finishApp(app);
});

test('models page scrolls inside #main on both tabs at the compact 900x600 viewport', async (t) => {
  const app = await h.openApp(t, { viewport: { width: 900, height: 600 } });
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models', 360);
  const metrics = async () => {
    const el = await page.evaluate(() => {
      const main = document.querySelector('#main');
      return {
        overflowY: getComputedStyle(main).overflowY,
        scroll: main.dataset.scroll,
        scrollHeight: main.scrollHeight,
        clientHeight: main.clientHeight,
        scrollTop: main.scrollTop,
      };
    });
    return el;
  };
  const ai = await metrics();
  assert.equal(ai.overflowY, 'auto', 'AI tab keeps #main scrollable');
  assert.ok(ai.scrollHeight > ai.clientHeight, 'AI tab overflows at 900x600');
  await page.mouse.move(450, 400);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(200);
  assert.ok((await metrics()).scrollTop > 0, 'wheel scrolls the AI tab');
  // Switching to the shorter STT tab resets the offset and stays scrollable.
  await page.click('#models-tab-stt');
  await page.waitForTimeout(260);
  const stt = await metrics();
  assert.equal(stt.overflowY, 'auto', 'STT tab keeps #main scrollable (no overflow-y:hidden gate)');
  assert.equal(stt.scrollTop, 0, 'tab switch resets #main scrollTop');
  await page.evaluate(() => {
    const main = document.querySelector('#main');
    main.scrollTop = main.scrollHeight;
  });
  await page.waitForTimeout(200);
  const lastVisible = await page.evaluate(() => {
    const rows = document.querySelectorAll('#models-stt-available .model-avail-row');
    const last = rows[rows.length - 1];
    if (!last) return false;
    const r = last.getBoundingClientRect();
    const main = document.querySelector('#main').getBoundingClientRect();
    return r.bottom <= main.bottom + 1 && r.top >= main.top - 1;
  });
  assert.equal(lastVisible, true, 'last STT model row can be scrolled into view');
  // Back to AI: scrollable again with its own offset reset.
  await page.click('#models-tab-ai');
  await page.waitForTimeout(260);
  const back = await metrics();
  assert.equal(back.overflowY, 'auto');
  assert.equal(back.scrollTop, 0);
  finishApp(app);
});

test('models page follows English locale', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models');
  assert.equal(await page.locator('#topbar-title').innerText(), 'Model');
  assert.match(await page.locator('#models-tab-ai').innerText(), /Translation/);
  assert.equal(await page.locator('#models-add-label').innerText(), 'Add AI provider');
  await page.click('#models-tab-stt');
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#models-add-label').innerText(), 'Add STT provider');
  finishApp(app);
});

test('model rows disable move-up on the first row and move-down on the last row', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models', 360);
  await page.click('[data-models-tab="ai"]');
  await page.waitForTimeout(200);
  // Seed extra active AI models so there are at least two rows to move.
  await page.evaluate(() => {
    const status = window.__mock.status();
    status.ai_models = [
      {
        id: 'google/a',
        provider: 'google',
        model: 'gemini-3.5-flash-lite',
        enabled: true,
        position: 0,
      },
      {
        id: 'google/b',
        provider: 'google',
        model: 'gemini-3.1-flash-lite',
        enabled: true,
        position: 1,
      },
      { id: 'google/c', provider: 'google', model: 'gemini-3.0-flash', enabled: true, position: 2 },
    ];
    status.providers = status.providers || [];
    window.__SELA_APP__.applyStatus(status);
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(220);
  const rows = await page.locator('#models-ai-active .model-rot-row').count();
  assert.ok(rows >= 2, `seeded rotation rows rendered (${rows})`);
  {
    const firstUp = page
      .locator('#models-ai-active .model-rot-row')
      .first()
      .locator('[data-model-move="up"]');
    const firstDown = page
      .locator('#models-ai-active .model-rot-row')
      .first()
      .locator('[data-model-move="down"]');
    const lastDown = page
      .locator('#models-ai-active .model-rot-row')
      .last()
      .locator('[data-model-move="down"]');
    assert.equal(await firstUp.isDisabled(), true, 'first row cannot move up');
    assert.equal(await firstDown.isDisabled(), false, 'first row can move down');
    assert.equal(await lastDown.isDisabled(), true, 'last row cannot move down');
    // Move the first row down and confirm the new first row cannot move up.
    await firstDown.click();
    await page.waitForTimeout(180);
    assert.equal(
      await page
        .locator('#models-ai-active .model-rot-row')
        .last()
        .locator('[data-model-move="down"]')
        .isDisabled(),
      true,
      'after the move the last row still cannot move down',
    );
  }
  await dismissToasts(page);
  finishApp(app);
});

test('model tablist responds to Home and End keys', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'models', 360);
  const tabs = page.locator('#view-models [role="tab"]');
  assert.ok((await tabs.count()) >= 2, 'AI and STT tabs exist');
  await tabs.first().focus();
  await page.keyboard.press('End');
  await page.waitForTimeout(120);
  assert.equal(await tabs.last().getAttribute('aria-selected'), 'true', 'End selects the last tab');
  await page.keyboard.press('Home');
  await page.waitForTimeout(120);
  assert.equal(
    await tabs.first().getAttribute('aria-selected'),
    'true',
    'Home selects the first tab',
  );
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(120);
  assert.equal(
    await tabs.nth(1).getAttribute('aria-selected'),
    'true',
    'ArrowRight selects the next tab',
  );
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(120);
  assert.equal(await tabs.first().getAttribute('aria-selected'), 'true', 'ArrowLeft returns');
  finishApp(app);
});

test('rapid model move clicks send a single toggle_model request', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() => {
    window.__mock.state.activeModels.google = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await openView(page, 'models', 360);
  assert.equal(await page.locator('#models-ai-active .model-rot-row').count(), 2);
  const result = await page.evaluate(async () => {
    const before = window.__mock.calls.filter((c) => c[0] === 'toggle_model').length;
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'toggle_model') await new Promise((r) => setTimeout(r, 150));
      return original(cmd, args);
    };
    const move = document.querySelector(
      '#models-ai-active .model-rot-row:last-child [data-model-move="up"]',
    );
    move.click();
    // A second click before the first request settles lands while locked.
    const second = document.querySelector(
      '#models-ai-active .model-rot-row:last-child [data-model-move="up"]',
    );
    if (second) second.click();
    await new Promise((r) => setTimeout(r, 400));
    const moves = window.__mock.calls
      .filter((c) => c[0] === 'toggle_model')
      .slice(before)
      .map((c) => c[1].input);
    // Once the lock clears, the next move is accepted again.
    const moveAfter = document.querySelector(
      '#models-ai-active .model-rot-row:last-child [data-model-move="up"]',
    );
    if (moveAfter) moveAfter.click();
    await new Promise((r) => setTimeout(r, 400));
    window.__TAURI__.core.invoke = original;
    return {
      moves,
      all: window.__mock.calls
        .filter((c) => c[0] === 'toggle_model')
        .slice(before)
        .map((c) => c[1].input),
    };
  });
  assert.equal(result.moves.length, 1, 'one move call while the request is in flight');
  assert.equal(result.moves[0].model, 'gemini-3.1-flash-lite');
  assert.equal(result.moves[0].position, 0);
  assert.equal(result.all.length, 2, 'a later move is accepted after the lock releases');
  finishApp(app);
});
