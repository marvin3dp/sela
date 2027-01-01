// Providers: AI/STT grids, provider cards and detail sub-pages, key cards
// (masking, meters, ticker updates, env origin, cooldown), add-key and
// add/edit/delete provider modal, format pickers and validation.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  seedReady,
  openView,
  dismissToasts,
  auditIcons,
  assertPopupClose,
  shotPair,
  applyTheme,
} from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

async function addCustomProvider(page, opts = {}) {
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForFunction(() => document.querySelector('#modal-root').hidden === false);
  await page.waitForTimeout(120);
  await page.click(
    `[data-format-choice="provider-ai-format"][data-value="${opts.format || 'openai'}"]`,
  );
  await page.waitForTimeout(80);
  await page.fill('#provider-name', opts.name || 'OpenAI');
  await page.fill('#provider-prefix', opts.prefix || 'openai');
  await page.fill('#provider-ai-url', opts.url || 'https://api.openai.com/v1');
  await page.fill('#provider-ai-model', opts.models || 'gpt-6.2-sol\ngpt-5');
  await page.fill('#key-input', opts.keys || 'sk-test-aaaa1111');
  await page.click('#key-submit');
  await page.waitForFunction(
    (n) => (window.__mock.state.providers || []).length === n,
    opts.count || 1,
  );
  await page.waitForTimeout(260);
}

test('provider grid: AI and STT groups, cards, avatars and logos', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  assert.equal(await page.locator('#view-keys').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('#topbar-title').innerText(), 'Provider');
  assert.equal(
    await page.locator('#providers-ai-grid .provider-card').count(),
    2,
    'Google + DeepSeek AI provider cards',
  );
  assert.equal(
    await page.locator('#providers-stt-grid .provider-card').count(),
    3,
    'Google + DeepSeek + Deepgram STT provider cards',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid [data-open-provider="deepseek"] .provider-avatar use')
      .getAttribute('href'),
    '#b-deepseek',
    'DeepSeek card uses its logo',
  );
  assert.equal(
    await page.locator('#providers-stt-group [data-add-provider-role="stt"]').count(),
    1,
    'STT group has its own add button',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid .provider-card .provider-avatar')
      .first()
      .evaluate((el) => Math.round(el.getBoundingClientRect().width)),
    40,
    'provider avatar is 40px',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid .provider-card .provider-avatar')
      .first()
      .evaluate((el) => getComputedStyle(el).borderRadius),
    '50%',
    'provider avatar is a circle',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid .provider-card .provider-avatar use')
      .first()
      .getAttribute('href'),
    '#b-google',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid [data-open-provider="google"] .provider-name')
      .innerText(),
    'Google AI Studio',
  );
  assert.equal(
    await page
      .locator('#providers-ai-grid [data-open-provider="deepseek"] .provider-name')
      .innerText(),
    'DeepSeek',
  );
  assert.equal(
    await page
      .locator('#providers-stt-grid [data-open-provider="deepgram-stt"] .provider-avatar use')
      .getAttribute('href'),
    '#b-deepgram',
  );
  assert.equal(
    await page.locator('#providers-stt-group .provider-group-title use').getAttribute('href'),
    '#i-wave',
  );
  assert.equal(
    await page.locator('#providers-ai-group .provider-group-title use').getAttribute('href'),
    '#i-languages',
  );
  assert.equal(await page.locator('#view-keys .safety-card').count(), 1, 'safety card present');
  await auditIcons(page, 'keys');
  await shotPair(page, 'providers-grid');
  finishApp(app);
});

