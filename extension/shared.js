// Metadata is shared by the extension and the connector. No credentials here.
const LANGUAGES = {
  id: ['Indonesia', 'Indonesian', 'id-ID'],
  en: ['Inggris', 'English', 'en-US'],
  zh: ['Mandarin', 'Simplified Chinese', 'cmn-Hans-CN'],
  ja: ['Jepang', 'Japanese', 'ja-JP'],
  ko: ['Korea', 'Korean', 'ko-KR'],
  th: ['Thai', 'Thai', 'th-TH'],
  vi: ['Vietnam', 'Vietnamese', 'vi-VN'],
  ms: ['Melayu', 'Malay', 'ms-MY'],
  fil: ['Filipina', 'Filipino', 'fil-PH'],
  ar: ['Arab', 'Arabic', 'ar-EG'],
  es: ['Spanyol', 'Spanish', 'es-419'],
  fr: ['Prancis', 'French', 'fr-FR'],
  de: ['Jerman', 'German', 'de-DE'],
  pt: ['Portugis', 'Portuguese', 'pt-BR'],
  hi: ['Hindi', 'Hindi', 'hi-IN'],
  it: ['Italia', 'Italian', 'it-IT'],
  ru: ['Rusia', 'Russian', 'ru-RU'],
  tr: ['Turki', 'Turkish', 'tr-TR'],
  km: ['Khmer', 'Khmer', 'km-KH'],
  my: ['Myanmar', 'Burmese', 'my-MM'],
};
export const TARGETS = Object.fromEntries(
  Object.entries(LANGUAGES).map(([code, [label, name, locale]]) => [code, { label, name, locale }]),
);
export const HOSTS = { auto: { label: 'Otomatis', locale: '' }, ...TARGETS };
const EN_LABELS = {
  id: 'Indonesian',
  en: 'English',
  zh: 'Mandarin',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
  vi: 'Vietnamese',
  ms: 'Malay',
  fil: 'Filipino',
  ar: 'Arabic',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  hi: 'Hindi',
  it: 'Italian',
  ru: 'Russian',
  tr: 'Turkish',
  km: 'Khmer',
  my: 'Burmese',
};
export function uiLanguage(pref = 'system', locales) {
  if (pref === 'id' || pref === 'en') return pref;
  const list =
    Array.isArray(locales) && locales.length
      ? locales
      : (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [
          'en',
        ];
  for (const raw of list) {
    const loc = String(raw || '').toLowerCase();
    if (
      loc === 'id' ||
      loc.startsWith('id-') ||
      loc.startsWith('id_') ||
      loc === 'in' ||
      loc.startsWith('in-')
    )
      return 'id';
    if (loc === 'en' || loc.startsWith('en-') || loc.startsWith('en_')) return 'en';
  }
  return 'en';
}
export function langLabel(code, pref = 'system') {
  if (!code || code === 'auto') return uiLanguage(pref) === 'id' ? 'Otomatis' : 'Auto';
  const target = TARGETS[code];
  if (!target) return code;
  return uiLanguage(pref) === 'en' ? EN_LABELS[code] || target.label : target.label;
}
export const LOCAL_URL = 'ws://127.0.0.1:43127/sela';

export const PLATFORMS = {
  tiktok: { label: 'TikTok LIVE', short: 'TikTok' },
  twitch: { label: 'Twitch', short: 'Twitch' },
  youtube: { label: 'YouTube LIVE', short: 'YouTube' },
};

// Paths on Twitch that are not channel logins (directory, settings, videos...).
const TWITCH_RESERVED = new Set(
  (
    'directory downloads settings wallet drops videos search login signup logout turbo subscriptions ' +
    'inventory messages friends teams mod popout embed p jobs store prime privacy terms security ' +
    'following dashboard compare clips gifts bits whispers extensions developers partners affiliates ' +
    'community safety press careers status integrations apps user download gift esports primegaming ' +
    'crown browse categories support legal blog password_reset account_recovery channel'
  ).split(' '),
);

export function room(url) {
  try {
    const u = new URL(url);
    if (!u || u.username || u.password) return '';
    const path = decodeURIComponent(u.pathname);
    if (['https://www.tiktok.com', 'https://tiktok.com'].includes(u.origin)) {
      return (
        /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(@[\p{L}\p{N}\p{M}._]{1,64})\/live\/?$/iu.exec(
          path,
        )?.[1] || ''
      );
    }
    if (['https://www.twitch.tv', 'https://twitch.tv'].includes(u.origin)) {
      // Twitch logins are 4-25 chars and never start with an underscore; older
      // legacy accounts may be 2-3 chars, so allow 2-25 with a leading letter/digit.
      const login = /^\/([A-Za-z0-9][A-Za-z0-9_]{1,24})\/?$/.exec(path)?.[1];
      if (!login || TWITCH_RESERVED.has(login.toLowerCase())) return '';
      return 'twitch:' + login.toLowerCase();
    }
    if (['https://youtu.be', 'https://www.youtu.be'].includes(u.origin)) {
      const id = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(path)?.[1];
      return id ? 'youtube:' + id : '';
    }
    if (
      ['https://www.youtube.com', 'https://youtube.com', 'https://m.youtube.com'].includes(u.origin)
    ) {
      for (const kind of ['live', 'shorts']) {
        if (path.startsWith(`/${kind}/`)) {
          const id = new RegExp(`^/${kind}/([A-Za-z0-9_-]{11})/?$`).exec(path)?.[1];
          return id ? 'youtube:' + id : '';
        }
      }
      if (/^\/watch\/?$/.test(path)) {
        const id = (u.searchParams.get('v') || '').replace(/\/+$/, '');
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? 'youtube:' + id : '';
      }
    }
    return '';
  } catch {
    return '';
  }
}

// Which platform a canonical room id belongs to.
export function platformOf(room) {
  const value = String(room || '');
  if (value.startsWith('twitch:')) return 'twitch';
  if (value.startsWith('youtube:')) return 'youtube';
  if (value.startsWith('@')) return 'tiktok';
  return '';
}

// The bare name shown next to the platform label in the panel.
export function roomName(room) {
  const value = String(room || '');
  const i = value.indexOf(':');
  return i >= 0 ? value.slice(i + 1) : value;
}

function vocabulary(raw) {
  // Matches prefs.rs: trimmed/collapsed, <=48 chars, at least one letter/digit,
  // case-sensitive dedupe, cap 12 (arrays are not cut to 900 chars, strings are).
  const words = (
    Array.isArray(raw)
      ? raw
      : String(raw ?? '')
          .slice(0, 900)
          .split(/[,;\n]/)
  )
    .filter((s) => typeof s === 'string')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => s.length <= 48 && /[\p{L}\p{N}]/u.test(s));
  return [...new Set(words)].slice(0, 12);
}
export function preferences(input) {
  const p = input || {};
  return {
    host: typeof p.host === 'string' && Object.hasOwn(HOSTS, p.host) ? p.host : 'auto',
    target: typeof p.target === 'string' && Object.hasOwn(TARGETS, p.target) ? p.target : 'id',
    audio: p.audio !== false,
    chat: p.chat !== false,
    original: p.original !== false,
    overlay: p.overlay !== false,
    size: ['small', 'medium', 'large'].includes(p.size) ? p.size : 'medium',
    motion: ['word', 'letter', 'instant'].includes(p.motion) ? p.motion : 'word',
    pace: ['slow', 'normal', 'fast'].includes(p.pace) ? p.pace : 'normal',
    position: ['low', 'auto', 'high'].includes(p.position) ? p.position : 'auto',
    theme: ['light', 'dark'].includes(p.theme) ? p.theme : 'auto',
    uiLang: ['system', 'id', 'en'].includes(p.uiLang) ? p.uiLang : 'system',
    terms: vocabulary(p.terms),
  };
}

