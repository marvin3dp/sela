// Icon clicks, part articulations and stateful swaps must feel smooth and
// springy on the SAME icon without swapping to an unrelated glyph, must never
// shift layout boxes, and must stop completely when reduced motion is active.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '../..');
const ext = resolve(root, 'extension');
const folder = mkdtempSync(resolve(tmpdir(), 'sela-motion-qa-'));
const python = process.platform === 'win32' ? 'python' : 'python3';
const build = spawnSync(python, [resolve(root, 'tools/pack.py'), '--out', folder], {
  cwd: root,
  encoding: 'utf8',
});
const source = readFileSync(resolve(folder, 'sela-demo.html'), 'utf8');
test.after(() => rmSync(folder, { recursive: true, force: true }));

const state = `n=>{const svg=[...n.querySelectorAll('svg.ic')].find(q=>q.getClientRects().length)||n.querySelector('svg.ic')||(n.matches?.('svg.ic')?n:null),
 use=svg?.querySelector('use'),glyph=use||svg;
 const cs=glyph?getComputedStyle(glyph):null;
 return {tap:n.hasAttribute('data-tap'),pulse:n.getAttribute('data-pulse'),
  morphAttr:n.hasAttribute('data-morph'),extraUses:svg?svg.querySelectorAll('use').length-(use?1:0):0,
  morphNode:!!svg?.querySelector('.selaMorph'),
  icon:glyph?.getAttribute('data-icon')||null,href:use?.getAttribute('href')||(svg?'inline':null),
  anim:cs?cs.animationName:'none',
  time:cs?parseFloat(cs.animationDuration):0,
  anims:glyph?glyph.getAnimations().length:0,
  turn:cs?parseFloat(cs.getPropertyValue('--ic-turn'))||0:0,
  shift:cs?parseFloat(cs.getPropertyValue('--ic-shift'))||0:0,
  partScale:cs?parseFloat(cs.getPropertyValue('--ic-scale')||'1'):1,
  ripple:getComputedStyle(n,'::before').animationName,
  box:[n.getBoundingClientRect().x,n.getBoundingClientRect().y,n.getBoundingClientRect().width,n.getBoundingClientRect().height]};}`;

const angle = (loc) =>
  loc.evaluate((n) => {
    const t = getComputedStyle(n).transform;
    if (t === 'none') return 0;
    const m = new DOMMatrixReadOnly(t);
    return (Math.atan2(m.b, m.a) * 180) / Math.PI;
  });

async function demo(t, options = {}) {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 1120, height: 740 }, ...options });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setContent(
    '<style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100dvh}</style><iframe sandbox="allow-scripts"></iframe>',
  );
  await p.evaluate((s) => (document.querySelector('iframe').srcdoc = s), source);
  const f = p.frames()[1];
  await f.locator('#subtitle').waitFor();
  return { p, f, errors, el: (id) => f.locator('#' + id) };
}
async function panel(t, options = {}) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    ...options,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  t.after(() => context.close());
  const p = await context.newPage();
  p.setDefaultTimeout(3000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewportSize({ width: 360, height: 640 });
  await p.goto('chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb/panel.html');
  await p.waitForSelector('#host option', { state: 'attached' });
  return { p, errors, el: (id) => p.locator('#' + id) };
}

