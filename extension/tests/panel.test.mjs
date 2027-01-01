import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
const SELA_ORIGIN = 'chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb';

const folder = resolve(import.meta.dirname, '..');
test('Manifest V3: fixed public identity, no cookies, no microphone or all-sites permissions', () => {
  const manifest = JSON.parse(readFileSync(`${folder}/manifest.json`));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.sort(), [
    'activeTab',
    'scripting',
    'sidePanel',
    'storage',
    'tabCapture',
  ]);
  // Loopback WebSocket needs no host permission (CSP scopes connect-src to 127.0.0.1:43127).
  assert.ok(!(manifest.host_permissions || []).length);
  assert.ok(!manifest.content_scripts);
  const id = createHash('sha256')
    .update(Buffer.from(manifest.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (n) => String.fromCharCode(parseInt(n, 16) + 97));
  assert.equal('chrome-extension://' + id, SELA_ORIGIN);
  for (const path of [
    ...Object.values(manifest.icons),
    manifest.background.service_worker,
    manifest.side_panel.default_path,
  ])
    assert.ok(readFileSync(`${folder}/${path}`).length);
});

test(
  'unpacked Chrome: no cloud until Start, default Indonesian, settings persist, standalone demo and original toggle work',
  { timeout: 24000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const errors = [],
      sockets = [],
      remote = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('websocket', (ws) => sockets.push(ws.url()));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) remote.push(r.url());
    });
    await page.goto(SELA_ORIGIN + '/panel.html');
    await page.setViewportSize({ width: 340, height: 770 });
    const el = (id) => page.locator('#' + id);
    await el('tryDemo').waitFor();
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontSize), '14px');
    assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /^DM,/);
    assert.equal(await el('target').inputValue(), 'id');
    assert.equal(await el('host').inputValue(), 'auto');
    await el('mainAction').click();
    await el('notice').waitFor();
    assert.match(await el('notice').innerText(), /TikTok LIVE/);
    await el('host').selectOption('ko');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#host').value === 'ko');
    await el('tryDemo').click();
    await el('hostText').waitFor();
    assert.match(await el('hostText').textContent(), /lagu|akustik/i);
    assert.match(await el('mode').innerText(), /demo/i);
    assert.ok(await el('demoCaret').isVisible(), 'Demo target dropdown must have a visible cue');
    assert.ok((await page.locator('#feed .post').count()) >= 3);
    assert.ok(await el('hostOriginal').isVisible());
    await el('originalButton').click();
    assert.ok(!(await el('hostOriginal').isVisible()));
    await el('originalButton').click();
    await el('settingsButton').click();
    await el('settings').waitFor();
    await el('size').selectOption('large');
    await el('saveSettings').click();
    await el('historyButton').click();
    await el('history').waitFor();
    await page.keyboard.press('Escape');
    await el('mainAction').click();
    await el('tryDemo').waitFor();
    assert.equal(await page.locator('#feed .post').count(), 0);
    assert.equal(await el('hostText').textContent(), '');
    await el('helpButton').click();
    await el('help').waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(sockets, []);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    const stored = await page.evaluate(() => chrome.storage.local.get(null));
    assert.doesNotMatch(JSON.stringify(stored), /akustik|Mina|h1|GEMINI_API_KEY/);
    for (const w of [320, 380, 480]) {
      await page.setViewportSize({ width: w, height: 620 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await el('tryDemo').click();
      await el('hostText').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await el('mainAction').click();
    }
  },
);

