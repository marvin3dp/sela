/* Sela Signal Desk — Graphite & Ember UI controller (0.0.1). */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const I18n = window.SelaI18n || null;
  const t = (key, vars) => (I18n ? I18n.t(key, vars) : key);
  const TARGET_MAX = { live: 300, default: 500 };
  const ACTIVITY_MS = 3400;
  const MAC_PLATFORM = /mac|iphone|ipad|ipod/i.test(
    String(
      (typeof navigator !== 'undefined' && navigator.platform) ||
        (typeof navigator !== 'undefined' &&
          navigator.userAgentData &&
          navigator.userAgentData.platform) ||
        (typeof navigator !== 'undefined' && navigator.userAgent) ||
        '',
    ),
  );

  const REASON_TEXT = {
    FORMAT: 'Format terjemahan tidak valid',
    QUOTA: 'Kuota sementara penuh',
    BALANCE: 'Saldo atau kuota akun habis',
    AUTH: 'Kunci ditolak',
    CONFIG: 'Konfigurasi ditolak',
    MODEL: 'Model tidak tersedia',
    NETWORK: 'Jaringan terganggu',
    NO_LANG: 'Bahasa host belum diketahui',
    ABORTED: 'Dibatalkan',
    LATE: 'Dilewati saat ramai',
  };
  // Backend error codes are mapped to localized sentences; raw codes never reach a toast.
  const ERROR_CODE_TEXT = {
    HISTORY_TASK: 'Tugas basis data gagal dijalankan. Coba lagi.',
    HISTORY_QUERY: 'Riwayat lokal tidak dapat dibaca. Coba lagi.',
    HISTORY_WRITE: 'Riwayat lokal tidak dapat ditulis. Periksa ruang disk.',
    HISTORY_DIR: 'Folder data lokal tidak dapat dibuat. Periksa izin folder konfigurasi.',
    HISTORY_OPEN: 'Basis data lokal tidak dapat dibuka. Periksa izin folder konfigurasi.',
    HISTORY_SCHEMA: 'Skema basis data lokal tidak dapat diperbarui.',
    HISTORY_VERSION:
      'Basis data sejarah dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi atau cadangkan lalu hapus berkas history.db.',
    HISTORY_VACUUM:
      'Riwayat lokal terhapus, tetapi berkas basis data tidak dapat dipadatkan. Periksa ruang disk.',
    PROVIDER_URL: 'URL dasar provider tidak valid untuk format ini.',
    PROVIDER_BUILTIN_KEYS: 'Kunci provider bawaan ditambah lewat tombol tambah kunci.',
    EXPORT_ENCODE: 'Data tidak dapat dikodekan untuk diekspor. Coba lagi.',
    EXPORT_FORMAT: 'Format ekspor tidak didukung.',
    EXPORT_DIR: 'Folder tujuan ekspor tidak dapat dibuat.',
    EXPORT_WRITE: 'Berkas ekspor tidak dapat ditulis. Periksa ruang disk dan izin folder.',
    SETTINGS_WRITE: 'Berkas pengaturan tidak dapat ditulis. Periksa izin folder konfigurasi.',
    SETTINGS_ENCODE: 'Pengaturan tidak dapat disimpan. Coba lagi.',
    CONFIG_WRITE: 'Berkas konfigurasi tidak dapat ditulis. Periksa izin folder konfigurasi.',
    CONFIG_DIR: 'Folder konfigurasi tidak dapat dibuat. Periksa izin folder konfigurasi.',
    AUTOSTART_ENABLE: 'Mulai otomatis tidak dapat diaktifkan di sistem ini.',
    AUTOSTART_DISABLE: 'Mulai otomatis tidak dapat dinonaktifkan di sistem ini.',
    KEY_STORE_DELETE: 'Kunci tersimpan tidak dapat dihapus dari penyimpanan.',
    KEY_STORE_WRITE:
      'Kunci tidak dapat ditulis ke penyimpanan lokal. Periksa izin folder konfigurasi.',
    KEY_DARI_ENV:
      'Kunci ini berasal dari variabel environment dan tidak dapat dihapus dari aplikasi.',
    KEY_LIMIT: 'Batas 64 kunci tercapai. Hapus kunci lain sebelum menambah yang baru.',
    NOT_FOUND: 'Kunci sudah tidak ada. Muat ulang lalu coba lagi.',
    UNKNOWN_ACTION: 'Aksi jendela tidak dikenal.',
  };
  const ERROR_CODE_KEYS = Object.keys(ERROR_CODE_TEXT).sort((a, b) => b.length - a.length);
  const ERROR_TEXT = {
    AUTH: [
      'Kunci ditolak',
      'Kunci API ditolak oleh provider. Periksa kembali kunci Anda di halaman Provider.',
    ],
    CONFIG: [
      'Konfigurasi ditolak',
      'Permintaan sesi ditolak layanan. Periksa pengaturan bahasa dan coba lagi.',
    ],
    MODEL: ['Model tidak tersedia', 'Model tidak tersedia untuk kunci atau provider ini.'],
    QUOTA: [
      'Batas permintaan penuh',
      'Kuota atau rate limit provider tercapai. Sela menunggu lalu mencoba lagi otomatis.',
    ],
    BALANCE: [
      'Saldo atau kuota akun habis',
      'Isi ulang saldo atau periksa paket/billing di dashboard provider, lalu jalankan lagi.',
    ],
    PROTOCOL: ['Protokol tidak dikenal', 'Pesan dari extension tidak sesuai format yang didukung.'],
    BUSY: ['Sesi lain aktif', 'Sudah ada sesi LIVE yang memakai penghubung ini.'],
    NETWORK: [
      'Koneksi terputus',
      'Sela kehilangan koneksi ke layanan provider dan sedang menyambung ulang.',
    ],
    NO_KEY: ['Belum ada kunci', 'Tambahkan kunci API provider terlebih dahulu.'],
    PORT_IN_USE: [
      'Port 43127 dipakai',
      'Port 43127 sudah dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.',
    ],
    KEY_LIMIT: ['Batas kunci tercapai', 'Maksimal 64 kunci dapat aktif bersamaan.'],
  };
  const VIEW_META = {
    live: ['Siaran langsung', 'Live', 'Live'],
    onboarding: ['Signal Desk', 'Mulai', 'Mulai'],
    keys: ['Ruang kerja', 'Provider', 'Provider'],
    models: ['Ruang kerja', 'Model', 'Model'],
    metrics: ['Ruang kerja', 'Metrik', 'Metrik'],
    data: ['Ruang kerja', 'Data', 'Arsip'],
    settings: ['Ruang kerja', 'Preferensi', 'Pengaturan'],
  };
  const ROLE_TEXT = { translate: 'Terjemahan', compose: 'Compose', stt: 'Speech-to-Text' };
  const FORMAT_LOGO = {
    google: 'b-google',
    openai: 'b-openai',
    anthropic: 'b-anthropic',
    deepseek: 'b-deepseek',
    deepgram: 'b-deepgram',
  };
  const AI_FORMAT_BASE = {
    openai: 'https://api.openai.com/v1',
    anthropic: 'https://api.anthropic.com/v1',
    google: 'https://generativelanguage.googleapis.com/v1beta',
    deepseek: 'https://api.deepseek.com',
  };
  const STT_FORMAT_BASE = {
    google:
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
    openai: 'https://api.openai.com/v1',
    deepseek: 'https://api.deepseek.com/v1',
    deepgram: 'https://api.deepgram.com',
  };
  const STT_FORMAT_MODEL = {
    google: 'models/gemini-transcribe-live-1',
    openai: 'gpt-transcribe',
    deepseek: 'deepseek-asr',
    deepgram: 'nova-3',
  };
  const AI_FORMAT_MODEL = {
    openai: 'gpt-6.2-sol',
    anthropic: 'claude-sonnet-5-6',
    google: 'gemini-3.5-flash-lite',
    deepseek: 'deepseek-flash',
  };
  const DATA_PAGE_SIZES = [10, 25, 50];
  // Icon articulations keyed by Lucide symbol (same vocabulary as the
  // extension's motion.js).
  const ICON_KINDS = {
    'i-sliders': 'gear',
    'i-brain-cog': 'gear',
    'i-refresh': 'clock',
    'i-alert': 'wiggle',
    'i-x': 'scissor',
    'i-chevron-down': 'chevron',
    'i-arrow-right': 'nudge',
    'i-external': 'nudge',
    'i-chevron': 'chevron',
    'i-chevron-left': 'chevron',
    'i-chevron-right': 'chevron',
    'i-chevrons-left': 'chevron',
    'i-chevrons-right': 'chevron',
    'i-search': 'tap',
    'i-plus': 'pop',
    'i-trash': 'tap',
    'i-copy': 'pop',
    'i-download': 'pop',
    'i-key': 'tap',
    'i-database': 'tap',
    'i-shield': 'pop',
    'i-eye': 'tap',
    'i-eye-off': 'tap',
    'i-play': 'swap',
    'i-stop': 'swap',
    'i-moon': 'flip',
    'i-sun': 'flip',
    'i-zoom-in': 'pop',
    'i-zoom-out': 'pop',
    'i-rotate-ccw': 'clock',
    'i-ellipsis-vertical': 'tap',
  };
  const OUTCOME_TEXT = {
    QUOTA: ['Kuota', 'tag-warn'],
    AUTH: ['Gagal', 'tag-danger'],
    NETWORK: ['Jaringan', 'tag-danger'],
    MODEL: ['Model', 'tag-danger'],
    CONFIG: ['Konfigurasi', 'tag-danger'],
    FORMAT: ['Format', 'tag-danger'],
    ABORTED: ['Dibatalkan', 'tag-muted'],
  };
  const NOTICE_TEXT = {
    TRAY_GAGAL: [
      'Ikon tray tidak tersedia',
      'Sela tetap berjalan, tetapi menu tray tidak dapat dibuat di sistem ini.',
    ],
    AUTOSTART_SYNC_GAGAL: [
      'Mulai otomatis tidak tersinkron',
      'Pengaturan mulai otomatis tidak dapat diterapkan ke sistem.',
    ],
  };
  const emptyData = () => ({
    tab: 'history',
    search: '',
    filter: 'all',
    page: 1,
    pageSize: 10,
    items: [],
    total: 0,
    exporting: false,
    seq: 0,
  });

  const state = {
    status: null,
    view: 'live',
    running: false,
    starting: false,
    keys: [],
    providers: [],
    aiModels: [],
    sttModels: [],
    providerModal: { mode: 'key', id: null, role: 'ai' },
    onboardingStep: 'pick',
    providerDetail: null,
    providerModels: null,
    modelAddOpen: false,
    modelAddProvider: null,
    modelRemoveOpen: false,
    modelRemoveTarget: null,
    lastFocusBeforeModel: null,
    routerFullscreen: false,
    latencyFullscreen: false,
    zoom: { router: 1, latency: 1 },
    modelsTab: 'ai',
    onboardingSkipped: false,
    metricsPage: {
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      search: '',
      role: 'all',
      status: 'all',
      totals: {
        calls: 0,
        ok: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        sttCalls: 0,
        sttOk: 0,
        sttErrors: 0,
        sttAvgMs: 0,
        sttAudioMs: 0,
      },
      seq: 0,
      live: [],
      hits: {},
      latencyPercentiles: { p50Ms: 0, p75Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, samples: 0 },
      latency_p50_ms: 0,
    },
    keySource: 'none',
    envKeys: 0,
    settings: {
      theme: 'auto',
      motion: 'full',
      notifications: true,
      autostart: false,
      minimize_to_tray: true,
      onboarding_done: false,
      sidebar_open: true,
      ui_language: 'system',
    },
    session: {
      active: false,
      host: 'auto',
      target: 'id',
      audio: false,
      chat: false,
      startedAt: null,
      segment: 0,
    },
    caption: {
      id: null,
      original: '',
      interim: '',
      translated: '',
      reason: null,
      pending: false,
      segment: 0,
    },
    comments: [],
    metrics: { requests: 0, quota: 0, latency_p50_ms: 0, queued: 0, dropped: 0 },
    warning: null,
    error: null,
    pulseAt: 0,
    lastHeroTitle: '',
    paletteOpen: false,
    paletteIndex: 0,
    paletteQuery: '',
    paletteItems: [],
    palettePrevFocus: null,
    lastFocusBeforeModal: null,
    extension: { state: 'checking', browsers: [] },
    data: emptyData(),
    dataClearOpen: false,
    exportMenuOpen: false,
    liveMenuOpen: false,
    extSheetOpen: false,
    providerMenu: null,
    providerRemoveOpen: false,
    providerRemoveTarget: null,
    modelProbing: {},
  };

  const tauri = window.__TAURI__ || null;
  let engine = null;
  let activityTimer = 0;
  let submittingKeys = false;
  let removingKey = false;
  let modelMoving = false;
  let providerSubmitting = false;
  let appliedUiLang = '';
  let previewSegmentActive = false;
  let extSeq = 0;
  let settingsSeq = 0;

  const motionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const themeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  // Below 1000px the rail becomes an overlay drawer: no persisted state, starts closed.
  const narrowQuery = window.matchMedia ? window.matchMedia('(max-width: 1000px)') : null;
  let railDrawer = false;

  function errText(err) {
    if (!err) return '';
    if (typeof err === 'string') return err;
    return err.message || err.code || String(err);
  }
  // Localized message for an error returned by a desktop command.
  function apiErrorText(err, fallbackKey) {
    const code = errText(err);
    for (const key of ERROR_CODE_KEYS) {
      if (code.includes(key)) return t(ERROR_CODE_TEXT[key]);
    }
    if (code.includes('SERVER_'))
      return t('Server lokal tidak dapat dibuka di port 43127. Coba lagi beberapa saat.');
    return t(fallbackKey);
  }
  async function invoke(cmd, args = {}) {
    if (!tauri || !tauri.core || typeof tauri.core.invoke !== 'function')
      throw new Error('TAURI_UNAVAILABLE');
    return tauri.core.invoke(cmd, args);
  }
  async function listen(event, handler) {
    if (!tauri || !tauri.event || typeof tauri.event.listen !== 'function') return () => {};
    return tauri.event.listen(event, (e) => handler(e.payload));
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function icon(name, cls = '') {
    return `<svg class="icon ${cls}"><use href="#i-${name}"/></svg>`;
  }
  function shortcutParts(hint) {
    if (!hint || typeof hint !== 'object') return null;
    if (Array.isArray(hint.parts)) return hint.parts.map(String);
    const parts = [];
    if (hint.mod) parts.push('mod');
    if (hint.alt) parts.push('alt');
    if (hint.shift) parts.push('shift');
    const key =
      hint.key ||
      (typeof hint.mod === 'string' ? hint.mod : null) ||
      (typeof hint.alt === 'string' ? hint.alt : null);
    if (key) parts.push(String(key));
    return parts;
  }
  function shortcutKeycapIcon(name) {
    return `<kbd class="keycap-icon"><svg class="icon cmd-icon" aria-hidden="true"><use href="#i-${name}"/></svg></kbd>`;
  }
  function shortcutKeycapWord(word) {
    return `<kbd class="keycap-word">${escapeHtml(word)}</kbd>`;
  }
  function shortcutKeycaps(hint, cls = '') {
    const parts = shortcutParts(hint);
    if (!parts || !parts.length) return '';
    // v1.4.9 design: Command/Option icons on every platform (no Ctrl badge).
    const html = parts
      .map((part) => {
        if (part === 'mod') return shortcutKeycapIcon('command');
        if (part === 'alt') return shortcutKeycapIcon('option');
        if (part === 'shift') return shortcutKeycapWord('Shift');
        return `<kbd>${escapeHtml(part)}</kbd>`;
      })
      .join('');
    return `<span class="keycaps ${cls}">${html}</span>`;
  }
  function shortcutText(hint) {
    if (!hint || typeof hint !== 'object') return typeof hint === 'string' ? hint : '';
    const parts = shortcutParts(hint);
    if (!parts) return '';
    return parts
      .map((part) => {
        if (part === 'mod') return '⌘';
        if (part === 'alt') return '⌥';
        if (part === 'shift') return 'Shift+';
        return String(part);
      })
      .join('');
  }
  function renderShortcutHints() {
    const root = document.documentElement;
    root.dataset.platform = MAC_PLATFORM ? 'mac' : 'other';
    const search = $('#search-shortcut');
    if (search) search.innerHTML = shortcutKeycaps({ mod: 'K' }, 'cmd-keys');
    const toggle = $('#toggle-shortcut');
    if (toggle) toggle.innerHTML = shortcutKeycaps({ alt: true, shift: true, key: 'S' });
    const paletteBtn = $('#btn-palette');
    if (paletteBtn)
      paletteBtn.title = `${t('Buka daftar perintah')} · ${shortcutText({ mod: 'K' })}`;
  }
  function motionReduced() {
    return state.settings.motion === 'reduced' || Boolean(motionQuery && motionQuery.matches);
  }
  function resolveTheme() {
    const pref = state.settings.theme || 'auto';
    if (pref === 'dark' || pref === 'light') return pref;
    return themeQuery && themeQuery.matches ? 'light' : 'dark';
  }
  function applyLanguage() {
    if (!I18n) return false;
    const pref = state.settings.ui_language || 'system';
    I18n.setPreference(pref);
    if (!I18n.ready()) I18n.capture(document);
    const key = `${pref}:${I18n.effective()}`;
    if (key === appliedUiLang) return false;
    I18n.apply();
    appliedUiLang = key;
    // Keep tray labels and native notifications in the same language as the UI.
    invoke('set_native_language', { language: I18n.effective() }).catch(() => {});
    return true;
  }
  function applyTheme() {
    const theme = resolveTheme();
    const root = document.documentElement;
    root.dataset.theme = theme;
    const reduced = motionReduced();
    root.dataset.motion = reduced ? 'reduced' : 'full';
    root.dataset.live = state.session.active ? 'true' : 'false';
    const btn = $('#btn-theme');
    if (btn) {
      const label = t(theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
    if (engine) {
      engine.setReduced(reduced);
      engine.setTheme();
    }
    if (window.SelaOnboardScene) {
      window.SelaOnboardScene.setReduced(reduced);
      window.SelaOnboardScene.refreshTheme();
    }
    if (window.SelaGatewayScene) {
      window.SelaGatewayScene.setReduced(reduced);
      window.SelaGatewayScene.refreshTheme();
    }
  }
  function isNarrow() {
    return Boolean(narrowQuery && narrowQuery.matches);
  }
  function sidebarIsOpen() {
    return narrowQuery && narrowQuery.matches ? railDrawer : state.settings.sidebar_open !== false;
  }
  function applySidebar() {
    const frame = $('.app-frame');
    const sidebar = $('#sidebar');
    const toggle = $('#btn-sidebar');
    const backdrop = $('#rail-backdrop');
    const open = sidebarIsOpen();
    if (frame) frame.dataset.sidebar = open ? 'open' : 'closed';
    if (sidebar) {
      const hadFocus = !open && sidebar.contains(document.activeElement);
      sidebar.inert = !open;
      if (hadFocus && toggle) toggle.focus();
    }
    if (backdrop) backdrop.hidden = !(isNarrow() && open);
    if (toggle) {
      const label = t(open ? 'Sembunyikan sidebar' : 'Tampilkan sidebar');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-keyshortcuts', 'Control+B Meta+B');
      toggle.title = `${label} · ${shortcutText({ mod: 'B' })}`;
    }
  }
  function toggleSidebar(force) {
    const next = typeof force === 'boolean' ? force : !sidebarIsOpen();
    if (next === sidebarIsOpen()) return;
    if (isNarrow()) {
      const hadFocus = !next && $('#sidebar') && $('#sidebar').contains(document.activeElement);
      railDrawer = next;
      applySidebar();
      if (hadFocus) {
        const toggle = $('#btn-sidebar');
        if (toggle) toggle.focus();
      }
      return;
    }
    persistSettings({ sidebar_open: next });
  }
  function viewFor(view) {
    // Before app_status has arrived (pre-boot) keys/settings are still empty
    // defaults; gating onboarding on the booted flag avoids an onboarding
    // flash on every launch of an existing install.
    if (
      document.documentElement.dataset.booted === 'true' &&
      view === 'live' &&
      state.keys.length === 0 &&
      !state.running &&
      !state.onboardingSkipped &&
      !state.settings.onboarding_done
    )
      return 'onboarding';
    return view;
  }
  function activeView() {
    return viewFor(state.view);
  }
  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }
  // Language route (ID -> EN): the arrow is the Lucide arrow-right icon, not
  // a text glyph. Consecutive text nodes stay split so tests/screen readers
  // read the two codes apart from the decorative icon.
  const ROUTE_ARROW =
    '<svg class="icon route-arrow" aria-hidden="true"><use href="#i-arrow-right"/></svg>';
  function routeCode(from, to) {
    const a = from == null ? '' : `<span>${escapeHtml(from)}</span>`;
    const b = to == null ? '' : `<span>${escapeHtml(to)}</span>`;
    return `<span class="route-code">${a}${ROUTE_ARROW}${b}</span>`;
  }
  function setRoute(el, from, to) {
    if (!el) return;
    const sig = `${from == null ? '' : from}\u0000${to == null ? '' : to}`;
    if (el.dataset.route === sig) return;
    el.dataset.route = sig;
    el.innerHTML = routeCode(from, to);
  }

  /* ---------------- status & commands ---------------- */

  function applyStatus(status) {
    if (!status) return;
    state.status = status;
    const wasRunning = state.running;
    state.running = Boolean(status.running);
    if (!state.running && wasRunning) resetSessionState();
    state.keys = Array.isArray(status.keys) ? status.keys : [];
    if (Array.isArray(status.providers) && status.providers.length) {
      state.providers = status.providers;
      state.aiModels = Array.isArray(status.ai_models) ? status.ai_models : [];
      state.sttModels = Array.isArray(status.stt_models) ? status.stt_models : [];
    }
    if (status.history_memory && !state.historyMemoryWarned) {
      state.historyMemoryWarned = true;
      showToast(
        'error',
        t('Riwayat tidak tersimpan'),
        t(
          'Basis data lokal tidak dapat dibuka. Data sesi ini hanya disimpan di memori dan hilang saat aplikasi ditutup.',
        ),
        7000,
      );
    }
    if (Array.isArray(status.notices)) {
      status.notices.forEach((code) => {
        const info = NOTICE_TEXT[code];
        if (info) showToast('error', t(info[0]), t(info[1]), 6000);
      });
    }
    state.keySource = status.key_source || 'none';
    state.envKeys = Number(status.env_keys || 0);
    if (status.settings) state.settings = { ...state.settings, ...status.settings };
    if (!state.running && !wasRunning) state.session.active = false;
    applyLanguage();
    applyTheme();
    applySidebar();
    renderShortcutHints();
    syncSettingsUI();
    renderExtensionStatus();
  }

  async function checkExtension(showChecking = false) {
    const seq = ++extSeq;
    if (showChecking || state.extension.state === 'checking') {
      state.extension = { state: 'checking', browsers: state.extension.browsers || [] };
      renderExtensionStatus();
    }
    let next;
    try {
      const result = await invoke('extension_status');
      const detected = Boolean(result && result.detected);
      const browsers = Array.isArray(result && result.browsers)
        ? result.browsers.filter((name) => typeof name === 'string' && name.trim()).slice(0, 4)
        : [];
      next = { state: detected ? 'installed' : 'missing', browsers };
    } catch (_) {
      next = { state: 'missing', browsers: [] };
    }
    if (seq !== extSeq) return;
    state.extension = next;
    renderExtensionStatus();
  }

  function renderExtensionStatus() {
    const block = $('#rail-extension');
    if (!block) return;
    const status = state.extension || { state: 'checking', browsers: [] };
    const browsers = Array.isArray(status.browsers) ? status.browsers : [];
    const browserList = browsers.join(', ');
    const tag = $('#ext-status-tag');
    const desc = $('#ext-status-desc');
    const retry = $('#btn-check-extension');
    const sheetDesc = $('#ext-sheet-desc');
    const sheetCheck = $('#ext-sheet-check');
    const detected = $('#ext-detected');
    const detectedText = $('#ext-detected-text');
    const guide = $('#ext-guide');
    block.dataset.state = status.state;
    // Keep the opener's accessible name in sync with the dynamic status.
    const opener = $('#btn-ext-open');
    if (opener)
      opener.setAttribute(
        'aria-label',
        `${t('Extension Sela')} — ${status.state === 'installed' ? t('Terpasang') : status.state === 'checking' ? t('Memeriksa…') : t('Belum terdeteksi')}`,
      );
    if (status.state === 'checking') {
      tag.textContent = t('Memeriksa…');
      tag.className = 'tag tag-muted';
      desc.textContent = t('Memeriksa extension di browser.');
      detected.hidden = true;
      guide.hidden = true;
      if (sheetDesc) sheetDesc.textContent = t('Memeriksa extension di browser.');
      if (retry) retry.disabled = true;
      if (sheetCheck) {
        sheetCheck.hidden = true;
        sheetCheck.disabled = true;
      }
    } else if (status.state === 'installed') {
      tag.textContent = t('Terpasang');
      tag.className = 'tag tag-ok';
      const line = browserList
        ? t('Terdeteksi di {browser}', { browser: browserList })
        : t('Terpasang di browser');
      desc.textContent = line;
      if (sheetDesc) sheetDesc.textContent = line;
      detected.hidden = false;
      guide.hidden = true;
      detectedText.textContent = browserList
        ? t('Extension Sela aktif di {browser}. Buka siaran LIVE lalu klik ikon Sela.', {
            browser: browserList,
          })
        : t('Extension Sela aktif. Buka siaran LIVE lalu klik ikon Sela.');
      if (retry) retry.disabled = false;
      // Installed: the sheet only reports state; no re-check action in the footer.
      if (sheetCheck) {
        sheetCheck.hidden = true;
        sheetCheck.disabled = false;
      }
    } else {
      tag.textContent = t('Belum terdeteksi');
      tag.className = 'tag tag-warn';
      desc.textContent = t('Belum terpasang di browser ini.');
      if (sheetDesc) sheetDesc.textContent = t('Panduan pemasangan ekstensi.');
      detected.hidden = true;
      guide.hidden = false;
      if (retry) retry.disabled = false;
      // Missing: the footer carries the primary re-check button next to Tutup.
      if (sheetCheck) {
        sheetCheck.hidden = false;
        sheetCheck.disabled = false;
      }
    }
  }

  // aria-modal alone does not remove the app from assistive-tech traversal;
  // every modal/palette root marks the main frame inert while it is open.
  function syncFrameInert() {
    const frame = $('.app-frame');
    if (!frame) return;
    const overlays = [
      '#modal-root',
      '#ext-sheet-root',
      '#palette-root',
      '#model-add-root',
      '#model-remove-root',
      '#provider-remove-root',
      '#data-clear-root',
    ];
    const open = overlays.some((sel) => {
      const el = $(sel);
      return el && !el.hidden && !el.closest('[hidden]');
    });
    frame.inert = open || Boolean(state.routerFullscreen) || Boolean(state.latencyFullscreen);
  }

  function openExtSheet() {
    state.lastFocusBeforeModal = document.activeElement;
    state.extSheetOpen = true;
    const root = $('#ext-sheet-root');
    if (root) root.hidden = false;
    syncFrameInert();
    renderExtensionStatus();
    checkExtension(false);
    const close = $('#ext-sheet-close');
    if (close) close.focus();
  }

  function closeExtSheet() {
    if (!state.extSheetOpen) return;
    state.extSheetOpen = false;
    const root = $('#ext-sheet-root');
    if (root) root.hidden = true;
    syncFrameInert();
    if (state.lastFocusBeforeModal && typeof state.lastFocusBeforeModal.focus === 'function') {
      state.lastFocusBeforeModal.focus();
    }
    state.lastFocusBeforeModal = null;
  }

  function resetSessionState() {
    previewSegmentActive = false;
    state.session = {
      active: false,
      host: 'auto',
      target: 'id',
      audio: false,
      chat: false,
      startedAt: null,
      segment: 0,
    };
    state.caption = {
      id: null,
      original: '',
      interim: '',
      translated: '',
      reason: null,
      pending: false,
      segment: 0,
    };
    state.comments = [];
    state.warning = null;
    state.error = null;
    state.metrics = { requests: 0, quota: 0, latency_p50_ms: 0, queued: 0, dropped: 0 };
    if (activityTimer) {
      clearTimeout(activityTimer);
      activityTimer = 0;
    }
    if (engine) {
      engine.resetTrace();
      engine.setLevel(0);
    }
    renderCaption();
    renderComments(true);
    renderStats();
    syncEngine();
    updateClock();
  }

  async function startConnector(auto = false) {
    if (state.starting || state.running) return;
    state.starting = true;
    renderHero();
    renderChrome();
    try {
      const status = await invoke('start_connector');
      applyStatus(status);
      // A successful start clears an earlier failure banner.
      if (state.error) {
        state.error = null;
        renderBanner();
      }
      if (!auto) showToast('ok', t('Penghubung aktif'), t('Server lokal siap di 127.0.0.1:43127.'));
    } catch (err) {
      const code = errText(err);
      let message = t('Tidak dapat menyalakan penghubung.');
      if (code.includes('PORT_IN_USE'))
        message = t(
          'Port 43127 sudah dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.',
        );
      else if (code.includes('NO_KEY')) message = t('Tambahkan kunci API terlebih dahulu.');
      else if (code.includes('TAURI_UNAVAILABLE'))
        message = t('Antarmuka sedang berjalan tanpa inti desktop.');
      const title = t('Penghubung gagal menyala');
      state.error = { title, text: message };
      showToast('error', title, message, 6000);
    } finally {
      state.starting = false;
      renderAll();
    }
  }

  async function stopConnector(silent = false) {
    if (state.starting) return;
    state.starting = true;
    renderHero();
    renderChrome();
    try {
      const status = await invoke('stop_connector');
      applyStatus(status);
      resetSessionState();
      if (!silent)
        showToast('info', t('Penghubung dihentikan'), t('Jembatan lokal ditutup dengan rapi.'));
    } catch (err) {
      showToast('error', t('Gagal menghentikan'), apiErrorText(err, 'Coba lagi.'));
    } finally {
      state.starting = false;
      renderAll();
    }
  }

  function formError(el, message) {
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function detectKeys(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];
    let parts;
    if (text.startsWith('[') && text.endsWith(']')) {
      const inner = text.slice(1, -1).trim();
      if (!inner || inner.startsWith('{')) return [];
      parts = inner.split(/[,\n;]/);
    } else {
      parts = text.split(/[\s,;]+/);
    }
    const out = [];
    const seen = new Set();
    for (const part of parts) {
      const key = part.trim().replace(/^["']|["']$/g, '');
      if (/^[A-Za-z0-9._-]{4,512}$/.test(key) && !seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
    return out;
  }

  function updateKeyCountHint(inputId, hintId) {
    const input = document.getElementById(inputId);
    const hint = document.getElementById(hintId);
    if (!input || !hint) return;
    const n = detectKeys(input.value).length;
    hint.textContent = n > 0 ? t('{n} kunci terdeteksi', { n }) : t('Belum ada kunci terdeteksi');
    hint.classList.toggle('is-empty', n === 0);
  }

  async function submitKeys(raw, errorEl, opts = {}) {
    const value = String(raw || '').trim();
    if (!value) {
      formError(errorEl, t('Tempel minimal satu kunci Gemini terlebih dahulu.'));
      return false;
    }
    if (submittingKeys) return false;
    submittingKeys = true;
    formError(errorEl, '');
    const submit = opts.submitButton;
    if (submit) submit.disabled = true;
    try {
      const builtinId = opts.builtinId || 'google';
      const status =
        builtinId === 'google'
          ? await invoke('add_keys', { raw: value })
          : await invoke('add_provider_keys', { id: builtinId, raw: value });
      applyStatus(status);
      showToast('ok', t('Kunci disimpan'), t('Kunci tersimpan aman dan siap dipakai.'));
      if (opts.onSuccess) opts.onSuccess();
      renderAll();
      probeProvider(builtinId);
      if (!state.running) await startConnector(true);
      if (opts.goLive && state.running) state.view = 'live';
      renderAll();
      return true;
    } catch (err) {
      const code = errText(err);
      let message = t('Kunci tidak dapat disimpan.');
      if (code.includes('FORMAT'))
        message = t('Format kunci tidak dikenali. Periksa kembali panjang dan karakternya.');
      else if (code.includes('KEY_LIMIT'))
        message = t('Batas 64 kunci tercapai. Hapus kunci lain sebelum menambah yang baru.');
      else if (code.includes('KEY_STORE_WRITE') || code.includes('CONFIG_DIR'))
        message = t('Penyimpanan lokal tidak dapat ditulis. Periksa izin folder konfigurasi.');
      formError(errorEl, message);
      return false;
    } finally {
      submittingKeys = false;
      if (submit) submit.disabled = false;
    }
  }

  async function removeProviderKey(providerId, index) {
    if (removingKey) return;
    removingKey = true;
    try {
      const status = await invoke('remove_provider_key', { id: providerId, index, which: '' });
      applyStatus(status);
      showToast('ok', t('Kunci dihapus'), t('Kunci dikeluarkan dari daftar tersimpan.'));
      renderAll();
    } catch (err) {
      showToast(
        'error',
        t('Gagal menghapus kunci'),
        apiErrorText(err, 'Kunci tidak dapat dihapus.'),
      );
    } finally {
      removingKey = false;
    }
  }

  async function removeProvider(id) {
    try {
      const status = await invoke('remove_provider', { id });
      applyStatus(status);
      state.providerDetail = null;
      state.providerModels = null;
      state.providerMenu = null;
      showToast('ok', t('Provider dihapus'), t('Provider custom dikeluarkan dari daftar.'));
      renderAll();
    } catch (err) {
      showToast(
        'error',
        t('Provider tidak dapat dihapus'),
        apiErrorText(err, 'Provider tidak dapat dihapus.'),
      );
    }
  }

  async function removeKey(index) {
    // Stopped-mode indices shift after each removal; ignore rapid repeat clicks
    // so a queued index cannot delete the wrong key.
    if (removingKey) return;
    removingKey = true;
    try {
      const status = await invoke('remove_key', { index });
      applyStatus(status);
      if (state.running && state.keys.length === 0) {
        await stopConnector(true);
        showToast(
          'ok',
          t('Kunci terakhir dihapus'),
          t('Penghubung dihentikan karena tidak ada kunci tersisa.'),
        );
      } else {
        showToast('ok', t('Kunci dihapus'), t('Kunci dikeluarkan dari daftar tersimpan.'));
      }
      renderAll();
    } catch (err) {
      const code = errText(err);
      const message = code.includes('KEY_DARI_ENV')
        ? t('Kunci ini berasal dari variabel environment dan tidak dapat dihapus dari aplikasi.')
        : t('Kunci tidak dapat dihapus.');
      showToast('error', t('Gagal menghapus kunci'), message);
    } finally {
      removingKey = false;
    }
  }

  let settingsSaving = null;
  async function persistSettings(patch) {
    const seq = ++settingsSeq;
    const previous = { ...state.settings };
    state.settings = { ...state.settings, ...patch };
    applyLanguage();
    applyTheme();
    applySidebar();
    syncSettingsUI();
    renderAll();
    // One save in flight at a time: every save carries the latest snapshot, so
    // two quick toggles can never land out of order and revert a preference.
    const save = async () => {
      try {
        const status = await invoke('save_settings_cmd', { settings: state.settings });
        if (seq !== settingsSeq) return;
        applyStatus(status);
        renderAll();
      } catch (err) {
        if (seq !== settingsSeq) return;
        state.settings = previous;
        applyLanguage();
        applyTheme();
        applySidebar();
        syncSettingsUI();
        renderAll();
        showToast('error', t('Pengaturan tidak tersimpan'), apiErrorText(err, 'Coba lagi.'));
      }
    };
    settingsSaving = (settingsSaving || Promise.resolve()).then(save, save);
    return settingsSaving;
  }

  async function openExternal(url) {
    try {
      await invoke('open_url', { url });
    } catch (err) {
      const code = errText(err);
      showToast(
        'error',
        t('Tautan tidak dapat dibuka'),
        code.includes('URL_NOT_ALLOWED')
          ? t('Alamat ini tidak ada dalam daftar yang diizinkan.')
          : t('Coba lagi beberapa saat.'),
      );
    }
  }

  async function copyText(text, label = t('Teks')) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText)
        await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast('ok', t('Disalin'), t('{label} disalin ke papan klip.', { label }), 1700);
    } catch (_) {
      showToast('error', t('Gagal menyalin'), t('Papan klip tidak tersedia.'));
    }
  }

  function resetMetricsPage() {
    const m = state.metricsPage;
    m.hits = {};
    m.live = [];
    m.page = 1;
    m.totals = {
      calls: 0,
      ok: 0,
      errors: 0,
      inputTokens: 0,
      outputTokens: 0,
      sttCalls: 0,
      sttOk: 0,
      sttErrors: 0,
      sttAvgMs: 0,
      sttAudioMs: 0,
    };
    m.latencyPercentiles = { p50Ms: 0, p75Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, samples: 0 };
    m.latency_p50_ms = 0;
  }

  async function resetStats() {
    try {
      await invoke('reset_stats');
      state.metrics = { requests: 0, quota: 0, latency_p50_ms: 0, queued: 0, dropped: 0 };
      resetMetricsPage();
      if (engine) engine.resetTrace();
      renderStats();
      if (activeView() === 'metrics') await loadMetrics();
      showToast('ok', t('Statistik direset'), t('Penghitung sesi dimulai dari nol.'));
    } catch (err) {
      showToast('error', t('Gagal mereset'), apiErrorText(err, 'Coba lagi.'));
    }
  }

  /* ---------------- icon motion ---------------- */

  // Spinner for refresh/check buttons: rotates the button's svg.icon while a
  // request is in flight, then removes the class so the icon settles back to
  // rotation 0 through the existing .icon transform transition.
  function spinIcon(svg, on) {
    if (!svg) return;
    if (on && motionReduced()) return;
    svg.classList.toggle('is-spinning', Boolean(on));
  }

  const iconTimers = new WeakMap();
  let iconBound = false;

  function iconMark(node, attr, value) {
    if (!node) return;
    if (motionReduced()) {
      node.removeAttribute(attr);
      return;
    }
    const timers = iconTimers.get(node) || {};
    clearTimeout(timers[attr]);
    node.removeAttribute(attr);
    void node.offsetWidth; // restart cleanly even on rapid, repeated clicks
    node.setAttribute(attr, value);
    timers[attr] = setTimeout(() => {
      node.removeAttribute(attr);
      timers[attr] = 0;
    }, 560);
    iconTimers.set(node, timers);
  }

  function animateIcon(node, kind = 'auto') {
    if (!node) return;
    const svg =
      node.matches && node.matches('svg.icon')
        ? node
        : node.querySelector && node.querySelector('svg.icon');
    const use = svg && svg.querySelector('use');
    if (!use) return;
    let resolved = kind;
    if (resolved === 'auto') {
      const href = (use.getAttribute('href') || '').replace('#', '');
      resolved = ICON_KINDS[href] || 'tap';
    }
    if (node.matches && node.matches('button, [role="button"], .rail-ext'))
      iconMark(node, 'data-tap', '');
    iconMark(use, 'data-icon', resolved);
  }

  function iconPress(target, x, y) {
    const host = target && target.closest && target.closest('button, summary, .rail-ext');
    if (!host || host.disabled || motionReduced()) return;
    if (Number.isFinite(x)) {
      const rect = host.getBoundingClientRect();
      host.style.setProperty('--tap-x', `${x - rect.x}px`);
      host.style.setProperty('--tap-y', `${y - rect.y}px`);
    }
    animateIcon(host, 'auto');
  }

  function bindIconMotion() {
    if (iconBound) return;
    iconBound = true;
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.isPrimary) iconPress(e.target, e.clientX, e.clientY);
      },
      true,
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.repeat || !['Enter', ' '].includes(e.key)) return;
        iconPress(e.target);
      },
      true,
    );
    document.addEventListener(
      'animationend',
      (e) => {
        const node = e.target;
        if (!node || !node.hasAttribute || !node.hasAttribute('data-icon')) return;
        node.removeAttribute('data-icon');
      },
      true,
    );
  }

  /* ---------------- toasts ---------------- */

  function showToast(kind, title, text, duration = 4200) {
    const stack = $('#toasts');
    if (!stack) return;
    while (stack.children.length >= 4) stack.firstElementChild.remove();
    const toast = document.createElement('div');
    toast.className = `toast ${kind === 'error' ? 'is-error' : kind === 'ok' ? 'is-ok' : ''}`;
    toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    toast.innerHTML = `<span class="toast-glyph" aria-hidden="true">${icon(kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : 'info')}</span><div class="toast-text"><strong></strong><span></span></div><span class="toast-progress" aria-hidden="true"></span>`;
    $('strong', toast).textContent = title;
    $('.toast-text span', toast).textContent = text || '';
    const progress = $('.toast-progress', toast);
    if (duration > 0) {
      progress.style.animationDuration = `${duration}ms`;
      setTimeout(() => dismiss(), duration);
    } else {
      progress.style.display = 'none';
    }
    const dismiss = () => {
      if (!toast.isConnected || toast.classList.contains('is-leaving')) return;
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 240);
    };
    toast.addEventListener('click', dismiss);
    stack.appendChild(toast);
  }

  /* ---------------- timer & engine sync ---------------- */

  function syncEngine() {
    if (!engine) return;
    engine.setView(activeView());
    engine.setReduced(motionReduced());
    engine.setRunState({
      running: state.running,
      sessionActive: state.session.active,
      audio: state.session.audio,
      host: state.session.host,
      target: state.session.target,
    });
  }

  function formatClock(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }
  function updateClock() {
    const ms =
      state.session.active && state.session.startedAt ? Date.now() - state.session.startedAt : 0;
    const text = formatClock(ms);
    setText($('#hero-timer'), text);
    setText($('#rail-clock'), text);
  }

  /* ---------------- events from Rust ---------------- */

  function pulse() {
    state.pulseAt = performance.now();
    scheduleActivityExpiry();
  }
  function activityActive(ms = ACTIVITY_MS) {
    return performance.now() - state.pulseAt < ms;
  }
  function scheduleActivityExpiry() {
    if (activityTimer) clearTimeout(activityTimer);
    if (!state.session.active) {
      activityTimer = 0;
      return;
    }
    const remain = Math.max(80, ACTIVITY_MS - (performance.now() - state.pulseAt) + 35);
    activityTimer = setTimeout(() => {
      activityTimer = 0;
      if (!state.session.active) return;
      if (!activityActive()) renderHero();
      else scheduleActivityExpiry();
    }, remain);
  }
  function handleLevel(level) {
    const v = Math.max(0, Math.min(1, Number(level) || 0));
    if (engine) engine.setLevel(v);
  }

  function renderEmptyStates() {
    const running = state.running;
    const s = state.session;
    let title, text;
    if (!running) {
      title = t('Belum ada suara yang ditangkap.');
      text = t(
        'Tekan Jalankan penghubung di kartu atas untuk mulai menangkap suara host dan komentar LIVE.',
      );
    } else if (!s.active) {
      title = t('Menunggu siaran LIVE terhubung.');
      text = t(
        'Buka ruang LIVE di TikTok, Twitch, atau YouTube dengan extension Sela aktif & caption host akan muncul di sini.',
      );
    } else if (!s.audio) {
      title = t('Sesi ini hanya menerjemahkan komentar.');
      text = t(
        'Caption suara host tidak aktif pada sesi ini. Komentar penonton tetap diterjemahkan di wire sebelah.',
      );
    } else {
      title = t('Menunggu host mulai berbicara.');
      text = t(
        'Begitu suara host tertangkap, caption asli dan terjemahannya muncul di lembar ini.',
      );
    }
    setText($('#caption-empty-title'), title);
    setText($('#caption-empty-text'), text);

    let chatTitle, chatText;
    if (!running) {
      chatTitle = t('Ruang komentar masih tenang.');
      chatText = t(
        'Jalankan penghubung lalu buka siaran LIVE dari kartu atas untuk mulai menerjemahkan komentar.',
      );
    } else if (!s.active) {
      chatTitle = t('Menunggu sesi LIVE.');
      chatText = t('Komentar penonton akan muncul di sini setelah extension Sela tersambung.');
    } else if (!s.chat) {
      chatTitle = t('Mode suara host saja.');
      chatText = t(
        'Komentar tidak diterjemahkan pada sesi ini. Caption host tampil di lembar sebelah.',
      );
    } else {
      chatTitle = t('Ruang komentar masih tenang.');
      chatText = t('Komentar yang diterjemahkan muncul di sini tanpa perlu refresh.');
    }
    setText($('#chat-empty-title'), chatTitle);
    setText($('#chat-empty-text'), chatText);
  }

  function onEvent(payload) {
    if (!payload || !payload.type) return;
    switch (payload.type) {
      case 'server': {
        const was = state.running;
        state.running = Boolean(payload.running);
        if (!state.running && was) {
          resetSessionState();
          renderBanner();
        }
        if (!state.running) state.session.active = false;
        renderChrome();
        renderHero();
        renderStats();
        break;
      }
      case 'session': {
        if (payload.active) {
          const fresh = !state.session.active;
          state.session = {
            active: true,
            host: payload.host || 'auto',
            target: payload.target || 'id',
            audio: Boolean(payload.audio),
            chat: Boolean(payload.chat),
            startedAt: fresh || !state.session.startedAt ? Date.now() : state.session.startedAt,
            segment: fresh ? 0 : state.session.segment,
          };
          if (fresh) {
            previewSegmentActive = false;
            state.caption = {
              id: null,
              original: '',
              interim: '',
              translated: '',
              reason: null,
              pending: false,
              segment: 0,
            };
            state.comments = [];
            state.warning = null;
            state.error = null;
            if (engine) engine.resetTrace();
            renderCaption();
            renderComments(true);
            renderBanner();
            renderStats();
            showToast(
              'ok',
              t('Sesi LIVE terhubung'),
              t('Sela mulai membawa bahasa host dan penonton.'),
            );
          }
          pulse(0.5);
        } else {
          state.session.active = false;
          state.session.startedAt = null;
          if (activityTimer) {
            clearTimeout(activityTimer);
            activityTimer = 0;
          }
        }
        updateClock();
        renderChrome();
        renderHero();
        renderStats();
        if (!payload.active) scheduleLiveDataReload();
        break;
      }
      case 'host': {
        const id = payload.id || `h${Date.now()}`;
        const continuedPreview = previewSegmentActive;
        previewSegmentActive = false;
        if (!continuedPreview) state.session.segment = (state.session.segment || 0) + 1;
        state.caption = {
          id,
          original: String(payload.text || ''),
          interim: '',
          translated: '',
          reason: null,
          pending: true,
          segment: state.session.segment,
        };
        pulse(0.55);
        renderCaption();
        renderHero();
        break;
      }
      case 'interim': {
        const text = String(payload.text || '');
        if (text.trim()) {
          if (state.caption.original) {
            // New speech after a finalized segment starts a fresh segment preview
            // instead of stacking the new interim below the previous caption.
            state.session.segment = (state.session.segment || 0) + 1;
            previewSegmentActive = true;
            state.caption = {
              id: null,
              original: '',
              interim: text,
              translated: '',
              reason: null,
              pending: false,
              segment: state.session.segment,
            };
          } else {
            state.caption.interim = text;
          }
        }
        pulse(0.16);
        renderCaption();
        renderHero();
        break;
      }
      case 'result': {
        const id = String(payload.id || '');
        const isHost = payload.kind === 'host' || id.startsWith('h');
        if (isHost) {
          const matchesPreview =
            state.caption.id === null && !previewSegmentActive && !state.caption.interim;
          if (state.caption.id === id || matchesPreview) {
            if (state.caption.id === null) state.caption.id = id;
            state.caption.translated = payload.text ? String(payload.text) : '';
            state.caption.reason = payload.reason || null;
            state.caption.pending = false;
            if (engine) engine.recordTick('tick');
            pulse(0.35);
            renderCaption();
            renderHero();
          }
        } else {
          upsertComment({
            id,
            original: payload.original ? String(payload.original) : '',
            text: payload.text ? String(payload.text) : null,
            reason: payload.reason || null,
            kind: 'chat',
            at: Date.now(),
          });
          if (engine) engine.recordTick('tick');
          pulse(0.24);
          renderHero();
        }
        scheduleLiveDataReload();
        break;
      }
      case 'composed': {
        upsertComment({
          id: String(payload.id || `d${Date.now()}`),
          original: payload.original ? String(payload.original) : '',
          text: payload.text ? String(payload.text) : null,
          reason: payload.reason || null,
          kind: 'draft',
          lang: payload.lang || null,
          at: Date.now(),
        });
        if (engine) engine.recordTick('draft');
        pulse(0.22);
        renderHero();
        scheduleLiveDataReload();
        break;
      }
      case 'warning': {
        const code = payload.code || 'WARNING';
        if (code === 'STT_DROP') {
          // A malformed/oversized STT clip is transient: the extension treats
          // it as a soft notice and never sends RECOVERED for it, so a sticky
          // desktop banner would never clear on its own.
          showToast(
            'info',
            t('Peringatan'),
            t('Satu potongan audio dilewati karena tidak valid.'),
            3200,
          );
          break;
        }
        if (code === 'RECOVERED') {
          state.warning = null;
          state.error = null;
          renderBanner();
          renderHero();
          renderChrome();
          showToast('ok', t('Koneksi pulih'), t('Penghubung kembali menerima jawaban normal.'));
        } else {
          const text =
            code === 'QUOTA'
              ? t(
                  'Kuota atau rate limit provider penuh — Sela menunggu kunci tersedia lalu mencoba lagi.',
                )
              : code === 'RECONNECT'
                ? t('Koneksi ke provider terganggu — menyambung ulang otomatis.')
                : t('Penghubung mengirim peringatan.');
          state.warning = { code, text };
          renderBanner();
          renderChrome();
          if (code === 'QUOTA') {
            showToast(
              'info',
              t('Kuota penuh'),
              t(
                'Batas request (RPM/RPD) atau kuota provider tercapai. Sela menunggu lalu mencoba lagi otomatis.',
              ),
              3600,
            );
          }
        }
        break;
      }
      case 'error': {
        const code = payload.code || 'NETWORK';
        // BUSY is always an informational rejection of a second connection,
        // never an error banner for the session currently shown.
        if (code === 'BUSY') {
          if (state.session.active)
            showToast(
              'info',
              t('Sesi lain ditolak'),
              t('Penghubung ini sudah melayani sesi LIVE aktif.'),
              2600,
            );
          break;
        }
        const tuple = ERROR_TEXT[code] || [
          'Kesalahan penghubung',
          'Terjadi gangguan saat memproses permintaan.',
        ];
        state.error = { title: t(tuple[0]), text: t(tuple[1]), code };
        renderBanner();
        showToast('error', t(tuple[0]), t(tuple[1]), 6000);
        renderHero();
        renderChrome();
        break;
      }
      case 'level':
        handleLevel(payload.level);
        break;
      case 'metrics': {
        state.metrics = {
          requests: Number(payload.requests || 0),
          quota: Number(payload.quota || 0),
          latency_p50_ms: Number(payload.latency_p50_ms || 0),
          queued: Number(payload.queued || 0),
          dropped: Number(payload.dropped || 0),
        };
        renderStats();
        break;
      }
      case 'keys': {
        const previous = new Map((state.keys || []).map((key) => [String(key.key), key]));
        state.keys = (Array.isArray(payload.keys) ? payload.keys : []).map((key) => {
          if (key && Object.prototype.hasOwnProperty.call(key, 'from_env')) return key;
          const old = previous.get(key ? String(key.key) : '');
          return { ...key, from_env: Boolean(old && old.from_env) };
        });
        // The ticker carries the whole multi-provider ring; only mirror it
        // into the Google card(s) when every key belongs to the google scope
        // (namespaced ai/google/* or stt/google/*), never foreign provider keys.
        // Legacy bare ids (`live`, `gemini-…`) are still Google-only rings.
        const scoped = (state.keys || []).every((k) =>
          (k.models || []).every((mb) => {
            const m = String(mb.model);
            return (
              /^(?:ai|stt)\/google\//.test(m) ||
              (!m.includes('/') && (m === 'live' || m.startsWith('gemini') || m.startsWith('stt:')))
            );
          }),
        );
        if (scoped) {
          (state.providers || []).forEach((p) => {
            if (p.builtin && (p.id === 'google' || p.id === 'google-stt')) p.keys = state.keys;
          });
        }
        renderKeys();
        renderStats();
        renderChrome();
        // The 500 ms key ticker repeats identical snapshots; only changed key
        // state should refresh the Data view.
        const keysSig = JSON.stringify(state.keys);
        if (keysSig !== lastKeysSig) {
          lastKeysSig = keysSig;
          scheduleLiveDataReload();
        }
        break;
      }
      case 'usage': {
        onUsage(payload);
        break;
      }
      case 'providers': {
        // Runtime tier hints (quota id / rate-limit headers) refresh the
        // provider tier + limits labels without dropping local fields.
        const incoming = Array.isArray(payload.providers) ? payload.providers : [];
        if (incoming.length) {
          state.providers = incoming;
          renderKeys();
        }
        break;
      }
      case 'notice': {
        const code = payload.message || payload.code || '';
        if (code === 'RESYNC') {
          // The UI bus lagged; re-pull a fresh snapshot instead of half-applying events.
          invoke('app_status')
            .then((status) => {
              applyStatus(status);
              renderAll();
            })
            .catch(() => {});
          break;
        }
        const info = NOTICE_TEXT[code];
        if (info) showToast('error', t(info[0]), t(info[1]), 6000);
        break;
      }
      default:
        break;
    }
  }

  /* ---------------- chrome ---------------- */

  function renderChrome() {
    const active = activeView();
    const meta = VIEW_META[active] || VIEW_META.live;
    setText($('#topbar-eyebrow'), t(meta[0]));
    setText($('#topbar-title'), t(meta[1]));
    setText($('#titlebar-context'), t(meta[2]));
    $$('.nav-item').forEach((btn) => {
      const on = btn.dataset.view === state.view;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    setText($('#nav-key-count'), String(state.keys.length));

    const rail = $('#rail-card');
    rail.classList.toggle('is-running', state.running && !state.session.active);
    rail.classList.toggle('is-live', state.running && state.session.active);
    const dot = $('#rail-dot');
    dot.classList.toggle('is-on', state.running && !state.session.active);
    dot.classList.toggle('is-error', Boolean(state.error));
    setText(
      $('#rail-state-title'),
      state.session.active
        ? t('Sesi LIVE aktif')
        : state.running
          ? t('Penghubung aktif')
          : t('Siaga'),
    );
    setText(
      $('#rail-state-text'),
      state.session.active
        ? t('Sela sedang membawa bahasa host dan penonton.')
        : state.running
          ? t('Menunggu siaran LIVE dengan extension Sela.')
          : t('Tekan jalankan untuk membuka jembatan lokal.'),
    );
    setText(
      $('#rail-version'),
      state.status && state.status.version ? `v${state.status.version}` : 'v0.0.1',
    );

    // Bridge chip: colour-only dot. stopped = muted, starting = amber pulse,
    // running = green, live session = ember pulse, warning = amber, error = red.
    const chip = $('#pill-endpoint');
    if (chip) {
      const chipState = state.error
        ? 'error'
        : state.warning
          ? 'warning'
          : state.running && state.session.active
            ? 'live'
            : state.running
              ? 'running'
              : state.starting
                ? 'starting'
                : 'stopped';
      chip.dataset.state = chipState;
      const chipLabel = t(
        {
          stopped: 'Penghubung berhenti',
          starting: 'Menyala',
          running: 'Penghubung aktif',
          live: 'Sesi LIVE aktif',
          warning: 'Peringatan aktif',
          error: 'Penghubung bermasalah',
        }[chipState],
      );
      const addr = (state.status && state.status.ws_url) || 'ws://127.0.0.1:43127/sela';
      chip.title = `${chipLabel} · ${t('Salin alamat jembatan lokal')} · ${addr}`;
      chip.setAttribute('aria-label', `${chipLabel} · ${t('Salin alamat jembatan lokal')}`);
    }

    const themeBtn = $('#btn-theme');
    if (themeBtn) {
      const label = t(resolveTheme() === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
      themeBtn.setAttribute('aria-label', label);
      themeBtn.title = label;
    }
  }

  function renderHero(force = false) {
    const hero = $('#hero');
    const running = state.running;
    const session = state.session;
    const active = session.active;
    hero.classList.toggle('is-stopped', !running);
    hero.classList.toggle('is-live', running && active);
    hero.classList.toggle('is-running', running);

    let plateWord, kicker, title, sub;
    if (state.starting && !running) {
      plateWord = t('Menyala');
      kicker = t('Menyiapkan penghubung');
      title = t('Menyiapkan penghubung.');
      sub = t('Membuka jembatan lokal dan memuat kunci Anda.');
    } else if (!running) {
      plateWord = t('Siaga');
      kicker = t('Siap dimulai');
      title = t('Siap membawa suara host ke penonton.');
      sub = t('Jalankan penghubung, lalu buka siaran LIVE dengan extension Sela aktif.');
    } else if (!active) {
      plateWord = t('Menunggu');
      kicker = t('Penghubung aktif');
      title = t('Menunggu siaran LIVE terhubung.');
      sub = t(
        'Buka ruang LIVE di TikTok, Twitch, atau YouTube dengan extension Sela 0.0.1 aktif. Sesi tersambung otomatis.',
      );
    } else if (activityActive(ACTIVITY_MS)) {
      plateWord = t('On air');
      kicker = session.audio ? t('Sedang menerjemahkan') : t('Menerjemahkan komentar');
      title = session.audio
        ? t('Membawa suara host lintas bahasa.')
        : t('Menemani percakapan penonton.');
      sub =
        session.audio && session.chat
          ? t('Caption host dan komentar diterjemahkan langsung tanpa jeda berarti.')
          : session.audio
            ? t('Caption host diterjemahkan langsung saat ia berbicara.')
            : t('Komentar penonton diterjemahkan otomatis.');
    } else if (session.audio) {
      plateWord = t('On air');
      kicker = t('Sesi LIVE aktif');
      title = t('Mendengarkan suara host.');
      sub = t('Caption akan muncul begitu host mulai berbicara.');
    } else {
      plateWord = t('On air');
      kicker = t('Sesi LIVE aktif');
      title = t('Menunggu komentar penonton.');
      sub = t('Komentar baru akan diterjemahkan otomatis di sini.');
    }

    setText($('#hero-plate-word'), plateWord);
    setText($('#hero-kicker-text'), kicker);
    setText($('#hero-sub'), sub);
    const titleEl = $('#hero-title');
    if (titleEl.textContent !== title || force) {
      titleEl.textContent = title;
      if (state.lastHeroTitle && state.lastHeroTitle !== title && !motionReduced()) {
        titleEl.classList.remove('is-swapping');
        void titleEl.offsetWidth;
        titleEl.classList.add('is-swapping');
      }
      state.lastHeroTitle = title;
    }
    // Same mono route code as the caption strip below: `-- -> --` until a
    // session is active, then `ID -> EN` (Lucide arrow-right icon between).
    const hostCode = active
      ? session.host === 'auto'
        ? 'AUTO'
        : String(session.host).toUpperCase()
      : '--';
    const targetCode = active ? String(session.target || 'id').toUpperCase() : '--';
    setRoute($('#hero-route'), hostCode, targetCode);
    const btn = $('#btn-toggle');
    const stopping = running;
    btn.classList.toggle('is-stop', stopping);
    btn.disabled = state.starting;
    setText(
      $('#btn-toggle-label'),
      state.starting
        ? t(stopping ? 'Menghentikan…' : 'Menyalakan…')
        : t(stopping ? 'Hentikan penghubung' : 'Jalankan penghubung'),
    );
    $('#btn-toggle-icon use').setAttribute('href', stopping ? '#i-stop' : '#i-play');
    renderEmptyStates();
    syncEngine();
  }

  /* ---------------- caption transcript sheet ---------------- */

  function renderWords(el, text, animate = true) {
    const value = String(text || '');
    if (el.dataset.text === value) return;
    el.dataset.text = value;
    el.textContent = '';
    if (!value) return;
    if (!animate || motionReduced()) {
      el.textContent = value;
      return;
    }
    const tokens = value.split(/(\s+)/);
    let i = 0;
    const frag = document.createDocumentFragment();
    for (const token of tokens) {
      if (!token) continue;
      if (/^\s+$/.test(token)) frag.appendChild(document.createTextNode(token));
      else {
        const span = document.createElement('span');
        span.className = 'word';
        span.style.setProperty('--i', String(Math.min(i, 28)));
        span.textContent = token;
        frag.appendChild(span);
        i++;
      }
    }
    el.appendChild(frag);
  }

  function currentCaptionCopy() {
    const c = state.caption;
    return c.translated || c.original || c.interim || '';
  }

  function renderCaption() {
    const c = state.caption;
    const s = state.session;
    const hostCode = s.host === 'auto' ? 'AUTO' : String(s.host).toUpperCase();
    const targetCode = String(s.target || 'id').toUpperCase();
    setRoute($('#caption-route-code'), s.active ? hostCode : '--', s.active ? targetCode : '--');
    setText($('#caption-segment-label'), t('Segmen'));
    setText($('#caption-segment-count'), String(c.segment || 0));
    const copyBtn = $('#btn-copy-caption');
    const copyValue = currentCaptionCopy();
    copyBtn.disabled = !copyValue;

    const hasOriginal = Boolean(c.original);
    const hasInterim = Boolean(c.interim);
    const hasTranslated = Boolean(c.translated);
    const hasContent = hasOriginal || hasInterim || hasTranslated;
    $('#caption-empty').hidden = hasContent;
    const live = $('#caption-live');
    live.hidden = !hasContent;
    const tag = $('#caption-state');
    if (!hasContent) {
      tag.textContent = t('Menunggu');
      tag.className = 'tag';
      return;
    }
    const originalEl = $('#caption-original');
    const interimEl = $('#caption-interim');
    const translatedEl = $('#caption-translated');
    const pending = $('#caption-pending');
    const reason = $('#caption-reason');
    const interimDeduped =
      c.interim && c.interim.trim() !== String(c.original || '').trim() ? c.interim : '';
    if (hasOriginal) {
      originalEl.classList.remove('is-preview');
      renderWords(originalEl, c.original, true);
      interimEl.textContent = interimDeduped;
    } else if (hasInterim) {
      originalEl.dataset.text = '';
      originalEl.classList.add('is-preview');
      originalEl.textContent = c.interim;
      interimEl.textContent = '';
    } else {
      originalEl.dataset.text = '';
      originalEl.textContent = '';
      interimEl.textContent = '';
    }
    interimEl.hidden = !interimEl.textContent;
    if (hasTranslated) {
      renderWords(translatedEl, c.translated, true);
      translatedEl.hidden = false;
    } else {
      translatedEl.hidden = true;
      translatedEl.dataset.text = '';
      translatedEl.textContent = '';
    }
    pending.hidden = !(
      (c.pending || (!hasTranslated && !c.reason)) &&
      (hasOriginal || hasInterim) &&
      !hasTranslated
    );
    if (c.reason) {
      reason.hidden = false;
      reason.textContent = t(REASON_TEXT[c.reason] || c.reason);
    } else {
      reason.hidden = true;
      reason.textContent = '';
    }
    if (hasTranslated) {
      tag.textContent = t('Terjemahan aktif');
      tag.className = 'tag tag-ok';
    } else if (c.reason) {
      tag.textContent = t('Tertunda');
      tag.className = 'tag tag-warn';
    } else if (hasOriginal) {
      tag.textContent = t('Menerjemahkan');
      tag.className = 'tag tag-warm';
    } else {
      tag.textContent = t('Mendengar');
      tag.className = 'tag tag-warm';
    }
  }

  /* ---------------- wire feed ---------------- */

  function formatTime(ts) {
    try {
      const loc = I18n ? I18n.locale() : 'id-ID';
      return new Date(ts || Date.now())
        .toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
        .replace(':', '.');
    } catch (_) {
      return '';
    }
  }

  function commentNode(item, animate) {
    const node = document.createElement('article');
    node.className = `wire-item${item.text ? '' : ' is-untranslated'}${item.kind === 'draft' ? ' is-draft' : ''}${animate ? ' is-new' : ''}`;
    node.dataset.id = item.id;
    if (!animate || motionReduced()) node.classList.remove('is-new');
    const time = document.createElement('div');
    time.className = 'wire-time';
    time.textContent = formatTime(item.at);
    const body = document.createElement('div');
    body.className = 'wire-body';
    const meta = document.createElement('div');
    meta.className = 'wire-meta';
    const kind = document.createElement('span');
    kind.className = 'wire-kind';
    kind.textContent =
      item.kind === 'draft'
        ? `${t('Draft')}${item.lang ? ' · ' + String(item.lang).toUpperCase() : ''}`
        : t('Komentar');
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'wire-copy';
    copy.dataset.copyChat = item.id;
    copy.setAttribute('aria-label', t('Salin komentar'));
    copy.innerHTML = icon('copy');
    meta.append(kind, copy);
    body.appendChild(meta);
    if (item.original) {
      const original = document.createElement('p');
      original.className = 'wire-original';
      original.textContent = item.original;
      body.appendChild(original);
    }
    const text = document.createElement('p');
    text.className = 'wire-text';
    text.textContent = item.text
      ? item.text
      : `${t('Belum diterjemahkan')}${item.reason ? ' · ' + t(REASON_TEXT[item.reason] || item.reason) : ''}`;
    body.appendChild(text);
    node.append(time, body);
    return node;
  }

  function renderComments(full = false) {
    const stream = $('#chat-stream');
    const empty = $('#chat-empty');
    if (!stream || !empty) return;
    if (full) {
      $$('.wire-item', stream).forEach((n) => n.remove());
      for (const item of state.comments) stream.appendChild(commentNode(item, false));
    }
    const isEmpty = state.comments.length === 0;
    empty.hidden = !isEmpty;
    setText($('#chat-count'), String(state.comments.length));
    if (!isEmpty) {
      const nearBottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 90;
      if (full || nearBottom) stream.scrollTop = stream.scrollHeight;
    }
  }

  function upsertComment(item) {
    const stream = $('#chat-stream');
    if (!stream) return;
    const existing = state.comments.find((c) => c.id === item.id);
    if (existing) {
      Object.assign(existing, item);
      const node = stream.querySelector(`.wire-item[data-id="${CSS.escape(item.id)}"]`);
      if (node) node.replaceWith(commentNode(existing, false));
      renderComments(false);
      return;
    }
    // Auto-scroll only when the reader is already near the bottom (same rule
    // as renderComments); scrolling up to read older comments must stick.
    const nearBottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 90;
    state.comments.push(item);
    if (state.comments.length > 50) state.comments.shift();
    const empty = $('#chat-empty');
    if (empty) empty.hidden = true;
    $$('.wire-item', stream).forEach((n) => {
      if (!state.comments.some((c) => c.id === n.dataset.id)) n.remove();
    });
    stream.appendChild(commentNode(item, true));
    setText($('#chat-count'), String(state.comments.length));
    if (nearBottom) stream.scrollTop = stream.scrollHeight;
  }

  /* ---------------- telemetry & banner ---------------- */

  function bumpElement(el) {
    if (!el || motionReduced() || typeof el.animate !== 'function') return;
    try {
      if (el._bumpAnim) el._bumpAnim.cancel();
      el._bumpAnim = el.animate([{ opacity: 0.55 }, { opacity: 1 }], {
        duration: 160,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    } catch (_) {
      /* reduce-motion or unsupported WAAPI */
    }
  }

  function setStat(id, value, noteId, note) {
    const el = $(id);
    if (el && el.textContent !== String(value)) {
      el.textContent = String(value);
      bumpElement(el);
    }
    if (noteId) setText($(noteId), note);
  }

  function renderStats() {
    const m = state.metrics;
    setStat('#stat-latency', m.latency_p50_ms);
    setStat(
      '#stat-queued',
      m.queued,
      '#stat-queued-note',
      m.queued > 0 ? t('Sedang menunggu giliran') : t('Tidak ada antrean'),
    );
    setStat('#stat-requests', m.requests, '#stat-requests-note', `${m.dropped} ${t('terlambat')}`);
    const ready = state.keys.filter((k) => k.ready).length;
    setStat('#stat-keys-ready', ready);
    setText($('#stat-keys-total'), `/ ${state.keys.length}`);
    const note =
      state.keys.length === 0
        ? t('Belum ada kunci')
        : ready === 0
          ? t('Semua kunci menunggu')
          : state.keySource.includes('env')
            ? t('Kunci environment aktif')
            : t('Semua kunci siap dipakai');
    setText($('#stat-keys-note'), note);
  }

  function renderBanner() {
    const banner = $('#live-banner');
    const text = $('#live-banner-text');
    banner.classList.remove('is-danger');
    if (state.error) {
      banner.hidden = false;
      banner.classList.add('is-danger');
      text.textContent = `${state.error.title} — ${state.error.text}`;
    } else if (state.warning) {
      banner.hidden = false;
      text.textContent = state.warning.text;
    } else {
      banner.hidden = true;
      text.textContent = '';
    }
  }

  /* ---------------- keys scorecards ---------------- */

  function friendlyModel(name) {
    // Model ids are shown verbatim; only legacy ring markers get a human label.
    // (`gemini-3.5-flash-lite` stays as-is so it matches the Model page.)
    const bare = String(name).replace(/^(?:ai|stt)\/[^/]+\//, '');
    if (bare === 'live') return t('Suara Live');
    if (bare === 'stt:whisper-1') return 'whisper-1';
    return bare;
  }
  function modelMeterHtml(ratio) {
    const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    return `<div class="model-meter" aria-hidden="true"><i style="--pct:${pct}%"></i></div>`;
  }

  function providerById(id) {
    return (state.providers || []).find((p) => p.id === id) || null;
  }
  function formatOf(provider) {
    if (!provider) return 'google';
    if (
      provider.id === 'deepseek' ||
      provider.id === 'deepseek-stt' ||
      provider.prefix === 'deepseek'
    )
      return 'deepseek';
    if (provider.id === 'deepgram-stt' || provider.prefix === 'deepgram') return 'deepgram';
    const f = provider.format || 'google';
    if (f.startsWith('stt-')) return f.slice(4);
    return f;
  }
  function brandSvg(format, cls = 'brand-logo') {
    const sym = FORMAT_LOGO[format] || FORMAT_LOGO.google;
    return `<svg class="${cls}" aria-hidden="true"><use href="#${sym}"/></svg>`;
  }
  function avatarHtml(format, small = false) {
    return `<span class="provider-avatar${small ? ' is-sm' : ''} is-${escapeHtml(format)}">${brandSvg(format)}</span>`;
  }
  function shortModel(name) {
    const s = String(name || '');
    return s.length > 34 ? `${s.slice(0, 32)}…` : s;
  }
  function roleLabel(role) {
    return role === 'stt' ? t('Speech-to-Text') : t('Terjemahan');
  }
  function formatLabel(provider) {
    if (provider && (provider.id === 'deepseek' || provider.id === 'deepseek-stt'))
      return 'DeepSeek';
    if (provider && provider.id === 'deepgram-stt') return 'Deepgram';
    const f = provider && provider.format;
    if (f === 'stt-google') return 'Google Live';
    if (f === 'stt-openai') return 'OpenAI Audio';
    if (f === 'stt-deepseek' || f === 'deepseek') return 'DeepSeek';
    if (f === 'stt-deepgram' || f === 'deepgram') return 'Deepgram';
    if (f === 'anthropic') return 'Anthropic';
    if (f === 'google') return 'Google';
    return 'OpenAI';
  }
  function providerModelList(provider) {
    return Array.isArray(provider && provider.models) ? provider.models : [];
  }
  // Billing tier + documented limits. The Rust status snapshot carries
  // `tier`/`limit_rpm`/`limit_rpd`; this fallback keeps the UI readable in
  // tests and for older snapshots: custom providers are always Pay As You Go
  // with unknown limits, built-ins use their documented plan.
  // Provider family: DeepSeek AI uses the OpenAI wire format, so key tier
  // and limit labels on id/prefix/format rather than the format alone.
  function providerFamily(provider) {
    if (!provider) return '';
    if (
      provider.id === 'deepseek' ||
      provider.id === 'deepseek-stt' ||
      provider.prefix === 'deepseek'
    )
      return 'deepseek';
    if (provider.id === 'deepgram-stt' || provider.prefix === 'deepgram') return 'deepgram';
    const fmt = String(provider.format || '').replace(/^stt-/, '');
    if (
      fmt === 'google' ||
      fmt === 'openai' ||
      fmt === 'anthropic' ||
      fmt === 'deepseek' ||
      fmt === 'deepgram'
    )
      return fmt;
    return 'openai';
  }
  function providerTierInfo(provider) {
    if (!provider) return { tier: 'unknown', rpm: 0, rpd: 0 };
    if (provider.tier)
      return {
        tier: provider.tier,
        rpm: Number(provider.limit_rpm) || 0,
        rpd: Number(provider.limit_rpd) || 0,
      };
    const role = provider.role === 'stt';
    if (!provider.builtin) return { tier: 'custom', rpm: 0, rpd: 0 };
    const fmt = providerFamily(provider);
    if (
      fmt !== 'google' &&
      fmt !== 'openai' &&
      fmt !== 'anthropic' &&
      fmt !== 'deepseek' &&
      fmt !== 'deepgram'
    )
      return { tier: 'custom', rpm: 0, rpd: 0 };
    if (fmt === 'google') return { tier: 'free', rpm: role ? 30 : 10, rpd: role ? 300 : 500 };
    if (fmt === 'openai') return { tier: 'payg', rpm: 5000, rpd: 0 };
    if (fmt === 'anthropic') return { tier: 'payg', rpm: 4000, rpd: 0 };
    return { tier: 'payg', rpm: 0, rpd: 0 };
  }
  function providerTierLabel(provider) {
    const info = providerTierInfo(provider);
    if (info.tier === 'custom') return t('Pay As You Go');
    if (info.tier === 'free') return t('Free Tier');
    if (info.tier === 'payg') return t('Pay As You Go');
    return t('Tidak diketahui');
  }
  function providerTierSummary(provider) {
    const info = providerTierInfo(provider);
    const fmt = providerFamily(provider);
    if (info.tier === 'custom') {
      // Custom endpoint: limits unknown, Pay As You Go only.
      return {
        label: t('Pay As You Go'),
        detail: t('Batas RPM/RPD tidak diketahui'),
        cls: 'tag-muted',
      };
    }
    if (fmt === 'deepseek') {
      // AI: deepseek-flash 2500 / deepseek-v4-pro 500 concurrent requests.
      // DeepSeek ASR publishes no concurrency table (same default as others).
      const conc = provider.role === 'stt' ? 500 : 2500;
      return {
        label: providerTierLabel(provider),
        detail: t('Konkurensi {n} (tanpa batas RPM)', { n: conc }),
        cls: 'tag-warn',
      };
    }
    if (fmt === 'deepgram') {
      return {
        label: providerTierLabel(provider),
        detail: t('Konkurensi 150 (tanpa batas RPM)', { n: 150 }),
        cls: 'tag-warn',
      };
    }
    const parts = [];
    if (info.rpm > 0) parts.push(`${info.rpm} RPM`);
    if (info.rpd > 0) parts.push(`${info.rpd} RPD`);
    return {
      label: providerTierLabel(provider),
      detail: parts.join(' · '),
      cls: info.tier === 'free' ? 'tag-ok' : 'tag-warm',
    };
  }
  function providerCardView(provider) {
    const fmt = formatOf(provider);
    const activeModels = provider.active_models || [];
    const activeCount = activeModels.length;
    const html = `
      <button class="provider-open" type="button" data-open-provider="${escapeHtml(provider.id)}">
        ${avatarHtml(fmt)}
        <span class="provider-head-copy">
          <span class="provider-name">${escapeHtml(provider.name || 'Provider')}</span>
          <span class="provider-sub">
            <span>${escapeHtml(formatLabel(provider))}</span>
            <span class="dot-sep" aria-hidden="true"></span>
            <span>${escapeHtml(t('{n} kunci', { n: (provider.keys || []).length }))}</span>
            <span class="dot-sep" aria-hidden="true"></span>
            <span class="tag provider-tier-tag ${escapeHtml(providerProbeBadge(provider).cls)}" title="${escapeHtml(providerProbeBadge(provider).title)}">${escapeHtml(providerProbeBadge(provider).label)}</span>
            ${activeCount > 0 ? `<span class="dot-sep" aria-hidden="true"></span><span class="provider-active">${escapeHtml(t('{n} model aktif', { n: activeCount }))}</span>` : ''}
          </span>
        </span>
        ${icon('chevron-right', 'provider-open-chev')}
      </button>`;
    return {
      className: 'card key-card provider-card',
      html,
      sig: JSON.stringify([I18n ? I18n.effective() : 'id', provider]),
    };
  }
  function keyCardView(provider, key, i) {
    const models = Array.isArray(key.models) ? key.models : [];
    const cooling = !key.ready && (key.cooldown_ms > 0 || key.quota > 0);
    const cardClass = key.ready ? 'is-ready' : cooling ? 'is-warn' : 'is-error';
    const stateText = key.ready
      ? t('Siap')
      : key.cooldown_ms > 0
        ? t('Jeda {n}s', { n: Math.max(1, Math.ceil(key.cooldown_ms / 1000)) })
        : key.quota > 0
          ? t('Kuota penuh')
          : t('Nonaktif');
    const fromEnv = !!key.from_env;
    const storedLabel = state.keySource.includes('keychain')
      ? t('Keychain sistem')
      : t('Berkas 0600');
    const sourceNote = fromEnv ? t('Dari environment') : storedLabel;
    const fmt = formatOf(provider);
    const modelsHtml =
      models.length === 0
        ? `<div class="kcard-empty">${escapeHtml(t('Belum ada pemakaian.'))}</div>`
        : models
            .slice(0, 3)
            .map((mb) => {
              const bareModel = String(mb.model).replace(/^(?:ai|stt)\/[^/]+\//, '');
              const isLive = bareModel === 'live' || String(mb.model).startsWith('stt:');
              const tier = providerTierInfo(provider);
              const fmtKey = providerFamily(provider);
              const concModel = fmtKey === 'deepseek' || fmtKey === 'deepgram';
              const conc =
                fmtKey === 'deepgram'
                  ? 150
                  : fmtKey === 'deepseek'
                    ? String(mb.model).includes('v4-pro') || String(mb.model).includes('pro')
                      ? 500
                      : 2500
                    : isLive
                      ? 2500
                      : 500;
              const cap = tier.rpd || (isLive ? TARGET_MAX.live : TARGET_MAX.default);
              const rpmCap = tier.rpm || (isLive ? 30 : 10);
              const ratio = concModel
                ? 0
                : Math.max(0, Math.min(1, Number(mb.day_hits || 0) / cap));
              const mbState = mb.ready
                ? t('Siap')
                : mb.cooldown_ms > 0
                  ? t('Jeda {n}s', { n: Math.max(1, Math.ceil(mb.cooldown_ms / 1000)) })
                  : t('Batas');
              const stateClass = mb.ready
                ? 'is-ready'
                : mb.cooldown_ms > 0
                  ? 'is-warn'
                  : 'is-error';
              return `<div class="model-row" title="${escapeHtml(mb.model)}">
          <div class="model-top"><span class="model-name">${escapeHtml(friendlyModel(mb.model))}</span><span class="model-state ${stateClass}">${escapeHtml(mbState)}</span></div>
          ${modelMeterHtml(ratio)}
          <span class="model-note">${escapeHtml(concModel ? t('Konkurensi {n} · {d} hari ini', { n: conc, d: Number(mb.day_hits || 0) }) : t('{n} / {rpm} RPM · {d} / {cap} hari ini', { n: Number(mb.hits_last_minute || 0), rpm: rpmCap, d: Number(mb.day_hits || 0), cap }))}</span>
        </div>`;
            })
            .join('');
    const html = `
      <div class="kcard-head">
        <span class="key-glyph">${avatarHtml(fmt)}</span>
        <span class="kcard-id">
          <span class="key-tail">${escapeHtml(key.tail || '…')}</span>
          <span class="key-index">${escapeHtml(t('Kunci {n} · {role}', { n: String(key.key || i + 1), role: roleLabel(provider.role) }))}</span>
        </span>
        <span class="kcard-state ${cardClass}"><i aria-hidden="true"></i>${escapeHtml(stateText)}</span>
        <button class="key-remove" type="button" data-remove-key="${escapeHtml(String(key.key))}" data-provider-id="${escapeHtml(provider.id)}" ${fromEnv ? `disabled title="${escapeHtml(t('Berasal dari environment'))}"` : `title="${escapeHtml(t('Hapus kunci'))}"`} aria-label="${escapeHtml(t('Hapus kunci {tail}', { tail: key.tail || '' }))}">${icon('trash')}</button>
      </div>
      <div class="key-models">${modelsHtml}</div>
      <div class="kcard-foot"><span>${escapeHtml(sourceNote)}</span><span>${escapeHtml(t('{ok} sukses · {quota} kuota', { ok: Number(key.ok || 0), quota: Number(key.quota || 0) }))}</span></div>`;
    return {
      className: 'card kcard',
      html,
      sig: JSON.stringify([I18n ? I18n.effective() : 'id', state.keySource, key]),
    };
  }
  // Key probe status per provider (from the Rust status snapshot): "none"
  // (no key or never probed), "ok" (key accepted), "error" (last probe failed).
  function providerKeyState(provider) {
    const st = provider && provider.key_status;
    if (st === 'ok' || st === 'error') return st;
    return (provider && (provider.keys || []).length) || (provider && provider.env_keys)
      ? 'none'
      : 'none';
  }
  function providerProbeBadge(provider) {
    // Tier badge: "-" until a live key check proves the tier; Google free/payg
    // and the other built-in plans only show once the key check succeeded.
    const st = providerKeyState(provider);
    const custom = !provider || !provider.builtin;
    if (custom) {
      return {
        label: t('Pay As You Go'),
        cls: 'tag-muted',
        title: t('Batas RPM/RPD tidak diketahui'),
      };
    }
    if (st === 'ok') {
      const s = providerTierSummary(provider);
      return { label: s.label, cls: s.cls, title: s.detail || '' };
    }
    if (provider && (provider.probe_code === 'NO_KEY' || st === 'error' || st === 'no_key')) {
      return {
        label: t('Gagal'),
        cls: 'tag-danger',
        title:
          provider.probe_code === 'AUTH'
            ? t('Kunci ditolak provider.')
            : provider.probe_code === 'BALANCE'
              ? t('Saldo atau kuota akun habis.')
              : provider.probe_code === 'QUOTA'
                ? t('Batas permintaan sedang penuh.')
                : provider.probe_code === 'NETWORK'
                  ? t('Tidak dapat menjangkau provider.')
                  : provider.probe_code === 'NO_KEY'
                    ? t('Belum ada kunci API.')
                    : t('Pemeriksaan kunci gagal.'),
      };
    }
    // No key yet (or not probed): show "-" for the tier badge; Google only
    // reports a tier once a key is verified (free vs pay as you go).
    const hasKeys =
      provider &&
      ((provider.keys || []).length > 0 ||
        provider.env_keys > 0 ||
        ((provider.id === 'google' || provider.id === 'google-stt') && state.keys.length > 0));
    return {
      label: '–',
      cls: 'tag-muted',
      title: hasKeys ? t('Belum diperiksa') : t('Tambahkan kunci untuk memeriksa tier'),
    };
  }
  function providerLimitsBlock(provider) {
    const info = providerTierInfo(provider);
    const summary = providerTierSummary(provider);
    const badgeInfo = providerProbeBadge(provider);
    const keys = provider.keys || [];
    let rpmUsed = 0;
    let rpdUsed = 0;
    for (const k of keys) {
      for (const mb of Array.isArray(k.models) ? k.models : []) {
        rpmUsed = Math.max(rpmUsed, Number(mb.hits_last_minute) || 0);
        rpdUsed += Number(mb.day_hits) || 0;
      }
    }
    const verified = providerKeyState(provider) === 'ok';
    const usage =
      info.rpm > 0 || info.rpd > 0
        ? t('{rpm} / {rpmCap} RPM · {rpd} / {rpdCap} hari ini', {
            rpm: rpmUsed,
            rpmCap: info.rpm > 0 ? info.rpm : '—',
            rpd: rpdUsed,
            rpdCap: info.rpd > 0 ? info.rpd : '—',
          })
        : t('Pemakaian: {rpm} RPM · {rpd} hari ini', { rpm: rpmUsed, rpd: rpdUsed });
    const detail = verified ? summary.detail || '—' : badgeInfo.title;
    return `<div class="provider-endpoint provider-limits">
        <div class="provider-endpoint-head">
          <span class="provider-endpoint-label">${escapeHtml(t('Batas & tier'))}</span>
          <span class="tag provider-tier-tag ${escapeHtml(badgeInfo.cls)}" title="${escapeHtml(badgeInfo.title)}">${escapeHtml(badgeInfo.label)}</span>
        </div>
        <div class="provider-limit-row"><span class="provider-limit-detail">${escapeHtml(detail)}</span></div>
        <div class="provider-limit-usage">${escapeHtml(usage)}</div>
      </div>`;
  }
  // Auto-probe one provider (invoked after keys are added and from the
  // provider menu's "Periksa status provider"). Updates state and re-renders.
  async function probeProvider(id, btn) {
    if (!id) return null;
    const svg = btn && btn.querySelector ? btn.querySelector('svg.icon') : null;
    spinIcon(svg, true);
    const provider = providerById(id);
    const name = (provider && provider.name) || 'Provider';
    try {
      const result = await invoke('probe_provider', { id });
      const status = await invoke('app_status');
      applyStatus(status);
      renderKeys();
      // Toast the outcome so the user sees what the check found.
      if (result && result.ok) {
        const tier = providerProbeBadge(providerById(id) || provider);
        showToast(
          'ok',
          t('Provider tersedia'),
          t('URL dan kunci {provider} valid{extra}.', {
            provider: name,
            extra: tier && tier.label && tier.label !== '–' ? ` · ${tier.label}` : '',
          }),
        );
      } else {
        showToast(
          'error',
          t('Provider tidak dapat diperiksa'),
          probeDetailText(result && result.code),
        );
      }
      return status;
    } catch (_) {
      showToast('error', t('Provider tidak dapat diperiksa'), t('Pemeriksaan kunci gagal.'));
      return null;
    } finally {
      spinIcon(svg, false);
    }
  }

  function probeDetailText(code) {
    return code === 'MODEL'
      ? t('Model tidak tersedia.')
      : code === 'AUTH'
        ? t('Kunci ditolak provider.')
        : code === 'BALANCE'
          ? t('Saldo atau kuota akun habis.')
          : code === 'QUOTA'
            ? t('Batas permintaan sedang penuh.')
            : code === 'NETWORK'
              ? t('Tidak dapat menjangkau provider.')
              : code === 'NO_KEY'
                ? t('Belum ada kunci API.')
                : code === 'CONFIG'
                  ? t('Konfigurasi ditolak.')
                  : t('Pemeriksaan kunci gagal.');
  }

  // Per-model probe code helper shared by the provider detail cards and the
  // manage-models sub-page. Both AI and STT models read the same map.
  function modelProbeBadge(provider, model) {
    const map = (provider && provider.model_probes) || {};
    const code = map[model];
    if (!code) {
      return { label: '–', cls: 'tag-muted', title: t('Belum diperiksa') };
    }
    if (code === 'OK') {
      return { label: 'OK', cls: 'tag-ok', title: t('Model tersedia.') };
    }
    return { label: t('Gagal'), cls: 'tag-danger', title: probeDetailText(code) };
  }
  function providerModelRowHtml(provider, m, active, opts) {
    const fmt = formatOf(provider);
    const on = active.includes(m);
    // Only the manage-models page (opts.check) has per-model actions; the
    // provider detail cards stay read-only (they still show a probe result
    // badge once that model was checked from the manage-models page).
    if (!opts.check && !opts.remove) {
      const code = ((provider && provider.model_probes) || {})[m];
      const badge = code
        ? `<span class="tag model-probe-tag ${escapeHtml(modelProbeBadge(provider, m).cls)}" title="${escapeHtml(modelProbeBadge(provider, m).title)}">${escapeHtml(modelProbeBadge(provider, m).label)}</span>`
        : '';
      return `<li class="model-rot-row provider-model-row${on ? ' is-on' : ''}"><span class="provider-avatar is-sm is-${escapeHtml(fmt)}">${brandSvg(fmt)}</span><span class="model-rot-copy"><strong class="provider-model-name">${escapeHtml(m)}</strong><small>${escapeHtml(provider.name || 'Provider')}${on ? ` · ${escapeHtml(t('Aktif'))}` : ''}</small></span>${badge}</li>`;
    }
    const badge = modelProbeBadge(provider, m);
    const probing = Boolean(state.modelProbing && state.modelProbing[provider.id + '\0' + m]);
    const checkBtn = opts.check
      ? `<button class="icon-btn model-check${probing ? ' is-busy' : ''}" type="button" data-model-check="${escapeHtml(provider.id)}" data-model-name="${escapeHtml(m)}" aria-label="${escapeHtml(t('Periksa model {model}', { model: m }))}" title="${escapeHtml(t('Periksa model'))}">${icon('refresh')}</button>`
      : '';
    // "Last model" is judged against the provider's full model list, not the
    // active rotation (a provider can have several models and none active).
    const lastModel = providerModelList(provider).length <= 1;
    const removeBtn = opts.remove
      ? `<button class="icon-btn model-remove" type="button" data-model-remove="${escapeHtml(provider.id)}" data-model-name="${escapeHtml(m)}" aria-label="${escapeHtml(t('Hapus model {model}', { model: m }))}" title="${escapeHtml(t(lastModel ? 'Minimal satu model harus tersisa' : 'Hapus model'))}" ${lastModel ? 'disabled' : ''}>${icon('trash')}</button>`
      : '';
    return `<li class="model-rot-row provider-model-row${on ? ' is-on' : ''}">
      <span class="provider-avatar is-sm is-${escapeHtml(fmt)}">${brandSvg(fmt)}</span>
      <span class="model-rot-copy"><strong class="provider-model-name">${escapeHtml(m)}</strong><small>${escapeHtml(provider.name || 'Provider')}${on ? ` · ${escapeHtml(t('Aktif'))}` : ''}</small></span>
      <span class="tag model-probe-tag ${escapeHtml(badge.cls)}" title="${escapeHtml(badge.title)}">${escapeHtml(badge.label)}</span>
      ${checkBtn || removeBtn ? `<span class="provider-model-actions">${checkBtn}${removeBtn}</span>` : ''}
    </li>`;
  }

  function providerDetailView(provider) {
    const isBuiltin = provider.builtin;
    const fmt = formatOf(provider);
    const stt = provider.role === 'stt';
    const keys = provider.keys || [];
    const keysHtml = keys
      .map((k, i) => {
        const v = keyCardView(provider, k, i);
        return `<div class="${v.className}">${v.html}</div>`;
      })
      .join('');
    const models = providerModelList(provider);
    const active = provider.active_models || [];
    const menuOpen = state.providerMenu === provider.id;
    const deleteTitle = isBuiltin ? t('Provider bawaan tidak dapat dihapus') : '';
    const html = `
      <div class="provider-detail-head">
        <button class="btn btn-ghost btn-sm provider-back" type="button" data-provider-back>${icon('chevron-left')}${escapeHtml(t('Semua provider'))}</button>
        <div class="menu-host provider-menu-host">
          <button class="icon-btn provider-menu-btn" type="button" data-provider-menu="${escapeHtml(provider.id)}" aria-haspopup="menu" aria-expanded="${menuOpen ? 'true' : 'false'}" aria-label="${escapeHtml(t('Aksi provider'))}" title="${escapeHtml(t('Aksi provider'))}">${icon('ellipsis-vertical')}</button>
          <div class="menu-pop provider-menu" role="menu" aria-label="${escapeHtml(t('Aksi provider'))}" data-provider-menu-pop="${escapeHtml(provider.id)}" ${menuOpen ? '' : 'hidden'}>
            <button class="menu-item" type="button" role="menuitem" data-probe-provider="${escapeHtml(provider.id)}">${icon('refresh')}<span>${escapeHtml(t('Periksa status provider'))}</span></button>
            <button class="menu-item" type="button" role="menuitem" data-edit-provider="${escapeHtml(provider.id)}">${icon('pencil')}<span>${escapeHtml(t('Edit provider'))}</span></button>
            <button class="menu-item is-danger" type="button" role="menuitem" data-delete-provider="${escapeHtml(provider.id)}" ${isBuiltin ? `disabled title="${escapeHtml(deleteTitle)}"` : ''}>${icon('trash')}<span>${escapeHtml(t('Hapus provider'))}</span></button>
          </div>
        </div>
      </div>
      <div class="provider-identity">
        ${avatarHtml(fmt)}
        <div class="provider-head-copy">
          <span class="provider-name">${escapeHtml(provider.name || 'Provider')}</span>
          <span class="provider-sub"><span>${escapeHtml(formatLabel(provider))}</span><span class="dot-sep" aria-hidden="true"></span><span>${escapeHtml(t(stt ? 'Untuk STT' : 'Untuk AI'))}</span><span class="dot-sep" aria-hidden="true"></span><span class="mono">${escapeHtml(provider.prefix || '')}</span><span class="dot-sep" aria-hidden="true"></span><span class="tag provider-tier-tag ${escapeHtml(providerProbeBadge(provider).cls)}" title="${escapeHtml(providerProbeBadge(provider).title)}">${escapeHtml(providerProbeBadge(provider).label)}</span></span>
        </div>
      </div>
      <div class="provider-endpoint">
        <div class="provider-endpoint-head">
          <span class="provider-endpoint-label">${escapeHtml(t('Endpoint'))}</span>
          <span class="tag tag-muted provider-endpoint-badge"><svg class="icon"><use href="#i-${stt ? 'wave' : 'languages'}"/></svg>${escapeHtml(formatLabel(provider))} · ${escapeHtml(t(stt ? 'STT' : 'AI'))}</span>
        </div>
        <div class="provider-endpoint-row">
          <code class="provider-endpoint-url" title="${escapeHtml(provider.base_url || '')}">${escapeHtml(provider.base_url || '—')}</code>
          <button class="copy-btn" type="button" data-copy="${escapeHtml(provider.base_url || '')}" aria-label="${escapeHtml(t('Salin endpoint'))}" title="${escapeHtml(t('Salin endpoint'))}">${icon('copy')}</button>
        </div>
      </div>
      ${providerLimitsBlock(provider)}
      <div class="provider-detail-section">
        <div class="provider-detail-title">
          <div><h3>${escapeHtml(t('Model'))}</h3><span class="provider-keys-count">${escapeHtml(t('{n} model', { n: models.length }))}</span></div>
          <button class="icon-btn provider-models-open" type="button" data-manage-models="${escapeHtml(provider.id)}" aria-label="${escapeHtml(t('Kelola model {name}', { name: provider.name || 'Provider' }))}" title="${escapeHtml(t('Kelola model'))}">${icon('brain-cog')}</button>
        </div>
        <ul class="model-available provider-model-rows provider-model-cards" aria-label="${escapeHtml(t('Model di provider ini'))}">
          ${models.map((m) => providerModelRowHtml(provider, m, active, { check: false, remove: false })).join('') || `<li class="model-empty">${escapeHtml(t('Belum ada model.'))}</li>`}
        </ul>
      </div>
      <div class="provider-detail-section">
        <div class="provider-detail-title">
          <div><h3>${escapeHtml(t('Kunci API'))}</h3><span class="provider-keys-count">${escapeHtml(t('{n} kunci', { n: keys.length }))}</span></div>
          ${isBuiltin ? `<button class="btn btn-secondary btn-sm" type="button" data-add-key-builtin="${escapeHtml(provider.id)}" ${provider.id === 'google' ? 'data-add-key-google' : ''}>${icon('plus')}${escapeHtml(t('Tambah kunci'))}</button>` : ''}
        </div>
        <div class="key-grid">${keysHtml || `<p class="key-source-note">${escapeHtml(t('Belum ada kunci.'))}</p>`}</div>
      </div>`;
    return {
      className: 'card key-card provider-card provider-detail',
      html,
      sig: JSON.stringify([I18n ? I18n.effective() : 'id', state.keySource, provider]),
    };
  }

  function providerModelsView(provider) {
    const fmt = formatOf(provider);
    const stt = provider.role === 'stt';
    const models = providerModelList(provider);
    const active = provider.active_models || [];
    const rows = models
      .map((m) => providerModelRowHtml(provider, m, active, { check: true, remove: true }))
      .join('');
    const html = `
      <div class="provider-detail-head">
        <button class="btn btn-ghost btn-sm provider-back" type="button" data-models-back>${icon('chevron-left')}${escapeHtml(t('Kembali ke provider'))}</button>
        <button class="btn btn-secondary btn-sm provider-models-add" type="button" data-add-model="${escapeHtml(provider.id)}">${icon('brain-cog')}${escapeHtml(t('Tambah model'))}</button>
      </div>
      <div class="provider-identity">
        <span class="provider-avatar is-${escapeHtml(fmt)}">${brandSvg(fmt)}</span>
        <div class="provider-head-copy">
          <span class="provider-name">${escapeHtml(t('Kelola model'))} · ${escapeHtml(provider.name || 'Provider')}</span>
          <span class="provider-sub"><span>${escapeHtml(formatLabel(provider))}</span><span class="dot-sep" aria-hidden="true"></span><span>${escapeHtml(t(stt ? 'Untuk STT' : 'Untuk AI'))}</span><span class="dot-sep" aria-hidden="true"></span><span class="provider-keys-count">${escapeHtml(t('{n} model', { n: models.length }))}</span></span>
        </div>
      </div>
      <div class="provider-detail-section">
        <div class="provider-detail-title">
          <div><h3>${escapeHtml(t('Model'))}</h3><span class="provider-keys-count">${escapeHtml(t('{n} model', { n: models.length }))}</span></div>
        </div>
        <ul class="model-available provider-model-rows" aria-label="${escapeHtml(t('Model di provider ini'))}">${rows || `<li class="model-empty">${escapeHtml(t('Belum ada model.'))}</li>`}</ul>
      </div>`;
    return {
      className: 'card key-card provider-card provider-detail provider-models-page',
      html,
      sig: JSON.stringify([I18n ? I18n.effective() : 'id', state.providerModels || '', provider]),
    };
  }

  function renderProviderGrid(gridSel, role) {
    const grid = $(gridSel);
    if (!grid) return;
    const list = (state.providers || []).filter((p) => (p.role || 'ai') === role);
    const modelsPage = Boolean(state.providerModels);
    const sig = JSON.stringify([
      I18n ? I18n.effective() : 'id',
      state.providerDetail || '',
      modelsPage ? state.providerModels : '',
      state.providerMenu || '',
      state.modelProbing || {},
      list,
    ]);
    if (grid._sig === sig) return;
    grid._sig = sig;
    const detailId = modelsPage ? state.providerModels : state.providerDetail;
    if (detailId && list.some((p) => p.id === detailId)) {
      const detail = list.find((p) => p.id === detailId);
      const view = modelsPage ? providerModelsView(detail) : providerDetailView(detail);
      grid.innerHTML = `<article data-key-id="${escapeHtml(detail.id)}" class="${view.className}">${view.html}</article>`;
      return;
    }
    grid.innerHTML = list
      .map((provider) => {
        const view = providerCardView(provider);
        return `<article data-key-id="${escapeHtml(provider.id)}" class="${view.className}">${view.html}</article>`;
      })
      .join('');
  }

  function renderKeys() {
    const detail = state.providerDetail ? providerById(state.providerDetail) : null;
    if (state.providerDetail && !detail) state.providerDetail = null;
    if (state.providerModels && !providerById(state.providerModels)) state.providerModels = null;
    if (state.providerMenu && !providerById(state.providerMenu)) state.providerMenu = null;
    renderProviderGrid('#providers-ai-grid', 'ai');
    renderProviderGrid('#providers-stt-grid', 'stt');
    $('#view-keys').classList.toggle('is-detail', Boolean(detail));
    if (detail) {
      // Only the group that holds the detail provider is shown.
      const role = detail.role || 'ai';
      $(role === 'stt' ? '#providers-ai-group' : '#providers-stt-group').hidden = true;
      $(role === 'stt' ? '#providers-stt-group' : '#providers-ai-group').hidden = false;
      const groupHead = $(
        role === 'stt'
          ? '#providers-stt-group .provider-group-head'
          : '#providers-ai-group .provider-group-head',
      );
      const otherHead = $(
        role === 'stt'
          ? '#providers-ai-group .provider-group-head'
          : '#providers-stt-group .provider-group-head',
      );
      if (groupHead) groupHead.hidden = true;
      if (otherHead) otherHead.hidden = false;
      setText(
        $('#keys-title'),
        state.providerModels ? t('Kelola model') : detail.name || t('Provider'),
      );
    } else {
      $('#providers-ai-group').hidden = false;
      $('#providers-stt-group').hidden = false;
      $$('.provider-group-head').forEach((el) => {
        el.hidden = false;
      });
      setText($('#keys-title'), t('Provider'));
    }
  }

  /* ---------------- models (rotation) ---------------- */
  // Brand follows the owning provider (DeepSeek AI speaks the OpenAI wire format).
  function modelFormat(m) {
    const p = providerById(m.provider);
    return p ? formatOf(p) : FORMAT_LOGO[m.format] ? m.format : 'google';
  }
  function modelRowHtml(m, role, idx, total) {
    const fmt = modelFormat(m);
    return `<li class="model-rot-row" data-model="${escapeHtml(m.id)}">
      <span class="model-order mono">${idx + 1}</span>
      ${avatarHtml(fmt, true)}
      <span class="model-rot-copy"><strong>${escapeHtml(m.model)}</strong><small>${escapeHtml(m.provider_name)} · ${escapeHtml(m.id)}</small></span>
      <button class="icon-btn model-move" type="button" data-model-move="up" data-role="${role}" data-provider="${escapeHtml(m.provider)}" data-model="${escapeHtml(m.model)}" ${idx === 0 ? 'disabled' : ''} aria-label="${escapeHtml(t('Naikkan'))}" title="${escapeHtml(t('Naikkan'))}">${icon('arrow-up')}</button>
      <button class="icon-btn model-move" type="button" data-model-move="down" data-role="${role}" data-provider="${escapeHtml(m.provider)}" data-model="${escapeHtml(m.model)}" ${idx === total - 1 ? 'disabled' : ''} aria-label="${escapeHtml(t('Turunkan'))}" title="${escapeHtml(t('Turunkan'))}">${icon('arrow-down')}</button>
      <button class="icon-btn model-off" type="button" data-toggle-model="off" data-role="${role}" data-provider="${escapeHtml(m.provider)}" data-model="${escapeHtml(m.model)}" aria-label="${escapeHtml(t('Keluarkan dari rotasi'))}" title="${escapeHtml(t('Keluarkan dari rotasi'))}">${icon('minus')}</button>
    </li>`;
  }
  function modelAvailableHtml(m, role) {
    const fmt = modelFormat(m);
    return `<li class="model-avail-row">
      ${avatarHtml(fmt, true)}
      <span class="model-avail-copy"><strong>${escapeHtml(m.model)}</strong><small>${escapeHtml(m.provider_name)} · ${escapeHtml(m.id)}</small></span>
      <button class="btn btn-secondary btn-sm model-on" type="button" data-toggle-model="on" data-role="${role}" data-provider="${escapeHtml(m.provider)}" data-model="${escapeHtml(m.model)}">${icon('plus')}${escapeHtml(t('Pakai'))}</button>
    </li>`;
  }
  function setModelsTab(tab) {
    const changed = state.modelsTab !== (tab === 'stt' ? 'stt' : 'ai');
    state.modelsTab = tab === 'stt' ? 'stt' : 'ai';
    const ai = state.modelsTab === 'ai';
    $$('[data-models-tab]').forEach((btn) => {
      const on = (btn.dataset.modelsTab === 'stt') === !ai;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    const aiPanel = $('#models-ai-panel');
    const sttPanel = $('#models-stt-panel');
    if (aiPanel) aiPanel.hidden = !ai;
    if (sttPanel) sttPanel.hidden = ai;
    const addBtn = $('#models-add-provider');
    if (addBtn) addBtn.dataset.addProviderRole = ai ? 'ai' : 'stt';
    const addLabel = $('#models-add-label');
    if (addLabel) addLabel.textContent = t(ai ? 'Tambah provider AI' : 'Tambah provider STT');
    if (changed) {
      // #main is the page scroller: a shorter tab must not inherit the previous
      // scroll offset and hide its first rows above the fold.
      const main = $('#main');
      if (main && main.scrollTop > 0) main.scrollTop = 0;
      scheduleScrollSync();
    }
  }

  function renderModels() {
    setModelsTab(state.modelsTab || 'ai');
    ['ai', 'stt'].forEach((role) => {
      const list = (role === 'ai' ? state.aiModels : state.sttModels) || [];
      const active = list.filter((m) => m.enabled);
      const rest = list.filter((m) => !m.enabled);
      const act = $(`#models-${role}-active`);
      const avail = $(`#models-${role}-available`);
      if (act)
        act.innerHTML =
          active.map((m, i) => modelRowHtml(m, role, i, active.length)).join('') ||
          `<li class="model-empty">${escapeHtml(t('Belum ada model dipilih. Tambahkan dari daftar di bawah.'))}</li>`;
      if (avail)
        avail.innerHTML =
          rest.map((m) => modelAvailableHtml(m, role)).join('') ||
          `<li class="model-empty">${escapeHtml(t('Semua model dari provider sudah dipakai.'))}</li>`;
      $$('li.model-rot-row', act || document.createElement('ul')).forEach((li, i) => {
        if (i === 0) li.classList.add('is-primary');
        if (i === act.children.length - 1) li.classList.add('is-last');
      });
    });
  }
  async function toggleModel(role, provider, model, enabled, position) {
    try {
      const status = await invoke('toggle_model', {
        input: { provider, model, role, enabled, position },
      });
      applyStatus(status);
      renderAll();
      return status;
    } catch (err) {
      showToast('error', t('Gagal mengubah rotasi model'), apiErrorText(err, 'Coba lagi.'));
      return null;
    }
  }

  /* ---------------- data ---------------- */

  let dataSearchTimer = 0;
  let dataLiveTimer = 0;
  let lastKeysSig = '';
  let dataFormatter = null;
  let dataFormatterLocale = '';

  function dataFormatTime(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '—';
    try {
      const loc = I18n ? I18n.locale() : 'id-ID';
      if (!dataFormatter || dataFormatterLocale !== loc) {
        dataFormatter = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short' });
        dataFormatterLocale = loc;
      }
      return dataFormatter.format(new Date(n));
    } catch (_) {
      return new Date(n).toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function dataReasonText(code) {
    const key = REASON_TEXT[code] || code || '';
    return key ? t(key) : '';
  }

  function dataOutcomeBadge(outcome) {
    const code = String(outcome || '').toUpperCase();
    if (code === 'OK') return { text: t('Sukses'), cls: 'tag-ok' };
    const known = OUTCOME_TEXT[code];
    if (known) return { text: t(known[0]), cls: known[1] };
    return { text: code || t('Tak dikenal'), cls: 'tag-danger' };
  }

  function dataPages() {
    return Math.max(1, Math.ceil(state.data.total / state.data.pageSize));
  }

  function dataHasFilter() {
    return Boolean(state.data.search.trim()) || state.data.filter !== 'all';
  }

  function dataFilterOptions() {
    if (state.data.tab === 'usage') {
      return [
        ['all', t('Semua hasil')],
        ['ok', t('Sukses')],
        ['quota', t('Kuota')],
        ['error', t('Gagal')],
      ];
    }
    return [
      ['all', t('Semua jenis')],
      ['host', t('Host')],
      ['comment', t('Komentar')],
      ['draft', t('Draft')],
    ];
  }

  function dataHeadHtml() {
    if (state.data.tab === 'usage') {
      return `<tr><th scope="col">${escapeHtml(t('Waktu'))}</th><th scope="col">${escapeHtml(t('Kunci'))}</th><th scope="col">${escapeHtml(t('Model'))}</th><th scope="col" class="col-secondary">${escapeHtml(t('Peran'))}</th><th scope="col" class="num col-secondary">${escapeHtml(t('Token masuk'))}</th><th scope="col" class="num col-secondary">${escapeHtml(t('Token keluar'))}</th><th scope="col" class="num col-secondary">${escapeHtml(t('Audio'))}</th><th scope="col">${escapeHtml(t('Hasil'))}</th><th scope="col">${escapeHtml(t('Latensi'))}</th></tr>`;
    }
    return `<tr><th scope="col">${escapeHtml(t('Waktu'))}</th><th scope="col">${escapeHtml(t('Jenis'))}</th><th scope="col">${escapeHtml(t('Bahasa'))}</th><th scope="col">${escapeHtml(t('Teks asli'))}</th><th scope="col" class="col-secondary">${escapeHtml(t('Terjemahan'))}</th><th scope="col">${escapeHtml(t('Ruang'))}</th><th scope="col">${escapeHtml(t('Status'))}</th></tr>`;
  }

  function dataHistoryRow(row) {
    const kind =
      row.kind === 'host' ? t('Host') : row.kind === 'draft' ? t('Draft') : t('Komentar');
    const kindCls = row.kind === 'host' ? 'tag-warm' : row.kind === 'draft' ? 'tag-muted' : '';
    let pairHtml = '—';
    if (row.hostLang && row.targetLang)
      pairHtml = routeCode(
        String(row.hostLang).toUpperCase(),
        String(row.targetLang).toUpperCase(),
      );
    else if (row.lang) pairHtml = routeCode(null, String(row.lang).toUpperCase());
    const original = String(row.original || '');
    const translated = row.translated ? String(row.translated) : '';
    const reason = row.reason ? dataReasonText(row.reason) : '';
    const ok = row.status === 'ok';
    const textCell = ok
      ? `<span class="data-clamp" title="${escapeHtml(translated)}">${escapeHtml(translated)}</span>`
      : reason
        ? `<span class="data-fail">${escapeHtml(reason)}</span>`
        : `<span class="data-muted">${escapeHtml(t('Belum diterjemahkan'))}</span>`;
    return `<tr>
      <td class="data-cell-nowrap">${escapeHtml(dataFormatTime(row.ts))}</td>
      <td><span class="tag ${kindCls}">${escapeHtml(kind)}</span></td>
      <td class="data-cell-nowrap data-pair">${pairHtml}</td>
      <td><span class="data-clamp data-original" title="${escapeHtml(original)}">${escapeHtml(original)}</span></td>
      <td class="col-secondary">${textCell}</td>
      <td class="data-cell-nowrap data-muted">${escapeHtml(row.room || '—')}</td>
      <td><span class="tag ${ok ? 'tag-ok' : 'tag-danger'}">${escapeHtml(t(ok ? 'Selesai' : 'Gagal'))}</span></td>
    </tr>`;
  }

  function dataLatency(ms) {
    const n = Number(ms);
    if (ms == null || !Number.isFinite(n) || n < 0) return '—';
    if (n < 1000) return `${Math.round(n)} ms`;
    const secs = n / 1000;
    return secs < 10 ? `${secs.toFixed(1)} s` : `${Math.round(secs)} s`;
  }

  function dataUsageRow(row) {
    const badge = dataOutcomeBadge(row.outcome);
    const { format, name: providerName } = rowProviderMark(row);
    const role = String(row.role || 'translate');
    const stt = role === 'stt';
    const latency = dataLatency(row.latencyMs);
    const latencyCls = latency === '—' ? 'data-cell-nowrap data-muted' : 'data-cell-nowrap';
    const audioMs = Number(row.audioMs) || 0;
    const audio =
      audioMs > 0
        ? `${audioMs / 1000 >= 10 ? Math.round(audioMs / 1000) : (audioMs / 1000).toFixed(1)} ${t('dtk')}`
        : '—';
    const audioCls =
      audioMs > 0
        ? 'data-cell-nowrap num col-secondary'
        : 'data-cell-nowrap num col-secondary data-muted';
    const tokensIn = stt ? '—' : compactNumber(row.inputTokens);
    const tokensOut = stt ? '—' : compactNumber(row.outputTokens);
    return `<tr>
      <td class="data-cell-nowrap">${escapeHtml(dataFormatTime(row.ts))}</td>
      <td><div class="data-key"><span class="data-tail">${escapeHtml(row.keyTail || '…')}</span><span class="data-muted">${escapeHtml(t('Kunci {n}', { n: String(row.keyIndex) }))}</span></div></td>
      <td><div class="metrics-model">${avatarHtml(format, true)}<span title="${escapeHtml(providerName + ' · ' + (row.model || ''))}">${escapeHtml(friendlyModel(String(row.model || '—')))}</span></div></td>
      <td class="col-secondary"><span class="tag ${roleClass(role) === 'is-stt' ? 'tag-ok' : roleClass(role) === 'is-compose' ? 'tag-muted' : 'tag-warm'}">${escapeHtml(roleText(role))}</span></td>
      <td class="num col-secondary${stt ? ' data-muted' : ''}">${escapeHtml(tokensIn)}</td>
      <td class="num col-secondary${stt ? ' data-muted' : ''}">${escapeHtml(tokensOut)}</td>
      <td class="${audioCls}">${escapeHtml(audio)}</td>
      <td><span class="tag ${badge.cls}">${escapeHtml(badge.text)}</span></td>
      <td class="${latencyCls}">${escapeHtml(latency)}</td>
    </tr>`;
  }

  function renderData() {
    const d = state.data;
    const head = $('#data-head');
    const body = $('#data-body');
    if (!head || !body) return;
    const source = $('#data-source');
    if (source && source.value !== d.tab) source.value = d.tab;
    const search = $('#data-search');
    if (search) {
      const placeholder = t(
        d.tab === 'usage' ? 'Cari kunci atau model…' : 'Cari teks asli atau terjemahan…',
      );
      search.placeholder = placeholder;
      search.setAttribute('aria-label', t('Cari data'));
      if (search.value !== d.search) search.value = d.search;
    }
    const filter = $('#data-filter');
    if (filter) {
      const options = dataFilterOptions();
      if (!options.some(([value]) => value === d.filter)) d.filter = 'all';
      const sig = options.map(([value, label]) => `${value}:${label}`).join('|');
      if (filter._selaDataSig !== sig) {
        filter.innerHTML = options
          .map(
            ([value, label]) =>
              `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`,
          )
          .join('');
        filter._selaDataSig = sig;
      }
      filter.value = d.filter;
      filter.setAttribute('aria-label', t('Filter data'));
    }
    const size = $('#data-page-size');
    if (size) size.value = String(d.pageSize);
    const refresh = $('#data-refresh');
    if (refresh) {
      refresh.setAttribute('aria-label', t('Muat ulang'));
      refresh.title = t('Muat ulang');
    }
    const exporting = Boolean(d.exporting);
    const exportBtn = $('#data-export');
    if (exportBtn) exportBtn.disabled = exporting;
    head.innerHTML = dataHeadHtml();
    const pages = dataPages();
    const page = Math.min(Math.max(1, d.page), pages);
    const hasRows = d.items.length > 0;
    body.innerHTML = hasRows
      ? d.items.map((row) => (d.tab === 'usage' ? dataUsageRow(row) : dataHistoryRow(row))).join('')
      : '';
    const empty = $('#data-empty');
    const tableWrap = $('#view-data .data-table-wrap');
    if (empty) empty.hidden = hasRows;
    if (tableWrap) tableWrap.hidden = !hasRows;
    if (!hasRows) {
      const filtered = dataHasFilter();
      const use = $('#data-empty-icon use');
      if (use) use.setAttribute('href', d.tab === 'usage' ? '#i-key' : '#i-history');
      setText(
        $('#data-empty-title'),
        t(filtered ? 'Tidak ada hasil yang cocok.' : 'Belum ada data.'),
      );
      setText(
        $('#data-empty-text'),
        t(
          filtered
            ? 'Ubah kata kunci pencarian atau filter untuk melihat data lain.'
            : d.tab === 'usage'
              ? 'Penggunaan kunci akan tercatat di sini saat Sela memanggil provider.'
              : 'Riwayat terjemahan dan komentar yang masuk akan muncul di sini setelah sesi LIVE berjalan.',
        ),
      );
    }
    const from = hasRows ? (page - 1) * d.pageSize + 1 : 0;
    const to = hasRows ? from + d.items.length - 1 : 0;
    setText(
      $('#data-summary'),
      t('Menampilkan {from}–{to} dari {total}', { from, to, total: d.total }),
    );
    setText($('#data-page-label'), t('Halaman {page} dari {pages}', { page, pages }));
    const nav = (name, disabled) => {
      const btn = $(`[data-page-nav="${name}"]`);
      if (!btn) return;
      btn.disabled = disabled;
      btn.setAttribute(
        'aria-label',
        t(
          {
            first: 'Halaman pertama',
            prev: 'Halaman sebelumnya',
            next: 'Halaman berikutnya',
            last: 'Halaman terakhir',
          }[name],
        ),
      );
      btn.title = btn.getAttribute('aria-label');
    };
    const atStart = !hasRows || page <= 1;
    const atEnd = !hasRows || page >= pages;
    nav('first', atStart);
    nav('prev', atStart);
    nav('next', atEnd);
    nav('last', atEnd);
  }

  async function loadData() {
    const d = state.data;
    const seq = ++d.seq;
    try {
      const query = {
        search: d.search,
        page: d.page,
        pageSize: d.pageSize,
        [d.tab === 'usage' ? 'outcome' : 'kind']: d.filter,
      };
      const res = await invoke(d.tab === 'usage' ? 'usage_list' : 'history_list', { query });
      if (seq !== d.seq) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      d.items = items;
      d.total = Number(res && res.total) || 0;
      d.page = Math.min(Math.max(1, Number(res && res.page) || d.page), dataPages());
    } catch (err) {
      if (seq !== d.seq) return;
      d.items = [];
      d.total = 0;
      d.page = 1;
      showToast('error', t('Gagal memuat data'), apiErrorText(err, 'Coba lagi.'));
    } finally {
      if (seq === d.seq) renderData();
    }
  }

  function scheduleLiveDataReload() {
    if (activeView() !== 'data') return;
    if (dataLiveTimer) clearTimeout(dataLiveTimer);
    dataLiveTimer = setTimeout(() => {
      dataLiveTimer = 0;
      loadData();
    }, 350);
  }

  function closeExportMenu(restoreFocus = false) {
    if (!state.exportMenuOpen) return;
    state.exportMenuOpen = false;
    const btn = $('#data-export');
    const menu = $('#data-export-menu');
    if (menu) menu.hidden = true;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) btn.focus();
    }
  }

  function openExportMenu() {
    const btn = $('#data-export');
    const menu = $('#data-export-menu');
    if (!btn || !menu || btn.disabled) return;
    state.exportMenuOpen = true;
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    const first = $('.menu-item', menu);
    if (first) first.focus();
  }

  // Hero "Buka LIVE" popup: same .menu-pop/.menu-item surface as Export.
  function closeLiveMenu(restoreFocus = false) {
    if (!state.liveMenuOpen) return;
    state.liveMenuOpen = false;
    const btn = $('#live-open');
    const menu = $('#live-open-menu');
    if (menu) menu.hidden = true;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) btn.focus();
    }
  }

  function openLiveMenu() {
    const btn = $('#live-open');
    const menu = $('#live-open-menu');
    if (!btn || !menu) return;
    state.liveMenuOpen = true;
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    const first = $('.menu-item', menu);
    if (first) first.focus();
  }

  // Provider actions dropdown (ellipsis-vertical in the detail header): one
  // open menu at a time, same .menu-pop/.menu-item surface as Export.
  function closeProviderMenu(restoreFocus = false) {
    if (!state.providerMenu) return;
    const id = state.providerMenu;
    state.providerMenu = null;
    renderKeys();
    if (restoreFocus) {
      const host = document.querySelector(`[data-provider-menu="${CSS.escape(id)}"]`);
      if (host) host.focus();
    }
  }

  function openProviderMenu(id) {
    if (!id) return;
    if (state.providerMenu === id) {
      closeProviderMenu(true);
      return;
    }
    if (state.providerMenu) {
      state.providerMenu = null;
    }
    state.providerMenu = id;
    renderKeys();
    const menu = document.querySelector(`[data-provider-menu-pop="${CSS.escape(id)}"]`);
    const first = menu && $('.menu-item:not(:disabled)', menu);
    if (first) first.focus();
  }

  function toggleProviderMenu(id) {
    if (state.providerMenu === id) closeProviderMenu(true);
    else openProviderMenu(id);
  }

  // Per-model check from the manage-models page: one minimal request for the
  // clicked model, spinner on its refresh icon while it runs, badge updates
  // from the provider's model_probes map.
  async function probeProviderModel(id, model, btn) {
    if (!id || !model) return null;
    const key = `${id}\0${model}`;
    if (!state.modelProbing) state.modelProbing = {};
    if (state.modelProbing[key]) return null;
    state.modelProbing[key] = true;
    const svg = btn && btn.querySelector ? btn.querySelector('svg.icon') : null;
    spinIcon(svg, true);
    if (btn) btn.disabled = true;
    try {
      const result = await invoke('probe_provider_model', { id, model });
      const status = await invoke('app_status');
      applyStatus(status);
      if (result && result.ok) {
        showToast(
          'ok',
          t('Model tersedia'),
          t('{model} dapat dipakai di {provider}.', {
            model,
            provider: (providerById(id) || {}).name || 'Provider',
          }),
        );
      } else {
        showToast(
          'error',
          t('Model tidak dapat dipakai'),
          t('{model}: {reason}', { model, reason: probeDetailText(result && result.code) }),
        );
      }
      return status;
    } catch (err) {
      showToast(
        'error',
        t('Model tidak dapat diperiksa'),
        apiErrorText(err, 'Model tidak dapat diperiksa.'),
      );
      return null;
    } finally {
      delete state.modelProbing[key];
      spinIcon(svg, false);
      if (btn) btn.disabled = false;
      renderKeys();
    }
  }

  // Provider delete confirmation (custom providers only).
  function openProviderRemove(id) {
    const provider = providerById(id);
    if (!provider || provider.builtin) return;
    state.lastFocusBeforeModel = document.activeElement;
    state.providerRemoveTarget = id;
    state.providerRemoveOpen = true;
    const root = $('#provider-remove-root');
    if (root) root.hidden = false;
    syncFrameInert();
    const name = $('#provider-remove-name');
    if (name) name.textContent = provider.name || 'Provider';
    const confirm = $('#provider-remove-confirm');
    if (confirm) confirm.focus();
  }

  function closeProviderRemove() {
    if (!state.providerRemoveOpen) return;
    state.providerRemoveOpen = false;
    const root = $('#provider-remove-root');
    if (root) root.hidden = true;
    syncFrameInert();
    state.providerRemoveTarget = null;
    const prev = state.lastFocusBeforeModel;
    state.lastFocusBeforeModel = null;
    if (prev && typeof prev.focus === 'function' && prev.isConnected) prev.focus();
  }

  async function confirmProviderRemove() {
    const id = state.providerRemoveTarget;
    if (!id) return;
    const btn = $('#provider-remove-confirm');
    if (btn) btn.disabled = true;
    try {
      closeProviderRemove();
      await removeProvider(id);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function exportActiveData(format) {
    const d = state.data;
    closeExportMenu(true);
    if (d.exporting) return;
    d.exporting = true;
    renderData();
    try {
      const result = await invoke('export_data', {
        request: { format, tab: d.tab, search: d.search, filter: d.filter },
      });
      const rows = Number(result && result.rows) || 0;
      const filePath = String((result && result.path) || '');
      showToast(
        'ok',
        t('Export selesai'),
        t('{n} baris diekspor ke {path}', { n: rows, path: filePath }),
        6000,
      );
    } catch (err) {
      showToast(
        'error',
        t('Export gagal'),
        apiErrorText(err, 'Data tidak dapat diekspor. Coba lagi.'),
      );
    } finally {
      d.exporting = false;
      renderData();
    }
  }

  function openDataClear() {
    state.lastFocusBeforeModal = document.activeElement;
    state.dataClearOpen = true;
    const root = $('#data-clear-root');
    if (root) root.hidden = false;
    syncFrameInert();
    const confirm = $('#data-clear-confirm');
    if (confirm) confirm.focus();
  }

  function closeDataClear() {
    if (!state.dataClearOpen) return;
    state.dataClearOpen = false;
    const root = $('#data-clear-root');
    if (root) root.hidden = true;
    syncFrameInert();
    if (state.lastFocusBeforeModal && typeof state.lastFocusBeforeModal.focus === 'function') {
      state.lastFocusBeforeModal.focus();
    }
    state.lastFocusBeforeModal = null;
  }

  async function confirmDataClear() {
    const btn = $('#data-clear-confirm');
    if (btn) btn.disabled = true;
    try {
      await invoke('clear_data');
      resetMetricsPage();
      closeDataClear();
      const d = state.data;
      d.search = '';
      d.filter = 'all';
      d.page = 1;
      d.items = [];
      d.total = 0;
      const search = $('#data-search');
      if (search) search.value = '';
      showToast('ok', t('Data dihapus'), t('Semua riwayat lokal telah dihapus.'));
      await loadData();
      if (activeView() === 'metrics') await loadMetrics();
    } catch (err) {
      showToast(
        'error',
        t('Gagal menghapus data'),
        apiErrorText(err, 'Data tidak dapat dihapus. Coba lagi.'),
      );
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- provider models (add / remove) ---------------- */

  function openModelAdd(providerId) {
    const provider = providerById(providerId);
    if (!provider) return;
    state.lastFocusBeforeModel = document.activeElement;
    state.modelAddProvider = provider.id;
    state.modelAddOpen = true;
    const root = $('#model-add-root');
    if (root) root.hidden = false;
    syncFrameInert();
    const title = $('#model-add-title');
    if (title) title.textContent = t('Tambah model');
    const desc = $('#model-add-desc');
    if (desc)
      desc.textContent = t('Model baru untuk {provider}. Nama model harus unik.', {
        provider: provider.name || 'Provider',
      });
    const input = $('#model-add-input');
    if (input) {
      input.value = '';
      input.placeholder = 'model-name';
      input.setAttribute('aria-label', t('Nama model'));
    }
    formError($('#model-add-error'), '');
    renderKeys();
    if (input) input.focus();
  }

  function closeModelAdd() {
    if (!state.modelAddOpen) return;
    state.modelAddOpen = false;
    const root = $('#model-add-root');
    if (root) root.hidden = true;
    syncFrameInert();
    state.modelAddProvider = null;
    const prev = state.lastFocusBeforeModel;
    state.lastFocusBeforeModel = null;
    if (prev && typeof prev.focus === 'function' && prev.isConnected) prev.focus();
  }

  async function submitModelAdd() {
    const providerId = state.modelAddProvider;
    const input = $('#model-add-input');
    const errEl = $('#model-add-error');
    if (!providerId || !input) return;
    const provider = providerById(providerId);
    const model = input.value.trim();
    if (!model) {
      formError(errEl, t('Model wajib diisi.'));
      input.focus();
      return;
    }
    if (model.length > 120 || /\s/.test(model)) {
      formError(errEl, t('Nama model tidak boleh mengandung spasi (maksimal 120 karakter).'));
      input.focus();
      return;
    }
    if (provider && providerModelList(provider).includes(model)) {
      formError(errEl, t('Model ini sudah ada di provider.'));
      input.focus();
      return;
    }
    const btn = $('#model-add-submit');
    if (btn) btn.disabled = true;
    formError(errEl, '');
    try {
      const status = await invoke('add_provider_model', { id: providerId, model });
      applyStatus(status);
      closeModelAdd();
      showToast(
        'ok',
        t('Model ditambahkan'),
        t('Model baru tersimpan dan tersedia di halaman Model.'),
      );
      renderAll();
    } catch (err) {
      const code = errText(err);
      let message = apiErrorText(err, 'Model tidak dapat ditambahkan.');
      if (code.includes('MODEL_EXISTS')) message = t('Model ini sudah ada di provider.');
      else if (code.includes('MODEL_LIMIT'))
        message = t('Batas model provider tercapai (maksimal 16).');
      else if (code.includes('MODEL_INVALID'))
        message = t('Nama model tidak boleh mengandung spasi (maksimal 120 karakter).');
      else if (code.includes('NOT_FOUND')) message = t('Provider tidak ditemukan.');
      formError(errEl, message);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openModelRemove(providerId, model) {
    const provider = providerById(providerId);
    if (!provider || !model) return;
    state.lastFocusBeforeModel = document.activeElement;
    state.modelRemoveTarget = { provider: providerId, model };
    state.modelRemoveOpen = true;
    const root = $('#model-remove-root');
    if (root) root.hidden = false;
    syncFrameInert();
    const name = $('#model-remove-name');
    if (name) name.textContent = model;
    const prov = $('#model-remove-provider');
    if (prov) prov.textContent = provider.name || 'Provider';
    const confirm = $('#model-remove-confirm');
    if (confirm) confirm.focus();
  }

  function closeModelRemove() {
    if (!state.modelRemoveOpen) return;
    state.modelRemoveOpen = false;
    const root = $('#model-remove-root');
    if (root) root.hidden = true;
    syncFrameInert();
    state.modelRemoveTarget = null;
    const prev = state.lastFocusBeforeModel;
    state.lastFocusBeforeModel = null;
    if (prev && typeof prev.focus === 'function' && prev.isConnected) prev.focus();
  }

  async function confirmModelRemove() {
    const target = state.modelRemoveTarget;
    if (!target) return;
    const btn = $('#model-remove-confirm');
    if (btn) btn.disabled = true;
    try {
      const status = await invoke('remove_provider_model', {
        id: target.provider,
        model: target.model,
      });
      applyStatus(status);
      closeModelRemove();
      showToast('ok', t('Model dihapus'), t('Model dikeluarkan dari provider dan rotasi.'));
      renderAll();
    } catch (err) {
      const code = errText(err);
      let message = apiErrorText(err, 'Model tidak dapat dihapus.');
      if (code.includes('MODEL_LAST')) message = t('Minimal satu model harus tersisa di provider.');
      else if (code.includes('NOT_FOUND')) message = t('Model tidak ditemukan.');
      showToast('error', t('Model tidak dapat dihapus'), message);
      closeModelRemove();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- metrics ---------------- */

  let metricsSearchTimer = 0;
  let metricsReloadTimer = 0;

  function metricsFormatTime(ts) {
    return dataFormatTime(ts);
  }
  function metricsOutcomeBadge(outcome) {
    return dataOutcomeBadge(outcome);
  }
  function metricsLatency(ms) {
    return dataLatency(ms);
  }
  function compactNumber(n) {
    const v = Number(n) || 0;
    try {
      const loc = I18n ? I18n.locale() : 'id-ID';
      if (v < 10000) return new Intl.NumberFormat(loc).format(v);
      return new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 }).format(
        v,
      );
    } catch (_) {
      return String(v);
    }
  }
  let metricsLastPages = 1;
  function metricsPages(liveCount = 0) {
    const m = state.metricsPage;
    return Math.max(1, Math.ceil((Number(m.total || 0) + liveCount) / m.pageSize));
  }
  function routerRows() {
    const rows = [];
    const ai = (state.aiModels || []).filter((m) => m.enabled);
    const stt = (state.sttModels || []).filter((m) => m.enabled);
    ai.forEach((m, i) =>
      rows.push({
        key: m.id,
        model: m.model,
        format: modelFormat(m),
        role: 'translate',
        label: i === 0 ? t('Terjemahan') : t('Cadangan'),
      }),
    );
    stt.forEach((m) => {
      const fmt = modelFormat(m);
      rows.push({
        key: m.id,
        model: m.model,
        format: fmt,
        role: 'stt',
        label: formatLabel({ format: `stt-${fmt}` }),
      });
    });
    return rows;
  }
  function roleClass(role) {
    return role === 'compose' ? 'is-compose' : role === 'stt' ? 'is-stt' : 'is-translate';
  }
  function roleText(role) {
    return t(ROLE_TEXT[role] || role || '—');
  }

  // Lay the gateway diagram out from measured node boxes so links always meet
  // the node edges, whatever the model name length or the sidebar width.
  // Zoom is a CSS transform on the stage contents around its centre, so the
  // layout always computes in unscaled pixels; offsetWidth stays unzoomed.
  function layoutRouter(stage, svg, nodes, routes) {
    if (!stage || !svg || !nodes) return null;
    const W = Math.max(320, Math.round(stage.clientWidth || 720));
    const H = Math.max(180, Math.round(stage.clientHeight || 300));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const compact = W < 560;
    const leftX = compact ? 44 : 64;
    const routerX = Math.round(W * 0.44);
    const rightX = W - (compact ? 10 : 18);
    const count = Math.max(1, routes.length);
    // Keep top and bottom models in a tighter band around the gateway so the
    // links fan out as arcs instead of spreading flat across the whole stage.
    const spacing = count <= 1 ? 0 : Math.min(56, (H - 72) / (count - 1));
    const top = H / 2 - ((count - 1) * spacing) / 2;
    // 1) Insert nodes (measure pass): gateway + router centred, model nodes
    //    anchored at their right edge so the column is flush right. The zoom
    //    dock is a sibling inside the stage (not inside #router-nodes), so it
    //    is not wiped when nodes re-render.
    nodes.innerHTML =
      `<div class="router-node is-gateway" style="left:${leftX}px;top:${H / 2}px">${icon('signal')}<span>Sela</span></div>` +
      `<div class="router-node is-router" style="left:${routerX}px;top:${H / 2}px">${icon('gauge')}<span>${escapeHtml(t('Gateway'))}</span></div>` +
      routes
        .map((row, i) => {
          const y = top + i * spacing;
          const cls = row.role === 'stt' ? ' is-stt' : row.role === 'compose' ? ' is-compose' : '';
          return `<div class="router-node is-route${cls}" data-route-node="${i}" data-y="${y}" style="left:${rightX}px;top:${y}px" title="${escapeHtml(row.model)}">${brandSvg(row.format)}<span>${escapeHtml(shortModel(row.model))}</span></div>`;
        })
        .join('');
    // 2) Measure each model node, then pin its left edge at rightX - width.
    const nodeEls = Array.from(nodes.querySelectorAll('.router-node.is-route'));
    const widths = nodeEls.map((el) => {
      const width = el.offsetWidth;
      const y = Number(el.dataset.y || 0);
      el.style.left = `${Math.round(rightX - width)}px`;
      el.style.top = `${y}px`;
      el.classList.add('is-anchored');
      return width;
    });
    // 3) Draw the links from the real box edges.
    const gatewayW = nodes.querySelector('.router-node.is-gateway').offsetWidth;
    const routerW = nodes.querySelector('.router-node.is-router').offsetWidth;
    const paths = [];
    paths.push(`M ${leftX + gatewayW / 2} ${H / 2} L ${routerX - routerW / 2} ${H / 2}`);
    const linkMarkup = [`<path class="router-link" d="${paths[0]}" />`];
    routes.forEach((row, i) => {
      const y = top + i * spacing;
      const endLeft = Math.round(rightX - (widths[i] || 0));
      const rise = Math.abs(y - H / 2);
      const span = endLeft - (routerX + routerW / 2);
      // Outer rows arc out more strongly; the middle stays gently curved.
      const bend = Math.max(28, Math.min(span * 0.55, rise * 1.1 + span * 0.22));
      const d = `M ${routerX + routerW / 2} ${H / 2} C ${routerX + routerW / 2 + bend} ${H / 2}, ${endLeft - bend} ${y}, ${endLeft} ${y}`;
      paths.push(d);
      linkMarkup.push(
        `<path class="router-link${row.hits > 0 ? ' is-active' : ''}" data-route-link="${i}" d="${d}" />`,
      );
    });
    const linksEl = svg.querySelector('.router-links');
    if (linksEl) linksEl.innerHTML = linkMarkup.join('');
    svg._routes = routes;
    svg._paths = paths;
    return { W, H };
  }

  function renderRouterInto(stage, svgId, linksId, nodesId) {
    const svg = $(svgId);
    const links = $(linksId);
    const nodes = $(nodesId);
    if (!svg || !links || !nodes) return;
    const routes = routerRows().map((row) => ({
      ...row,
      hits: Number((state.metricsPage.hits || {})[`${row.role}:${row.model}`] || 0),
    }));
    // Zoom: scale the stage's contents around the stage centre. The stage's
    // own box (and the layout math) stays at 100%, so links still meet nodes.
    const zoom = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, Number(state.zoom && state.zoom.router) || 1),
    );
    stage.style.setProperty('--router-zoom', String(zoom));
    stage.classList.toggle('is-zoomed', Math.abs(zoom - 1) > 1e-6);
    layoutRouter(stage, svg, nodes, routes);
    syncZoomDocks('router');
    if (window.SelaGatewayScene)
      window.SelaGatewayScene.sync({ fullscreen: state.routerFullscreen });
  }

  function renderRouter() {
    if (state.routerFullscreen) {
      renderRouterInto(
        $('#router-stage-full'),
        '#router-svg-full',
        '#router-links-full',
        '#router-nodes-full',
      );
      return;
    }
    renderRouterInto($('#router-stage'), '#router-svg', '#router-links', '#router-nodes');
  }

  function pulseRoute(svg, routeIndex, role) {
    if (!svg || !svg._paths || !svg._paths[routeIndex]) return null;
    if (motionReduced()) return null;
    const d = svg._paths[routeIndex];
    const isGateway = routeIndex === 0;
    const dur = isGateway ? 520 : 780;
    try {
      const pulse = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      pulse.setAttribute('r', '3.4');
      pulse.setAttribute('class', `router-pulse ${roleClass(role)} is-flying`);
      pulse.style.offsetPath = `path("${d}")`;
      pulse.style.offsetRotate = '0deg';
      pulse.style.animation = `router-fly ${dur}ms var(--ease) both`;
      const group = state.routerFullscreen ? $('#router-pulses-full') : $('#router-pulses');
      if (!group) return null;
      group.appendChild(pulse);
      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        pulse.remove();
      };
      pulse.addEventListener('animationend', cleanup);
      setTimeout(cleanup, dur + 160);
      return pulse;
    } catch (_) {
      return null;
    }
  }

  function routerPulseFor(role, model) {
    const svg = state.routerFullscreen ? $('#router-svg-full') : $('#router-svg');
    if (!svg || !svg._routes) return null;
    const rows = svg._routes;
    // Gateway segment for every call; the model segment matches the role/model.
    pulseRoute(svg, 0, role);
    const idx = rows.findIndex(
      (r) => r.role === role && (model === r.model || (role === 'stt' && r.role === 'stt')),
    );
    const target = idx >= 0 ? idx : rows.findIndex((r) => r.model === model);
    if (target >= 0) return pulseRoute(svg, target + 1, role);
    return null;
  }

  function renderMetricsKpis() {
    const totals = state.metricsPage.totals || {
      calls: 0,
      ok: 0,
      errors: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
    const m = state.metricsPage;
    const live = m.live || [];
    const liveCalls = live.length;
    setText($('#metric-calls'), compactNumber(Number(totals.calls || 0) + liveCalls));
    setText($('#metric-calls-note'), t('{n} gagal', { n: Number(totals.errors || 0) }));
    setText(
      $('#metric-in'),
      compactNumber(
        Number(totals.inputTokens || 0) +
          live.reduce((a, r) => a + (Number(r.inputTokens ?? r.input_tokens) || 0), 0),
      ),
    );
    setText(
      $('#metric-out'),
      compactNumber(
        Number(totals.outputTokens || 0) +
          live.reduce((a, r) => a + (Number(r.outputTokens ?? r.output_tokens) || 0), 0),
      ),
    );
    // STT is billed by audio duration (per second), not tokens: show audio seconds
    // and the call/error count next to it.
    const liveStt = live.filter((r) => r.role === 'stt');
    const sttCalls = (Number(totals.sttCalls) || 0) + liveStt.length;
    const sttAudioMs =
      (Number(totals.sttAudioMs) || 0) +
      liveStt.reduce((a, r) => a + (Number(r.audioMs ?? r.audio_ms) || 0), 0);
    setText($('#metric-stt'), sttCalls > 0 ? compactNumber(Math.round(sttAudioMs / 1000)) : '0');
    setText(
      $('#metric-stt-note'),
      t('{n} panggilan · {m} gagal', {
        n: sttCalls,
        m:
          (Number(totals.sttErrors) || 0) +
          liveStt.filter((r) => r.outcome && r.outcome !== 'ok').length,
      }),
    );
    renderLatencyPercentiles();
  }

  const LATENCY_KEYS = [
    ['p50Ms', '50', 'P50', 'var(--success)'],
    ['p75Ms', '75', 'P75', '#8ab33c'],
    ['p90Ms', '90', 'P90', 'var(--warning)'],
    ['p95Ms', '95', 'P95', '#e8703f'],
    ['p99Ms', '99', 'P99', 'var(--danger)'],
  ];

  /* Zoom controls: one shared factor per target ('router' | 'latency'), applied
     to every dock bound to it (card and fullscreen). The dock sits at the left
     edge of the gateway and the right edge of the percentile chart; zoom is a
     transform around the centre, so layout math stays at 100%. */
  const ZOOM_MIN = 0.6,
    ZOOM_MAX = 2.4,
    ZOOM_STEP = 0.2;
  const ZOOM_TARGETS = { router: 'Gateway', latency: 'Distribusi latensi' };

  function zoomValue(target) {
    return Math.round((Number(state.zoom && state.zoom[target]) || 1) * 100);
  }
  function applyZoom(target) {
    syncZoomDocks(target);
    if (target === 'latency') {
      renderLatencyFullscreen();
    } else if (target === 'router') {
      renderRouter();
    }
  }
  function setZoom(target, value) {
    if (!Object.prototype.hasOwnProperty.call(ZOOM_TARGETS, target)) return;
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(Number(value) * 100) / 100));
    state.zoom = state.zoom || {};
    state.zoom[target] = next;
    applyZoom(target);
  }
  function zoomStep(target, step) {
    if (step === 'reset') return setZoom(target, 1);
    const cur = Number(state.zoom && state.zoom[target]) || 1;
    setZoom(target, step === 'in' ? cur + ZOOM_STEP : cur - ZOOM_STEP);
  }

  function renderLatencyPercentiles() {
    const m = state.metricsPage;
    const p = m.latencyPercentiles || {};
    const samples = Number(p.samples) || 0;
    const p99 = Number(p.p99Ms) || 0;
    for (const [k, pct, label] of LATENCY_KEYS) {
      const val = Number(p[k]) || 0;
      const id = '#lat-p' + pct;
      setText($(id), samples > 0 ? String(val) : '—');
      const cell = $(id)?.closest('.latency-cell');
      const bar = cell ? cell.querySelector('.latency-bar i') : null;
      if (bar)
        bar.style.setProperty(
          '--w',
          samples > 0 && p99 > 0
            ? `${Math.round(Math.max(0, Math.min(1, val / p99)) * 100)}%`
            : '0%',
        );
      if (cell)
        cell.title =
          samples > 0 ? t('{label}: {n} ms', { label, n: val }) : t('Belum ada sampel latensi.');
    }
    const samplesText = t(samples === 1 ? '1 sampel' : '{n} sampel', { n: samples });
    // The card header has no samples label any more (it is the fullscreen button);
    // keep the count in the card's accessible description and the fullscreen header.
    const card = $('#latency-percentiles');
    // The card is already named by aria-labelledby (the visible title); a
    // second aria-label would be ignored, so the sample count goes into a
    // visually hidden element referenced by aria-describedby instead.
    if (card) {
      let desc = document.getElementById('latency-samples-desc');
      if (!desc) {
        desc = document.createElement('span');
        desc.id = 'latency-samples-desc';
        desc.className = 'sr-only';
        card.appendChild(desc);
        card.setAttribute('aria-describedby', 'latency-samples-desc');
      }
      desc.textContent = samplesText;
    }
    const expand = $('#latency-expand');
    if (expand) expand.title = `${t('Tampilan penuh')} · ${samplesText}`;
    // Zoom controls live only in the fullscreen chart; the inline strip is fixed.
    syncZoomDocks('latency');
    renderLatencyFullscreen(p, samples, samplesText);
  }

  function syncZoomDocks(target) {
    const z = Number(state.zoom && state.zoom[target]) || 1;
    const pct = zoomValue(target);
    const label = t(ZOOM_TARGETS[target] || target);
    $$(`.zoom-dock[data-zoom-target="${target}"]`).forEach((dock) => {
      const out = dock.querySelector('[data-zoom-step="out"]');
      const reset = dock.querySelector('[data-zoom-step="reset"]');
      const val = dock.querySelector('.zoom-value');
      if (out) out.disabled = z <= ZOOM_MIN + 1e-6;
      if (reset) reset.disabled = Math.abs(z - 1) < 1e-6;
      if (val) val.textContent = `${pct}%`;
      dock.querySelectorAll('[data-zoom-step]').forEach((btn) => {
        const step = btn.dataset.zoomStep;
        const verb =
          step === 'in' ? t('Perbesar') : step === 'out' ? t('Perkecil') : t('Reset zoom');
        btn.title = `${verb} · ${label}`;
        btn.setAttribute(
          'aria-label',
          step === 'in'
            ? `${t('Perbesar')} ${label}`
            : step === 'out'
              ? `${t('Perkecil')} ${label}`
              : `${t('Reset zoom')} ${label}`,
        );
      });
    });
  }

  function renderLatencyFullscreen(pArg, samplesArg, samplesTextArg) {
    const root = $('#latency-fullscreen');
    if (!root || root.hidden) return;
    const m = state.metricsPage;
    const p = pArg || m.latencyPercentiles || {};
    const samples = samplesArg != null ? Number(samplesArg) || 0 : Number(p.samples) || 0;
    const samplesText =
      samplesTextArg != null
        ? samplesTextArg
        : t(samples === 1 ? '1 sampel' : '{n} sampel', { n: samples });
    setText($('#latency-fullscreen-samples'), samplesText);
    const svg = $('#latency-chart-svg');
    const grid = $('#latency-chart .latency-chart-grid');
    const plot = $('#latency-chart-plot');
    const chart = $('#latency-chart');
    const legend = $('#latency-legend');
    if (!svg || !grid || !legend) return;
    const vals = LATENCY_KEYS.map(([k, pct]) => ({
      pct,
      label: 'P' + pct,
      value: Number(p[k]) || 0,
    }));
    // Percentile rail: one hairline-divided card, each cell a quiet label + figure
    // marked with its own percentile colour; the chart carries the shape.
    legend.innerHTML = LATENCY_KEYS.map(([, pct, label, colour]) => {
      const value = vals.find((v) => v.pct === pct).value;
      return `<li class="latency-fs-card" data-p="${pct}"><span class="latency-legend-top"><i style="background:${colour}"></i>${escapeHtml(label)}</span><strong>${samples > 0 ? escapeHtml(String(value)) : '—'}${samples > 0 ? ' <small>ms</small>' : ''}</strong></li>`;
    }).join('');
    // Zoom is a transform on the plot wrapper around the card's centre; the
    // SVG keeps its native viewBox (based on the unscaled box) so text stays crisp.
    const zoom = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, Number(state.zoom && state.zoom.latency) || 1),
    );
    if (plot) plot.style.setProperty('--chart-zoom', String(zoom));
    if (plot) plot.classList.toggle('is-zoomed', Math.abs(zoom - 1) > 1e-6);
    // Empty-state message inside the chart frame when there is nothing to plot.
    let emptyEl = $('#latency-chart-empty');
    if (samples === 0) {
      svg.innerHTML = '';
      grid.innerHTML = '';
      if (!emptyEl && chart) {
        emptyEl = document.createElement('div');
        emptyEl.id = 'latency-chart-empty';
        emptyEl.className = 'latency-fullscreen-empty';
        chart.appendChild(emptyEl);
      }
      if (emptyEl) emptyEl.textContent = t('Belum ada sampel latensi.');
      return;
    }
    if (emptyEl) emptyEl.remove();
    // Chart: 5 points on a smooth line, y scaled 0..max (p99 padded 12%), x evenly spaced.
    // The viewBox uses the plot's real pixel size so dots and labels stay round
    // and undistorted at any window size; grid lines use the same px paddings.
    // offsetWidth/Height are the untransformed layout size: getBoundingClientRect()
    // would include the CSS chart-zoom scale and leave a scaled viewBox behind.
    const W = Math.max(320, Math.round(plot ? plot.offsetWidth : 0) || 1000);
    const H = Math.max(160, Math.round(plot ? plot.offsetHeight : 0) || 400);
    const compact = W < 560;
    const padL = compact ? 48 : 64,
      padR = compact ? 14 : 24,
      padT = 28,
      padB = 30;
    const max = Math.max(1, vals[4].value * 1.12);
    const x = (i) => padL + (i * (W - padL - padR)) / (vals.length - 1);
    const y = (v) => H - padB - (v / max) * (H - padT - padB);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    // Y grid labels (max, max/2, 0) built as HTML for crisp text; the 0 line sits above
    // the x labels via the grid's bottom inset, so the two never overlap.
    grid.style.inset = `${padT}px ${padR}px ${padB}px ${padL}px`;
    grid.innerHTML = [max, max / 2, 0].map((v) => `<span>${Math.round(v)} ms</span>`).join('');
    const pts = vals.map((v, i) => [x(i), y(v.value)]);
    // Smooth curve through the points (Catmull-Rom -> cubic Bezier).
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)],
        p1 = pts[i],
        p2 = pts[i + 1],
        p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${p2[0]} ${p2[1]}`;
    }
    const fs = compact ? 10 : W >= 1600 ? 13 : 11;
    const r = compact ? 4.5 : W >= 1600 ? 7 : 5.5;
    const dots = pts
      .map(
        ([px, py], i) =>
          `<circle class="latency-chart-dot" cx="${px}" cy="${py}" r="${r}" fill="${LATENCY_KEYS[i][3]}"/>`,
      )
      .join('');
    const xlabels = pts
      .map(
        ([px], i) =>
          `<text class="latency-chart-label" x="${px}" y="${H - padB + 20}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}" font-size="${fs}">${LATENCY_KEYS[i][2]}</text>`,
      )
      .join('');
    // Value labels: edges anchor outward so the first/last never clip; when neighbours
    // sit close (narrow screens or a flat tail like P95/P99) stack every other label
    // above the dot and the rest below it so they stay readable.
    const minGap = compact ? 56 : 64;
    const crowded = pts.some((p, i) => i > 0 && Math.abs(p[0] - pts[i - 1][0]) < minGap);
    const ylabels = pts
      .map(([px, py], i) => {
        const anchor = i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle';
        const tx = i === 0 ? px : i === pts.length - 1 ? Math.min(W - padR + 6, px + 10) : px;
        const below = crowded && i % 2 === 1;
        const ty = below ? Math.min(H - padB - 6, py + r + 16) : Math.max(padT + 4, py - r - 8);
        return `<text class="latency-chart-value" x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="${fs}">${vals[i].value} ms</text>`;
      })
      .join('');
    svg.innerHTML = `<path class="latency-chart-line" d="${d}" stroke="var(--muted)" stroke-opacity="0.55"/>${dots}${xlabels}${ylabels}`;
  }

  function openLatencyFullscreen() {
    state.latencyFullscreen = true;
    state.lastFocusBeforeLatency = document.activeElement;
    const root = $('#latency-fullscreen');
    if (root) {
      root.hidden = false;
      root.setAttribute('aria-modal', 'true');
    }
    const frame = $('.app-frame');
    if (frame) frame.inert = true;
    syncFrameInert();
    renderLatencyPercentiles();
    const close = $('#latency-fullscreen-close');
    if (close) close.focus();
  }
  function closeLatencyFullscreen() {
    if (!state.latencyFullscreen) return;
    state.latencyFullscreen = false;
    const root = $('#latency-fullscreen');
    if (root) {
      root.hidden = true;
      root.removeAttribute('aria-modal');
    }
    syncFrameInert();
    const back =
      state.lastFocusBeforeLatency && state.lastFocusBeforeLatency.focus
        ? state.lastFocusBeforeLatency
        : $('#latency-expand');
    state.lastFocusBeforeLatency = null;
    if (back && back.isConnected) back.focus();
  }

  // Usage rows store the provider's routing prefix (`google`, `deepseek`, a
  // custom `prefix`), not always its internal id: resolve by id first, then
  // by prefix, then by the model name so every row wears its own brand mark.
  function rowProviderMark(row) {
    const provider =
      providerById(row.provider) ||
      (state.providers || []).find((p) => p.prefix === row.provider) ||
      null;
    const model = String(row.model || '').toLowerCase();
    const inferred = /^(whisper|gpt-|tts-|transcribe)/.test(model)
      ? 'openai'
      : model.startsWith('claude')
        ? 'anthropic'
        : model.startsWith('deepseek')
          ? 'deepseek'
          : model.startsWith('nova') || model.startsWith('aura')
            ? 'deepgram'
            : model.startsWith('gemini')
              ? 'google'
              : '';
    const format = provider
      ? formatOf(provider)
      : FORMAT_LOGO[row.format]
        ? row.format
        : inferred || 'google';
    const name =
      row.providerName ||
      (provider && provider.name) ||
      (row.provider === 'google' ? 'Google AI Studio' : row.provider || '—');
    return { provider, format, name };
  }

  function metricsRowHtml(row) {
    const badge = metricsOutcomeBadge(row.outcome);
    const role = String(row.role || 'translate');
    const { format, name: providerName } = rowProviderMark(row);
    const lat = metricsLatency(row.latencyMs);
    const latencyCls = lat === '—' ? 'data-cell-nowrap data-muted' : 'data-cell-nowrap';
    // STT rows bill by audio seconds, not tokens: show "—" for token columns
    // and the audio duration in the Audio column (AI rows show "—" there).
    const stt = role === 'stt';
    const tokensIn = stt ? '—' : compactNumber(row.inputTokens);
    const tokensOut = stt ? '—' : compactNumber(row.outputTokens);
    const audioMs = Number(row.audioMs) || 0;
    const audio =
      stt && audioMs > 0
        ? `${audioMs / 1000 >= 10 ? Math.round(audioMs / 1000) : (audioMs / 1000).toFixed(1)} ${t('dtk')}`
        : '—';
    const audioCls =
      stt && audioMs > 0 ? 'data-cell-nowrap num' : 'data-cell-nowrap num data-muted';
    return `<tr>
      <td class="data-cell-nowrap">${escapeHtml(metricsFormatTime(row.ts))}</td>
      <td><div class="metrics-model">${avatarHtml(format, true)}<span title="${escapeHtml(providerName + ' · ' + (row.model || ''))}">${escapeHtml(shortModel(row.model || '—'))}</span></div></td>
      <td><span class="tag ${roleClass(role) === 'is-stt' ? 'tag-ok' : roleClass(role) === 'is-compose' ? 'tag-muted' : 'tag-warm'}">${escapeHtml(roleText(role))}</span></td>
      <td class="num${stt ? ' data-muted' : ''}">${escapeHtml(tokensIn)}</td>
      <td class="num${stt ? ' data-muted' : ''}">${escapeHtml(tokensOut)}</td>
      <td class="${audioCls}">${escapeHtml(audio)}</td>
      <td class="${latencyCls}">${escapeHtml(lat)}</td>
      <td><span class="tag ${badge.cls}">${escapeHtml(badge.text)}</span></td>
    </tr>`;
  }

  function renderMetrics() {
    const m = state.metricsPage;
    const body = $('#metrics-body');
    if (!body) return;
    const mSearch = $('#metrics-search');
    if (mSearch) {
      mSearch.placeholder = t('Cari model, provider, atau kunci…');
      if (mSearch.value !== m.search) mSearch.value = m.search;
    }
    // The metrics DOM is heavy (router SVG + table); build it only while visible.
    if (activeView() !== 'metrics') return;
    renderMetricsKpis();
    const liveRows = (m.live || []).filter((row) => {
      if (m.role !== 'all' && row.role !== m.role) return false;
      if (m.status === 'ok' && row.outcome !== 'ok') return false;
      if (m.status === 'error' && row.outcome === 'ok') return false;
      if (m.search) {
        const hay =
          `${row.provider || ''} ${row.model || ''} ${row.providerName || ''}`.toLowerCase();
        if (!hay.includes(m.search.toLowerCase())) return false;
      }
      return true;
    });
    // Live rows sit on page 1 only; the DB pages shift by their count instead.
    const total = Number(m.total || 0);
    const shownPages = metricsPages(m.page <= 1 ? liveRows.length : 0);
    const page = Math.min(Math.max(1, m.page), shownPages);
    const liveOnPage = page === 1 ? liveRows.length : 0;
    const pages = metricsPages(liveOnPage);
    metricsLastPages = pages;
    const items = page === 1 ? [...liveRows, ...(m.items || [])] : m.items || [];
    const hasRows = items.length > 0;
    body.innerHTML = hasRows ? items.map(metricsRowHtml).join('') : '';
    const empty = $('#metrics-empty');
    const wrap = $('#metrics-table')?.closest('.data-table-wrap');
    if (empty) empty.hidden = hasRows;
    if (wrap) wrap.hidden = !hasRows;
    if (!hasRows) {
      const filtered = Boolean(m.search) || m.role !== 'all' || m.status !== 'all';
      setText(
        $('#metrics-empty-title'),
        t(filtered ? 'Tidak ada hasil yang cocok.' : 'Belum ada panggilan.'),
      );
      setText(
        $('#metrics-empty-text'),
        t(
          filtered
            ? 'Ubah kata kunci pencarian atau filter untuk melihat metrik lain.'
            : 'Setiap panggilan model untuk terjemahan, compose, dan Speech-to-Text akan tercatat di sini.',
        ),
      );
    }
    const shownTotal = total + liveOnPage;
    const from = hasRows ? (page - 1) * m.pageSize + 1 : 0;
    const visibleCount = Math.min(items.length, m.pageSize);
    const to = hasRows ? Math.min(shownTotal, from + visibleCount - 1) : 0;
    setText(
      $('#metrics-summary'),
      t('Menampilkan {from}–{to} dari {total}', {
        from,
        to: Math.max(to, from),
        total: shownTotal,
      }),
    );
    setText($('#metrics-page-label'), t('Halaman {page} dari {pages}', { page, pages }));
    const atStart = !hasRows || page <= 1;
    const atEnd = !hasRows || page >= pages;
    const nav = (name, disabled) => {
      const btn = $(`[data-metrics-nav="${name}"]`);
      if (!btn) return;
      btn.disabled = disabled;
      const label = t(
        {
          first: 'Halaman pertama',
          prev: 'Halaman sebelumnya',
          next: 'Halaman berikutnya',
          last: 'Halaman terakhir',
        }[name],
      );
      btn.setAttribute('aria-label', label);
      btn.title = label;
    };
    nav('first', atStart);
    nav('prev', atStart);
    nav('next', atEnd);
    nav('last', atEnd);
    renderRouter();
  }

  async function loadMetrics() {
    const m = state.metricsPage;
    const seq = ++m.seq;
    try {
      const query = {
        search: m.search,
        role: m.role,
        status: m.status,
        page: m.page,
        pageSize: m.pageSize,
      };
      const res = await invoke('metrics_list', { query });
      if (seq !== m.seq) return;
      m.items = Array.isArray(res && res.items) ? res.items : [];
      m.total = Number(res && res.total) || 0;
      m.totals =
        res && res.totals
          ? {
              calls: Number(res.totals.calls) || 0,
              ok: Number(res.totals.ok) || 0,
              errors: Number(res.totals.errors) || 0,
              inputTokens: Number(res.totals.inputTokens) || 0,
              outputTokens: Number(res.totals.outputTokens) || 0,
              sttCalls: Number(res.totals.sttCalls) || 0,
              sttOk: Number(res.totals.sttOk) || 0,
              sttErrors: Number(res.totals.sttErrors) || 0,
              sttAvgMs: Number(res.totals.sttAvgMs) || 0,
              sttAudioMs: Number(res.totals.sttAudioMs) || 0,
            }
          : m.totals;
      m.latencyPercentiles =
        res && res.latencyPercentiles
          ? res.latencyPercentiles
          : { p50Ms: 0, p75Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, samples: 0 };
      m.page = Math.min(Math.max(1, Number(res && res.page) || m.page), metricsPages());
      // The reloaded page/totals already include these rows; keeping them as
      // live rows would duplicate table lines and double-count KPIs.
      m.live = [];
    } catch (err) {
      if (seq !== m.seq) return;
      showToast('error', t('Gagal memuat metrik'), apiErrorText(err, 'Coba lagi.'));
    } finally {
      if (seq === m.seq) renderMetrics();
    }
  }

  function scheduleMetricsReload() {
    if (activeView() !== 'metrics') return;
    if (metricsReloadTimer) clearTimeout(metricsReloadTimer);
    metricsReloadTimer = setTimeout(() => {
      metricsReloadTimer = 0;
      loadMetrics();
    }, 350);
  }

  function onUsage(payload) {
    if (!payload) return;
    const role = String(payload.role || 'translate');
    const status = String(payload.status || 'ok');
    const model = String(payload.model || '');
    const m = state.metricsPage;
    if (model) {
      const key = `${role}:${model}`;
      m.hits[key] = (Number(m.hits[key]) || 0) + 1;
    }
    const provider =
      providerById(payload.provider) ||
      (state.providers || []).find((p) => p.prefix === payload.provider) ||
      null;
    const row = {
      id: `live-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      ts: Number(payload.at_ms) || Date.now(),
      provider: String(payload.provider || ''),
      providerName: provider ? provider.name : '',
      format: provider ? formatOf(provider) : 'google',
      model,
      role,
      outcome: status,
      latencyMs: payload.latency_ms == null ? null : Number(payload.latency_ms),
      inputTokens: Number(payload.input_tokens) || 0,
      outputTokens: Number(payload.output_tokens) || 0,
      audioMs: Number(payload.audio_ms) || 0,
    };
    // Live rows are only a bridge until the debounced reload returns the
    // persisted rows: never accumulate them while another view is open (they
    // would be prepended to a later, already complete, metrics snapshot).
    if (activeView() === 'metrics') {
      m.live = [row, ...(m.live || [])].slice(0, 50);
      renderMetrics();
      routerPulseFor(role, model);
      scheduleMetricsReload();
    }
    // Wake the gateway dot stream for a while; it idles again when calls stop.
    if (window.SelaGatewayScene) {
      try {
        window.SelaGatewayScene.pulse();
      } catch (_) {
        /* scene optional */
      }
    }
  }

  /* ---------------- settings ---------------- */

  function syncSettingsUI() {
    $$('[data-theme-choice]').forEach((b) => {
      const on = b.dataset.themeChoice === state.settings.theme;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $$('[data-motion-choice]').forEach((b) => {
      const on = b.dataset.motionChoice === state.settings.motion;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('[data-language-choice]').forEach((b) => {
      const on =
        (b.dataset.languageChoice || 'system') === (state.settings.ui_language || 'system');
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('[data-setting-toggle]').forEach((b) =>
      b.setAttribute('aria-checked', state.settings[b.dataset.settingToggle] ? 'true' : 'false'),
    );
    if (state.status) {
      setText($('#settings-version'), state.status.version || '0.0.1');
      setText($('#settings-ext-version'), state.status.extension_version || '0.0.1');
    }
  }

  /* ---------------- views ---------------- */

  function renderViews() {
    const active = activeView();
    const map = {
      onboarding: 'view-onboarding',
      live: 'view-live',
      keys: 'view-keys',
      models: 'view-models',
      metrics: 'view-metrics',
      data: 'view-data',
      settings: 'view-settings',
    };
    Object.entries(map).forEach(([name, id]) => {
      const el = document.getElementById(id);
      const on = name === active;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    if (engine) engine.setView(active);
    if (window.SelaOnboardScene) {
      if (active === 'onboarding') window.SelaOnboardScene.start();
      else window.SelaOnboardScene.stop();
    }
    if (window.SelaGatewayScene) {
      if (active === 'metrics' && !state.routerFullscreen)
        window.SelaGatewayScene.sync({ fullscreen: false });
      else if (active !== 'metrics') window.SelaGatewayScene.stop();
    }
    scheduleScrollSync();
  }

  // Scroll only when the active page genuinely overflows (harmless if not):
  // shows the overlay scrollbar on short pages with a sliver of overflow.
  // Onboarding scrolls in #main too (content is never nested in a second
  // scroller), so the same auto-hiding veil tracks it at the right edge.
  let scrollSyncRaf = 0;
  function syncScrollable() {
    scrollSyncRaf = 0;
    const main = $('#main');
    if (!main) return;
    const view = document.querySelector('.view.is-active');
    const overflow = view ? view.scrollHeight - main.clientHeight > 2 : false;
    main.dataset.scroll = overflow ? 'on' : 'off';
  }
  function scheduleScrollSync() {
    if (scrollSyncRaf) return;
    scrollSyncRaf = requestAnimationFrame(() => requestAnimationFrame(syncScrollable));
  }

  function renderAll() {
    applyLanguage();
    applyTheme();
    applySidebar();
    syncSettingsUI();
    renderChrome();
    renderViews();
    renderHero();
    renderCaption();
    renderComments(true);
    renderStats();
    renderKeys();
    renderModels();
    renderMetrics();
    renderData();
    renderSelectMenus();
    renderExtensionStatus();
    renderBanner();
    updateClock();
    updateKeyCountHint('onboard-keys', 'onboard-key-count');
    updateKeyCountHint('key-input', 'key-count-hint');
    syncFormatPlaceholders('onboard');
    syncFormatPlaceholders('provider');
    syncAllFormatPickers();
    syncZoomDocks('router');
    syncZoomDocks('latency');
    syncEngine();
  }

  function switchView(view) {
    closeExportMenu();
    if (state.providerMenu) closeProviderMenu();
    if (openSelectId) closeSelectMenu();
    if (view === 'keys' && state.view !== 'keys') {
      state.providerDetail = null;
      state.providerModels = null;
    }
    if (state.view === view) {
      renderAll();
      if (viewFor(view) === 'data') loadData();
      if (viewFor(view) === 'metrics') loadMetrics();
      return;
    }
    state.view = view;
    const main = $('#main');
    if (window.__selaHideVeil) window.__selaHideVeil(main);
    if (main) main.scrollTop = 0;
    if (engine) engine.setView(viewFor(view));
    renderAll();
    if (viewFor(view) === 'onboarding') checkExtension(false);
    if (viewFor(view) === 'data') loadData();
    if (viewFor(view) === 'metrics') loadMetrics();
  }

  /* ---------------- styled select menus ---------------- */
  // Every visible filter/select in Metrics, Data and the Data footer is a
  // styled listbox modeled on the Export menu: the native <select> stays in
  // the DOM (sr-only) as the source of truth for its change handler and
  // accessibility, while a trigger button + .menu-pop list draws the UI.
  // Options: { value, label, icon }. `onPick(value)` receives the selection.
  const selectMenus = new Map();
  let openSelectId = null;

  const SELECT_ICONS = {
    'data-source': { history: 'history', usage: 'key' },
    'data-filter-history': { all: 'layers', host: 'message', comment: 'message', draft: 'pencil' },
    'data-filter-usage': { all: 'layers', ok: 'check', quota: 'gauge', error: 'alert' },
    'data-page-size': { 10: 'list', 25: 'list', 50: 'list' },
    'metrics-role': { all: 'layers', translate: 'languages', compose: 'message', stt: 'wave' },
    'metrics-status': { all: 'layers', ok: 'check', error: 'alert' },
  };

  function selectMenuOptions(id) {
    if (id === 'data-filter') {
      const table = state.data.tab === 'usage' ? 'data-filter-usage' : 'data-filter-history';
      const raw = dataFilterOptions().map(([value, label]) => ({ value, label }));
      return raw.map((o) => ({
        ...o,
        icon: (SELECT_ICONS[table] && SELECT_ICONS[table][o.value]) || 'layers',
      }));
    }
    const select = document.getElementById(id);
    if (!select) return [];
    const icons = SELECT_ICONS[id] || {};
    return Array.from(select.options).map((o) => ({
      value: o.value,
      label: o.textContent || o.value,
      icon: icons[o.value] || 'layers',
    }));
  }

  function selectMenuValue(id) {
    const select = document.getElementById(id);
    return select ? select.value : '';
  }

  function closeSelectMenu(restoreFocus = false) {
    if (!openSelectId) return;
    const id = openSelectId;
    openSelectId = null;
    const entry = selectMenus.get(id);
    if (entry) {
      entry.menu.hidden = true;
      entry.trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) entry.trigger.focus();
    }
  }

  function openSelectMenu(id, dir = 0) {
    if (openSelectId === id) {
      closeSelectMenu(true);
      return;
    }
    if (openSelectId) closeSelectMenu();
    const entry = selectMenus.get(id);
    if (!entry || entry.trigger.disabled) return;
    openSelectId = id;
    renderSelectMenu(id);
    entry.menu.hidden = false;
    entry.trigger.setAttribute('aria-expanded', 'true');
    const items = $$('.menu-item', entry.menu);
    const checked = entry.menu.querySelector('.menu-item[aria-checked="true"]');
    // ArrowDown opens on the first option, ArrowUp on the last; a plain click
    // or Enter opens on the checked option (WAI-ARIA listbox pattern).
    const current =
      dir === 1 ? items[0] : dir === -1 ? items[items.length - 1] : checked || items[0];
    if (current) current.focus();
  }

  function renderSelectMenu(id) {
    const entry = selectMenus.get(id);
    if (!entry) return;
    const value = selectMenuValue(id);
    const options = selectMenuOptions(id);
    const active = options.find((o) => o.value === value) || options[0];
    const label = active ? active.label : '';
    entry.label.textContent = label;
    // A referenced label element carries visible text that also needs the
    // active-language translation; a raw id would leak into aria-label.
    const refEl = entry.ariaLabelledBy ? document.getElementById(entry.ariaLabelledBy) : null;
    const base = entry.ariaLabel || (refEl ? refEl.textContent.trim() : '');
    const tBase = base ? t(base) : '';
    entry.trigger.setAttribute('aria-label', tBase ? `${tBase}: ${label}` : label);
    const sig = options.map((o) => `${o.value}:${o.label}:${o.icon}`).join('|');
    if (entry.sig !== sig) {
      entry.menu.innerHTML = options
        .map(
          (o) =>
            `<button class="menu-item select-option" type="button" role="menuitemradio" aria-checked="${o.value === value ? 'true' : 'false'}" data-value="${escapeHtml(o.value)}">${icon(o.icon)}<span>${escapeHtml(o.label)}</span>${o.value === value ? icon('check', 'select-check') : ''}</button>`,
        )
        .join('');
      entry.sig = sig;
      entry.valueShown = value;
    } else {
      // The markup embeds the check icon; only rebuild when the selection
      // changed (or a check was stripped), otherwise just flip aria-checked.
      if (entry.valueShown !== value) {
        entry.sig = '';
        renderSelectMenu(id);
        return;
      }
      entry.menu.querySelectorAll('.select-option').forEach((b) => {
        const on = b.dataset.value === value;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    }
  }

  function pickSelectOption(id, value) {
    const select = document.getElementById(id);
    if (!select) return;
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    closeSelectMenu(true);
    renderSelectMenu(id);
  }

  // Build (once) the trigger + menu next to each native <select>. Static
  // optional data-sr-label keeps the accessible name of the original select.
  function ensureSelectMenus() {
    const ids = ['metrics-role', 'metrics-status', 'data-source', 'data-filter', 'data-page-size'];
    for (const id of ids) {
      if (selectMenus.has(id)) continue;
      const select = document.getElementById(id);
      if (!select) continue;
      const wrap = select.closest('.select-wrap') || select.parentElement;
      if (!wrap) continue;
      const small = select.classList.contains('data-select-sm');
      const ariaLabelledBy = select.getAttribute('aria-labelledby') || '';
      const ariaLabel = select.getAttribute('aria-label') || '';
      select.classList.remove('input', 'select-chevron', 'data-select', 'data-select-sm');
      select.classList.add('sr-only-select');
      select.setAttribute('tabindex', '-1');
      select.setAttribute('aria-hidden', 'true');
      const chevron = wrap.querySelector('.select-chevron-icon');
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = `input select-chevron select-trigger${small ? ' select-trigger-sm' : ''}`;
      trigger.dataset.selectTrigger = id;
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.innerHTML = `<span class="select-trigger-label"></span>`;
      const menu = document.createElement('div');
      menu.className = 'menu-pop select-menu';
      menu.setAttribute('role', 'menu');
      menu.dataset.selectMenu = id;
      menu.hidden = true;
      wrap.insertBefore(trigger, chevron || null);
      wrap.appendChild(menu);
      const entry = {
        id,
        select,
        wrap,
        trigger,
        menu,
        label: trigger.querySelector('.select-trigger-label'),
        ariaLabel: ariaLabel || '',
        ariaLabelledBy,
        sig: '',
      };
      selectMenus.set(id, entry);
      trigger.addEventListener('click', () => openSelectMenu(id));
      trigger.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          openSelectMenu(id, e.key === 'ArrowUp' ? -1 : 1);
        }
      });
      menu.addEventListener('click', (e) => {
        const opt = e.target.closest('.select-option');
        if (opt) pickSelectOption(id, opt.dataset.value);
      });
      menu.addEventListener('keydown', (e) => {
        const items = $$('.select-option', menu);
        const at = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const dir = e.key === 'ArrowDown' ? 1 : -1;
          const next =
            at < 0 ? (dir === 1 ? 0 : items.length - 1) : (at + dir + items.length) % items.length;
          items[next].focus();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (document.activeElement && document.activeElement.dataset.value !== undefined) {
            pickSelectOption(id, document.activeElement.dataset.value);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeSelectMenu(true);
        } else if (e.key === 'Tab') {
          closeSelectMenu();
        }
      });
    }
  }

  function renderSelectMenus() {
    if (!selectMenus.size) ensureSelectMenus();
    for (const id of selectMenus.keys()) renderSelectMenu(id);
  }

  /* ---------------- modal ---------------- */

  function setRevealed(input, btn, shown) {
    if (!input) return;
    input.classList.toggle('is-revealed', shown);
    const button = btn || document.querySelector(`[data-reveal="${input.id}"]`);
    if (!button) return;
    const use = button.querySelector('use');
    if (use) use.setAttribute('href', shown ? '#i-eye-off' : '#i-eye');
    button.setAttribute('aria-label', t(shown ? 'Sembunyikan kunci' : 'Tampilkan kunci'));
  }

  const FORMAT_OPTIONS_AI = [
    { value: 'openai', label: 'OpenAI', logo: 'b-openai' },
    { value: 'anthropic', label: 'Anthropic', logo: 'b-anthropic' },
    { value: 'google', label: 'Google', logo: 'b-google' },
    { value: 'deepseek', label: 'DeepSeek', logo: 'b-deepseek' },
  ];
  const FORMAT_OPTIONS_STT = [
    { value: 'openai', label: 'OpenAI', title: 'OpenAI Audio', logo: 'b-openai' },
    { value: 'google', label: 'Google', title: 'Google Live', logo: 'b-google' },
    { value: 'deepseek', label: 'DeepSeek', title: 'DeepSeek ASR', logo: 'b-deepseek' },
    { value: 'deepgram', label: 'Deepgram', title: 'Deepgram STT', logo: 'b-deepgram' },
  ];
  function syncFormatPicker(selectId) {
    const select = document.getElementById(selectId);
    const picker = document.querySelector(`[data-format-picker="${selectId}"]`);
    if (!select || !picker) return;
    const stt =
      selectId === 'onboard-stt-format' ||
      (selectId === 'provider-ai-format' && state.providerModal.role === 'stt');
    const options = stt ? FORMAT_OPTIONS_STT : FORMAT_OPTIONS_AI;
    // Map the select's current value (stt- prefixed when in STT mode) to an option.
    let current = select.value || options[0].value;
    if (current.startsWith('stt-')) current = current.slice(4);
    if (!options.some((o) => o.value === current)) current = options[0].value;
    const disabled = Boolean(select.disabled);
    picker.classList.toggle('is-disabled', disabled);
    picker.innerHTML = options
      .map((o) => {
        const on = o.value === current;
        const title = t(o.title || o.label);
        return `<button type="button" class="format-choice${on ? ' is-active' : ''}" role="radio" aria-checked="${on ? 'true' : 'false'}" tabindex="${on ? '0' : '-1'}" data-format-choice="${escapeHtml(selectId)}" data-value="${escapeHtml(o.value)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" ${disabled ? 'disabled' : ''}>
        <span class="provider-avatar is-sm is-${o.value}">${brandSvg(o.value)}</span>
        <span>${escapeHtml(t(o.label))}</span>
        ${on ? `<span class="format-check">${icon('check')}</span>` : ''}
      </button>`;
      })
      .join('');
  }
  function syncAllFormatPickers() {
    for (const id of ['provider-ai-format', 'onboard-ai-format', 'onboard-stt-format'])
      syncFormatPicker(id);
  }
  function setFormatValue(selectId, value) {
    const select = document.getElementById(selectId);
    if (!select || select.disabled) return;
    const stt =
      selectId === 'onboard-stt-format' ||
      (selectId === 'provider-ai-format' && state.providerModal.role === 'stt');
    // The onboarding STT select stores bare values (openai/google/deepseek);
    // only the provider-modal select uses the `stt-` prefix in STT mode.
    const prefixed = selectId === 'provider-ai-format' && stt;
    select.value = prefixed ? `stt-${value}` : value;
    autofillForFormat(selectId, value, stt);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    syncFormatPicker(selectId);
  }
  const KNOWN_AI_BASES = Object.values(AI_FORMAT_BASE);
  const KNOWN_STT_BASES = Object.values(STT_FORMAT_BASE);
  const KNOWN_AI_MODELS = Object.values(AI_FORMAT_MODEL);
  const KNOWN_STT_MODELS = Object.values(STT_FORMAT_MODEL);
  // Unique ID defaults to the provider's own name: openai, anthropic, google,
  // deepseek, deepgram. Model ids stay role-namespaced (ai/<id>/<model> or
  // stt/<id>/<model>), so an AI and an STT provider may share one slug.
  const FORMAT_PREFIX = {
    openai: 'openai',
    anthropic: 'anthropic',
    google: 'google',
    deepseek: 'deepseek',
    deepgram: 'deepgram',
  };
  // Slug for the selected provider; suffixed -2, -3, ... when another provider
  // in the same role already owns it (prefixes must stay unique per role).
  function uniquePrefix(format, role, excludeId) {
    const base = FORMAT_PREFIX[format];
    if (!base) return '';
    const taken = new Set(
      (state.providers || [])
        .filter((p) => p.id !== excludeId && (p.role || 'ai') === role)
        .map((p) => p.prefix),
    );
    if (!taken.has(base)) return base;
    for (let n = 2; n < 100; n += 1) {
      const candidate = `${base}-${n}`;
      if (!taken.has(candidate)) return candidate;
    }
    return base;
  }
  // Fill the Unique ID unless the user typed their own value.
  function autoPrefixInto(prefixEl, format, role, excludeId) {
    if (!prefixEl || prefixEl.disabled) return;
    if (prefixEl.value.trim() && prefixEl.dataset.auto !== '1') return;
    prefixEl.value = uniquePrefix(format, role, excludeId);
    prefixEl.dataset.auto = '1';
  }
  // Fill Base URL / Model (and the Unique ID when the user has not typed one)
  // with the format's default; user edits are never overwritten.
  function autofillForFormat(selectId, value, stt) {
    const map = {
      'provider-ai-format': ['#provider-ai-url', '#provider-ai-model', '#provider-prefix'],
      'onboard-ai-format': ['#onboard-ai-url', '#onboard-ai-model', '#onboard-prefix'],
      'onboard-stt-format': ['#onboard-stt-url', '#onboard-stt-model', '#onboard-stt-prefix'],
    }[selectId];
    if (!map) return;
    const urlEl = $(map[0]);
    const modelEl = $(map[1]);
    const prefixEl = $(map[2]);
    const base = stt ? STT_FORMAT_BASE[value] : AI_FORMAT_BASE[value];
    const model = stt ? STT_FORMAT_MODEL[value] : AI_FORMAT_MODEL[value];
    const known = stt ? KNOWN_STT_BASES : KNOWN_AI_BASES;
    const knownModels = stt ? KNOWN_STT_MODELS : KNOWN_AI_MODELS;
    if (urlEl && base && (!urlEl.value.trim() || known.includes(urlEl.value.trim())))
      urlEl.value = base;
    if (modelEl && model && (!modelEl.value.trim() || knownModels.includes(modelEl.value.trim())))
      modelEl.value = model;
    const role = selectId === 'provider-ai-format' ? state.providerModal.role : stt ? 'stt' : 'ai';
    const excludeId = selectId === 'provider-ai-format' ? state.providerModal.id : null;
    if (prefixEl) autoPrefixInto(prefixEl, value, role, excludeId);
  }

  function syncProviderModalForm() {
    const mode = state.providerModal.mode;
    const role = state.providerModal.role;
    const custom = mode !== 'key';
    const edit = mode === 'edit';
    const stt = role === 'stt';
    $('#provider-fields').hidden = !custom;
    $('#modal-title').textContent =
      mode === 'key'
        ? t('Tambah kunci')
        : edit
          ? t('Edit provider')
          : stt
            ? t('Tambah provider STT')
            : t('Tambah provider AI');
    $('#modal-desc').textContent =
      mode === 'key'
        ? t('Kunci baru disimpan aman dan tidak ditampilkan ulang.')
        : t('Kunci tidak pernah ditampilkan ulang. Isi kunci hanya jika ingin menggantinya.');
    $('#key-submit-label').textContent = mode === 'key' ? t('Simpan kunci') : t('Simpan provider');
    $$('[data-provider-role]').forEach((btn) => {
      const on = btn.dataset.providerRole === role;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.hidden = edit; // role is fixed after creation
    });
    $('#key-input-label').textContent = custom
      ? stt
        ? t('Kunci STT')
        : t('Kunci AI')
      : t('Kunci API');
    const hint = custom
      ? t('Pisahkan dengan koma, baris baru, titik koma, atau array')
      : t('Pisahkan dengan koma, baris baru, titik koma, atau array');
    $('#key-hint').textContent = hint;
    // Format select options depend on the role.
    const fmtSel = $('#provider-ai-format');
    if (fmtSel) {
      const current = fmtSel.dataset.pending || fmtSel.value;
      delete fmtSel.dataset.pending;
      fmtSel.innerHTML = stt
        ? `<option value="stt-openai">OpenAI Audio</option><option value="stt-google">Google Live</option><option value="stt-deepseek">DeepSeek ASR</option><option value="stt-deepgram">Deepgram</option>`
        : `<option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="google">Google</option><option value="deepseek">DeepSeek</option>`;
      const sttValid = ['stt-openai', 'stt-google', 'stt-deepseek', 'stt-deepgram'];
      const bareStt = stt ? `stt-${current}` : '';
      fmtSel.value = stt
        ? sttValid.includes(current)
          ? current
          : sttValid.includes(bareStt)
            ? bareStt
            : 'stt-openai'
        : current.startsWith('stt-')
          ? current.slice(4)
          : current;
      if (!fmtSel.value) fmtSel.value = stt ? 'stt-openai' : 'openai';
    }
    syncFormatPicker('provider-ai-format');
    syncFormatPlaceholders('provider');
  }
  function syncFormatPlaceholders(prefix) {
    const roleSel = $(`#${prefix}-ai-format`);
    let fmt = roleSel?.value || 'openai';
    if (prefix === 'provider' && state.providerModal.role === 'stt' && !fmt.startsWith('stt-'))
      fmt = 'stt-' + fmt;
    if (prefix === 'onboard' && fmt.startsWith('stt-')) fmt = fmt.slice(4);
    const stt = fmt.startsWith('stt-');
    const key = stt ? fmt.slice(4) : fmt;
    const url = $(`#${prefix}-ai-url`);
    const model = $(`#${prefix}-ai-model`);
    if (url)
      url.placeholder = stt ? STT_FORMAT_BASE[key] : AI_FORMAT_BASE[key] || AI_FORMAT_BASE.openai;
    if (model)
      model.placeholder = stt
        ? STT_FORMAT_MODEL[key]
        : AI_FORMAT_MODEL[key] || AI_FORMAT_MODEL.openai;
    const sttModelEl = $(`#${prefix}-stt-model`);
    if (sttModelEl) sttModelEl.placeholder = STT_FORMAT_MODEL[key] || STT_FORMAT_MODEL.openai;
    // Onboard custom form has two separate blocks: AI selects its own, STT its own.
    if (prefix === 'onboard') {
      const sttFmt = $('#onboard-stt-format')?.value || 'openai';
      const sttUrl = $('#onboard-stt-url');
      const sttModel = $('#onboard-stt-model');
      if (sttUrl) sttUrl.placeholder = STT_FORMAT_BASE[sttFmt] || STT_FORMAT_BASE.openai;
      if (sttModel) sttModel.placeholder = STT_FORMAT_MODEL[sttFmt] || STT_FORMAT_MODEL.openai;
    }
  }
  function updateModalFade() {
    const body = $('#modal-root .modal-body');
    if (!body) return;
    const top = body.scrollTop > 4;
    const bottom = body.scrollHeight - body.scrollTop - body.clientHeight > 4;
    const stops = [];
    stops.push(top ? 'transparent 0, #000 22px' : '#000 0');
    stops.push(bottom ? '#000 calc(100% - 22px), transparent 100%' : '#000 100%');
    const mask =
      body.scrollHeight > body.clientHeight + 1
        ? `linear-gradient(to bottom, ${stops.join(', ')})`
        : 'none';
    body.style.webkitMaskImage = mask;
    body.style.maskImage = mask;
  }

  function resetReveals(root) {
    $$('[data-reveal]', root).forEach((btn) => {
      const input = document.getElementById(btn.dataset.reveal);
      if (input) setRevealed(input, btn, false);
    });
  }

  function openModal(builtinId) {
    state.providerModal = { mode: 'key', id: null, role: 'ai', builtinId: builtinId || 'google' };
    state.lastFocusBeforeModal = document.activeElement;
    const root = $('#modal-root');
    root.hidden = false;
    syncFrameInert();
    formError($('#key-error'), '');
    const input = $('#key-input');
    input.value = '';
    resetReveals(root);
    syncProviderModalForm();
    updateKeyCountHint('key-input', 'key-count-hint');
    updateModalFade();
    input.focus();
  }

  function openProviderModal(id, role) {
    const provider = id ? providerById(id) : null;
    if (id && !provider) return;
    const r = provider ? provider.role : role || 'ai';
    state.providerModal = {
      mode: provider ? 'edit' : 'add',
      id: provider ? provider.id : null,
      role: r,
    };
    state.lastFocusBeforeModal = document.activeElement;
    const root = $('#modal-root');
    root.hidden = false;
    formError($('#key-error'), '');
    const input = $('#key-input');
    input.value = '';
    resetReveals(root);
    // Reset any disabled fields left by a previous builtin edit before the
    // form sync renders the format picker.
    [
      'provider-name',
      'provider-prefix',
      'provider-ai-format',
      'provider-ai-url',
      'provider-ai-model',
    ].forEach((fid) => {
      const el = document.getElementById(fid);
      if (el) el.disabled = false;
    });
    if (provider) {
      $('#provider-name').value = provider.name || '';
      $('#provider-prefix').value = provider.prefix || '';
      delete $('#provider-prefix').dataset.auto;
      const pf = provider.format || 'openai';
      const fmtSel = $('#provider-ai-format');
      fmtSel.dataset.pending =
        r === 'stt'
          ? pf.startsWith('stt-')
            ? pf
            : `stt-${pf}`
          : pf.startsWith('stt-')
            ? pf.slice(4)
            : pf;
      $('#provider-ai-url').value = provider.base_url || '';
      $('#provider-ai-model').value = (provider.models || []).join('\n');
    } else {
      $('#provider-name').value = '';
      $('#provider-prefix').value = '';
      delete $('#provider-prefix').dataset.auto;
      $('#provider-ai-format').value = r === 'stt' ? 'stt-openai' : 'openai';
      $('#provider-ai-url').value = '';
      $('#provider-ai-model').value = '';
    }
    syncProviderModalForm();
    syncFormatPlaceholders('provider');
    if (!provider)
      autoPrefixInto(
        $('#provider-prefix'),
        $('#provider-ai-format').value.replace(/^stt-/, ''),
        r,
        null,
      );
    if (provider) {
      // Builtin google: only keys are editable.
      $('#provider-fields').hidden = false;
      const builtin = !!provider.builtin;
      [
        'provider-name',
        'provider-prefix',
        'provider-ai-format',
        'provider-ai-url',
        'provider-ai-model',
      ].forEach((fid) => {
        const el = document.getElementById(fid);
        if (el) el.disabled = builtin;
      });
    } else {
      [
        'provider-name',
        'provider-prefix',
        'provider-ai-format',
        'provider-ai-url',
        'provider-ai-model',
      ].forEach((fid) => {
        const el = document.getElementById(fid);
        if (el) el.disabled = false;
      });
    }
    updateKeyCountHint('key-input', 'key-count-hint');
    requestAnimationFrame(updateModalFade);
    (provider ? $('#key-input') : $('#provider-name')).focus();
  }

  function splitModelLines(raw) {
    return String(raw || '')
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  function validateCustomProvider(input, editing) {
    if (!input.name) return t('Nama provider wajib diisi.');
    if (!/^[a-z][a-z0-9-]*$/.test(input.prefix || ''))
      return t('ID unik wajib diisi: huruf kecil, angka, atau tanda hubung.');
    if (!splitModelLines(input.models || input.model).length) return t('Model wajib diisi.');
    if (!editing && !detectKeys(input.keys).length)
      return t('Tempel minimal satu kunci API terlebih dahulu.');
    if (editing && input.keys && !detectKeys(input.keys).length)
      return t('Format kunci API tidak dikenali.');
    if (
      input.base_url &&
      !/^(https:\/\/|wss:\/\/|ws:\/\/(127\.0\.0\.1|localhost)|http:\/\/(127\.0\.0\.1|localhost))/i.test(
        input.base_url,
      )
    ) {
      return t('Base URL harus diawali https:// (atau loopback untuk pengembangan lokal).');
    }
    return '';
  }
  async function submitProviderForm(input, errorEl, opts = {}) {
    const editing = Boolean(opts.id);
    const problem = validateCustomProvider(input, editing);
    if (problem) {
      formError(errorEl, problem);
      return false;
    }
    if (providerSubmitting) return false;
    providerSubmitting = true;
    formError(errorEl, '');
    if (opts.submitButton) opts.submitButton.disabled = true;
    try {
      const payload = {
        name: input.name,
        prefix: input.prefix,
        role: input.role || 'ai',
        format: input.format,
        baseUrl: undefined,
        base_url: input.base_url,
        models: splitModelLines(input.models || input.model),
        keys: input.keys,
      };
      const status = editing
        ? await invoke('update_provider', { id: opts.id, input: payload })
        : await invoke('add_provider', { input: payload });
      applyStatus(status);
      showToast('ok', t('Provider disimpan'), t('Provider tersimpan dan siap dipakai.'));
      if (opts.onSuccess) opts.onSuccess();
      renderAll();
      const probed = editing
        ? opts.id
        : (state.providers || []).find(
            (p) => p.prefix === payload.prefix && p.role === payload.role,
          )?.id;
      if (probed) probeProvider(probed);
      if (!state.running) await startConnector(true);
      if (opts.goLive && state.running) state.view = 'live';
      renderAll();
      return true;
    } catch (err) {
      const code = errText(err);
      let message = apiErrorText(err, 'Provider tidak dapat disimpan.');
      if (code.includes('PROVIDER_PREFIX_TAKEN'))
        message = t('ID unik ini sudah dipakai provider lain. Pilih ID lain.');
      else if (code.includes('PROVIDER_PREFIX'))
        message = t('ID unik wajib diisi: huruf kecil, angka, atau tanda hubung.');
      formError(errorEl, message);
      return false;
    } finally {
      providerSubmitting = false;
      if (opts.submitButton) opts.submitButton.disabled = false;
    }
  }

  const ONBOARD_LABELS = {
    pick: 'Langkah 1 dari 2 · Pilih provider',
    google: 'Langkah 2 dari 2 · Kunci Google AI Studio',
    custom: 'Langkah 2 dari 3 · Provider AI',
    stt: 'Langkah 3 dari 3 · Provider STT',
    deepseek: 'Langkah 2 dari 2 · Kunci DeepSeek',
  };
  async function finishCustomOnboarding(aiInput, sttInput, errEl) {
    if (providerSubmitting) return;
    providerSubmitting = true;
    const submitBtn = sttInput ? $('#onboard-stt-submit') : $('#onboard-skip-stt');
    if (submitBtn) submitBtn.disabled = true;
    formError(errEl, '');
    try {
      const toPayload = (x) => ({
        name: x.name,
        prefix: x.prefix,
        role: x.role,
        format: x.role === 'stt' ? x.format.replace(/^stt-/, '') : x.format,
        base_url: x.base_url,
        models: [x.model],
        keys: x.keys,
      });
      // If the AI provider was already persisted by an earlier attempt (the
      // STT step failed), skip re-adding it: its prefix would now be taken.
      if (state.onboardAiSaved) {
        state.onboardAiSaved = false;
      } else {
        const status = await invoke('add_provider', { input: toPayload(aiInput) });
        applyStatus(status);
        state.onboardAiSaved = true;
      }
      if (sttInput) {
        const status = await invoke('add_provider', { input: toPayload(sttInput) });
        applyStatus(status);
      }
      state.onboardAiSaved = false;
      showToast('ok', t('Provider disimpan'), t('Provider tersimpan dan siap dipakai.'));
      if (!state.settings.onboarding_done) persistSettings({ onboarding_done: true });
      // Full API keys must not linger in the hidden onboarding DOM.
      for (const id of ['onboard-ai-keys', 'onboard-stt-keys']) {
        const el = document.getElementById(id);
        if (el) el.value = '';
      }
      resetReveals($('#view-onboarding'));
      state.onboardAi = null;
      state.onboardAiSaved = false;
      state.onboardHistory = ['pick'];
      setOnboardingStep('pick');
      renderAll();
      if (!state.running) await startConnector(true);
      if (state.running) state.view = 'live';
      renderAll();
      if (state.running) pulse(0.7);
    } catch (err) {
      const code = errText(err);
      let message = apiErrorText(err, 'Provider tidak dapat disimpan.');
      if (code.includes('PROVIDER_PREFIX_TAKEN'))
        message = t('ID unik ini sudah dipakai provider lain. Pilih ID lain.');
      formError(errEl, message);
    } finally {
      providerSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  let onboardTl = null;
  function gsapReady() {
    return typeof window.gsap !== 'undefined' && !motionReduced();
  }
  let onboardBubbleTimer = 0;
  function killOnboardTl() {
    clearTimeout(onboardBubbleTimer);
    onboardBubbleTimer = 0;
    if (onboardTl) {
      onboardTl.kill();
      onboardTl = null;
      // A killed timeline leaves whatever it was mid-way on (e.g. the 999px
      // radius of the leaving card); clear the inline leftovers it owned.
      $$('#view-onboarding .onboard-card').forEach((el) => {
        el.classList.remove('is-leaving');
        el.style.borderRadius = '';
        el.style.transform = '';
        el.style.opacity = '';
      });
    }
  }
  function animateOnboardEnter() {
    if (!gsapReady()) return;
    const root = $('#view-onboarding');
    if (!root) return;
    killOnboardTl();
    onboardTl = window.gsap.timeline({ defaults: { ease: 'power3.out' } });
    onboardTl
      .from(root.querySelector('.onboard-top'), { opacity: 0, y: 6, duration: 0.35 }, 0)
      .from(
        root.querySelectorAll('.onboard-copy > *'),
        { opacity: 0, y: 10, duration: 0.45, stagger: 0.06 },
        0.05,
      )
      .from(root.querySelector('.onboard-side'), { opacity: 0, y: 14, duration: 0.5 }, 0.12);
  }
  function animateOnboardStep(prevEl, nextEl, direction) {
    if (!nextEl) return;
    if (direction === 'back') {
      // Going back dissolves the bubble the old form became (keeps the field in step with the flow).
      if (window.SelaOnboardScene && window.SelaOnboardScene.popBubble)
        window.SelaOnboardScene.popBubble();
    }
    const gsap = window.gsap;
    if (!gsap || motionReduced()) {
      if (direction !== 'back' && window.SelaOnboardScene && window.SelaOnboardScene.addBubble)
        window.SelaOnboardScene.addBubble();
      return;
    }
    killOnboardTl();
    const cards = nextEl.querySelectorAll('.onboard-provider');
    const hasPrev = prevEl && prevEl !== nextEl;
    let hint = null;
    if (hasPrev) {
      // Remember where the old card sat so the new bubble is born there.
      const stage = $('#onboard-scene');
      const r = prevEl.getBoundingClientRect();
      const sr = stage ? stage.getBoundingClientRect() : { left: 0, top: 0, width: 1, height: 1 };
      hint = {
        x: (r.left + r.width / 2 - sr.left) / Math.max(1, sr.width),
        y: (r.top + r.height / 2 - sr.top) / Math.max(1, sr.height),
      };
    }
    onboardTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    if (hasPrev) {
      // Old card slides left while shrinking and rounding into a circle — it "becomes" the bubble.
      prevEl.classList.add('is-leaving');
      onboardTl.to(
        prevEl,
        {
          x: -44,
          scale: 0.24,
          borderRadius: '999px',
          opacity: 0,
          duration: 0.36,
          ease: 'power2.in',
          onComplete: () => {
            prevEl.classList.remove('is-leaving');
            gsap.set(prevEl, { clearProps: 'all' });
          },
        },
        0,
      );
      // New card glides in from the right into the old card's place.
      onboardTl.fromTo(
        nextEl,
        { x: 56, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.42, clearProps: 'transform,opacity' },
        0.14,
      );
    } else {
      onboardTl.fromTo(
        nextEl,
        { x: 36, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.36, clearProps: 'transform,opacity' },
        0,
      );
    }
    if (cards.length) {
      onboardTl.from(
        cards,
        { opacity: 0, y: 8, duration: 0.3, stagger: 0.05, clearProps: 'opacity,transform' },
        hasPrev ? 0.22 : 0,
      );
    }
    // Hand the gesture to the 3D scene: a bubble blooms where the old card vanished
    // (only when moving forward; going back pops the bubble instead).
    if (direction !== 'back') {
      clearTimeout(onboardBubbleTimer);
      onboardBubbleTimer = window.setTimeout(
        () => {
          if (window.SelaOnboardScene && window.SelaOnboardScene.addBubble)
            window.SelaOnboardScene.addBubble(hint);
        },
        motionReduced() ? 0 : 380,
      );
    }
  }
  function setOnboardingStep(step) {
    const prevForm =
      ['pick', 'google', 'deepseek', 'custom', 'stt']
        .map(
          (k) =>
            ({
              pick: '#onboard-pick',
              google: '#onboard-form',
              deepseek: '#onboard-deepseek-form',
              custom: '#onboard-custom-form',
              stt: '#onboard-stt-form',
            })[k],
        )
        .map((sel) => $(sel))
        .find((el) => el && !el.hidden) || null;
    const prevStep = state.onboardingStep;
    const history = state.onboardHistory || (state.onboardHistory = ['pick']);
    let direction = 'forward';
    if (step !== prevStep) {
      if (history.length > 1 && history[history.length - 2] === step) {
        history.pop();
        direction = 'back';
      } else if (step === 'pick') {
        // Reset to pick from anywhere counts as going back to the root.
        history.length = 1;
        direction = 'back';
      } else {
        history.push(step);
      }
    }
    state.onboardingStep = step;
    const label = $('.onboard-step-label');
    if (label) label.textContent = t(ONBOARD_LABELS[step] || ONBOARD_LABELS.pick);
    requestAnimationFrame(() => {
      syncFormatPicker('onboard-ai-format');
      syncFormatPicker('onboard-stt-format');
    });
    const pick = $('#onboard-pick');
    const google = $('#onboard-form');
    const custom = $('#onboard-custom-form');
    const sttForm = $('#onboard-stt-form');
    const deepseek = $('#onboard-deepseek-form');
    if (pick) pick.hidden = step !== 'pick';
    if (google) google.hidden = step !== 'google';
    if (custom) custom.hidden = step !== 'custom';
    if (sttForm) sttForm.hidden = step !== 'stt';
    if (deepseek) deepseek.hidden = step !== 'deepseek';
    const nextForm =
      step === 'pick'
        ? pick
        : step === 'google'
          ? google
          : step === 'deepseek'
            ? deepseek
            : step === 'custom'
              ? custom
              : sttForm;
    scheduleScrollSync();
    if (nextForm && prevForm !== nextForm) {
      animateOnboardStep(prevForm, nextForm, direction);
      const main = $('#main');
      if (main && main.scrollTop > 0)
        main.scrollTo({ top: 0, behavior: motionReduced() ? 'auto' : 'smooth' });
    }
  }

  function closeModal() {
    const root = $('#modal-root');
    if (root.hidden) return;
    root.hidden = true;
    syncFrameInert();
    formError($('#key-error'), '');
    resetReveals(root);
    if (state.lastFocusBeforeModal && typeof state.lastFocusBeforeModal.focus === 'function') {
      state.lastFocusBeforeModal.focus();
    }
    state.lastFocusBeforeModal = null;
  }

  function focusables(root) {
    return $$(
      'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])',
      root,
    ).filter((el) => !el.disabled && !el.hidden && el.offsetParent !== null);
  }
  function trapTab(e, root) {
    if (!root) return;
    const list = focusables(root);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !root.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  /* ---------------- command palette ---------------- */

  function paletteActions() {
    const acts = [];
    let n = 0;
    const add = (group, label, ic, hint, run, keywords = []) => {
      const hintHay =
        typeof hint === 'string'
          ? hint
          : hint && typeof hint === 'object'
            ? `${shortcutText(hint)} ctrl alt option command shift ${hint.mod || ''} ${hint.alt || ''} ${hint.key || ''}`
            : '';
      acts.push({
        id: `cmd-${n++}`,
        group,
        label,
        icon: ic,
        hint,
        run,
        hay: `${label} ${group} ${hintHay} ${keywords.join(' ')}`.toLowerCase(),
      });
    };
    add(t('Navigasi'), t('Buka Live'), 'signal', { alt: '1' }, () => switchView('live'), [
      'siaran',
      'dashboard',
      'home',
      'live',
      'alt',
      'option',
    ]);
    add(t('Navigasi'), t('Buka Provider'), 'plug', { alt: '2' }, () => switchView('keys'), [
      'api',
      'gemini',
      'kredensial',
      'kunci',
      'keys',
      'provider',
      'alt',
      'option',
    ]);
    add(t('Navigasi'), t('Buka Model'), 'route', { alt: '5' }, () => switchView('models'), [
      'model',
      'rotasi',
      'rotation',
      'ai',
      'stt',
      'alt',
      'option',
    ]);
    add(t('Navigasi'), t('Buka Metrik'), 'gauge', { alt: '6' }, () => switchView('metrics'), [
      'metrics',
      'token',
      'router',
      'latensi',
      'alt',
      'option',
    ]);
    add(t('Navigasi'), t('Buka Data'), 'database', { alt: '4' }, () => switchView('data'), [
      'riwayat',
      'history',
      'export',
      'penggunaan',
      'usage',
      'db',
      'alt',
      'option',
    ]);
    add(
      t('Navigasi'),
      t('Buka Pengaturan'),
      'sliders',
      { alt: '3' },
      () => switchView('settings'),
      ['preferensi', 'setelan', 'settings', 'alt', 'option'],
    );
    const sidebarOpen = sidebarIsOpen();
    add(
      t('Navigasi'),
      t(sidebarOpen ? 'Sembunyikan sidebar' : 'Tampilkan sidebar'),
      sidebarOpen ? 'panel-left-close' : 'panel-left-open',
      { mod: 'B' },
      () => toggleSidebar(),
      [
        'sidebar',
        'panel',
        'navigasi',
        'sembunyikan',
        'tampilkan',
        'hide',
        'show',
        'ctrl',
        'command',
      ],
    );
    if (state.running)
      add(t('Penghubung'), t('Hentikan penghubung'), 'stop', '', () => stopConnector(), [
        'stop',
        'matikan',
        'off',
      ]);
    else
      add(t('Penghubung'), t('Jalankan penghubung'), 'play', '', () => startConnector(false), [
        'start',
        'nyalakan',
        'on',
      ]);
    add(
      t('Penghubung'),
      t('Buka LIVE (TikTok)'),
      'external',
      '',
      () => openExternal('https://www.tiktok.com/live'),
      ['tiktok', 'stream', 'siaran', 'live'],
    );
    add(
      t('Penghubung'),
      t('Buka LIVE (Twitch)'),
      'external',
      '',
      () => openExternal('https://www.twitch.tv/directory'),
      ['twitch', 'stream', 'siaran', 'live'],
    );
    add(
      t('Penghubung'),
      t('Buka LIVE (YouTube)'),
      'external',
      '',
      () => openExternal('https://www.youtube.com/live'),
      ['youtube', 'stream', 'siaran', 'live'],
    );
    add(
      t('Penghubung'),
      t('Buka Google AI Studio'),
      'external',
      '',
      () => openExternal('https://aistudio.google.com/apikey'),
      ['api', 'key', 'google'],
    );
    add(
      t('Penghubung'),
      t('Salin alamat WebSocket'),
      'copy',
      'WS',
      () => copyText('ws://127.0.0.1:43127/sela', t('Alamat WebSocket')),
      ['endpoint', 'port', 'loopback'],
    );
    add(t('Tampilan'), t('Tema Gelap'), 'moon', '', () => persistSettings({ theme: 'dark' }), [
      'dark',
      'gelap',
      'theme',
    ]);
    add(t('Tampilan'), t('Tema Terang'), 'sun', '', () => persistSettings({ theme: 'light' }), [
      'light',
      'terang',
      'theme',
    ]);
    add(t('Tampilan'), t('Tema Auto'), 'monitor', '', () => persistSettings({ theme: 'auto' }), [
      'system',
      'sistem',
      'theme',
    ]);
    add(
      t('Tampilan'),
      t('Gerak Penuh'),
      'activity',
      '',
      () => persistSettings({ motion: 'full' }),
      ['motion', 'animasi'],
    );
    add(
      t('Tampilan'),
      t('Gerak Dikurangi'),
      'wave',
      '',
      () => persistSettings({ motion: 'reduced' }),
      ['reduced', 'motion', 'animasi'],
    );
    add(t('Kunci'), t('Tambah provider AI'), 'languages', '', () => openProviderModal(null, 'ai'), [
      'api',
      'add',
      'baru',
      'provider',
      'custom',
      'ai',
    ]);
    add(t('Kunci'), t('Tambah provider STT'), 'wave', '', () => openProviderModal(null, 'stt'), [
      'api',
      'add',
      'baru',
      'provider',
      'custom',
      'stt',
    ]);
    add(t('Penghubung'), t('Reset statistik'), 'refresh', '', () => resetStats(), [
      'stats',
      'metrik',
      'bersihkan',
    ]);
    return acts;
  }

  function renderPalette() {
    const root = $('#palette-results');
    const input = $('#palette-input');
    if (!root || !input) return;
    const all = paletteActions();
    const query = state.paletteQuery.trim().toLowerCase();
    const visible = query
      ? all.filter((a) => query.split(/\s+/).every((t) => a.hay.includes(t)))
      : all;
    state.paletteItems = visible;
    if (!visible.length) {
      root.innerHTML = `<div class="palette-empty" role="presentation">${escapeHtml(t('Tidak ada perintah yang cocok.'))}</div>`;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    if (state.paletteIndex >= visible.length) state.paletteIndex = 0;
    if (state.paletteIndex < 0) state.paletteIndex = visible.length - 1;
    root.textContent = '';
    let lastGroup = '';
    visible.forEach((action, idx) => {
      if (action.group !== lastGroup) {
        // role=group with a name keeps the group label out of the option list
        // (a listbox may only contain options and groups).
        const groupEl = document.createElement('div');
        groupEl.className = 'palette-group';
        groupEl.setAttribute('role', 'presentation');
        groupEl.textContent = action.group;
        root.appendChild(groupEl);
        lastGroup = action.group;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `palette-item${idx === state.paletteIndex ? ' is-active' : ''}`;
      btn.id = `palette-${action.id}`;
      btn.dataset.index = String(idx);
      btn.dataset.icon = action.icon;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', idx === state.paletteIndex ? 'true' : 'false');
      btn.tabIndex = -1;
      const hintHtml =
        action.hint && typeof action.hint === 'object'
          ? shortcutKeycaps(action.hint, 'palette-keys')
          : action.hint
            ? `<span class="palette-item-hint">${escapeHtml(action.hint)}</span>`
            : '';
      btn.innerHTML = `${icon(action.icon)}<span class="palette-item-title"></span>${hintHtml}`;
      $('.palette-item-title', btn).textContent = action.label;
      btn.addEventListener('mousemove', () => setPaletteActive(idx));
      btn.addEventListener('click', () => runPaletteItem(idx));
      root.appendChild(btn);
    });
    input.setAttribute('aria-activedescendant', `palette-${visible[state.paletteIndex].id}`);
    const activeEl = root.querySelector('.palette-item.is-active');
    if (activeEl && typeof activeEl.scrollIntoView === 'function')
      activeEl.scrollIntoView({ block: 'nearest' });
  }

  function setPaletteActive(index) {
    if (!state.paletteItems.length) return;
    state.paletteIndex = (index + state.paletteItems.length) % state.paletteItems.length;
    $$('.palette-item', $('#palette-results')).forEach((el) => {
      const on = Number(el.dataset.index) === state.paletteIndex;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const active = state.paletteItems[state.paletteIndex];
    const input = $('#palette-input');
    if (active && input) input.setAttribute('aria-activedescendant', `palette-${active.id}`);
    const activeEl = $('#palette-results .palette-item.is-active');
    if (activeEl && typeof activeEl.scrollIntoView === 'function')
      activeEl.scrollIntoView({ block: 'nearest' });
  }

  function runPaletteItem(index) {
    const action = state.paletteItems[index];
    closePalette();
    if (action && typeof action.run === 'function') action.run();
  }

  function openPalette() {
    if (state.paletteOpen) return;
    state.palettePrevFocus = document.activeElement;
    state.paletteOpen = true;
    state.paletteQuery = '';
    state.paletteIndex = 0;
    const root = $('#palette-root');
    root.hidden = false;
    syncFrameInert();
    const input = $('#palette-input');
    input.value = '';
    input.setAttribute('aria-expanded', 'true');
    renderPalette();
    input.focus();
  }

  function closePalette() {
    if (!state.paletteOpen) return;
    state.paletteOpen = false;
    $('#palette-root').hidden = true;
    syncFrameInert();
    const input = $('#palette-input');
    if (input) input.setAttribute('aria-expanded', 'false');
    if (state.palettePrevFocus && typeof state.palettePrevFocus.focus === 'function')
      state.palettePrevFocus.focus();
    state.palettePrevFocus = null;
  }

  /* ---------------- events / bindings ---------------- */

  function bindStaticEvents() {
    $$('[data-win]').forEach((btn) =>
      btn.addEventListener('click', () =>
        invoke('window_action', { action: btn.dataset.win }).catch(() => {}),
      ),
    );
    const drag = $('[data-drag]');
    if (drag)
      drag.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        invoke('window_action', { action: 'drag' }).catch(() => {});
      });
    $$('.nav-item').forEach((btn) =>
      btn.addEventListener('click', () => {
        switchView(btn.dataset.view);
        if (isNarrow() && railDrawer) {
          railDrawer = false;
          applySidebar();
        }
      }),
    );
    $$('[data-models-tab]').forEach((btn, i, all) => {
      btn.addEventListener('click', () => {
        setModelsTab(btn.dataset.modelsTab);
      });
      btn.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? all.length - 1
              : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
        setModelsTab(all[next].dataset.modelsTab);
        all[next].focus();
      });
    });
    const dataSource = $('#data-source');
    if (dataSource)
      dataSource.addEventListener('change', () => {
        const d = state.data;
        const next = dataSource.value === 'usage' ? 'usage' : 'history';
        if (d.tab === next) return;
        d.tab = next;
        d.search = '';
        d.filter = 'all';
        d.page = 1;
        d.items = [];
        d.total = 0;
        if (dataSearchTimer) {
          clearTimeout(dataSearchTimer);
          dataSearchTimer = 0;
        }
        renderData();
        renderSelectMenu('data-filter');
        loadData();
      });
    const dataSearch = $('#data-search');
    if (dataSearch)
      dataSearch.addEventListener('input', () => {
        state.data.search = dataSearch.value;
        state.data.page = 1;
        if (dataSearchTimer) clearTimeout(dataSearchTimer);
        dataSearchTimer = setTimeout(() => {
          dataSearchTimer = 0;
          loadData();
        }, 220);
      });
    document.addEventListener(
      'change',
      (e) => {
        const select = e.target;
        if (!select || select.tagName !== 'SELECT') return;
        const wrap = select.closest('.select-wrap') || select.parentElement;
        const chevron = wrap && wrap.querySelector('.select-chevron-icon');
        if (chevron) animateIcon(chevron, 'chevron');
      },
      true,
    );
    const dataFilter = $('#data-filter');
    if (dataFilter)
      dataFilter.addEventListener('change', () => {
        state.data.filter = dataFilter.value;
        state.data.page = 1;
        if (dataSearchTimer) {
          clearTimeout(dataSearchTimer);
          dataSearchTimer = 0;
        }
        loadData();
      });
    const dataSize = $('#data-page-size');
    if (dataSize)
      dataSize.addEventListener('change', () => {
        const size = Number(dataSize.value);
        state.data.pageSize = DATA_PAGE_SIZES.includes(size) ? size : 10;
        state.data.page = 1;
        loadData();
      });
    const dataRefresh = $('#data-refresh');
    if (dataRefresh)
      dataRefresh.addEventListener('click', () => {
        const svg = dataRefresh.querySelector('svg.icon');
        spinIcon(svg, true);
        Promise.resolve(loadData()).finally(() => spinIcon(svg, false));
      });
    const providerRemoveRoot = $('#provider-remove-root');
    if (providerRemoveRoot) {
      $('#provider-remove-close')?.addEventListener('click', closeProviderRemove);
      $('#provider-remove-cancel')?.addEventListener('click', closeProviderRemove);
      $('#provider-remove-confirm')?.addEventListener('click', confirmProviderRemove);
      providerRemoveRoot.addEventListener('mousedown', (e) => {
        if (e.target === providerRemoveRoot) closeProviderRemove();
      });
    }
    $$('[data-page-nav]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const d = state.data;
        const pages = dataPages();
        const target =
          btn.dataset.pageNav === 'first'
            ? 1
            : btn.dataset.pageNav === 'prev'
              ? d.page - 1
              : btn.dataset.pageNav === 'next'
                ? d.page + 1
                : pages;
        const next = Math.min(Math.max(1, target), pages);
        if (next === d.page) return;
        d.page = next;
        loadData();
      }),
    );
    document.addEventListener('click', (e) => {
      if (openSelectId && !e.target.closest('.select-wrap')) closeSelectMenu();
    });
    const exportToggle = $('#data-export');
    if (exportToggle)
      exportToggle.addEventListener('click', () => {
        if (state.exportMenuOpen) closeExportMenu();
        else openExportMenu();
      });
    $$('[data-export]').forEach((btn) =>
      btn.addEventListener('click', () => exportActiveData(btn.dataset.export)),
    );
    const dataClear = $('#data-clear');
    if (dataClear) dataClear.addEventListener('click', openDataClear);
    const dataClearClose = $('#data-clear-close');
    if (dataClearClose) dataClearClose.addEventListener('click', closeDataClear);
    const dataClearCancel = $('#data-clear-cancel');
    if (dataClearCancel) dataClearCancel.addEventListener('click', closeDataClear);
    const dataClearConfirm = $('#data-clear-confirm');
    if (dataClearConfirm) dataClearConfirm.addEventListener('click', confirmDataClear);
    const dataClearRoot = $('#data-clear-root');
    if (dataClearRoot)
      dataClearRoot.addEventListener('mousedown', (e) => {
        if (e.target === dataClearRoot) closeDataClear();
      });
    const modelAddRoot = $('#model-add-root');
    if (modelAddRoot) {
      $('#model-add-close')?.addEventListener('click', closeModelAdd);
      $('#model-add-cancel')?.addEventListener('click', closeModelAdd);
      $('#model-add-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        submitModelAdd();
      });
      modelAddRoot.addEventListener('mousedown', (e) => {
        if (e.target === modelAddRoot) closeModelAdd();
      });
    }
    const modelRemoveRoot = $('#model-remove-root');
    if (modelRemoveRoot) {
      $('#model-remove-close')?.addEventListener('click', closeModelRemove);
      $('#model-remove-cancel')?.addEventListener('click', closeModelRemove);
      $('#model-remove-confirm')?.addEventListener('click', confirmModelRemove);
      modelRemoveRoot.addEventListener('mousedown', (e) => {
        if (e.target === modelRemoveRoot) closeModelRemove();
      });
    }
    const sidebarToggle = $('#btn-sidebar');
    if (sidebarToggle) sidebarToggle.addEventListener('click', () => toggleSidebar());
    const railBackdrop = $('#rail-backdrop');
    if (railBackdrop)
      railBackdrop.addEventListener('click', () => {
        if (isNarrow() && railDrawer) toggleSidebar(false);
      });
    $('#btn-theme').addEventListener('click', () =>
      persistSettings({ theme: resolveTheme() === 'dark' ? 'light' : 'dark' }),
    );
    $('#btn-toggle').addEventListener('click', () => {
      if (state.running) stopConnector();
      else startConnector(false);
    });
    $('#btn-palette').addEventListener('click', openPalette);
    const liveOpenToggle = $('#live-open');
    if (liveOpenToggle)
      liveOpenToggle.addEventListener('click', () => {
        if (state.liveMenuOpen) closeLiveMenu(true);
        else openLiveMenu();
      });

    document.addEventListener('click', (e) => {
      if (state.exportMenuOpen && !e.target.closest('.data-export')) closeExportMenu();
      if (state.liveMenuOpen && !e.target.closest('.live-open')) closeLiveMenu();
      const copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        copyText(copyBtn.dataset.copy, t('Teks'));
        return;
      }
      const openBtn = e.target.closest('[data-open-url]');
      if (openBtn) {
        closeLiveMenu();
        openExternal(openBtn.dataset.openUrl);
        return;
      }
      const revealBtn = e.target.closest('[data-reveal]');
      if (revealBtn) {
        const input = document.getElementById(revealBtn.dataset.reveal);
        if (!input) return;
        setRevealed(input, revealBtn, !input.classList.contains('is-revealed'));
        return;
      }
      const removeBtn = e.target.closest('[data-remove-key]');
      if (removeBtn && !removeBtn.disabled) {
        const index = Number(removeBtn.dataset.removeKey);
        const providerId = removeBtn.dataset.providerId || '';
        if (Number.isFinite(index) && (providerId === 'google' || providerId === 'google-stt'))
          removeKey(index);
        else if (Number.isFinite(index) && providerId) removeProviderKey(providerId, index);
        return;
      }
      const openProv = e.target.closest('[data-open-provider]');
      if (openProv) {
        state.providerDetail = openProv.dataset.openProvider;
        state.providerModels = null;
        state.providerMenu = null;
        renderKeys();
        return;
      }
      const provBack = e.target.closest('[data-provider-back]');
      if (provBack) {
        state.providerDetail = null;
        state.providerModels = null;
        state.providerMenu = null;
        renderKeys();
        return;
      }
      const providerMenuBtn = e.target.closest('[data-provider-menu]');
      if (providerMenuBtn) {
        toggleProviderMenu(providerMenuBtn.dataset.providerMenu);
        return;
      }
      if (state.providerMenu && !e.target.closest('.provider-menu-host')) closeProviderMenu();
      const probeBtn = e.target.closest('[data-probe-provider]');
      if (probeBtn) {
        if (probeBtn.disabled) return;
        // Keep the dropdown open while the check runs so its refresh icon
        // spins in place; close it once the result (and toast) arrives.
        const id = probeBtn.dataset.probeProvider;
        const spin = probeBtn.querySelector('svg.icon');
        probeProvider(id, { querySelector: () => spin || null }).finally(() => {
          if (state.providerMenu === id) closeProviderMenu(true);
        });
        return;
      }
      const modelCheck = e.target.closest('[data-model-check]');
      if (modelCheck && !modelCheck.disabled) {
        probeProviderModel(modelCheck.dataset.modelCheck, modelCheck.dataset.modelName, modelCheck);
        return;
      }
      const manageModels = e.target.closest('[data-manage-models]');
      if (manageModels) {
        state.providerDetail = manageModels.dataset.manageModels;
        state.providerModels = manageModels.dataset.manageModels;
        state.providerMenu = null;
        renderKeys();
        return;
      }
      const modelsBack = e.target.closest('[data-models-back]');
      if (modelsBack) {
        state.providerModels = null;
        renderKeys();
        return;
      }
      const addModel = e.target.closest('[data-add-model]');
      if (addModel) {
        openModelAdd(addModel.dataset.addModel);
        return;
      }
      const removeModel = e.target.closest('[data-model-remove]');
      if (removeModel && !removeModel.disabled) {
        openModelRemove(removeModel.dataset.modelRemove, removeModel.dataset.modelName);
        return;
      }
      const editBtn = e.target.closest('[data-edit-provider]');
      if (editBtn) {
        if (editBtn.disabled) return;
        if (state.providerMenu) closeProviderMenu();
        openProviderModal(editBtn.dataset.editProvider);
        return;
      }
      const deleteBtn = e.target.closest('[data-delete-provider]');
      if (deleteBtn) {
        if (deleteBtn.disabled) return;
        if (state.providerMenu) closeProviderMenu();
        openProviderRemove(deleteBtn.dataset.deleteProvider);
        return;
      }
      const googleAdd = e.target.closest('[data-add-key-google]');
      if (googleAdd) {
        openModal('google');
        return;
      }
      const builtinAdd = e.target.closest('[data-add-key-builtin]');
      if (builtinAdd) {
        openModal(builtinAdd.dataset.addKeyBuiltin);
        return;
      }
      const addRole = e.target.closest('[data-add-provider-role]');
      if (addRole) {
        openProviderModal(null, addRole.dataset.addProviderRole);
        return;
      }
      const toggleBtn = e.target.closest('[data-toggle-model]');
      if (toggleBtn) {
        toggleModel(
          toggleBtn.dataset.role,
          toggleBtn.dataset.provider,
          toggleBtn.dataset.model,
          toggleBtn.dataset.toggleModel === 'on',
        );
        return;
      }
      const moveBtn = e.target.closest('[data-model-move]');
      if (moveBtn) {
        if (modelMoving) return;
        const role = moveBtn.dataset.role;
        const list = ((role === 'ai' ? state.aiModels : state.sttModels) || []).filter(
          (m) => m.enabled,
        );
        const idx = list.findIndex(
          (m) => m.provider === moveBtn.dataset.provider && m.model === moveBtn.dataset.model,
        );
        const to = moveBtn.dataset.modelMove === 'up' ? idx - 1 : idx + 1;
        if (idx >= 0 && to >= 0 && to < list.length) {
          modelMoving = true;
          toggleModel(role, moveBtn.dataset.provider, moveBtn.dataset.model, true, to).finally(
            () => {
              modelMoving = false;
            },
          );
        }
        return;
      }
      const chatCopy = e.target.closest('[data-copy-chat]');
      if (chatCopy) {
        const item = state.comments.find((c) => c.id === chatCopy.dataset.copyChat);
        if (item) copyText(item.text || item.original || '', t('Komentar'));
        return;
      }
    });

    $('#onboard-keys').addEventListener('input', () =>
      updateKeyCountHint('onboard-keys', 'onboard-key-count'),
    );
    $('#key-input').addEventListener('input', () =>
      updateKeyCountHint('key-input', 'key-count-hint'),
    );
    $('#onboard-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#onboard-keys');
      const ok = await submitKeys(input.value, $('#onboard-error'), {
        submitButton: $('#onboard-submit'),
        goLive: true,
        onSuccess: () => {
          input.value = '';
          setRevealed(input, $('#view-onboarding [data-reveal]'), false);
          updateKeyCountHint('onboard-keys', 'onboard-key-count');
          // Same persisted flag as skip/custom/DeepSeek: with a key saved the
          // user has completed onboarding and must not be sent back later.
          if (!state.settings.onboarding_done) persistSettings({ onboarding_done: true });
        },
      });
      if (ok && state.running) pulse(0.7);
    });
    $('#modal-close').addEventListener('click', closeModal);
    $('#modal-cancel').addEventListener('click', closeModal);
    $('#modal-root').addEventListener('mousedown', (e) => {
      if (e.target === $('#modal-root')) closeModal();
    });
    $('#key-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#key-input');
      if (state.providerModal.mode === 'key') {
        const ok = await submitKeys(input.value, $('#key-error'), {
          submitButton: $('#key-submit'),
          builtinId: state.providerModal.builtinId,
        });
        if (ok) {
          input.value = '';
          closeModal();
        }
        return;
      }
      const editing = state.providerModal.mode === 'edit';
      const existing = editing ? providerById(state.providerModal.id) : null;
      const role = state.providerModal.role;
      const fmtVal = $('#provider-ai-format').value;
      const format = role === 'stt' ? fmtVal.replace(/^stt-/, '') : fmtVal;
      const payload = {
        name: $('#provider-name').value.trim(),
        prefix: ($('#provider-prefix')?.value || '').trim(),
        role,
        format: existing && existing.builtin ? existing.format : format,
        base_url: $('#provider-ai-url').value.trim(),
        models: splitModelLines($('#provider-ai-model').value),
        keys: input.value.trim(),
      };
      if (editing && !payload.name) payload.name = existing ? existing.name : '';
      if (editing && !payload.prefix) payload.prefix = existing ? existing.prefix : '';
      if (editing && existing && existing.builtin) {
        payload.format = existing.format;
        payload.base_url = existing.base_url;
      }
      const ok = await submitProviderForm(payload, $('#key-error'), {
        id: editing ? state.providerModal.id : null,
        submitButton: $('#key-submit'),
      });
      if (ok) closeModal();
    });
    document.addEventListener('click', (e) => {
      const choice = e.target.closest('[data-format-choice]');
      if (!choice) return;
      setFormatValue(choice.dataset.formatChoice, choice.dataset.value);
    });
    document.addEventListener('keydown', (e) => {
      // e.target may be the document (not an Element) for document-level keys.
      const choice = e.target && e.target.closest ? e.target.closest('[data-format-choice]') : null;
      if (!choice) return;
      const picker = choice.closest('[data-format-picker]');
      if (!picker) return;
      const choices = $$('[data-format-choice]', picker).filter((b) => !b.disabled);
      const idx = choices.indexOf(choice);
      let next = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % choices.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
        next = (idx - 1 + choices.length) % choices.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = choices.length - 1;
      if (next < 0) return;
      e.preventDefault();
      const target = choices[next];
      setFormatValue(target.dataset.formatChoice, target.dataset.value);
      const again = $(
        `[data-format-choice="${target.dataset.formatChoice}"][data-value="${target.dataset.value}"]`,
        picker,
      );
      if (again) again.focus();
    });
    const changeFmt = (sel) => {
      syncFormatPicker(sel.id);
      syncFormatPlaceholders(sel.id === 'provider-ai-format' ? 'provider' : 'onboard');
    };
    for (const id of ['provider-ai-format', 'onboard-ai-format', 'onboard-stt-format']) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => changeFmt(el));
    }
    $$('[data-provider-role]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (state.providerModal.id) return;
        state.providerModal.role = btn.dataset.providerRole;
        $('#provider-prefix').dataset.auto = '1';
        syncProviderModalForm();
        autofillForFormat(
          'provider-ai-format',
          $('#provider-ai-format').value.replace(/^stt-/, ''),
          state.providerModal.role === 'stt',
        );
        // The role switch may change which slug is free (AI taken, STT not): re-derive.
        autoPrefixInto(
          $('#provider-prefix'),
          $('#provider-ai-format').value.replace(/^stt-/, ''),
          state.providerModal.role,
          null,
        );
        requestAnimationFrame(updateModalFade);
      }),
    );
    const modalBody = $('#modal-root .modal-body');
    if (modalBody) {
      modalBody.addEventListener('scroll', updateModalFade, { passive: true });
      window.addEventListener('resize', () => {
        if (!$('#modal-root').hidden) updateModalFade();
      });
    }
    $('#provider-ai-format').addEventListener('change', () => syncFormatPlaceholders('provider'));
    $('#onboard-ai-format').addEventListener('change', () => {
      autofillForFormat(
        'onboard-ai-format',
        $('#onboard-ai-format').value.replace(/^stt-/, ''),
        false,
      );
      syncFormatPlaceholders('onboard');
    });
    $('#onboard-stt-format').addEventListener('change', () => {
      autofillForFormat(
        'onboard-stt-format',
        $('#onboard-stt-format').value.replace(/^stt-/, ''),
        true,
      );
      syncFormatPlaceholders('onboard');
    });
    $('#provider-ai-format').addEventListener('change', () => {
      const raw = $('#provider-ai-format').value;
      const stt = raw.startsWith('stt-');
      autofillForFormat('provider-ai-format', raw.replace(/^stt-/, ''), stt);
      syncFormatPlaceholders('provider');
    });
    for (const id of [
      'onboard-ai-model',
      'onboard-ai-url',
      'onboard-stt-model',
      'onboard-stt-url',
    ]) {
      const el = document.getElementById(id);
      if (el)
        el.addEventListener('input', () => {
          el.dataset.touched = '1';
        });
    }
    // Typing into a Unique ID field hands ownership to the user: provider
    // switches keep their value instead of overwriting it with the slug.
    for (const id of ['provider-prefix', 'onboard-prefix', 'onboard-stt-prefix']) {
      const el = document.getElementById(id);
      if (el)
        el.addEventListener('input', () => {
          el.dataset.auto = '0';
        });
    }
    $$('[data-onboard-pick]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (gsapReady())
          window.gsap.fromTo(
            btn,
            { scale: 0.985 },
            { scale: 1, duration: 0.28, ease: 'power2.out', clearProps: 'transform' },
          );
        if (btn.dataset.onboardPick === 'google') {
          setOnboardingStep('google');
          setTimeout(() => {
            const el = $('#onboard-keys');
            if (el) el.focus();
          }, 30);
        } else if (btn.dataset.onboardPick === 'deepseek') {
          setOnboardingStep('deepseek');
          setTimeout(() => {
            const el = $('#onboard-deepseek-keys');
            if (el) el.focus();
          }, 30);
        } else {
          setOnboardingStep('custom');
          syncFormatPlaceholders('onboard');
          autoPrefixInto(
            $('#onboard-prefix'),
            $('#onboard-ai-format').value.replace(/^stt-/, ''),
            'ai',
            null,
          );
          autoPrefixInto(
            $('#onboard-stt-prefix'),
            $('#onboard-stt-format').value.replace(/^stt-/, ''),
            'stt',
            null,
          );
          setTimeout(() => {
            const el = $('#onboard-name');
            if (el) el.focus();
          }, 30);
        }
      }),
    );
    const skipBtn = $('#onboard-skip');
    if (skipBtn)
      skipBtn.addEventListener('click', () => {
        state.onboardingSkipped = true;
        persistSettings({ onboarding_done: true });
        state.view = 'live';
        renderAll();
        showToast(
          'info',
          t('Onboarding dilewati'),
          t('Tambahkan provider atau kunci kapan saja dari halaman Provider.'),
          3200,
        );
      });
    $$('[data-onboard-back]').forEach((btn) =>
      btn.addEventListener('click', () => {
        formError($('#onboard-error'), '');
        formError($('#onboard-custom-error'), '');
        formError($('#onboard-stt-error'), '');
        state.onboardAi = null;
        state.onboardHistory = ['pick'];
        setOnboardingStep('pick');
      }),
    );
    $('#onboard-custom-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#onboard-custom-error');
      const aiInput = {
        name: $('#onboard-name').value.trim(),
        prefix: $('#onboard-prefix').value.trim(),
        role: 'ai',
        format: $('#onboard-ai-format').value,
        base_url: $('#onboard-ai-url').value.trim(),
        model: $('#onboard-ai-model').value.trim(),
        keys: $('#onboard-ai-keys').value.trim(),
      };
      const problem = validateCustomProvider(aiInput, false);
      if (problem) {
        formError(errEl, problem);
        return;
      }
      state.onboardAi = aiInput;
      // Prefill STT step defaults from the AI step (the STT provider is its own choice:
      // name the field after the STT provider currently selected, e.g. OpenAI Audio / Google Live).
      if (!$('#onboard-stt-name').value) {
        const sttName =
          { openai: 'OpenAI Audio', google: 'Google Live', deepseek: 'DeepSeek ASR' }[
            $('#onboard-stt-format').value
          ] || 'OpenAI Audio';
        $('#onboard-stt-name').value = sttName;
      }
      // Only prefill the URL when the STT format matches the AI endpoint shape.
      if (!$('#onboard-stt-url').value && aiInput.format === 'openai' && aiInput.base_url)
        $('#onboard-stt-url').value = aiInput.base_url;
      formError(errEl, '');
      formError($('#onboard-stt-error'), '');
      autofillForFormat('onboard-stt-format', $('#onboard-stt-format').value, true);
      setOnboardingStep('stt');
      syncFormatPlaceholders('onboard');
      setTimeout(() => {
        const el = $('#onboard-stt-name');
        if (el) el.focus();
      }, 30);
    });
    $('#onboard-stt-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#onboard-stt-error');
      const aiInput = state.onboardAi;
      if (!aiInput) {
        setOnboardingStep('custom');
        return;
      }
      const sttInput = {
        name: $('#onboard-stt-name').value.trim() || 'OpenAI Audio',
        prefix: $('#onboard-stt-prefix').value.trim(),
        role: 'stt',
        format: 'stt-' + $('#onboard-stt-format').value,
        base_url: $('#onboard-stt-url').value.trim(),
        model: $('#onboard-stt-model').value.trim(),
        keys: $('#onboard-stt-keys').value.trim() || aiInput.keys,
      };
      let problem = '';
      if (!/^[a-z][a-z0-9-]*$/.test(sttInput.prefix))
        problem = t('ID unik STT wajib diisi: huruf kecil, angka, atau tanda hubung.');
      else if (!sttInput.model) problem = t('Model STT wajib diisi.');
      else if (!detectKeys(sttInput.keys).length)
        problem = t('Tempel minimal satu kunci STT terlebih dahulu.');
      else if (
        sttInput.base_url &&
        !/^(https:\/\/|wss:\/\/|ws:\/\/(127\.0\.0\.1|localhost)|http:\/\/(127\.0\.0\.1|localhost))/i.test(
          sttInput.base_url,
        )
      ) {
        problem = t('Base URL harus diawali https:// (atau loopback untuk pengembangan lokal).');
      }
      if (problem) {
        formError(errEl, problem);
        return;
      }
      await finishCustomOnboarding(aiInput, sttInput, errEl);
    });
    const skipStt = $('#onboard-skip-stt');
    if (skipStt)
      skipStt.addEventListener('click', async () => {
        const aiInput = state.onboardAi;
        if (!aiInput) {
          setOnboardingStep('custom');
          return;
        }
        const errEl = $('#onboard-stt-error');
        formError(errEl, '');
        await finishCustomOnboarding(aiInput, null, errEl);
      });
    const backAi = $('[data-onboard-back-ai]');
    if (backAi)
      backAi.addEventListener('click', () => {
        formError($('#onboard-stt-error'), '');
        setOnboardingStep('custom');
        syncFormatPlaceholders('onboard');
      });
    const dsInput = $('#onboard-deepseek-keys');
    if (dsInput)
      dsInput.addEventListener('input', () => {
        const n = detectKeys(dsInput.value).length;
        const hint = $('#onboard-deepseek-key-count');
        if (hint) {
          hint.textContent =
            n > 0 ? t('{n} kunci terdeteksi', { n }) : t('Belum ada kunci terdeteksi');
          hint.classList.toggle('is-empty', n === 0);
        }
      });
    const dsForm = $('#onboard-deepseek-form');
    if (dsForm)
      dsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const raw = dsInput.value.trim();
        const errEl = $('#onboard-deepseek-error');
        if (!detectKeys(raw).length) {
          formError(errEl, t('Tempel minimal satu kunci API terlebih dahulu.'));
          return;
        }
        if (providerSubmitting) return;
        providerSubmitting = true;
        const submitBtn = $('#onboard-deepseek-submit');
        if (submitBtn) submitBtn.disabled = true;
        formError(errEl, '');
        try {
          let status = await invoke('add_provider_keys', { id: 'deepseek', raw });
          applyStatus(status);
          status = await invoke('add_provider_keys', { id: 'deepseek-stt', raw });
          applyStatus(status);
          showToast('ok', t('Kunci disimpan'), t('Kunci tersimpan aman dan siap dipakai.'));
          dsInput.value = '';
          setOnboardingStep('pick');
          // Without a Google key the rotation still points at Google: move the
          // DeepSeek models to the front of AI and STT rotations, then persist.
          const dsAi = (state.aiModels || []).filter((m) => m.provider === 'deepseek' && m.enabled);
          const dsStt = (state.sttModels || []).filter(
            (m) => m.provider === 'deepseek-stt' && m.enabled,
          );
          for (const m of dsAi) {
            try {
              const st = await invoke('toggle_model', {
                input: {
                  provider: m.provider,
                  model: m.model,
                  role: 'ai',
                  enabled: true,
                  position: 0,
                },
              });
              applyStatus(st);
            } catch (_) {
              /* keep going: provider key save already succeeded */
            }
          }
          for (const m of dsStt) {
            try {
              const st = await invoke('toggle_model', {
                input: {
                  provider: m.provider,
                  model: m.model,
                  role: 'stt',
                  enabled: true,
                  position: 0,
                },
              });
              applyStatus(st);
            } catch (_) {}
          }
          if (!state.settings.onboarding_done) persistSettings({ onboarding_done: true });
          renderAll();
          if (!state.running) await startConnector(true);
          if (state.running) state.view = 'live';
          renderAll();
        } catch (err) {
          formError(errEl, apiErrorText(err, 'Kunci tidak dapat disimpan.'));
        } finally {
          providerSubmitting = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    $$('[data-theme-choice]').forEach((btn) =>
      btn.addEventListener('click', () => persistSettings({ theme: btn.dataset.themeChoice })),
    );
    $$('[data-motion-choice]').forEach((btn) =>
      btn.addEventListener('click', () => persistSettings({ motion: btn.dataset.motionChoice })),
    );
    $$('[data-language-choice]').forEach((btn) =>
      btn.addEventListener('click', () =>
        persistSettings({ ui_language: btn.dataset.languageChoice }),
      ),
    );
    $$('[data-setting-toggle]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const key = btn.dataset.settingToggle;
        persistSettings({ [key]: !state.settings[key] });
      }),
    );
    $('#btn-reset-stats').addEventListener('click', resetStats);
    $('#live-banner-dismiss').addEventListener('click', () => {
      state.warning = null;
      state.error = null;
      renderBanner();
    });
    const extCheck = $('#btn-check-extension');
    if (extCheck)
      extCheck.addEventListener('click', (e) => {
        e.stopPropagation();
        checkExtension(true);
      });
    const extOpen = $('#btn-ext-open');
    if (extOpen) extOpen.addEventListener('click', openExtSheet);
    const extSheetRoot = $('#ext-sheet-root');
    if (extSheetRoot)
      extSheetRoot.addEventListener('mousedown', (e) => {
        if (e.target === extSheetRoot) {
          closeExtSheet();
          checkExtension(false);
        }
      });
    const extSheetClose = $('#ext-sheet-close');
    if (extSheetClose)
      extSheetClose.addEventListener('click', () => {
        closeExtSheet();
        checkExtension(false);
      });
    const extSheetCancel = $('#ext-sheet-cancel');
    if (extSheetCancel)
      extSheetCancel.addEventListener('click', (e) => {
        e.stopPropagation();
        closeExtSheet();
        checkExtension(false);
      });
    const extSheetCheck = $('#ext-sheet-check');
    if (extSheetCheck) extSheetCheck.addEventListener('click', () => checkExtension(true));
    window.addEventListener('focus', () => {
      if (activeView() === 'onboarding') checkExtension(false);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && activeView() === 'onboarding') checkExtension(false);
    });
    $('#btn-copy-caption').addEventListener('click', () => {
      const text = currentCaptionCopy();
      if (text) copyText(text, t('Caption'));
    });
    $$('.settings-index a').forEach((link) =>
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const target = document.querySelector(link.getAttribute('href'));
        $$('.settings-index a').forEach((a) => {
          a.classList.toggle('is-active', a === link);
          if (a === link) a.setAttribute('aria-current', 'true');
          else a.removeAttribute('aria-current');
        });
        if (target)
          target.scrollIntoView({ behavior: motionReduced() ? 'auto' : 'smooth', block: 'start' });
      }),
    );
    const themeOptions = $('.theme-options');
    if (themeOptions)
      themeOptions.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        const radios = $$('[data-theme-choice]', themeOptions);
        if (!radios.length) return;
        e.preventDefault();
        const current = radios.findIndex((r) => r.dataset.themeChoice === state.settings.theme);
        const next = radios[((current < 0 ? 0 : current) + step + radios.length) % radios.length];
        next.focus();
        persistSettings({ theme: next.dataset.themeChoice });
      });

    const paletteInput = $('#palette-input');
    paletteInput.addEventListener('input', () => {
      state.paletteQuery = paletteInput.value;
      state.paletteIndex = 0;
      renderPalette();
    });
    $('#palette-root').addEventListener('mousedown', (e) => {
      if (e.target === $('#palette-root')) closePalette();
    });

    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (
        mod &&
        !e.altKey &&
        !e.shiftKey &&
        !state.latencyFullscreen &&
        !state.routerFullscreen &&
        (e.code === 'KeyK' || e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault();
        if (state.paletteOpen) closePalette();
        else openPalette();
        return;
      }
      if (state.latencyFullscreen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeLatencyFullscreen();
          return;
        }
        if (e.key === 'Tab') {
          const root = $('#latency-fullscreen');
          const list = root ? focusables(root) : [];
          if (list.length) {
            e.preventDefault();
            const first = list[0],
              last = list[list.length - 1];
            const active = document.activeElement;
            if (e.shiftKey)
              (active === first || !root.contains(active)
                ? last
                : list[Math.max(0, list.indexOf(active) - 1)]
              ).focus();
            else
              (active === last || !root.contains(active)
                ? first
                : list[Math.min(list.length - 1, list.indexOf(active) + 1)]
              ).focus();
          }
        }
        return;
      }
      if (state.routerFullscreen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeRouterFullscreen();
          return;
        }
        if (e.key === 'Tab') {
          const root = $('#router-fullscreen');
          const list = root ? focusables(root) : [];
          if (list.length) {
            e.preventDefault();
            const first = list[0],
              last = list[list.length - 1];
            const active = document.activeElement;
            if (e.shiftKey)
              (active === first || !root.contains(active)
                ? last
                : list[Math.max(0, list.indexOf(active) - 1)]
              ).focus();
            else
              (active === last || !root.contains(active)
                ? first
                : list[Math.min(list.length - 1, list.indexOf(active) + 1)]
              ).focus();
          }
        }
        return;
      }
      if (state.paletteOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closePalette();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setPaletteActive(state.paletteIndex + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setPaletteActive(state.paletteIndex - 1);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          runPaletteItem(state.paletteIndex);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          paletteInput.focus();
        }
        return;
      }
      if (!$('#modal-root').hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeModal();
          return;
        }
        if (e.key === 'Tab') {
          const root = $('#modal-root .key-sheet');
          const list = focusables(root);
          if (!list.length) return;
          const first = list[0],
            last = list[list.length - 1];
          if (
            e.shiftKey &&
            (document.activeElement === first || !root.contains(document.activeElement))
          ) {
            e.preventDefault();
            last.focus();
          } else if (
            !e.shiftKey &&
            (document.activeElement === last || !root.contains(document.activeElement))
          ) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (state.extSheetOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeExtSheet();
          checkExtension(false);
          return;
        }
        if (e.key === 'Tab') {
          const root = $('#ext-sheet-root .key-sheet');
          const list = focusables(root);
          if (!list.length) return;
          const first = list[0],
            last = list[list.length - 1];
          if (
            e.shiftKey &&
            (document.activeElement === first || !root.contains(document.activeElement))
          ) {
            e.preventDefault();
            last.focus();
          } else if (
            !e.shiftKey &&
            (document.activeElement === last || !root.contains(document.activeElement))
          ) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (state.liveMenuOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeLiveMenu(true);
          return;
        }
        if (e.key === 'Tab') closeLiveMenu();
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          const menu = $('#live-open-menu');
          const items = menu ? Array.from(menu.querySelectorAll('.menu-item:not(:disabled)')) : [];
          if (items.length) {
            e.preventDefault();
            const at = items.indexOf(document.activeElement);
            const next =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? items.length - 1
                  : e.key === 'ArrowDown'
                    ? (at + 1 + items.length) % items.length
                    : (at - 1 + items.length) % items.length;
            items[next].focus();
          }
          return;
        }
      }
      if (state.exportMenuOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeExportMenu(true);
          return;
        }
        if (e.key === 'Tab') {
          closeExportMenu(true);
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          const menu = $('#data-export-menu');
          const items = menu ? Array.from(menu.querySelectorAll('.menu-item:not(:disabled)')) : [];
          if (items.length) {
            e.preventDefault();
            const at = items.indexOf(document.activeElement);
            const next =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? items.length - 1
                  : e.key === 'ArrowDown'
                    ? (at + 1 + items.length) % items.length
                    : (at - 1 + items.length) % items.length;
            items[next].focus();
          }
          return;
        }
      }
      if (state.providerMenu) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeProviderMenu(true);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const menu = document.querySelector(
            `[data-provider-menu-pop="${CSS.escape(state.providerMenu)}"]`,
          );
          const items = menu ? Array.from(menu.querySelectorAll('.menu-item:not(:disabled)')) : [];
          if (items.length) {
            e.preventDefault();
            const at = items.indexOf(document.activeElement);
            const next =
              e.key === 'ArrowDown'
                ? (at + 1 + items.length) % items.length
                : (at - 1 + items.length) % items.length;
            items[next].focus();
          }
          return;
        }
        if (e.key === 'Tab') {
          closeProviderMenu();
        }
      }
      if (state.providerRemoveOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeProviderRemove();
          return;
        }
        if (e.key === 'Tab') {
          trapTab(e, $('#provider-remove-root .key-sheet'));
        }
        return;
      }
      if (state.dataClearOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeDataClear();
          return;
        }
        if (e.key === 'Tab') {
          const root = $('#data-clear-root .key-sheet');
          trapTab(e, root);
        }
        return;
      }
      if (state.modelAddOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeModelAdd();
          return;
        }
        if (e.key === 'Tab') {
          trapTab(e, $('#model-add-root .key-sheet'));
        }
        return;
      }
      if (state.modelRemoveOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeModelRemove();
          return;
        }
        if (e.key === 'Tab') {
          trapTab(e, $('#model-remove-root .key-sheet'));
        }
        return;
      }
      if (e.key === 'Escape' && isNarrow() && railDrawer) {
        e.preventDefault();
        toggleSidebar(false);
        return;
      }
      // A focus that is still parked on an element inside a just-hidden overlay
      // (e.g. the palette input right after Escape) is not real typing.
      const typingTarget = (target) =>
        Boolean(target) &&
        target.offsetParent !== null &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (mod && !e.altKey && !e.shiftKey && (e.code === 'KeyB' || e.key.toLowerCase() === 'b')) {
        if (!typingTarget(e.target)) {
          e.preventDefault();
          toggleSidebar();
        }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (typingTarget(e.target)) return;
        const match = /^Digit([123456])$/.exec(e.code || '');
        const digit = match
          ? match[1]
          : ['1', '2', '3', '4', '5', '6'].includes(e.key)
            ? e.key
            : '';
        if (digit) {
          e.preventDefault();
          switchView(['live', 'keys', 'settings', 'data', 'models', 'metrics'][Number(digit) - 1]);
        }
      }
    });

    const mainEl = $('#main');
    if (mainEl && window.ResizeObserver) {
      new ResizeObserver(() => scheduleScrollSync()).observe(mainEl);
    }
    if (window.MutationObserver) {
      new MutationObserver(() => scheduleScrollSync()).observe(mainEl || document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['hidden', 'class'],
      });
    }
    window.addEventListener('resize', scheduleScrollSync);
    bindAutohideScrollbars();
    if (motionQuery && motionQuery.addEventListener)
      motionQuery.addEventListener('change', () => applyTheme());
    if (themeQuery && themeQuery.addEventListener)
      themeQuery.addEventListener('change', () => {
        if (state.settings.theme === 'auto') applyTheme();
      });
    if (narrowQuery && narrowQuery.addEventListener)
      narrowQuery.addEventListener('change', () => {
        railDrawer = false;
        applySidebar();
        scheduleScrollSync();
        renderRouter();
      });
  }

  function openRouterFullscreen() {
    state.routerFullscreen = true;
    state.lastFocusBeforeRouter = document.activeElement;
    const root = $('#router-fullscreen');
    if (root) {
      root.hidden = false;
      root.setAttribute('aria-modal', 'true');
    }
    const frame = $('.app-frame');
    if (frame) frame.inert = true;
    syncFrameInert();
    // Wait for layout so the SVG gets the overlay's real pixel size.
    requestAnimationFrame(() => {
      renderRouter();
      const close = $('#router-fullscreen-close');
      if (close) close.focus();
    });
  }
  function closeRouterFullscreen() {
    if (!state.routerFullscreen) return;
    state.routerFullscreen = false;
    const root = $('#router-fullscreen');
    if (root) {
      root.hidden = true;
      root.removeAttribute('aria-modal');
    }
    syncFrameInert();
    renderRouter();
    if (window.SelaGatewayScene) window.SelaGatewayScene.sync({ fullscreen: false });
    // openRouterFullscreen renders in a rAF and focuses its close button there;
    // defer the focus restore so that pending frame cannot steal it back.
    const back =
      state.lastFocusBeforeRouter && state.lastFocusBeforeRouter.focus
        ? state.lastFocusBeforeRouter
        : $('#router-expand');
    state.lastFocusBeforeRouter = null;
    const restore = () => {
      if (back && back.isConnected) back.focus();
      else {
        const btn = $('#router-expand');
        if (btn) btn.focus();
      }
    };
    requestAnimationFrame(restore);
  }

  function bindMetricsEvents() {
    const expand = $('#router-expand');
    if (expand) expand.addEventListener('click', openRouterFullscreen);
    // Zoom docks (in-card + fullscreen): one delegated handler per control.
    $$('.zoom-dock [data-zoom-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dock = btn.closest('.zoom-dock');
        if (dock && dock.dataset.zoomTarget)
          zoomStep(dock.dataset.zoomTarget, btn.dataset.zoomStep);
      });
    });
    const latExpand = $('#latency-expand');
    if (latExpand) latExpand.addEventListener('click', openLatencyFullscreen);
    const latClose = $('#latency-fullscreen-close');
    if (latClose) latClose.addEventListener('click', closeLatencyFullscreen);
    const latRoot = $('#latency-fullscreen');
    if (latRoot)
      latRoot.addEventListener('mousedown', (e) => {
        if (e.target === latRoot) closeLatencyFullscreen();
      });
    window.addEventListener('resize', () => {
      if (state.latencyFullscreen) renderLatencyPercentiles();
      syncZoomDocks('latency');
      syncZoomDocks('router');
    });
    // The plot box also changes when the overlay opens at a different width than
    // the last window resize (e.g. viewport switched while closed): re-render on
    // size changes so the SVG viewBox always matches the rendered pixel width.
    if (window.ResizeObserver) {
      const plot = document.getElementById('latency-chart-plot');
      if (plot) {
        let latPending = 0;
        new ResizeObserver(() => {
          if (latPending || !state.latencyFullscreen) return;
          latPending = requestAnimationFrame(() => {
            latPending = 0;
            if (state.latencyFullscreen) renderLatencyFullscreen();
          });
        }).observe(plot);
      }
    }
    const closeFs = $('#router-fullscreen-close');
    if (closeFs) closeFs.addEventListener('click', closeRouterFullscreen);
    const fsRoot = $('#router-fullscreen');
    if (fsRoot)
      fsRoot.addEventListener('mousedown', (e) => {
        if (e.target === fsRoot) closeRouterFullscreen();
      });
    window.addEventListener('resize', () => {
      renderRouter();
    });
    // Re-layout the gateway whenever its stage changes width (sidebar toggle, fullscreen).
    if (window.ResizeObserver) {
      let pending = 0;
      const ro = new ResizeObserver(() => {
        if (pending) return;
        pending = requestAnimationFrame(() => {
          pending = 0;
          if (activeView() !== 'metrics') return;
          renderRouter();
        });
      });
      for (const id of ['router-stage', 'router-stage-full']) {
        const el = document.getElementById(id);
        if (el) ro.observe(el);
      }
    }
    // Sidebar toggles animate grid-template-columns for 200ms; re-layout after it settles.
    const shell = document.querySelector('.shell');
    if (shell) {
      let settle = 0;
      const observer = new MutationObserver(() => {
        clearTimeout(settle);
        settle = setTimeout(() => {
          if (activeView() === 'metrics') renderRouter();
        }, 240);
      });
      observer.observe(document.getElementById('app-frame') || shell, {
        attributes: true,
        attributeFilter: ['data-sidebar'],
      });
    }
    if (window.SelaOnboardScene)
      window.addEventListener('sela:scene-change', () => {
        if (activeView() === 'onboarding' && gsapReady() && !onboardTl) animateOnboardEnter();
      });
    const search = $('#metrics-search');
    if (search)
      search.addEventListener('input', () => {
        state.metricsPage.search = search.value;
        state.metricsPage.page = 1;
        state.metricsPage.live = [];
        if (metricsSearchTimer) clearTimeout(metricsSearchTimer);
        metricsSearchTimer = setTimeout(() => {
          metricsSearchTimer = 0;
          loadMetrics();
        }, 220);
      });
    const role = $('#metrics-role');
    if (role)
      role.addEventListener('change', () => {
        state.metricsPage.role = role.value;
        state.metricsPage.page = 1;
        state.metricsPage.live = [];
        loadMetrics();
      });
    const status = $('#metrics-status');
    if (status)
      status.addEventListener('change', () => {
        state.metricsPage.status = status.value;
        state.metricsPage.page = 1;
        state.metricsPage.live = [];
        loadMetrics();
      });
    $$('[data-metrics-nav]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const m = state.metricsPage;
        const pages = metricsLastPages;
        const target =
          btn.dataset.metricsNav === 'first'
            ? 1
            : btn.dataset.metricsNav === 'prev'
              ? m.page - 1
              : btn.dataset.metricsNav === 'next'
                ? m.page + 1
                : pages;
        const next = Math.min(Math.max(1, target), pages);
        if (next === m.page) return;
        m.page = next;
        m.live = [];
        loadMetrics();
      }),
    );
    const refresh = $('#metrics-refresh');
    if (refresh)
      refresh.addEventListener('click', () => {
        state.metricsPage.live = [];
        const svg = refresh.querySelector('svg.icon');
        spinIcon(svg, true);
        Promise.resolve(loadMetrics()).finally(() => spinIcon(svg, false));
      });
  }

  /* ---------------- autohide scrollbars ---------------- */

  // Native scrollbars take zero layout space (CSS); an overlay thumb fades in
  // while a scroller moves and fades out after a short idle window. The veil is
  // fixed-position, so showing it never shifts or widens any element.
  function bindAutohideScrollbars() {
    if (window.__selaScrollbarsBound) return;
    window.__selaScrollbarsBound = true;
    const veil = document.createElement('div');
    veil.className = 'scroll-veil';
    veil.setAttribute('aria-hidden', 'true');
    document.body.appendChild(veil);
    let current = null;
    let hideTimer = 0;
    const idle = () => (motionReduced() ? 350 : 850);
    const scrollerOf = (el) => {
      if (!(el instanceof Element)) return null;
      const cs = getComputedStyle(el);
      const scrollableY =
        /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      const scrollableX =
        /(auto|scroll|overlay)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
      return scrollableY || scrollableX ? el : null;
    };
    const hide = () => {
      veil.classList.remove('is-visible');
      current = null;
      if (watchRaf) {
        cancelAnimationFrame(watchRaf);
        watchRaf = 0;
      }
    };
    // Switching views resets #main's scroll to the top: hide the thumb now and
    // ignore the programmatic scroll event that reset would fire on the next frame.
    let quietScroller = null;
    window.__selaHideVeil = (el) => {
      hide();
      quietScroller = el || null;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          quietScroller = null;
        }),
      );
    };
    let watchRaf = 0;
    // The veil is fixed-position, so it must disappear the moment its scroller
    // is hidden, detached, off-screen or shrunk — for ANY container: compact
    // sidebar drawer, modal, palette, fullscreen, menu, closed view, etc.
    const scrollerShown = (el) => {
      if (!el || !el.isConnected) return false;
      if (el.closest('[hidden]')) return false;
      // A scroller inside a view that is no longer the active one is invisible.
      if (el.closest('.view') && !el.closest('.view.is-active')) return false;
      // The compact sidebar stays in the DOM translated off-screen while closed.
      if (el.closest('#sidebar') && $('.app-frame')?.dataset.sidebar === 'closed') return false;
      if (!scrollerOf(el)) return false;
      const r = el.getBoundingClientRect();
      return (
        r.width > 1 &&
        r.height > 1 &&
        r.right > 0 &&
        r.bottom > 0 &&
        r.left < window.innerWidth &&
        r.top < window.innerHeight
      );
    };
    const watch = () => {
      watchRaf = 0;
      if (!current) return;
      if (!scrollerShown(current)) {
        clearTimeout(hideTimer);
        hide();
        return;
      }
      watchRaf = requestAnimationFrame(watch);
    };
    const place = (el) => {
      const r = el.getBoundingClientRect();
      const bar = 6;
      const gap = 2;
      const inset = 4;
      const vertical = el.scrollHeight > el.clientHeight + 1;
      if (vertical) {
        const view = el.clientHeight;
        const len = Math.max(
          28,
          Math.round((view - 2 * inset) * Math.min(1, view / Math.max(1, el.scrollHeight))),
        );
        const t = Math.min(1, Math.max(0, el.scrollTop / Math.max(1, el.scrollHeight - view)));
        const top = r.top + (el.clientTop || 0) + inset + t * Math.max(0, view - 2 * inset - len);
        Object.assign(veil.style, {
          width: `${bar}px`,
          height: `${len}px`,
          left: `${Math.round(r.right - gap - bar)}px`,
          top: `${Math.round(top)}px`,
        });
        return;
      }
      // Horizontal scroller (e.g. metrics strip at 100% zoom).
      const view = el.clientWidth;
      const len = Math.max(
        28,
        Math.round((view - 2 * inset) * Math.min(1, view / Math.max(1, el.scrollWidth))),
      );
      const t = Math.min(1, Math.max(0, el.scrollLeft / Math.max(1, el.scrollWidth - view)));
      const left = r.left + (el.clientLeft || 0) + inset + t * Math.max(0, view - 2 * inset - len);
      Object.assign(veil.style, {
        height: `${bar}px`,
        width: `${len}px`,
        left: `${Math.round(left)}px`,
        top: `${Math.round(r.bottom - gap - bar)}px`,
      });
    };
    const show = (el) => {
      const sc = scrollerOf(el);
      if (!sc) return;
      current = sc;
      place(sc);
      veil.classList.add('is-visible');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, idle());
      if (!watchRaf) watchRaf = requestAnimationFrame(watch);
    };
    document.addEventListener(
      'scroll',
      (e) => {
        const el = e.target;
        if (!(el instanceof Element)) return;
        if (quietScroller && el === quietScroller) return;
        // Only paint the gesture that moved: capture phase sees the scroller itself.
        if (scrollerOf(el)) show(el);
      },
      { capture: true, passive: true },
    );
    // Any overlay closing (hidden attr on root, class swap, view switch) drops
    // the veil at once instead of waiting for the idle timer.
    if (window.MutationObserver) {
      new MutationObserver(() => {
        if (current && !scrollerShown(current)) {
          clearTimeout(hideTimer);
          hide();
        }
      }).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'class', 'data-sidebar', 'inert'],
      });
    }
    window.addEventListener('resize', () => {
      if (current) place(current);
    });
    window.addEventListener('blur', hide);
    document.addEventListener('mousedown', (e) => {
      if (current && !current.contains(e.target)) hide();
    });
    bindEdgeFades();
  }

  // Soft edge fade on scrollports (parity with the extension's scrollport):
  // top/bottom mask only while content overflows past that edge.
  function updateScrollerFade(el) {
    if (!el || !(el instanceof Element)) return;
    const end = el.scrollHeight - el.clientHeight;
    if (end <= 2) {
      el.removeAttribute('data-fade-top');
      el.removeAttribute('data-fade-bottom');
      return;
    }
    const top = Math.round(el.scrollTop);
    if (end - top > 1 && top > 0) el.setAttribute('data-fade-top', '');
    else el.removeAttribute('data-fade-top');
    if (end - top > 1) el.setAttribute('data-fade-bottom', '');
    else el.removeAttribute('data-fade-bottom');
  }
  function refreshScrollerFades() {
    const list = [
      $('#main'),
      $('#sidebar .rail-inner'),
      $('#view-onboarding .onboard'),
      $('#chat-stream'),
      $('#caption-card .caption-body'),
      $('#latency-strip-viewport'),
    ];
    list.forEach(updateScrollerFade);
  }
  function bindEdgeFades() {
    if (window.__selaEdgeFadesBound) return;
    window.__selaEdgeFadesBound = true;
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        refreshScrollerFades();
      });
    };
    document.addEventListener(
      'scroll',
      (e) => {
        if (e.target instanceof Element) updateScrollerFade(e.target);
      },
      { capture: true, passive: true },
    );
    window.addEventListener('resize', schedule);
    const main = $('#main');
    if (main) {
      new MutationObserver(schedule).observe(main, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      });
    }
    const ob = $('#view-onboarding');
    if (ob)
      new MutationObserver(schedule).observe(ob, { attributes: true, attributeFilter: ['class'] });
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(schedule);
      [main, $('#sidebar .rail-inner'), $('#view-onboarding .onboard')].forEach((el) => {
        if (el) ro.observe(el);
      });
    }
    window.__selaRefreshFades = schedule;
    schedule();
  }

  /* ---------------- boot ---------------- */

  function setupSignal() {
    if (typeof window.SelaSignalEngine !== 'function') return;
    try {
      engine = new window.SelaSignalEngine();
      engine.setReduced(motionReduced());
      engine.setView(activeView());
    } catch (_) {
      engine = null;
    }
  }

  async function boot() {
    applyLanguage();
    bindStaticEvents();
    bindMetricsEvents();
    bindIconMotion();
    setupSignal();
    applyTheme();
    setOnboardingStep('pick');
    renderAll();
    setInterval(updateClock, 1000);
    checkExtension();
    try {
      // Subscribe before pulling the snapshot so no event emitted during boot is lost.
      await listen('sela://event', onEvent);
      const status = await invoke('app_status');
      applyStatus(status);
      // Mark booted before the final render: viewFor() only gates onboarding on
      // real status once booted, so the status-driven render must see it.
      document.documentElement.dataset.booted = 'true';
      renderAll();
      animateOnboardEnter();
      // Auto-start when ANY configured provider has a key (DeepSeek-only
      // installs have no Google keys in `state.keys`).
      const anyKeys = (state.providers || []).some(
        (p) => Array.isArray(p.keys) && p.keys.length > 0,
      );
      if ((state.keys.length > 0 || anyKeys) && !state.running) await startConnector(true);
    } catch (err) {
      document.documentElement.dataset.booted = 'true';
      if (!errText(err).includes('TAURI_UNAVAILABLE'))
        showToast('error', t('Gagal memuat'), t('Antarmuka tidak dapat terhubung ke inti Sela.'));
      renderAll();
    }
  }

  function getDebug() {
    return { engine: engine ? engine.getDebug() : null };
  }

  window.__SELA_APP__ = {
    state,
    onEvent,
    renderAll,
    applyStatus,
    switchView,
    showToast,
    invoke,
    openPalette,
    closePalette,
    detectKeys,
    getDebug,
    loadData,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
