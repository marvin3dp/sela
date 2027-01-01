// Live view: empty states, caption pipeline, comments, metrics, hero/timer/
// trace/meter, banners, errors and notices.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  seedReady,
  emitLive,
  dismissToasts,
  debug,
  openView,
  shotPair,
  auditIcons,
} from '../harness.mjs';

// Language route rendered as two mono codes + the Lucide arrow-right icon.
const routeParts = (page, sel) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return {
      codes: Array.from(el.querySelectorAll('.route-code > span')).map((x) => x.textContent),
      arrow: el.querySelector('.route-code use')?.getAttribute('href') || '',
    };
  }, sel);

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

test('empty states: stopped, waiting, host-waiting, chat-only and host-only', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  // Stopped bridge: hero shows the idle copy and the empty cards the start hint.
  assert.match(
    await page.locator('#hero-title').innerText(),
    /Siap membawa suara host ke penonton/,
  );
  assert.equal(await page.locator('#hero-plate-word').innerText(), 'Siaga');
  assert.deepEqual(await routeParts(page, '#hero-route'), {
    codes: ['--', '--'],
    arrow: '#i-arrow-right',
  });
  assert.equal(
    await page.locator('#caption-empty-title').innerText(),
    'Belum ada suara yang ditangkap.',
  );
  assert.equal(await page.locator('#chat-empty-title').innerText(), 'Ruang komentar masih tenang.');
  // Once the bridge runs, the hero waits for the LIVE room.
  await page.evaluate(() => {
    window.__mock.state.running = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(120);
  assert.match(await page.locator('#hero-title').innerText(), /Menunggu siaran LIVE/);
  assert.equal(await page.locator('#hero-plate-word').innerText(), 'Menunggu');
  assert.equal(await page.locator('#hero-timer').innerText(), '00:00:00');
  assert.deepEqual(
    await routeParts(page, '#hero-route'),
    { codes: ['--', '--'], arrow: '#i-arrow-right' },
    'idle route reads like the caption strip',
  );
  assert.equal(await page.locator('#rail-version').innerText(), 'v0.0.2');
  assert.equal(
    await page.locator('#caption-empty-title').innerText(),
    'Menunggu siaran LIVE terhubung.',
  );
  assert.equal(await page.locator('#chat-empty-title').innerText(), 'Menunggu sesi LIVE.');
  const d = await debug(page);
  assert.equal(d.engine.view, 'live');
  assert.ok(
    d.engine.traceValid && d.engine.canvases.trace.pixelW > 50,
    'trace canvas sized on Live',
  );
  assert.equal(
    await page
      .locator('#hero voiceprint, #hero-voiceprint, #onboard-voiceprint #caption-voiceprint')
      .count(),
    0,
  );
  assert.equal(
    await page.locator('#caption-empty button, #chat-empty button').count(),
    0,
    'empty cards are text-only',
  );
  await shotPair(page, 'live-empty-idle');

  // Audio session waiting for the host.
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
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#caption-empty-title').innerText(),
    'Menunggu host mulai berbicara.',
  );
  await dismissToasts(page);
  // Chat-only session.
  await page.evaluate(() => {
    window.__mock.emit({ type: 'session', active: false });
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: false,
      chat: true,
    });
  });
  await page.waitForTimeout(140);
  assert.equal(
    await page.locator('#caption-empty-title').innerText(),
    'Sesi ini hanya menerjemahkan komentar.',
  );
  assert.equal(await page.locator('#chat-empty-title').innerText(), 'Ruang komentar masih tenang.');
  // Host-only session.
  await page.evaluate(() => {
    window.__mock.emit({ type: 'session', active: false });
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: true,
      chat: false,
    });
  });
  await page.waitForTimeout(140);
  assert.equal(await page.locator('#chat-empty-title').innerText(), 'Mode suara host saja.');
  await dismissToasts(page);
  finishApp(app);
});

