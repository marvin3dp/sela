// Data view: History and Usage tables, search/filter/page size/pagination,
// export menu (CSV/JSON), localized errors, empty states, refresh and clear dialog.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  seedReady,
  openView,
  pickOption,
  dismissToasts,
  shotPair,
  auditIcons,
  assertPopupClose,
  applyTheme,
} from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

const dataCalls = (page, cmd) =>
  page.evaluate((name) => window.__mock.calls.filter((c) => c[0] === name).map((c) => c[1]), cmd);

test('history table: columns, badges, language pair, room, reasons and hover', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.click('.nav-item[data-view="data"]');
  await page.waitForFunction(
    () => document.querySelector('#view-data').getAttribute('aria-hidden') === 'false',
  );
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  assert.equal(await page.locator('#topbar-title').innerText(), 'Data');
  assert.deepEqual(await page.locator('#data-head th').allInnerTexts(), [
    'Waktu',
    'Jenis',
    'Bahasa',
    'Teks asli',
    'Terjemahan',
    'Ruang',
    'Status',
  ]);
  const rows = await page.locator('#data-body tr').allInnerTexts();
  assert.equal(rows.length, 4);
  assert.match(rows[0], /Halo semua/);
  assert.match(rows[0], /Host/);
  assert.deepEqual(
    await page.evaluate(() => {
      const td = document.querySelectorAll('#data-body tr')[0].querySelectorAll('td')[2];
      return {
        codes: Array.from(td.querySelectorAll('.route-code > span')).map((x) => x.textContent),
        arrow: td.querySelector('.route-code use')?.getAttribute('href') || '',
      };
    }),
    { codes: ['ID', 'EN'], arrow: '#i-arrow-right' },
    'language pair has its own column',
  );
  assert.equal(
    await page.locator('#data-body tr').first().locator('td').nth(1).innerText(),
    'Host',
    'type column holds only the kind',
  );
  assert.match(rows[0], /@room/, 'history rows show the LIVE room');
  assert.match(rows[0], /Selesai/);
  assert.match(rows[2], /Gagal/);
  assert.match(rows[2], /Kuota sementara penuh/);
  assert.match(rows[3], /Draft/);
  assert.match(await page.locator('#data-summary').innerText(), /Menampilkan 1–4 dari 4/);
  assert.equal(await page.locator('#data-page-label').innerText(), 'Halaman 1 dari 1');
  assert.equal(await page.locator('[data-page-nav="next"]').isDisabled(), true);
  assert.equal(await page.locator('[data-page-nav="first"]').isDisabled(), true);
  // Hovering a row never moves it. Wait for the view-in enter animation first:
  // it translates the whole view 6px for 280ms and would otherwise look like
  // the row moving under the cursor.
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.view.is-active')).animationName === 'none' ||
      document
        .querySelector('.view.is-active')
        .getAnimations()
        .every((a) => a.playState === 'finished'),
  );
  await page.waitForTimeout(60);
  const before = await page.locator('#data-body tr').first().boundingBox();
  await page.locator('#data-body tr').first().hover();
  await page.waitForTimeout(260);
  const after = await page.locator('#data-body tr').first().boundingBox();
  assert.ok(
    Math.abs(after.x - before.x) < 0.5 && Math.abs(after.y - before.y) < 0.5,
    `table row stays put on hover (${before.y} -> ${after.y})`,
  );
  const hover = await page
    .locator('#data-body tr')
    .first()
    .evaluate((el) => ({
      transform: getComputedStyle(el).transform,
      bg: getComputedStyle(el).backgroundColor,
    }));
  assert.equal(hover.transform, 'none', 'no hover transform on table rows');
  assert.notEqual(hover.bg, 'rgba(0, 0, 0, 0)', 'hover paints a background');
  await auditIcons(page, 'data-history');
  await page.evaluate(() => {
    const m = document.querySelector('#main');
    if (m) m.scrollTop = 0;
  });
  await shotPair(page, 'data-history');
  finishApp(app);
});