test(
  'source switches and host select lock while a session runs and unlock when idle',
  { timeout: 24000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(SELA_ORIGIN + '/panel.html');
    const el = (id) => page.locator('#' + id);
    await page.waitForFunction(() => document.querySelectorAll('#host option').length > 0);
    await el('tryDemo').waitFor();
    const state = async () => ({
      audio: await el('audio').isDisabled(),
      chat: await el('chat').isDisabled(),
      host: await el('host').isDisabled(),
    });
    assert.deepEqual(await state(), { audio: false, chat: false, host: false });
    await el('tryDemo').click();
    await el('mode').waitFor();
    assert.deepEqual(await state(), { audio: true, chat: true, host: true });
    await el('mainAction').click();
    await el('tryDemo').waitFor();
    assert.deepEqual(await state(), { audio: false, chat: false, host: false });
    await el('audio').uncheck();
    assert.equal(await el('host').isDisabled(), true, 'host select follows audio off');
    await el('audio').check();
    assert.equal(await el('host').isDisabled(), false);
  },
);

test(
  'route chip shows the whole host language on a 320/360px side panel, never an ellipsis',
  { timeout: 24000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(SELA_ORIGIN + '/panel.html');
    await page.locator('#tryDemo').waitFor();
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
    // The chip must carry one label: "Otomatis · Indonesia" needs 131px but the chip has ~114px at 360px.
    assert.doesNotMatch(
      readFileSync(`${folder}/panel.js`, 'utf8'),
      /\$\('liveHost'\)\.textContent\s*=[^\n]*·/,
      'route chip must not compose a "Otomatis · <language>" label, it ellipsises on narrow side panels',
    );
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll('#host option')]
        .map((o) => o.textContent.trim())
        .filter(Boolean),
    );
    assert.ok(labels.length >= 12, `every host language label is covered, got ${labels.length}`);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 700 });
      const rows = await page.evaluate((list) => {
        document.getElementById('live').hidden = false;
        document.getElementById('idle').hidden = true;
        const host = document.getElementById('liveHost');
        return list.map((text) => {
          host.textContent = text;
          const box = host.getBoundingClientRect();
          return {
            text,
            clip: host.scrollWidth > host.clientWidth + 0.5,
            shown: box.width > 0 && host.scrollWidth > 0,
            room: +(host.clientWidth - host.scrollWidth).toFixed(1),
          };
        });
      }, labels);
      for (const row of rows) {
        assert.ok(row.shown, `${width}px: #liveHost has no layout`);
        assert.ok(
          !row.clip,
          `${width}px: route chip truncates "${row.text}" (${row.room}px of room)`,
        );
      }
    }
  },
);

test('demo displays real Indonesian and English example pairs for comments, never the original as a fallback', async () => {
  const { examples } = await import('../demo.js');
  const id = examples(0, 'id'),
    en = examples(0, 'en');
  assert.equal(id.comments[0].translation, 'Suaramu menenangkan banget 🥹');
  assert.equal(en.comments[0].translation, 'Your voice is so soothing 🥹');
  assert.equal(id.comments[2].translation, 'Judul lagunya apa? 🎸');
  assert.notEqual(id.hosts[0].translation, id.hosts[0].text);
});

