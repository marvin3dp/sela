import { preferences, HOSTS, TARGETS, room, langLabel, uiLanguage } from './shared.js';
import { platformOf, roomName, PLATFORMS } from './shared.js';
import { Session, checkBridge } from './session.js';
import { examples, LENGTH, PERIOD } from './demo.js';
import './captions.js';
import { flag } from './flags.js';
import { createFollower } from './feed.js';
import { autoHide, watchEdges } from './scroll.js';
import { icon, animateIcon, pulse } from './motion.js';

const $ = (id) => document.getElementById(id);
const I18n = globalThis.SelaI18n || null;
const t = (key, vars) => (I18n ? I18n.t(key, vars) : key);
const preview = document.body.hasAttribute('data-preview');
const api = preview ? null : globalThis.chrome;
const panel = $('panel');
const dark = matchMedia('(prefers-color-scheme: dark)');
const initial = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const errors = {
  ROOM: 'Buka siaran TikTok LIVE, Twitch, atau YouTube LIVE, lalu klik ikon Sela di tab itu.',
  CHANNEL: 'Aktifkan suara host atau komentar untuk memulai.',
  LEFT: 'Sesi berhenti saat Anda meninggalkan siaran. Klik ikon Sela di tab LIVE untuk memulai lagi.',
  BRIDGE:
    'Penghubung belum tersambung. Jalankan aplikasi Sela Desktop di komputer ini, tekan Jalankan penghubung, lalu cek koneksi.',
  BUSY: 'Sela sedang dipakai di jendela lain. Hentikan sesi itu dahulu.',
  AUDIO:
    'Audio tidak dapat diambil. Putar suara LIVE, hentikan tangkapan tab lain, lalu klik lagi ikon Sela. Anda juga bisa menonaktifkan suara host.',
  PERMISSION: 'Chrome belum memberi akses ke tab ini. Klik ikon Sela di tab LIVE, lalu coba lagi.',
  AUTH: 'Akses Gemini ditolak. Periksa kunci di tab Kunci aplikasi Sela Desktop dan izin proyek di Google AI Studio.',
  MODEL: 'Model Gemini tidak tersedia untuk proyek ini. Cek akses model di Google AI Studio.',
  CONFIG:
    'Gemini menolak konfigurasi. Periksa kunci dan akses model. Coba bahasa Otomatis tanpa istilah khusus.',
  FORMAT: 'Sebagian hasil tidak dapat diverifikasi. Teks asli ditampilkan.',
  QUOTA:
    'Batas pemakaian Gemini tercapai. Tunggu sebentar atau periksa kuota dan tagihan di AI Studio.',
  BALANCE: 'Saldo atau kuota akun Gemini habis. Isi ulang saldo atau periksa tagihan di AI Studio.',
  NO_LANG: 'Bahasa host belum diketahui. Pilih bahasa host terlebih dahulu.',
  NETWORK: 'Gemini tidak dapat dijangkau. Periksa koneksi internet Anda.',
  PROTOCOL: 'Versi panel dan penghubung mungkin berbeda. Gunakan keduanya dari ZIP yang sama.',
  RECONNECT: 'Menyambungkan kembali suara host…',
  STT_DROP: 'Satu klip suara dilewati.',
  TIMEOUT: 'Sesi belum siap. Cek internet dan penghubung, lalu coba lagi.',
};
const notices = {
  LATE: 'Dilewati saat ramai',
  FORMAT: 'Hasil belum terverifikasi',
  QUOTA: 'Kuota tercapai',
  NETWORK: 'Koneksi terputus',
};
let prefs = preferences(),
  mode = 'idle',
  channel = '',
  started = 0,
  clock = 0,
  total = 0,
  lastVoice = 0,
  lastSignal = 0;
let lastNoticeCode = '',
  lastNoticeSoft = false,
  lastNoticeDetail = '';
applyUiLanguage();
let demoTime = 0,
  demoStart = 0,
  demoPlaying = false,
  demoStep = -1,
  demoTarget = 'id',
  demoFrame = 0,
  demoTick = -1,
  demoSent = [],
  demoUserSeq = 0;
let hostLog = [],
  chatFound = false,
  videoFound = false,
  pending = '',
  detectedHost = '',
  detectedSource = 'unknown';