test('provider tier + limits: "-" until a key check succeeds, refresh probes the key, custom is Pay As You Go only', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  // Before any live probe the tier badge is "-" (tier unknown until a key is verified).
  assert.equal(
    await page
      .locator('#providers-ai-grid [data-open-provider="google"] .provider-tier-tag')
      .innerText(),
    '–',
    'tier badge starts as a dash',
  );
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.provider-limit-link').count(), 0, 'no "Cek tier" link anymore');
  // No refresh button beside the page title or in the card head: provider
  // actions live in the ellipsis-vertical dropdown.
  assert.equal(await page.locator('#view-keys .view-head .data-actions').count(), 0);
  assert.equal(await page.locator('#keys-refresh').count(), 0);
  assert.equal(await page.locator('.provider-refresh').count(), 0);
  const menuBtn = page.locator('[data-provider-menu="google"]');
  assert.equal(await menuBtn.locator('use').getAttribute('href'), '#i-ellipsis-vertical');
  await menuBtn.click();
  await page.waitForTimeout(140);
  const menu = page.locator('[data-provider-menu-pop="google"]');
  assert.equal(await menu.isVisible(), true);
  assert.deepEqual(
    await menu
      .locator('.menu-item')
      .evaluateAll((els) =>
        els.map((e) =>
          e.dataset.probeProvider ? 'probe' : e.dataset.editProvider ? 'edit' : 'delete',
        ),
      ),
    ['probe', 'edit', 'delete'],
  );
  assert.equal(await menu.locator('[data-probe-provider] use').getAttribute('href'), '#i-refresh');
  assert.equal(await menu.locator('[data-probe-provider]').innerText(), 'Periksa status provider');
  // Google already has a seeded key but was not probed yet: hint "Belum diperiksa".
  assert.match(await page.locator('.provider-limits').innerText(), /Belum diperiksa/);
  // Check provider probes the key: Google with a seeded key passes and reports Free Tier limits.
  await menu.locator('[data-probe-provider]').click();
  await page.waitForTimeout(500);
  const probed = await page.locator('.provider-limits').innerText();
  assert.match(probed, /Free Tier/);
  assert.match(probed, /10 RPM · 500 RPD/);
  assert.match(probed, /1 \/ 10 RPM · 3 \/ 500 hari ini/);
  assert.equal(
    await page.locator('.provider-identity .provider-tier-tag').innerText(),
    'Free Tier',
  );
  // The check surfaces a toast with the outcome.
  await page.waitForTimeout(160);
  assert.match(await page.locator('.toast').last().innerText(), /Provider tersedia/);
  await dismissToasts(page);
  // Builtin provider: delete is disabled with an explanation; edit opens the key-only modal.
  await menuBtn.click();
  await page.waitForTimeout(140);
  assert.equal(await menu.locator('[data-delete-provider]').isDisabled(), true);
  assert.equal(
    await menu.locator('[data-delete-provider]').getAttribute('title'),
    'Provider bawaan tidak dapat dihapus',
  );
  // A paid Gemini hint flips the verified badge to Pay As You Go + Tier 1 limits.
  await page.evaluate(() => {
    const status = window.__mock.status();
    const p = status.providers.find((x) => x.id === 'google');
    p.tier = 'payg';
    p.limit_rpm = 4000;
    p.limit_rpd = 150000;
    window.__SELA_APP__.applyStatus(status);
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(160);
  const paid = await page.locator('.provider-limits').innerText();
  assert.match(paid, /Pay As You Go/);
  assert.match(paid, /4000 RPM · 150000 RPD/);
  // DeepSeek without keys: probe reports '-' / no key, never a fake tier.
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  await page.locator('#providers-ai-grid [data-open-provider="deepseek"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-provider-menu="deepseek"]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="deepseek"] [data-probe-provider]').click();
  await page.waitForTimeout(400);
  assert.equal(
    await page.locator('#providers-ai-grid [data-open-provider="deepseek"]').count(),
    0,
    'still on detail',
  );
  assert.match(await page.locator('.provider-limits').innerText(), /Belum ada kunci API/);
  await dismissToasts(page);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  // Custom provider: always Pay As You Go, limits unknown.
  await page.evaluate(async () => {
    const st = await window.__TAURI__.core.invoke('add_provider', {
      input: {
        name: 'My Gateway',
        prefix: 'gw',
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
  assert.match(
    await page
      .locator('#providers-ai-grid [data-open-provider="p-custom1"] .provider-tier-tag')
      .innerText(),
    /Pay As You Go/,
  );
  await page.locator('#providers-ai-grid [data-open-provider="p-custom1"]').click();
  await page.waitForTimeout(200);
  const custom = await page.locator('.provider-limits').innerText();
  assert.match(custom, /Pay As You Go/);
  assert.match(custom, /Batas RPM\/RPD tidak diketahui/);
  // Custom provider menu: edge provider check also probes from the dropdown.
  await page.locator('[data-provider-menu="p-custom1"]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="p-custom1"] [data-probe-provider]').click();
  await page.waitForTimeout(400);
  const probedIds = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'probe_provider').map((c) => c[1].id),
  );
  assert.ok(probedIds.includes('p-custom1'), 'provider menu probes the provider');
  await dismissToasts(page);
  finishApp(app);
});

test('brand avatars follow the theme: dark disc in dark mode, white disc in light mode', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  const read = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    }, sel);
  const DARK = 'rgb(35, 35, 37)'; // --raised in Graphite dark
  const LIGHT = 'rgb(255, 255, 255)';
  for (const sel of [
    '#providers-ai-grid [data-open-provider="google"] .provider-avatar',
    '#providers-ai-grid [data-open-provider="deepseek"] .provider-avatar',
    '#providers-stt-grid [data-open-provider="deepgram-stt"] .provider-avatar',
  ]) {
    assert.equal((await read(sel)).bg, DARK, `dark avatar surface ${sel}`);
    assert.equal((await read(sel)).color, 'rgb(237, 237, 237)', `dark avatar mark ${sel}`);
  }
  await applyTheme(page, 'light');
  for (const sel of [
    '#providers-ai-grid [data-open-provider="google"] .provider-avatar',
    '#providers-ai-grid [data-open-provider="deepseek"] .provider-avatar',
    '#providers-stt-grid [data-open-provider="deepgram-stt"] .provider-avatar',
  ]) {
    assert.equal((await read(sel)).bg, LIGHT, `light avatar surface ${sel}`);
    assert.equal((await read(sel)).color, 'rgb(23, 23, 23)', `light avatar mark ${sel}`);
  }
  // Provider modal format picker: monochrome marks draw with currentColor.
  await applyTheme(page, 'dark');
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(200);
  const darkPicker = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#modal-root .format-choice')).map((b) => {
      const cs = getComputedStyle(b.querySelector('.provider-avatar'));
      return { value: b.dataset.value, bg: cs.backgroundColor, color: cs.color };
    }),
  );
  assert.equal(darkPicker.length, 4, 'all four provider format choices render');
  for (const item of darkPicker) {
    assert.equal(item.bg, DARK, `modal dark avatar ${item.value}`);
    assert.equal(item.color, 'rgb(237, 237, 237)', `modal dark mark ${item.value}`);
  }
  await applyTheme(page, 'light');
  const lightPicker = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#modal-root .format-choice')).map((b) => {
      const cs = getComputedStyle(b.querySelector('.provider-avatar'));
      return { value: b.dataset.value, bg: cs.backgroundColor, color: cs.color };
    }),
  );
  assert.equal(lightPicker.length, 4, 'all four provider format choices render');
  for (const item of lightPicker) {
    assert.equal(item.bg, LIGHT, `modal light avatar ${item.value}`);
    assert.equal(item.color, 'rgb(23, 23, 23)', `modal light mark ${item.value}`);
  }
  finishApp(app);
});