test(
  'the narrow panel previews local Lora styles, saves them over v1 settings and respects cancel and reduced motion',
  { timeout: 23000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const p = await context.newPage();
    p.setDefaultTimeout(2900);
    const errors = [],
      remote = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    p.on('request', (r) => {
      if (!r.url().startsWith(SELA_ORIGIN)) remote.push(r.url());
    });
    const el = (id) => p.locator('#' + id);
    await p.setViewportSize({ width: 334, height: 551 });
    await p.goto(SELA_ORIGIN + '/panel.html');
    await p.evaluate(async () =>
      chrome.storage.local.set({
        settings: {
          host: 'ko',
          target: 'id',
          audio: true,
          chat: true,
          overlay: true,
          original: false,
          size: 'medium',
        },
      }),
    );
    await p.reload();
    await p.waitForFunction(() => document.getElementById('host').value === 'ko');
    await el('settingsButton').click();
    assert.equal(await p.locator('input[name=motion]:checked').count(), 1);
    assert.ok(await el('motionWord').isChecked());
    assert.equal(await el('position').inputValue(), 'auto');
    await p.waitForFunction(() =>
      [...document.fonts].some((f) => f.family.includes('Lora') && f.status === 'loaded'),
    );
    const bottom = () =>
      el('sampleText').evaluate(
        (n) => n.parentElement.getBoundingClientRect().bottom - n.getBoundingClientRect().bottom,
      );
    const bits = () => el('sampleText').locator('[data-bit]').count();
    const words = await bits();
    assert.ok(words >= 2 && words < 8);
    const y = await bottom();
    await p.locator('label[for=motionLetter]').click();
    await el('pace').selectOption('slow');
    await el('position').selectOption('high');
    await el('size').selectOption('large');
    assert.ok((await bits()) > words);
    assert.ok((await bottom()) > y + 5);
    await el('replaySample').click();
    assert.ok(
      await el('sampleText').evaluate((n) =>
        Array.from(n.querySelectorAll('[data-bit]')).some(
          (b) => getComputedStyle(b).opacity === '0',
        ),
      ),
    );
    await p.locator('label[for=motionInstant]').click();
    assert.ok(await el('pace').isDisabled());
    await p.locator('label[for=motionLetter]').click();
    assert.ok(await el('pace').isEnabled());
    await el('theme').selectOption('dark');
    for (const width of [360, 320, 290, 380]) {
      await p.setViewportSize({ width, height: 532 });
      assert.ok(
        await el('settings').evaluate(
          (d) => d.scrollWidth - d.clientWidth < 2 && d.getBoundingClientRect().right <= innerWidth,
        ),
      );
      assert.ok(
        await el('saveSettings').evaluate((b) => b.getBoundingClientRect().bottom <= innerHeight),
      );
    }
    await el('saveSettings').click();
    assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark');
    await p.reload();
    await p.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await el('settingsButton').click();
    assert.ok(await el('motionLetter').isChecked());
    assert.equal(await el('pace').inputValue(), 'slow');
    assert.equal(await el('size').inputValue(), 'large');
    assert.equal(await el('position').inputValue(), 'high');
    assert.ok(!(await el('showOriginal').isChecked()));
    await el('overlay').uncheck();
    assert.ok(!(await el('sampleText').isVisible()));
    await p.keyboard.press('Escape');
    await el('settingsButton').click();
    assert.ok(await el('overlay').isChecked());
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await el('reducedHint').waitFor();
    await el('replaySample').click();
    assert.equal(await el('sampleText').getAttribute('data-motion'), 'instant');
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
  },
);

test('offline script includes long and short phrases and adds comments in between, not only on a host turn', async () => {
  const { examples, PERIOD, LENGTH } = await import('../demo.js');
  const first = examples(0, 'id'),
    later = examples(PERIOD - 100, 'id'),
    next = examples(PERIOD, 'id');
  assert.ok(first.hosts[0].translation.length > 40);
  assert.equal(first.hosts.length, later.hosts.length);
  assert.ok(later.comments.length > first.comments.length);
  assert.ok(next.hosts.at(-1).translation.length <= 15);
  assert.equal(examples(LENGTH, 'en').hosts.length, LENGTH / PERIOD);
});

