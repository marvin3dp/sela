// Metrics: KPI cards, latency percentile strip + fullscreen chart, gateway
// router + fullscreen, zoom docks, filters, pagination, refresh, live usage.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startHarness,
  finishApp,
  seedReady,
  openView,
  pickOption,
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

test('metrics KPIs, percentile strip, gateway nodes and row provider marks', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  assert.equal(await page.locator('#view-metrics').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('#topbar-title').innerText(), 'Metrik');
  assert.equal(await page.locator('#metric-calls').innerText(), '18');
  assert.match(
    await page.locator('#metric-calls-note').innerText(),
    /3 gagal/,
    '3 QUOTA rows out of 18',
  );
  assert.equal(await page.locator('#metric-in').innerText(), '2.619', 'token-in total 18 rows');
  assert.equal(await page.locator('#metric-out').innerText(), '729', 'token-out total 18 rows');
  assert.equal(
    await page.locator('#metric-stt').innerText(),
    '13',
    'Speech-to-Text KPI shows audio seconds',
  );
  assert.equal(
    await page.locator('.metrics-kpis .stat-label').last().innerText(),
    'Speech-to-Text',
    'KPI spells out Speech-to-Text',
  );
  assert.equal(await page.locator('#metric-stt-unit').innerText(), 'dtk');
  assert.equal(await page.locator('#metric-stt-note').innerText(), '4 panggilan · 1 gagal');
  // Latency strip: nearest-rank percentiles over every filtered row.
  const strip = await page.evaluate(() => ({
    p50: document.querySelector('#lat-p50').textContent,
    p75: document.querySelector('#lat-p75').textContent,
    p90: document.querySelector('#lat-p90').textContent,
    p95: document.querySelector('#lat-p95').textContent,
    p99: document.querySelector('#lat-p99').textContent,
    cols: getComputedStyle(document.querySelector('.latency-strip')).gridTemplateColumns.split(' ')
      .length,
    bars: Array.from(document.querySelectorAll('.latency-bar i')).map((el) =>
      el.style.getPropertyValue('--w'),
    ),
    colors: Array.from(document.querySelectorAll('.latency-bar i')).map(
      (el) => getComputedStyle(el).backgroundColor,
    ),
    overflow:
      document.querySelector('#latency-percentiles').scrollWidth -
      document.querySelector('#latency-percentiles').clientWidth,
    expand: Boolean(document.querySelector('#latency-expand')),
    label: document.querySelector('#latency-percentiles').getAttribute('aria-label'),
    desc: (document.getElementById('latency-samples-desc') || {}).textContent || '',
    oldSamples: Boolean(document.querySelector('#latency-samples')),
  }));
  assert.deepEqual(
    [strip.p50, strip.p75, strip.p90, strip.p95, strip.p99],
    ['316', '401', '452', '469', '469'],
    'nearest-rank percentiles',
  );
  assert.equal(strip.cols, 5, 'five percentile cells on one row');
  assert.equal(strip.bars[4], '100%', 'P99 is the full bar');
  assert.ok(strip.bars[0] && parseInt(strip.bars[0], 10) < 100, 'P50 bar shorter than P99');
  assert.ok(strip.overflow <= 1, 'latency card does not overflow');
  assert.equal(new Set(strip.colors).size, 5, 'each percentile keeps its own colour');
  assert.equal(strip.expand, true, 'fullscreen button replaced the samples label');
  assert.equal(strip.oldSamples, false, 'old samples label is gone');
  // The card is named by its visible title (aria-labelledby); the sample count
  // lives in the aria-describedby node so screen readers announce both.
  assert.equal(strip.label, null);
  assert.match(strip.desc, /18 sampel/);
  // Gateway.
  assert.equal(await page.locator('#router-title').innerText(), 'Gateway');
  assert.equal(await page.locator('#router-expand use').getAttribute('href'), '#i-maximize');
  assert.ok(
    (await page.locator('#router-svg .router-link').count()) >= 2,
    'router draws links for active models',
  );
  assert.ok(
    (await page.locator('.router-legend').first().innerText()).includes('Speech-to-Text'),
    'gateway legend spells out Speech-to-Text',
  );
  const linkGap = () =>
    page.evaluate(() => {
      const stage = document.querySelector('#router-stage').getBoundingClientRect();
      const svg = document.querySelector('#router-svg');
      const links = Array.from(svg.querySelectorAll('.router-link[data-route-link]'));
      const nodes = Array.from(document.querySelectorAll('#router-nodes .router-node.is-route'));
      return links.map((p, i) => {
        const end = p.getPointAtLength(p.getTotalLength());
        const r = nodes[i].getBoundingClientRect();
        return Math.abs(end.x - (r.left - stage.left));
      });
    });
  for (const gap of await linkGap())
    assert.ok(gap <= 2, `gateway link touches node left edge (gap ${gap.toFixed(1)}px)`);
  await page.click('#btn-sidebar');
  await page.waitForTimeout(420);
  for (const gap of await linkGap())
    assert.ok(
      gap <= 2,
      `gateway link stays attached after closing sidebar (gap ${gap.toFixed(1)}px)`,
    );
  assert.ok(
    (await page.locator('#router-svg .router-link').count()) >= 2,
    'links redrawn after sidebar closes',
  );
  await page.click('#btn-sidebar');
  await page.waitForTimeout(420);
  // Metrics rows wear the brand mark of their own provider.
  const logos = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#metrics-body .metrics-model .provider-avatar use')).map(
      (u) => u.getAttribute('href'),
    ),
  );
  assert.ok(logos.length >= 6, `metrics rows carry avatars: ${logos.length}`);
  for (const mark of ['#b-google', '#b-deepseek', '#b-openai'])
    assert.ok(logos.includes(mark), `rows use ${mark}: ${JSON.stringify([...new Set(logos)])}`);
  assert.ok(
    logos.every((x) =>
      ['#b-google', '#b-deepseek', '#b-openai', '#b-anthropic', '#b-deepgram'].includes(x),
    ),
    'metrics logos are real brand symbols',
  );
  const head = await page.locator('#metrics-table thead th').allInnerTexts();
  assert.deepEqual(head, [
    'Waktu',
    'Model',
    'Peran',
    'Token masuk',
    'Token keluar',
    'Audio',
    'Latensi',
    'Status',
  ]);
  // Row details: AI row shows tokens/a dash; STT row shows dashes for tokens and audio duration.
  // Seed rows sort by ts; the first row is whichever role the newest call used.
  const firstRow = await page.locator('#metrics-body tr').first().locator('td').allInnerTexts();
  assert.ok(
    ['Terjemahan', 'Compose', 'Speech-to-Text'].includes(firstRow[2]),
    `row role tag present: ${firstRow[2]}`,
  );
  assert.ok(['Sukses', 'Kuota'].includes(firstRow[7]), `row status tag present: ${firstRow[7]}`);
  await pickOption(page, 'metrics-role', 'stt');
  await page.waitForTimeout(360);
  const sttRow = await page.locator('#metrics-body tr').first().locator('td').allInnerTexts();
  assert.equal(sttRow[3], '—', 'STT row token-in is a dash');
  assert.equal(sttRow[4], '—', 'STT row token-out is a dash');
  assert.equal(sttRow[5], '2.4 dtk', 'STT row audio column shows duration');
  assert.match(sttRow[6], /\d+ ms|—/, 'STT row keeps latency column');
  assert.equal(sttRow[2], 'Speech-to-Text', 'STT row role tag');
  await pickOption(page, 'metrics-role', 'all');
  await page.waitForTimeout(360);
  assert.equal(await page.locator('#metrics-table thead th').count(), head.length);
  await auditIcons(page, 'metrics');
  await page.evaluate(() => {
    document.querySelector('#main').scrollTop = 0;
  });
  await shotPair(page, 'metrics-top');
  await page.evaluate(() => {
    document.querySelector('#main').scrollTop = 760;
  });
  await page.waitForTimeout(240);
  await shotPair(page, 'metrics-table');
  await page.evaluate(() => {
    document.querySelector('#main').scrollTop = 0;
  });
  finishApp(app);
});