test('provider detail sub-pages: Google, DeepSeek, Deepgram and back to grid', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Two Google keys.
  await page.evaluate(() => {
    window.__mock.state.keys.push({
      key: 2,
      tail: '…bbbb',
      ready: true,
      cooldown_ms: 0,
      quota: 0,
      ok: 4,
      models: [
        {
          model: 'gemini-3.1-flash-lite',
          ready: true,
          inflight: 0,
          hits_last_minute: 1,
          day_hits: 14,
          cooldown_ms: 0,
          quota: 0,
        },
      ],
    });
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await openView(page, 'keys');
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.provider-detail').count(), 1, 'provider detail sub-page opens');
  assert.equal(await page.locator('#keys-title').innerText(), 'Google AI Studio');
  assert.equal(
    await page.locator('.provider-detail .provider-avatar').first().getAttribute('class'),
    'provider-avatar is-google',
  );
  assert.equal(await page.locator('.key-grid .kcard').count(), 2, 'two key cards for two keys');
  assert.match(await page.locator('.key-tail').first().innerText(), /^…aaaa$/);
  assert.equal(
    await page.locator('.provider-detail .key-tail').first().innerText(),
    '…aaaa',
    'key tail is the masked tail only',
  );
  assert.ok(
    (await page.locator('.kcard').first().locator('.model-meter').count()) > 0,
    'usage meter rendered in key card',
  );
  assert.equal(
    await page.locator('#providers-stt-group').isVisible(),
    false,
    'only the AI group is shown in detail',
  );
  // Builtin provider: all provider actions live in the ellipsis-vertical menu
  // (closed until opened, so nothing shows beside the back button).
  assert.equal(await page.locator('.provider-detail-head .provider-actions').count(), 0);
  assert.equal(await page.locator('[data-provider-menu-pop="google"]').isVisible(), false);
  await page.locator('[data-provider-menu="google"]').click();
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('[data-provider-menu-pop="google"] [data-edit-provider]').count(),
    1,
  );
  assert.equal(
    await page.locator('[data-provider-menu-pop="google"] [data-delete-provider]').count(),
    1,
    'delete stays visible but disabled for builtin providers',
  );
  assert.equal(
    await page.locator('[data-provider-menu-pop="google"] [data-delete-provider]').isDisabled(),
    true,
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#providers-ai-grid [data-add-key-google]').count(),
    1,
    'Google detail offers add key',
  );
  assert.equal(
    await page.locator('.provider-endpoint-url').innerText(),
    'https://generativelanguage.googleapis.com/v1beta',
  );
  const surface = await page.evaluate(() => {
    const card = document.querySelector('.provider-detail');
    const ref = document.querySelector('.safety-card');
    const a = getComputedStyle(card),
      b = getComputedStyle(ref);
    return {
      hasCard: card.classList.contains('card'),
      bg: [a.backgroundColor, b.backgroundColor],
      border: [a.borderTopWidth, b.borderTopWidth],
      radius: [a.borderTopLeftRadius, b.borderTopLeftRadius],
    };
  });
  assert.equal(surface.hasCard, true, 'provider detail uses the shared card surface');
  assert.equal(surface.bg[0], surface.bg[1], 'provider detail background matches other cards');
  assert.equal(surface.border[0], surface.border[1], 'provider detail border matches other cards');
  assert.equal(surface.radius[0], surface.radius[1], 'provider detail radius matches other cards');
  await auditIcons(page, 'provider-detail');
  await shotPair(page, 'providers-detail-google');
  // Copy endpoint.
  await page.click('.provider-endpoint .copy-btn');
  await page.waitForTimeout(80);
  assert.equal(
    await page.evaluate(() => window.__mock.copied.at(-1)),
    'https://generativelanguage.googleapis.com/v1beta',
  );
  await dismissToasts(page);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(180);
  // DeepSeek STT detail.
  await page.locator('#providers-stt-grid [data-open-provider="deepseek-stt"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#keys-title').innerText(), 'DeepSeek');
  assert.equal(
    await page.locator('.provider-detail .provider-endpoint-badge').innerText(),
    'DeepSeek · STT',
  );
  assert.equal(
    await page.locator('#providers-ai-group').isVisible(),
    false,
    'only the STT group shows for an STT provider',
  );
  assert.equal(await page.locator('.key-source-note').innerText(), 'Belum ada kunci.');
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  // Google STT detail: the 116-char Live WebSocket URL must ellipsize inside
  // its card instead of stretching the grid (no horizontal overflow anywhere).
  await page.locator('#providers-stt-grid [data-open-provider="google-stt"]').click();
  await page.waitForTimeout(200);
  const sttUrl = await page.evaluate(() => {
    const code = document.querySelector('.provider-endpoint-url');
    const card = document
      .querySelector('#providers-stt-grid .provider-detail')
      .getBoundingClientRect();
    const r = code.getBoundingClientRect();
    const cs = getComputedStyle(code);
    return {
      text: code.textContent,
      title: code.title,
      truncated: code.scrollWidth > code.clientWidth + 1,
      ellipsis: cs.textOverflow,
      nowrap: cs.whiteSpace,
      inside: r.right <= card.right - 15 && r.left >= card.left + 15,
      mainOverflow:
        document.querySelector('#main').scrollWidth - document.querySelector('#main').clientWidth,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  assert.match(
    sttUrl.text,
    /^wss:\/\/generativelanguage\.googleapis\.com\/ws\/.*BidiGenerateContent$/,
    'full endpoint stays in the DOM',
  );
  assert.equal(sttUrl.title, sttUrl.text, 'full URL available as tooltip');
  assert.equal(sttUrl.ellipsis, 'ellipsis', 'long URL is clipped with an ellipsis');
  assert.equal(sttUrl.nowrap, 'nowrap');
  assert.ok(sttUrl.inside, `endpoint URL sits inside its card: ${JSON.stringify(sttUrl)}`);
  assert.ok(
    sttUrl.mainOverflow <= 1 && sttUrl.docOverflow <= 1,
    `long endpoint URL causes no overflow: ${JSON.stringify(sttUrl)}`,
  );
  assert.equal(await page.locator('#providers-ai-group').isVisible(), false);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  // Deepgram detail.
  await page.locator('#providers-stt-grid [data-open-provider="deepgram-stt"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('.provider-detail .provider-avatar').first().getAttribute('class'),
    'provider-avatar is-deepgram',
  );
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#providers-ai-group').isVisible(), true);
  assert.equal(await page.locator('#providers-stt-group').isVisible(), true);
  // Leaving and re-entering the view clears the detail sub-page.
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(160);
  await page.click('.nav-item[data-view="live"]');
  await page.waitForTimeout(200);
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(220);
  assert.equal(
    await page.locator('.provider-detail').count(),
    0,
    'view change resets the provider detail',
  );
  finishApp(app);
});

test('key cards update in place, env origin, cooldown seconds and provider i18n', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const keys = window.__mock.state.keys.map((key, i) => ({
      ...key,
      ok: key.ok + 2,
      models: key.models.map((model, j) => ({
        ...model,
        day_hits: model.day_hits + (i + 1) * 3 + j,
      })),
    }));
    for (let i = 0; i < 2; i++)
      window.__mock.emit({ type: 'keys', keys: JSON.parse(JSON.stringify(keys)) });
  });
  await page.waitForTimeout(160);
  assert.match(
    await page.locator('.kcard .kcard-foot').first().innerText(),
    /\d+ sukses · \d+ kuota/,
    'success/quota counts rendered',
  );
  assert.match(
    await page.locator('.kcard .model-note').first().innerText(),
    /\/ 500 hari ini/,
    'meter text rendered',
  );
  // Environment origin survives raw ticker events.
  await page.evaluate(() => {
    window.__mock.state.keys[0].from_env = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
    const raw = window.__mock.state.keys.map(({ from_env: _from_env, ...rest }) => rest);
    window.__mock.emit({ type: 'keys', keys: raw });
  });
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('.kcard .kcard-foot span').first().innerText(),
    'Dari environment',
    'environment origin survives raw ticker events',
  );
  assert.equal(
    await page.locator('.kcard .key-remove').first().isDisabled(),
    true,
    'environment keys cannot be removed',
  );
  // Cooldown is reported in milliseconds and renders as seconds.
  await page.evaluate(() => {
    const keys = window.__mock.state.keys.map((k, i) =>
      i === 0
        ? {
            ...k,
            ready: false,
            cooldown_ms: 4000,
            models: k.models.map((m, j) =>
              j === 0 ? { ...m, ready: false, cooldown_ms: 4000 } : m,
            ),
          }
        : k,
    );
    window.__mock.emit({ type: 'keys', keys });
  });
  await page.waitForTimeout(120);
  assert.match(
    await page.locator('.kcard').first().locator('.kcard-state.is-warn').innerText(),
    /^Jeda 4s$/,
    'key cooldown shows seconds',
  );
  assert.match(
    await page.locator('.kcard').first().locator('.model-state.is-warn').first().innerText(),
    /^Jeda 4s$/,
    'model cooldown shows seconds',
  );
  await page.evaluate(() => window.__mock.emit({ type: 'keys', keys: window.__mock.state.keys }));
  await page.waitForTimeout(90);
  await page.evaluate(() => {
    delete window.__mock.state.keys[0].from_env;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  // Language switch re-translates the reused provider chrome.
  await page.evaluate(() => {
    window.__mock.setSettings({ ui_language: 'en' });
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#keys-title').innerText(), 'Google AI Studio');
  assert.equal(
    await page.locator('.provider-detail [data-provider-back]').innerText(),
    'All providers',
  );
  assert.equal(await page.locator('.provider-detail [data-add-key-google]').innerText(), 'Add key');
  await auditIcons(page, 'keys-en');
  await page.evaluate(() => {
    window.__mock.setSettings({ ui_language: 'id' });
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('.provider-detail [data-provider-back]').innerText(),
    'Semua provider',
  );
  finishApp(app);
});

test('add provider modal: roles, formats, placeholders, reveal reset, validation and submit', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await page.click('[data-add-provider-role="ai"]');
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#modal-root').isVisible(), true);
  assert.equal(
    await page.locator('#provider-fields').isVisible(),
    true,
    'add AI provider opens provider modal',
  );
  assert.equal(await page.locator('#modal-title').innerText(), 'Tambah provider AI');
  assert.equal(await page.locator('#key-submit-label').innerText(), 'Simpan provider');
  assert.equal(
    await page.locator('#provider-ai-format option').first().getAttribute('value'),
    'openai',
  );
  assert.equal(
    await page.locator('[data-provider-role="ai"]').getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    await page.locator('[data-format-picker="provider-ai-format"] .format-choice').count(),
    4,
    'AI picker offers OpenAI, Anthropic, Google, DeepSeek',
  );
  assert.equal(
    await page
      .locator(
        '[data-format-picker="provider-ai-format"] .format-choice:nth-child(4) .brand-logo use',
      )
      .getAttribute('href'),
    '#b-deepseek',
  );
  assert.equal(
    await page.locator('#provider-ai-url').getAttribute('placeholder'),
    'https://api.openai.com/v1',
  );
  assert.equal(await page.locator('#provider-ai-model').getAttribute('placeholder'), 'gpt-6.2-sol');
  // Switching to STT swaps formats, placeholders and the key label.
  await page.click('[data-provider-role="stt"]');
  await page.waitForTimeout(100);
  assert.equal(
    await page.locator('[data-provider-role="stt"]').getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    await page.locator('#provider-ai-format option').first().getAttribute('value'),
    'stt-openai',
  );
  assert.deepEqual(
    await page.locator('#provider-ai-format option').evaluateAll((els) => els.map((e) => e.value)),
    ['stt-openai', 'stt-google', 'stt-deepseek', 'stt-deepgram'],
  );
  assert.equal(await page.locator('#key-input-label').innerText(), 'Kunci STT');
  assert.equal(await page.locator('#modal-title').innerText(), 'Tambah provider STT');
  assert.equal(
    await page.locator('#provider-ai-model').getAttribute('placeholder'),
    'gpt-transcribe',
  );
  assert.equal(
    await page.locator('[data-format-picker="provider-ai-format"] .format-choice').count(),
    4,
    'STT picker has 4 logos',
  );
  await auditIcons(page, 'provider-modal');
  await assertPopupClose(page, '#modal-root', '#modal-close', 'provider modal');
  await page.click('[data-format-choice="provider-ai-format"][data-value="deepgram"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#provider-ai-format').inputValue(), 'stt-deepgram');
  assert.equal(
    await page.locator('#provider-ai-url').getAttribute('placeholder'),
    'https://api.deepgram.com',
  );
  assert.equal(await page.locator('#provider-ai-model').getAttribute('placeholder'), 'nova-3');
  await shotPair(page, 'providers-modal-stt');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);

  // AI modal with format picker; validation messages.
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  await shotPair(page, 'providers-modal-ai');
  await page.click('#key-submit');
  assert.match(await page.locator('#key-error').innerText(), /Nama provider wajib diisi/);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'openai',
    'unique ID is pre-filled with the provider slug',
  );
  await page.fill('#provider-name', 'OpenAI');
  await page.click('#key-submit');
  assert.match(await page.locator('#key-error').innerText(), /Model wajib diisi/);
  await page.fill('#provider-prefix', 'Bad');
  await page.click('#key-submit');
  assert.match(await page.locator('#key-error').innerText(), /ID unik wajib diisi/);
  await page.fill('#provider-prefix', 'openai');
  await page.fill('#provider-ai-model', '');
  await page.click('#key-submit');
  assert.match(await page.locator('#key-error').innerText(), /Model wajib diisi/);
  await page.fill('#provider-ai-model', 'gpt-6.2-sol');
  // A too-short key is not detected and is rejected before submit.
  await page.fill('#key-input', 'ab');
  await page.click('#key-submit');
  assert.match(await page.locator('#key-error').innerText(), /minimal satu kunci API/);
  await page.fill('#key-input', 'sk-test-aaaa1111');
  assert.equal(await page.locator('#key-count-hint').innerText(), '1 kunci terdeteksi');
  await page.click('#modal-root [data-reveal="key-input"]');
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('#key-input').classList.contains('is-revealed'),
    ),
    true,
    'modal reveal toggles',
  );
  assert.equal(
    await page.locator('#modal-root [data-reveal="key-input"] use').getAttribute('href'),
    '#i-eye-off',
  );
  await page.keyboard.press('Escape');
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('#key-input').classList.contains('is-revealed'),
    ),
    false,
    'reopened modal hides the key again',
  );
  await page.fill('#provider-name', 'OpenAI');
  await page.fill('#provider-prefix', 'openai');
  await page.fill('#provider-ai-model', 'gpt-6.2-sol\ngpt-5');
  await page.fill('#key-input', 'sk-test-aaaa1111');
  // Prefix collision from the backend surfaces as a localized sentence.
  await page.evaluate(async () => {
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'add_provider' && !window.__mock.state.providers.length)
        throw 'PROVIDER_PREFIX_TAKEN';
      return original(cmd, args);
    };
    window.__prefixGuard = () => {
      window.__TAURI__.core.invoke = original;
    };
  });
  await page.click('#key-submit');
  await page.waitForTimeout(140);
  assert.match(
    await page.locator('#key-error').innerText(),
    /ID unik ini sudah dipakai provider lain/,
  );
  await page.evaluate(() => window.__prefixGuard());
  await page.click('#key-submit');
  await page.waitForFunction(() => (window.__mock.state.providers || []).length === 1);
  await page.waitForTimeout(240);
  const call = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'add_provider').at(-1)[1].input,
  );
  assert.equal(call.name, 'OpenAI');
  assert.equal(call.prefix, 'openai');
  assert.equal(call.role, 'ai');
  assert.equal(call.format, 'openai');
  assert.deepEqual(call.models, ['gpt-6.2-sol', 'gpt-5']);
  assert.equal(await page.locator('#modal-root').isVisible(), false, 'modal closes after save');
  assert.equal(
    await page.locator('#providers-ai-grid .provider-card').count(),
    3,
    'custom provider card appears',
  );
  await dismissToasts(page);
  finishApp(app);
});