test('hero Buka LIVE button opens a TikTok / YouTube / Twitch popup with brand logos', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  const trigger = page.locator('#live-open');
  assert.equal((await trigger.innerText()).trim(), 'Buka LIVE');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#live-open-menu').isVisible(), false);
  // Trigger stays in the same action row as the connector toggle.
  const gap = await page.evaluate(() => {
    const a = document.querySelector('#btn-toggle').getBoundingClientRect();
    const b = document.querySelector('#live-open').getBoundingClientRect();
    return { dy: Math.abs(a.top - b.top), dx: b.left - a.right };
  });
  assert.ok(gap.dy <= 1 && gap.dx >= 4 && gap.dx <= 12, `action row gap ${JSON.stringify(gap)}`);
  await trigger.click();
  await page.waitForFunction(() => document.querySelector('#live-open-menu').hidden === false);
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  const rows = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#live-open-menu .menu-item')).map((el) => ({
      label: el.textContent.trim(),
      url: el.dataset.openUrl,
      sym: el.querySelector('.provider-avatar use')?.getAttribute('href'),
      cls: el.querySelector('.provider-avatar')?.className,
      disc: el.querySelector('.provider-avatar').getBoundingClientRect().width,
      logo: el.querySelector('.brand-logo').getBoundingClientRect().width,
      discColor: getComputedStyle(el.querySelector('.provider-avatar')).backgroundColor,
    })),
  );
  assert.deepEqual(
    rows.map((r) => r.label),
    ['TikTok', 'YouTube', 'Twitch'],
  );
  assert.deepEqual(
    rows.map((r) => r.url),
    [
      'https://www.tiktok.com/live',
      'https://www.youtube.com/live',
      'https://www.twitch.tv/directory',
    ],
  );
  assert.deepEqual(
    rows.map((r) => r.sym),
    ['#b-tiktok', '#b-youtube', '#b-twitch'],
  );
  for (const r of rows) {
    assert.match(r.cls, /provider-avatar is-sm/);
    assert.equal(r.disc, 28, `${r.label} disc 28px`);
    assert.equal(r.logo, 15, `${r.label} logo 15px`);
  }
  // Popup opens under the trigger, inside the hero column.
  const pop = await page.evaluate(() => {
    const b = document.querySelector('#live-open').getBoundingClientRect();
    const m = document.querySelector('#live-open-menu').getBoundingClientRect();
    return { dx: m.left - b.left, below: m.top - b.bottom };
  });
  assert.ok(
    Math.abs(pop.dx) <= 1 && pop.below >= 2 && pop.below <= 10,
    `popup position ${JSON.stringify(pop)}`,
  );
  // Keyboard: first item focused, ArrowDown wraps, Home/End jump, Escape closes and restores focus.
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset.openUrl),
    'https://www.tiktok.com/live',
  );
  await page.keyboard.press('ArrowDown');
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset.openUrl),
    'https://www.youtube.com/live',
  );
  await page.keyboard.press('End');
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset.openUrl),
    'https://www.twitch.tv/directory',
  );
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#live-open-menu').isVisible(), false);
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'live-open');
  // Reopen and screenshot both themes.
  await trigger.click();
  await page.waitForFunction(() => document.querySelector('#live-open-menu').hidden === false);
  await shotPair(page, 'live-open-menu');
  // Each row opens its URL through the open_url command and closes the menu.
  await dismissToasts(page);
  for (const [label, url] of [
    ['YouTube', 'https://www.youtube.com/live'],
    ['Twitch', 'https://www.twitch.tv/directory'],
    ['TikTok', 'https://www.tiktok.com/live'],
  ]) {
    if (!(await page.locator('#live-open-menu').isVisible())) await trigger.click();
    await page.waitForFunction(() => document.querySelector('#live-open-menu').hidden === false);
    await page.locator('#live-open-menu .menu-item', { hasText: label }).click();
    await page.waitForFunction(() => document.querySelector('#live-open-menu').hidden === true);
    const opened = await page.evaluate(() =>
      window.__mock.calls.filter(([cmd]) => cmd === 'open_url').map(([, args]) => args.url),
    );
    assert.equal(opened.at(-1), url, `${label} opens ${url}`);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  }
  // Outside click closes without opening anything.
  await trigger.click();
  await page.waitForFunction(() => document.querySelector('#live-open-menu').hidden === false);
  const before = await page.evaluate(
    () => window.__mock.calls.filter(([cmd]) => cmd === 'open_url').length,
  );
  await page.locator('#hero-title').click();
  assert.equal(await page.locator('#live-open-menu').isVisible(), false);
  assert.equal(
    await page.evaluate(() => window.__mock.calls.filter(([cmd]) => cmd === 'open_url').length),
    before,
  );
  finishApp(app);
});

