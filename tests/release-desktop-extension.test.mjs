import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const python = process.platform === 'win32' ? 'python' : 'python3';
const folder = mkdtempSync(resolve(tmpdir(), 'sela-qa-'));
const build = spawnSync(python, ['tools/pack.py', '--out', folder], { encoding: 'utf8' });
const preview = resolve(folder, 'sela-demo.html');
const zip = resolve(folder, 'sela-chrome-0.0.1.zip');
const edgeZip = resolve(folder, 'sela-edge-0.0.1.zip');
test.after(() => rmSync(folder, { recursive: true, force: true }));

test('release also ships the Edge variant of the same extension version', () => {
  assert.equal(build.status, 0, build.stderr);
  const check = spawnSync(
    python,
    [
      '-c',
      `import zipfile,sys,json
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('sela/extension/manifest.json'))
 assert m['manifest_version']==3
 assert m['version']=='0.0.1'
 assert 'key' not in m
 assert sorted(m['permissions'])==['activeTab','scripting','sidePanel','storage','tabCapture']
 assert m['side_panel']['default_path']=='panel.html'
 assert z.read('sela/extension/panel.js')==open(sys.argv[2],'rb').read()
 print('ok')`,
      edgeZip,
      resolve(import.meta.dirname, '..', 'extension/panel.js'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /ok/);
});

test('release packages extension 0.0.1 + offline demo + docs; never includes Node connector, secrets, profiles or installed dependencies', () => {
  assert.equal(build.status, 0, build.stderr);
  const check = spawnSync(
    python,
    [
      '-c',
      `import zipfile,sys,os,json
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 print('\\n'.join(z.namelist()))
 z.extractall(os.path.join(sys.argv[2], 'unpacked'))`,
      zip,
      folder,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(check.status, 0, check.stderr);
  const paths = check.stdout.replace(/\r/g, '').trim().split('\n');
  for (const path of [
    'README.md',
    'extension/manifest.json',
    'extension/assets/DM-Sans-OFL.txt',
    'extension/assets/lora.ttf',
    'extension/assets/Lora-OFL.txt',
    'extension/assets/noto-thai.woff2',
    'extension/assets/Noto-Thai-OFL.txt',
    'extension/captions.js',
    'extension/scroll.js',
    'extension/panel.html',
    'sela-demo.html',
    'docs/installation.md',
  ]) {
    assert.ok(paths.includes('sela/' + path), path);
  }
  assert.ok(
    paths.every(
      (p) =>
        p.startsWith('sela/') &&
        !/(^|\/)\.|node_modules|^\/|profile|\.pem$|\.log$|\.zip$|penghubung|Mulai-|mulai-linux|desktop\/|tests\//i.test(
          p,
        ),
    ),
  );
  const cwd = resolve(folder, 'unpacked', 'sela');
  const manifest = JSON.parse(readFileSync(resolve(cwd, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.version, '0.0.1');
  const readme = readFileSync(resolve(cwd, 'README.md'), 'utf8');
  assert.match(readme, /chrome:\/\/extensions/);
  assert.match(readme, /Sela Desktop/);
  assert.doesNotMatch(readme, /Mulai-Windows\.cmd|node penghubung\/start\.mjs/);
});

test(
  'offline preview uses only local sample data, renders in an opaque iframe and offers functional controls',
  { timeout: 23000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    const source = readFileSync(preview, 'utf8');
    assert.doesNotMatch(source, /<script[^>]* src=|<link rel="stylesheet"|new WebSocket\(/);
    assert.match(source, /data:image\/jpeg;base64,/);
    const browser = await chromium.launch({ channel: 'chromium' });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1340, height: 830 }, locale: 'id-ID' });
    page.setDefaultTimeout(3500);
    const errors = [],
      remote = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) remote.push(r.url());
    });
    await page.setContent(
      '<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>',
    );
    await page.evaluate((s) => (document.querySelector('iframe').srcdoc = s), source);
    const inDemo = page.frameLocator('iframe');
    const el = (id) => inDemo.locator('#' + id);
    await el('subtitle').waitFor();
    // The demo timeline keeps running under the first caption; pause as soon as
    // it is clickable (a slow runner can scroll/cover the control otherwise).
    await el('playerPause').click({ force: true });
    assert.equal(await el('playerPause').getAttribute('aria-label'), 'Putar');
    assert.match(await inDemo.locator('.post .translation').first().innerText(), /menenangkan/);
    await el('demoTarget').selectOption('en');
    assert.match(await el('subtitle').innerText(), /song/);
    assert.match(await inDemo.locator('.post .translation').first().innerText(), /soothing/);
    await el('timeline').focus();
    await page.keyboard.press('End');
    assert.match(await el('hostText').innerText(), /tomorrow/);
    await el('timeline').focus();
    await page.keyboard.press('Home');
    assert.match(await el('subtitle').innerText(), /song/);
    // The demo animates its own controls (press/icon springs, caption timeline);
    // on a slow macOS runner Playwright's "stable" actionability check can time
    // out even though the element is clickable, so these clicks are forced.
    const tap = (id) => el(id).click({ force: true });
    await tap('ccButton');
    assert.ok(!(await el('subtitle').isVisible()));
    await tap('ccButton');
    await tap('installGuide');
    assert.ok(await el('help').isVisible());
    await page.keyboard.press('Escape');
    await tap('originalButton');
    assert.ok(!(await el('hostOriginal').isVisible()));
    await tap('settingsButton');
    await el('size').selectOption('large');
    await tap('saveSettings');
    assert.equal(await el('subtitle').getAttribute('data-size'), 'large');
    await tap('mainAction');
    await el('replay').waitFor();
    await tap('replay');
    await el('subtitle').waitFor();
    await tap('expand');
    assert.match(
      await inDemo.locator('.broadcast').innerText(),
      /demo/i,
      'a full-window illustration is still marked demo',
    );
    await page.keyboard.press('Escape');
    for (const [width, height] of [
      [1280, 720],
      [1024, 740],
      [810, 660],
      [395, 765],
      [320, 650],
      [245, 480],
    ]) {
      await page.setViewportSize({ width, height });
      if (width <= 395) {
        // A narrow screen hides the navbar demo tag; the broadcast pill then
        // carries the DEMO badge. Wait for the 505px media query to apply
        // before reading it (a slow runner can paint the pill a frame late).
        await inDemo
          .locator('.broadcast .demoBadge')
          .waitFor({ state: 'visible', timeout: 3000 })
          .catch(() => {});
        assert.match(
          await inDemo.locator('.broadcast').innerText(),
          /demo/i,
          `narrow screen (${width}px) needs an upfront demo label`,
        );
      }
      const overflow = await inDemo
        .locator('body')
        .evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `page overflow at ${width}: ${overflow}`);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
  },
);