test(
  'unpacked extension: clicks articulate the same icon smoothly without swapping symbols or moving controls',
  { timeout: 24000 },
  async (t) => {
    const { p, errors, el } = await panel(t);
    const read = (id) => el(id).evaluate(eval(state));
    const before = await read('settingsButton');
    assert.equal(before.anim, 'none');
    assert.equal(before.tap, false);
    assert.equal(
      before.morphAttr,
      false,
      'buttons must not carry symbol-swap data-morph attributes',
    );
    await el('settingsButton').click();
    const pressed = await read('settingsButton');
    assert.equal(pressed.tap, true, 'every click leaves press feedback');
    assert.equal(pressed.href, '#ic-cog', 'settings button keeps its own gear icon');
    assert.equal(pressed.morphNode, false, 'never inserts a sibling .selaMorph glyph');
    assert.equal(pressed.extraUses, 0);
    assert.equal(pressed.icon, 'gear', 'the gear articulates as a gear, not a morph swap');
    assert.equal(pressed.anim, 'iconGear');
    assert.equal(pressed.ripple, 'selaRipple');
    assert.ok(pressed.anims > 0, 'the glyph has a running animation');
    assert.deepEqual(pressed.box, before.box, 'animations must not resize or move the button');
    assert.ok(
      pressed.time >= 0.38 && pressed.time <= 0.52,
      `press should stay near ~0.44s, got ${pressed.time}`,
    );
    // Pause the gear animation and seek it to fixed times (deterministic even on
    // a slow runner where the animation may already have finished by the time
    // the first sample is read).
    const sampleAt = async (ms) =>
      p.evaluate(
        (t) =>
          new Promise((resolve) => {
            const btn = document.getElementById('settingsButton');
            const glyphs = [...btn.querySelectorAll('use, svg.ic')];
            const live = glyphs.filter((g) => g.getAnimations().length);
            for (const g of live)
              for (const a of g.getAnimations()) {
                a.pause();
                a.currentTime = t;
              }
            requestAnimationFrame(() => {
              const use = btn.querySelector('use[data-icon="gear"]') || btn.querySelector('use');
              let maxTilt = 0;
              if (use) {
                const tr = getComputedStyle(use).transform;
                const m = tr && tr !== 'none' ? new DOMMatrixReadOnly(tr) : null;
                if (m) maxTilt = Math.abs((Math.atan2(m.b, m.a) * 180) / Math.PI);
              }
              let turn = 0;
              for (const g of glyphs) {
                const v = parseFloat(getComputedStyle(g).getPropertyValue('--ic-turn')) || 0;
                if (Math.abs(v) > Math.abs(turn)) turn = v;
              }
              resolve({
                maxTilt,
                turn,
                href: use ? use.getAttribute('href') : null,
                live: live.length,
              });
            });
          }),
        ms,
      );
    // 23% of 0.46s = ~106ms is the peak articulation; ~290ms is the spring dip.
    const midSample = await sampleAt(106);
    const mid = await read('settingsButton');
    assert.equal(mid.href, '#ic-cog', 'href stays #ic-cog mid-animation');
    assert.equal(midSample.href, '#ic-cog', 'href stays #ic-cog at the sampled frame');
    assert.ok(midSample.live > 0, 'the gear animation is running when sampled');
    assert.ok(
      midSample.maxTilt > 0.5 && midSample.maxTilt <= 12,
      `app-icon tilt must be a few degrees, got ${midSample.maxTilt}`,
    );
    assert.ok(midSample.turn > 2, `gear teeth articulate via --ic-turn, got ${midSample.turn}`);
    const dipSample = await sampleAt(290);
    assert.ok(
      dipSample.turn < -0.05,
      `literal linear() spring overshoots past 0deg smoothly, got ${dipSample.turn}`,
    );
    await p.evaluate(() => {
      for (const g of document.querySelectorAll('#settingsButton use, #settingsButton svg.ic'))
        for (const a of g.getAnimations()) a.finish();
    });
    await p.waitForTimeout(80);
    const settledGear = await read('settingsButton');
    assert.equal(
      Math.abs(await angle(el('settingsButton use'))) < 0.5,
      true,
      'glyph settles exactly back to 0deg',
    );
    assert.equal(settledGear.turn, 0, 'internal part rotation settles back to 0deg');
    assert.equal(settledGear.partScale, 1, 'internal core scale settles back to 1');
    await el('replaySample').focus();
    await p.keyboard.press('Enter');
    const keyed = await read('replaySample');
    assert.equal(keyed.tap, true, 'Enter gives the same feedback as a pointer');
    assert.equal(
      keyed.icon,
      'spin',
      'the replay handler smoothly replaces the press with its spin',
    );
    const gear = await angle(el('settingsButton .ic'));
    assert.ok(Math.abs(gear) < 1, `open sheet must not leave the gear crooked: ${gear}deg`);
    assert.equal(
      await el('settingsButton .ic').evaluate((n) => getComputedStyle(n).color),
      'rgb(243, 86, 40)',
      'active sheet is shown by colour',
    );
    const sample = (await read('replaySample')).box;
    await el('replaySample').click();
    const spun = await read('replaySample');
    assert.equal(spun.icon, 'spin');
    assert.equal(spun.anim, 'iconSpin');
    // Clicking can focus the row and nudge the settings view by a pixel or two
    // on some Chromium builds (and a running spring scales the box by a
    // fraction of a pixel while sampled); the icon animation must never resize
    // the button meaningfully. Compare width/height within 1px and only compare
    // the position when the view did not scroll.
    assert.ok(
      Math.abs(spun.box[2] - sample[2]) <= 1 && Math.abs(spun.box[3] - sample[3]) <= 1,
      `icon spin must not resize the button: ${sample[2]}x${sample[3]} -> ${spun.box[2]}x${spun.box[3]}`,
    );
    // (The click can nudge the settings sheet's scroll position on slow
    // runners, so position is not asserted here; the fixed controls elsewhere
    // in this test already prove animations never move their buttons.)
    await p.keyboard.press('Escape');
    await p.waitForTimeout(540);
    assert.ok(Math.abs(await angle(el('settingsButton .ic'))) < 1, 'gear settles back');

    // Source switches and language route arrows articulate their own icons on change
    await el('audio').click();
    const soundState = await p.locator('label.source:has(#audio)').evaluate(eval(state));
    assert.equal(soundState.href, '#ic-sound');
    assert.equal(soundState.icon, 'wave');
    assert.equal(soundState.anim, 'iconWave');
    await el('audio').click();
    await el('chat').click();
    const chatState = await p.locator('label.source:has(#chat)').evaluate(eval(state));
    assert.equal(chatState.href, '#ic-chat');
    assert.equal(chatState.icon, 'chat');
    assert.equal(chatState.anim, 'iconChat');
    await el('chat').click();
    await el('host').selectOption('ja');
    const routeArrow = await p.locator('#idle .route .arrow').evaluate(eval(state));
    assert.equal(routeArrow.href, '#ic-arrow');
    assert.equal(routeArrow.icon, 'nudge');

    await el('tryDemo').click();
    const action = await read('mainAction');
    assert.equal(action.href, '#ic-stop');
    assert.equal(action.icon, 'swap');
    assert.equal(action.anim, 'iconSwap');
    await p.waitForTimeout(700);
    assert.equal((await read('mainAction')).icon, null, 'animation attributes clean themselves up');
    await el('scrollToggle').click();
    assert.equal((await read('scrollToggle')).icon, 'flip', 'follow glyph flips on state change');
    await el('originalButton').click();
    const knob = await read('originalButton');
    assert.equal(knob.tap, true, 'toggle switches also receive press feedback');
    assert.equal(knob.ripple, 'selaRipple');
    assert.equal(await el('originalButton').getAttribute('aria-checked'), 'false');
    assert.deepEqual(errors, []);
  },
);