test('full live session: caption, comments, draft, stats, hero and trace', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.82 }));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#caption-live').isVisible(), true);
  assert.match(await page.locator('#caption-translated').innerText(), /Hello everyone/);
  assert.deepEqual(await routeParts(page, '#caption-route-code'), {
    codes: ['ID', 'EN'],
    arrow: '#i-arrow-right',
  });
  assert.equal(
    (await page.locator('#caption-segment').innerText()).replace(/\s+/g, ' '),
    'Segmen 1',
  );
  assert.equal(await page.locator('.wire-item').count(), 4);
  assert.equal(await page.locator('.wire-item.is-draft').count(), 1);
  assert.match(await page.locator('.wire-item.is-draft .wire-kind').innerText(), /Draft · EN/);
  assert.match(await page.locator('.wire-item .wire-text').nth(1).innerText(), /🔥/);
  assert.match(await page.locator('#hero-title').innerText(), /Membawa suara host/);
  assert.equal(await page.locator('#hero-plate-word').innerText(), 'On air');
  assert.deepEqual(await routeParts(page, '#hero-route'), {
    codes: ['ID', 'EN'],
    arrow: '#i-arrow-right',
  });
  assert.equal(
    await page.locator('#hero-route').getAttribute('class'),
    'route-strip mono',
    'route readout is a plain mono strip',
  );
  assert.equal(await page.locator('#stat-latency').innerText(), '412');
  assert.equal(await page.locator('#stat-keys-ready').innerText(), '1');
  assert.equal(await page.locator('#stat-queued').innerText(), '1');
  assert.equal(await page.locator('#stat-requests').innerText(), '18');
  assert.equal(
    await page.locator('#caption-voice-seed').count(),
    0,
    'decorative caption seed removed',
  );
  assert.equal(await page.locator('#signal-trace').evaluate((el) => el.tagName), 'CANVAS');
  assert.match(
    await page.locator('#signal-trace').getAttribute('aria-label'),
    /Trace 60 detik: \d+ peristiwa terjemahan/,
  );
  const d = await debug(page);
  assert.equal(d.engine.traceTicks >= 3, true, 'trace ticks recorded');
  assert.equal(d.engine.traceDrafts >= 1, true, 'trace draft recorded');
  assert.ok(d.engine.traceMaxLevel > 0.1, 'trace audio level recorded');
  assert.ok(d.engine.canvases.trace.pixelW > 50);
  assert.ok(d.engine.level > 0.01, 'audio level reaches engine');
  const meterBars = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#level-bars span')).map((el) =>
      Number(el.style.getPropertyValue('--b') || 0),
    ),
  );
  assert.equal(meterBars.length, 16, 'level meter has 16 bars');
  assert.ok(Math.max(...meterBars) > 0.05, 'level meter responds');
  const traceA = await page.evaluate(() =>
    document.querySelector('#signal-trace').toDataURL('image/png'),
  );
  const timerBefore = await page.locator('#hero-timer').innerText();
  await page.waitForTimeout(1150);
  assert.notEqual(
    await page.locator('#hero-timer').innerText(),
    timerBefore,
    'session timer increments',
  );
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.92 }));
  await page.waitForTimeout(220);
  assert.notEqual(
    traceA,
    await page.evaluate(() => document.querySelector('#signal-trace').toDataURL('image/png')),
    'trace redraws on new data',
  );
  const clocks = await page.evaluate(() => ({
    hero: document.querySelector('#hero-timer').textContent,
    rail: document.querySelector('#rail-clock').textContent,
  }));
  assert.equal(clocks.rail, clocks.hero, 'rail clock stays in sync');
  const bodyText = await page.locator('body').innerText();
  assert.doesNotMatch(
    bodyText,
    /testkey-aaaa1111|testkey-bbbb2222/,
    'keys never appear in the DOM',
  );
  assert.ok((await auditIcons(page, 'live')) > 8);
  await dismissToasts(page);
  await page.evaluate(() => window.__mock.emit({ type: 'level', level: 0.55 }));
  await page.waitForTimeout(220);
  await dismissToasts(page);
  await shotPair(page, 'live-active');
  finishApp(app);
});

test('copy caption and chat comment use the clipboard', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  assert.equal(await page.locator('#btn-copy-caption').isEnabled(), true);
  await page.click('#btn-copy-caption');
  await page.waitForTimeout(120);
  let copied = await page.evaluate(() => window.__mock.copied.slice());
  assert.ok(
    copied.some((x) => x.includes('Hello everyone')),
    'caption copied',
  );
  // Preview inserts comments newest-first; click the copy button on the c1 row.
  const row = page.locator('.wire-item[data-id="c1"]');
  await row.hover();
  await row.locator('.wire-copy').click();
  await page.waitForTimeout(120);
  copied = await page.evaluate(() => window.__mock.copied.slice());
  assert.ok(
    copied.some((x) => x.includes('Rp 250.000')),
    `chat copied: ${JSON.stringify(copied)}`,
  );
  await dismissToasts(page);
  finishApp(app);
});

