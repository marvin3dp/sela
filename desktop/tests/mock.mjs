// Shared Tauri/WebView mock for Sela desktop UI tests.
// Injected with page.addInitScript(mockScript) before the UI loads.
//
// Shape mirrors desktop/src-tauri/src: AppStatus, ProviderStatus, ModelStatus,
// HistoryPage/UsagePage/MetricsPage and every #[tauri::command] the UI calls.
// window.__mock exposes the mutable state and recorded calls for assertions:
//   { state, calls, copied, emit, status, extension, history, usage,
//     metrics, setSettings, reset }
export const mockScript = `
(() => {
  /* ------------------------------------------------------------ plumbing */
  const listeners = {};
  const calls = [];
  const copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => { copied.push(String(text)); } },
  });

  /* --------------------------------------------------------------- state */
  let state = {
    running: false,
    keys: [],
    key_source: 'none',
    env_keys: 0,
    providers: [],            // custom providers added from the UI
    settings: {
      theme: 'auto', motion: 'full', notifications: true, autostart: false,
      minimize_to_tray: true, onboarding_done: false, sidebar_open: true, ui_language: 'system',
    },
    history_memory: false,
    notices: [],
    activeModels: { google: ['gemini-3.5-flash-lite'], 'google-stt': ['gemini-transcribe-live-1'], deepseek: [], 'deepseek-stt': [], 'deepgram-stt': [] },
    builtinModels: {},
  };
  const builtinKeys = {};     // provider id -> masked tails for builtin non-Google providers
  let providerSeq = 1;

  const extension = { detected: true, browsers: ['Chromium'] };
  const history = [];
  const usage = [];
  const metricsSeed = [];

  /* --------------------------------------------------------------- seeds */
  const model = (name, day, hits) => ({ model: name, ready: true, inflight: 0, hits_last_minute: hits, day_hits: day, cooldown_ms: 0, quota: 0 });
  const mkKey = (tail, i, which) => ({
    key: i, tail, ready: true, cooldown_ms: 0, quota: 0, ok: 2,
    models: [{
      model: which === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : which,
      ready: true, inflight: 0, hits_last_minute: 1, day_hits: 3, cooldown_ms: 0, quota: 0,
    }],
  });
  const keyStatus = (tail, i) => ({
    key: i, tail, ready: true, cooldown_ms: 0, quota: 0, ok: 3 + i,
    models: [model('gemini-3.1-flash-lite', 14, 1), model('live', 22, 2)],
  });
  const deepseekKeys = (id) => (builtinKeys[id] || []).map((tail, i) => ({ ...mkKey(tail, i + 1, 'deepseek-flash'), from_env: false }));

  // Builtin providers keep their active-model rotation in mock state so
  // toggle_model mutates the same array that status() reports.
  const tierInfo = (p) => {
    if (!p.builtin) return { tier: 'custom', limit_rpm: 0, limit_rpd: 0, custom_base: true };
    const fmt = (p.prefix === 'deepseek' ? 'deepseek' : p.prefix === 'deepgram' ? 'deepgram' : String(p.format || ''));
    if (fmt === 'google') return { tier: 'free', limit_rpm: p.role === 'stt' ? 30 : 10, limit_rpd: p.role === 'stt' ? 300 : 500, custom_base: false };
    if (fmt === 'openai') return { tier: 'payg', limit_rpm: 5000, limit_rpd: 0, custom_base: false };
    if (fmt === 'anthropic') return { tier: 'payg', limit_rpm: 4000, limit_rpd: 0, custom_base: false };
    if (fmt === 'deepseek' || fmt === 'deepgram') return { tier: 'payg', limit_rpm: 0, limit_rpd: 0, custom_base: false };
    return { tier: 'custom', limit_rpm: 0, limit_rpd: 0, custom_base: true };
  };
  const builtinGoogle = () => ({
    id: 'google', prefix: 'google', name: 'Google AI Studio', role: 'ai', format: 'google',
    base_url: 'https://generativelanguage.googleapis.com/v1beta',
    models: state.builtinModels.google || ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'],
    keys: state.keys, builtin: true, active_models: state.activeModels.google,
  });
  const builtinGoogleStt = () => ({
    id: 'google-stt', prefix: 'google', name: 'Google AI Studio', role: 'stt', format: 'google',
    base_url: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
    models: state.builtinModels['google-stt'] || ['gemini-transcribe-live-1'],
    keys: state.keys, builtin: true, active_models: state.activeModels['google-stt'],
  });
  const builtinDeepseekAi = () => ({
    id: 'deepseek', prefix: 'deepseek', name: 'DeepSeek', role: 'ai', format: 'openai',
    base_url: 'https://api.deepseek.com', models: state.builtinModels.deepseek || ['deepseek-flash', 'deepseek-v4-pro'],
    keys: deepseekKeys('deepseek'), builtin: true, active_models: state.activeModels.deepseek,
  });
  const builtinDeepseekStt = () => ({
    id: 'deepseek-stt', prefix: 'deepseek', name: 'DeepSeek', role: 'stt', format: 'deepseek',
    base_url: 'https://api.deepseek.com/v1', models: state.builtinModels['deepseek-stt'] || ['deepseek-asr'],
    keys: deepseekKeys('deepseek-stt'), builtin: true, active_models: state.activeModels['deepseek-stt'],
  });
  const builtinDeepgramStt = () => ({
    id: 'deepgram-stt', prefix: 'deepgram', name: 'Deepgram', role: 'stt', format: 'deepgram',
    base_url: 'https://api.deepgram.com', models: state.builtinModels['deepgram-stt'] || ['nova-3'],
    keys: deepseekKeys('deepgram-stt'), builtin: true, active_models: state.activeModels['deepgram-stt'],
  });
  const modelProbesFor = (p) => {
    const out = {};
    for (const m of p.models || []) {
      const hit = state.modelProbes && state.modelProbes[p.id + '\\0' + m];
      if (hit) out[m] = hit.code;
    }
    return out;
  };
  const allProviders = () => [
    builtinGoogle(), builtinGoogleStt(), builtinDeepseekAi(), builtinDeepseekStt(), builtinDeepgramStt(),
    ...(state.providers || []),
  ].map((p) => ({ key_status: 'none', probe_code: '', probe_detail: '', ...p, ...(state.probes && state.probes[p.id] ? state.probes[p.id] : {}), ...(p.tier ? { tier: p.tier, limit_rpm: p.limit_rpm, limit_rpd: p.limit_rpd, custom_base: p.custom_base } : tierInfo(p)), model_probes: modelProbesFor(p) }));
  const providerModels = (role) => {
    const out = [];
    for (const p of allProviders().filter((x) => x.role === role)) {
      for (const m of p.models) {
        out.push({
          provider: p.id, provider_name: p.name, prefix: p.prefix, model: m,
          id: role + '/' + p.prefix + '/' + m, format: p.format, role, enabled: p.active_models.includes(m),
        });
      }
    }
    return out;
  };
  // Builtin active-model lists live in state.activeModels; custom providers mutate in place.
  const activeListOf = (providerId) => {
    if (Object.prototype.hasOwnProperty.call(state.activeModels, providerId)) return state.activeModels[providerId];
    const p = (state.providers || []).find((x) => x.id === providerId);
    return p ? p.active_models : null;
  };

  const status = () => ({
    running: state.running, port: 43127, keys: state.keys, key_source: state.key_source,
    env_keys: state.env_keys, settings: { ...state.settings }, version: '0.0.2', extension_version: '0.0.2',
    origin: 'chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb', ws_url: 'ws://127.0.0.1:43127/sela',
    history_memory: state.history_memory, notices: state.notices.slice(),
    providers: allProviders(), ai_models: providerModels('ai'), stt_models: providerModels('stt'),
  });

  for (let i = 0; i < 18; i++) {
    metricsSeed.push({
      id: 100 + i, ts: 1766400000000 - i * 60000,
      provider: i % 5 === 0 ? 'openai' : i % 4 === 0 ? 'deepseek' : 'google',
      keyTail: '…aaaa',
      model: i % 5 === 0 ? 'whisper-1' : i % 4 === 0 ? 'deepseek-flash' : 'gemini-3.5-flash-lite',
      role: i % 5 === 0 ? 'stt' : i % 4 === 0 ? 'compose' : 'translate',
      outcome: i % 6 === 0 ? 'QUOTA' : 'ok',
      latencyMs: 180 + i * 17, inputTokens: 120 + i * 3, outputTokens: 32 + i,
      audioMs: i % 5 === 0 ? 2400 + i * 100 : 0,
    });
  }
  history.push(
    { id: 1, ts: 1766400000000, sessionId: 1, kind: 'host', sourceId: 'h1', original: 'Halo semua, selamat malam!', translated: 'Hello everyone, good evening!', reason: null, lang: null, status: 'ok', hostLang: 'id', targetLang: 'en', room: '@room' },
    { id: 2, ts: 1766399900000, sessionId: 1, kind: 'comment', sourceId: 'c1', original: 'Apa kabar?', translated: 'How are you?', reason: null, lang: null, status: 'ok', hostLang: 'id', targetLang: 'en', room: '@room' },
    { id: 3, ts: 1766399800000, sessionId: 1, kind: 'comment', sourceId: 'c2', original: 'Gagal diterjemahkan', translated: null, reason: 'QUOTA', lang: null, status: 'error', hostLang: 'id', targetLang: 'en', room: '@room' },
    { id: 4, ts: 1766399700000, sessionId: 1, kind: 'draft', sourceId: 'd1', original: 'Draf saya', translated: 'My draft', reason: null, lang: 'en', status: 'ok', hostLang: null, targetLang: null, room: '@room' },
  );
  for (let i = 0; i < 24; i++) {
    usage.push({ id: 10 + i, ts: 1766300000000 - i * 1000, keyIndex: 1, keyTail: '…aaaa', model: 'gemini-3.5-flash-lite', outcome: 'ok', latencyMs: 300 + i, provider: 'google', role: 'translate', inputTokens: 100 + i, outputTokens: 20 + i, audioMs: 0 });
  }
  usage.push(
    { id: 1, ts: 1766400000000, keyIndex: 1, keyTail: '…aaaa', model: 'gemini-3.5-flash-lite', outcome: 'ok', latencyMs: 412, provider: 'google', role: 'translate', inputTokens: 320, outputTokens: 90, audioMs: 0 },
    { id: 2, ts: 1766399900000, keyIndex: 1, keyTail: '…aaaa', model: 'whisper-1', outcome: 'QUOTA', latencyMs: 1250, provider: 'openai', role: 'stt', inputTokens: 0, outputTokens: 0, audioMs: 2400 },
    { id: 3, ts: 1766399800000, keyIndex: 2, keyTail: '…bbbb', model: 'gemini-3.5-flash-lite', outcome: 'AUTH', latencyMs: null, provider: 'google', role: 'translate', inputTokens: 120, outputTokens: 40, audioMs: 0 },
  );

  /* ------------------------------------------------------------- queries */
  const pageOf = (list, q, isHistory) => {
    const search = String((q && q.search) || '').trim().toLowerCase();
    const size = Math.max(1, Number(q && q.pageSize) || 10);
    const filtered = list.filter((row) => {
      if (isHistory) {
        const kind = (q && q.kind) || 'all';
        if (kind !== 'all' && row.kind !== kind) return false;
        if (search && ![row.original, row.translated].some((v) => String(v || '').toLowerCase().includes(search))) return false;
      } else {
        const outcome = (q && q.outcome) || 'all';
        if (outcome === 'ok' && row.outcome !== 'ok') return false;
        if (outcome === 'quota' && row.outcome !== 'QUOTA') return false;
        if (outcome === 'error' && row.outcome === 'ok') return false;
        if (search && ![row.keyTail, row.model].some((v) => String(v || '').toLowerCase().includes(search))) return false;
      }
      return true;
    });
    filtered.sort((a, b) => (b.ts - a.ts) || (b.id - a.id));
    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(Math.max(1, Number(q && q.page) || 1), pages);
    return { items: filtered.slice((page - 1) * size, page * size), total, page, pageSize: size };
  };

  // Mirrors parse_keys() in the Rust connector: plain text splits on
  // commas/newlines/semicolons/whitespace; an array splits on commas,
  // newlines or semicolons only (so [a b] is a single key), and object
  // arrays are rejected.
  const parseKeys = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return [];
    let parts;
    if (text.startsWith('[') && text.endsWith(']')) {
      const inner = text.slice(1, -1).trim();
      parts = inner && !inner.startsWith('{') ? inner.split(/[,\\n;]/) : [];
    } else {
      parts = text.split(/[\\s,;]+/);
    }
    const out = [];
    for (const part of parts) {
      const key = part.trim().replace(/^["']|["']$/g, '');
      if (/^[A-Za-z0-9._-]{4,512}$/.test(key) && !out.includes(key)) out.push(key);
    }
    return out;
  };

  const emit = (ev) => (listeners['sela://event'] || []).forEach((fn) => fn({ payload: ev }));

  window.__mock = {
    calls, copied, emit, status, extension, history, usage, metrics: metricsSeed,
    get state() { return state; },
    set state(v) { state = v; },
    setSettings(patch) { state.settings = { ...state.settings, ...patch }; return status(); },
    reset() { state = { running: false, keys: [], key_source: 'none', env_keys: 0, providers: [], settings: { theme: 'auto', motion: 'full', notifications: true, autostart: false, minimize_to_tray: true, onboarding_done: false, sidebar_open: true, ui_language: 'system' }, history_memory: false, notices: [], activeModels: { google: ['gemini-3.5-flash-lite'], 'google-stt': ['gemini-transcribe-live-1'], deepseek: [], 'deepseek-stt': [], 'deepgram-stt': [] }, builtinModels: {}, probes: {}, modelProbes: {} }; calls.length = 0; copied.length = 0; },
  };

  /* ------------------------------------------------------------ commands */
  window.__TAURI__ = {
    core: {
      invoke: async (cmd, args = {}) => {
        calls.push([cmd, args]);
        switch (cmd) {
          case 'app_status': return status();
          case 'probe_provider': {
            const p = allProviders().find((x) => x.id === args.id);
            if (!p) throw new Error('NOT_FOUND');
            const hasKey = (p.keys || []).length > 0 || ((p.id === 'google' || p.id === 'google-stt') && state.keys.length > 0);
            state.probes = state.probes || {};
            // Real ProbeResult: tier is null on a 200 OK (only a 429 quota body
            // reveals a paid hint); a tier can be injected via state.probeTier.
            state.probes[p.id] = { key_status: hasKey ? 'ok' : 'no_key', probe_code: hasKey ? 'OK' : 'NO_KEY', probe_detail: hasKey ? 'Kunci valid.' : 'Belum ada kunci API.' };
            const hint = (state.probeTier || {})[p.id];
            if (hasKey && hint) state.probes[p.id].tier = hint;
            // A real 200 OK probe records no tier: the provider keeps its
            // static table (Google free 10/500, STT 30/300); only a 429 quota
            // body flips a hint to "payg". state.probeTier can inject one.
            return { code: hasKey ? 'OK' : 'NO_KEY', ok: hasKey, detail: state.probes[p.id].probe_detail, tier: state.probes[p.id].tier || null, latency_ms: 1 };
          }
          case 'probe_provider_model': {
            const p = allProviders().find((x) => x.id === args.id);
            if (!p) throw new Error('NOT_FOUND');
            if (!p.models.includes(args.model)) throw new Error('NOT_FOUND');
            const hasKey = (p.keys || []).length > 0 || ((p.id === 'google' || p.id === 'google-stt') && state.keys.length > 0);
            const missing = /missing|nope|unknown/.test(String(args.model));
            const code = !hasKey ? 'NO_KEY' : missing ? 'MODEL' : 'OK';
            state.modelProbes = state.modelProbes || {};
            state.modelProbes[p.id + '\\0' + args.model] = { code, detail: code === 'OK' ? 'Model tersedia.' : code === 'MODEL' ? 'Model tidak tersedia.' : 'Belum ada kunci API.' };
            return { code, ok: code === 'OK', detail: state.modelProbes[p.id + '\\0' + args.model].detail, tier: null, latency_ms: 1 };
          }
          case 'set_native_language': return null;
          case 'start_connector': {
            // Mirror start_locked: no active AI model whose provider has a key -> NO_KEY.
            const providers = allProviders();
            const aiModels = providerModels('ai');
            const hasAiKey = aiModels.some(
              (m) =>
                m.enabled &&
                (() => {
                  const p = providers.find((x) => x.id === m.provider);
                  return (
                    p &&
                    ((p.keys || []).length > 0 ||
                      (m.provider === 'google' && state.keys.length > 0))
                  );
                })(),
            );
            if (!hasAiKey && !state.allowStartWithoutKeys) throw new Error('NO_KEY');
            state.running = true;
            return status();
          }
          case 'stop_connector': state.running = false; return status();

          case 'add_keys': {
            for (const key of parseKeys(args.raw)) {
              const tail = '…' + key.slice(-4);
              if (!state.keys.some((k) => k.tail === tail)) state.keys.push(keyStatus(tail, state.keys.length + 1));
            }
            state.key_source = 'file';
            return status();
          }
          case 'remove_key': {
            state.keys = state.keys.filter((k) => Number(k.key) !== Number(args.index)).map((k, i) => ({ ...k, key: i + 1 }));
            return status();
          }
          case 'add_provider_keys': {
            builtinKeys[args.id] = parseKeys(args.raw).map((k) => '…' + k.slice(-4));
            const first = { deepseek: 'deepseek-flash', 'deepseek-stt': 'deepseek-asr', 'deepgram-stt': 'nova-3' }[args.id];
            if (first && !state.activeModels[args.id].length) state.activeModels[args.id] = [first];
            return status();
          }
          case 'remove_provider_key': {
            if (args.id === 'google' || args.id === 'google-stt') throw new Error('PROVIDER_BUILTIN');
            const index = Number(args.index);
            if (!Number.isInteger(index) || index < 1) throw new Error('NOT_FOUND');
            if (Object.prototype.hasOwnProperty.call(builtinKeys, args.id)) {
              if (index > builtinKeys[args.id].length) throw new Error('NOT_FOUND');
              builtinKeys[args.id].splice(index - 1, 1);
              return status();
            }
            const p = (state.providers || []).find((x) => x.id === args.id);
            if (!p || index > p.keys.length) throw new Error('NOT_FOUND');
            p.keys.splice(index - 1, 1);
            return status();
          }
          case 'add_provider': {
            const input = args.input || {};
            const id = 'p-custom' + providerSeq++;
            const role = input.role === 'stt' ? 'stt' : 'ai';
            // Unique ID (prefix) is unique per role; the AI and STT halves of one
            // vendor may share a slug (ids stay ai/<prefix>/... or stt/<prefix>/...).
            if (!/^[a-z][a-z0-9-]*$/.test(String(input.prefix || ''))) throw new Error('PROVIDER_PREFIX');
            if (allProviders().some((p) => p.role === role && p.prefix === input.prefix)) throw new Error('PROVIDER_PREFIX_TAKEN');
            const models = Array.isArray(input.models) && input.models.length
              ? input.models.slice()
              : [input.model || (role === 'stt' ? 'whisper-1' : 'gpt-4o-mini')];
            const keys = String(input.keys || '').split(/[\\s,;]+/).filter(Boolean)
              .map((k, i) => ({ ...mkKey('…' + k.slice(-4), i + 1, role === 'stt' ? 'stt-openai' : 'gemini-3.5-flash-lite'), from_env: false }));
            state.providers.push({
              id, prefix: input.prefix, name: input.name, role,
              format: input.format || 'openai',
              base_url: input.base_url || 'https://api.openai.com/v1',
              models, keys, builtin: false, active_models: models.slice(),
            });
            return status();
          }
          case 'update_provider': {
            const p = (state.providers || []).find((x) => x.id === args.id);
            if (!p) throw new Error('NOT_FOUND');
            const input = args.input || {};
            if (input.prefix && allProviders().some((x) => x.id !== p.id && x.role === p.role && x.prefix === input.prefix)) throw new Error('PROVIDER_PREFIX_TAKEN');
            p.name = input.name || p.name;
            p.prefix = input.prefix || p.prefix;
            p.format = input.format || p.format;
            p.base_url = input.base_url || p.base_url;
            if (Array.isArray(input.models) && input.models.length) p.models = input.models.slice();
            if (String(input.keys || '').trim()) {
              const parsed = parseKeys(input.keys).map((k, i) => ({ ...mkKey('…' + k.slice(-4), i + 1, p.role === 'stt' ? 'stt-openai' : 'gemini-3.5-flash-lite'), from_env: false }));
              if (parsed.length) p.keys = parsed;
            }
            p.active_models = p.active_models.filter((m) => p.models.includes(m));
            for (const m of p.models) if (!p.active_models.includes(m)) p.active_models.push(m);
            return status();
          }
          case 'remove_provider': {
            if (['google', 'google-stt', 'deepseek', 'deepseek-stt', 'deepgram-stt'].includes(args.id)) throw new Error('PROVIDER_BUILTIN');
            const before = state.providers.length;
            state.providers = state.providers.filter((p) => p.id !== args.id);
            if (state.providers.length === before) throw new Error('NOT_FOUND');
            return status();
          }
          case 'add_provider_model': {
            const p = allProviders().find((x) => x.id === args.id);
            if (!p) throw new Error('NOT_FOUND');
            const model = String(args.model || '').trim();
            if (!model || model.length > 120 || /\\s/.test(model)) throw new Error('MODEL_INVALID');
            if (p.models.includes(model)) throw new Error('MODEL_EXISTS');
            if (p.models.length >= 16) throw new Error('MODEL_LIMIT');
            if (p.builtin) state.builtinModels[p.id] = p.models.concat(model);
            else p.models.push(model);
            return status();
          }
          case 'remove_provider_model': {
            const p = allProviders().find((x) => x.id === args.id);
            if (!p) throw new Error('NOT_FOUND');
            const pos = p.models.indexOf(args.model);
            if (pos < 0) throw new Error('NOT_FOUND');
            if (p.models.length <= 1) throw new Error('MODEL_LAST');
            if (p.builtin) {
              const next = p.models.filter((m) => m !== args.model);
              state.builtinModels[p.id] = next;
              state.activeModels[p.id] = (state.activeModels[p.id] || []).filter((m) => m !== args.model);
            } else {
              p.models.splice(pos, 1);
              p.active_models = (p.active_models || []).filter((m) => m !== args.model);
            }
            return status();
          }
          case 'toggle_model': {
            const input = args.input || {};
            const list = activeListOf(input.provider);
            if (!list) throw new Error('NOT_FOUND');
            let next = list.slice();
            if (input.enabled) {
              if (!next.includes(input.model)) {
                if (typeof input.position === 'number' && input.position < next.length) next.splice(input.position, 0, input.model);
                else next.push(input.model);
              } else if (typeof input.position === 'number') {
                next = next.filter((m) => m !== input.model);
                next.splice(Math.min(input.position, next.length), 0, input.model);
              }
            } else {
              next = next.filter((m) => m !== input.model);
            }
            if (Object.prototype.hasOwnProperty.call(state.activeModels, input.provider)) state.activeModels[input.provider] = next;
            else (state.providers || []).find((x) => x.id === input.provider).active_models = next;
            return status();
          }

          case 'save_settings_cmd': state.settings = { ...state.settings, ...args.settings }; return status();
          case 'reset_stats': return null;
          case 'window_action': return null;
          case 'open_url': return null;
          case 'extension_status': return { detected: extension.detected, browsers: [...extension.browsers] };

          case 'history_list': return pageOf(history, args.query || {}, true);
          case 'usage_list': return pageOf(usage, args.query || {}, false);
          case 'export_data': {
            const request = args.request || {};
            const rows = request.tab === 'usage'
              ? pageOf(usage, { search: request.search, outcome: request.filter, pageSize: 999 }, false).total
              : pageOf(history, { search: request.search, kind: request.filter, pageSize: 999 }, true).total;
            const tab = request.tab === 'usage' ? 'usage' : 'history';
            return {
              path: '/home/user/Downloads/sela-' + tab + '-20261223-070000.' + (request.format || 'csv'),
              rows,
            };
          }
          case 'clear_data': history.length = 0; usage.length = 0; return null;

          case 'metrics_list': {
            const q = args.query || {};
            const search = String(q.search || '').trim().toLowerCase();
            const role = q.role || 'all';
            const st = q.status || 'all';
            const filtered = metricsSeed.filter((r) => {
              if (role !== 'all' && r.role !== role) return false;
              if (st === 'ok' && r.outcome !== 'ok') return false;
              if (st === 'error' && r.outcome === 'ok') return false;
              if (search && !((r.model + ' ' + r.provider).toLowerCase().includes(search))) return false;
              return true;
            });
            const size = Math.max(1, Number(q.pageSize) || 10);
            const pages = Math.max(1, Math.ceil(filtered.length / size));
            const page = Math.min(Math.max(1, Number(q.page) || 1), pages);
            const lats = filtered.map((r) => r.latencyMs).filter((v) => v != null).sort((a, b) => a - b);
            const pct = (p) => (lats.length ? lats[Math.min(lats.length - 1, Math.max(0, Math.ceil(lats.length * p) - 1))] : 0);
            return {
              items: filtered.slice((page - 1) * size, page * size), total: filtered.length, page, pageSize: size,
              totals: {
                calls: filtered.length, ok: filtered.filter((r) => r.outcome === 'ok').length,
                errors: filtered.filter((r) => r.outcome !== 'ok').length,
                inputTokens: filtered.reduce((a, r) => a + r.inputTokens, 0),
                outputTokens: filtered.reduce((a, r) => a + r.outputTokens, 0),
                sttCalls: filtered.filter((r) => r.role === 'stt').length,
                sttOk: filtered.filter((r) => r.role === 'stt' && r.outcome === 'ok').length,
                sttErrors: filtered.filter((r) => r.role === 'stt' && r.outcome !== 'ok').length,
                sttAvgMs: 0,
                sttAudioMs: filtered.filter((r) => r.role === 'stt').reduce((a, r) => a + (r.audioMs || 0), 0),
              },
              latencyPercentiles: { p50Ms: pct(0.5), p75Ms: pct(0.75), p90Ms: pct(0.9), p95Ms: pct(0.95), p99Ms: pct(0.99), samples: lats.length },
            };
          }
          default: throw new Error('unknown command ' + cmd);
        }
      },
    },
    event: {
      listen: async (name, cb) => {
        (listeners[name] = listeners[name] || []).push(cb);
        return () => {};
      },
    },
  };
})();
`;