test('metrics filters, search, pagination and refresh', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  const calls = () =>
    page.evaluate(() =>
      window.__mock.calls.filter((c) => c[0] === 'metrics_list').map((c) => c[1].query),
    );
  assert.equal(await page.locator('#metrics-body tr').count(), 10, 'page size 10');
  assert.equal(await page.locator('#metrics-page-label').innerText(), 'Halaman 1 dari 2');
  assert.equal(await page.locator('[data-metrics-nav="prev"]').isDisabled(), true);
  assert.equal(await page.locator('[data-metrics-nav="next"]').isDisabled(), false);
  await page.click('[data-metrics-nav="next"]');
  await page.waitForFunction(
    () => document.querySelector('#metrics-page-label').textContent === 'Halaman 2 dari 2',
  );
  assert.equal((await calls()).at(-1).page, 2);
  assert.equal(await page.locator('[data-metrics-nav="next"]').isDisabled(), true);
  await page.click('[data-metrics-nav="first"]');
  await page.waitForFunction(
    () => document.querySelector('#metrics-page-label').textContent === 'Halaman 1 dari 2',
  );
  await page.click('[data-metrics-nav="last"]');
  await page.waitForFunction(
    () => document.querySelector('#metrics-page-label').textContent === 'Halaman 2 dari 2',
  );
  await page.click('[data-metrics-nav="prev"]');
  await page.waitForFunction(
    () => document.querySelector('#metrics-page-label').textContent === 'Halaman 1 dari 2',
  );
  // Status filter.
  await pickOption(page, 'metrics-status', 'error');
  await page.waitForTimeout(340);
  assert.equal((await calls()).at(-1).status, 'error');
  assert.equal(await page.locator('#metrics-body tr').count(), 3, 'three QUOTA rows');
  await pickOption(page, 'metrics-status', 'all');
  await page.waitForTimeout(300);
  // Role filter compose.
  await pickOption(page, 'metrics-role', 'compose');
  await page.waitForTimeout(320);
  assert.equal((await calls()).at(-1).role, 'compose');
  assert.ok((await page.locator('#metrics-body tr').count()) > 0);
  await pickOption(page, 'metrics-role', 'all');
  await page.waitForTimeout(300);
  // Search (debounced).
  await page.fill('#metrics-search', 'deepseek');
  await page.waitForTimeout(460);
  assert.equal((await calls()).at(-1).search, 'deepseek');
  const texts = await page.locator('#metrics-body').innerText();
  assert.match(texts, /deepseek-flash/);
  assert.ok(!/gemini/.test(texts), 'search narrows rows to matching provider/model');
  // Search with no match shows the filtered empty state.
  await page.fill('#metrics-search', 'tidak-ada-model');
  await page.waitForTimeout(460);
  assert.equal(await page.locator('#metrics-empty').isVisible(), true);
  assert.equal(
    await page.locator('#metrics-empty-title').innerText(),
    'Tidak ada hasil yang cocok.',
  );
  assert.equal(await page.locator('#view-metrics .data-table-wrap').isVisible(), false);
  await page.fill('#metrics-search', '');
  await page.waitForTimeout(460);
  // Refresh re-fetches.
  const count = (await calls()).length;
  await page.click('#metrics-refresh');
  await page.waitForTimeout(300);
  assert.ok((await calls()).length > count, 'refresh re-invokes metrics_list');
  // Toolbar geometry: filters are right-anchored, separated from search.
  const geo = await page.evaluate(() => {
    const tb = document.querySelector('#view-metrics .data-toolbar');
    const s = tb.querySelector('.data-search').getBoundingClientRect();
    const filters = Array.from(tb.querySelectorAll('.data-filter-wrap')).map((el) =>
      el.getBoundingClientRect(),
    );
    return {
      tbRight: tb.getBoundingClientRect().right,
      searchRight: s.right,
      filterLeft: Math.min(...filters.map((f) => f.left)),
      filterRight: Math.max(...filters.map((f) => f.right)),
      searchMax: getComputedStyle(tb.querySelector('.data-search')).maxWidth,
      gap: getComputedStyle(tb).gap,
      pad: getComputedStyle(tb).padding,
    };
  });
  assert.ok(
    geo.tbRight - geo.filterRight <= 20,
    `metrics filters anchor to the right: ${JSON.stringify(geo)}`,
  );
  assert.ok(
    geo.filterLeft - geo.searchRight >= 24,
    `metrics filters separated from search: ${JSON.stringify(geo)}`,
  );
  assert.equal(geo.searchMax, '420px', 'metrics search shares the data search cap');
  assert.equal(geo.gap, '8px');
  assert.equal(geo.pad, '16px');
  finishApp(app);
});