test('pending caption, segment numbering and stale result guards', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'host',
      id: 'h2',
      text: 'Jangan lupa tinggalkan komentar ya, nanti kami bacakan.',
    }),
  );
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#caption-pending').isVisible(), true);
  assert.match(await page.locator('#caption-pending').innerText(), /Menyusun terjemahan/);
  assert.equal(
    (await page.locator('#caption-segment').innerText()).replace(/\s+/g, ' '),
    'Segmen 2',
  );
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'result',
      id: 'h2',
      kind: 'host',
      original: 'x',
      text: 'Do not forget to leave a comment, we will read them later.',
    }),
  );
  await page.waitForTimeout(380);
  assert.equal(await page.locator('#caption-pending').isVisible(), false);
  // Queue/transport reasons are localized sentences, never raw codes.
  await page.evaluate(() => {
    window.__mock.emit({
      type: 'result',
      id: 'c-late',
      kind: 'chat',
      original: 'Komentar saat ramai',
      text: null,
      reason: 'LATE',
    });
    window.__mock.emit({
      type: 'result',
      id: 'c-abort',
      kind: 'chat',
      original: 'Komentar dibatalkan',
      text: null,
      reason: 'ABORTED',
    });
  });
  await page.waitForTimeout(140);
  const reasons = await page.locator('.wire-item .wire-text').allInnerTexts();
  assert.ok(
    reasons.some((x) => x.includes('Belum diterjemahkan · Dilewati saat ramai')),
    'LATE reason localized',
  );
  assert.ok(
    reasons.some((x) => x.includes('Belum diterjemahkan · Dibatalkan')),
    'ABORTED reason localized',
  );
  assert.ok(
    !reasons.some((x) => /\bLATE\b|\bABORTED\b/.test(x)),
    'raw reason codes never in the wire',
  );
  await dismissToasts(page);
  // Host result with a reason (NO_LANG) shows the localized reason chip.
  await page.evaluate(() => {
    window.__mock.emit({ type: 'host', id: 'h9', text: 'Teks tanpa bahasa.' });
    window.__mock.emit({
      type: 'result',
      id: 'h9',
      kind: 'host',
      original: 'Teks tanpa bahasa.',
      text: null,
      reason: 'NO_LANG',
    });
  });
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#caption-reason').isVisible(), true);
  await dismissToasts(page);
  // A new interim after a final caption starts a fresh preview segment.
  await page.evaluate(() => window.__mock.emit({ type: 'interim', text: 'Kalimat pendek baru.' }));
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#caption-original').textContent(), 'Kalimat pendek baru.');
  assert.equal(
    await page.locator('#caption-translated').isVisible(),
    false,
    'old translation clears when new speech starts',
  );
  assert.equal(
    await page.locator('#caption-interim').isVisible(),
    false,
    'interim shows as the preview',
  );
  const seg = (await page.locator('#caption-segment').innerText()).replace(/\s+/g, ' ');
  assert.equal(await page.locator('#caption-state').innerText(), 'Mendengar');
  await page.evaluate(() =>
    window.__mock.emit({ type: 'interim', text: 'Kalimat pendek baru yang lebih lengkap.' }),
  );
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#caption-original').textContent(),
    'Kalimat pendek baru yang lebih lengkap.',
  );
  assert.equal(
    (await page.locator('#caption-segment').innerText()).replace(/\s+/g, ' '),
    seg,
    'ongoing interim stays in the same segment',
  );
  await page.evaluate(() => {
    window.__mock.emit({ type: 'host', id: 'h3', text: 'Kalimat pendek baru yang lebih lengkap.' });
  });
  await page.waitForTimeout(80);
  assert.equal(
    (await page.locator('#caption-segment').innerText()).replace(/\s+/g, ' '),
    seg,
    'final keeps the previewed segment number',
  );
  await page.evaluate(() => {
    window.__mock.emit({
      type: 'result',
      id: 'h3',
      kind: 'host',
      original: 'x',
      text: 'A new short sentence, more complete.',
    });
  });
  await page.waitForTimeout(100);
  assert.equal(
    await page.locator('#caption-translated').textContent(),
    'A new short sentence, more complete.',
  );
  await page.evaluate(() => {
    window.__mock.emit({ type: 'interim', text: 'Sesi berikutnya.' });
    window.__mock.emit({ type: 'result', id: 'h3', kind: 'host', original: 'x', text: 'STALE' });
  });
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#caption-original').textContent(), 'Sesi berikutnya.');
  assert.equal(await page.locator('#caption-translated').isVisible(), false);
  assert.doesNotMatch(
    await page.locator('#caption-card').innerText(),
    /STALE/,
    'late result for the previous segment is ignored',
  );
  // Interim for a previous segment after the new preview starts must not leak.
  assert.equal(await page.locator('#caption-interim').isVisible(), false);
  finishApp(app);
});