const posts = new Map();
// Pictures stay in this panel. The Session never forwards them to the bridge.
const authorPhotos = new Map(),
  authorCards = new Map();
const session = preview ? null : new Session({ emit: receive });
const seconds = (ms) =>
  `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const part = (cls, tag = 'div') => {
  const node = document.createElement(tag);
  node.className = cls;
  return node;
};
function notice(code, soft = false, detail = '') {
  lastNoticeCode = code || '';
  lastNoticeSoft = soft;
  lastNoticeDetail = detail;
  $('notice').hidden = !code;
  $('notice').classList.toggle('info', soft);
  $('notice').textContent = code ? t(errors[code] || 'Sesi terputus. Coba lagi.') : detail || '';
}
function setTheme() {
  // Keep the preview reversible. Saving still goes through the normal preferences path.
  const theme = $('settings').open ? $('theme').value : prefs.theme;
  document.documentElement.dataset.theme =
    theme === 'auto' ? (dark.matches ? 'dark' : 'light') : theme;
  icon(document.querySelector('.themeIcon'), theme, 'flip');
}
function prefsUI() {
  setTheme();
  $('liveCC').setAttribute('aria-pressed', String(prefs.overlay));
  $('liveCC').title = t(
    prefs.overlay ? 'Sembunyikan subtitle di video' : 'Tampilkan subtitle di video',
  );
  $('host').value = prefs.host;
  $('target').value = prefs.target;
  flag($('hostFlag'), prefs.host);
  flag($('targetFlag'), prefs.target);
  $('audio').checked = prefs.audio;
  $('chat').checked = prefs.chat;
  // Sources only change between sessions: Session.setView ignores audio/chat.
  $('audio').disabled = $('chat').disabled = mode !== 'idle';
  $('host').disabled = !prefs.audio || mode !== 'idle';
  $('mainAction').disabled = mode === 'idle' && !prefs.chat && !prefs.audio;
  const disclosureKey = prefs.audio
    ? prefs.chat
      ? 'Saat dimulai, audio tab dan teks komentar diproses Google Gemini. Biaya API dapat berlaku.'
      : 'Saat dimulai, audio tab diproses Google Gemini. Biaya API dapat berlaku.'
    : 'Saat dimulai, teks komentar diproses Google Gemini. Biaya API dapat berlaku.';
  $('disclosure').textContent = prefs.audio || prefs.chat ? t(disclosureKey) : t(errors.CHANNEL);
  $('originalButton').setAttribute('aria-checked', String(prefs.original));
  panel.classList.toggle('withOriginal', prefs.original);
  panel.dataset.size = prefs.size;
  if (preview) previewUpdate();
}
function applyUiLanguage() {
  if (!I18n) return;
  I18n.setPreference(prefs.uiLang);
  if (!I18n.ready()) I18n.capture(document);
  I18n.apply();
}
function save(next) {
  const prevUi = prefs.uiLang;
  prefs = preferences({ ...prefs, ...next });
  if (prefs.uiLang !== prevUi) {
    applyUiLanguage();
    refreshLanguageUi();
  }
  prefsUI();
  // Vocabulary is in memory only; do not persist the names a listener enters.
  if (!preview) {
    const { terms: _terms, ...settings } = prefs;
    api.storage.local.set({ settings }).catch(() => {});
    session.setView(prefs);
  }
}
async function inspect() {
  if (preview || mode !== 'idle') return;
  const tabs = await api.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  const name = room(tabs[0]?.url);
  // Room ids are prefixed by platform: @user (TikTok), twitch:login, youtube:id.
  const platform = PLATFORMS[platformOf(name)]?.label || '';
  $('tabHint').textContent = name
    ? `${platform}  ·  ${roomName(name)}`
    : t('Buka siaran TikTok LIVE, Twitch, atau YouTube LIVE, lalu klik ikon Sela.');
}
function route() {
  const demo = mode === 'demo';
  const livePick = !preview && mode === 'running';
  const manual = detectedSource === 'manual' && detectedHost;
  const auto = prefs.host === 'auto' || !prefs.audio;
  const resolved = demo ? 'ja' : manual ? detectedHost : auto ? detectedHost || 'auto' : prefs.host;
  const output = demo ? demoTarget : prefs.target;
  flag($('liveHostFlag'), resolved);
  flag($('liveTargetFlag'), output);
  const hostName = resolved === 'auto' ? t('Otomatis') : langLabel(resolved, prefs.uiLang);
  $('liveHost').textContent = demo ? langLabel('ja', prefs.uiLang) : hostName;
  $('liveCommentLang').title = manual
    ? t('Bahasa komentar dikunci ke {lang} (klik untuk ganti)', { lang: hostName })
    : resolved !== 'auto' && detectedSource !== 'pref'
      ? t('Terdeteksi otomatis: {lang} (klik untuk ganti)', { lang: hostName })
      : t('Bahasa komentar host (otomatis)');
  $('liveCommentLang').hidden = !livePick;
  $('liveHostCaret').toggleAttribute('hidden', !livePick);
  if (livePick) $('liveCommentLang').value = manual ? detectedHost : 'auto';
  $('liveTarget').textContent = langLabel(output, prefs.uiLang);
  $('demoTarget').hidden = !demo;
  $('demoCaret').toggleAttribute('hidden', !demo);
  $('demoTarget').value = demoTarget;
  $('hostCard').hidden = !demo && !prefs.audio;
  $('liveCC').hidden = demo || !prefs.audio;
  $('comments').hidden = !demo && !prefs.chat;
  $('onlyAudio').hidden = demo || prefs.chat;
  $('hostText').lang = output;
}
function change(next) {
  mode = next;
  const active = next !== 'idle',
    demo = mode === 'demo',
    starting = next === 'starting';
  panel.dataset.mode = mode;
  panel.classList.toggle('active', active);
  $('idle').hidden = $('tryDemo').hidden = active;
  $('live').hidden = $('originalButton').hidden = $('mode').hidden = !active;
  $('mode').dataset.mode = mode;
  // When already running, keep the elapsed clock instead of resetting to 00:00.
  $('mode').textContent = demo
    ? t('Demo')
    : starting
      ? t('Menyiapkan')
      : active && mode === 'running' && started
        ? seconds(Date.now() - started)
        : '00:00';
  $('mainAction').disabled = false;
  icon($('mainAction'), active ? 'stop' : 'play');
  $('mainAction').querySelector('span').textContent = demo
    ? t('Akhiri demo')
    : starting
      ? t('Batal')
      : active
        ? t('Berhenti')
        : t('Mulai terjemahan');
  if (active) route();
  prefsUI();
  if (!active) inspect();
}

const follower = createFollower($('feed'), $('messages'), $('scrollToggle'), $('jump'));
watchEdges($('feed'), $('messages'), $('empty'));
watchEdges($('voiceScroll'), $('hostBody'), $('partial'));
watchEdges($('idle'), $('setupBody'));
for (const view of document.querySelectorAll('.quietRail')) autoHide(view);
// Names often start with decoration ("💫 Anima 💕"). The fallback keeps the
// first real letter or digit, never a symbol or an emoji.
function initialOf(name) {
  const letters = name.replace(/^[^\p{L}\p{N}]+/u, '');
  const pick = letters || name;
  return initial.segment(pick).containing(0)?.segment.toUpperCase() || '·';
}
function paintPic(pic, name) {
  const photo = authorPhotos.get(name);
  pic.replaceChildren();
  pic.toggleAttribute('data-photo', Boolean(photo));
  if (!photo) {
    pic.textContent = initialOf(name);
    return;
  }
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  const fallback = () => {
    if (pic.firstElementChild !== img) return; // a newer paintPic replaced this image
    img.remove();
    pic.removeAttribute('data-photo');
    pic.textContent = initialOf(name);
  };
  img.addEventListener('error', fallback, { once: true });
  img.addEventListener(
    'load',
    () => {
      if (img.naturalWidth < 2) fallback();
    },
    { once: true },
  );
  img.src = photo;
  pic.append(img);
}
function addRows(rows) {
  const before = total;
  for (const row of rows) {
    if (posts.has(row.id)) continue;
    total++;
    const card = part('post pending', 'article'),
      pic = part('pic', 'span'),
      body = part('grow'),
      author = part('author', 'bdi'),
      translated = part('translation', 'p'),
      original = part('original force', 'p');
    const name = row.author || t('Penonton');
    pic.dataset.color = String((name.codePointAt(0) + name.length) % 6);
    if (row.avatar) authorPhotos.set(name, row.avatar);
    paintPic(pic, name);
    pic.setAttribute('aria-hidden', 'true');
    author.textContent = name;
    translated.textContent = t('Menerjemahkan…');
    translated.dir = original.dir = 'auto';
    original.textContent = row.text;
    body.append(author, translated, original);
    card.append(pic, body);
    $('messages').append(card);
    posts.set(row.id, { card, translated, original, name });
    if (!authorCards.has(name)) authorCards.set(name, new Set());
    authorCards.get(name).add(card);
    if (posts.size > 100) {
      const oldest = posts.keys().next().value;
      const gone = posts.get(oldest);
      gone.card.remove();
      posts.delete(oldest);
      const set = authorCards.get(gone.name);
      if (set) {
        set.delete(gone.card);
        if (!set.size) authorCards.delete(gone.name);
      }
    }
    if (row.translation) updateChat({ id: row.id, text: row.translation });
  }
  $('total').textContent = total;
  if (total > before) pulse($('total'));
  $('empty').hidden = total > 0;
  follower.added(total - before);
}
function updateChat({ id, text, reason }) {
  const post = posts.get(id);
  if (!post) return;
  const { card, translated, original } = post;
  card.className = text ? 'post' : 'post untranslated';
  const fallbackKey = reason ? notices[reason] || 'Teks asli' : 'Teks asli';
  post.untranslatedKey = text ? null : fallbackKey;
  translated.textContent = text || t(fallbackKey);
  translated.lang = text ? (mode === 'demo' ? demoTarget : prefs.target) : uiLanguage(prefs.uiLang);
  original.classList.toggle('force', !text);
  original.hidden = text === original.textContent;
  follower.refresh();
}
function renderHost() {
  const last = hostLog.at(-1);
  const latest = hostLog.findLast((e) => e.translation || e.reason) || last;
  const translation = latest?.translation || '',
    source = latest?.text || '';
  if ($('hostText').textContent !== translation || $('hostOriginal').textContent !== source) {
    $('hostText').textContent = translation;
    $('hostOriginal').textContent = source;
    $('voiceScroll').scrollTop = 0;
    if (translation) pulse($('hostText'), 'ink');
  }
  $('hostOriginal').hidden = latest?.text === latest?.translation;
  $('hostOriginal').classList.toggle('force', !latest?.translation);
  $('hostStatus').hidden = !!latest?.translation;
  $('hostStatus').textContent = latest
    ? latest.reason
      ? t(notices[latest.reason] || 'Teks asli')
      : t('Menerjemahkan…')
    : t('Menunggu suara…');
  $('partial').hidden = !pending || !prefs.original;
  $('partial').textContent = pending ? t('Sementara · {text}', { text: pending }) : '';
}
function history() {
  $('historyList').replaceChildren();
  for (const h of hostLog.toReversed()) {
    const el = document.createElement('li');
    el.dir = 'auto';
    el.textContent =
      h.translation || (h.reason ? t(notices[h.reason] || 'Teks asli') : t('Menerjemahkan…'));
    if (h.translation !== h.text) {
      const p = part('original', 'p');
      p.dir = 'auto';
      p.textContent = h.text;
      el.append(p);
    }
    $('historyList').append(el);
  }
  if (!hostLog.length) $('historyList').textContent = t('Belum ada ucapan di sesi ini.');
}
function clearSession() {
  clearInterval(clock);
  cancelAnimationFrame(demoFrame);
  demoTick = -1;
  if ($('history').open) $('history').close();
  $('historyList').replaceChildren();
  posts.forEach((post) => post.card.remove());
  posts.clear();
  authorPhotos.clear();
  authorCards.clear();
  total = 0;
  hostLog = [];
  channel = '';
  pending = '';
  detectedHost = '';
  detectedSource = 'unknown';
  lastVoice = lastSignal = started = 0;
  $('total').textContent = '0';
  $('empty').hidden = false;
  $('empty').textContent = t('Menunggu komentar baru…');
  $('partial').textContent = '';
  videoFound = chatFound = false;
  demoStep = -1;
  demoTime = 0;
  demoPlaying = false;
  demoSent = [];
  follower.reset();
  renderHost();
  level(0);
  notice('');
}
const bars = [2, 4, 8, 5, 9, 3, 7, 4, 6, 3, 1].map((n) => {
  const i = document.createElement('i');
  i.dataset.scale = n;
  $('meter').append(i);
  return i;
});
function level(peak) {
  if (peak > 0.001) lastSignal = Date.now();
  const size = Math.min(1, Math.sqrt(peak * 6));
  for (let n = 0; n < bars.length; n++) {
    const height = 3 + size * (Number(bars[n].dataset.scale) + 3 * Math.sin(n + Date.now() / 130));
    bars[n].style.height = Math.max(2, height) + 'px';
  }
}
function receive(e) {
  switch (e.type) {
    case 'starting':
      channel = e.name;
      change('starting');
      break;
    case 'running':
      started = lastSignal = Date.now();
      change('running');
      $('mode').title = channel;
      clock = setInterval(() => {
        $('mode').textContent = seconds(Date.now() - started);
        if (!hostLog.length && !$('hostCard').hidden) {
          $('hostStatus').textContent =
            Date.now() - lastSignal > 8000
              ? t('Belum ada audio. Cek pemutar dan volume LIVE.')
              : !videoFound
                ? t('Pemutar belum ditemukan. Teks akan muncul di sini.')
                : t('Menunggu suara…');
        }
        if (!total)
          $('empty').textContent = chatFound
            ? t('Menunggu komentar baru…')
            : t('Buka kolom komentar LIVE. Jika sudah terbuka, tunggu pesan baru.');
        if (Date.now() - lastVoice > 6000 && pending) {
          pending = '';
          renderHost();
        }
      }, 1000);
      break;
    case 'room':
      videoFound = e.video;
      chatFound = e.chat;
      break;
    case 'hostLang':
      detectedHost = e.lang || '';
      detectedSource = e.source || 'unknown';
      if (mode === 'running') route();
      break;
    case 'level':
      level(e.peak);
      break;
    case 'warning': {
      const soft = e.code === 'RECONNECT' || e.code === 'STT_DROP';
      notice(e.code === 'RECOVERED' ? '' : e.code, soft);
      break;
    }
    case 'rows':
      addRows(e.rows);
      break;
    case 'avatars':
      // Late pictures upgrade the row already on screen, in place.
      for (const item of e.items || []) {
        if (!item?.author || !item.avatar) continue;
        authorPhotos.set(item.author, item.avatar);
        for (const card of authorCards.get(item.author) || [])
          paintPic(card.querySelector('.pic'), item.author);
      }
      break;
    case 'interim':
      pending = e.text;
      lastVoice = Date.now();
      renderHost();
      break;
    case 'host':
      pending = '';
      hostLog.push({ id: e.id, text: e.text });
      if (hostLog.length > 30) hostLog.shift();
      renderHost();
      break;
    case 'result': {
      if (e.id.startsWith('c')) updateChat(e);
      else {
        const row = hostLog.find((h) => h.id === e.id);
        if (row) {
          row.translation = e.text;
          row.reason = e.reason;
          renderHost();
        }
        if ($('history').open) history();
      }
      break;
    }
    case 'ended':
      clearSession();
      change('idle');
      notice(e.code, e.code === 'LEFT');
      break;
  }
}
function renderDemo(force = false) {
  // A single playhead drives text, meter, script and seek. While playing, only
  // the subtitle animation needs frame precision, not the rest of the panel.
  const tick = Math.floor(demoTime / 100);
  if (force || demoTick !== tick || !demoPlaying) {
    const { step, hosts, comments } = examples(demoTime, demoTarget);
    const merged = demoSent.length
      ? [
          ...comments,
          ...demoSent.map((r) => ({
            id: r.id,
            author: r.author,
            text: r.text,
            translation: demoTarget === 'en' ? r.enText : r.idText,
          })),
        ]
      : comments;
    if (merged.length < total || step < demoStep) {
      follower.reset();
      posts.forEach((p) => p.card.remove());
      posts.clear();
      total = 0;
    }
    if (force || step !== demoStep) {
      demoStep = step;
      hostLog = hosts;
      renderHost();
      if ($('history').open) history();
    }
    if (merged.length !== total) addRows(merged);
    if (force) merged.forEach((row) => updateChat({ id: row.id, text: row.translation }));
    level(demoPlaying ? 0.07 + Math.sin(demoTime / 210) * 0.055 : 0);
    demoTick = tick;
  }
  if (preview) previewUpdate();
}
function demoTickFrame() {
  if (!demoPlaying) return;
  demoTime = Math.min(LENGTH, performance.now() - demoStart);
  if (demoTime >= LENGTH) {
    demoPlaying = false;
    // Natural end returns to idle so the packed preview shows its finished
    // screen and the extension stops the demo clock.
    cancelAnimationFrame(demoFrame);
    if (clock) clearInterval(clock);
    clock = null;
    change('idle');
    return;
  }
  renderDemo();
  if (preview && demoPlaying) demoFrame = requestAnimationFrame(demoTickFrame);
}
function seekDemo(ms) {
  demoTime = Math.max(0, Math.min(LENGTH, ms));
  demoStart = performance.now() - demoTime;
  if (demoTime >= LENGTH) demoPlaying = false;
  renderDemo();
}
function playDemo(value) {
  cancelAnimationFrame(demoFrame);
  if (value && demoTime >= LENGTH) seekDemo(0);
  demoPlaying = value;
  demoStart = performance.now() - demoTime;
  renderDemo();
  if (preview && value) demoFrame = requestAnimationFrame(demoTickFrame);
}
function startDemo() {
  clearSession();
  demoTarget = prefs.target === 'en' ? 'en' : 'id';
  change('demo');
  playDemo(true);
  if (!preview) clock = setInterval(demoTickFrame, 120);
}
function stop() {
  if (mode === 'demo') {
    clearSession();
    change('idle');
  } else session?.stop();
}

// The preview uses a fictional sentence, never text from a captured session.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let sampleFrame = 0,
  resumeAfterSettings = false;
function draft() {
  return {
    original: $('showOriginal').checked,
    overlay: $('overlay').checked,
    motion: document.querySelector('input[name=motion]:checked')?.value || 'word',
    pace: $('pace').value,
    size: $('size').value,
    position: $('position').value,
    theme: $('theme').value,
    uiLang: $('uiLang').value,
    terms: $('terms').value,
  };
}
function sample() {
  cancelAnimationFrame(sampleFrame);
  if (!$('settings').open) return;
  const cue = draft(),
    box = $('sampleStage'),
    text = $('sampleText');
  $('appearance').hidden = !cue.overlay;
  $('reducedHint').hidden = !reduce.matches;
  $('pace').disabled = cue.motion === 'instant' || reduce.matches;
  if (!cue.overlay || !box.clientWidth) return;
  text.style.bottom = (SelaCaptions.offset(480, cue.position) / 480) * box.clientHeight + 'px';
  const scene = SelaCaptions.prepare(
    text,
    { ...cue, text: t('Sampai jumpa lagi!'), lang: I18n ? I18n.effective() : 'id' },
    { width: box.clientWidth, height: Math.max(155, box.clientHeight), sample: true },
  );
  const start = performance.now();
  function paint() {
    const time = Math.min(scene.ready + 1, performance.now() - start);
    scene.paint(time);
    if (time < scene.ready) sampleFrame = requestAnimationFrame(paint);
  }
  paint();
}
function showSheet(id) {
  $(id).showModal();
  $(id + 'Content').scrollTop = 0;
}
function settings() {
  // Pause a running demo (preview or extension) while Settings is open, and
  // resume from the same playhead when it closes.
  resumeAfterSettings = demoPlaying;
  if (resumeAfterSettings) playDemo(false);
  $('showOriginal').checked = prefs.original;
  $('overlay').checked = prefs.overlay;
  document.querySelector(`input[name=motion][value="${prefs.motion}"]`).checked = true;
  for (const key of ['size', 'theme', 'pace', 'position']) $(key).value = prefs[key];
  $('uiLang').value = prefs.uiLang;
  $('terms').value = prefs.terms.join(', ');
  $('settingsHint').hidden = mode === 'idle' || preview;
  $('vocabulary').hidden = preview;
  $('vocabulary').open = false;
  showSheet('settings');
  sample();
  document.fonts.load('650 18px "Sela Lora"').then(sample, () => {});
}
function previewUpdate() {
  const { overlay, size, motion, pace, position } = prefs;
  // Dispatch only the example cue and visual preferences to the player.
  document.dispatchEvent(
    new CustomEvent('sela:demo', {
      detail: {
        time: demoTime,
        length: LENGTH,
        playing: demoPlaying,
        at: demoTime - Math.max(0, demoStep) * PERIOD,
        period: PERIOD,
        caption: hostLog.at(-1)?.translation || '',
        lang: demoTarget,
        overlay,
        size,
        motion,
        pace,
        position,
        mode,
      },
    }),
  );
}
function populateLanguageOptions() {
  const host = $('host'),
    target = $('target'),
    live = $('liveCommentLang'),
    demo = $('demoTarget');
  const hostVal = prefs.host || 'auto',
    targetVal = prefs.target || 'id';
  host.replaceChildren();
  for (const key of Object.keys(HOSTS))
    host.add(new Option(key === 'auto' ? t('Otomatis') : langLabel(key, prefs.uiLang), key));
  host.value = hostVal;
  target.replaceChildren();
  for (const key of Object.keys(TARGETS)) target.add(new Option(langLabel(key, prefs.uiLang), key));
  target.value = targetVal;
  const liveVal = live.value || 'auto';
  live.replaceChildren();
  live.add(new Option(t('Otomatis (Ikuti Host)'), 'auto'));
  for (const key of Object.keys(TARGETS)) live.add(new Option(langLabel(key, prefs.uiLang), key));
  live.value = liveVal;
  const demoVal = demo.value || demoTarget;
  demo.replaceChildren();
  demo.add(new Option(langLabel('id', prefs.uiLang), 'id'));
  demo.add(new Option(langLabel('en', prefs.uiLang), 'en'));
  demo.value = demoVal;
}
function refreshLanguageUi() {
  populateLanguageOptions();
  route();
  change(mode);
  if (lastNoticeCode) notice(lastNoticeCode, lastNoticeSoft, lastNoticeDetail);
  renderHost();
  follower.relabel?.();
  if ($('history').open) history();
  for (const post of posts.values()) {
    if (post.card.classList.contains('pending')) post.translated.textContent = t('Menerjemahkan…');
    else if (post.card.classList.contains('untranslated'))
      post.translated.textContent = post.untranslatedKey ? t(post.untranslatedKey) : t('Teks asli');
  }
  if (!total)
    $('empty').textContent = chatFound
      ? t('Menunggu komentar baru…')
      : t('Buka kolom komentar LIVE. Jika sudah terbuka, tunggu pesan baru.');
  if (!preview && api?.action?.setTitle)
    api.action.setTitle({ title: t('Buka Sela untuk LIVE') }).catch?.(() => {});
  if (preview) previewUpdate();
}
function wire() {
  populateLanguageOptions();
  $('host').onchange = () => save({ host: $('host').value });
  $('target').onchange = () => save({ target: $('target').value });
  $('liveCommentLang').onchange = () => {
    if (preview || mode !== 'running') return;
    const v = $('liveCommentLang').value;
    session.setCommentLang(v === 'auto' ? '' : v);
  };
  for (const id of ['audio', 'chat']) $(id).onchange = () => save({ [id]: $(id).checked });
  $('mainAction').onclick = async () => {
    if (mode !== 'idle') return stop();
    if (preview) return startDemo();
    clearSession();
    change('starting');
    await session.start(prefs);
  };
  $('originalButton').onclick = () => {
    save({ original: !prefs.original });
    renderHost();
    follower.refresh();
  };
  $('demoTarget').onchange = () => {
    demoTarget = $('demoTarget').value;
    route();
    renderDemo(true);
  };
  $('liveCC').onclick = () => save({ overlay: !prefs.overlay });
  $('settingsButton').onclick = settings;
  $('settings').addEventListener('close', () => {
    cancelAnimationFrame(sampleFrame);
    // Cancel restores the saved interface language (a previewed draft is
    // only applied by Save).
    if (I18n) I18n.setPreference(prefs.uiLang);
    setTheme();
    if (resumeAfterSettings && mode === 'demo') playDemo(true);
    resumeAfterSettings = false;
  });
  $('theme').onchange = setTheme;
  $('vocabulary').ontoggle = () => {
    if ($('vocabulary').open) $('terms').scrollIntoView({ block: 'nearest' });
  };
  $('replaySample').onclick = () => {
    animateIcon($('replaySample'), 'spin');
    sample();
  };
  $('appearance').addEventListener('change', sample);
  $('overlay').onchange = sample;
  new ResizeObserver(sample).observe($('sampleStage'));
  reduce.addEventListener('change', sample);
  dark.addEventListener('change', setTheme);
  const uiLangSelect = $('uiLang');
  if (uiLangSelect) {
    // Preview the draft interface language in the sample without persisting
    // it: the dictionary preference tracks the select until Save/Cancel.
    uiLangSelect.addEventListener('change', () => {
      if (I18n) I18n.setPreference(uiLangSelect.value);
      sample();
    });
  }
  $('saveSettings').onclick = (e) => {
    e.preventDefault();
    save(draft());
    renderHost();
    follower.refresh();
    $('settings').close();
  };
  $('historyButton').onclick = () => {
    history();
    showSheet('history');
  };
  $('helpButton').onclick = $('how').onclick = () => showSheet('help');
  document.querySelectorAll('dialog').forEach((d) => {
    watchEdges(d.querySelector('.sheetBody'), d.querySelector('.sheetInner'));
    d.querySelectorAll('.close').forEach((button) => (button.onclick = () => d.close()));
    d.addEventListener('click', (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        d.close();
    });
  });
  $('tryDemo').onclick = startDemo;
  $('checkButton').onclick = async () => {
    if (preview) return;
    $('checkButton').disabled = true;
    $('bridgeText').textContent = t('Memeriksa…');
    const ok = await checkBridge();
    $('bridgeText').textContent = ok ? t('Penghubung siap') : t('Belum terhubung');
    $('bridgeDot').className = 'dot ' + (ok ? 'ok' : 'warn');
    $('checkButton').disabled = false;
    if (mode === 'idle') notice(ok ? '' : 'BRIDGE');
  };
  if (!preview) {
    api.runtime.onMessage.addListener((e) => {
      if (e.type === 'invoked') inspect();
    });
    api.tabs.onActivated.addListener(inspect);
    api.tabs.onUpdated.addListener((_, change) => {
      if (change.url || change.status === 'complete') inspect();
    });
    addEventListener('pagehide', stop);
    addEventListener('beforeunload', stop);
  } else {
    document.addEventListener('sela:control', (e) => {
      const { action, value } = e.detail;
      if (action === 'play') playDemo(!demoPlaying);
      if (action === 'seek') seekDemo(value);
      if (action === 'overlay') save({ overlay: !prefs.overlay });
      if (action === 'restart') {
        if (mode === 'demo') {
          demoSent = [];
          seekDemo(0);
          playDemo(true);
        } else startDemo();
      }
      if (action === 'comment' && value?.text) {
        if (mode !== 'demo') startDemo();
        const row = {
          id: 'u' + ++demoUserSeq,
          author: t('Anda'),
          text: value.text,
          idText: value.idText || value.text,
          enText: value.enText || value.text,
        };
        demoSent.push(row);
        addRows([
          {
            id: row.id,
            author: row.author,
            text: row.text,
            translation: demoTarget === 'en' ? row.enText : row.idText,
          },
        ]);
      }
    });
  }
}
async function boot() {
  if (!preview)
    prefs = preferences((await api.storage.local.get('settings').catch(() => ({}))).settings);
  applyUiLanguage();
  follower.relabel?.();
  if (!preview && api?.action?.setTitle)
    api.action.setTitle({ title: t('Buka Sela untuk LIVE') }).catch?.(() => {});
  wire();
  prefsUI();
  clearSession();
  if (preview) startDemo();
  else change('idle');
  // Tests and callers wait for this marker: the first storage read and the
  // language options are only ready after the async boot() finishes.
  document.documentElement.dataset.ready = '1';
}
boot();
