// Onboarding: provider picker, Google/DeepSeek/custom forms, validation,
// reveal toggle, skip, step navigation, copyright and onboarding scene.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, finishApp, shotPair, auditIcons, dismissToasts } from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

const pick = (page, id) => page.locator(id).evaluate((el) => el.click());
const back = (page) =>
  page
    .locator('#view-onboarding [data-onboard-back]:visible')
    .first()
    .evaluate((el) => el.click());

test('onboarding boot: graphite dark, provider picker first, icons and scene', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  assert.equal(await page.locator('#view-onboarding').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  const d = await page.evaluate(() => window.__SELA_APP__.getDebug());
  assert.equal(d.engine.view, 'onboarding');
  assert.equal(d.engine.reduced, false);
  assert.equal(d.engine.rafRunning, false, 'no idle animation loop on onboarding');
  assert.equal(await page.locator('#aurora').count(), 0, 'aurora canvas is gone');
  assert.equal(
    await page.locator('#view-onboarding canvas').count(),
    1,
    'only the ambient three.js scene canvas on onboarding',
  );
  assert.equal(await page.locator('#onboard-scene').count(), 1);
  assert.equal(
    await page.locator('#view-live canvas').count(),
    1,
    'only the real-data trace canvas remains',
  );
  assert.ok(await page.locator('.brand-mark').first().isVisible());
  assert.equal(
    await page.locator('#onboard-pick').isVisible(),
    true,
    'provider picker shown first',
  );
  assert.equal(
    await page.locator('#onboard-pick-google .provider-avatar use').getAttribute('href'),
    '#b-google',
  );
  assert.equal(
    await page.locator('#onboard-pick-deepseek .provider-avatar use').getAttribute('href'),
    '#b-deepseek',
    'DeepSeek picker card logo',
  );
  assert.equal(await page.locator('#onboard-pick-custom .provider-avatar').count(), 1);
  assert.equal(
    await page.locator('#onboard-form').isVisible(),
    false,
    'key form hidden until a provider is picked',
  );
  assert.equal(await page.locator('#onboard-deepseek-form').isVisible(), false);
  assert.equal(await page.locator('#onboard-custom-form').isVisible(), false);
  assert.equal(await page.locator('#onboard-stt-form').isVisible(), false);
  assert.equal(await page.locator('#onboard-skip').isVisible(), true);
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 1 dari 2 · Pilih provider',
  );
  assert.equal(await page.locator('#view-onboarding .onboard-provider').count(), 3);
  const icons = await auditIcons(page, 'onboarding');
  assert.ok(icons > 5);
  await page.waitForFunction(
    () => document.querySelector('#ext-status-tag').textContent === 'Terpasang',
  );
  await shotPair(page, 'onboarding-pick');
  finishApp(app);
});