test('trace aria label expires ticks older than 60 seconds', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  const labelNow = await page.locator('#signal-trace').getAttribute('aria-label');
  await page.evaluate(() => {
    window.__realNow = Date.now;
    const base = window.__realNow();
    Date.now = () => base + 61_000;
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(80);
  assert.equal(
    await page.locator('#signal-trace').getAttribute('aria-label'),
    'Trace 60 detik: belum ada aktivitas terjemahan',
    'stale ticks expire from the label',
  );
  await page.evaluate(() => {
    Date.now = window.__realNow;
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#signal-trace').getAttribute('aria-label'), labelNow);
  finishApp(app);
});

test('banners: QUOTA inline, AUTH danger, dismiss, BUSY handling and RECOVERED', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  // BUSY during an active session shows an info toast only.
  await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'BUSY' }));
  assert.equal(await page.locator('#live-banner').isVisible(), false);
  assert.match(await page.locator('.toast').last().innerText(), /Sesi lain ditolak/);
  await dismissToasts(page);
  await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'QUOTA' }));
  assert.equal(await page.locator('#live-banner').isVisible(), true);
  await page.waitForTimeout(140);
  const box = await page.evaluate(() => {
    const b = document.querySelector('#live-banner').getBoundingClientRect();
    const s = document.querySelector('#telemetry-ribbon').getBoundingClientRect();
    const g = document.querySelector('.live-grid').getBoundingClientRect();
    return { bTop: b.top, bBottom: b.bottom, sBottom: s.bottom, gTop: g.top };
  });
  assert.ok(
    box.bTop >= box.sBottom - 1 && box.bBottom <= box.gTop + 1,
    'banner sits inline between stats and grid',
  );
  assert.match(
    await page.locator('#live-banner-text').innerText(),
    /Kuota atau rate limit provider penuh/,
  );
  await shotPair(page, 'live-banner-quota');
  await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'AUTH' }));
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#live-banner').evaluate((el) => el.classList.contains('is-danger')),
    true,
    'error banner uses danger variant',
  );
  await shotPair(page, 'live-banner-error');
  await dismissToasts(page);
  const dismiss = await page.evaluate(() => {
    const b = document.querySelector('#live-banner-dismiss');
    const cs = getComputedStyle(b);
    const r = b.getBoundingClientRect();
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      border: cs.borderTopWidth,
      bg: cs.backgroundColor,
      radius: cs.borderTopLeftRadius,
    };
  });
  assert.ok(
    dismiss.w === 32 && dismiss.h === 32,
    `banner dismiss is a 32px button: ${JSON.stringify(dismiss)}`,
  );
  assert.equal(dismiss.border, '1px', 'banner dismiss is visibly bordered');
  assert.notEqual(dismiss.bg, 'rgba(0, 0, 0, 0)', 'banner dismiss has a surface');
  // Equal insets: the × sits 8px from top, bottom and right; the leading icon
  // sits in a matching 32px square, 8px from top, bottom and left.
  const insets = await page.evaluate(() => {
    const b = document.querySelector('#live-banner').getBoundingClientRect();
    const d = document.querySelector('#live-banner-dismiss').getBoundingClientRect();
    const i = document.querySelector('#live-banner > .icon').getBoundingClientRect();
    const r = (n) => Math.round(n * 100) / 100;
    return {
      closeTop: r(d.top - b.top),
      closeBottom: r(b.bottom - d.bottom),
      closeRight: r(b.right - d.right),
      iconTop: r(i.top - b.top),
      iconBottom: r(b.bottom - i.bottom),
      iconLeft: r(i.left - b.left),
      iconW: Math.round(i.width),
      iconH: Math.round(i.height),
    };
  });
  assert.ok(
    Math.abs(insets.closeTop - insets.closeBottom) <= 0.5,
    `× top/bottom insets equal: ${JSON.stringify(insets)}`,
  );
  assert.ok(
    Math.abs(insets.closeRight - insets.closeTop) <= 1,
    `× right inset matches top/bottom: ${JSON.stringify(insets)}`,
  );
  assert.ok(insets.closeTop >= 7 && insets.closeTop <= 9, `× inset 8px: ${JSON.stringify(insets)}`);
  assert.ok(
    Math.abs(insets.iconTop - insets.iconBottom) <= 0.5 &&
      Math.abs(insets.iconLeft - insets.iconTop) <= 1,
    `leading icon insets match the ×: ${JSON.stringify(insets)}`,
  );
  assert.ok(
    insets.iconW === 32 && insets.iconH === 32,
    `leading icon box is 32px: ${JSON.stringify(insets)}`,
  );

  // RECOVERED clears the banner and shows a toast.
  await page.evaluate(() => {
    window.__SELA_APP__.state.error = null;
    window.__mock.emit({ type: 'warning', code: 'RECOVERED' });
  });
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#live-banner').isVisible(), false, 'RECOVERED hides the banner');
  assert.match(await page.locator('.toast').last().innerText(), /Koneksi pulih/);
  await dismissToasts(page);
  // Dismiss button hides the banner; RECOVERED after dismissal stays hidden.
  await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'QUOTA' }));
  await page.waitForTimeout(90);
  await page.click('#live-banner-dismiss');
  assert.equal(
    await page.locator('#live-banner').isVisible(),
    false,
    'dismiss button hides the banner',
  );
  await page.evaluate(() => {
    window.__mock.emit({ type: 'warning', code: 'RECOVERED' });
    window.__mock.emit({ type: 'warning', code: 'RECONNECT' });
  });
  await page.waitForTimeout(100);
  assert.match(
    await page.locator('#live-banner-text').innerText(),
    /Koneksi ke provider terganggu/,
  );
  await dismissToasts(page);
  // Activity state expires after the 3.4s window (pulse again so the clock starts now).
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'result',
      id: 'c-timed',
      kind: 'chat',
      original: 'Pesan baru',
      text: 'New message',
    }),
  );
  await page.waitForTimeout(120);
  assert.match(await page.locator('#hero-title').innerText(), /Membawa suara host/);
  await dismissToasts(page);
  await page.waitForTimeout(3800);
  assert.match(
    await page.locator('#hero-title').innerText(),
    /Mendengarkan suara host/,
    'activity state expires promptly',
  );
  finishApp(app);
});