test('latency fullscreen: chart, dots, legend, inert background, focus and zoom', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  await page.click('#latency-expand');
  await page.waitForTimeout(260);
  assert.equal(
    await page.locator('#latency-fullscreen').isVisible(),
    true,
    'fullscreen latency opens',
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('.app-frame').inert),
    true,
    'background inert while fullscreen latency is open',
  );
  const fs = await page.evaluate(() => ({
    samples: document.querySelector('#latency-fullscreen-samples').textContent,
    path:
      document.querySelector('#latency-chart-svg path.latency-chart-line')?.getAttribute('d') || '',
    dots: document.querySelectorAll('#latency-chart-svg .latency-chart-dot').length,
    dotColors: Array.from(document.querySelectorAll('#latency-chart-svg .latency-chart-dot')).map(
      (el) => el.getAttribute('fill'),
    ),
    cards: document.querySelectorAll('#latency-legend .latency-fs-card').length,
    cardLabels: Array.from(
      document.querySelectorAll('#latency-legend .latency-fs-card .latency-legend-top'),
    ).map((el) => el.textContent.trim()),
    cardTones: Array.from(
      document.querySelectorAll('#latency-legend .latency-fs-card .latency-legend-top i'),
    ).map((el) => getComputedStyle(el).backgroundColor),
    legendValues: Array.from(document.querySelectorAll('#latency-legend strong')).map((el) =>
      el.textContent.trim(),
    ),
    grid: document.querySelectorAll('#latency-chart .latency-chart-grid span').length,
    xlabels: Array.from(document.querySelectorAll('#latency-chart-svg .latency-chart-label')).map(
      (el) => el.textContent,
    ),
    overflow:
      document.querySelector('#latency-fullscreen').scrollWidth -
      document.querySelector('#latency-fullscreen').clientWidth,
    focus: document.activeElement && document.activeElement.id,
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  assert.equal(fs.samples, '18 sampel');
  assert.match(fs.path, /^M .* C /, 'chart draws a smooth bezier path');
  assert.equal(fs.dots, 5, 'one coloured dot per percentile');
  assert.equal(new Set(fs.dotColors).size, 5, 'fullscreen dots are all distinct colours');
  assert.deepEqual(fs.xlabels, ['P50', 'P75', 'P90', 'P95', 'P99']);
  assert.equal(fs.cards, 5, 'fullscreen shows five percentile cells');
  assert.deepEqual(fs.cardLabels, ['P50', 'P75', 'P90', 'P95', 'P99']);
  assert.equal(new Set(fs.cardTones).size, 5, 'percentile cells keep distinct colours');
  assert.deepEqual(fs.legendValues, ['316 ms', '401 ms', '452 ms', '469 ms', '469 ms']);
  assert.equal(fs.grid, 3, 'three horizontal grid lines');
  assert.ok(fs.overflow <= 1 && fs.doc <= 1, 'fullscreen latency does not overflow');
  assert.equal(fs.focus, 'latency-fullscreen-close', 'close button receives focus');
  await shotPair(page, 'metrics-latency-fullscreen');
  // Zoom in: plot scales via CSS transform and stays in bounds.
  const dock = await page.evaluate(() => {
    const list = Array.from(
      document.querySelectorAll('#latency-fullscreen .zoom-dock [data-zoom-step]'),
    ).map((b) => ({
      step: b.dataset.zoomStep,
      href: b.querySelector('use')?.getAttribute('href'),
      disabled: b.disabled,
    }));
    const d = document.querySelector('#latency-fullscreen .zoom-dock').getBoundingClientRect();
    const chart = document.querySelector('#latency-chart').getBoundingClientRect();
    return {
      steps: list,
      icons: Array.from(document.querySelectorAll('#latency-fullscreen .zoom-dock use')).map((u) =>
        u.getAttribute('href'),
      ),
      inside:
        d.left >= chart.left &&
        d.right <= chart.right &&
        d.top >= chart.top &&
        d.bottom <= chart.bottom,
      val: document.querySelector('#latency-fullscreen .zoom-value').textContent,
    };
  });
  assert.deepEqual(
    dock.steps.map((s) => s.step),
    ['out', 'in', 'reset'],
  );
  assert.deepEqual(dock.icons, ['#i-zoom-out', '#i-zoom-in', '#i-rotate-ccw']);
  assert.equal(dock.inside, true, 'latency zoom dock sits inside the chart');
  assert.equal(dock.val, '100%');
  assert.equal(dock.steps[2].disabled, true, 'reset disabled at 100%');
  await page.click('#latency-fullscreen .zoom-dock [data-zoom-step="in"]');
  // The chart transform is CSS-transitioned to 1.2; wait for it to settle
  // instead of reading it after a fixed delay (slow headless runners lag).
  await page.waitForFunction(
    () =>
      parseFloat(
        (
          getComputedStyle(document.querySelector('#latency-chart-plot')).transform.match(
            /matrix\(([\d.]+)/,
          ) || []
        )[1] || '0',
      ) >= 1.199,
    null,
    { timeout: 2000 },
  );
  assert.equal(await page.locator('#latency-fullscreen .zoom-value').innerText(), '120%');
  const zoomed = await page.evaluate(() => ({
    transform: getComputedStyle(document.querySelector('#latency-chart-plot')).transform,
    overflow:
      document.querySelector('#latency-fullscreen').scrollWidth -
      document.querySelector('#latency-fullscreen').clientWidth,
    resetDisabled: document.querySelector('#latency-fullscreen .zoom-dock [data-zoom-step="reset"]')
      .disabled,
  }));
  assert.match(zoomed.transform, /matrix\(1\.(19|2)[0-9]*,/, 'chart plot scales with zoom');
  assert.ok(zoomed.overflow <= 1, 'zoomed fullscreen chart stays in bounds');
  assert.equal(zoomed.resetDisabled, false);
  await shotPair(page, 'metrics-latency-fullscreen-zoom');
  await page.click('#latency-fullscreen .zoom-dock [data-zoom-step="out"]');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#latency-fullscreen .zoom-value').innerText(), '100%');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('#latency-fullscreen').isVisible(),
    false,
    'escape closes fullscreen latency',
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('.app-frame').inert),
    false,
    'background interactive again',
  );
  await page.waitForFunction(() => document.activeElement?.id === 'latency-expand', null, {
    timeout: 1500,
  });
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'latency-expand',
    'focus returns to the expand button',
  );
  finishApp(app);
});