test('manage models sub-page: brain-cog opens the list, add popup and remove confirm work for builtin + custom', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  // Builtin Google AI provider: list, add popup, duplicate validation, remove confirm.
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-manage-models]').click();
  await page.waitForTimeout(220);
  assert.equal(await page.locator('.provider-models-page').count(), 1);
  assert.equal(await page.locator('#keys-title').innerText(), 'Kelola model');
  assert.equal(
    await page.locator('.provider-model-row').count(),
    3,
    'builtin Google mirrors the 3 Rust default models',
  );
  assert.equal(
    await page.locator('.provider-models-page [data-add-model] use').getAttribute('href'),
    '#i-brain-cog',
    'Tambah model uses the brain-cog icon',
  );
  await page.locator('[data-add-model]').click();
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#model-add-root').isVisible(), true);
  const addBtn = await page.locator('[data-add-model]').boundingBox();
  const headBox = await page.locator('.provider-models-page .provider-detail-head').boundingBox();
  const cardBox = await page.locator('.provider-models-page').boundingBox();
  // All four head insets are uniform: 16px card padding + 1px border = 17px
  // on top/left/right, matching the detail sub-page buttons.
  const backBtn = await page.locator('.provider-models-page .provider-back').boundingBox();
  assert.ok(
    Math.abs(addBtn.y - cardBox.y - 17) <= 1.5 &&
      Math.abs(cardBox.x + cardBox.width - (addBtn.x + addBtn.width) - 17) <= 1.5 &&
      Math.abs(backBtn.y - cardBox.y - 17) <= 1.5 &&
      Math.abs(backBtn.x - cardBox.x - 17) <= 1.5,
    `head buttons sit 17px (16px padding + 1px border) from every card edge: ${JSON.stringify({ addBtn, backBtn, headBox, cardBox })}`,
  );
  // Empty / duplicate validation stays in the popup.
  await page.click('#model-add-submit');
  assert.match(await page.locator('#model-add-error').innerText(), /Model wajib diisi/);
  await page.fill('#model-add-input', 'gemini-3.5-flash-lite');
  await page.click('#model-add-submit');
  assert.match(await page.locator('#model-add-error').innerText(), /sudah ada di provider/);
  await page.fill('#model-add-input', 'gemini-custom-1');
  await page.click('#model-add-submit');
  await page.waitForTimeout(240);
  assert.equal(await page.locator('#model-add-root').isVisible(), false, 'popup closes after save');
  assert.deepEqual(await page.locator('.provider-model-row .provider-model-name').allInnerTexts(), [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.8-flash',
    'gemini-custom-1',
  ]);
  // Per-model check: refresh button sits immediately left of the delete button
  // on every row; clicking it probes just that model and shows a toast + badge.
  const rowBoxes = await page.evaluate(() => {
    const row = document.querySelector('.provider-model-row');
    const check = row.querySelector('[data-model-check]').getBoundingClientRect();
    const del = row.querySelector('.model-remove').getBoundingClientRect();
    return {
      checkRight: check.right,
      delLeft: del.left,
      gap: del.left - check.right,
      checkH: check.height,
      delH: del.height,
    };
  });
  assert.ok(
    rowBoxes.checkRight <= rowBoxes.delLeft && rowBoxes.gap >= 6 && rowBoxes.gap <= 10,
    `model check sits left of delete: ${JSON.stringify(rowBoxes)}`,
  );
  assert.equal(rowBoxes.checkH, 28, 'model check matches the delete button height');
  assert.equal(rowBoxes.delH, 28, 'model delete stays 28px');
  const firstCheck = page.locator('.provider-model-row [data-model-check]').first();
  assert.equal(await firstCheck.locator('use').getAttribute('href'), '#i-refresh');
  await firstCheck.click();
  await page.waitForTimeout(260);
  const checks = await page.evaluate(() =>
    window.__mock.calls.filter((c) => c[0] === 'probe_provider_model').map((c) => c[1]),
  );
  assert.deepEqual(checks.at(-1), { id: 'google', model: 'gemini-3.5-flash-lite' });
  assert.equal(
    await page.locator('.provider-model-row .model-probe-tag').first().innerText(),
    'OK',
    'checked model badge flips to OK',
  );
  assert.match(await page.locator('.toast').last().innerText(), /Model tersedia/);
  await dismissToasts(page);
  // A model the mock reports as missing shows a failure badge + toast.
  await page.locator('[data-add-model]').click();
  await page.waitForTimeout(140);
  await page.fill('#model-add-input', 'gemini-missing-x');
  await page.click('#model-add-submit');
  await page.waitForTimeout(240);
  await page.locator('.provider-model-row [data-model-check]').last().click();
  await page.waitForTimeout(260);
  assert.equal(
    await page.locator('.provider-model-row .model-probe-tag').last().innerText(),
    'Gagal',
  );
  assert.match(await page.locator('.toast').last().innerText(), /Model tidak dapat dipakai/);
  await dismissToasts(page);
  await page.locator('.provider-model-row .model-remove').last().click();
  await page.waitForTimeout(140);
  await page.click('#model-remove-confirm');
  await page.waitForTimeout(240);
  // Remove confirm popup: cancel keeps the model, confirm removes it.
  await page.locator('.provider-model-row .model-remove').last().click();
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#model-remove-root').isVisible(), true);
  assert.equal(await page.locator('#model-remove-name').innerText(), 'gemini-custom-1');
  await page.click('#model-remove-cancel');
  await page.waitForTimeout(140);
  assert.equal(await page.locator('.provider-model-row').count(), 4, 'cancel keeps the model');
  await page.locator('.provider-model-row .model-remove').last().click();
  await page.waitForTimeout(160);
  await page.click('#model-remove-confirm');
  await page.waitForTimeout(240);
  assert.equal(await page.locator('.provider-model-row').count(), 3);
  assert.equal(
    await page.locator('.provider-model-row .provider-model-name').last().innerText(),
    'gemini-3.8-flash',
  );
  // Single-model provider: remove is disabled on the last model.
  await page.locator('[data-models-back]').click();
  await page.waitForTimeout(160);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  await page.locator('#providers-stt-grid [data-open-provider="deepgram-stt"]').click();
  await page.waitForTimeout(180);
  await page.locator('[data-manage-models]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.provider-model-row').count(), 1);
  assert.equal(
    await page.locator('.model-remove').isDisabled(),
    true,
    'last model cannot be removed',
  );
  // The last model can still be checked (STT models use the same per-model flow).
  await page.locator('.provider-model-row [data-model-check]').click();
  await page.waitForTimeout(260);
  const sttCheck = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'probe_provider_model').at(-1)[1],
  );
  assert.deepEqual(sttCheck, { id: 'deepgram-stt', model: 'nova-3' });
  // Deepgram has no key seeded in this test: the check honestly reports NO_KEY.
  assert.equal(await page.locator('.provider-model-row .model-probe-tag').innerText(), 'Gagal');
  assert.match(await page.locator('.toast').last().innerText(), /Belum ada kunci API/);
  await dismissToasts(page);
  await shotPair(page, 'providers-manage-models');
  // Same flow for an STT provider with a key: seed a Deepgram key, re-check the model.
  await page.evaluate(async () => {
    const st = await window.__TAURI__.core.invoke('add_provider_keys', {
      id: 'deepgram-stt',
      raw: 'dg-key-aaaa1111',
    });
    window.__SELA_APP__.applyStatus(st);
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(200);
  await page.locator('.provider-model-row [data-model-check]').click();
  await page.waitForTimeout(260);
  const sttOk = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'probe_provider_model').at(-1)[1],
  );
  assert.deepEqual(sttOk, { id: 'deepgram-stt', model: 'nova-3' });
  assert.equal(await page.locator('.provider-model-row .model-probe-tag').innerText(), 'OK');
  assert.match(await page.locator('.toast').last().innerText(), /Model tersedia/);
  await dismissToasts(page);
  finishApp(app);
});