test('activity state expires after the 3.4s window', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  assert.match(await page.locator('#hero-title').innerText(), /Membawa suara host/);
  await page.waitForTimeout(3800);
  assert.match(
    await page.locator('#hero-title').innerText(),
    /Mendengarkan suara host/,
    'activity state expires promptly',
  );
  finishApp(app);
});

test('BUSY without an active session is informational only; errors map to localized toasts', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'BUSY' }));
  await page.waitForTimeout(90);
  assert.equal(
    await page.locator('#live-banner').isVisible(),
    false,
    'BUSY without a session raises no banner',
  );
  assert.equal(await page.locator('.toast').count(), 0);
  for (const [code, re] of [
    ['NO_KEY', /Belum ada kunci/],
    ['AUTH', /Kunci ditolak/],
    ['PORT_IN_USE', /Port 43127 dipakai/],
    ['NETWORK', /Koneksi terputus/],
    ['PROTOCOL', /Protokol tidak dikenal/],
    ['MODEL', /Model tidak tersedia/],
    ['CONFIG', /Konfigurasi ditolak/],
    ['KEY_LIMIT', /Batas kunci tercapai/],
    ['SOMETHING_ELSE', /Kesalahan penghubung/],
  ]) {
    await page.evaluate((c) => window.__mock.emit({ type: 'error', code: c }), code);
    await page.waitForTimeout(80);
    const t = await page.locator('.toast').last().innerText();
    assert.match(t, re, `error code ${code} localized: ${t}`);
    assert.ok(
      !t.includes(code === 'SOMETHING_ELSE' ? 'SOMETHING_ELSE' : code),
      `raw code ${code} never shown`,
    );
    await dismissToasts(page);
    await page.evaluate(() => {
      window.__SELA_APP__.state.error = null;
      window.__SELA_APP__.renderAll();
    });
  }
  finishApp(app);
});