test('gateway fullscreen and in-card zoom docks', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  // In-card dock sits bottom-left inside the stage and never overlaps a node.
  const cardDock = await page.evaluate(() => {
    const d = document.querySelector('#router-card .zoom-dock').getBoundingClientRect();
    const st = document.querySelector('#router-stage').getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('#router-nodes .router-node')).map((el) =>
      el.getBoundingClientRect(),
    );
    return {
      inside: d.left >= st.left && d.right <= st.right && d.top >= st.top && d.bottom <= st.bottom,
      bottomLeft: d.left - st.left <= 24 && st.bottom - d.bottom <= 24,
      hits: nodes.some(
        (n) => n.left < d.right && n.right > d.left && n.top < d.bottom && n.bottom > d.top,
      ),
      inlineLatencyDock: Boolean(document.querySelector('#latency-percentiles .zoom-dock')),
      val: document.querySelector('#router-card .zoom-value').textContent,
    };
  });
  assert.equal(cardDock.inside, true, 'in-card gateway dock sits inside the stage');
  assert.equal(cardDock.bottomLeft, true, 'in-card gateway dock is bottom-left');
  assert.equal(cardDock.hits, false, 'in-card gateway dock never overlaps a model node');
  assert.equal(
    cardDock.inlineLatencyDock,
    false,
    'inline latency card has no zoom controls (fullscreen only)',
  );
  await page.click('#router-card .zoom-dock [data-zoom-step="in"]');
  await page.waitForFunction(
    () =>
      parseFloat(
        (
          getComputedStyle(document.querySelector('#router-stage .router-graphic')).transform.match(
            /matrix\(([\d.]+)/,
          ) || []
        )[1] || '0',
      ) >= 1.199,
    null,
    { timeout: 2000 },
  );
  const gwZoom = await page.evaluate(() => ({
    val: document.querySelector('#router-card .zoom-value').textContent,
    transform: getComputedStyle(document.querySelector('#router-stage .router-graphic')).transform,
    overflow:
      document.querySelector('#router-card').scrollWidth -
      document.querySelector('#router-card').clientWidth,
  }));
  assert.equal(gwZoom.val, '120%');
  assert.match(
    gwZoom.transform,
    /matrix\(1\.(19|2)[0-9]*,/,
    'in-card gateway svg scales with zoom',
  );
  assert.ok(gwZoom.overflow <= 1, 'zoomed gateway stays inside its card');
  await page.click('#router-card .zoom-dock [data-zoom-step="reset"]');
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#router-card .zoom-value').innerText(), '100%');
  // Fullscreen gateway.
  await page.click('#router-expand');
  await page.waitForTimeout(300);
  assert.equal(
    await page.locator('#router-fullscreen').isVisible(),
    true,
    'fullscreen router opens',
  );
  assert.ok((await page.locator('#router-svg-full .router-link').count()) >= 2);
  await shotPair(page, 'metrics-router-fullscreen');
  const fs = await page.evaluate(() => {
    const d = document.querySelector('#router-fullscreen .zoom-dock').getBoundingClientRect();
    const st = document.querySelector('#router-stage-full').getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('#router-nodes-full .router-node')).map(
      (el) => el.getBoundingClientRect(),
    );
    return {
      inside: d.left >= st.left && d.right <= st.right && d.top >= st.top && d.bottom <= st.bottom,
      bottomLeft: d.left - st.left <= 24 && st.bottom - d.bottom <= 24,
      hits: nodes.some(
        (n) => n.left < d.right && n.right > d.left && n.top < d.bottom && n.bottom > d.top,
      ),
      val: document.querySelector('#router-fullscreen .zoom-value').textContent,
    };
  });
  assert.equal(fs.inside, true);
  assert.equal(fs.bottomLeft, true);
  assert.equal(fs.hits, false);
  assert.equal(fs.val, '100%');
  await page.click('#router-fullscreen .zoom-dock [data-zoom-step="in"]');
  await page.waitForFunction(
    () =>
      parseFloat(
        (
          getComputedStyle(
            document.querySelector('#router-stage-full .router-graphic'),
          ).transform.match(/matrix\(([\d.]+)/) || []
        )[1] || '0',
      ) >= 1.199,
    null,
    { timeout: 2000 },
  );
  const zoomed = await page.evaluate(() => ({
    val: document.querySelector('#router-fullscreen .zoom-value').textContent,
    transform: getComputedStyle(document.querySelector('#router-stage-full .router-graphic'))
      .transform,
    overflow:
      document.querySelector('#router-fullscreen').scrollWidth -
      document.querySelector('#router-fullscreen').clientWidth,
  }));
  assert.equal(zoomed.val, '120%');
  assert.match(
    zoomed.transform,
    /matrix\(1\.(19|2)[0-9]*,/,
    'fullscreen router svg scales with zoom',
  );
  assert.ok(zoomed.overflow <= 1, 'zoomed router does not overflow');
  await shotPair(page, 'metrics-router-fullscreen-zoom');
  await page.click('#router-fullscreen .zoom-dock [data-zoom-step="reset"]');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#router-fullscreen .zoom-value').innerText(), '100%');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('#router-fullscreen').isVisible(),
    false,
    'escape closes fullscreen router',
  );
  finishApp(app);
});