test('data search, kind filter, source switch, paging and page size', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  await page.fill('#data-search', 'kabar');
  await page.waitForTimeout(380);
  let hist = await dataCalls(page, 'history_list');
  assert.equal(hist.at(-1).query.search, 'kabar');
  assert.equal(hist.at(-1).query.kind, 'all');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 1);
  assert.match(await page.locator('#data-body').innerText(), /Apa kabar\?/);
  await page.fill('#data-search', '');
  await page.waitForTimeout(360);
  await pickOption(page, 'data-filter', 'draft');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 1);
  hist = await dataCalls(page, 'history_list');
  assert.equal(hist.at(-1).query.kind, 'draft');
  await pickOption(page, 'data-filter', 'all');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);

  // Usage source.
  await pickOption(page, 'data-source', 'usage');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 10);
  let usage = await dataCalls(page, 'usage_list');
  assert.equal(usage.at(-1).query.outcome, 'all');
  assert.equal(await page.locator('#data-filter option').count(), 4);
  assert.match(await page.locator('#data-body').innerText(), /Sukses/);
  assert.match(await page.locator('#data-body').innerText(), /Kuota/);
  assert.match(await page.locator('#data-body').innerText(), /gemini-3\.5-flash-lite/);
  assert.deepEqual(
    await page.locator('#data-head th').allInnerTexts(),
    [
      'Waktu',
      'Kunci',
      'Model',
      'Peran',
      'Token masuk',
      'Token keluar',
      'Audio',
      'Hasil',
      'Latensi',
    ],
    'usage table matches the metrics columns',
  );
  const firstUsage = await page.locator('#data-body tr').first().locator('td').allInnerTexts();
  assert.equal(firstUsage[2], 'gemini-3.5-flash-lite', 'usage model cell text');
  assert.equal(
    await page
      .locator('#data-body tr')
      .first()
      .locator('.metrics-model .provider-avatar use')
      .getAttribute('href'),
    '#b-google',
    'usage rows wear provider brand mark',
  );
  assert.equal(firstUsage[3], 'Terjemahan', 'usage table role column');
  assert.equal(firstUsage[4], '320', 'token-in column');
  assert.equal(firstUsage[5], '90', 'token-out column');
  assert.equal(firstUsage[6], '—', 'AI rows show a dash in Audio');
  const sttRow = page.locator('#data-body tr').filter({ hasText: 'Speech-to-Text' }).first();
  const stt = await sttRow.locator('td').allInnerTexts();
  assert.equal(stt[4], '—', 'STT rows hide token-in');
  assert.equal(stt[5], '—', 'STT rows hide token-out');
  assert.equal(stt[6], '2.4 dtk', 'STT usage row shows audio duration');
  assert.equal(
    await sttRow.locator('.metrics-model .provider-avatar use').getAttribute('href'),
    '#b-openai',
    'STT usage row uses OpenAI mark',
  );
  const lat = await page.locator('#data-body tr td:last-child').allInnerTexts();
  assert.equal(lat[0], '412 ms');
  assert.equal(lat[1], '1.3 s');
  assert.equal(await page.locator('#data-page-label').innerText(), 'Halaman 1 dari 3');
  assert.equal(await page.locator('[data-page-nav="prev"]').isDisabled(), true);
  assert.equal(await page.locator('[data-page-nav="next"]').isDisabled(), false);
  await page.click('[data-page-nav="next"]');
  await page.waitForFunction(
    () => document.querySelector('#data-page-label').textContent === 'Halaman 2 dari 3',
  );
  usage = await dataCalls(page, 'usage_list');
  assert.equal(usage.at(-1).query.page, 2);
  await page.click('[data-page-nav="last"]');
  await page.waitForFunction(
    () => document.querySelector('#data-page-label').textContent === 'Halaman 3 dari 3',
  );
  assert.equal(await page.locator('[data-page-nav="next"]').isDisabled(), true);
  await page.click('[data-page-nav="first"]');
  await page.waitForFunction(
    () => document.querySelector('#data-page-label').textContent === 'Halaman 1 dari 3',
  );
  await pickOption(page, 'data-page-size', '25');
  await page.waitForFunction(
    () => document.querySelector('#data-page-label').textContent === 'Halaman 1 dari 2',
  );
  usage = await dataCalls(page, 'usage_list');
  assert.equal(usage.at(-1).query.pageSize, 25);
  await pickOption(page, 'data-filter', 'quota');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 1);
  usage = await dataCalls(page, 'usage_list');
  assert.equal(usage.at(-1).query.outcome, 'quota');
  await pickOption(page, 'data-filter', 'all');
  await pickOption(page, 'data-page-size', '10');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 10);
  await page.fill('#data-search', 'bbbb');
  await page.waitForTimeout(380);
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 1);
  const authRow = await page.locator('#data-body tr').first().locator('td').allInnerTexts();
  assert.equal(authRow[2], 'gemini-3.5-flash-lite');
  assert.equal(authRow[6], '—', 'missing audio renders an em dash');
  assert.equal(authRow[7], 'Gagal', 'rejected key reads as Gagal');
  assert.equal(authRow[8], '—', 'missing latency renders an em dash');
  const latencyCell = page.locator('#data-body tr').first().locator('td').nth(8);
  assert.equal(
    await latencyCell.getAttribute('class'),
    'data-cell-nowrap data-muted',
    'missing latency cell gets the muted class',
  );
  assert.equal(await latencyCell.getAttribute('data-muted'), null, 'no stray data-muted attribute');
  await auditIcons(page, 'data-usage');
  await dismissToasts(page);
  await page.evaluate(() => {
    const m = document.querySelector('#main');
    if (m) m.scrollTop = 0;
  });
  await page.fill('#data-search', '');
  await pickOption(page, 'data-page-size', '25');
  await page.waitForTimeout(380);
  await dismissToasts(page);
  await shotPair(page, 'data-usage');
  finishApp(app);
});