const selaGraphemes =
  typeof Intl?.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
export function clampComment(raw, max = 150) {
  const clean = String(raw ?? '')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const units = selaGraphemes
    ? Array.from(selaGraphemes.segment(clean), (s) => s.segment)
    : Array.from(clean);
  if (units.length <= max) return clean;
  return units.slice(0, max).join('').trim();
}

const LATIN_HINTS = [
  [
    'vi',
    /[ăâđêôơưảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu,
    /(?<![\p{L}\p{N}_])(?:không|cảm|ơn|bài|hát|quá|rất|bạn|được|nhé|ơi)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'tr',
    /[ğışİ]/iu,
    /(?<![\p{L}\p{N}_])(?:çok|teşekkürler|güzel|şarkı|merhaba|değil|için|evet)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'es',
    /[¿¡ñ]/iu,
    /(?<![\p{L}\p{N}_])(?:hola|gracias|qué|esta|está|canción|muy|para|por|buenas)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'pt',
    /[ãõ]/iu,
    /(?<![\p{L}\p{N}_])(?:você|não|obrigado|obrigada|música|muito|linda|bom|isso)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'de',
    /[ß]/iu,
    /(?<![\p{L}\p{N}_])(?:danke|schön|nicht|ich|und|bitte|sehr|lied|guten|abend)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'fr',
    /[œ]/iu,
    /(?<![\p{L}\p{N}_])(?:bonjour|merci|beaucoup|très|cette|chanson|est|pas|vous|bien)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'it',
    null,
    /(?<![\p{L}\p{N}_])(?:ciao|grazie|molto|questa|canzone|bella|sono|tutti|buonasera)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'fil',
    null,
    /(?<![\p{L}\p{N}_])(?:salamat|maganda|kanta|naman|ang|mga|ako|ikaw|po|sobra)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'id',
    null,
    /(?<![\p{L}\p{N}_])(?:aku|saya|kamu|kalian|tidak|banget|terima|kasih|lagu|lagunya|suara|suaramu|bagus|enak|keren|kak|dong|nya|ini|itu|yang|untuk|bisa)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'ms',
    null,
    /(?<![\p{L}\p{N}_])(?:awak|tak|sangat|sedap|lagu|terima|kasih|boleh|macam|bestnya)(?![\p{L}\p{N}_])/iu,
  ],
  [
    'en',
    null,
    /(?<![\p{L}\p{N}_])(?:the|what|this|that|your|you|song|voice|love|thank|thanks|please|really|good|great|night|from|when|where|how|are|is)(?![\p{L}\p{N}_])/iu,
  ],
];

export function detectLanguage(raw) {
  const clean = String(raw ?? '')
    .replace(/@[\p{L}\p{N}_.]+|https?:\/\/\S+/giu, ' ')
    .trim();
  if (!clean) return '';
  if (/[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/u.test(clean)) return 'ja';
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/u.test(clean)) return 'ko';
  if (/\p{Script=Han}/u.test(clean)) return 'zh';
  if (/\p{Script=Thai}/u.test(clean)) return 'th';
  if (/\p{Script=Arabic}/u.test(clean)) return 'ar';
  if (/\p{Script=Devanagari}/u.test(clean)) return 'hi';
  if (/\p{Script=Cyrillic}/u.test(clean)) return 'ru';
  if (/\p{Script=Khmer}/u.test(clean)) return 'km';
  if (/\p{Script=Myanmar}/u.test(clean)) return 'my';
  const letters = clean.match(/\p{L}/gu) || [];
  if (letters.length < 4) return '';
  let best = '',
    bestScore = 0,
    runnerUp = 0;
  for (const [code, chars, words] of LATIN_HINTS) {
    let score = 0;
    if (chars && chars.test(clean)) score += 2.5;
    const hits = clean.match(new RegExp(words.source, 'giu'));
    if (hits) score += hits.length * 1.2;
    if (score > bestScore) {
      runnerUp = bestScore;
      bestScore = score;
      best = code;
    } else if (score > runnerUp) runnerUp = score;
  }
  return bestScore >= 1.2 && bestScore > runnerUp ? best : '';
}