test('live usage events prepend a row and pulse the gateway', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // Hold the debounced metrics_list reload so the optimistic live row is not
  // wiped before the assertion (a fast reload otherwise races the fixed wait).
  await page.evaluate(() => {
    const instance = window.__TAURI__.core;
    const original = instance.invoke;
    instance.invoke = async (cmd, args) => {
      if (cmd === 'metrics_list') await new Promise((r) => setTimeout(r, 2000));
      return original(cmd, args);
    };
  });
  await openView(page, 'metrics', 460);
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'usage',
      provider: 'google',
      model: 'gemini-3.5-flash-lite',
      role: 'translate',
      status: 'ok',
      input_tokens: 320,
      output_tokens: 90,
      latency_ms: 640,
      at_ms: 1766400500000,
    }),
  );
  await page.waitForTimeout(140);
  assert.ok(
    (await page.locator('#router-pulses .router-pulse').count()) >= 1,
    'usage event spawns a router pulse',
  );
  assert.match(
    await page.locator('#metrics-body tr').first().innerText(),
    /320/,
    'live usage row prepended',
  );
  finishApp(app);
});

test('metrics empty state when no calls match and KPIs follow filters', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() => {
    window.__mock.metrics.length = 0;
  });
  await openView(page, 'metrics', 460);
  assert.equal(await page.locator('#metrics-empty').isVisible(), true);
  assert.equal(await page.locator('#metric-calls').innerText(), '0');
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'usage',
      provider: 'deepseek',
      model: 'deepseek-flash',
      role: 'compose',
      status: 'ok',
      input_tokens: 44,
      output_tokens: 12,
      latency_ms: 500,
      at_ms: 1766400500000,
    }),
  );
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('#metrics-body tr').count(),
    1,
    'live row renders in empty metrics table',
  );
  assert.equal(await page.locator('#metrics-empty').isVisible(), false);
  finishApp(app);
});

