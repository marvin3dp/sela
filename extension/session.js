import { capture } from './audio.js';
import {
  LOCAL_URL,
  room,
  preferences,
  TARGETS,
  detectLanguage,
  clampComment,
  uiLanguage,
  langLabel,
} from './shared.js';

const connect = (url) => new WebSocket(url);
const json = (socket, message) => socket.send(JSON.stringify(message));
const activeTab = async (api) => (await api.tabs.query({ active: true, currentWindow: true }))[0];
const validTab = (tab, s) => {
  if (tab?.id !== s.tab.id || !tab.active || !tab.url) return false;
  if (room(tab.url) !== s.name) return false;
  // YouTube LIVE is a SPA: the room lives in ?v= (or /live/<id>), and YouTube
  // may canonicalize /live/<id> to /watch?v=<id>, so the room id is the only
  // stable identity. TikTok/Twitch keep the pathname check.
  if (s.frameChat) return true;
  return new URL(tab.url).pathname === s.path;
};

export function checkBridge(openSocket = connect) {
  return new Promise((resolve) => {
    let ws,
      done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ws?.close();
      resolve(ok);
    }
    const timer = setTimeout(() => finish(false), 2800);
    try {
      ws = openSocket(LOCAL_URL);
    } catch {
      return finish(false);
    }
    ws.onopen = () => json(ws, { type: 'check' });
    ws.onmessage = (e) => {
      try {
        finish(JSON.parse(e.data).type === 'available');
      } catch {
        finish(false);
      }
    };
    ws.onerror = ws.onclose = () => finish(false);
  });
}

function captionStyle({ size, motion, pace, position }) {
  return { size, motion, pace, position };
}

// Profile pictures are decoration for the panel only. They are validated here
// and never leave this machine: no name or picture enters the bridge socket.
function cleanAvatar(url) {
  if (typeof url !== 'string') return '';
  const value = url.trim();
  if (!value || value.length > 600) return '';
  // Only TikTok, Twitch, and YouTube avatar CDNs may be loaded by the panel;
  // arbitrary https hosts could be used as a tracking beacon.
  const remote =
    /^https:\/\/(?:[a-z0-9-]+\.)*(?:tiktokcdn(?:-us|-eu|-asia)?\.com|jtvnw\.net|ggpht\.com|googleusercontent\.com)\/[^\s"'<>\\]+$/i.test(
      value,
    );
  const inline = /^data:image\/(?:png|jpeg|jpg|webp|avif);base64,[a-z0-9+/=]+$/i.test(value);
  if (!remote && !inline) return '';
  if (/default_avatar|user[-_]default/i.test(value)) return '';
  return value;
}

// Only the panel reads the packaged font. Chrome ports serialize JSON, so
// send its bytes once per voice session, never to the loopback or cloud.
async function localFont(api, signal, file) {
  if (!api.runtime?.getURL) return '';
  try {
    const response = await fetch(api.runtime.getURL('assets/' + file), { signal });
    if (!response.ok) return '';
    const bytes = new Uint8Array(await response.arrayBuffer());
    let data = '';
    for (let i = 0; i < bytes.length; i += 16384)
      data += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(data);
  } catch {
    return '';
  }
}

// Match captions to final transcripts from this session. A single API batch
// may return several short phrases together. Display those as one readable
// line while keeping each source/translation pair distinct in the history.
function hostEvent(s, e) {
  if (!s.settings.audio || !/^h[1-9]\d{0,9}$/.test(e.id)) return false;
  const n = Number(e.id.slice(1));
  if (e.type === 'host') {
    if (n <= s.lastHost || typeof e.text !== 'string' || !e.text.trim()) return false;
    s.lastHost = n;
    s.waiting.add(n);
    if (s.waiting.size > 30) s.waiting.delete(s.waiting.values().next().value);
    return true;
  }
  if (!s.waiting.delete(n)) return false;
  if (n <= s.displayed) return true; // Older result: history only.
  s.displayed = n;
  if (e.reason || typeof e.text !== 'string' || !e.text.trim()) {
    s.caption = null;
    return true;
  }
  const now = performance.now(),
    prev = s.caption;
  const join =
    prev?.joinable &&
    s.settings.overlay &&
    n === prev.n + 1 &&
    now - prev.at < 700 &&
    prev.text.length + e.text.length < 130;
  const text = join ? `${prev.text} ${e.text}` : e.text;
  s.caption = { n, text, at: join ? prev.at : now, joinable: s.settings.overlay };
  if (s.settings.overlay)
    s.port.postMessage({
      type: 'caption',
      text,
      lang: s.settings.target,
      ...captionStyle(s.settings),
      ...(join ? { append: e.text } : {}),
    });
  return true;
}