test('export menu: CSV and JSON with active tab/search/filter, Esc and outside click', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await pickOption(page, 'data-source', 'usage');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 10);
  await page.fill('#data-search', 'bbbb');
  await page.waitForTimeout(380);
  assert.equal(await page.locator('#data-export-menu').isVisible(), false);
  await page.click('#data-export');
  await page.waitForFunction(() => document.querySelector('#data-export-menu').hidden === false);
  assert.equal(await page.locator('#data-export').getAttribute('aria-expanded'), 'true');
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.dataset.export),
    'csv',
    'first export option receives focus',
  );
  assert.equal(
    await page.locator('#data-export-menu [data-export="csv"] use').getAttribute('href'),
    '#i-file-spreadsheet',
  );
  assert.equal(
    await page.locator('#data-export-menu [data-export="json"] use').getAttribute('href'),
    '#i-file-json',
  );
  await auditIcons(page, 'data-export-menu');
  await page.waitForTimeout(120);
  await shotPair(page, 'data-export-menu');
  await page.click('#data-export-menu [data-export="csv"]');
  await page.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'export_data'));
  assert.equal(
    await page.locator('#data-export-menu').isVisible(),
    false,
    'menu closes after choosing an option',
  );
  let call = (await dataCalls(page, 'export_data')).at(-1).request;
  assert.deepEqual(call, { format: 'csv', tab: 'usage', search: 'bbbb', filter: 'all' });
  await page.waitForFunction(() =>
    /baris diekspor ke .*\.csv/.test(document.querySelector('#toasts').innerText),
  );
  assert.match(
    await page.locator('#toasts').innerText(),
    /1 baris diekspor ke \/home\/user\/Downloads\/sela-usage-20261223-070000\.csv/,
  );
  await dismissToasts(page);
  await page.click('#data-export');
  await page.waitForFunction(() => document.querySelector('#data-export-menu').hidden === false);
  await page.keyboard.press('Escape');
  assert.equal(
    await page.locator('#data-export-menu').isVisible(),
    false,
    'escape closes export menu',
  );
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'data-export',
    'focus returns to export button',
  );
  await page.click('#data-export');
  await page.waitForFunction(() => document.querySelector('#data-export-menu').hidden === false);
  await page.click('#data-label, #data-title');
  await page.waitForTimeout(120);
  assert.equal(
    await page.locator('#data-export-menu').isVisible(),
    false,
    'outside click closes export menu',
  );
  await page.click('#data-export');
  await page.click('#data-export-menu [data-export="json"]');
  await page.waitForFunction(
    () => window.__mock.calls.filter((c) => c[0] === 'export_data').length === 2,
  );
  call = (await dataCalls(page, 'export_data')).at(-1).request;
  assert.equal(call.format, 'json');
  assert.equal(call.tab, 'usage');
  await page.waitForFunction(() => /\.json/.test(document.querySelector('#toasts').innerText));
  await dismissToasts(page);
  finishApp(app);
});