test('fullscreen overlays close via button and backdrop; zoom clamps at its limits', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  // Zoom clamps: step out until ZOOM_MIN (60%), step in until ZOOM_MAX (240%).
  const dock = '#router-card .zoom-dock';
  for (let i = 0; i < 6; i++) {
    if (await page.locator(`${dock} [data-zoom-step="out"]`).isDisabled()) break;
    await page.click(`${dock} [data-zoom-step="out"]`);
  }
  assert.equal(await page.locator('#router-card .zoom-value').innerText(), '60%');
  assert.equal(
    await page.locator(`${dock} [data-zoom-step="out"]`).isDisabled(),
    true,
    'out disabled at 60%',
  );
  for (let i = 0; i < 12; i++) {
    if (await page.locator(`${dock} [data-zoom-step="in"]`).isDisabled()) break;
    await page.click(`${dock} [data-zoom-step="in"]`);
  }
  assert.equal(await page.locator('#router-card .zoom-value').innerText(), '240%');
  await page.click(`${dock} [data-zoom-step="in"]`);
  assert.equal(
    await page.locator('#router-card .zoom-value').innerText(),
    '240%',
    'zoom clamps at 240%',
  );
  await page.click(`${dock} [data-zoom-step="reset"]`);
  assert.equal(await page.locator('#router-card .zoom-value').innerText(), '100%');
  // Router fullscreen closes with its close button and restores focus.
  await page.click('#router-expand');
  await page.waitForFunction(() => document.querySelector('#router-fullscreen').hidden === false);
  await page.click('#router-fullscreen-close');
  await page.waitForFunction(() => document.querySelector('#router-fullscreen').hidden === true);
  // closeRouterFullscreen restores focus in a requestAnimationFrame; wait for
  // it instead of reading the active element in the same tick (slow headless
  // runners can still sit on the close button otherwise).
  await page.waitForFunction(() => document.activeElement?.id === 'router-expand', null, {
    timeout: 1500,
  });
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.id),
    'router-expand',
    'focus returns to the gateway expand trigger',
  );
  // Latency fullscreen closes with its close button too.
  await page.click('#latency-expand');
  await page.waitForFunction(() => document.querySelector('#latency-fullscreen').hidden === false);
  assert.equal(
    await page.locator('#latency-fullscreen').getAttribute('aria-modal'),
    'true',
    'fullscreen latency marks itself modal',
  );
  await page.click('#latency-fullscreen-close');
  await page.waitForFunction(() => document.querySelector('#latency-fullscreen').hidden === true);
  assert.equal(
    await page.locator('#latency-fullscreen').getAttribute('aria-modal'),
    null,
    'aria-modal is removed on close',
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('.app-frame').inert),
    false,
    'background is interactive again',
  );
  // Both overlays also close when their backdrop itself is pressed.
  await page.click('#router-expand');
  await page.waitForFunction(() => document.querySelector('#router-fullscreen').hidden === false);
  await page.locator('#router-fullscreen').dispatchEvent('mousedown');
  await page.waitForFunction(() => document.querySelector('#router-fullscreen').hidden === true);
  await page.click('#latency-expand');
  await page.waitForFunction(() => document.querySelector('#latency-fullscreen').hidden === false);
  await page.locator('#latency-fullscreen').dispatchEvent('mousedown');
  await page.waitForFunction(() => document.querySelector('#latency-fullscreen').hidden === true);
  finishApp(app);
});

