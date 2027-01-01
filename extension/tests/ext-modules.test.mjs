// Extension helper modules that had no direct tests: the action worker, pill
// flags, and the autohide edge-fade scrollbar helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { serveExtension } from './serve.mjs';

const ext = resolve(import.meta.dirname, '..');

function loadWorker() {
  const opened = [];
  const sent = [];
  const listeners = [];
  let failOpen = false;
  const chrome = {
    action: { onClicked: { addListener: (f) => listeners.push(f) } },
    sidePanel: {
      open: async (opts) => {
        opened.push(opts);
        if (failOpen) throw new Error('no panel');
      },
    },
    runtime: {
      sendMessage: async (msg) => {
        sent.push(msg);
        if (failOpen) throw new Error('no receiver');
      },
    },
  };
  const ctx = vm.createContext({ chrome });
  vm.runInContext(readFileSync(resolve(ext, 'worker.js'), 'utf8'), ctx);
  return {
    listeners,
    opened,
    sent,
    click: (tab) => listeners.at(-1)(tab),
    fail: (v) => {
      failOpen = v;
    },
  };
}

test('worker opens the side panel on toolbar clicks and notifies the panel once', async () => {
  const w = loadWorker();
  assert.equal(w.listeners.length, 1);
  await w.click({ windowId: 7, id: 1 });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(JSON.parse(JSON.stringify(w.opened)), [{ windowId: 7 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(w.sent)), [{ type: 'invoked', windowId: 7 }]);
  w.fail(true);
  await w.click({ windowId: 8 });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(JSON.parse(JSON.stringify(w.opened.at(-1))), { windowId: 8 });
  assert.equal(w.sent.length, 1, 'a rejected panel open never sends invoked');
});

test('pill flags render vector marks for known codes, globe for auto and text fallback otherwise', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.goto(server.base + '/fixture.html');
    const out = await page.evaluate(async () => {
      const { flag } = await import('/flags.js');
      const codes = ['ja', 'id', 'en', 'ko', 'zh', 'fr', 'de', 'th', 'vi'];
      const known = {};
      for (const code of codes) {
        const node = document.createElement('span');
        flag(node, code);
        const svg = node.querySelector('svg');
        known[code] = {
          aria: node.getAttribute('aria-hidden'),
          viewBox: svg?.getAttribute('viewBox') || null,
          html: node.innerHTML,
        };
      }
      const auto = document.createElement('span');
      flag(auto, 'auto');
      const unknown = document.createElement('span');
      flag(unknown, 'xx');
      const empty = document.createElement('span');
      flag(empty, '');
      return {
        known,
        auto: auto.innerHTML,
        autoAria: auto.getAttribute('aria-hidden'),
        unknown: unknown.innerHTML,
        unknownAria: unknown.getAttribute('aria-hidden'),
        unknownTag: unknown.firstElementChild?.tagName,
        empty: empty.firstElementChild?.tagName,
      };
    });
    for (const [code, value] of Object.entries(out.known)) {
      assert.equal(value.aria, 'true', code);
      assert.equal(value.viewBox, '0 0 24 16', code);
      assert.match(value.html, /<rect width="24" height="16" fill="white">/, code);
      assert.match(value.html, /<(path|circle)/, code);
    }
    assert.notEqual(out.known.ja.html, out.known.ko.html);
    assert.match(out.auto, /#ic-globe/);
    assert.equal(out.autoAria, 'true');
    assert.match(out.unknown, /<u>xx<\/u>/i);
    assert.equal(out.unknownTag, 'U');
    assert.equal(out.unknownAria, 'true');
    assert.equal(out.empty, 'U');
  } finally {
    await browser.close();
    await server.close();
  }
});