test('export and query errors surface as localized sentences', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await page.evaluate(async () => {
    const original = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (cmd, args) => {
      if (cmd === 'export_data') throw 'EXPORT_WRITE';
      if (cmd === 'history_list' || cmd === 'usage_list') throw 'HISTORY_QUERY';
      return original(cmd, args);
    };
    document.querySelector('#data-export').click();
    document.querySelector('#data-export-menu [data-export="csv"]').click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('#data-refresh').click();
    await new Promise((r) => setTimeout(r, 140));
    window.__TAURI__.core.invoke = original;
  });
  await page.waitForTimeout(100);
  const toast = await page.locator('#toasts').innerText();
  assert.match(
    toast,
    /Berkas ekspor tidak dapat ditulis\. Periksa ruang disk dan izin folder\./,
    `export error localized: ${toast}`,
  );
  assert.match(
    toast,
    /Riwayat lokal tidak dapat dibaca\. Coba lagi\./,
    `query error localized: ${toast}`,
  );
  assert.ok(!/EXPORT_WRITE|HISTORY_QUERY/.test(toast), 'raw error codes never reach toasts');
  await dismissToasts(page);
  finishApp(app);
});

test('empty states: filtered no-match vs cleared data, refresh, Alt+4 and reason localization', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await page.fill('#data-search', 'tidak-ada-yang-cocok');
  await page.waitForTimeout(380);
  await page.waitForFunction(() => document.querySelector('#data-empty').hidden === false);
  assert.equal(await page.locator('#data-empty-title').innerText(), 'Tidak ada hasil yang cocok.');
  assert.equal(await page.locator('#view-data .data-table-wrap').isVisible(), false);
  await page.fill('#data-search', '');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  // Alt+4 opens Data from Live; extra reasons are localized.
  await page.click('.nav-item[data-view="live"]');
  await page.waitForTimeout(220);
  await page.keyboard.press('Alt+4');
  await page.waitForFunction(
    () => document.querySelector('#view-data').getAttribute('aria-hidden') === 'false',
  );
  await page.evaluate(() => {
    window.__mock.history.push({
      id: 5,
      ts: 1766399500000,
      sessionId: 1,
      kind: 'comment',
      sourceId: 'c3',
      original: 'Komentar ramai',
      translated: null,
      reason: 'LATE',
      lang: null,
      status: 'error',
      hostLang: 'id',
      targetLang: 'en',
      room: '@room',
    });
    window.__mock.history.push({
      id: 6,
      ts: 1766399400000,
      sessionId: 1,
      kind: 'draft',
      sourceId: 'd2',
      original: 'Draf tanpa bahasa',
      translated: null,
      reason: 'NO_LANG',
      lang: null,
      status: 'error',
      hostLang: null,
      targetLang: null,
      room: '@room',
    });
  });
  await page.click('#data-refresh');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 6);
  const reasons = await page.locator('#data-body').innerText();
  assert.match(reasons, /Dilewati saat ramai/, 'LATE reason localized');
  assert.match(reasons, /Bahasa host belum diketahui/, 'NO_LANG reason localized');
  assert.ok(!/\bNO_LANG\b|\bLATE\b/.test(reasons), 'raw reason codes never appear in Data');
  // Light theme renders the same data.
  await applyTheme(page, 'dark');
  await shotPair(page, 'data-history-extra');
  await applyTheme(page, 'dark');

  // Clear data via the confirmation dialog in Settings -> Penghubung.
  assert.equal(
    await page.locator('#view-data #data-clear').count(),
    0,
    'Data view no longer holds the clear button',
  );
  assert.equal(
    await page.locator('#view-data #data-refresh').count(),
    1,
    'Data view header keeps the refresh button',
  );
  assert.equal(
    await page.locator('#set-bridge #data-clear').count(),
    1,
    'Clear data sits in Settings -> Penghubung',
  );
  assert.equal(
    await page.locator('#set-bridge .setting-actions button').count(),
    2,
    'Reset statistics and Clear data share one action row',
  );
  await openView(page, 'settings', 300);
  await page.evaluate(() => document.querySelector('#set-bridge').scrollIntoView());
  await page.waitForTimeout(160);
  await page.click('#data-clear');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  assert.equal(await page.locator('#data-clear-title').innerText(), 'Hapus semua data?');
  assert.equal(
    await page.evaluate(() =>
      Boolean(document.activeElement && document.activeElement.id === 'data-clear-confirm'),
    ),
    true,
    'confirm button receives focus',
  );
  await auditIcons(page, 'data-clear');
  await assertPopupClose(page, '#data-clear-root', '#data-clear-close', 'clear data dialog');
  await shotPair(page, 'data-clear-dialog');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  assert.equal((await dataCalls(page, 'clear_data')).length, 0, 'escape closes without clearing');
  await page.click('#data-clear');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  await page.click('#data-clear-cancel');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  assert.equal((await dataCalls(page, 'clear_data')).length, 0, 'cancel closes without clearing');
  await page.click('#data-clear');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  await page.click('#data-clear-confirm');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  assert.equal((await dataCalls(page, 'clear_data')).length, 1);
  await dismissToasts(page);
  await openView(page, 'data', 360);
  await page.waitForFunction(() => document.querySelector('#data-empty').hidden === false);
  assert.equal(await page.locator('#data-empty-title').innerText(), 'Belum ada data.');
  assert.equal(
    await page.locator('#data-empty-text').innerText(),
    'Riwayat terjemahan dan komentar yang masuk akan muncul di sini setelah sesi LIVE berjalan.',
  );
  await pickOption(page, 'data-source', 'usage');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 0);
  await auditIcons(page, 'data-empty');
  await dismissToasts(page);
  assert.equal(await page.locator('#data-empty-title').innerText(), 'Belum ada data.');
  assert.equal(
    await page.locator('#data-empty-text').innerText(),
    'Penggunaan kunci akan tercatat di sini saat Sela memanggil provider.',
  );
  await shotPair(page, 'data-empty');
  finishApp(app);
});