test('custom provider detail: edit, add model, remove key, delete and model chips', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await addCustomProvider(page, { count: 1 });
  await dismissToasts(page);
  assert.equal(
    await page
      .locator('#providers-ai-grid [data-open-provider="p-custom1"] .provider-name')
      .innerText(),
    'OpenAI',
  );
  await page.locator('#providers-ai-grid [data-open-provider="p-custom1"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('.provider-detail [data-edit-provider]').count(),
    1,
    'Edit button (model management moved to the brain-cog sub-page)',
  );
  assert.equal(
    await page.locator('.provider-detail [data-manage-models]').count(),
    1,
    'Kelola model (brain-cog) button',
  );
  assert.equal(
    await page.locator('.provider-detail [data-manage-models] use').getAttribute('href'),
    '#i-brain-cog',
    'Kelola model uses the brain-cog icon',
  );
  // Provider detail model cards stay read-only (no per-row check/remove/menu).
  assert.equal(await page.locator('.provider-model-cards [data-model-check]').count(), 0);
  assert.equal(await page.locator('.provider-model-cards [data-model-remove]').count(), 0);
  assert.equal(await page.locator('.provider-model-cards [data-provider-menu]').count(), 0);
  // Provider actions live in the ellipsis-vertical dropdown for custom providers too.
  assert.equal(
    await page.locator('.provider-detail [data-provider-menu] use').getAttribute('href'),
    '#i-ellipsis-vertical',
  );
  await page.locator('.provider-detail [data-provider-menu]').click();
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('[data-provider-menu-pop="p-custom1"] [data-delete-provider]').count(),
    1,
    'Delete provider item in the menu',
  );
  await shotPair(page, 'providers-provider-menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  assert.equal(await page.locator('.provider-model-cards .provider-model-row').count(), 2);
  assert.equal(
    await page.locator('.provider-model-cards .provider-model-row.is-on').count(),
    2,
    'both models active',
  );
  assert.equal(await page.locator('.kcard').count(), 1);
  assert.equal(await page.locator('.key-tail').innerText(), '…1111');
  await shotPair(page, 'providers-detail-custom');
  // Brain-cog sub-page + add model popup screenshot pair.
  await page.locator('.provider-detail [data-manage-models]').click();
  await page.waitForTimeout(180);
  await page.locator('[data-add-model]').click();
  await page.waitForTimeout(160);
  await shotPair(page, 'providers-add-model');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);
  await page.locator('[data-models-back]').click();
  await page.waitForTimeout(160);
  // Edit opens the modal prefilled with the provider and role buttons hidden.
  await page.locator('.provider-detail [data-provider-menu]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="p-custom1"] [data-edit-provider]').click();
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#modal-title').innerText(), 'Edit provider');
  assert.equal(await page.locator('#provider-name').inputValue(), 'OpenAI');
  assert.equal(await page.locator('#provider-prefix').inputValue(), 'openai');
  assert.equal(await page.locator('#provider-ai-model').inputValue(), 'gpt-6.2-sol\ngpt-5');
  assert.equal(
    await page.locator('[data-provider-role="ai"]').isVisible(),
    false,
    'role is fixed after creation',
  );
  await page.fill('#provider-name', 'OpenAI Renamed');
  await page.fill('#provider-ai-model', 'gpt-6.2-sol\ngpt-5\ngpt-4o-mini');
  await page.click('#key-submit');
  await page.waitForFunction(
    () => (window.__mock.state.providers[0] || {}).name === 'OpenAI Renamed',
  );
  await page.waitForTimeout(220);
  const update = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'update_provider').at(-1)[1],
  );
  assert.equal(update.id, 'p-custom1');
  assert.equal(update.input.name, 'OpenAI Renamed');
  assert.deepEqual(update.input.models, ['gpt-6.2-sol', 'gpt-5', 'gpt-4o-mini']);
  assert.equal(await page.locator('.provider-detail .provider-name').innerText(), 'OpenAI Renamed');
  assert.equal(await page.locator('.provider-model-cards .provider-model-row').count(), 3);
  await dismissToasts(page);
  // Remove a key from the custom provider.
  await page.locator('.provider-detail .key-remove').click();
  await page.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'remove_provider_key'));
  await page.waitForTimeout(200);
  const rem = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'remove_provider_key').at(-1)[1],
  );
  assert.equal(rem.id, 'p-custom1');
  assert.equal(rem.index, 1);
  assert.equal(await page.locator('.provider-detail .kcard').count(), 0);
  assert.equal(
    await page.locator('.provider-detail .key-source-note').innerText(),
    'Belum ada kunci.',
  );
  await dismissToasts(page);
  // Delete opens the confirmation popup; confirm removes the provider and returns to the grid.
  await page.locator('.provider-detail [data-provider-menu]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="p-custom1"] [data-delete-provider]').click();
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#provider-remove-root').isVisible(), true);
  assert.equal(await page.locator('#provider-remove-name').innerText(), 'OpenAI Renamed');
  await page.click('#provider-remove-cancel');
  await page.waitForTimeout(140);
  assert.equal(await page.locator('.provider-detail').count(), 1, 'cancel keeps the provider');
  await page.locator('.provider-detail [data-provider-menu]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-provider-menu-pop="p-custom1"] [data-delete-provider]').click();
  await page.waitForTimeout(160);
  await page.click('#provider-remove-confirm');
  await page.waitForFunction(() => (window.__mock.state.providers || []).length === 0);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.provider-detail').count(), 0, 'returns to grid after delete');
  assert.equal(await page.locator('#providers-ai-grid .provider-card').count(), 2);
  assert.match(await page.locator('.toast').last().innerText(), /Provider dihapus/);
  await dismissToasts(page);
  finishApp(app);
});