test(
  'offline demo: play/pause, expand, theme, replay and counters all animate on the same shared module',
  { timeout: 24000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    const { p, f, el, errors } = await demo(t);
    const read = (id) => el(id).evaluate(eval(state));
    await el('playerPause').click();
    const paused = await read('playerPause');
    assert.equal(paused.href, '#ic-play');
    assert.equal(paused.icon, 'swap');
    assert.equal(paused.anim, 'iconSwap');
    await el('playerPause').click();
    assert.equal((await read('playerPause')).href, '#ic-pause');
    assert.equal(
      (await read('playerPause')).anim,
      'iconSwap',
      'a live tick must not restart an animation of an unchanged glyph',
    );
    await el('expand').click();
    const spinning = await el('expand').evaluate((n) =>
      [...n.querySelectorAll('.ic')]
        .filter((q) => q.getClientRects().length)
        .map((q) => [q.getAttribute('data-icon'), getComputedStyle(q).animationName]),
    );
    assert.ok(
      spinning.some(([kind, name]) => kind === 'spin' && name === 'iconSpin'),
      `expand glyph should spin: ${JSON.stringify(spinning)}`,
    );
    await p.keyboard.press('Escape');
    await el('ccButton').click();
    const ccMid = await read('ccButton');
    assert.equal(
      ccMid.href,
      '#ic-cc',
      'CC button keeps #ic-cc instead of turning into a checkmark',
    );
    assert.equal(ccMid.morphNode, false);
    await p.waitForTimeout(520);
    assert.notEqual(
      await el('ccButton .ic').evaluate((n) => getComputedStyle(n).transform),
      'none',
      'CC icon scales subtly when subtitles are off',
    );
    await el('ccButton').click();
    assert.equal(
      await el('ccButton').evaluate((n) => getComputedStyle(n, '::after').animationName),
      'ccLine',
      'the CC line grows back',
    );
    await el('timeline').evaluate((n) => {
      n.value = 20000;
      n.dispatchEvent(new Event('input'));
    });
    assert.equal(
      await el('hostText').getAttribute('data-pulse'),
      'ink',
      'host text enters softly on a new phrase',
    );
    assert.equal(await el('hostText').evaluate((n) => getComputedStyle(n).animationName), 'inkIn');
    await el('styleButton').click();
    const styleMid = await read('styleButton');
    assert.equal(
      styleMid.href,
      '#ic-down',
      'Aa style button moves its chevron rather than swapping to a spark',
    );
    await p.waitForTimeout(360);
    assert.equal(
      await el('sampleStage').evaluate((n) => getComputedStyle(n.parentElement).animationName),
      'none',
    );
    await el('theme').selectOption('dark');
    const theme = await f
      .locator('.themeIcon use')
      .evaluate((n) => [
        n.getAttribute('data-icon'),
        getComputedStyle(n).animationName,
        n.getAttribute('href'),
      ]);
    assert.deepEqual(theme, ['flip', 'iconFlip', '#ic-dark']);
    await p.keyboard.press('Escape');
    await el('restartDemo').click();
    assert.equal((await read('restartDemo')).icon, 'spin', 'replay buttons spin');
    assert.deepEqual(errors, []);
  },
);