test('data view follows English locale', async (t) => {
  const app = await h.openApp(t, { locale: 'en-US' });
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 420);
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  assert.equal(await page.locator('#topbar-title').innerText(), 'Data');
  assert.match(await page.locator('#data-summary').innerText(), /Showing 1–4 of 4/);
  assert.deepEqual(
    await page
      .locator('#data-export-menu [data-export]')
      .allInnerTexts()
      .then((xs) => xs.map((x) => x.replace(/\s+/g, ' ').trim())),
    ['Export CSV.csv', 'Export JSON.json'],
  );
  finishApp(app);
});

test('data table: page size selector, first-page nav states and no row copy button', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Seed enough history rows for a second page so the pager assertions below
  // are unconditional (4 seed rows alone fit one page at pageSize 10).
  await page.evaluate(() => {
    for (let i = 0; i < 12; i++) {
      window.__mock.history.push({
        id: 100 + i,
        ts: 1766300000000 - i * 1000,
        sessionId: 1,
        kind: 'comment',
        sourceId: `cx${i}`,
        original: `Komentar ${i}`,
        translated: `Comment ${i}`,
        reason: null,
        lang: null,
        status: 'ok',
        hostLang: 'id',
        targetLang: 'en',
        room: '@room',
      });
    }
  });
  await openView(page, 'data', 380);
  const calls = () =>
    page.evaluate(() =>
      window.__mock.calls.filter((c) => c[0] === 'history_list').map((c) => c[1].query),
    );
  // Page size 25 requests a larger page and hides paging controls.
  await pickOption(page, 'data-page-size', '25');
  await page.waitForTimeout(320);
  assert.equal((await calls()).at(-1).pageSize, 25, 'history_list receives the chosen pageSize');
  await pickOption(page, 'data-page-size', '10');
  await page.waitForTimeout(320);
  assert.equal((await calls()).at(-1).pageSize, 10);
  // First page: prev/first disabled, next/last enabled when more than one page.
  const pager = await page.evaluate(() => {
    const get = (n) => document.querySelector(`[data-page-nav="${n}"]`);
    return {
      prev: get('prev')?.disabled,
      first: get('first')?.disabled,
      next: get('next')?.disabled,
      last: get('last')?.disabled,
      label: document.querySelector('#data-page-label')?.textContent || '',
    };
  });
  assert.equal(pager.next, false, '16 history rows span more than one page');
  assert.equal(pager.prev, true, 'prev disabled on page 1');
  assert.equal(pager.first, true, 'first disabled on page 1');
  assert.equal(pager.last, false, 'last enabled when more pages exist');
  await page.click('[data-page-nav="last"]');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-page-nav="next"]').isDisabled(), true);
  assert.equal(await page.locator('[data-page-nav="last"]').isDisabled(), true);
  // The data table intentionally has no per-row copy button (copy lives on
  // provider endpoints only); guard against it silently reappearing untested.
  assert.equal(await page.locator('#data-body [data-copy], #data-body .data-copy').count(), 0);
  await dismissToasts(page);
  finishApp(app);
});