test('builtin DeepSeek and Deepgram keys: add and remove per provider', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await page.locator('#providers-stt-grid [data-open-provider="deepgram-stt"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-add-key-builtin="deepgram-stt"]').click();
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#provider-fields').isVisible(),
    false,
    'builtin key modal hides provider fields',
  );
  assert.equal(await page.locator('#key-input-label').innerText(), 'Kunci API');
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'key-input',
  );
  await page.fill('#key-input', 'dg-key-aaaa1111 dg-key-bbbb2222');
  await page.click('#key-submit');
  await page.waitForFunction(() =>
    window.__mock.calls.some((c) => c[0] === 'add_provider_keys' && c[1].id === 'deepgram-stt'),
  );
  await page.waitForTimeout(240);
  const add = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'add_provider_keys').at(-1)[1],
  );
  assert.equal(add.raw, 'dg-key-aaaa1111 dg-key-bbbb2222');
  // Switching back to the grid shows the Deepgram card with 2 keys.
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  assert.match(
    await page.locator('#providers-stt-grid [data-open-provider="deepgram-stt"]').innerText(),
    /2 kunci/,
  );
  await page.locator('#providers-stt-grid [data-open-provider="deepgram-stt"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.kcard').count(), 2, 'Deepgram key cards');
  await page.locator('.kcard .key-remove').first().click();
  await page.waitForFunction(() =>
    window.__mock.calls.some((c) => c[0] === 'remove_provider_key' && c[1].id === 'deepgram-stt'),
  );
  await page.waitForTimeout(220);
  assert.equal(await page.locator('.kcard').count(), 1, 'one Deepgram key left');
  await dismissToasts(page);
  finishApp(app);
});

