// Exhaustive checks for extension/shared.js: locale resolution, language
// labels, metadata tables, preference normalisation, vocabulary, comment
// clamping and script/Latin language detection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOSTS,
  TARGETS,
  LOCAL_URL,
  uiLanguage,
  langLabel,
  preferences,
  clampComment,
  detectLanguage,
} from '../shared.js';

const CODES = [
  'id',
  'en',
  'zh',
  'ja',
  'ko',
  'th',
  'vi',
  'ms',
  'fil',
  'ar',
  'es',
  'fr',
  'de',
  'pt',
  'hi',
  'it',
  'ru',
  'tr',
  'km',
  'my',
];

test('language metadata tables cover 20 targets and auto host', () => {
  assert.deepEqual(Object.keys(TARGETS).sort(), [...CODES].sort());
  assert.deepEqual(Object.keys(HOSTS).sort(), ['auto', ...CODES].sort());
  assert.deepEqual(HOSTS.auto, { label: 'Otomatis', locale: '' });
  for (const code of CODES) {
    assert.equal(TARGETS[code].locale.length > 1, true, code);
    assert.equal(typeof TARGETS[code].label, 'string', code);
    assert.equal(typeof TARGETS[code].name, 'string', code);
    assert.deepEqual(HOSTS[code], TARGETS[code]);
  }
  assert.equal(LOCAL_URL, 'ws://127.0.0.1:43127/sela');
});

test('uiLanguage resolves explicit preferences and system locales', () => {
  assert.equal(uiLanguage('id', ['en-US']), 'id');
  assert.equal(uiLanguage('en', ['id-ID']), 'en');
  for (const list of [['id'], ['id-ID'], ['id-ID', 'en-US'], ['in'], ['in-ID'], ['ID-id']])
    assert.equal(uiLanguage('system', list), 'id', JSON.stringify(list));
  for (const list of [['en'], ['en-US'], ['en_GB'], ['fr-FR'], ['fr-FR', 'en-US'], ['de']])
    assert.equal(uiLanguage('system', list), 'en', JSON.stringify(list));
  assert.equal(uiLanguage('system', []), 'en', 'empty list falls back to en');
  assert.equal(uiLanguage('system', ['fr-FR', 'id-ID']), 'id', 'first supported locale wins');
  assert.equal(uiLanguage('system', [null, undefined, 'en']), 'en');
  assert.equal(uiLanguage('bogus', ['id-ID']), 'id', 'unknown pref behaves like system');
});

test('langLabel localizes known codes, auto and unknown codes', () => {
  assert.equal(langLabel('auto', 'id'), 'Otomatis');
  assert.equal(langLabel('auto', 'en'), 'Auto');
  assert.equal(langLabel('', 'id'), 'Otomatis');
  assert.equal(langLabel(undefined, 'en'), 'Auto');
  assert.equal(langLabel('ja', 'id'), 'Jepang');
  assert.equal(langLabel('ja', 'en'), 'Japanese');
  assert.equal(langLabel('id', 'en'), 'Indonesian');
  assert.equal(langLabel('id', 'id'), 'Indonesia');
  assert.equal(langLabel('xx', 'en'), 'xx', 'unknown code passes through');
  assert.equal(langLabel('xx', 'id'), 'xx');
});

test('preferences defaults every field and rejects invalid values', () => {
  const defaults = preferences();
  assert.deepEqual(defaults, {
    host: 'auto',
    target: 'id',
    audio: true,
    chat: true,
    original: true,
    overlay: true,
    size: 'medium',
    motion: 'word',
    pace: 'normal',
    position: 'auto',
    theme: 'auto',
    uiLang: 'system',
    terms: [],
  });
  assert.deepEqual(preferences(null), defaults);
  assert.deepEqual(preferences({}), defaults);
  assert.deepEqual(
    preferences({
      host: 'xx',
      target: 'xx',
      audio: 0,
      chat: '',
      original: 0,
      overlay: 0,
      size: 'huge',
      motion: 'zoom',
      pace: 'warp',
      position: 'top',
      theme: 'neon',
      uiLang: 'fr',
      terms: 42,
    }),
    { ...defaults, audio: true, chat: true, original: true, overlay: true, terms: ['42'] },
    'only strict false disables booleans; invalid enums fall back; numbers stringify into terms',
  );
  const custom = preferences({
    host: 'ja',
    target: 'en',
    audio: false,
    chat: false,
    original: false,
    overlay: false,
    size: 'large',
    motion: 'letter',
    pace: 'fast',
    position: 'high',
    theme: 'dark',
    uiLang: 'en',
    terms: 'Keiko, Shibuya',
  });
  assert.deepEqual(custom, {
    host: 'ja',
    target: 'en',
    audio: false,
    chat: false,
    original: false,
    overlay: false,
    size: 'large',
    motion: 'letter',
    pace: 'fast',
    position: 'high',
    theme: 'dark',
    uiLang: 'en',
    terms: ['Keiko', 'Shibuya'],
  });
  assert.equal(preferences({ host: 'constructor' }).host, 'auto');
  assert.equal(preferences({ target: '__proto__' }).target, 'id');
  assert.equal(preferences({ size: 'small' }).size, 'small');
  assert.equal(preferences({ motion: 'instant' }).motion, 'instant');
  assert.equal(preferences({ pace: 'slow' }).pace, 'slow');
  assert.equal(preferences({ position: 'low' }).position, 'low');
  assert.equal(preferences({ theme: 'light' }).theme, 'light');
  assert.equal(preferences({ uiLang: 'id' }).uiLang, 'id');
});