test(
  'standalone subtitles animate without a backing, pause and seek deterministically, reflow, and follow saved controls',
  { timeout: 20000 },
  async (t) => {
    const source = readFileSync(preview, 'utf8');
    assert.ok(source.includes('data:font/ttf;base64,'), 'embed the actual font for offline use');
    assert.match(source, /Lora Project Authors/i);
    const browser = await chromium.launch({ channel: 'chromium' });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.setDefaultTimeout(3200);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setContent(
      '<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>',
    );
    await page.evaluate((s) => (document.querySelector('iframe').srcdoc = s), source);
    const f = page.frames()[1];
    const el = (id) => f.locator('#' + id);
    const seek = (ms) =>
      el('timeline').evaluate((e, t) => {
        e.value = t;
        e.dispatchEvent(new Event('input'));
      }, ms);
    const info = () =>
      el('subtitle').evaluate((n) => {
        const bits = [...n.querySelectorAll('[data-bit]')],
          css = getComputedStyle(n);
        const r = n.getBoundingClientRect(),
          s = document.querySelector('#stage').getBoundingClientRect();
        const lines = [...n.querySelectorAll('[data-line]')].map((e) => e.getBoundingClientRect());
        return {
          all: bits.length,
          shown: bits.filter((e) => Number(getComputedStyle(e).opacity) > 0.08).length,
          opacity: Number(css.opacity),
          motion: n.dataset.motion,
          lines: lines.length,
          bg: css.background,
          shadow: css.boxShadow,
          font: css.fontFamily,
          centered: lines.every(
            (q) =>
              q.left >= s.left &&
              q.right <= s.right &&
              Math.abs(q.x + q.width / 2 - s.x - s.width / 2) < 2,
          ),
          bottom: s.bottom - r.bottom,
          clear: r.bottom < document.querySelector('#timeline').getBoundingClientRect().top,
        };
      });
    await el('subtitle').waitFor();
    await el('playerPause').click();
    await f.waitForFunction(() =>
      [...document.fonts].some((f) => f.family.includes('Sela Lora') && f.status === 'loaded'),
    );
    await seek(410);
    const start = await info();
    assert.match(start.bg, /rgba\(0, 0, 0, 0\)/);
    assert.equal(start.shadow, 'none');
    assert.match(start.font, /Lora/);
    assert.equal(start.motion, 'word');
    assert.ok(start.shown > 0 && start.shown < start.all);
    assert.ok(start.centered && start.clear);
    await page.waitForTimeout(280);
    assert.deepEqual(await info(), start);
    await seek(3100);
    const full = await info();
    assert.equal(full.shown, full.all);
    await seek(4900);
    const exit = await info();
    assert.ok(exit.opacity > 0 && exit.opacity < 1);
    await seek(5870);
    const short = await info();
    assert.ok(short.centered && short.lines === 1);
    await seek(410);
    assert.deepEqual(await info(), start);
    await el('styleButton').click();
    await f.locator('label[for=motionLetter]').click();
    await el('pace').selectOption('slow');
    await el('position').selectOption('high');
    await el('saveSettings').click();
    const typed = await info();
    assert.equal(typed.motion, 'letter');
    assert.ok(typed.all > start.all);
    assert.ok(typed.bottom > start.bottom + 12);
    assert.ok(typed.shown > 0 && typed.shown < typed.all);
    await el('ccButton').click();
    assert.ok(!(await el('subtitle').isVisible()));
    await el('ccButton').click();
    await el('playerPause').click();
    await page.waitForTimeout(390);
    await el('playerPause').click();
    assert.ok((await info()).shown > typed.shown);
    await seek(42000);
    const thai = await el('messages').evaluate(async (n) => {
      await document.fonts.ready;
      return (
        n.innerText.includes('เพราะ') &&
        [...document.fonts].some((f) => f.family.includes('Thai') && f.status === 'loaded')
      );
    });
    assert.ok(thai, 'offline chat includes a local fallback for Thai');
    await el('expand').click();
    await page.waitForTimeout(120);
    assert.ok((await info()).centered);
    await page.keyboard.press('Escape');
    for (const [width, height] of [
      [1024, 700],
      [835, 790],
      [396, 780],
      [320, 620],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(100);
      const reflow = await info();
      assert.ok(
        reflow.centered && reflow.clear && reflow.lines > 0 && reflow.lines <= 2,
        JSON.stringify({ width, reflow }),
      );
    }
    await el('mainAction').click();
    assert.ok(!(await el('subtitle').isVisible()));
    await el('replay').click();
    await el('subtitle').waitFor();
    assert.equal(await el('now').innerText(), '00:00');
    assert.deepEqual(errors, []);
  },
);

test('0.0.1 extension ships inside the desktop 0.0.1 release with original identity, permissions, local assets and updated help', () => {
  assert.equal(build.status, 0, build.stderr);
  const inspect = spawnSync(
    python,
    [
      '-c',
      `import zipfile,sys,hashlib,json,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 def read(name): return z.read('sela/'+name)
 def data(name): return json.loads(read(name))
 m=data('extension/manifest.json')
 assert m['version']=='0.0.1'
 pk=hashlib.sha256(base64.b64decode(m['key'])).hexdigest()[:32]
 assert ''.join(chr(97+int(c,16)) for c in pk)=='dpimnfikcpglljnkgpofcejmdiameckb'
 assert sorted(m['permissions'])==['activeTab','scripting','sidePanel','storage','tabCapture']
 assert not m.get('host_permissions') and not m.get('web_accessible_resources')
 assert hashlib.sha256(read('extension/assets/lora.ttf')).hexdigest()=='822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7'
 html=read('sela-demo.html')
 assert html==open(sys.argv[2],'rb').read()
 for font,license in [('lora.ttf','Lora'),('dm-sans.woff2','DM-Sans'),('noto-thai.woff2','Noto-Thai')]:
  assert base64.b64encode(read('extension/assets/'+font)) in html
  assert read('extension/assets/'+license+'-OFL.txt').decode().strip().replace(chr(13),'') in html.decode().replace(chr(13),'')
 guide=read('README.md').decode()
 assert all(s in guide for s in ['0.0.1','Sela Desktop','Rust','Tauri','chrome://extensions','Apple Silicon','Apple Intel'])
 help_html=read('extension/panel.html').decode()
 assert 'Sela Desktop' in help_html and 'Mulai-Windows.cmd' not in help_html and 'nodejs.org' not in help_html
 import pathlib
 assert read('extension/i18n.js') and read('extension/_locales/en/messages.json') and read('extension/_locales/id/messages.json')
 assert m['default_locale']=='id' and m['name']=='__MSG_extName__' and m['action']['default_title']=='__MSG_actionTitle__'
 page=html.decode()
 assert 'selaMorph' not in page and 'data-morph' not in page
 assert 'const preview = true;' in page and 'const session = null;' in page
 assert 'new Session(' not in page
 assert "hasAttribute('data-preview')" not in page
 assert all(s in page for s in ['--ease-return','@property --ic-turn','iconGear','iconClock'])
 compact=''.join(page.split())
 assert all(s in compact for s in ['min-width:521px','max-height:360px','pointer:coarse','env(safe-area-inset-left)'])
`,
      zip,
      preview,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(inspect.status, 0, inspect.stdout + inspect.stderr);
});

test(
  'classic scrollbars: the settings sheet and all its anchors center in the real preview; compact landscape fits the theme',
  { timeout: 18000 },
  async (t) => {
    const browser = await chromium.launch({
      channel: 'chromium',
      ignoreDefaultArgs: ['--hide-scrollbars'],
    });
    t.after(() => browser.close());
    const p = await browser.newPage({
      viewport: { width: 872, height: 503 },
      colorScheme: 'dark',
      locale: 'id-ID',
    });
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on('pageerror', (err) => errors.push(err.message));
    await p.setContent(
      '<style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>',
    );
    await p.evaluate(
      (s) => (document.querySelector('iframe').srcdoc = s),
      readFileSync(preview, 'utf8'),
    );
    const f = p.frames()[1],
      el = (id) => f.locator('#' + id);
    await el('subtitle').waitFor();
    await el('settingsButton').click();
    const centered = async (id) => {
      const result = await el(id).evaluate(async (d) => {
        await Promise.all(d.getAnimations().map((a) => a.finished));
        await document.fonts.ready;
        const box = (n) => n.getBoundingClientRect(),
          rect = box(d);
        const dx = ({ left, right }) => Math.abs(left + right - innerWidth) / 2;
        const middle = [d, d.querySelector('h2'), ...d.querySelectorAll('#sampleStage,.primary')];
        return {
          x: Math.max(...middle.map((n) => dx(box(n)))),
          y: Math.abs(rect.bottom + rect.top - innerHeight) / 2,
          margin: Math.min(rect.top, rect.left),
          outer: innerWidth - document.documentElement.clientWidth,
          extra: Math.max(d.scrollHeight - d.clientHeight, d.scrollWidth - d.clientWidth),
        };
      });
      assert.ok(
        result.x <= 0.6 && result.y <= 0.6,
        `${id} not centered: ${JSON.stringify(result)}`,
      );
      assert.ok(result.margin >= 9);
      assert.equal(result.outer, 0);
      assert.equal(result.extra, 0);
    };
    await centered('settings');
    const layout = await f.evaluate(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const v = document.querySelector('#settingsContent');
      return {
        extra: v.scrollHeight - v.clientHeight,
        fit: box('theme').bottom <= box('settingsContent').bottom,
        aligned: Math.abs(box('saveSettings').width - box('sampleStage').width) < 0.6,
        transport:
          box('styleButton').bottom <= innerHeight && box('mainAction').bottom <= innerHeight,
        y: scrollY,
      };
    });
    assert.ok(
      layout.extra >= 0 && layout.extra <= 48,
      `settings row addition stays within the compact dialog budget: ${JSON.stringify(layout)}`,
    );
    assert.equal(layout.aligned, true);
    assert.equal(layout.transport, true);
    assert.equal(layout.y, 0);
    if (layout.extra === 0) assert.equal(layout.fit, true);
    await p.keyboard.press('Escape');
    await el('playerPause').click();
    await el('timeline').evaluate((n) => {
      n.value = 64000;
      n.dispatchEvent(new Event('input'));
    });
    await p.setViewportSize({ width: 384, height: 451 });
    await f.evaluate(() => scrollTo(0, 150));
    const prior = await f.evaluate(() => scrollY);
    assert.ok(prior > 0);
    for (const [id, btn] of [
      ['settings', 'styleButton'],
      ['help', 'installGuide'],
      ['history', 'historyButton'],
    ]) {
      await el(btn).evaluate((n) => n.click());
      await centered(id);
      const view = el(id + 'Content');
      assert.ok(
        await view.evaluate(
          (v) =>
            v.scrollHeight > v.clientHeight &&
            v.offsetWidth === v.clientWidth &&
            getComputedStyle(v).scrollbarWidth === 'none',
        ),
      );
      const first = await el(id + 'Title').boundingBox();
      await p.mouse.move(4, 135);
      await p.mouse.wheel(0, 232);
      await p.waitForTimeout(120);
      assert.equal(await f.evaluate(() => scrollY), prior, 'no wheel leak through backdrop');
      await view.focus();
      await p.keyboard.press('End');
      await f.waitForFunction((id) => {
        const v = document.getElementById(id + 'Content');
        return (
          v.scrollTop > 0 && v.hasAttribute('data-fade-top') && !v.hasAttribute('data-fade-bottom')
        );
      }, id);
      assert.deepEqual(await el(id + 'Title').boundingBox(), first, 'fixed heading');
      await p.keyboard.press('Escape');
      await el(id).waitFor({ state: 'hidden' });
      assert.equal(await f.evaluate(() => scrollY), prior, 'background position survives closing');
    }
    assert.deepEqual(errors, []);
  },
);

test(
  'offline demo includes interactive TikTok LIVE comment form with Auto Translate on the left of Kirim, Undo, and local Send',
  { timeout: 20000 },
  async (t) => {
    assert.equal(build.status, 0, build.stderr);
    const browser = await chromium.launch({ channel: 'chromium' });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    page.setDefaultTimeout(3500);
    const errors = [],
      remote = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) remote.push(r.url());
    });
    await page.setContent(
      '<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>',
    );
    await page.evaluate(
      (s) => (document.querySelector('iframe').srcdoc = s),
      readFileSync(preview, 'utf8'),
    );
    const f = page.frames()[1],
      el = (id) => f.locator('#' + id);
    await el('subtitle').waitFor();
    await el('playerPause').click();

    const order = await f.evaluate(() => {
      const inp = document.getElementById('demoCommentInput').getBoundingClientRect();
      const em = document.querySelector('.demoEmoji')?.getBoundingClientRect();
      const trEl = document.getElementById('demoTranslateBtn');
      const tr = trEl.getBoundingClientRect();
      const send = document.getElementById('demoSendBtn').getBoundingClientRect();
      const bs = getComputedStyle(trEl);
      if (!em) return { missing: true };
      const icon = trEl.querySelector('svg[data-mark="translate"]');
      const ib = icon ? icon.getBoundingClientRect() : null;
      return {
        inputLeftOfEm: inp.right <= em.left + 6,
        emLeftOfTr: em.right <= tr.left + 1,
        trLeftOfSend: tr.right <= send.left + 6,
        evenGap: Math.abs(tr.left - em.right - (send.left - tr.right)) <= 2,
        round:
          Math.abs(tr.width - tr.height) <= 0.5 &&
          parseFloat(bs.borderTopLeftRadius) >= tr.height / 2 - 0.5,
        noSep: !document.querySelector('.demoComposerSep'),
        noCode: !document.getElementById('demoTranslateCode'),
        iconSquare: ib ? Math.abs(ib.width - ib.height) <= 0.5 : false,
        sameRow: Math.abs((tr.top + tr.bottom) / 2 - (send.top + send.bottom) / 2) < 1,
      };
    });
    assert.deepEqual(order, {
      inputLeftOfEm: true,
      emLeftOfTr: true,
      trLeftOfSend: true,
      evenGap: true,
      round: true,
      noSep: true,
      noCode: true,
      iconSquare: true,
      sameRow: true,
    });

    const beforePosts = await f.locator('#messages .post').count();
    await el('demoCommentInput').fill('Lagunya enak banget! 🎸');
    await el('demoTranslateBtn').click();
    assert.equal(await el('demoCommentInput').inputValue(), 'めっちゃいい曲！ 🎸');
    assert.equal(
      await f.locator('#messages .post').count(),
      beforePosts,
      'Auto Translate never auto-sends',
    );

    await el('demoTranslateBtn').click();
    assert.equal(await el('demoCommentInput').inputValue(), 'Lagunya enak banget! 🎸');

    await el('demoTranslateBtn').click();
    assert.equal(await el('demoCommentInput').inputValue(), 'めっちゃいい曲！ 🎸');
    await el('demoSendBtn').click();
    assert.equal(await el('demoCommentInput').inputValue(), '');
    assert.equal(await f.locator('#messages .post').count(), beforePosts + 1);
    assert.match(await f.locator('#messages .post').last().innerText(), /Lagunya enak banget/);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
  },
);
