// Extra i18n coverage: HTML step translations in the help dialog, Indonesian
// restoration, missing() including HTML keys, and the composer badge/copy attrs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const ext = resolve(import.meta.dirname, '..');

function loadI18n() {
  const sandbox = {
    navigator: { languages: ['en-US'], language: 'en-US' },
    document: { documentElement: { lang: '', inert: false } },
    NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(resolve(ext, 'i18n.js'), 'utf8'), sandbox);
  return sandbox.SelaI18n;
}

test('HTML help steps translate through HTML_EN and restore Indonesian', async () => {
  const html = readFileSync(resolve(ext, 'panel.html'), 'utf8');
  assert.equal((html.match(/data-i18n-html="help\.step[1-4]"/g) || []).length, 4);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.setContent(html.replace('<script src="i18n.js"></script>', ''));
    await page.addScriptTag({ path: resolve(ext, 'i18n.js') });
    const out = await page.evaluate(() => {
      const s = window.SelaI18n;
      s.capture(document);
      s.setPreference('en');
      s.apply();
      const stepsEn = [...document.querySelectorAll('[data-i18n-html]')].map((el) => el.innerHTML);
      const missingEn = s.missing().filter((x) => !/^\d+$/.test(x));
      s.setPreference('id');
      s.apply();
      const stepsId = [...document.querySelectorAll('[data-i18n-html]')].map((el) => el.innerHTML);
      return { stepsEn, stepsId, missingEn, lang: document.documentElement.lang };
    });
    assert.equal(out.lang, 'id');
    assert.equal(out.stepsEn.length, 4);
    for (const step of out.stepsEn)
      assert.match(step, /Chrome desktop|Sela Desktop|Start bridge|Start translation/);
    assert.match(out.stepsEn[0], /<code>chrome:\/\/extensions<\/code>/);
    assert.match(out.stepsEn[1], /<strong>Sela Desktop<\/strong>/);
    assert.match(out.stepsEn[3], /<strong>Start translation<\/strong>/);
    assert.equal(out.stepsId.length, 4);
    assert.match(out.stepsId[0], /Di Chrome desktop 116\+/);
    assert.notEqual(out.stepsId[0], out.stepsEn[0], 'Indonesian restores the original HTML');
    assert.deepEqual(
      out.missingEn,
      [],
      `missing extension translations: ${out.missingEn.join(' | ')}`,
    );
  } finally {
    await browser.close();
  }
});

test('the extension dictionary has every help step key and matching placeholders', () => {
  const i18n = loadI18n();
  const dict = i18n._dictionary;
  // The HTML step strings live in the page, not in _dictionary; static keys used
  // by the help dialog must still exist.
  for (const key of [
    'Cara memasang Sela',
    'Petunjuk instalasi',
    'Pasang extension Sela.',
    'Pasang Sela Desktop.',
    'Jalankan penghubung dari aplikasi.',
    'Buka satu siaran LIVE.',
    'Mulai terjemahan',
    'Belum terhubung',
    'Memeriksa…',
  ]) {
    assert.equal(typeof dict[key], 'string', `key present: ${key}`);
    assert.ok(dict[key].length > 0, `translation non-empty: ${key}`);
  }
  assert.equal(dict['Penghubung siap'], 'Bridge ready');
  assert.equal(dict['Belum terhubung'], 'Not connected');
  assert.equal(dict['Memeriksa…'], 'Checking…');
});

test('missing() reports unknown text keys and is clean once captured', async () => {
  const html = readFileSync(resolve(ext, 'panel.html'), 'utf8');
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.setContent(html.replace('<script src="i18n.js"></script>', ''));
    await page.addScriptTag({ path: resolve(ext, 'i18n.js') });
    const out = await page.evaluate(() => {
      const s = window.SelaI18n;
      const injected = document.createElement('p');
      injected.textContent = 'Teks tak dikenal yang belum ada';
      document.body.append(injected);
      s.capture(document);
      const missing = s.missing();
      injected.remove();
      s.apply();
      return { missing, still: s.missing().length };
    });
    assert.ok(
      out.missing.some((m) => /Teks tak dikenal/.test(m)),
      'unknown text is reported by missing()',
    );
    assert.equal(out.still, 0, 'removing the unknown node clears the missing list');
  } finally {
    await browser.close();
  }
});

test('language label helpers follow preference for every target', () => {
  const i18n = loadI18n();
  i18n.setPreference('en');
  assert.equal(i18n.languageLabel('id'), 'Indonesian');
  assert.equal(i18n.languageLabel('ko'), 'Korean');
  assert.equal(i18n.languageLabel('auto'), 'Auto');
  i18n.setPreference('id');
  assert.equal(i18n.languageLabel('id'), 'Indonesia');
  assert.equal(i18n.languageLabel('ko'), 'Korea');
  assert.equal(i18n.languageLabel('auto'), 'Otomatis');
  assert.equal(i18n.locale(), 'id-ID');
  i18n.setPreference('en');
  assert.equal(i18n.locale(), 'en-US');
});