test(
  'unpacked dialog fades just the clipped edges including one pixel, resizes, and keeps both actions clear',
  { timeout: 18000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const p = await context.newPage();
    p.setDefaultTimeout(2500);
    await p.setViewportSize({ width: 360, height: 461 });
    await p.goto(SELA_ORIGIN + '/panel.html');
    await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
    const el = (id) => p.locator('#' + id),
      view = el('settingsContent');
    await el('settingsButton').click();
    await el('sampleStage').waitFor();
    await el('settings').evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
    const edges = async (top, bottom) => {
      await p.waitForFunction(
        ([t, b]) => {
          const v = document.querySelector('#settingsContent');
          return v.hasAttribute('data-fade-top') === t && v.hasAttribute('data-fade-bottom') === b;
        },
        [top, bottom],
      );
      const mask = await view.evaluate((v) => getComputedStyle(v).maskImage);
      if (top || bottom) assert.match(mask, /linear-gradient/);
      else assert.equal(mask, 'none');
    };
    assert.equal(
      await view.evaluate((n) => n.offsetWidth - n.clientWidth),
      0,
      'no gutter, even with classic scrollbars',
    );
    const buttons = async () => [
      await el('settingsTitle').boundingBox(),
      await el('saveSettings').boundingBox(),
    ];
    const start = await buttons();
    for (const id of ['settings', 'settingsTitle', 'sampleStage', 'saveSettings']) {
      const b = await el(id).boundingBox();
      assert.ok(Math.abs(b.x + b.width / 2 - 180) < 0.6, id);
    }
    await edges(false, true);
    await view.evaluate((v) => (v.scrollTop = 1));
    await edges(true, true);
    await view.evaluate((v) => (v.scrollTop = v.scrollHeight - v.clientHeight - 1));
    await edges(true, true);
    await view.hover();
    await p.mouse.wheel(0, 800);
    await edges(true, false);
    assert.deepEqual(await buttons(), start);
    await el('vocabulary').locator('summary').click();
    await p.waitForFunction(
      () =>
        document.querySelector('#terms').getBoundingClientRect().bottom <=
        document.querySelector('#settingsContent').getBoundingClientRect().bottom,
    );
    await el('terms').fill('Tokyo, Aoi');
    await view.focus();
    await p.keyboard.press('Home');
    await edges(false, true);
    await el('vocabulary').locator('summary').click();
    await el('overlay').uncheck();
    await edges(false, false);
    await el('overlay').check();
    await edges(false, true);
    await p.setViewportSize({ width: 360, height: 960 });
    await edges(false, false);
    const gap = await view.evaluate((n) => {
      n.style.maxHeight = n.scrollHeight - 1 + 'px';
      return n.scrollHeight - n.clientHeight;
    });
    assert.equal(gap, 1);
    await edges(false, true);
    await view.evaluate((v) => (v.scrollTop = 1));
    await edges(true, false);
    await view.evaluate((v) => v.style.removeProperty('max-height'));
    await edges(false, false);
    await p.keyboard.press('Escape');
  },
);

test('a theme change previews in the dialog; Escape discards it, Save applies it', async (t) => {
  const c = await chromium.launchPersistentContext('', {
    locale: 'id-ID',
    channel: 'chromium',
    headless: true,
    colorScheme: 'dark',
    args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
  });
  t.after(() => c.close());
  const p = await c.newPage();
  p.setDefaultTimeout(2600);
  await p.goto(SELA_ORIGIN + '/panel.html');
  await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await p.click('#settingsButton');
  const theme = () => p.locator('html').getAttribute('data-theme');
  assert.equal(await theme(), 'dark');
  await p.selectOption('#theme', 'light');
  assert.equal(await theme(), 'light');
  assert.equal(
    await p.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.theme),
    undefined,
  );
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await p.click('#settingsButton');
  assert.equal(await p.inputValue('#theme'), 'auto');
  await p.selectOption('#theme', 'light');
  await p.click('#saveSettings');
  await p.reload();
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'light');
});

test('navigating a short popup by keyboard keeps the whole selected segment outside the fade', async (t) => {
  const c = await chromium.launchPersistentContext('', {
    locale: 'id-ID',
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
  });
  t.after(() => c.close());
  const p = await c.newPage();
  p.setDefaultTimeout(2500);
  await p.setViewportSize({ width: 305, height: 309 });
  await p.goto(SELA_ORIGIN + '/panel.html');
  await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await p.click('#settingsButton');
  await p.locator('#replaySample').focus();
  await p.keyboard.press('Tab');
  const focus = await p.evaluate(() => {
    const active = document.activeElement,
      view = document.querySelector('#settingsContent');
    const rect = active.nextElementSibling.getBoundingClientRect(),
      scroll = view.getBoundingClientRect();
    return { id: active.id, gap: scroll.bottom - rect.bottom };
  });
  assert.equal(focus.id, 'motionWord');
  assert.ok(focus.gap >= 23, `focused label inside bottom fade: ${focus.gap}px`);
});

