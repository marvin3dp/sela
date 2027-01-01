// Panel dialogs, connection check, error notices and route/language controls
// that were only opened briefly in panel.test.mjs. Uses a stub Session module
// served through page.route so events can be injected deterministically.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const ext = resolve(import.meta.dirname, '..');
let browser;
const bridgeResult = false;

before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());

async function open(t, options = {}) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 640 },
    locale: 'id-ID',
    ...options,
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['id-ID', 'id'] });
    Object.defineProperty(navigator, 'language', { get: () => 'id-ID' });
  });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.addInitScript(() => {
    const ignore = { addListener() {}, removeListener() {} };
    chrome.runtime = { onMessage: ignore };
    chrome.tabs = { query: async () => [], onActivated: ignore, onUpdated: ignore };
    let saved = {};
    chrome.storage = {
      local: {
        get: async () => saved,
        set: async (v) => {
          saved = { ...saved, ...v };
        },
      },
    };
  });
  await page.route('**/*', (route) => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/session.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
      export class Session {
        constructor({emit}){window.dispatchToPanel=emit;}
        start(){dispatchToPanel({type:'running',name:'@test'});}
        setView(){}
        setCommentLang(){}
        stop(){dispatchToPanel({type:'ended',code:window.__endCode||''});}
      }
      export const checkBridge=async()=>window.__bridgeResult;
    `,
      });
    return route.fulfill({ path: resolve(ext, '.' + name) });
  });
  await page.addInitScript((result) => {
    window.__bridgeResult = result;
  }, bridgeResult);
  await page.goto('https://sela.test/panel.html');
  await page.locator('#mainAction').waitFor();
  return page;
}

test('help dialog lists the four setup steps and closes with Escape or backdrop click', async (t) => {
  const p = await open(t);
  const el = (id) => p.locator('#' + id);
  await el('helpButton').click();
  await el('help').waitFor();
  assert.equal(await el('help').evaluate((d) => d.open), true);
  const steps = await el('helpContent').locator('.steps > li').count();
  assert.equal(steps, 4, 'four installation steps');
  const text = await el('helpContent').innerText();
  for (const phrase of [
    'chrome://extensions',
    'Sela Desktop',
    'Google AI Studio',
    'Jalankan penghubung',
    'www.tiktok.com/@nama/live',
  ])
    assert.ok(text.includes(phrase), `help mentions ${phrase}`);
  assert.equal(
    await el('helpContent').locator('a[href="https://aistudio.google.com/apikey"]').count(),
    1,
  );
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.getElementById('help').open);
  // The "how" link at the bottom of the setup card opens the same dialog.
  await el('how').click();
  await el('help').waitFor();
  // Escape closes; reopening via header button then clicking backdrop closes.
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.getElementById('help').open);
  await el('helpButton').click();
  await el('help').waitFor();
  const box = await el('help').boundingBox();
  await p.mouse.click(Math.max(2, box.x - 10), box.y + 10);
  await p.waitForFunction(() => !document.getElementById('help').open);
  // The close button inside the header also closes it.
  await el('helpButton').click();
  await el('help').waitFor();
  await p.locator('#help > .sheetHead button.close').click();
  await p.waitForFunction(() => !document.getElementById('help').open);
});

test('history dialog shows the empty copy, then localized host lines including failed reasons', async (t) => {
  const p = await open(t);
  const el = (id) => p.locator('#' + id);
  // The history button lives in the Live section; start a stub session first.
  await el('mainAction').click();
  await el('live').waitFor({ state: 'visible' });
  await el('historyButton').click();
  await el('history').waitFor();
  assert.equal(await el('history').evaluate((d) => d.open), true);
  assert.equal(await el('historyList').locator('li').count(), 0);
  assert.match(await el('historyContent').innerText(), /Maksimal 30 ucapan terakhir/);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.getElementById('history').open);
  await p.evaluate(() => {
    dispatchToPanel({ type: 'host', id: 'h1', text: 'こんにちは' });
    dispatchToPanel({ type: 'result', id: 'h1', text: 'Halo juga' });
    dispatchToPanel({ type: 'host', id: 'h2', text: 'これはテストです' });
    dispatchToPanel({ type: 'result', id: 'h2', reason: 'QUOTA' });
    dispatchToPanel({ type: 'host', id: 'h3', text: 'まだ待っています' });
  });
  await el('historyButton').click();
  await el('history').waitFor();
  const items = await el('historyList').locator('li').allInnerTexts();
  assert.equal(items.length, 3);
  assert.match(items[0], /Menerjemahkan…/, 'pending line comes first (reversed order)');
  assert.match(items[0], /まだ待っています/);
  assert.match(items[1], /Kuota tercapai/, 'failed reason localized');
  assert.match(items[1], /これはテストです/);
  assert.match(items[2], /Halo juga/, 'translated line');
  assert.match(items[2], /こんにちは/, 'original shown under the translation');
});

test('checkButton reports bridge availability and failures update the idle notice', async (t) => {
  const p = await open(t);
  const el = (id) => p.locator('#' + id);
  await p.evaluate(() => {
    window.__bridgeResult = true;
  });
  await el('checkButton').click();
  await p.waitForFunction(
    () => document.getElementById('bridgeText').textContent === 'Penghubung siap',
  );
  assert.equal(await el('bridgeDot').getAttribute('class'), 'dot ok');
  await p.evaluate(() => {
    window.__bridgeResult = false;
  });
  await el('checkButton').click();
  await p.waitForFunction(
    () => document.getElementById('bridgeText').textContent === 'Belum terhubung',
  );
  assert.equal(await el('bridgeDot').getAttribute('class'), 'dot warn');
  assert.equal(await el('notice').isVisible(), true, 'idle failure shows the bridge notice');
  assert.match(await el('notice').innerText(), /Penghubung belum tersambung/);
  await p.evaluate(() => {
    window.__bridgeResult = true;
  });
  await el('checkButton').click();
  await p.waitForFunction(
    () => document.getElementById('bridgeText').textContent === 'Penghubung siap',
  );
  assert.equal(await el('notice').isVisible(), false, 'successful probe clears the notice');
});

test('ended error codes map to their localized notice copy and warn codes stay informational', async (t) => {
  const p = await open(t);
  const el = (id) => p.locator('#' + id);
  const cases = [
    ['ROOM', 'Buka siaran TikTok LIVE'],
    ['CHANNEL', 'Aktifkan suara host atau komentar'],
    ['LEFT', 'Sesi berhenti saat Anda meninggalkan siaran'],
    ['BRIDGE', 'Penghubung belum tersambung'],
    ['BUSY', 'Sela sedang dipakai di jendela lain'],
    ['AUDIO', 'Audio tidak dapat diambil'],
    ['PERMISSION', 'Chrome belum memberi akses ke tab ini'],
    ['AUTH', 'Akses Gemini ditolak'],
    ['MODEL', 'Model Gemini tidak tersedia'],
    ['CONFIG', 'Gemini menolak konfigurasi'],
    ['FORMAT', 'Sebagian hasil tidak dapat diverifikasi'],
    ['QUOTA', 'Batas pemakaian Gemini tercapai'],
    ['BALANCE', 'Saldo atau kuota akun Gemini habis'],
    ['NO_LANG', 'Bahasa host belum diketahui'],
    ['NETWORK', 'Gemini tidak dapat dijangkau'],
    ['PROTOCOL', 'Versi panel dan penghubung mungkin berbeda'],
    ['TIMEOUT', 'Sesi belum siap'],
    ['UNKNOWN_CODE', 'Sesi terputus. Coba lagi.'],
  ];
  for (const [code, expected] of cases) {
    await p.evaluate((c) => {
      window.__endCode = c;
      dispatchToPanel({ type: 'ended', code: c });
    }, code);
    assert.equal(await el('notice').isVisible(), true, code);
    assert.match(await el('notice').innerText(), new RegExp(expected), code);
  }
  // LEFT is soft (info), others are not.
  await p.evaluate(() => dispatchToPanel({ type: 'ended', code: 'LEFT' }));
  assert.equal(await el('notice').getAttribute('class'), 'info');
  await p.evaluate(() => dispatchToPanel({ type: 'ended', code: 'AUTH' }));
  assert.equal(await el('notice').getAttribute('class'), '');
  // A warning RECONNECT is informational, other warning codes use the error style.
  await p.evaluate(() => dispatchToPanel({ type: 'warning', code: 'RECONNECT' }));
  assert.equal(await el('notice').isVisible(), true);
  assert.match(await el('notice').innerText(), /Menyambungkan kembali suara host/);
  assert.equal(await el('notice').getAttribute('class'), 'info');
  // A dropped STT clip is a soft notice too, never a hard error.
  await p.evaluate(() => dispatchToPanel({ type: 'warning', code: 'STT_DROP' }));
  assert.equal(await el('notice').isVisible(), true);
  assert.match(await el('notice').innerText(), /Satu klip suara dilewati/);
  assert.equal(await el('notice').getAttribute('class'), 'info');
  await p.evaluate(() => dispatchToPanel({ type: 'warning', code: 'QUOTA' }));
  assert.match(await el('notice').innerText(), /Batas pemakaian Gemini tercapai/);
  assert.equal(await el('notice').getAttribute('class'), '');
  // RECOVERED clears the notice.
  await p.evaluate(() => dispatchToPanel({ type: 'warning', code: 'RECOVERED' }));
  assert.equal(await el('notice').isVisible(), false);
});

test('route chip, language selects, overlay toggle and demo target persist through save()', async (t) => {
  const p = await open(t);
  const el = (id) => p.locator('#' + id);
  // Live section exists in the DOM but is hidden while idle.
  assert.equal(await el('live').isVisible(), false, 'live section hidden while idle');
  // Change the target in idle -> stored in chrome.storage.local; host stays auto
  // so hostLang events drive the detected chip.
  await el('target').selectOption('en');
  const stored = await p.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored.settings && stored.settings.target, 'en', 'settings written to storage');
  // Start a stub session; route shows the host label and target.
  await el('mainAction').click();
  await el('live').waitFor();
  assert.equal(await el('audio').isDisabled(), true, 'source switches lock while running');
  assert.equal(await el('chat').isDisabled(), true, 'source switches lock while running');
  await p.evaluate(() => {
    dispatchToPanel({ type: 'running', name: '@test' });
    dispatchToPanel({ type: 'hostLang', lang: 'ko', source: 'voice' });
  });
  assert.equal(await el('liveHost').innerText(), 'Korea');
  assert.equal(await el('liveTarget').innerText(), 'Inggris');
  // Detected host label updates through hostLang events.
  await p.evaluate(() => dispatchToPanel({ type: 'hostLang', lang: 'ja', source: 'voice' }));
  await p.waitForFunction(() => document.getElementById('liveHost').textContent === 'Jepang');
  // Live CC button toggles overlay preference.
  const before = await el('liveCC').getAttribute('aria-pressed');
  await el('liveCC').click();
  assert.notEqual(await el('liveCC').getAttribute('aria-pressed'), before);
  // Manual host preference overrides the detected language in the chip.
  await el('mainAction').click();
  await el('idle').waitFor();
  await el('host').selectOption('ko');
  await el('mainAction').click();
  await el('live').waitFor({ state: 'visible' });
  await p.evaluate(() => dispatchToPanel({ type: 'running', name: '@test' }));
  assert.equal(await el('liveHost').innerText(), 'Korea');
  await el('mainAction').click();
  await el('idle').waitFor();
  await el('host').selectOption('auto');
  // Demo: target selector switches the demo transcription route.
  await el('tryDemo').click();
  await el('demoTarget').waitFor({ state: 'visible' });
  await el('demoTarget').selectOption('en');
  await p.waitForFunction(() => document.getElementById('liveTarget').textContent === 'Inggris');
  await el('mainAction').click();
  await el('tryDemo').waitFor();
  assert.equal(await el('audio').isDisabled(), false, 'source switches unlock when idle');
  assert.equal(await el('chat').isDisabled(), false, 'source switches unlock when idle');
});