function hostPayload(s) {
  const code = s.manualLang || s.hostLang;
  const source = s.manualLang ? 'manual' : s.hostSource;
  return { type: 'hostLang', lang: code, label: langLabel(code, s.settings.uiLang), source };
}
function syncHostLang(s, emit, lang, source) {
  if (!lang || !Object.hasOwn(TARGETS, lang)) return;
  if (s.hostLang === lang && s.hostSource === source) return;
  s.hostLang = lang;
  s.hostSource = source;
  const msg = hostPayload(s);
  emit(msg);
  if (s.composer && s.port) s.port.postMessage(msg);
}

// One owner and a unique token per invocation. Async responses from a previous
// connection can never start capture, update the overlay or close a new session.
export class Session {
  constructor({ emit, api = globalThis.chrome, openSocket = connect, audio = capture }) {
    Object.assign(this, { emit, api, openSocket, audio });
  }
  async start(input) {
    if (this.current) return;
    const settings = preferences(input);
    const fixedHost =
      settings.audio && settings.host !== 'auto' && Object.hasOwn(TARGETS, settings.host)
        ? settings.host
        : '';
    const s = {
      settings,
      abort: new AbortController(),
      off: [],
      index: 0,
      waiting: new Set(),
      lastHost: 0,
      displayed: 0,
      caption: null,
      hostLang: fixedHost,
      hostSource: fixedHost ? 'pref' : 'unknown',
      manualLang: '',
      composer: false,
      chatLangs: [],
    };
    this.current = s;
    const { audio, chat, host, target, terms } = s.settings;
    if (!audio && !chat) return this.stop('CHANNEL');
    const guard =
      (fn) =>
      (...args) => {
        if (this.current === s) return fn(...args);
      };
    const observe = (event, fn) => {
      if (!event) return;
      const listener = guard(fn);
      event.addListener(listener);
      s.off.push(() => event.removeListener(listener));
    };
    s.guard = guard;
    try {
      s.tab = await activeTab(this.api);
      if (s !== this.current) return;
      s.name = room(s.tab?.url);
      if (!s.name || !s.tab.active) return this.stop('ROOM');
      s.path = new URL(s.tab.url).pathname;
      s.search = new URL(s.tab.url).search;
      s.frameChat = s.name.startsWith('youtube:');
      this.emit({ type: 'starting', name: s.name });
      const { id, windowId } = s.tab;
      const tabs = this.api.tabs;
      observe(tabs.onRemoved, (tabId) => {
        if (tabId === id) this.stop('LEFT');
      });
      observe(tabs.onUpdated, (tabId, change) => {
        if (tabId !== id) return;
        if (
          change.status === 'loading' ||
          change.discarded ||
          (change.url &&
            (room(change.url) !== s.name ||
              (!s.frameChat && new URL(change.url).pathname !== s.path)))
        )
          this.stop('LEFT');
      });
      observe(tabs.onActivated, (current) => {
        if (current.windowId === windowId && current.tabId !== id) this.stop('LEFT');
      });
      // sidePanel.onClosed is Chrome 142+; on 116..141 the panel's pagehide /
      // beforeunload handler (panel.js) stops the session when the panel closes.
      observe(this.api.sidePanel?.onClosed, (info) => {
        if (info.windowId === windowId) this.stop();
      });
      s.setupTimer = setTimeout(
        guard(() => this.stop('TIMEOUT')),
        47000,
      );
      const ws = (s.ws = this.openSocket(LOCAL_URL));
      ws.onopen = guard(() =>
        json(ws, {
          type: 'start',
          room: s.name || '',
          audio,
          chat,
          host: audio ? host : 'auto',
          target,
          terms: audio ? terms : [],
        }),
      );
      ws.onclose = ws.onerror = guard(() => this.stop('BRIDGE'));
      ws.onmessage = guard(({ data }) => {
        try {
          const e = JSON.parse(data);
          if (e.type === 'error') return this.stop(e.code || 'NETWORK');
          if (e.type === 'warning') return this.emit(e);
          if (e.type === 'ready' && !s.received) {
            s.received = true;
            void this.attach(s);
          } else if (s.live && e.type === 'composed' && typeof e.id === 'string') {
            if (e.lang && Object.hasOwn(TARGETS, e.lang) && s.hostSource === 'unknown')
              syncHostLang(s, this.emit, e.lang, 'chat');
            if (s.composer && s.port) {
              s.port.postMessage(
                e.text
                  ? {
                      type: 'composed',
                      id: e.id,
                      text: e.text,
                      lang: e.lang,
                      label: langLabel(e.lang, s.settings.uiLang),
                    }
                  : { type: 'composed', id: e.id, reason: e.reason || 'FORMAT' },
              );
            }
          } else if (s.live && ['host', 'interim', 'result'].includes(e.type)) {
            const isHost = e.type === 'host' || (e.type === 'result' && e.id?.startsWith('h'));
            if (isHost && !hostEvent(s, e)) return;
            if (
              (e.type === 'interim' || e.type === 'host') &&
              s.hostSource !== 'pref' &&
              typeof e.text === 'string'
            ) {
              const g = detectLanguage(e.text);
              if (g) syncHostLang(s, this.emit, g, 'voice');
            }
            this.emit(e);
          }
        } catch {
          this.stop('PROTOCOL');
        }
      });
    } catch {
      if (this.current === s) this.stop('BRIDGE');
    }
  }
  async attach(s) {
    let error = 'PERMISSION';
    try {
      const tab = await activeTab(this.api);
      if (s !== this.current) return;
      if (!validTab(tab, s)) return this.stop('LEFT');
      // YouTube LIVE chat (rows + composer) lives in a child iframe, so the
      // content script is injected in every frame for youtube rooms; the main
      // frame relays it over a MessageChannel. TikTok/Twitch stay frame 0.
      await this.api.scripting.executeScript(
        s.frameChat
          ? {
              target: { tabId: tab.id, allFrames: true },
              files: ['captions.js', 'i18n.js', 'content.js'],
            }
          : {
              target: { tabId: tab.id, frameIds: [0] },
              files: ['captions.js', 'i18n.js', 'content.js'],
            },
      );
      if (s !== this.current) return;
      const port = (s.port = this.api.tabs.connect(tab.id, { name: 'sela', frameId: 0 }));
      port.onDisconnect.addListener(
        s.guard(() => {
          void this.api.runtime?.lastError;
          this.stop('LEFT');
        }),
      );
      port.onMessage.addListener(
        s.guard((e) => {
          if (e.type === 'leave') return this.stop('LEFT');
          if (e.type === 'room') {
            this.emit(e);
            if (!s.live) {
              clearTimeout(s.setupTimer);
              s.live = true;
              this.emit({ type: 'running', name: s.name });
            }
            return;
          }
          if (e.type === 'composer') {
            s.composer = Boolean(e.active);
            if (s.composer) port.postMessage(hostPayload(s));
            return;
          }
          if (e.type === 'needFrame' && s.frameChat) {
            // The YouTube chat iframe mounted/reloaded after the one-shot
            // allFrames injection: inject again (throttled) so the frame
            // script can re-link. content.js is idempotent per document.
            const now = Date.now();
            if (now - (s.lastFrameInject || 0) >= 900 && (s.frameInjects || 0) < 40) {
              s.lastFrameInject = now;
              s.frameInjects = (s.frameInjects || 0) + 1;
              Promise.resolve(
                this.api.scripting
                  ?.executeScript?.({
                    target: { tabId: s.tab.id, allFrames: true },
                    files: ['captions.js', 'i18n.js', 'content.js'],
                  })
                  .catch?.(() => {}) || [],
              ).catch(() => {});
            }
            return;
          }
          if (s.live && e.type === 'pickLang') {
            s.manualLang =
              typeof e.lang === 'string' && Object.hasOwn(TARGETS, e.lang) ? e.lang : '';
            const msg = hostPayload(s);
            this.emit(msg);
            if (s.composer && s.port) s.port.postMessage(msg);
            return;
          }
          if (s.live && e.type === 'compose' && typeof e.id === 'string' && e.id.length <= 40) {
            const text = clampComment(e.text, 500);
            if (!text || s.ws.readyState !== 1) {
              // Never leave the content composer stuck in its busy state.
              if (s.composer && s.port)
                s.port.postMessage({
                  type: 'composed',
                  id: e.id,
                  reason: text ? 'NETWORK' : 'FORMAT',
                });
              return;
            }
            // `to` is a per-request target (the content picker's effective
            // language, or the panel lock); it must never overwrite the
            // persistent manual lock owned by pickLang/setCommentLang.
            const explicit = typeof e.to === 'string' && Object.hasOwn(TARGETS, e.to) ? e.to : '';
            const resolved = explicit || s.manualLang || s.hostLang;
            const to = resolved && Object.hasOwn(TARGETS, resolved) ? resolved : 'auto';
            json(s.ws, { type: 'compose', id: e.id, text, to });
            return;
          }
          if (s.live && s.settings.chat && e.type === 'avatars' && e.items?.length) {
            const items = [];
            for (const item of e.items.slice(-20)) {
              const author = typeof item.author === 'string' ? item.author.trim().slice(0, 56) : '';
              const avatar = cleanAvatar(item.avatar);
              if (author && avatar) items.push({ author, avatar });
            }
            if (items.length) this.emit({ type: 'avatars', items });
            return;
          }
          if (s.live && s.settings.chat && e.type === 'rows' && e.rows?.length) {
            const rows = e.rows.slice(-20).map((r) => {
              const row = { id: `c${++s.index}`, author: r.author, text: r.text };
              const avatar = cleanAvatar(r.avatar);
              if (avatar) row.avatar = avatar;
              return row;
            });
            this.emit({ type: 'rows', rows });
            if (s.ws.readyState === 1)
              json(s.ws, { type: 'chat', rows: rows.map(({ id, text }) => ({ id, text })) });
            if (s.hostSource !== 'pref' && s.hostSource !== 'voice') {
              for (const r of rows) {
                const g = detectLanguage(r.text);
                if (g && g !== s.settings.target) {
                  s.chatLangs.push(g);
                  if (s.chatLangs.length > 8) s.chatLangs.shift();
                }
              }
              if (s.chatLangs.length) {
                const counts = new Map();
                for (const g of s.chatLangs) counts.set(g, (counts.get(g) || 0) + 1);
                let best = '',
                  bestCount = 0;
                for (const [g, c] of counts)
                  if (c >= bestCount) {
                    best = g;
                    bestCount = c;
                  }
                if (best) syncHostLang(s, this.emit, best, 'chat');
              }
            }
          }
        }),
      );
      const fonts = s.settings.audio
        ? Promise.all([
            localFont(this.api, s.abort.signal, 'lora.ttf'),
            s.settings.target === 'th'
              ? localFont(this.api, s.abort.signal, 'noto-thai.woff2')
              : '',
          ])
        : [];
      if (s.settings.audio) {
        error = 'BRIDGE';
        const frame = s.guard((pcm, peak) => {
          if (!s.live || s.ws.readyState !== 1) return;
          if (s.ws.bufferedAmount > 96000) return this.stop('NETWORK');
          s.ws.send(pcm);
          this.emit({ type: 'level', peak });
        });
        // Only the capture call itself reports AUDIO; failures afterwards
        // (fonts, activeTab, port) use their own codes.
        error = 'AUDIO';
        await this.audio(
          tab.id,
          frame,
          s.guard(() => this.stop('AUDIO')),
          s.abort.signal,
        );
        error = 'BRIDGE';
      }
      if (s !== this.current) return;
      const [font, thaiFont] = await fonts;
      if (s !== this.current) return;
      const latest = await activeTab(this.api);
      if (s !== this.current) return;
      if (!validTab(latest, s)) return this.stop('LEFT');
      port.postMessage({
        type: 'watch',
        chat: s.settings.chat,
        path: s.path,
        uiLang: uiLanguage(s.settings.uiLang),
        ...(font ? { font } : {}),
        ...(thaiFont ? { thaiFont } : {}),
      });
    } catch {
      if (this.current === s) this.stop(error);
    }
  }
  setView(prefs) {
    const s = this.current;
    if (!s) return;
    const next = preferences({ ...s.settings, ...prefs });
    const style = captionStyle(next);
    const changed = Object.keys(style).some((k) => style[k] !== s.settings[k]);
    const visible = s.settings.overlay;
    const uiChanged = s.settings.uiLang !== next.uiLang;
    s.settings.overlay = next.overlay;
    s.settings.uiLang = next.uiLang;
    Object.assign(s.settings, style);
    if (uiChanged && s.port)
      s.port.postMessage({ type: 'uiLang', lang: uiLanguage(s.settings.uiLang) });
    if (!s.live || !s.settings.audio) return;
    if (!next.overlay) {
      if (s.caption) s.caption.joinable = false;
      if (visible) s.port.postMessage({ type: 'caption', text: '' });
    } else if (!visible && s.caption) {
      // Restore the playhead, not the first word. Never resurrect old text
      // after silence or combine a hidden phrase with the next live result.
      const age = performance.now() - s.caption.at;
      if (age < 3800)
        s.port.postMessage({
          type: 'caption',
          text: s.caption.text,
          lang: s.settings.target,
          ...style,
          age,
        });
    } else if (changed) s.port.postMessage({ type: 'style', ...style });
  }
  setCommentLang(lang) {
    const s = this.current;
    if (!s) return;
    s.manualLang = typeof lang === 'string' && Object.hasOwn(TARGETS, lang) ? lang : '';
    const msg = hostPayload(s);
    this.emit(msg);
    if (s.composer && s.port) s.port.postMessage(msg);
  }
  stop(code = '') {
    const s = this.current;
    if (!s) return;
    this.current = null;
    clearTimeout(s.setupTimer);
    s.off.forEach((remove) => remove());
    s.abort.abort();
    s.waiting.clear();
    s.caption = null;
    if (s.port) {
      try {
        s.port.postMessage({ type: 'stop' });
        s.port.disconnect();
      } catch {}
    }
    if (s.ws) {
      if (s.ws.readyState === 1) json(s.ws, { type: 'stop' });
      s.ws.close();
    }
    this.emit({ type: 'ended', code });
  }
}
