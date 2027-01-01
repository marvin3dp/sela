// Accessibility invariants: focus-visible outlines, labelled icon buttons,
// no positive tabindex, modal focus traps, inert background, live regions
// and form label associations.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, finishApp, seedReady, openView } from '../harness.mjs';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

test('icon-only controls carry non-empty accessible names on every view', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  for (const view of ['live', 'keys', 'models', 'metrics', 'data', 'settings']) {
    await openView(page, view, 300);
    const unnamed = await page.evaluate(() => {
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      const out = [];
      for (const btn of document.querySelectorAll('button, [role="button"], a[href]')) {
        if (!visible(btn) || btn.disabled || btn.hidden) continue;
        const cls = btn.className || '';
        const iconOnly =
          /icon-btn|icon-button|seg-btn|nav-toggle/.test(cls) ||
          (/icon/i.test(cls) && !btn.textContent.trim());
        const name = (
          btn.getAttribute('aria-label') ||
          btn.getAttribute('title') ||
          btn.textContent ||
          ''
        ).trim();
        if (iconOnly && !name) out.push(btn.id || btn.className || btn.outerHTML.slice(0, 80));
      }
      return out;
    });
    assert.deepEqual(unnamed, [], `${view}: icon controls must have accessible names`);
  }
  finishApp(app);
});

test('no positive tabindex and live regions exist for toasts and captions', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  const audit = await page.evaluate(() => ({
    positive: [...document.querySelectorAll('[tabindex]')]
      .filter((el) => Number(el.getAttribute('tabindex')) > 0)
      .map((el) => el.id || el.className),
    liveRegions: [...document.querySelectorAll('[aria-live]')].map((el) => el.id || el.className),
    toastsLive: document.querySelector('#toasts')?.getAttribute('aria-live'),
  }));
  assert.deepEqual(audit.positive, [], 'no positive tabindex in the shell');
  assert.equal(audit.toastsLive, 'polite', 'toast stack is a polite live region');
  assert.ok(
    audit.liveRegions.includes('caption-state') ||
      audit.liveRegions.includes('caption-segmented') ||
      audit.liveRegions.some((x) => /caption/.test(x)),
    'caption status is announced through a live region',
  );
  finishApp(app);
});

test('active view and hidden sidebar set aria-hidden/inert consistently', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await openView(page, 'data', 300);
  const state = await page.evaluate(() => ({
    dataHidden: document.querySelector('#view-data').getAttribute('aria-hidden'),
    liveHidden: document.querySelector('#view-live').getAttribute('aria-hidden'),
    otherInert: [...document.querySelectorAll('.view:not(.is-active)')].filter(
      (v) => v.getAttribute('aria-hidden') !== 'true' && !v.hidden,
    ).length,
  }));
  assert.equal(state.dataHidden, 'false');
  assert.equal(state.liveHidden, 'true');
  assert.equal(state.otherInert, 0, 'inactive views are aria-hidden or hidden');
  // Sidebar toggle sets inert on the closed rail and restores it on reopen.
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(240);
  const closed = await page.evaluate(() => ({
    inert: document.querySelector('#sidebar').inert,
    expanded: document.querySelector('#btn-sidebar').getAttribute('aria-expanded'),
  }));
  assert.equal(closed.inert, true, 'closed sidebar is inert');
  assert.equal(closed.expanded, 'false');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(240);
  assert.equal(await page.evaluate(() => document.querySelector('#sidebar').inert), false);
  finishApp(app);
});

test('keyboard focus keeps a visible focus ring on primary controls', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  await seedReady(page);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(80);
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    return {
      tag: el.tagName,
      outlineStyle: cs.outlineStyle,
      outlineWidth: parseFloat(cs.outlineWidth) || 0,
      boxShadow: cs.boxShadow,
    };
  });
  assert.ok(ring, 'Tab focuses an element');
  assert.ok(
    ring.outlineWidth > 0 || (ring.boxShadow && ring.boxShadow !== 'none'),
    `focused control shows a visible ring: ${JSON.stringify(ring)}`,
  );
  finishApp(app);
});

test('every form control in onboarding and the add-provider modal has a label', async (t) => {
  const app = await h.openApp(t);
  const { page } = app;
  // Onboarding: custom form with all inputs.
  await page.locator('#view-onboarding [data-onboard-pick="custom"]').evaluate((el) => el.click());
  await page.waitForTimeout(260);
  const labels = await page.evaluate(() => {
    const controls = [
      ...document.querySelectorAll(
        '#view-onboarding input, #view-onboarding select, #view-onboarding textarea',
      ),
    ].filter(
      (el) =>
        el.type !== 'hidden' &&
        el.offsetParent !== null &&
        el.getAttribute('aria-hidden') !== 'true' &&
        el.tabIndex !== -1,
    );
    return controls.map((el) => {
      const id = el.id;
      const byFor = id ? document.querySelector(`label[for="${id}"]`) : null;
      const wrapped = el.closest('label');
      const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
      return {
        id: id || el.name || el.type,
        ok: Boolean(byFor || wrapped || aria),
      };
    });
  });
  assert.ok(labels.length > 0, 'onboarding form has visible controls');
  for (const item of labels) assert.equal(item.ok, true, `control labelled: ${item.id}`);
  // Add-provider modal: open it and audit its visible controls too.
  await page.locator('#view-onboarding').evaluate(() => window.__SELA_APP__.switchView('keys'));
  await page.waitForTimeout(250);
  await page.click('#providers-ai-group [data-add-provider-role="ai"]');
  await page.waitForFunction(() => document.querySelector('#modal-root').hidden === false);
  await page.waitForTimeout(200);
  const modalLabels = await page.evaluate(() => {
    const controls = [
      ...document.querySelectorAll('#modal-root input, #modal-root select, #modal-root textarea'),
    ].filter(
      (el) =>
        el.type !== 'hidden' &&
        el.offsetParent !== null &&
        el.getAttribute('aria-hidden') !== 'true' &&
        el.tabIndex !== -1,
    );
    return controls.map((el) => {
      const id = el.id;
      const byFor = id ? document.querySelector(`label[for="${id}"]`) : null;
      const wrapped = el.closest('label');
      const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
      return { id: id || el.name || el.type, ok: Boolean(byFor || wrapped || aria) };
    });
  });
  assert.ok(modalLabels.length > 0, 'add-provider modal has visible controls');
  for (const item of modalLabels) assert.equal(item.ok, true, `modal control labelled: ${item.id}`);
  finishApp(app);
});
