/* Sela extension — local interface translations (Indonesian source -> English). */
(function () {
  'use strict';

  const SUPPORTED = ['system', 'id', 'en'];
  const EN = {
    /* panel chrome */
    'Sela · Penerjemah LIVE': 'Sela · LIVE Translator',
    'Sela · Demo penerjemah LIVE': 'Sela · LIVE Translator Demo',
    'Panel Sela': 'Sela panel',
    Terjemahan: 'Translation',
    'Cara memasang dan memakai Sela': 'How to install and use Sela',
    Bantuan: 'Help',
    Pengaturan: 'Settings',
    'Pengaturan subtitle dan panel': 'Subtitle and panel settings',
    'Bahasa dan sumber terjemahan': 'Language and translation sources',
    'Terjemahkan LIVE': 'Translate LIVE',
    'Buka siaran LIVE di tab ini.': 'Open a LIVE broadcast in this tab.',
    'Buka siaran TikTok LIVE, Twitch, atau YouTube LIVE di tab ini.':
      'Open a TikTok LIVE, Twitch, or YouTube LIVE broadcast in this tab.',
    'Bahasa host': 'Host language',
    'Bahasa tujuan': 'Target language',
    'Bahasa komentar ke host': 'Comment language to host',
    'Bahasa tujuan demo': 'Demo target language',
    'Sumber terjemahan': 'Translation sources',
    'Suara host': 'Host audio',
    'Audio tab, bukan mikrofon': 'Tab audio, not microphone',
    Komentar: 'Comments',
    'Deteksi bahasa tiap pesan': 'Detect each message language',
    'Penghubung Sela': 'Sela bridge',
    'Cek koneksi': 'Check connection',
    'Cara menyiapkan penghubung': 'How to set up the bridge',
    'Saat dimulai, audio tab dan teks komentar diproses Google Gemini. Biaya API dapat berlaku.':
      'Once started, tab audio and comment text are processed by Google Gemini. API charges may apply.',
    'Saat dimulai, audio tab diproses Google Gemini. Biaya API dapat berlaku.':
      'Once started, tab audio is processed by Google Gemini. API charges may apply.',
    'Saat dimulai, teks komentar diproses Google Gemini. Biaya API dapat berlaku.':
      'Once started, comment text is processed by Google Gemini. API charges may apply.',
    'Atur bahasa komentar ke host': 'Set comment language to host',
    'Subtitle di video': 'Subtitles on video',
    'Tampilkan subtitle di video': 'Show subtitles on video',
    'Sembunyikan subtitle di video': 'Hide subtitles on video',
    'Riwayat ucapan sesi ini': 'Speech history from this session',
    'Riwayat ucapan': 'Speech history',
    'Ucapan host': 'Host speech',
    'Menunggu suara…': 'Waiting for audio…',
    'Terjemahan komentar': 'Comment translations',
    'Jeda gulir otomatis': 'Pause auto-scroll',
    'Lanjutkan gulir otomatis': 'Resume auto-scroll',
    'Daftar komentar': 'Comment list',
    'Menunggu komentar baru…': 'Waiting for new comments…',
    'Komentar dinonaktifkan. Anda bisa membuka riwayat ucapan dari ikon jam.':
      'Comments are disabled. You can open speech history from the clock icon.',
    'Teks asli': 'Original text',
    'Tampilkan teks asli beserta terjemahan': 'Show original text alongside translation',
    'Mulai terjemahan': 'Start translation',
    'Coba demo tanpa API': 'Try the demo without an API',
    Demo: 'Demo',
    'Akhiri demo': 'End demo',
    Batal: 'Cancel',
    Berhenti: 'Stop',
    Menyiapkan: 'Preparing',
    Tutup: 'Close',
    'Tutup tanpa menyimpan': 'Close without saving',

    /* settings dialog */
    'Pilihan subtitle dan panel': 'Subtitle and panel options',
    'Bahasa antarmuka': 'Interface language',
    'Pilih bahasa tampilan Sela.': 'Choose the Sela display language.',
    'Ikuti sistem': 'Follow system',
    'Bahasa Indonesia': 'Bahasa Indonesia',
    English: 'English',
    'Contoh subtitle dengan font Lora': 'Sample subtitle in Lora font',
    'Putar ulang contoh': 'Replay sample',
    'Cara tampil': 'Display style',
    'Per kata': 'By word',
    'Per huruf': 'By letter',
    Langsung: 'Instant',
    Tempo: 'Pace',
    Santai: 'Relaxed',
    Normal: 'Normal',
    Cepat: 'Fast',
    Ukuran: 'Size',
    Kecil: 'Small',
    Sedang: 'Medium',
    Besar: 'Large',
    Posisi: 'Position',
    Rendah: 'Low',
    Auto: 'Auto',
    Tinggi: 'High',
    'Gerakan dikurangi di perangkat ini. Subtitle tampil langsung.':
      'Reduced motion is enabled on this device. Subtitles appear instantly.',
    'Teks asli di panel': 'Original text in panel',
    'Tema panel': 'Panel theme',
    Sistem: 'System',
    Terang: 'Light',
    Gelap: 'Dark',
    'Nama dan istilah khusus': 'Names and special terms',
    'Misalnya: Aoi, Shibuya, akustik': 'For example: Aoi, Shibuya, acoustic',
    'Petunjuk pengenalan suara, dipisah koma. Maksimal 12 istilah. Dikirim ke Gemini saat sesi suara berikutnya.':
      'Speech recognition hints, separated by commas. Up to 12 terms. Sent to Gemini in the next voice session.',
    'Hentikan sesi untuk mengganti bahasa atau sumber.':
      'Stop the session to change the language or sources.',
    Simpan: 'Save',
    'Maksimal 30 ucapan terakhir. Dihapus saat sesi berakhir.':
      'Up to the last 30 utterances. Cleared when the session ends.',
    'Daftar ucapan terakhir': 'Recent speech list',
    'Belum ada ucapan di sesi ini.': 'No speech in this session yet.',
    Mengerti: 'Got it',

    /* help dialog */
    'Cara memasang Sela': 'How to install Sela',
    'Petunjuk instalasi': 'Installation guide',
    'Pasang extension Sela.': 'Install the Sela extension.',
    'Di Chrome desktop 116+, buka': 'In Chrome desktop 116+, open',
    'Pasang Sela Desktop.': 'Install Sela Desktop.',
    'Unduh dan pasang aplikasi': 'Download and install the',
    'untuk Linux, Windows, atau macOS (Apple Silicon & Intel). Buat kunci di':
      'app for Linux, Windows, or macOS (Apple Silicon & Intel). Create a key at',
    'bila belum punya — jangan kirim kuncinya lewat chat.':
      'if you do not have one — never send your key in chat.',
    'Google AI Studio': 'Google AI Studio',
    'Jalankan penghubung dari aplikasi.': 'Start the bridge from the app.',
    'Buka Sela Desktop, tempel kunci Gemini di langkah pertama (atau tab':
      'Open Sela Desktop, paste your Gemini key in the first step (or the',
    '), lalu tekan': 'tab), then press',
    'Jalankan penghubung': 'Start bridge',
    '. Biarkan aplikasi tetap terbuka; jendela boleh diperkecil ke tray.':
      '. Keep the app running; its window can be minimized to the tray.',
    'Buka satu siaran LIVE.': 'Open one LIVE broadcast.',
    'Pilih siaran dengan alamat': 'Choose a broadcast at',
    '. Tampilkan komentar, aktifkan suara, klik ikon Sela lalu':
      '. Show comments, turn on sound, click the Sela icon, then',
    'Gunakan hanya untuk siaran yang boleh Anda proses. Google menerima data yang dipilih sesuai paket API. Audio mencakup seluruh tab, termasuk musik dan tamu. AI dapat salah menerjemahkan.':
      'Use only for broadcasts you are allowed to process. Google receives the data you select under your API plan. Audio covers the whole tab, including music and guests. AI can mistranslate.',
    Kunci: 'Keys',
    'Sela Desktop': 'Sela Desktop',
    Sela: 'Sela',
    Lora: 'Lora',
    Indonesia: 'Indonesian',
    Inggris: 'English',
    Otomatis: 'Auto',
    'Otomatis (Ikuti Host)': 'Auto (Follow host)',

    /* panel dynamic */
    'Sesi terputus. Coba lagi.': 'Session disconnected. Try again.',
    'Buka siaran TikTok LIVE, Twitch, atau YouTube LIVE, lalu klik ikon Sela di tab itu.':
      'Open a TikTok LIVE, Twitch, or YouTube LIVE broadcast, then click the Sela icon in that tab.',
    'Buka siaran TikTok LIVE, Twitch, atau YouTube LIVE, lalu klik ikon Sela.':
      'Open a TikTok LIVE, Twitch, or YouTube LIVE broadcast, then click the Sela icon.',
    'Buka siaran LIVE di TikTok, Twitch, atau YouTube dengan extension Sela aktif & caption host akan muncul di sini.':
      'Open a LIVE room on TikTok, Twitch, or YouTube with the Sela extension active & host captions will appear here.',
    'Buka kolom komentar LIVE. Jika sudah terbuka, tunggu pesan baru.':
      'Open the LIVE comment column. If it is already open, wait for new messages.',
    'Buka Sela untuk LIVE': 'Open Sela for LIVE',
    'Aktifkan suara host atau komentar untuk memulai.': 'Enable host audio or comments to start.',
    'Sesi berhenti saat Anda meninggalkan siaran. Klik ikon Sela di tab LIVE untuk memulai lagi.':
      'The session stopped when you left the broadcast. Click the Sela icon in the LIVE tab to start again.',
    'Penghubung belum tersambung. Jalankan aplikasi Sela Desktop di komputer ini, tekan Jalankan penghubung, lalu cek koneksi.':
      'The bridge is not connected. Run the Sela Desktop app on this computer, press Start bridge, then check the connection.',
    'Sela sedang dipakai di jendela lain. Hentikan sesi itu dahulu.':
      'Sela is being used in another window. Stop that session first.',
    'Audio tidak dapat diambil. Putar suara LIVE, hentikan tangkapan tab lain, lalu klik lagi ikon Sela. Anda juga bisa menonaktifkan suara host.':
      'Audio could not be captured. Play LIVE sound, stop capture in other tabs, then click the Sela icon again. You can also turn off host audio.',
    'Chrome belum memberi akses ke tab ini. Klik ikon Sela di tab LIVE, lalu coba lagi.':
      'Chrome has not granted access to this tab. Click the Sela icon in the LIVE tab, then try again.',
    'Akses Gemini ditolak. Periksa kunci di tab Kunci aplikasi Sela Desktop dan izin proyek di Google AI Studio.':
      'Gemini access was denied. Check the key in Sela Desktop’s Keys tab and project permissions in Google AI Studio.',
    'Model Gemini tidak tersedia untuk proyek ini. Cek akses model di Google AI Studio.':
      'The Gemini model is not available for this project. Check model access in Google AI Studio.',
    'Gemini menolak konfigurasi. Periksa kunci dan akses model. Coba bahasa Otomatis tanpa istilah khusus.':
      'Gemini rejected the configuration. Check the key and model access. Try Auto language without custom terms.',
    'Sebagian hasil tidak dapat diverifikasi. Teks asli ditampilkan.':
      'Some output could not be verified. The original text is shown.',
    'Batas pemakaian Gemini tercapai. Tunggu sebentar atau periksa kuota dan tagihan di AI Studio.':
      'The Gemini usage limit was reached. Wait a moment or check quota and billing in AI Studio.',
    'Saldo atau kuota akun Gemini habis. Isi ulang saldo atau periksa tagihan di AI Studio.':
      'The Gemini account balance or quota is exhausted. Top up or check billing in AI Studio.',
    'Bahasa host belum diketahui. Pilih bahasa host terlebih dahulu.':
      'The host language is not known yet. Choose the host language first.',
    'Gemini tidak dapat dijangkau. Periksa koneksi internet Anda.':
      'Gemini could not be reached. Check your internet connection.',
    'Versi panel dan penghubung mungkin berbeda. Gunakan keduanya dari ZIP yang sama.':
      'The panel and bridge versions may differ. Use both from the same ZIP.',
    'Menyambungkan kembali suara host…': 'Reconnecting host audio…',
    'Satu klip suara dilewati.': 'One audio clip was skipped.',
    'Sesi belum siap. Cek internet dan penghubung, lalu coba lagi.':
      'The session is not ready. Check the internet and bridge, then try again.',
    'Dilewati saat ramai': 'Skipped while busy',
    'Hasil belum terverifikasi': 'Output not verified yet',
    'Kuota tercapai': 'Quota reached',
    'Koneksi terputus': 'Connection lost',
    'Menerjemahkan…': 'Translating…',
    'Menyusun terjemahan…': 'Composing translation…',
    Menerjemahkan: 'Translating',
    'Sementara · {text}': 'Interim · {text}',
    'Pemutar belum ditemukan. Teks akan muncul di sini.':
      'Player not found yet. Text will appear here.',
    'Belum ada audio. Cek pemutar dan volume LIVE.':
      'No audio yet. Check the player and LIVE volume.',
    'Memeriksa…': 'Checking…',
    'Penghubung siap': 'Bridge ready',
    'Belum terhubung': 'Not connected',
    Anda: 'You',
    Penonton: 'Viewer',
    Draft: 'Draft',
    'Contoh subtitle': 'Sample subtitle',
    'Sampai jumpa lagi!': 'See you again!',
    'Menerjemahkan komentar…': 'Translating comment…',
    'Kembalikan komentar asli{label} · klik kanan untuk ganti bahasa':
      'Restore original comment{label} · right-click to change language',
    'Kembalikan komentar asli{label}': 'Restore original comment{label}',
    'Terjemahan belum berhasil. Coba klik lagi · klik kanan untuk ganti bahasa':
      'Translation failed. Click to try again · right-click to change language',
    'Terjemahkan komentar ke {lang} (klik kanan untuk ganti bahasa)':
      'Translate comment to {lang} (right-click to change language)',
    'Pilih bahasa host untuk menerjemahkan komentar':
      'Choose the host language to translate comments',
    'Pilih bahasa tujuan komentar': 'Choose comment target language',
    'Bahasa komentar': 'Comment language',
    'Terjemahkan komentar ke bahasa host': 'Translate comment to the host language',
    'Bahasa komentar dikunci ke {lang} (klik untuk ganti)':
      'Comment language is locked to {lang} (click to change)',
    'Terdeteksi otomatis: {lang} (klik untuk ganti)': 'Auto-detected: {lang} (click to change)',
    'Bahasa komentar host (otomatis)': 'Host comment language (auto)',

    /* feed scroll */
    '{n} komentar baru': '{n} new comments',
    '1 komentar baru': '1 new comment',
    Lanjut: 'Resume',
    Terbaru: 'Latest',

    /* offline demo viewer */
    'Penerjemah TikTok LIVE': 'TikTok LIVE Translator',
    'Penerjemah LIVE': 'LIVE Translator',
    'Demo interaktif': 'Interactive demo',
    'Panduan instalasi': 'Installation guide',
    'Contoh siaran LIVE, simulasi teks tanpa audio':
      'Sample LIVE broadcast, text simulation without audio',
    'Ilustrasi host bermain gitar akustik dengan mikrofon di sebuah studio musik':
      'Illustration of a host playing acoustic guitar with a microphone in a music studio',
    'Posisi demo': 'Demo position',
    Jeda: 'Pause',
    'Atur gaya subtitle': 'Adjust subtitle style',
    'Subtitle pada video': 'Subtitles on video',
    'Perbesar pemutar': 'Expand player',
    'Perkecil pemutar': 'Shrink player',
    'Sesi akustik di Tokyo': 'Acoustic session in Tokyo',
    'Ulangi demo': 'Replay demo',
    'Putar ulang dari awal': 'Replay from the start',
    'Simulasi kirim komentar LIVE': 'LIVE comment sending simulation',
    'Ketik komentar ke @aoi.music…': 'Type a comment to @aoi.music…',
    'Ketik komentar ke host': 'Type a comment to the host',
    'Terjemahkan komentar ke bahasa host (Jepang)':
      'Translate comment to the host language (Japanese)',
    'Kembalikan draf komentar asli (Jepang)': 'Restore original comment draft (Japanese)',
    'Kirim komentar ke ruang LIVE': 'Send comment to the LIVE room',
    'Kirim komentar': 'Send comment',
    'Simulasi tanpa audio. Teks contoh sudah disiapkan dan tidak menggunakan API.':
      'Simulation without audio. Sample text is prepared and does not use the API.',
    'Demo selesai': 'Demo finished',
    'Untuk menerjemahkan siaran sungguhan, ikuti panduan instalasi Sela.':
      'To translate real broadcasts, follow the Sela installation guide.',
    'Putar ulang': 'Replay',
    Putar: 'Play',
    '{a} dari {b}': '{a} of {b}',
  };

  const HTML_EN = {
    'help.step1':
      'In Chrome desktop 116+, open <code>chrome://extensions</code>. Turn on <strong>Developer mode</strong>, choose <strong>Load unpacked</strong>, then select the <code>extension</code> folder from the Sela ZIP.',
    'help.step2':
      'Download and install the <strong>Sela Desktop</strong> app for Linux, Windows, or macOS (Apple Silicon &amp; Intel). Create a key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a> if you do not have one — never send your key in chat.',
    'help.step3':
      'Open Sela Desktop, paste your Gemini key in the first step (or the <strong>Keys</strong> tab), then press <strong>Start bridge</strong>. Keep the app running; its window can be minimized to the tray.',
    'help.step4':
      'Choose a broadcast on TikTok LIVE (<code>www.tiktok.com/@name/live</code>), Twitch (<code>www.twitch.tv/channel</code>), or YouTube LIVE (<code>www.youtube.com/watch?v=...</code>). Show comments, turn on sound, click the Sela icon, then <strong>Start translation</strong>.',
  };

  const FALLBACK_LANGUAGE = 'en';
  const DICTIONARIES = { en: EN };

  const LANGUAGE_NAMES = {
    id: {
      id: 'Indonesia',
      en: 'Inggris',
      zh: 'Mandarin',
      ja: 'Jepang',
      ko: 'Korea',
      th: 'Thai',
      vi: 'Vietnam',
      ms: 'Melayu',
      fil: 'Filipina',
      ar: 'Arab',
      es: 'Spanyol',
      fr: 'Prancis',
      de: 'Jerman',
      pt: 'Portugis',
      hi: 'Hindi',
      it: 'Italia',
      ru: 'Rusia',
      tr: 'Turki',
      km: 'Khmer',
      my: 'Myanmar',
    },
    en: {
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
    },
  };

  let preference = 'system';
  let captured = false;
  const records = [];
  const htmlRecords = [];

  function normalizeLanguage(value) {
    return SUPPORTED.includes(value) ? value : 'system';
  }

  function resolve(pref, locales) {
    const chosen = normalizeLanguage(pref);
    if (chosen !== 'system') return chosen;
    const list =
      Array.isArray(locales) && locales.length
        ? locales
        : (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [
            'en',
          ];
    for (const raw of list) {
      const locale = String(raw || '').toLowerCase();
      if (
        locale === 'id' ||
        locale.startsWith('id-') ||
        locale.startsWith('id_') ||
        locale === 'in' ||
        locale.startsWith('in-')
      )
        return 'id';
      if (locale === 'en' || locale.startsWith('en-') || locale.startsWith('en_')) return 'en';
    }
    return 'en';
  }

  function interpolate(template, vars) {
    if (!vars) return template;
    return String(template).replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  }

  function effective() {
    return resolve(preference);
  }

  function translationFor(key) {
    if (effective() === 'id') return key;
    const dictionary = DICTIONARIES[effective()];
    if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key];
    if (Object.prototype.hasOwnProperty.call(EN, key)) return EN[key];
    return key;
  }

  function translateRaw(raw) {
    const lead = (raw.match(/^\s*/) || [''])[0];
    const trail = (raw.match(/\s*$/) || [''])[0];
    const core = raw.slice(lead.length, raw.length - trail.length).replace(/\s+/g, ' ');
    // Never rewrite the DOM's original whitespace for the id dictionary or when
    // a string has no English entry: only a real translation replaces the core.
    if (effective() === 'id') return raw;
    const has = Object.prototype.hasOwnProperty.call(EN, core);
    if (!has) return raw;
    return lead + translationFor(core) + trail;
  }

  function t(key, vars) {
    return interpolate(translationFor(key), vars);
  }

  function languageLabel(code) {
    if (code === 'auto') return t('Otomatis');
    const table = LANGUAGE_NAMES[effective()] || LANGUAGE_NAMES.id;
    return table[code] || code || t('Otomatis');
  }

  function locale() {
    return effective() === 'id' ? 'id-ID' : 'en-US';
  }

  function isSkipped(el) {
    if (!el || !el.closest) return true;
    return Boolean(el.closest('script,style,svg,code,kbd,pre,[data-no-i18n]'));
  }

  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

  function capture(root = document) {
    if (captured || !root) return;
    captured = true;

    const htmlNodes = root.querySelectorAll ? root.querySelectorAll('[data-i18n-html]') : [];
    htmlNodes.forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (!key) return;
      htmlRecords.push({ el, key, original: el.innerHTML, last: el.innerHTML });
    });

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (isSkipped(parent)) return NodeFilter.FILTER_REJECT;
        if (parent && parent.tagName === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        if (parent && parent.closest('[data-i18n-html]')) return NodeFilter.FILTER_REJECT;
        // Pure numbers ("0", "18") are dynamic counters, not copy to translate.
        if (/^[\d\s.,:%+\-–—/]+$/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      records.push({ node, original: node.nodeValue, last: node.nodeValue });
    }

    if (root.querySelectorAll) {
      root.querySelectorAll('*').forEach((el) => {
        if (isSkipped(el)) return;
        if (el.closest('[data-i18n-html]')) return;
        ATTRS.forEach((attr) => {
          if (!el.hasAttribute(attr)) return;
          const value = el.getAttribute(attr);
          if (!value || !value.trim()) return;
          records.push({ el, attr, original: value, last: value });
        });
      });
    }
    apply();
  }

  function apply() {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = effective();
    records.forEach((record) => {
      if (record.node) {
        if (!record.node.isConnected) return;
        if (record.node.nodeValue !== record.last) return;
        const next = translateRaw(record.original);
        if (record.node.nodeValue !== next) record.node.nodeValue = next;
        record.last = next;
      } else {
        if (!record.el || !record.el.isConnected) return;
        if (record.el.getAttribute(record.attr) !== record.last) return;
        const next = translateRaw(record.original);
        if (record.el.getAttribute(record.attr) !== next) record.el.setAttribute(record.attr, next);
        record.last = next;
      }
    });
    htmlRecords.forEach((record) => {
      if (!record.el || !record.el.isConnected) return;
      if (record.el.innerHTML !== record.last) return;
      const next =
        effective() !== 'id' && Object.prototype.hasOwnProperty.call(HTML_EN, record.key)
          ? HTML_EN[record.key]
          : record.original;
      if (record.el.innerHTML !== next) record.el.innerHTML = next;
      record.last = next;
    });
  }

  function setPreference(value) {
    preference = normalizeLanguage(value);
    return effective();
  }

  function ready() {
    return captured;
  }

  function missing() {
    const out = [];
    const seen = new Set();
    records.forEach((record) => {
      // Detached nodes (removed after capture) are no longer in the document
      // and must not keep the missing list dirty.
      const node = record.node || record.el;
      if (node && node.isConnected === false) return;
      const core = record.original.trim().replace(/\s+/g, ' ');
      if (core && !Object.prototype.hasOwnProperty.call(EN, core) && !seen.has(core)) {
        seen.add(core);
        out.push(core);
      }
    });
    // [data-i18n-html] keys live in HTML_EN, not EN; check them too so a
    // missing HTML translation cannot slip past the audit.
    htmlRecords.forEach((record) => {
      if (record.el && record.el.isConnected === false) return;
      if (
        record.key &&
        !Object.prototype.hasOwnProperty.call(HTML_EN, record.key) &&
        !seen.has(record.key)
      ) {
        seen.add(record.key);
        out.push(record.key);
      }
    });
    return out;
  }

  globalThis.SelaI18n = {
    SUPPORTED,
    resolve,
    setPreference,
    effective,
    t,
    languageLabel,
    locale,
    capture,
    apply,
    ready,
    missing,
    translate: translateRaw,
    _dictionary: EN,
    fallback: FALLBACK_LANGUAGE,
  };
})();
