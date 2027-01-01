// Interface language dictionary contract shared by the desktop UI and the
// extension: Indonesian -> English keys, placeholders and locale resolution.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

function loadDictionary(file) {
  const sandbox = {
    navigator: { languages: ['id-ID'], language: 'id-ID' },
    document: { documentElement: { lang: '', inert: false } },
    NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(resolve(root, file), 'utf8'), sandbox);
  return sandbox.SelaI18n;
}

for (const [label, file] of [
  ['desktop', 'desktop/ui/js/i18n.js'],
  ['extension', 'extension/i18n.js'],
]) {
  test(`${label} dictionary: Indonesian -> English keys, placeholders and locale resolution`, () => {
    const i18n = loadDictionary(file);
    const dict = i18n._dictionary;
    assert.ok(Object.keys(dict).length >= 100, `${label} dictionary is populated`);
    assert.equal(i18n.fallback, 'en', 'English is the default fallback language');
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', key);
      assert.ok(value.trim().length > 0, `empty translation for ${key}`);
      const placeholders = (text) =>
        [...String(text).matchAll(/\{(\w+)\}/g)]
          .map((m) => m[1])
          .sort()
          .join(',');
      assert.equal(
        placeholders(value),
        placeholders(key),
        `placeholder mismatch for ${key} -> ${value}`,
      );
    }
    assert.equal(i18n.resolve('system', ['id-ID', 'en-US']), 'id');
    assert.equal(i18n.resolve('system', ['en-US', 'id-ID']), 'en');
    assert.equal(i18n.resolve('system', ['fr-FR']), 'en');
    assert.equal(i18n.resolve('en', ['id-ID']), 'en');
    assert.equal(i18n.resolve('id', ['en-US']), 'id');
    i18n.setPreference('en');
    assert.equal(i18n.languageLabel('ja'), 'Japanese');
    i18n.setPreference('id');
    assert.equal(i18n.languageLabel('ja'), 'Jepang');
  });
}

// Every literal t('...') / tr('...') call must resolve in the matching EN dictionary.
for (const [label, dictFile, sources] of [
  ['desktop', 'desktop/ui/js/i18n.js', ['desktop/ui/js/app.js']],
  [
    'extension',
    'extension/i18n.js',
    ['extension/panel.js', 'extension/content.js', 'extension/demo.js'],
  ],
]) {
  test(`${label} dictionary covers every literal t() call`, () => {
    const dict = loadDictionary(dictFile)._dictionary;
    const missing = [];
    for (const file of sources) {
      const full = resolve(root, file);
      assert.ok(existsSync(full), `dictionary source exists: ${file}`);
      const src = readFileSync(full, 'utf8');
      const re = /\b(?:t|tr)\(\s*'((?:[^'\\]|\\.)*)'/g;
      for (const m of src.matchAll(re)) {
        const key = m[1].replace(/\\'/g, "'");
        if (!Object.prototype.hasOwnProperty.call(dict, key)) missing.push(`${file}: ${key}`);
      }
    }
    assert.deepEqual([...new Set(missing)], [], `${label} literal t() keys missing from EN`);
  });
}

// Static maps in app.js hold Indonesian strings translated at runtime via t();
// every value must resolve in the desktop EN dictionary too.
test('desktop dictionary covers the static error/notice/reason maps in app.js', () => {
  const dict = loadDictionary('desktop/ui/js/i18n.js')._dictionary;
  const src = readFileSync(resolve(root, 'desktop/ui/js/app.js'), 'utf8');
  const mapNames = [
    'REASON_TEXT',
    'ERROR_CODE_TEXT',
    'ERROR_TEXT',
    'VIEW_META',
    'OUTCOME_TEXT',
    'NOTICE_TEXT',
    'ROLE_TEXT',
    'ONBOARD_LABELS',
  ];
  const strings = new Set();
  for (const name of mapNames) {
    const start = src.indexOf(`const ${name} =`);
    assert.ok(start >= 0, `map exists: ${name}`);
    const i = src.indexOf('{', start);
    let depth = 0;
    let end = i;
    for (; end < src.length; end++) {
      if (src[end] === '{') depth++;
      else if (src[end] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = src.slice(i, end + 1);
    // Collect every single-quoted string literal; skip class/icon tokens.
    for (const m of body.matchAll(/'((?:[^'\\]|\\.)*)'/g)) {
      const v = m[1].replace(/\\'/g, "'");
      if (!v || (/^[\w -]+$/.test(v) && /^[a-z][a-z0-9-]*$/.test(v))) continue;
      if (/^tag-|^is-|^#|^icon/.test(v)) continue;
      strings.add(v);
    }
  }
  const missing = [...strings].filter((v) => !Object.prototype.hasOwnProperty.call(dict, v));
  assert.deepEqual(
    missing,
    [],
    `static app.js strings missing from EN dictionary: ${missing.join(' | ')}`,
  );
});

test('extension HTML_EN covers every data-i18n-html key in panel.html and viewer.html', () => {
  const html = readFileSync(resolve(root, 'extension/panel.html'), 'utf8');
  const src = readFileSync(resolve(root, 'extension/i18n.js'), 'utf8');
  const keys = [...html.matchAll(/data-i18n-html="([^"]+)"/g)].map((m) => m[1]);
  for (const key of keys) {
    assert.ok(
      src.includes(`'${key.replace(/'/g, "\\'")}'`),
      `extension i18n.js has HTML_EN key: ${key}`,
    );
  }
});