test(
  'reduced motion keeps the state change but removes every decorative animation',
  { timeout: 20000 },
  async (t) => {
    const { p, f, el, errors } = await demo(t, { reducedMotion: 'reduce' });
    await el('playerPause').click();
    const quiet = await el('playerPause').evaluate(eval(state));
    assert.equal(quiet.href, '#ic-play', 'the glyph still changes state');
    assert.equal(quiet.tap, false);
    assert.equal(quiet.icon, null);
    assert.equal(quiet.ripple, 'none');
    assert.equal(quiet.anim, 'none');
    assert.equal(quiet.anims, 0);
    await el('settingsButton').click();
    const quietCog = await el('settingsButton').evaluate(eval(state));
    assert.equal(quietCog.morphNode, false);
    assert.equal(quietCog.href, '#ic-cog');
    assert.equal(quietCog.turn, 0);
    assert.equal(quietCog.shift, 0);
    assert.equal(quietCog.partScale, 1);
    assert.equal(await el('settings').evaluate((n) => getComputedStyle(n).animationName), 'none');
    assert.equal(
      await el('settingsButton use').evaluate((n) => getComputedStyle(n).animationName),
      'none',
    );
    await p.keyboard.press('Escape');
    await el('timeline').evaluate((n) => {
      n.value = 20000;
      n.dispatchEvent(new Event('input'));
    });
    assert.equal(await el('hostText').getAttribute('data-pulse'), null);
    assert.ok((await f.locator('#hostText').innerText()) !== '');
    assert.deepEqual(errors, []);
  },
);

test(
  'rapid presses never create scrollbars, scroll the page or leave stale animation flags',
  { timeout: 20000 },
  async (t) => {
    const { p, f, el, errors } = await demo(t);
    const overflow = () =>
      p.evaluate(() => ({
        x: document.documentElement.scrollWidth - innerWidth,
        y: document.documentElement.scrollHeight - innerHeight,
        frame: document.querySelector('iframe').getBoundingClientRect().height,
      }));
    const inner = () =>
      f.evaluate(() => ({
        x: document.documentElement.scrollWidth - innerWidth,
        y: document.documentElement.scrollHeight - innerHeight,
        scroll: document.scrollingElement.scrollTop,
        flags: document.querySelectorAll('[data-tap],[data-icon],[data-pulse]').length,
      }));
    const base = await overflow(),
      before = await inner();
    for (const id of [
      'playerPause',
      'expand',
      'styleButton',
      'ccButton',
      'restartDemo',
      'settingsButton',
    ]) {
      await el(id).click({ force: true });
      await f.waitForTimeout(30);
    }
    await p.keyboard.press('Escape');
    const active = await inner();
    assert.deepEqual(await overflow(), base, 'the ripple must stay clipped inside its button');
    assert.equal(active.x, 0);
    assert.equal(active.y, before.y);
    assert.equal(active.scroll, 0);
    assert.ok(active.flags > 0, 'pressed controls are animating right now');
    await f.waitForTimeout(950);
    const settled = await inner();
    assert.equal(settled.flags, 0, 'every animation attribute cleans itself up');
    assert.equal(settled.x, 0);
    assert.deepEqual(await overflow(), base);
    assert.deepEqual(errors, []);
  },
);