test('reset statistics and clear data reset the metrics page state', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.evaluate(() => {
    window.__mock.metrics.length = 0;
  });
  await openView(page, 'metrics', 460);
  await page.evaluate(() =>
    window.__mock.emit({
      type: 'usage',
      provider: 'google',
      model: 'gemini-3.5-flash-lite',
      role: 'translate',
      status: 'ok',
      input_tokens: 10,
      output_tokens: 4,
      latency_ms: 200,
      at_ms: 1766400500000,
    }),
  );
  await page.waitForFunction(
    () =>
      (window.__SELA_APP__.state.metricsPage.hits['translate:gemini-3.5-flash-lite'] || 0) === 1,
  );
  const listed = () =>
    page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'metrics_list').length);
  const beforeLoad = await listed();
  // Reset from the command palette while Metrics is the active view.
  await page.evaluate(() => {
    window.__SELA_APP__.state.metricsPage.totals.calls = 9;
    window.__SELA_APP__.openPalette();
  });
  await page.fill('#palette-input', 'Reset statistik');
  await page.waitForTimeout(80);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'reset_stats'));
  await page.waitForFunction(
    (n) => window.__mock.calls.filter((c) => c[0] === 'metrics_list').length > n,
    beforeLoad,
  );
  await page.waitForTimeout(140);
  const afterPalette = await page.evaluate(() => {
    const m = window.__SELA_APP__.state.metricsPage;
    return {
      hits: m.hits,
      live: m.live,
      totals: m.totals,
      percentiles: m.latencyPercentiles,
      page: m.page,
    };
  });
  assert.deepEqual(afterPalette.hits, {}, 'usage hit counters cleared');
  assert.deepEqual(afterPalette.live, [], 'live rows cleared');
  assert.equal(afterPalette.totals.calls, 0);
  assert.equal(afterPalette.totals.inputTokens, 0);
  assert.equal(afterPalette.percentiles.samples, 0);
  assert.equal(afterPalette.page, 1);
  assert.equal(await page.locator('#metric-calls').innerText(), '0');
  // Reset from Settings (Metrics not active) clears state without a list reload.
  await openView(page, 'settings', 300);
  const beforeIdle = await listed();
  await page.evaluate(() => {
    const m = window.__SELA_APP__.state.metricsPage;
    m.hits = { 'translate:x': 3 };
    m.live = [{ id: 'live-1' }];
    m.totals.calls = 7;
    m.latencyPercentiles = { p50Ms: 5, p75Ms: 5, p90Ms: 5, p95Ms: 5, p99Ms: 5, samples: 2 };
    m.page = 3;
  });
  await page.click('#btn-reset-stats');
  await page.waitForFunction(
    () => window.__mock.calls.filter((c) => c[0] === 'reset_stats').length >= 2,
  );
  await page.waitForTimeout(140);
  const afterSettings = await page.evaluate(() => {
    const m = window.__SELA_APP__.state.metricsPage;
    return {
      hits: m.hits,
      live: m.live,
      calls: m.totals.calls,
      samples: m.latencyPercentiles.samples,
      page: m.page,
    };
  });
  assert.deepEqual(afterSettings.hits, {});
  assert.deepEqual(afterSettings.live, []);
  assert.equal(afterSettings.calls, 0);
  assert.equal(afterSettings.samples, 0);
  assert.equal(afterSettings.page, 1);
  assert.equal(await listed(), beforeIdle, 'idle reset does not reload the metrics list');
  // Clearing data also resets the metrics page state.
  await page.evaluate(() => {
    const m = window.__SELA_APP__.state.metricsPage;
    m.hits = { 'translate:y': 2 };
    m.live = [{ id: 'live-2' }];
    m.totals.calls = 4;
    m.page = 2;
  });
  await page.click('#data-clear');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === false);
  await page.click('#data-clear-confirm');
  await page.waitForFunction(() => document.querySelector('#data-clear-root').hidden === true);
  await page.waitForTimeout(140);
  const afterClear = await page.evaluate(() => {
    const m = window.__SELA_APP__.state.metricsPage;
    return { hits: m.hits, live: m.live, calls: m.totals.calls, page: m.page };
  });
  assert.deepEqual(afterClear.hits, {});
  assert.deepEqual(afterClear.live, []);
  assert.equal(afterClear.calls, 0);
  assert.equal(afterClear.page, 1);
  finishApp(app);
});