test('terms vocabulary trims, dedupes, caps at 12 and keeps letters/digits only', () => {
  const many = Array.from({ length: 20 }, (_, i) => `term${i}`).join(', ');
  const p = preferences({ terms: many });
  assert.equal(p.terms.length, 12);
  assert.deepEqual(p.terms.slice(0, 2), ['term0', 'term1']);
  assert.deepEqual(
    preferences({ terms: '  a   b  , A B , , Keiko, 東京, 🏠, x'.split(',') }).terms,
    ['a b', 'A B', 'Keiko', '東京', 'x'],
  );
  assert.deepEqual(preferences({ terms: 'x'.repeat(49) }).terms, [], '48-char limit');
  assert.deepEqual(preferences({ terms: 'x'.repeat(48) }).terms, ['x'.repeat(48)]);
  assert.deepEqual(preferences({ terms: [' Keiko ', 'Keiko', 7, null, 'Es Krim'] }).terms, [
    'Keiko',
    'Es Krim',
  ]);
  const long = Array.from({ length: 12 }, (_, i) => `w${i}`).join(' , ');
  assert.equal(preferences({ terms: long }).terms.length, 12, 'all 12 terms are kept');
  const over = Array.from({ length: 13 }, (_, i) => `t${i}`).join(' , ');
  assert.equal(preferences({ terms: over }).terms.length, 12, 'extra terms are dropped');
  assert.deepEqual(preferences({ terms: '   ,,, ;;  ' }).terms, []);
});

test('clampComment trims whitespace, strips zero-width characters and respects graphemes', () => {
  assert.equal(clampComment('  hello   world  '), 'hello world');
  assert.equal(clampComment('a\u200Bb\uFEFFc'), 'abc');
  assert.equal(clampComment(''), '');
  assert.equal(clampComment(null), '');
  assert.equal(clampComment('x'.repeat(200), 150).length, 150);
  assert.equal(clampComment('x'.repeat(150), 150), 'x'.repeat(150));
  const family = '👨‍👩‍👧‍👦';
  const out = clampComment(family.repeat(151), 150);
  assert.equal(
    Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(out)).length,
    150,
  );
  assert.ok(out.endsWith(family), 'never splits a ZWJ emoji');
  assert.equal(clampComment('abc', 0), '');
});

test('detectLanguage identifies every supported script without guessing neutral text', () => {
  const cases = [
    ['こんにちは、元気ですか', 'ja'],
    ['안녕하세요 반가워요', 'ko'],
    ['今天天气很好，我们出去吧', 'zh'],
    ['สวัสดีครับ ยินดีต้อนรับ', 'th'],
    ['مرحبا كيف حالك اليوم', 'ar'],
    ['नमस्ते आप कैसे हैं', 'hi'],
    ['Привет как дела сегодня', 'ru'],
    ['សួស្តី អ្នកសុខសប្បាយទេ', 'km'],
    ['မင်္ဂလာပါ နေကောင်းလား', 'my'],
  ];
  for (const [text, code] of cases) assert.equal(detectLanguage(text), code, text);
  assert.equal(detectLanguage(''), '');
  assert.equal(detectLanguage('   '), '');
  assert.equal(detectLanguage('ok!'), '', 'fewer than 4 letters is neutral');
  assert.equal(detectLanguage('12345 67890'), '');
  assert.equal(detectLanguage('😀😀😀😀'), '');
  assert.equal(
    detectLanguage('https://example.com/@someone hello'),
    '',
    'handles and URLs are stripped',
  );
  assert.equal(detectLanguage('@user.name'), '');
});

test('detectLanguage scores Latin-script hints and rejects ambiguous mixes', () => {
  const cases = [
    ['không cảm ơn bạn bài hát quá hay', 'vi'],
    ['çok teşekkürler güzel şarkı', 'tr'],
    ['hola muchas gracias por la canción', 'es'],
    ['você não obrigado pela música', 'pt'],
    ['danke schön für das lied', 'de'],
    ['bonjour merci beaucoup pour cette chanson', 'fr'],
    ['ciao grazie molto per questa canzone bella', 'it'],
    ['salamat maganda ang kanta mo sobra', 'fil'],
    ['lagunya bagus banget aku suka', 'id'],
    ['lagu ini sangat sedap awak', 'ms'],
    ['thank you so much the song is great', 'en'],
  ];
  for (const [text, code] of cases) assert.equal(detectLanguage(text), code, text);
  assert.equal(detectLanguage('the and untuk'), '', 'a tie between two languages is not guessed');
  assert.equal(
    detectLanguage('lorem ipsum dolor sit amet consectetur'),
    '',
    'plain neutral Latin is not guessed',
  );
});