test('scroll helpers toggle edge fades and reveal an autohide thumb only on user input', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 300 } });
    page.on('pageerror', (e) => {
      throw e;
    });
    await page.goto(server.base + '/fixture.html');
    const result = await page.evaluate(async () => {
      const { watchEdges, autoHide } = await import('/scroll.js');
      const view = document.createElement('div');
      view.className = 'quietRail';
      view.style.cssText = 'width:200px;height:100px;overflow-y:auto;position:fixed;left:0;top:0';
      const inner = document.createElement('div');
      inner.style.height = '400px';
      view.append(inner);
      document.body.append(view);
      watchEdges(view, inner);
      autoHide(view);
      const tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await tick();
      const initial = {
        top: view.hasAttribute('data-fade-top'),
        bottom: view.hasAttribute('data-fade-bottom'),
        scrolling: view.hasAttribute('data-scrolling'),
      };
      view.scrollTop = 80;
      view.dispatchEvent(new Event('scroll'));
      await tick();
      const middle = {
        top: view.hasAttribute('data-fade-top'),
        bottom: view.hasAttribute('data-fade-bottom'),
      };
      // wheel reveals; ctrl+wheel zoom must not.
      const pos = view.getBoundingClientRect();
      view.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 10,
          ctrlKey: true,
          bubbles: true,
          clientX: pos.left + 30,
        }),
      );
      const afterCtrlWheel = view.hasAttribute('data-scrolling');
      view.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 10,
          bubbles: true,
          clientX: pos.left + 30,
          clientY: pos.top + 30,
        }),
      );
      const afterWheel = view.hasAttribute('data-scrolling');
      // events from another quiet rail must not reveal this one.
      const other = document.createElement('div');
      other.className = 'quietRail';
      const child = document.createElement('span');
      other.append(child);
      document.body.append(other);
      view.removeAttribute('data-scrolling');
      child.dispatchEvent(new WheelEvent('wheel', { deltaY: 5, bubbles: true }));
      const otherWheel = view.hasAttribute('data-scrolling');
      // pointer near the right edge reveals; far from it does not.
      view.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: pos.right - 4,
          clientY: pos.top + 20,
        }),
      );
      const nearEdge = view.hasAttribute('data-scrolling');
      view.removeAttribute('data-scrolling');
      view.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: pos.left + 10,
          clientY: pos.top + 20,
        }),
      );
      const farEdge = view.hasAttribute('data-scrolling');
      view.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, clientX: pos.left + 10 }),
      );
      const keyReveal = view.hasAttribute('data-scrolling');
      // blur hides immediately.
      dispatchEvent(new Event('blur'));
      const blurred = view.hasAttribute('data-scrolling');
      // shrinking content clears fades and scrolling.
      view.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      const endScrolling = view.hasAttribute('data-scrolling');
      inner.style.height = '40px';
      view.dispatchEvent(new Event('scroll'));
      await tick();
      const afterShrink = {
        top: view.hasAttribute('data-fade-top'),
        bottom: view.hasAttribute('data-fade-bottom'),
        scrolling: view.hasAttribute('data-scrolling'),
      };
      view.remove();
      other.remove();
      return {
        initial,
        middle,
        afterCtrlWheel,
        afterWheel,
        otherWheel,
        nearEdge,
        farEdge,
        keyReveal,
        blurred,
        endScrolling,
        afterShrink,
      };
    });
    assert.deepEqual(result.initial, { top: false, bottom: true, scrolling: false });
    assert.deepEqual(result.middle, { top: true, bottom: true });
    assert.equal(result.afterCtrlWheel, false, 'ctrl+wheel is zoom, not scroll input');
    assert.equal(result.afterWheel, true);
    assert.equal(result.otherWheel, false);
    assert.equal(result.nearEdge, true);
    assert.equal(result.farEdge, false);
    assert.equal(result.keyReveal, true);
    assert.equal(result.blurred, false);
    assert.equal(result.endScrolling, true);
    assert.deepEqual(result.afterShrink, { top: false, bottom: false, scrolling: false });
  } finally {
    await browser.close();
    await server.close();
  }
});

test('autohide thumb disappears 2 seconds after the last input and resets on repeat', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.goto(server.base + '/fixture.html');
    const result = await page.evaluate(async () => {
      const { autoHide } = await import('/scroll.js');
      const view = document.createElement('div');
      view.className = 'quietRail';
      view.style.cssText = 'width:200px;height:100px;overflow-y:auto;position:fixed;left:0;top:0';
      const inner = document.createElement('div');
      inner.style.height = '400px';
      view.append(inner);
      document.body.append(view);
      autoHide(view);
      const wheel = () =>
        view.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, bubbles: true }));
      wheel();
      const shown = view.hasAttribute('data-scrolling');
      await new Promise((r) => setTimeout(r, 1100));
      wheel();
      await new Promise((r) => setTimeout(r, 1100));
      const stillShown = view.hasAttribute('data-scrolling');
      await new Promise((r) => setTimeout(r, 1100));
      const hidden = view.hasAttribute('data-scrolling');
      // no overflow -> wheel never reveals.
      inner.style.height = '20px';
      wheel();
      const noOverflow = view.hasAttribute('data-scrolling');
      view.remove();
      return { shown, stillShown, hidden, noOverflow };
    });
    assert.deepEqual(result, { shown: true, stillShown: true, hidden: false, noOverflow: false });
  } finally {
    await browser.close();
    await server.close();
  }
});