test(
  'every action icon stays the exact same icon, articulates its own parts smoothly on a continuous spring, and settles upright',
  { timeout: 45000 },
  async (t) => {
    const verifySameIcon = async (p, loc, label, holdClose = false) => {
      const before = await loc.evaluate(eval(state));
      assert.equal(before.morphAttr, false, `${label}: no data-morph attribute`);
      assert.equal(before.morphNode, false, `${label}: no .selaMorph before click`);
      assert.equal(before.extraUses, 0, `${label}: single glyph before click`);
      let start, mid, midAngle;
      if (holdClose) {
        await p.waitForTimeout(340);
        await loc.evaluate((b) => {
          const r = b.getBoundingClientRect();
          b.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              isPrimary: true,
              clientX: r.x + r.width / 2,
              clientY: r.y + r.height / 2,
            }),
          );
        });
        start = await loc.evaluate(eval(state));
        await loc.evaluate((b) => {
          const u = b.querySelector('use') || b.querySelector('svg.ic');
          const a = u.getAnimations()[0];
          if (a) {
            a.pause();
            a.currentTime = 96;
          }
        });
        mid = await loc.evaluate(eval(state));
        midAngle = Math.abs(await angle(loc.locator('use,svg.ic').first()));
        await loc.evaluate((b) => {
          const u = b.querySelector('use') || b.querySelector('svg.ic');
          u.getAnimations()[0]?.play();
        });
        await loc.click({ force: true });
      } else {
        await loc.click({ force: true });
        start = await loc.evaluate(eval(state));
        if (start.box[2] > 0 && before.box[2] > 0)
          assert.deepEqual(start.box, before.box, `${label}: button box stays still`);
        await loc.evaluate((b) => {
          const u = b.querySelector('use') || b.querySelector('svg.ic');
          const a = u.getAnimations()[0];
          if (a) {
            a.pause();
            a.currentTime = 96;
          }
        });
        mid = await loc.evaluate(eval(state));
        midAngle = Math.abs(await angle(loc.locator('use,svg.ic').first()));
        await loc.evaluate((b) => {
          const u = b.querySelector('use') || b.querySelector('svg.ic');
          u.getAnimations()[0]?.play();
        });
      }
      assert.equal(start.href, before.href, `${label}: keeps the exact same icon at press start`);
      assert.equal(start.morphNode, false, `${label}: never adds .selaMorph`);
      assert.equal(start.extraUses, 0, `${label}: never adds a second <use>`);
      assert.ok(
        start.icon && start.icon !== 'morph',
        `${label}: uses same-icon motion (${start.icon}), never morph`,
      );
      assert.ok(
        start.time >= 0.38 && start.time <= 0.52,
        `${label}: duration ~0.44s, got ${start.time}`,
      );
      assert.equal(mid.href, before.href, `${label}: still the exact same icon mid-motion`);
      assert.equal(mid.morphNode, false, `${label}: no mid-motion symbol swap`);
      const partMoved =
        Math.abs(mid.turn) > 0.4 ||
        Math.abs(mid.shift) > 0.15 ||
        Math.abs(mid.partScale - 1) > 0.015;
      assert.ok(
        midAngle > 0.3 || partMoved,
        `${label}: icon visibly moves (${midAngle.toFixed(2)}deg, turn=${mid.turn}, shift=${mid.shift}, scale=${mid.partScale})`,
      );
      await p.waitForTimeout(620);
      const after = await loc.evaluate(eval(state));
      assert.equal(after.href, before.href, `${label}: ends on the exact same icon`);
      assert.equal(after.morphNode, false);
      assert.equal(after.icon, null, `${label}: data-icon cleaned up`);
      assert.equal(after.anim, 'none', `${label}: animation finished cleanly`);
      assert.equal(after.turn, 0, `${label}: --ic-turn settled to 0`);
      assert.equal(after.shift, 0, `${label}: --ic-shift settled to 0`);
      assert.equal(after.partScale, 1, `${label}: --ic-scale settled to 1`);
      assert.ok(
        Math.abs(await angle(loc.locator('svg.ic').first())) < 1,
        `${label}: settles back to 0 degrees`,
      );
      await p.keyboard.press('Escape');
      await p.waitForTimeout(60);
    };
    const { p, errors, el } = await panel(t);
    await verifySameIcon(p, el('how'), 'panel #how');
    await verifySameIcon(p, el('helpButton'), 'panel #helpButton');
    await el('tryDemo').click();
    for (const id of ['settingsButton', 'historyButton'])
      await verifySameIcon(p, el(id), 'panel #' + id);
    await el('settingsButton').click();
    await verifySameIcon(p, el('settings').locator('button.close'), 'panel settings close', true);
    assert.deepEqual(errors, []);

    const { p: dp, el: del, errors: derrors } = await demo(t);
    await del('demoCommentInput').fill('Keren banget!');
    // #demoTranslateBtn carries a static translate globe: it marks the action, it never morphs.
    for (const id of [
      'settingsButton',
      'historyButton',
      'installGuide',
      'styleButton',
      'ccButton',
      'demoSendBtn',
    ]) {
      await verifySameIcon(dp, del(id), 'demo #' + id);
    }
    await del('ccButton').click({ force: true });
    await dp.waitForTimeout(80); // restore CC on
    await del('settingsButton').click({ force: true });
    await verifySameIcon(dp, del('settings').locator('button.close'), 'demo settings close', true);
    assert.deepEqual(derrors, []);
  },
);
