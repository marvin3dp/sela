// Unit-level coverage for extension/motion.js in a real page (DOM event
// delegation, kind mapping, reduced motion, stateful icon swaps and cleanup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveExtension } from './serve.mjs';

const ext = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

async function page(server, browser, reducedMotion = 'no-preference') {
  const p = await browser.newPage({ reducedMotion });
  p.on('pageerror', (e) => {
    throw e;
  });
  await p.goto(server.base + '/fixture.html');
  await p.evaluate(async () => {
    await import('/motion.js');
    document.body.insertAdjacentHTML(
      'beforeend',
      `<button id="play" style="padding:10px"><svg class="ic"><use href="#ic-play"/></svg><span>Play</span></button>
       <button id="book"><svg class="ic bookIcon"><use href="#ic-book"/></svg></button>
       <button id="expand"><svg class="ic expandIcon"><use href="#ic-expand"/></svg></button>
       <button id="plain"><svg class="ic"><use href="#ic-play"/></svg></button>
       <button id="disabled" disabled><svg class="ic"><use href="#ic-cog"/></svg></button>
       <label class="source"><input type="checkbox" class="switch"><svg class="ic"><use href="#ic-sound"/></svg></label>
       <div class="route"><select id="lang"><option value="id">id</option></select><svg class="ic tiny"><use href="#ic-down"/></svg><svg class="ic arrow"><use href="#ic-arrow"/></svg></div>
       <div id="pulseTarget"></div>`,
    );
  });
  return p;
}

test('icon kind resolves from the glyph href and helper classes', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const p = await page(server, browser);
    await p.evaluate(async () => {
      const motion = await import('/motion.js');
      const cases = {
        '#ic-cog': 'gear',
        '#ic-history': 'clock',
        '#ic-help': 'wiggle',
        '#ic-close': 'scissor',
        '#ic-cc': 'pop',
        '#ic-arrow': 'nudge',
        '#ic-down': 'chevron',
        '#ic-replay': 'spin',
        '#ic-sound': 'wave',
        '#ic-chat': 'chat',
        '#ic-unknown': 'tap',
      };
      window.__kinds = {};
      for (const [href] of Object.entries(cases)) {
        const btn = document.createElement('button');
        btn.innerHTML = `<svg class="ic"><use href="${href}"/></svg>`;
        document.body.append(btn);
        motion.animateIcon(btn, 'auto');
        const use = btn.querySelector('use');
        window.__kinds[href] = use.getAttribute('data-icon');
        use.remove();
        btn.remove();
      }
      const book = document.getElementById('book');
      motion.animateIcon(book, 'auto');
      window.__kinds.book = book.querySelector('use').getAttribute('data-icon');
      const expand = document.getElementById('expand');
      motion.animateIcon(expand, 'auto');
      window.__kinds.expand = expand.querySelector('use').getAttribute('data-icon');
      motion.animateIcon(expand, 'wave');
      window.__kinds.explicit = expand.querySelector('use').getAttribute('data-icon');
      const pulseTarget = document.getElementById('pulseTarget');
      motion.pulse(pulseTarget);
      window.__kinds.pulse = pulseTarget.getAttribute('data-pulse');
      motion.pulse(pulseTarget, 'bump');
      window.__kinds.pulseKind = pulseTarget.getAttribute('data-pulse');
      motion.animateIcon(null);
      motion.pulse(null);
    });
    const kinds = await p.evaluate(() => window.__kinds);
    assert.equal(kinds['#ic-cog'], 'gear');
    assert.equal(kinds['#ic-history'], 'clock');
    assert.equal(kinds['#ic-help'], 'wiggle');
    assert.equal(kinds['#ic-close'], 'scissor');
    assert.equal(kinds['#ic-cc'], 'pop');
    assert.equal(kinds['#ic-arrow'], 'nudge');
    assert.equal(kinds['#ic-down'], 'chevron');
    assert.equal(kinds['#ic-replay'], 'spin');
    assert.equal(kinds['#ic-sound'], 'wave');
    assert.equal(kinds['#ic-chat'], 'chat');
    assert.equal(kinds['#ic-unknown'], 'tap');
    assert.equal(kinds.book, 'book');
    assert.equal(kinds.expand, 'spin');
    assert.equal(kinds.explicit, 'wave');
    assert.equal(kinds.pulse, 'bump');
    assert.equal(kinds.pulseKind, 'bump');
  } finally {
    await browser.close();
    await server.close();
  }
});

test('icon swaps only when the state glyph changes and never restarts the same animation', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const p = await page(server, browser);
    const out = await p.evaluate(async () => {
      const motion = await import('/motion.js');
      const btn = document.getElementById('play');
      const use = btn.querySelector('use');
      motion.icon(btn, 'pause');
      const first = { href: use.getAttribute('href'), kind: use.getAttribute('data-icon') };
      // Same state again: attribute is left untouched so the animation can finish.
      use.setAttribute('data-icon', 'marker');
      motion.icon(btn, 'pause');
      const repeated = { href: use.getAttribute('href'), kind: use.getAttribute('data-icon') };
      motion.icon(btn, 'play', 'flip');
      const flipped = { href: use.getAttribute('href'), kind: use.getAttribute('data-icon') };
      const noUse = document.createElement('button');
      motion.icon(noUse, 'pause');
      motion.icon(null, 'pause');
      return { first, repeated, flipped };
    });
    assert.deepEqual(out.first, { href: '#ic-pause', kind: 'swap' });
    assert.equal(out.repeated.kind, 'marker', 'same state does not restart glyph animation');
    assert.deepEqual(out.flipped, { href: '#ic-play', kind: 'flip' });
  } finally {
    await browser.close();
    await server.close();
  }
});