test('Google key form: key parsing, count hint, reveal toggle, validation and submit', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await page.click('#onboard-pick-google');
  await page.waitForFunction(
    () =>
      document.querySelector('#onboard-pick').hidden === true &&
      document.querySelector('#onboard-form').hidden === false,
  );
  await page.waitForTimeout(420); // step-enter GSAP slide settles
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 2 dari 2 · Kunci Google AI Studio',
  );
  assert.equal(
    await page.locator('#onboard-form .onboard-provider-name').innerText(),
    'Google AI Studio',
  );
  assert.equal(
    await page.locator('#onboard-form .onboard-getkey').getAttribute('data-open-url'),
    'https://aistudio.google.com/apikey',
  );
  assert.match(await page.locator('#onboard-key-count').innerText(), /Belum ada kunci/);
  await page.fill('#onboard-keys', 'abc');
  assert.match(await page.locator('#onboard-key-count').innerText(), /Belum ada kunci/);
  await page.fill('#onboard-keys', 'testkey-aaaa1111\ntestkey-bbbb2222');
  assert.equal(await page.locator('#onboard-key-count').innerText(), '2 kunci terdeteksi');
  // Rust parse_keys shapes: whitespace-separated plain keys and JSON-style arrays.
  await page.fill('#onboard-keys', 'testkey-aaaa1111 testkey-bbbb2222');
  assert.equal(
    await page.locator('#onboard-key-count').innerText(),
    '2 kunci terdeteksi',
    'whitespace-separated keys detected',
  );
  await page.fill('#onboard-keys', '["testkey-aaaa1111","testkey-bbbb2222"]');
  assert.equal(
    await page.locator('#onboard-key-count').innerText(),
    '2 kunci terdeteksi',
    'array keys detected',
  );
  await page.fill('#onboard-keys', '[{"key":"testkey-aaaa1111"}]');
  assert.equal(
    await page.locator('#onboard-key-count').innerText(),
    'Belum ada kunci terdeteksi',
    'object arrays rejected like parse_keys',
  );
  await page.fill('#onboard-keys', 'testkey-aaaa1111\ntestkey-bbbb2222');
  // Reveal toggle keeps the eye anchored under the cursor and flips its icon.
  const revealBefore = await page
    .locator('#view-onboarding .reveal-btn:visible')
    .first()
    .boundingBox();
  await page.click('#view-onboarding .reveal-btn:visible');
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('#onboard-keys').classList.contains('is-revealed'),
    ),
    true,
    'onboarding reveal toggles',
  );
  assert.equal(
    await page.locator('#view-onboarding .reveal-btn:visible use').getAttribute('href'),
    '#i-eye-off',
  );
  const revealAfter = await page
    .locator('#view-onboarding .reveal-btn:visible')
    .first()
    .boundingBox();
  assert.ok(
    Math.abs(revealAfter.x - revealBefore.x) < 0.5 &&
      Math.abs(revealAfter.y - revealBefore.y) < 0.5,
    'reveal eye stays anchored',
  );
  await page.waitForTimeout(60);
  await page.click('#view-onboarding .reveal-btn:visible');
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('#onboard-keys').classList.contains('is-revealed'),
    ),
    false,
    'reveal toggles back',
  );
  assert.equal(
    await page.locator('#view-onboarding .reveal-btn:visible use').getAttribute('href'),
    '#i-eye',
  );

  await page.fill('#onboard-keys', '');
  await page.click('#onboard-submit');
  assert.match(await page.locator('#onboard-error').innerText(), /minimal satu kunci/);
  assert.equal(await page.locator('#onboard-error').isVisible(), true);
  await page.fill('#onboard-keys', 'testkey-aaaa1111 testkey-bbbb2222');
  await shotPair(page, 'onboarding-google');
  await page.click('#onboard-submit');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await page.waitForTimeout(340);
  assert.equal(
    await page.evaluate(() => window.__mock.state.keys.length),
    2,
    'both keys reach add_keys',
  );
  assert.equal(
    await page.locator('#view-live').getAttribute('aria-hidden'),
    'false',
    'onboarding hands over to Live',
  );
  const calls = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'add_keys').map((c) => c[1].raw),
  );
  assert.equal(calls.at(-1), 'testkey-aaaa1111 testkey-bbbb2222');
  finishApp(app);
});

test('onboarding get-key buttons open allowlisted URLs and back keeps typed input', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await page.click('#onboard-pick-google');
  await page.waitForTimeout(420);
  await page.click('#onboard-form .onboard-getkey');
  await page.waitForTimeout(80);
  assert.equal(
    await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'open_url').at(-1)[1].url),
    'https://aistudio.google.com/apikey',
  );
  await page.fill('#onboard-keys', 'testkey-aaaa1111');
  await back(page);
  await page.waitForFunction(() => document.querySelector('#onboard-pick').hidden === false);
  await page.waitForTimeout(420);
  await page.locator('#onboard-pick-google').evaluate((el) => el.click());
  await page.waitForFunction(() => document.querySelector('#onboard-form').hidden === false);
  await page.waitForTimeout(420);
  assert.equal(
    await page.locator('#onboard-keys').inputValue(),
    'testkey-aaaa1111',
    'back keeps typed input',
  );
  assert.equal(await page.locator('#onboard-key-count').innerText(), '1 kunci terdeteksi');
  finishApp(app);
});