test(
  'short extension: setup scrolls between fixed actions with an auto-hiding thumb, not an extra page scrollbar',
  { timeout: 11000 },
  async (t) => {
    const c = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => c.close());
    const p = await c.newPage();
    p.setDefaultTimeout(2600);
    await p.setViewportSize({ width: 336, height: 365 });
    await p.goto(SELA_ORIGIN + '/panel.html');
    const view = p.locator('#idle'),
      action = p.locator('#mainAction');
    await p.waitForSelector('#host option', { state: 'attached' });
    const first = await action.boundingBox();
    assert.ok(first.y + first.height < 365, 'primary action visible before scrolling');
    assert.equal(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0);
    const before = await view.evaluate((v) => [
      v.scrollHeight - v.clientHeight,
      v.offsetWidth - v.clientWidth,
    ]);
    assert.ok(before[0] > 20);
    await view.hover();
    await p.mouse.wheel(0, 340);
    await p.waitForFunction(() => document.querySelector('#idle').hasAttribute('data-fade-top'));
    assert.equal(await p.locator('[data-scrolling]').count(), 1);
    assert.deepEqual(await action.boundingBox(), first);
    assert.ok(await p.locator('#settingsButton').isVisible());
    await p.waitForTimeout(2350);
    assert.equal(await p.locator('[data-scrolling]').count(), 0);
    assert.equal(
      await view.evaluate((v) => getComputedStyle(v, '::-webkit-scrollbar-thumb').backgroundColor),
      'rgba(0, 0, 0, 0)',
    );
    assert.deepEqual(
      await view.evaluate((v) => [v.scrollHeight - v.clientHeight, v.offsetWidth - v.clientWidth]),
      before,
    );
    await p.setViewportSize({ width: 336, height: 795 });
    await p.waitForFunction(() => !document.querySelector('#idle').hasAttribute('data-fade-top'));
    assert.equal(await view.evaluate((v) => v.scrollHeight - v.clientHeight), 0);
    const route = await p.locator('#idle .route').boundingBox();
    assert.ok(Math.abs(route.width / 2 + route.x - 168) < 0.6);
    await p.click('#tryDemo');
    await p.setViewportSize({ width: 300, height: 294 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0);
    const panel = p.locator('#panel');
    assert.ok(await panel.evaluate((n) => n.scrollHeight > n.clientHeight));
    await p.mouse.move(22, 19);
    await p.mouse.wheel(0, 200);
    await p.waitForFunction(() => document.querySelector('#panel').hasAttribute('data-scrolling'));
    assert.equal(await p.locator('#feed[data-scrolling]').count(), 0);
    await p.waitForTimeout(2320);
    assert.equal(await p.locator('[data-scrolling]').count(), 0);
  },
);