test('Google key modal adds to the Google pool from its detail sub-page; light/dark close button', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  await page.click('[data-add-key-google]');
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#provider-fields').isVisible(),
    false,
    'google key modal hides provider fields',
  );
  assert.equal(await page.locator('#modal-title').innerText(), 'Tambah kunci');
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'key-input',
  );
  // Alt+digit inside the modal input never switches views.
  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#view-keys').getAttribute('aria-hidden'), 'false');
  await page.fill('#key-input', 'testkey-cccc3333');
  assert.equal(await page.locator('#key-count-hint').innerText(), '1 kunci terdeteksi');
  // Close button in both themes.
  await applyTheme(page, 'light');
  const lightClose = await assertPopupClose(
    page,
    '#modal-root',
    '#modal-close',
    'key modal (light)',
  );
  const lightCard = await page.evaluate(
    () => getComputedStyle(document.querySelector('#modal-root .key-sheet')).backgroundColor,
  );
  assert.notEqual(
    lightClose.bg,
    lightCard,
    'light close button background differs from dialog surface',
  );
  await auditIcons(page, 'key-modal-light');
  // Pair capture: dark first, light second (shotPair restores the starting theme each time).
  await applyTheme(page, 'dark');
  await shotPair(page, 'providers-modal-key');
  await applyTheme(page, 'light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.click('#key-submit');
  await page.waitForFunction(() => window.__mock.state.keys.length === 2);
  await page.waitForTimeout(260);
  assert.equal(await page.locator('.key-grid .kcard').count(), 2, 'key cards inside Google detail');
  assert.deepEqual(await page.locator('.key-card .key-tail').allInnerTexts(), ['…aaaa', '…3333']);
  await dismissToasts(page);
  // Modal cancel button and backdrop close without saving.
  await page.click('[data-add-key-google]');
  await page.waitForTimeout(100);
  await page.click('#modal-cancel');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#modal-root').isVisible(), false, 'cancel closes modal');
  await page.click('[data-add-key-google]');
  await page.waitForTimeout(100);
  await page.locator('#modal-root').dispatchEvent('mousedown');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#modal-root').isVisible(), false, 'backdrop closes modal');
  assert.equal(await page.evaluate(() => window.__mock.state.keys.length), 2);
  finishApp(app);
});