test('DeepSeek onboarding: one key saves to AI and STT builtins', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await pick(page, '#onboard-pick-deepseek');
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('#onboard-deepseek-form').isVisible(),
    true,
    'DeepSeek key form shown',
  );
  assert.equal(
    await page.locator('#onboard-deepseek-form .onboard-getkey').getAttribute('data-open-url'),
    'https://platform.deepseek.com/api_keys',
  );
  assert.equal(
    await page.locator('#onboard-deepseek-form .onboard-getkey use').getAttribute('href'),
    '#i-external',
  );
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 2 dari 2 · Kunci DeepSeek',
  );
  await shotPair(page, 'onboarding-deepseek');
  await page.click('#onboard-deepseek-submit');
  assert.match(await page.locator('#onboard-deepseek-error').innerText(), /minimal satu kunci/);
  await page.fill('#onboard-deepseek-keys', 'ds-key-aaaa1111 ds-key-bbbb2222');
  assert.equal(await page.locator('#onboard-deepseek-key-count').innerText(), '2 kunci terdeteksi');
  await page.click('#onboard-deepseek-submit');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await page.waitForTimeout(200);
  const ids = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'add_provider_keys').map((c) => c[1].id),
  );
  assert.deepEqual(
    ids,
    ['deepseek', 'deepseek-stt'],
    'one DeepSeek key saved to AI and STT builtins',
  );
  // The mock only seeds the rotation when the Rust backend does too: the
  // DeepSeek models must be active after onboarding (otherwise a real
  // DeepSeek-only install would fail start_connector with NO_KEY).
  const active = await page.evaluate(() => ({
    ai: window.__mock.state.activeModels.deepseek,
    stt: window.__mock.state.activeModels['deepseek-stt'],
  }));
  assert.ok(active.ai.includes('deepseek-flash'), 'DeepSeek AI model active in the rotation');
  assert.ok(active.stt.includes('deepseek-asr'), 'DeepSeek STT model active in the rotation');
  assert.equal(await page.locator('#view-live').getAttribute('aria-hidden'), 'false');
  finishApp(app);
});