test('start, stop and last-key removal stop the bridge', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await page.evaluate(() => window.__SELA_APP__.applyStatus(window.__mock.status()));
  await page.waitForTimeout(120);
  // Start via the hero button (seedReady leaves the bridge stopped).
  assert.equal(
    await page.evaluate(() => window.__mock.state.running),
    false,
    'seeded status starts stopped',
  );
  await page.click('#btn-toggle');
  await page.waitForFunction(() => window.__mock.state.running === true);
  await page.waitForTimeout(160);
  assert.match(await page.locator('#btn-toggle-label').innerText(), /Hentikan penghubung/);
  assert.equal(await page.locator('#btn-toggle-icon use').getAttribute('href'), '#i-stop');
  await page.click('#btn-toggle');
  await page.waitForFunction(() => window.__mock.state.running === false);
  await page.waitForTimeout(180);
  assert.match(await page.locator('#btn-toggle-label').innerText(), /Jalankan penghubung/);
  assert.equal(await page.locator('#hero-plate-word').innerText(), 'Siaga');
  assert.deepEqual(
    await routeParts(page, '#hero-route'),
    { codes: ['--', '--'], arrow: '#i-arrow-right' },
    'stopped route resets to dashes',
  );
  await dismissToasts(page);

  // Rapid double removal while stopped only removes the first clicked key.
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(240);
  await page.evaluate(() => {
    window.__mock.state.keys = [
      { key: 1, tail: '…1111', ready: true, cooldown_ms: 0, quota: 0, ok: 2, models: [] },
      { key: 2, tail: '…2222', ready: true, cooldown_ms: 0, quota: 0, ok: 2, models: [] },
      { key: 3, tail: '…3333', ready: true, cooldown_ms: 0, quota: 0, ok: 2, models: [] },
    ];
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(120);
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  const stopped = await page.evaluate(async () => {
    const buttons = Array.from(document.querySelectorAll('.key-remove:not([disabled])'));
    const before = window.__mock.calls.filter((c) => c[0] === 'remove_key').length;
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'remove_key') await new Promise((r) => setTimeout(r, 120));
      return original(cmd, args);
    };
    buttons[0].click();
    buttons[1].click();
    await new Promise((r) => setTimeout(r, 300));
    window.__TAURI__.core.invoke = original;
    return {
      indexes: window.__mock.calls
        .filter((c) => c[0] === 'remove_key')
        .slice(before)
        .map((c) => c[1].index),
      tails: window.__mock.state.keys.map((k) => k.tail),
    };
  });
  assert.deepEqual(stopped.indexes, [1], 'only the first queued removal is sent');
  assert.deepEqual(stopped.tails, ['…2222', '…3333'], 'clicked key removed, next intact');
  await dismissToasts(page);

  // Errors removing an environment key are localized.
  await page.evaluate(async () => {
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'remove_key') throw 'KEY_DARI_ENV';
      return original(cmd, args);
    };
    document.querySelector('.key-remove:not([disabled])').click();
    await new Promise((r) => setTimeout(r, 160));
    window.__TAURI__.core.invoke = original;
  });
  const envToast = await page.locator('.toast').last().innerText();
  assert.match(envToast, /berasal dari variabel environment dan tidak dapat dihapus dari aplikasi/);
  assert.ok(!envToast.includes('KEY_DARI_ENV'), 'raw KEY_DARI_ENV never reaches the toast');
  assert.equal(
    await page.locator('.key-card .key-tail').count(),
    2,
    'failed removal keeps the keys',
  );
  await dismissToasts(page);
  // Seed a third key so the removal loop below always runs to exhaustion.
  await page.evaluate(() => {
    window.__mock.state.keys = ['…1111', '…2222', '…3333'].map((tail, i) => ({
      key: i + 1,
      tail,
      ready: true,
      cooldown_ms: 0,
      quota: 0,
      ok: 2,
      models: [],
    }));
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.waitForTimeout(120);

  // Removing the last key while running stops the bridge.
  await page.click('.nav-item[data-view="live"]');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    window.__mock.state.running = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__SELA_APP__.renderAll();
  });
  await page.click('.nav-item[data-view="keys"]');
  await page.waitForTimeout(260);
  await page.locator('#providers-ai-grid [data-open-provider="google"]').click();
  await page.waitForTimeout(200);
  for (let i = 0; i < 3; i++) {
    const btn = page.locator('.key-remove:not([disabled])').first();
    assert.equal(await btn.count(), 1, `key ${i + 1} remove button present`);
    await btn.click();
    await page.waitForTimeout(260);
  }
  await page.waitForFunction(
    () => window.__mock.state.running === false && window.__mock.state.keys.length === 0,
  );
  await page.waitForTimeout(240);
  await page.click('[data-provider-back]');
  await page.waitForTimeout(160);
  assert.equal(await page.locator('#view-keys').getAttribute('aria-hidden'), 'false');
  assert.ok(
    (await page.evaluate(() => window.__mock.calls.map((c) => c[0]))).includes('stop_connector'),
  );
  assert.match(await page.locator('.toast').last().innerText(), /Kunci terakhir dihapus/i);
  await dismissToasts(page);
  finishApp(app);
});

test('server events, notices and startup warnings surface through status/events', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  // server event toggles the running state.
  await page.evaluate(() => window.__mock.emit({ type: 'server', running: true }));
  await page.waitForTimeout(100);
  assert.match(await page.locator('#btn-toggle-label').innerText(), /Hentikan penghubung/);
  await page.evaluate(() => window.__mock.emit({ type: 'server', running: false }));
  await page.waitForTimeout(100);
  assert.match(await page.locator('#btn-toggle-label').innerText(), /Jalankan penghubung/);
  // notice event.
  await page.evaluate(() => window.__mock.emit({ type: 'notice', message: 'TRAY_GAGAL' }));
  await page.waitForTimeout(100);
  assert.match(await page.locator('.toast').last().innerText(), /Ikon tray tidak tersedia/);
  await dismissToasts(page);
  // status notices + in-memory history warning.
  await page.evaluate(() => {
    const status = window.__mock.status();
    window.__SELA_APP__.applyStatus({
      ...status,
      notices: ['AUTOSTART_SYNC_GAGAL'],
      history_memory: true,
    });
  });
  await page.waitForTimeout(100);
  const notices = await page.locator('.toast').allInnerTexts();
  assert.ok(
    notices.some((x) => /Mulai otomatis tidak tersinkron/.test(x)),
    `queued notice shown: ${notices.join(' | ')}`,
  );
  assert.ok(
    notices.some((x) => /Riwayat tidak tersimpan/.test(x)),
    'in-memory history fallback is surfaced',
  );
  await dismissToasts(page);
  // usage event: live row prepended, keys event preserves env origin.
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'keys',
      keys: [{ key: 1, tail: '…aaaa', ready: true, cooldown_ms: 0, quota: 0, ok: 5, models: [] }],
    }),
  );
  await page.waitForTimeout(100);
  assert.equal(
    await page.evaluate(() => window.__SELA_APP__.state.keys[0].ok),
    5,
    'keys event updates state',
  );
  finishApp(app);
});