test('pointer, keyboard and change events articulate icons and cleanup on animationend', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const p = await page(server, browser);
    const out = await p.evaluate(async () => {
      const button = document.getElementById('play');
      const rect = button.getBoundingClientRect();
      const down = new PointerEvent('pointerdown', {
        isPrimary: true,
        bubbles: true,
        clientX: rect.left + 8,
        clientY: rect.top + 6,
      });
      button.dispatchEvent(down);
      const afterDown = {
        tap: button.hasAttribute('data-tap'),
        icon: button.querySelector('use').getAttribute('data-icon'),
        x: button.style.getPropertyValue('--tap-x'),
        y: button.style.getPropertyValue('--tap-y'),
      };
      // Non-primary pointer is ignored.
      button.removeAttribute('data-tap');
      button.querySelector('use').removeAttribute('data-icon');
      button.dispatchEvent(
        new PointerEvent('pointerdown', {
          isPrimary: false,
          bubbles: true,
          clientX: 0,
          clientY: 0,
        }),
      );
      const afterSecondary = button.hasAttribute('data-tap');
      // Disabled button is ignored.
      document.getElementById('disabled').dispatchEvent(
        new PointerEvent('pointerdown', {
          isPrimary: true,
          bubbles: true,
          clientX: 1,
          clientY: 1,
        }),
      );
      const disabledTapped = document.getElementById('disabled').hasAttribute('data-tap');
      // Keydown Enter repeats ignored, fresh Enter works.
      const kb = (key, repeat = false) =>
        button.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true }));
      button.removeAttribute('data-tap');
      button.querySelector('use').removeAttribute('data-icon');
      kb('Enter', true);
      const repeated = button.hasAttribute('data-tap');
      kb('Enter');
      const enter = button.hasAttribute('data-tap');
      button.removeAttribute('data-tap');
      button.querySelector('use').removeAttribute('data-icon');
      kb(' ');
      const space = button.hasAttribute('data-tap');
      kb('a');
      const otherKey = button.hasAttribute('data-tap');
      // animationend cleans the data attributes.
      button.querySelector('use').dispatchEvent(new Event('animationend', { bubbles: true }));
      button.dispatchEvent(new Event('animationend', { bubbles: true }));
      const cleaned = {
        tap: button.hasAttribute('data-tap'),
        icon: button.querySelector('use').hasAttribute('data-icon'),
      };
      // change on a source switch articulates its source; select articulates chevron+arrow.
      const sw = document.querySelector('.source .switch');
      sw.checked = true;
      sw.dispatchEvent(new Event('change', { bubbles: true }));
      const switchIcon = document.querySelector('.source use').getAttribute('data-icon');
      const sel = document.getElementById('lang');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const routeIcons = [...document.querySelectorAll('.route use')].map((u) =>
        u.getAttribute('data-icon'),
      );
      const pulseTarget = document.getElementById('pulseTarget');
      const motion = await import('/motion.js');
      motion.pulse(pulseTarget, 'bump');
      pulseTarget.dispatchEvent(new Event('animationend', { bubbles: true }));
      const pulseCleared = pulseTarget.hasAttribute('data-pulse');
      return {
        afterDown,
        afterSecondary,
        disabledTapped,
        repeated,
        enter,
        space,
        otherKey,
        cleaned,
        switchIcon,
        routeIcons,
        pulseCleared,
      };
    });
    assert.equal(out.afterDown.tap, true);
    assert.equal(out.afterDown.icon, 'tap', 'play glyph without a known kind resolves to tap');
    assert.match(out.afterDown.x, /px$/);
    assert.match(out.afterDown.y, /px$/);
    assert.equal(out.afterSecondary, false);
    assert.equal(out.disabledTapped, false);
    assert.equal(out.repeated, false);
    assert.equal(out.enter, true);
    assert.equal(out.space, true);
    assert.equal(out.otherKey, true);
    assert.deepEqual(out.cleaned, { tap: false, icon: false });
    assert.equal(out.switchIcon, 'wave');
    assert.deepEqual(out.routeIcons, ['chevron', 'nudge']);
    assert.equal(out.pulseCleared, false);
  } finally {
    await browser.close();
    await server.close();
  }
});

test('reduced motion suppresses every motion attribute', async () => {
  const server = await serveExtension(ext);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const p = await page(server, browser, 'reduce');
    const out = await p.evaluate(async () => {
      const motion = await import('/motion.js');
      const button = document.getElementById('play');
      button.dispatchEvent(
        new PointerEvent('pointerdown', { isPrimary: true, bubbles: true, clientX: 4, clientY: 4 }),
      );
      const kb = button.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      const sw = document.querySelector('.source .switch');
      sw.checked = true;
      sw.dispatchEvent(new Event('change', { bubbles: true }));
      motion.pulse(button);
      motion.icon(button, 'pause');
      return {
        tap: button.hasAttribute('data-tap'),
        icon: button.querySelector('use').hasAttribute('data-icon'),
        pulse: button.hasAttribute('data-pulse'),
        href: button.querySelector('use').getAttribute('href'),
        switchIcon: document.querySelector('.source use').hasAttribute('data-icon'),
        kb: kb,
      };
    });
    assert.deepEqual(out, {
      tap: false,
      icon: false,
      pulse: false,
      href: '#ic-pause',
      switchIcon: false,
      kb: true,
    });
  } finally {
    await browser.close();
    await server.close();
  }
});