test('custom onboarding: AI then STT, logo pickers, autofill, back, skip and submit', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await pick(page, '#onboard-pick-custom');
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#onboard-custom-form').isVisible(), true);
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 2 dari 3 · Provider AI',
  );
  assert.equal(
    await page.locator('[data-format-picker="onboard-ai-format"] .format-choice').count(),
    4,
    'AI picker has 4 logos',
  );
  assert.deepEqual(
    await page
      .locator('[data-format-picker="onboard-ai-format"] .format-choice .brand-logo use')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href'))),
    ['#b-openai', '#b-anthropic', '#b-google', '#b-deepseek'],
  );
  assert.equal(
    await page.locator('#onboard-custom-form .field-block .field-label').first().innerText(),
    'Provider',
  );
  // Picking formats fills base URL + model defaults.
  await page.click('[data-format-choice="onboard-ai-format"][data-value="deepseek"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#onboard-ai-url').inputValue(), 'https://api.deepseek.com');
  assert.equal(await page.locator('#onboard-ai-model').inputValue(), 'deepseek-flash');
  await page.click('[data-format-choice="onboard-ai-format"][data-value="openai"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#onboard-ai-url').inputValue(), 'https://api.openai.com/v1');
  assert.equal(await page.locator('#onboard-ai-model').inputValue(), 'gpt-6.2-sol');
  await page.click('[data-format-choice="onboard-ai-format"][data-value="anthropic"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#onboard-ai-model').inputValue(), 'claude-sonnet-5-6');
  assert.equal(
    await page.locator('#onboard-ai-url').getAttribute('placeholder'),
    'https://api.anthropic.com/v1',
  );
  assert.equal(
    await page
      .locator('[data-format-choice="onboard-ai-format"][data-value="anthropic"]')
      .getAttribute('aria-checked'),
    'true',
  );
  // Arrow keys move between format choices.
  await page.focus('[data-format-choice="onboard-ai-format"][data-value="anthropic"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#onboard-ai-format').inputValue(),
    'google',
    'ArrowRight moves to next provider',
  );
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#onboard-ai-format').inputValue(), 'anthropic');
  await page.click('[data-format-choice="onboard-ai-format"][data-value="anthropic"]');
  await page.waitForTimeout(80);

  // Unique ID defaults to the chosen provider name (anthropic after the picks above).
  assert.equal(
    await page.locator('#onboard-prefix').inputValue(),
    'anthropic',
    'unique ID follows the selected provider',
  );
  // Validation messages for each field.
  await page.click('#onboard-custom-submit');
  assert.match(
    await page.locator('#onboard-custom-error').innerText(),
    /Nama provider wajib diisi/,
  );
  await page.fill('#onboard-name', 'Anthropic');
  await page.fill('#onboard-prefix', '');
  await page.click('#onboard-custom-submit');
  assert.match(await page.locator('#onboard-custom-error').innerText(), /ID unik wajib diisi/);
  await page.fill('#onboard-prefix', 'Bad Prefix');
  await page.click('#onboard-custom-submit');
  assert.match(await page.locator('#onboard-custom-error').innerText(), /ID unik wajib diisi/);
  await page.fill('#onboard-prefix', 'anthropic');
  await page.fill('#onboard-ai-model', '');
  await page.click('#onboard-custom-submit');
  assert.match(await page.locator('#onboard-custom-error').innerText(), /Model wajib diisi/);
  await page.fill('#onboard-ai-model', 'claude-sonnet-5-6');
  await page.fill('#onboard-ai-url', 'http://example.com');
  await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
  await page.click('#onboard-custom-submit');
  assert.match(
    await page.locator('#onboard-custom-error').innerText(),
    /Base URL harus diawali https/,
  );
  await page.fill('#onboard-ai-url', 'https://api.anthropic.com/v1');
  await page.fill('#onboard-ai-keys', '');
  await page.click('#onboard-custom-submit');
  assert.match(await page.locator('#onboard-custom-error').innerText(), /minimal satu kunci API/);
  await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
  assert.equal(
    await page.locator('#onboard-stt-form').isVisible(),
    false,
    'STT step hidden until AI step is submitted',
  );
  await shotPair(page, 'onboarding-custom-ai');

  // AI submit advances to the STT step with its own defaults.
  await page.click('#onboard-custom-submit');
  await page.waitForFunction(() => document.querySelector('#onboard-stt-form').hidden === false);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#onboard-custom-form').isVisible(), false);
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 3 dari 3 · Provider STT',
  );
  assert.equal(
    await page.locator('#onboard-stt-name').inputValue(),
    'OpenAI Audio',
    'STT name follows the selected STT provider',
  );
  assert.equal(
    await page.locator('#onboard-stt-prefix').inputValue(),
    'openai',
    'STT unique ID defaults to its provider name',
  );
  assert.equal(await page.locator('#onboard-stt-url').inputValue(), 'https://api.openai.com/v1');
  assert.equal(await page.locator('#onboard-stt-model').inputValue(), 'gpt-transcribe');
  assert.equal(
    await page.locator('[data-format-picker="onboard-stt-format"] .format-choice').count(),
    4,
    'STT picker has 4 logos',
  );
  assert.deepEqual(
    await page
      .locator('[data-format-picker="onboard-stt-format"] .format-choice .brand-logo use')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href'))),
    ['#b-openai', '#b-google', '#b-deepseek', '#b-deepgram'],
  );
  assert.equal(
    await page
      .locator('[data-format-choice="onboard-stt-format"][data-value="openai"]')
      .getAttribute('aria-checked'),
    'true',
  );
  await page.click('[data-format-choice="onboard-stt-format"][data-value="deepgram"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#onboard-stt-url').inputValue(), 'https://api.deepgram.com');
  assert.equal(await page.locator('#onboard-stt-model').inputValue(), 'nova-3');
  assert.equal(
    await page.locator('#onboard-stt-prefix').inputValue(),
    'deepgram-2',
    'builtin deepgram slug is suffixed when taken',
  );
  await page.click('[data-format-choice="onboard-stt-format"][data-value="openai"]');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#onboard-stt-prefix').inputValue(),
    'openai',
    'unique ID follows the STT provider again',
  );
  await page.fill('#onboard-stt-name', 'OpenAI Audio');
  await page.fill('#onboard-stt-prefix', 'openai');
  await page.fill('#onboard-stt-keys', 'sk-test-bbbb2222');
  await shotPair(page, 'onboarding-custom-stt');
  await page.click('#onboard-stt-submit');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await page.waitForTimeout(260);
  const custom = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'add_provider').map((c) => c[1].input),
  );
  assert.equal(custom.length, 2, 'custom onboarding saves AI and STT providers separately');
  assert.equal(custom[0].role, 'ai');
  assert.equal(custom[0].prefix, 'anthropic');
  assert.equal(custom[0].format, 'anthropic');
  assert.deepEqual(custom[0].models, ['claude-sonnet-5-6']);
  assert.equal(custom[1].role, 'stt');
  assert.equal(custom[1].prefix, 'openai', 'AI and STT may share one provider slug');
  assert.equal(custom[1].format, 'openai');
  assert.deepEqual(custom[1].models, ['gpt-transcribe']);
  assert.equal(await page.locator('#view-live').getAttribute('aria-hidden'), 'false');
  finishApp(app);
});