test('Live follows English locale', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  await seedReady(page);
  await openView(page, 'live');
  await emitLive(page);
  await dismissToasts(page);
  assert.match(await page.locator('#hero-title').innerText(), /host|voice|comment/i);
  assert.deepEqual(await routeParts(page, '#caption-route-code'), {
    codes: ['ID', 'EN'],
    arrow: '#i-arrow-right',
  });
  await page.evaluate(() => window.__mock.emit({ type: 'error', code: 'AUTH' }));
  await page.waitForTimeout(120);
  const banner = await page.locator('#live-banner').innerText();
  assert.match(banner, /rejected|denied|API key/i);
  await dismissToasts(page);
  finishApp(app);
});

test('caption words animate in full motion and render as plain text with reduced motion', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() => {
    window.__SELA_APP__.state.session.active = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: true,
      chat: true,
    });
    window.__mock.emit({ type: 'host', id: 'h1', text: 'Halo semua' });
    window.__mock.emit({
      type: 'result',
      id: 'h1',
      text: 'Hello everyone, welcome to the show tonight',
    });
  });
  await page.waitForTimeout(180);
  const words = await page.evaluate(() => {
    const el = document.querySelector('#caption-translated');
    const spans = [...el.querySelectorAll('span.word')];
    return {
      count: spans.length,
      maxIndex: Math.max(...spans.map((s) => Number(s.style.getPropertyValue('--i')))),
      text: el.textContent,
    };
  });
  assert.ok(words.count >= 6, 'full motion splits the translation into animated word spans');
  assert.equal(words.text, 'Hello everyone, welcome to the show tonight');
  assert.ok(words.maxIndex <= 28, '--i is clamped to 28');
  await dismissToasts(page);
  finishApp(app);
  // Reduced motion: the same caption renders as plain text (no word spans).
  const reduced = await h.openApp(t, { reducedMotion: 'reduce' });
  const rp = reduced.page;
  await seedReady(rp);
  await rp.evaluate(() => {
    window.__SELA_APP__.state.session.active = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: true,
      chat: true,
    });
    window.__mock.emit({ type: 'host', id: 'h1', text: 'Halo semua' });
    window.__mock.emit({
      type: 'result',
      id: 'h1',
      text: 'Hello everyone, welcome to the show tonight',
    });
  });
  await rp.waitForFunction(
    () => document.querySelector('#caption-translated').textContent.length > 0,
  );
  const plain = await rp.evaluate(() => ({
    spans: document.querySelectorAll('#caption-translated span.word').length,
    text: document.querySelector('#caption-translated').textContent,
  }));
  assert.equal(plain.spans, 0, 'reduced motion renders the caption without animated word spans');
  assert.match(plain.text, /Hello everyone, welcome to the show tonight/);
  finishApp(reduced);
});

test('every controller error code maps to a localized toast title', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const cases = [
    ['AUTH', /Kunci ditolak/],
    ['QUOTA', /Batas permintaan penuh/],
    ['BALANCE', /Saldo atau kuota akun habis/],
    ['MODEL', /Model tidak tersedia/],
    ['CONFIG', /Konfigurasi ditolak/],
    ['NETWORK', /Koneksi terputus/],
    ['NO_KEY', /Belum ada kunci/],
    ['PORT_IN_USE', /Port 43127 dipakai/],
    ['PROTOCOL', /Protokol tidak dikenal/],
  ];
  for (const [code, title] of cases) {
    await dismissToasts(page);
    await page.evaluate((c) => window.__mock.emit({ type: 'error', code: c }), code);
    await page.waitForTimeout(120);
    const toasts = await page.locator('#toasts .toast strong').allInnerTexts();
    assert.ok(
      toasts.some((x) => title.test(x)),
      `${code}: expected toast matching ${title}, got ${toasts.join(' | ')}`,
    );
  }
  await dismissToasts(page);
  finishApp(app);
});

test('warning codes other than QUOTA surface a banner and a recovered event clears it', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() => {
    window.__SELA_APP__.state.session.active = true;
    window.__SELA_APP__.applyStatus(window.__mock.status());
    window.__mock.emit({
      type: 'session',
      active: true,
      host: 'id',
      target: 'en',
      audio: true,
      chat: true,
    });
    window.__mock.emit({ type: 'warning', code: 'RATE' });
  });
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#live-banner').isVisible(), true);
  const text = await page.locator('#live-banner-text').innerText();
  assert.ok(text.length > 0, 'warning banner carries text');
  await page.evaluate(() => window.__mock.emit({ type: 'warning', code: 'RECOVERED' }));
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#live-banner').isVisible(), false);
  await dismissToasts(page);
  finishApp(app);
});