test('unique ID defaults to the provider slug and is unique per role', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  // Built-in slugs are taken per role: google AI -> google-2, deepseek AI -> deepseek-2.
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'openai',
    'openai is still free for AI',
  );
  await page.click('[data-format-choice="provider-ai-format"][data-value="anthropic"]');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'anthropic',
    'slug follows the chosen provider',
  );
  await page.click('[data-format-choice="provider-ai-format"][data-value="google"]');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'google-2',
    'builtin google AI slug gets a -2 suffix',
  );
  await page.click('[data-format-choice="provider-ai-format"][data-value="deepseek"]');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'deepseek-2',
    'builtin deepseek AI slug gets a -2 suffix',
  );
  // Typed value is kept when the provider changes.
  await page.fill('#provider-prefix', 'my-gateway');
  await page.click('[data-format-choice="provider-ai-format"][data-value="openai"]');
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'my-gateway',
    'user-typed unique ID is never overwritten',
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  // STT role defaults to the STT provider slug; deepgram STT builtin is taken -> deepgram-2.
  await page.click('#providers-stt-group [data-add-provider-role="stt"]');
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'openai',
    'openai is free for STT too',
  );
  await page.click('[data-format-choice="provider-ai-format"][data-value="deepgram"]');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#provider-prefix').inputValue(), 'deepgram-2');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  // Add an AI OpenAI provider and an STT OpenAI Audio provider: both use the openai slug (role-namespaced ids).
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  await page.fill('#provider-name', 'OpenAI');
  await page.fill('#provider-ai-model', 'gpt-6.2-sol');
  await page.fill('#key-input', 'sk-test-aaaa1111');
  await page.click('#key-submit');
  await page.waitForFunction(() => (window.__mock.state.providers || []).length === 1);
  await page.waitForTimeout(240);
  await dismissToasts(page);
  await page.click('#providers-stt-group [data-add-provider-role="stt"]');
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'openai',
    'AI slug does not block the STT role',
  );
  await page.fill('#provider-name', 'OpenAI Audio');
  await page.fill('#provider-ai-model', 'gpt-transcribe');
  await page.fill('#key-input', 'sk-test-bbbb2222');
  await page.click('#key-submit');
  await page.waitForFunction(() => (window.__mock.state.providers || []).length === 2);
  await page.waitForTimeout(240);
  const providers = await page.evaluate(() =>
    window.__mock.state.providers.map((p) => `${p.role}:${p.prefix}`),
  );
  assert.deepEqual(providers, ['ai:openai', 'stt:openai'], 'same slug allowed across roles');
  await dismissToasts(page);
  // A second AI provider with the taken slug is rejected with a localized message.
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#provider-prefix').inputValue(),
    'openai-2',
    'per-role collision picks the next free slug',
  );
  await page.fill('#provider-prefix', 'openai');
  await page.fill('#provider-name', 'OpenAI duplicate');
  await page.fill('#provider-ai-model', 'gpt-6.2-sol');
  await page.fill('#key-input', 'sk-test-cccc3333');
  await page.click('#key-submit');
  await page.waitForTimeout(300);
  assert.equal(
    await page.locator('#modal-root').isVisible(),
    true,
    'modal stays open on collision',
  );
  assert.match(
    await page.locator('#key-error').innerText(),
    /ID unik ini sudah dipakai provider lain/,
  );
  await page.keyboard.press('Escape');
  await dismissToasts(page);
  finishApp(app);
});

test('provider list follows English locale and re-translates add buttons', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys');
  assert.equal(await page.locator('#keys-title').innerText(), 'Provider');
  assert.equal(await page.locator('#providers-ai-group h3').innerText(), 'AI provider');
  assert.equal(
    await page.locator('#providers-ai-group [data-add-provider-role="ai"]').innerText(),
    'Add AI provider',
  );
  assert.equal(
    await page.locator('#providers-stt-group [data-add-provider-role="stt"]').innerText(),
    'Add STT provider',
  );
  await page.evaluate(() => {
    window.__mock.setSettings({ ui_language: 'id' });
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#providers-stt-group [data-add-provider-role="stt"]').innerText(),
    'Tambah provider STT',
    'add-provider button re-translates back to Indonesian',
  );
  await page.evaluate(() => {
    window.__mock.setSettings({ ui_language: 'en' });
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#providers-stt-group [data-add-provider-role="stt"]').innerText(),
    'Add STT provider',
    'add-provider button re-translates for English',
  );
  await auditIcons(page, 'keys-en');
  finishApp(app);
});

test('every AI and STT format choice fills its defaults and the base URL accepts only safe schemes', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'keys', 340);
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForTimeout(140);
  const aiFormats = {
    openai: ['https://api.openai.com/v1', 'gpt-6.2-sol', 'openai'],
    anthropic: ['https://api.anthropic.com/v1', 'claude-sonnet-5-6', 'anthropic'],
    google: ['https://generativelanguage.googleapis.com/v1beta', 'gemini-3.5-flash-lite', 'google'],
    deepseek: ['https://api.deepseek.com', 'deepseek-flash', 'deepseek'],
  };
  for (const [format, [url, model, prefix]] of Object.entries(aiFormats)) {
    await page.click(`[data-format-choice="provider-ai-format"][data-value="${format}"]`);
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#provider-ai-url').inputValue(), url, `${format} base URL`);
    assert.equal(await page.locator('#provider-ai-model').inputValue(), model, `${format} model`);
    assert.ok(
      (await page.locator('#provider-prefix').inputValue()) === prefix ||
        (await page.locator('#provider-prefix').inputValue()).startsWith(prefix + '-'),
      `${format} prefix`,
    );
  }
  // Base URL validation: public http, ftp and non-loopback ws are rejected.
  await page.fill('#provider-name', 'Probe');
  await page.fill('#provider-prefix', 'probe');
  await page.fill('#key-input', 'sk-test-aaaa1111');
  for (const bad of ['http://example.com/v1', 'ftp://example.com/v1', 'ws://example.com/ws']) {
    await page.fill('#provider-ai-url', bad);
    await page.click('#key-submit');
    await page.waitForTimeout(60);
    assert.match(
      await page.locator('#key-error').innerText(),
      /Base URL harus diawali https/,
      `${bad} is rejected`,
    );
  }
  // https is accepted; submit succeeds and closes the modal.
  await page.fill('#provider-ai-url', 'https://example.com/v1');
  await page.click('#key-submit');
  await page.waitForFunction(() => document.querySelector('#modal-root').hidden === true);
  const call = await page.evaluate(
    () => window.__mock.calls.filter((c) => c[0] === 'add_provider').at(-1)[1],
  );
  assert.equal(call.input.name, 'Probe');
  assert.equal(call.input.base_url, 'https://example.com/v1');
  // STT role: four STT formats with their defaults (same provider-ai-* fields).
  await page.evaluate(() => window.__SELA_APP__.renderAll());
  await page.click('#providers-stt-group [data-add-provider-role="stt"]');
  await page.waitForTimeout(140);
  const sttFormats = {
    openai: ['https://api.openai.com/v1', 'gpt-transcribe'],
    google: ['wss://generativelanguage.googleapis.com/ws/', 'models/gemini-transcribe-live-1'],
    deepseek: ['https://api.deepseek.com/v1', 'deepseek-asr'],
    deepgram: ['https://api.deepgram.com', 'nova-3'],
  };
  for (const [format, [url, model]] of Object.entries(sttFormats)) {
    await page.click(`[data-format-choice="provider-ai-format"][data-value="${format}"]`);
    await page.waitForTimeout(80);
    assert.ok(
      (await page.locator('#provider-ai-url').inputValue()).startsWith(url),
      `${format} base URL`,
    );
    assert.equal(await page.locator('#provider-ai-model').inputValue(), model, `${format} model`);
  }
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#modal-root').hidden === true);
  await dismissToasts(page);
  finishApp(app);
});