test('custom onboarding back navigation and skip STT', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await pick(page, '#onboard-pick-custom');
  await page.waitForTimeout(520);
  await page.fill('#onboard-name', 'OpenAI');
  await page.fill('#onboard-prefix', 'openai');
  await page.fill('#onboard-ai-model', 'gpt-4o-mini');
  await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
  await page.click('#onboard-custom-submit');
  await page.waitForFunction(() => document.querySelector('#onboard-stt-form').hidden === false);
  await page.waitForTimeout(420);
  // Back from STT returns to the AI step with inputs preserved.
  await page.click('[data-onboard-back-ai]');
  await page.waitForFunction(() => document.querySelector('#onboard-custom-form').hidden === false);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#onboard-name').inputValue(), 'OpenAI');
  assert.equal(await page.locator('#onboard-ai-keys').inputValue(), 'sk-test-aaaa1111');
  // Back from AI returns to the picker.
  await page.click('#onboard-custom-form [data-onboard-back]');
  await page.waitForFunction(() => document.querySelector('#onboard-pick').hidden === false);
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('#view-onboarding .onboard-provider').count(),
    3,
    'back on provider picker',
  );
  // Skip STT saves only the AI provider and starts.
  await pick(page, '#onboard-pick-custom');
  await page.waitForTimeout(520);
  await page.fill('#onboard-name', 'OpenAI');
  await page.fill('#onboard-prefix', 'openai');
  await page.fill('#onboard-ai-model', 'gpt-4o-mini');
  await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
  await page.click('#onboard-custom-submit');
  await page.waitForFunction(() => document.querySelector('#onboard-stt-form').hidden === false);
  await page.waitForTimeout(200);
  await page.click('#onboard-skip-stt');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await page.waitForTimeout(200);
  const adds = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'add_provider').map((c) => c[1].input.role),
  );
  assert.deepEqual(adds, ['ai'], 'skip STT saves AI provider only');
  finishApp(app);
});