test(
  'extension panel renders commenter profile pictures over https/local assets, upgrades lazy avatars, and falls back to clean alphanumeric initials on missing/broken photos',
  { timeout: 18000 },
  async (t) => {
    const manifest = JSON.parse(readFileSync(`${folder}/manifest.json`));
    assert.match(
      manifest.content_security_policy.extension_pages,
      /img-src 'self' data: https:\/\/\*\.tiktokcdn\.com/,
    );
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAADklEQVR42mNk+M9QzwAEAAmGAYCF+yOnAAAAAElFTkSuQmCC',
      'base64',
    );
    const spacerPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    );
    const c = await chromium.launchPersistentContext('', {
      locale: 'id-ID',
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => c.close());
    await c.route('https://p16-sign-sg.tiktokcdn.com/**', (route) => {
      const u = route.request().url();
      if (u.endsWith('/ok.png') || u.endsWith('/lazy.png'))
        return route.fulfill({ status: 200, contentType: 'image/png', body: validPng });
      if (u.endsWith('/spacer.png'))
        return route.fulfill({ status: 200, contentType: 'image/png', body: spacerPng });
      return route.fulfill({ status: 404, body: '' });
    });
    const p = await c.newPage();
    p.setDefaultTimeout(3000);
    await p.goto(SELA_ORIGIN + '/panel.html');
    await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
    await p.click('#tryDemo');
    // The scripted demo reveals luna.sun's reply a beat after the first three.
    await p.waitForFunction(
      () =>
        [...document.querySelectorAll('#feed .post .author')].some(
          (n) => n.textContent === 'luna.sun',
        ),
      null,
      { timeout: 9000 },
    );
    const demoState = await p.evaluate(async () => {
      const cards = [...document.querySelectorAll('#feed .post')];
      const yuki = cards.find((n) => n.querySelector('.author')?.textContent === 'yuki.sora');
      const luna = cards.find((n) => n.querySelector('.author')?.textContent === 'luna.sun');
      const img = yuki?.querySelector('.pic img');
      if (img && !img.complete)
        await new Promise((r) => {
          img.onload = img.onerror = r;
        });
      return {
        yukiLoaded: Boolean(
          img &&
          img.complete &&
          img.naturalWidth > 4 &&
          getComputedStyle(img).objectFit === 'cover',
        ),
        lunaInitial: luna?.querySelector('.pic')?.textContent,
        lunaNoImg: !luna?.querySelector('.pic img'),
      };
    });
    assert.deepEqual(demoState, { yukiLoaded: true, lunaInitial: 'L', lunaNoImg: true });

    // A live session needs an activeTab grant, which only a real user action can
    // give. Everything else is real here: Session, the loopback bridge, the
    // content script on the mocked LIVE page and the panel's own rendering.
    const { WebSocketServer } = await import('./vendor/ws/wrapper.mjs');
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 43127 });
    t.after(() => new Promise((r) => wss.close(r)));
    wss.on('connection', (ws) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw);
        if (msg.type === 'start') ws.send(JSON.stringify({ type: 'ready' }));
        if (msg.type === 'chat')
          for (const r of msg.rows)
            ws.send(JSON.stringify({ type: 'result', id: r.id, text: 'ID:' + r.text }));
      });
    });
    const liveTab = await c.newPage();
    await c.route('https://www.tiktok.com/@purxviola_/live', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><video style="width:400px;height:600px;display:block"></video>
      <section data-e2e="live-chat-container" style="width:320px;height:500px;overflow:auto">
        <div data-e2e="chat-message"><span class="SpanAvatar"><img src="https://p16-sign-sg.tiktokcdn.com/ok.png" style="width:28px;height:28px"></span><span data-e2e="message-owner-name">RASYID</span><span class="break-words">Hello there</span></div>
        <div data-e2e="chat-message"><span class="SpanAvatar"><img src="https://p16-sign-sg.tiktokcdn.com/broken.png" style="width:28px;height:28px"></span><span data-e2e="message-owner-name">💫 Anima 💕</span><span class="break-words">Nice stream</span></div>
        <div data-e2e="chat-message"><span class="SpanAvatar"><img src="https://p16-sign-sg.tiktokcdn.com/spacer.png" style="width:28px;height:28px"></span><span data-e2e="message-owner-name">Shisuy Uchiha</span><span class="break-words">Good vibes</span></div>
        <div data-e2e="chat-message"><span data-e2e="message-avatar"><img id="lazyLive" style="width:28px;height:28px"></span><span data-e2e="message-owner-name">sayadimm</span><span class="break-words">Stay cool</span></div>
      </section>`,
      }),
    );
    await liveTab.goto('https://www.tiktok.com/@purxviola_/live');
    await liveTab.evaluate(() => {
      const connect = [],
        receive = [];
      window.__out = [];
      window.chrome = {
        runtime: { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } },
      };
      const port = {
        name: 'sela',
        sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
        postMessage: (m) => window.__out.push(m),
        onMessage: { addListener: (f) => receive.push(f) },
        onDisconnect: { addListener: () => {} },
        disconnect: () => {},
      };
      window.__connectSela = () => connect.forEach((f) => f(port));
      window.__sendToContent = (m) => receive.forEach((f) => f(m));
    });
    await liveTab.addScriptTag({ path: `${folder}/captions.js` });
    await liveTab.addScriptTag({ path: `${folder}/content.js` });
    await liveTab.evaluate(() => window.__connectSela());
    const bridgeTab = () => {
      window.__port = { out: [], onDisconnect: null };
      const listeners = [];
      const liveUrl = 'https://www.tiktok.com/@purxviola_/live';
      chrome.tabs.query = async () => [{ id: 4242, windowId: 1, active: true, url: liveUrl }];
      chrome.scripting.executeScript = async () => ({});
      chrome.tabs.connect = () => {
        window.__port.port = {
          postMessage: (m) => window.__port.out.push(m),
          onMessage: { addListener: (f) => listeners.push(f) },
          onDisconnect: { addListener: (f) => (window.__port.onDisconnect = f) },
          disconnect: () => {},
        };
        return window.__port.port;
      };
      window.__deliverToPanel = (m) => listeners.forEach((f) => f(m));
    };
    const relay = setInterval(async () => {
      try {
        const toContent = await p.evaluate(() => window.__port.out.splice(0));
        if (toContent.length)
          await liveTab.evaluate((ms) => ms.forEach((m) => window.__sendToContent(m)), toContent);
        const fromContent = await liveTab.evaluate(() => window.__out.splice(0));
        if (fromContent.length)
          await p.evaluate((ms) => ms.forEach((m) => window.__deliverToPanel(m)), fromContent);
      } catch {}
    }, 50);
    t.after(() => clearInterval(relay));
    await p.evaluate(async () => {
      await chrome.storage.local.set({
        settings: { audio: false, chat: true, host: 'auto', target: 'id' },
      });
    });
    await p.reload();
    await p.waitForSelector('#mainAction');
    await p.evaluate(bridgeTab);
    await p.evaluate(() => document.getElementById('mainAction').click());
    await p.waitForFunction(() => document.querySelectorAll('#feed .post').length === 4, null, {
      timeout: 9000,
    });
    await liveTab.evaluate(() => {
      document.getElementById('lazyLive').src = 'https://p16-sign-sg.tiktokcdn.com/lazy.png';
    });
    await p.waitForFunction(
      () => {
        const cards = [...document.querySelectorAll('#feed .post')];
        const by = (name) => cards.find((n) => n.querySelector('.author')?.textContent === name);
        const rImg = by('RASYID')?.querySelector('.pic img');
        const sImg = by('sayadimm')?.querySelector('.pic img');
        return (
          rImg?.complete &&
          rImg.naturalWidth === 16 &&
          sImg?.complete &&
          sImg.naturalWidth === 16 &&
          !by('💫 Anima 💕')?.querySelector('.pic img') &&
          !by('Shisuy Uchiha')?.querySelector('.pic img')
        );
      },
      null,
      { timeout: 6000 },
    );
    const liveAvatars = await p.evaluate(() => {
      const cards = [...document.querySelectorAll('#feed .post')];
      const by = (name) =>
        cards.find((n) => n.querySelector('.author')?.textContent === name)?.querySelector('.pic');
      const rImg = by('RASYID').querySelector('img');
      return {
        rasyidFit: getComputedStyle(rImg).objectFit,
        rasyidRef: rImg.referrerPolicy,
        animaInitial: by('💫 Anima 💕').textContent,
        shisuyInitial: by('Shisuy Uchiha').textContent,
        sayadimmHasImg: Boolean(by('sayadimm').querySelector('img')),
        routeLabel: document.getElementById('liveHost').textContent,
      };
    });
    assert.deepEqual(liveAvatars, {
      rasyidFit: 'cover',
      rasyidRef: 'no-referrer',
      animaInitial: 'A',
      shisuyInitial: 'S',
      sayadimmHasImg: true,
      routeLabel: 'Inggris',
    });
  },
);