test('picking a select option with Enter updates the trigger label', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  assert.equal(
    await page.locator('[data-select-trigger="metrics-role"] .select-trigger-label').innerText(),
    'Semua peran',
  );
  await page.click('[data-select-trigger="metrics-role"]');
  await page.waitForFunction(
    () => document.querySelector('[data-select-menu="metrics-role"]').hidden === false,
  );
  // Focus starts on the checked option; ArrowDown moves to Terjemahan.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-select-trigger="metrics-role"] .select-trigger-label')
        .textContent === 'Terjemahan',
  );
  assert.equal(await page.locator('#metrics-role').inputValue(), 'translate');
  assert.equal(await page.locator('[data-select-menu="metrics-role"]').isHidden(), true);
  assert.equal(
    await page
      .locator('[data-select-menu="metrics-role"] .select-option[data-value="translate"]')
      .getAttribute('aria-checked'),
    'true',
  );
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.selectTrigger),
    'metrics-role',
  );
  finishApp(app);
});

test('live rows stay on page 1 and pagination counts stay consistent', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  // 13 stored rows: page 1 holds 10, page 2 holds 3.
  await page.evaluate(() => {
    window.__mock.metrics.length = 13;
    window.__holdMetrics = true;
    const instance = window.__TAURI__.core;
    const original = instance.invoke;
    instance.invoke = async (cmd, args) => {
      if (cmd === 'metrics_list' && window.__holdMetrics)
        await new Promise((r) => setTimeout(r, 600));
      return original(cmd, args);
    };
  });
  await openView(page, 'metrics', 800);
  assert.equal(await page.locator('#metrics-body tr').count(), 10);
  assert.equal(await page.locator('#metrics-summary').innerText(), 'Menampilkan 1–10 dari 13');
  await page.evaluate(() => {
    window.__holdMetrics = false;
    window.__mock.metrics.push(
      {
        id: 900,
        ts: 1766400500003,
        provider: 'google',
        keyTail: '…aaaa',
        model: 'live-only-model',
        role: 'translate',
        outcome: 'ok',
        latencyMs: 120,
        inputTokens: 5,
        outputTokens: 2,
        audioMs: 0,
      },
      {
        id: 901,
        ts: 1766400500002,
        provider: 'google',
        keyTail: '…aaaa',
        model: 'live-only-model',
        role: 'translate',
        outcome: 'ok',
        latencyMs: 120,
        inputTokens: 5,
        outputTokens: 2,
        audioMs: 0,
      },
      {
        id: 902,
        ts: 1766400500001,
        provider: 'google',
        keyTail: '…aaaa',
        model: 'live-only-model',
        role: 'translate',
        outcome: 'ok',
        latencyMs: 120,
        inputTokens: 5,
        outputTokens: 2,
        audioMs: 0,
      },
    );
    for (const at of [1766400500003, 1766400500002, 1766400500001])
      window.__mock.emit({
        type: 'usage',
        provider: 'google',
        model: 'live-only-model',
        role: 'translate',
        status: 'ok',
        input_tokens: 5,
        output_tokens: 2,
        latency_ms: 120,
        at_ms: at,
      });
  });
  await page.waitForFunction(
    () =>
      document.querySelector('#metrics-summary').textContent === 'Menampilkan 1–10 dari 16' &&
      document.querySelector('#metrics-page-label').textContent === 'Halaman 1 dari 2',
  );
  assert.equal(
    await page.locator('#metrics-body tr').count(),
    13,
    '3 live rows plus 10 stored rows on page 1',
  );
  assert.match(await page.locator('#metrics-body tr').first().innerText(), /live-only-model/);
  assert.equal(await page.locator('[data-metrics-nav="next"]').isDisabled(), false);
  // Once the debounced reload lands, the stored rows include the 3 new calls:
  // the optimistic live total collapses into the stored 16 with no double count.
  await page.waitForFunction(
    () =>
      document.querySelector('#metrics-summary').textContent === 'Menampilkan 1–10 dari 16' &&
      document.querySelectorAll('#metrics-body tr').length === 10 &&
      window.__SELA_APP__.state.metricsPage.live.length === 0,
  );
  await page.click('[data-metrics-nav="next"]');
  await page.waitForFunction(
    () =>
      document.querySelector('#metrics-page-label').textContent === 'Halaman 2 dari 2' &&
      document.querySelectorAll('#metrics-body tr').length === 6,
  );
  assert.equal(
    await page.locator('#metrics-summary').innerText(),
    'Menampilkan 11–16 dari 16',
    'page 2 spans the remaining 6 stored rows',
  );
  assert.equal(await page.locator('#metrics-body tr').count(), 6, 'page 2 shows the last 6 rows');
  assert.equal(await page.locator('[data-metrics-nav="next"]').isDisabled(), true);
  finishApp(app);
});

test('metrics table card corners follow the card radius', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'metrics', 460);
  const corners = await page.evaluate(() => {
    const card = document.querySelector('#view-metrics .data-card');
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
  assert.equal(corners.overflow, 'visible', 'card stays unclipped for its menus');
  assert.deepEqual(corners.toolbar, [inner, inner], 'toolbar top corners follow the card');
  assert.deepEqual(corners.foot, [inner, inner], 'footer bottom corners follow the card');
  finishApp(app);
});