test('skip onboarding goes to Live and saves onboarding_done', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await page.click('#onboard-skip');
  await page.waitForTimeout(260);
  assert.equal(await page.locator('#view-live').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.evaluate(() => window.__mock.state.settings.onboarding_done), true);
  assert.match(await page.locator('#hero-title').innerText(), /Siap membawa suara host/);
  await dismissToasts(page);
  assert.equal(await page.locator('#hero-plate-word').innerText(), 'Siaga');
  assert.deepEqual(
    await page.evaluate(() =>
      Array.from(document.querySelectorAll('#hero-route .route-code > span')).map(
        (x) => x.textContent,
      ),
    ),
    ['--', '--'],
  );
  assert.equal(
    await page.locator('#hero-route .route-code use').getAttribute('href'),
    '#i-arrow-right',
  );
  finishApp(app);
});

test('copyright sits under the onboarding card and is centred', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const box = await page.evaluate(() => {
    const note = document.querySelector('#view-onboarding .onboard-note');
    const card = document.querySelector('#onboard-pick');
    const nr = note.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    return {
      text: note.innerText.replace(/\s+/g, ' ').trim(),
      top: nr.top,
      bottom: nr.bottom,
      cardBottom: cr.bottom,
      noteCx: nr.left + nr.width / 2,
      cardCx: cr.left + cr.width / 2,
    };
  });
  assert.equal(box.text, '© 2026 Sela');
  assert.ok(box.top >= box.cardBottom - 1, 'copyright sits under the card');
  assert.ok(Math.abs(box.noteCx - box.cardCx) <= 2, 'copyright centred under the card');
  const count = await auditIcons(page, 'onboarding-pick');
  assert.ok(count > 0);
  finishApp(app);
});

test('reduced motion keeps the onboarding scene still and skips step animation', async (t) => {
  const app = await h.openApp(t, { reducedMotion: 'reduce' });
  const { page } = app;
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduced');
  await page.waitForTimeout(200);
  const preview = await page.evaluate(() => ({
    active: window.SelaOnboardScene.active,
    transition: getComputedStyle(document.querySelector('.shell')).transitionDuration,
  }));
  assert.equal(
    preview.active,
    false,
    'onboarding scene does not run an animation loop under reduced motion',
  );
  assert.ok(
    parseFloat(preview.transition) < 0.001,
    `reduced motion removes shell transitions: ${preview.transition}`,
  );
  await page.click('#onboard-pick-google');
  await page.waitForFunction(() => document.querySelector('#onboard-form').hidden === false);
  assert.equal(await page.locator('#onboard-form').isVisible(), true);
  finishApp(app);
});

test('back navigation pops the bubble created by the forward transition', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  const waitForm = (id) =>
    page.waitForFunction((s) => document.querySelector(s).hidden === false, id);
  await pick(page, '#onboard-pick-custom');
  await waitForm('#onboard-custom-form');
  await page.waitForTimeout(500);
  await page.fill('#onboard-name', 'OpenAI');
  await page.fill('#onboard-prefix', 'openai');
  await page.fill('#onboard-ai-model', 'gpt-4o-mini');
  await page.fill('#onboard-ai-keys', 'sk-test-aaaa1111');
  await page.click('#onboard-custom-submit');
  await waitForm('#onboard-stt-form');
  await page.waitForTimeout(420);
  await page.click('[data-onboard-back-ai]');
  await waitForm('#onboard-custom-form');
  await page.waitForTimeout(300);
  await page.click('#onboard-custom-form [data-onboard-back]');
  await waitForm('#onboard-pick');
  await page.waitForTimeout(260);
  assert.equal(await page.locator('#onboard-pick').isVisible(), true);
  assert.equal(
    await page.locator('.onboard-step-label').innerText(),
    'Langkah 1 dari 2 · Pilih provider',
  );
  finishApp(app);
});