test('clear data dialog close button and backdrop close without clearing', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'settings', 300);
  await page.evaluate(() => document.querySelector('#set-bridge').scrollIntoView());
  await page.waitForTimeout(160);
  const clears = () =>
    page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'clear_data').length);
  const openDialog = async () => {
    await page.click('#data-clear');
    await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  };
  await openDialog();
  await page.click('#data-clear-close');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  assert.equal(await clears(), 0, 'close button closes without clearing');
  await openDialog();
  // Backdrop click outside the sheet closes the dialog.
  await page.mouse.click(4, 4);
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  assert.equal(await clears(), 0, 'backdrop click closes without clearing');
  finishApp(app);
});

test('switching data source refreshes the filter trigger label', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  const filterLabel = page.locator('[data-select-trigger="data-filter"] .select-trigger-label');
  const filterMenu = page.locator('[data-select-menu="data-filter"]');
  assert.equal(await filterLabel.innerText(), 'Semua jenis');
  await pickOption(page, 'data-source', 'usage');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 10);
  assert.equal(await filterMenu.isHidden(), true, 'filter menu stays closed');
  assert.equal(
    await filterLabel.innerText(),
    'Semua hasil',
    'trigger follows the usage filter set',
  );
  assert.equal(
    await page
      .locator('[data-select-menu="data-filter"] .select-option[data-value="all"]')
      .getAttribute('aria-checked'),
    'true',
  );
  await pickOption(page, 'data-source', 'history');
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  assert.equal(await filterLabel.innerText(), 'Semua jenis', 'trigger returns to the history set');
  finishApp(app);
});

test('data table card corners: toolbar and footer follow the card radius, popovers stay unclipped', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 380);
  await page.waitForFunction(() => document.querySelectorAll('#data-body tr').length === 4);
  const corners = await page.evaluate(() => {
    const card = document.querySelector('#view-data .data-card');
    const cs = getComputedStyle(card);
    const toolbar = getComputedStyle(card.querySelector('.data-toolbar'));
    const foot = getComputedStyle(card.querySelector('.data-foot'));
    return {
      cardRadius: parseFloat(cs.borderTopLeftRadius),
      overflow: cs.overflow,
      toolbar: [toolbar.borderTopLeftRadius, toolbar.borderTopRightRadius],
      foot: [foot.borderBottomRightRadius, foot.borderBottomLeftRadius],
    };
  });
  const inner = `${corners.cardRadius - 1}px`;
  assert.equal(corners.overflow, 'visible', 'card itself stays unclipped');
  assert.deepEqual(corners.toolbar, [inner, inner], 'toolbar top corners follow the card');
  assert.deepEqual(corners.foot, [inner, inner], 'footer bottom corners follow the card');
  // Empty state: footer still rounds the bottom of the card.
  await page.fill('#data-search', 'no-such-row-zzz');
  await page.waitForTimeout(420);
  assert.equal(await page.locator('#data-empty').isVisible(), true);
  const emptyFoot = await page.evaluate(() => {
    const foot = document.querySelector('#view-data .data-foot');
    return getComputedStyle(foot).borderBottomLeftRadius;
  });
  assert.equal(emptyFoot, inner, 'empty table footer still rounds the bottom corners');
  // The Export menu and the page-size pager menu must still escape the card.
  await page.fill('#data-search', '');
  await page.waitForTimeout(420);
  await page.click('#data-export');
  await page.waitForTimeout(180);
  const exportMenu = await page.locator('#data-export-menu').boundingBox();
  const cardBox = await page.locator('#view-data .data-card').boundingBox();
  assert.ok(exportMenu && exportMenu.x >= cardBox.x - 1 && exportMenu.y >= cardBox.y);
  await page.keyboard.press('Escape');
  await page.locator('[data-select-trigger="data-page-size"]').click();
  await page.waitForTimeout(180);
  const pagerMenu = await page.locator('[data-select-menu="data-page-size"]').boundingBox();
  assert.ok(pagerMenu, 'pager menu visible');
  finishApp(app);
});
