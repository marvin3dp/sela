// Isolated world, injected only on the user's selected LIVE. Do not modify chat
// rows: TikTok virtualizes that list and may reuse the same node for new text.
(() => {
  if (globalThis.__selaContentV1) return;
  globalThis.__selaContentV1 = true;
  const I18n = globalThis.SelaI18n || null;
  const t = (key, vars) => {
    if (I18n) return I18n.t(key, vars);
    if (!vars) return key;
    return String(key).replace(/\{(\w+)\}/g, (m, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m,
    );
  };
  const CHAT =
    '[data-e2e="live-chat-container"],[data-e2e="chat-room"],[data-e2e="public-screen-live-chat-slot"],.live-shared-ui-chat-list-scrolling-list,[class*="DivChatRoomContent"],[class*="DivChatMessageList"]';
  const ROW = '[data-e2e="chat-message"],.live-shared-ui-chat-list-chat-message';
  const AUTHOR =
    '[data-e2e="message-owner-name"],[data-e2e="chat-message-username"],.live-shared-ui-chat-list-chat-message-user-name,[class*="SpanUserName"],[class*="SpanNickName"]';
  const BODY = [
    '[data-e2e="chat-message-text"]',
    '[data-e2e="chat-message-content"]',
    '.live-shared-ui-chat-list-chat-message-comment',
    '[class*="-DivComment"]',
    '[class*="SpanCommentContent"]',
    '.break-words.align-middle',
  ];
  const OMIT =
    'script,style,svg,button,video,audio,textarea,input,[role="button"]:not(a),[data-sela-compose],[data-sela-picker],[data-e2e="live-chat-input-container"],[contenteditable="true"],[contenteditable="plaintext-only"],[class*="Badge" i],[class*="Avatar" i],[class*="UserInfo"],[data-e2e*="badge" i]';
  const OTHER =
    '[data-e2e="enter-message"],[data-e2e="gift-message"],[class*="DivGiftMessage"],[class*="SpanGiftCount"],[class*="DivTopGiverContainer"],[data-sela-compose],[data-sela-picker],[data-e2e="live-chat-input-container"],[contenteditable="true"],[contenteditable="plaintext-only"]';
  const EDITORS =
    '[data-e2e="live-chat-input-container"] [contenteditable="true"],[data-e2e="live-chat-input-container"] [contenteditable="plaintext-only"],[data-e2e="comment-input"] [contenteditable="true"],[data-e2e="comment-input"] [contenteditable="plaintext-only"],[data-e2e="comment-input"][contenteditable],[class*="DivCommentInput"] [contenteditable],[class*="DivChatInput"] [contenteditable],[contenteditable="plaintext-only"][class*="DivEditor"],[data-e2e="live-chat-input-container"][contenteditable],textarea[data-e2e*="comment" i],input[type="text"][data-e2e*="comment" i]';
  const SUBMITS =
    '[data-e2e="comment-post"],[data-e2e="live-chat-send"],[data-e2e*="comment-post" i],[data-e2e*="chat-send" i],button[type="submit"]';
  const AVATAR =
    '[data-e2e*="avatar" i] img,[class*="avatar" i] img,img[class*="avatar" i],.tiktok-avatar img';
  const BADGEISH =
    '[class*="badge" i],[class*="level" i],[class*="grade" i],[class*="fan" i],[class*="medal" i],[class*="rank" i],[class*="emote" i],[class*="sticker" i],[data-e2e*="badge" i]';
  // Twitch and YouTube LIVE speak different DOMs. Everything below reads the
  // site from location, then picks the matching selectors; TikTok keeps its
  // existing ones untouched.
  const SITE_ID = (() => {
    try {
      const h = location.hostname;
      if (/(^|\.)twitch\.tv$/.test(h)) return 'twitch';
      if (/(^|\.)youtube\.com$/.test(h)) return 'youtube';
      if (/(^|\.)tiktok\.com$/.test(h)) return 'tiktok';
    } catch {}
    return '';
  })();
  const YT_CHAT_FRAME =
    SITE_ID === 'youtube' &&
    typeof window !== 'undefined' &&
    window.top !== window &&
    location.pathname.startsWith('/live_chat');
  const TWITCH_CHAT =
    '[data-test-selector="chat-scrollable-area__message-container"],[data-test-selector="chat-room-component-layout"]';
  const TWITCH_ROW = '.chat-line__message';
  const TWITCH_AUTHOR = '.chat-author__display-name';
  const TWITCH_BODY = '[data-a-target="chat-line-message-body"]';
  const TWITCH_AVATAR =
    'img[data-test-selector="chat-message-thumb"],img.chat-line__message--avatar,img[src*="/jtv_user_pictures/"]';
  const TWITCH_OMIT =
    'script,style,svg,button,video,audio,textarea,input,[role="button"]:not(a),[data-sela-compose],[data-sela-picker],[contenteditable="true"],[contenteditable="plaintext-only"],.chat-badge,.chat-line__message--badges,.chat-author__display-name,[class*="badge" i]';
  const TWITCH_OTHER =
    '[data-sela-compose],[data-sela-picker],[contenteditable="true"],[contenteditable="plaintext-only"]';
  const TWITCH_EDITORS =
    'div.chat-wysiwyg-input__editor[contenteditable="true"],div.chat-wysiwyg-input__editor[contenteditable="plaintext-only"],div[data-a-target="chat-input"][contenteditable="true"],div[data-a-target="chat-input"] [contenteditable="true"],textarea[data-a-target="chat-input"]';
  const TWITCH_SUBMITS = 'button[data-a-target="chat-send-button"]';
  const YT_CHAT = 'yt-live-chat-item-list-renderer';
  const YT_ROW = 'yt-live-chat-text-message-renderer';
  const YT_AUTHOR = '#author-name';
  const YT_BODY = '#message';
  const YT_AVATAR = '#img, #author-photo img';
  const YT_OMIT =
    'script,style,svg,button,video,audio,textarea,input,[data-sela-compose],[data-sela-picker],#author-name,.yt-live-chat-author-chip,.yt-live-chat-badge-renderer-img,yt-live-chat-author-badge-renderer,img.emoji';
  const YT_OTHER = '[data-sela-compose],[data-sela-picker]';
  // The live composer marks its editable div with a BARE contenteditable
  // attribute (`<div id="input" contenteditable="">`), which does not match
  // [contenteditable="true"]. Match the attribute itself as well.
  const YT_EDITORS =
    'yt-live-chat-text-input-field-renderer #input[contenteditable],#input.yt-live-chat-text-input-field-renderer[contenteditable],yt-live-chat-text-input-field-renderer [contenteditable]';
  // YouTube has shipped the send control both as <div id="send-button"> and as
  // the custom element <send-button>; match either so a composer without the
  // id still yields its send button (and the translate chip mounts).
  const YT_SUBMITS =
    '#send-button button,send-button button,yt-live-chat-message-input-renderer #send-button button';
  const LIVE_SITE = (() => {
    if (SITE_ID === 'tiktok')
      return {
        chat: CHAT,
        row: ROW,
        author: AUTHOR,
        body: BODY,
        avatar: AVATAR,
        omit: OMIT,
        other: OTHER,
        editors: EDITORS,
        submits: SUBMITS,
      };
    if (SITE_ID === 'twitch')
      return {
        chat: TWITCH_CHAT,
        row: TWITCH_ROW,
        author: TWITCH_AUTHOR,
        body: [TWITCH_BODY],
        avatar: TWITCH_AVATAR,
        omit: TWITCH_OMIT,
        other: TWITCH_OTHER,
        editors: TWITCH_EDITORS,
        submits: TWITCH_SUBMITS,
      };
    if (SITE_ID === 'youtube')
      return {
        chat: YT_CHAT,
        row: YT_ROW,
        author: YT_AUTHOR,
        body: [YT_BODY],
        avatar: YT_AVATAR,
        omit: YT_OMIT,
        other: YT_OTHER,
        editors: YT_EDITORS,
        submits: YT_SUBMITS,
      };
    return null;
  })();
  // Every target language the panel/connector supports (extension/shared.js
  // LANGUAGES order); labels resolve through I18n.languageLabel in the UI.
  const PICK_LANGS = [
    ['ja', 'Jepang'],
    ['ko', 'Korea'],
    ['zh', 'Mandarin'],
    ['en', 'Inggris'],
    ['id', 'Indonesia'],
    ['th', 'Thailand'],
    ['vi', 'Vietnam'],
    ['ms', 'Melayu'],
    ['fil', 'Filipina'],
    ['ar', 'Arab'],
    ['es', 'Spanyol'],
    ['fr', 'Prancis'],
    ['de', 'Jerman'],
    ['pt', 'Portugis'],
    ['hi', 'Hindi'],
    ['it', 'Italia'],
    ['ru', 'Rusia'],
    ['tr', 'Turki'],
    ['km', 'Khmer'],
    ['my', 'Myanmar'],
  ];
  const pickLabel = (code) =>
    I18n ? I18n.languageLabel(code) : PICK_LANGS.find((x) => x[0] === code)?.[1] || code;
  const clean = (s) =>
    s
      .replace(/[\u200B\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden],[aria-hidden="true"]')) return false;
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      return false;
    const box = el.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.bottom > 0 &&
      box.top < innerHeight &&
      box.right > 0 &&
      box.left < innerWidth
    );
  }
  function textOf(node, owner) {
    if (node.nodeType === 3) return node.nodeValue;
    if (
      node.nodeType !== 1 ||
      node === owner ||
      node.matches(OMIT) ||
      node.hidden ||
      node.getAttribute('aria-hidden') === 'true'
    )
      return '';
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
      return '';
    if (node.tagName === 'BR') return ' ';
    if (node.tagName === 'IMG')
      return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(node.alt) ? node.alt : '';
    let result = '';
    for (const c of node.childNodes) result += textOf(c, owner);
    return result;
  }
  // Visibility of the row alone does not imply its contents are shown. The
  // list can also virtualize inside a smaller, nested scrolling container.
  // Keep computed clip rectangles only for the duration of the current scan.
  function presented(el, clips) {
    if (!visible(el)) return false;
    let { top, bottom, left, right } = el.getBoundingClientRect();
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!clips.has(p)) {
        const style = getComputedStyle(p);
        const x = style.overflowX !== 'visible',
          y = style.overflowY !== 'visible';
        clips.set(
          p,
          (x || y) && style.display !== 'contents' ? { x, y, r: p.getBoundingClientRect() } : null,
        );
      }
      const clip = clips.get(p);
      if (!clip) continue;
      if (clip.x) {
        left = Math.max(left, clip.r.left);
        right = Math.min(right, clip.r.right);
      }
      if (clip.y) {
        top = Math.max(top, clip.r.top);
        bottom = Math.min(bottom, clip.r.bottom);
      }
      if (right <= left || bottom <= top) return false;
    }
    return true;
  }
  // A commenter's profile picture must come from the row's own avatar cell.
  // Level/fan badges, rank medals and inline emotes are images too, so they are
  // excluded by their wrapper before any structural guess is attempted.
  function avatarSource(img) {
    if (!img || img.tagName !== 'IMG') return '';
    const src = (img.currentSrc || img.getAttribute('src') || '').trim();
    if (!src || src.length > 600) return '';
    if (!/^(https:\/\/|data:image\/(?:png|jpeg|jpg|webp|avif);)/i.test(src)) return '';
    // Only picture CDNs the panel may load: TikTok, Twitch, YouTube, and inline.
    if (
      /^https:\/\//i.test(src) &&
      !/^https:\/\/(?:[a-z0-9-]+\.)*(?:tiktokcdn(?:-us|-eu|-asia)?\.com|jtvnw\.net|ggpht\.com|googleusercontent\.com)\//i.test(
        src,
      )
    )
      return '';
    // Silhouettes, 1x1 spacer GIFs and expired default profiles are not photos.
    if (/default_avatar|user[-_]default|avatar_default|1594805258216454|placeholder/i.test(src))
      return '';
    if (/R0lGOD/i.test(src)) return '';
    if (img.complete && img.naturalWidth > 0 && img.naturalWidth < 2) return '';
    return src;
  }
  function readAvatar(row, owner, body) {
    if (LIVE_SITE && SITE_ID !== 'tiktok') {
      for (const img of row.querySelectorAll(LIVE_SITE.avatar)) {
        if (body?.contains(img)) continue;
        const src = avatarSource(img);
        if (src) return src;
      }
      return '';
    }
    const square = (img) => {
      const r = img.getBoundingClientRect();
      return r.width >= 18 && r.height >= 18 && Math.abs(r.width - r.height) <= 6;
    };
    const candidates = [];
    for (const img of row.querySelectorAll('img')) {
      if (body?.contains(img) || img.closest(BADGEISH)) continue;
      const cell = Boolean(img.closest(AVATAR));
      // Fallback for layouts without avatar hooks: a square picture sitting
      // before the author label, outside the comment text itself.
      const before =
        Boolean(owner) &&
        Boolean(owner.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_PRECEDING);
      if (cell || (before && square(img))) candidates.push(img);
    }
    for (const img of candidates) {
      const src = avatarSource(img);
      if (src) return src;
    }
    return '';
  }
  function siteRead(row, clips) {
    // Twitch and YouTube: author + body + emote alt text. Both render emoji as
    // <img alt="...">; textOf already reads img alt for pictographic names.
    const rowEl = row;
    if (!presented(rowEl, clips)) return;
    const bodyEl = rowEl.querySelector(LIVE_SITE.body[0]);
    const ownerEl = rowEl.querySelector(LIVE_SITE.author);
    if (!bodyEl && !ownerEl) return;
    let raw = '';
    if (SITE_ID === 'youtube') {
      // Deleted/removed messages keep a stub row (is-deleted, #deleted-state
      // or a deleted-message renderer); localized text is not worth sending.
      if (
        rowEl.hasAttribute('is-deleted') ||
        rowEl.querySelector('yt-live-chat-deleted-message-renderer, #deleted-state:not(:empty)') ||
        /^(?:Message deleted|This message was deleted|Pesan (?:telah )?dihapus)/i.test(
          clean(bodyEl?.textContent || ''),
        )
      )
        return;
      if (bodyEl) raw = ytText(bodyEl);
    } else if (SITE_ID === 'twitch') {
      if (bodyEl) raw = twitchText(bodyEl);
    }
    const text = clean(raw).slice(0, 600);
    if (!text) return;
    const author = clean(ownerEl?.innerText || ownerEl?.textContent || '').slice(0, 56);
    const avatar = readAvatar(rowEl, ownerEl, bodyEl);
    return avatar ? { author, text, avatar } : { author, text };
  }
  function ytText(root) {
    let out = '',
      lastImg = false;
    const skip =
      'script,style,svg,button,[aria-hidden="true"],#author-name,.yt-live-chat-author-chip,yt-live-chat-author-badge-renderer,.yt-live-chat-badge-renderer-img';
    const sep = (piece) =>
      out &&
      !/\s$/.test(out) &&
      !/^\s/.test(piece) &&
      !/^[,.!?;:)'\]]/.test(piece) &&
      (lastImg || piece.trim().length > 1)
        ? ' '
        : '';
    const walk = (node) => {
      if (node.nodeType === 3) {
        out += sep(node.nodeValue) + node.nodeValue;
        lastImg = false;
        return;
      }
      if (node.nodeType !== 1 || node.hidden) return;
      if (node.matches?.('img')) {
        const alt = (node.getAttribute('alt') || node.getAttribute('title') || '').trim();
        if (alt) {
          out += sep(alt) + alt;
          lastImg = true;
        }
        return;
      }
      if (node.matches?.(skip)) return;
      for (const c of node.childNodes) walk(c);
    };
    walk(root);
    return out;
  }
  function twitchText(root) {
    // Fragments hold the words; emote <img alt> are part of the sentence.
    let out = '';
    const walk = (node) => {
      if (node.nodeType === 3) {
        out += node.nodeValue;
        return;
      }
      if (node.nodeType !== 1 || node.hidden) return;
      if (node.matches?.('img.chat-line__message--emote,img.chat-image')) {
        const alt = node.getAttribute('alt') || '';
        if (alt) out += (out && !/\s$/.test(out) ? ' ' : '') + alt + ' ';
        return;
      }
      // Emotes since 2026 live inside <button class="tw-interactable">, so the
      // Twitch walker must descend into buttons; only Sela nodes and svg skip.
      if (node.matches?.('script,style,svg,[data-sela-compose],[data-sela-picker]')) return;
      for (const c of node.childNodes) walk(c);
    };
    walk(root);
    return out;
  }
  function read(row, clips) {
    if (LIVE_SITE && SITE_ID !== 'tiktok') return siteRead(row, clips);
    if (!presented(row, clips) || row.closest(OTHER) || row.querySelector(OTHER)) return;
    const area = row.closest(CHAT);
    if (area) {
      const rect = area.getBoundingClientRect(),
        r = row.getBoundingClientRect();
      if (rect.height > 0 && (r.bottom <= rect.top || r.top >= rect.bottom)) return;
    }
    const owner = row.querySelector(AUTHOR);
    let body;
    for (const selector of BODY) {
      const match = row.querySelector(selector);
      if (match && match !== owner && !owner?.contains(match)) {
        body = match;
        break;
      }
    }
    body ||= row.querySelector('[class*="-DivUserInfo"]')?.nextElementSibling;
    if (!body && !owner) return;
    // When the old layout has no comment element, take only nodes after the
    // owner's label (never the avatar, rank or username that precede it).
    let raw = '';
    if (body) {
      if (!presented(body, clips)) return;
      raw = textOf(body, owner);
    } else {
      let n = owner;
      while (n && n !== row && !clean(raw).replace(/^[:：]$/, '')) {
        for (let sib = n.nextSibling; sib; sib = sib.nextSibling) raw += textOf(sib, owner);
        n = n.parentNode;
      }
      raw = raw.replace(/^\s*[:：]\s*/, '');
    }
    const text = clean(raw).slice(0, 600);
    if (!text) return;
    const author = clean(owner?.innerText || owner?.textContent || '').slice(0, 56);
    const avatar = readAvatar(row, owner, body);
    return avatar ? { author, text, avatar } : { author, text };
  }
  function video() {
    let largest,
      area = 0;
    for (const player of document.querySelectorAll('video')) {
      if (!visible(player)) continue;
      const r = player.getBoundingClientRect();
      const size =
        (Math.min(innerWidth, r.right) - Math.max(0, r.left)) *
        (Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
      if (r.width >= 150 && r.height >= 100 && size > area) {
        largest = player;
        area = size;
      }
    }
    return largest;
  }
  // A portrait stream often lives inside a much wider <video>. Allow a small
  // amount of the side pillars for words, never the width of the whole card.
  function picture(v) {
    const r = v.getBoundingClientRect();
    let { left, top, width, height } = r;
    if (v.videoWidth && v.videoHeight) {
      const css = getComputedStyle(v);
      if (['contain', 'scale-down', 'none'].includes(css.objectFit)) {
        let scale = Math.min(width / v.videoWidth, height / v.videoHeight);
        if (css.objectFit === 'none') scale = 1;
        if (css.objectFit === 'scale-down') scale = Math.min(1, scale);
        const w = v.videoWidth * scale,
          h = v.videoHeight * scale;
        const [x, y] = css.objectPosition.split(' ');
        function align(position, space) {
          if (position?.endsWith('%')) return (parseFloat(position) * space) / 100;
          if (position?.endsWith('px')) return parseFloat(position);
          return space * 0.5;
        }
        left += align(x, width - w);
        top += align(y, height - h);
        width = w;
        height = h;
      }
    }
    const l = Math.max(0, r.left, left),
      right = Math.min(innerWidth, r.right, left + width);
    const upper = Math.max(0, r.top, top),
      bottom = Math.min(innerHeight, r.bottom, top + height);
    const mid = (l + right) / 2;
    const usable = Math.min(
      1080,
      (right - l) * 1.42,
      2 * (mid - Math.max(0, r.left)),
      2 * (Math.min(innerWidth, r.right) - mid),
    );
    if (usable < 105 || bottom - upper < 95) return;
    return { x: mid, width: Math.floor(usable * 0.98), height: Math.floor(bottom - upper), bottom };
  }
  function captionLayer() {
    const { prepare, offset } = globalThis.SelaCaptions;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const faces = [];
    let host,
      sub,
      box,
      active,
      pending,
      frame = 0,
      wake = 0;
    function unschedule() {
      cancelAnimationFrame(frame);
      clearTimeout(wake);
      frame = wake = 0;
    }
    function clear() {
      unschedule();
      host?.remove();
      host = sub = box = active = pending = null;
    }
    function dispose() {
      clear();
      motion.removeEventListener('change', redraw);
      for (const face of faces) document.fonts.delete(face);
      faces.length = 0;
    }
    function font(base64, family, weight) {
      // The extension supplies bundled font bytes once at the start. This
      // doesn't require opening any extension resources to the host page.
      if (!base64) return;
      try {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const face = new FontFace(family, bytes, { weight });
        faces.push(face);
        document.fonts.add(face);
        face.load().then(
          () => {
            if (faces.includes(face)) redraw();
          },
          () => {},
        );
      } catch {
        /* Fallback serif if the local asset cannot be decoded. */
      }
    }
    function move() {
      if (!host) return;
      const v = video();
      const rect = v && document.fullscreenElement !== v ? picture(v) : null;
      if (!rect) {
        host.style.display = 'none';
        return;
      }
      const root = document.fullscreenElement || document.documentElement;
      if (host.parentElement !== root) root.append(host);
      const replace = !box || box.width !== rect.width || box.height !== rect.height;
      box = rect;
      Object.assign(host.style, {
        display: 'block',
        width: box.width + 'px',
        left: box.x - box.width / 2 + 'px',
        top: box.bottom - offset(box.height, active.cue.position) + 'px',
      });
      if (replace || !active.scene) redraw();
    }
    function redraw() {
      if (!active || !box) return;
      active.scene = prepare(sub, active.cue, box);
      unschedule();
      paint(performance.now());
    }
    function begin(cue, now) {
      unschedule();
      pending = null;
      active = { cue, start: now, scene: null };
      if (!host) {
        host = document.createElement('div');
        host.setAttribute('data-sela-captions', '');
        host.style.cssText =
          'all:initial;position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;transform:translateY(-100%);';
        sub = document.createElement('span');
        host.attachShadow({ mode: 'closed' }).append(sub);
      }
      move();
      if (!active?.scene) wake = setTimeout(clear, 6000);
    }
    // Only one pending cue. Finish a short phrase before replacing it, but
    // never let motion build up a queue of subtitles seconds behind the host.
    function paint(now) {
      frame = 0;
      if (!active) return;
      const { scene, start } = active;
      if (!scene) return;
      let time = Math.max(0, now - start),
        opacity = 1;
      if (pending) {
        // Complete only the phrase already on screen. Jumping to the end of
        // the entire transcript would flash many pages within half a second.
        const { elapsed, until, finish, at } = pending;
        const phase = scene.phraseAt(elapsed);
        const dt = Math.max(0, now - at);
        if (!scene.exit || dt >= until || time >= phase.end) return begin(pending.cue, now);
        const k = Math.min(1, dt / Math.max(1, finish));
        time = elapsed + k * Math.max(0, phase.ready - elapsed);
        const fade = Math.max(0, 1 - (until - dt) / 145);
        opacity = 1 - fade * fade * (3 - 2 * fade);
      }
      if (time >= scene.duration) return clear();
      scene.paint(time, opacity);
      const phase = scene.phraseAt(time);
      const hold = phase.end - scene.exit - time;
      if (!pending && time >= phase.ready && hold > 45) {
        wake = setTimeout(() => {
          frame = requestAnimationFrame(paint);
        }, hold - 12);
      } else frame = requestAnimationFrame(paint);
    }
    function show(cue) {
      if (!cue.text) return clear();
      const now = performance.now();
      if (!active?.scene) return begin(cue, now - (cue.age || 0));
      // A batch can extend the caption before the first frame is on screen.
      // If its first words were already visible, reveal only the new part.
      if (cue.append) {
        if (!pending && now - active.start < 110) return begin(cue, active.start);
        // `cue.text` is the authoritative full joined caption from the
        // session; only rebuild from the pending prefix when it matches.
        const prefix = pending?.cue.text;
        const full = cue.text && String(cue.text).endsWith(cue.append) ? cue.text : '';
        cue = {
          ...cue,
          text: full || (prefix ? prefix + ' ' + cue.append : cue.text || cue.append),
        };
      }
      if (pending) {
        pending.cue = cue;
        return;
      }
      const elapsed = now - active.start;
      const { scene } = active;
      if (!scene.exit || elapsed >= scene.duration) return begin(cue, now);
      const { ready } = scene.phraseAt(elapsed);
      const finish = Math.min(405, Math.max(0, ready - elapsed));
      const rest = finish > 0 ? 125 : 0;
      pending = { cue, at: now, elapsed, finish, until: finish + rest + 145 };
      unschedule();
      frame = requestAnimationFrame(paint);
    }
    function style(update) {
      if (!active) return;
      const { size, motion, pace, position } = update;
      const next = { size, motion, pace, position };
      if (pending) Object.assign(pending.cue, next);
      Object.assign(active.cue, next);
      active.scene = null;
      move();
    }
    motion.addEventListener('change', redraw);
    return { font, show, style, dispose, move };
  }
  function composerLayer(post) {
    // Blend with TikTok's native composer: never resize native Emoji / Send /
    // Love. Sela inherits the native control box (24px in the 2026 deploy):
    // a ghost icon in light mode, a native-style neutral disc in dark mode.
    const GAP_PX = 8,
      GHOST_RATIO = 0.84,
      DISC_RATIO = 0.58;
    let host,
      shadow,
      btn,
      portal,
      portalShadow,
      picker,
      editor,
      submitBtn,
      barEl = null,
      layoutEntries = [],
      layoutRow = null,
      editorPadBase = null,
      surfaceCache = null,
      announced = false,
      applying = false;
    let detectedLang = '',
      detectedLabel = '',
      manualLang = '',
      pendingId = '',
      pendingDraft = '',
      undoState = null,
      seq = 0,
      errTimer = 0,
      pressTimer = 0,
      longPressed = false;
    const effectiveLang = () => manualLang || detectedLang || '';
    function setUiLang(lang) {
      if (I18n) I18n.setPreference(lang === 'id' ? 'id' : 'en');
      detectedLabel = '';
      if (portal) {
        portal.remove();
        portal = null;
        portalShadow = null;
        picker = null;
      }
      if (btn) renderBadge();
    }
    function readDraft(el) {
      if (!el?.isConnected) return '';
      const raw =
        el.tagName === 'TEXTAREA' || el.tagName === 'INPUT'
          ? el.value
          : (el.innerText ?? el.textContent ?? '');
      return String(raw)
        .replace(/[\u200B\uFEFF]/g, '')
        .replace(/\r?\n/g, ' ')
        .trim();
    }
    function writeDraft(el, next) {
      if (!el?.isConnected) return;
      applying = true;
      try {
        let fired = false;
        const onInput = () => {
          fired = true;
        };
        el.addEventListener('input', onInput, { once: true });
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
          if (setter) setter.call(el, next);
          else el.value = next;
        } else {
          el.focus?.({ preventScroll: true });
          const sel = getSelection?.();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          let ok = false;
          try {
            ok = document.execCommand?.('insertText', false, next) === true;
          } catch {}
          if (!ok || readDraft(el) !== next) {
            el.textContent = next;
            if (sel) {
              const end = document.createRange();
              end.selectNodeContents(el);
              end.collapse(false);
              sel.removeAllRanges();
              sel.addRange(end);
            }
          }
        }
        el.removeEventListener('input', onInput);
        if (!fired)
          el.dispatchEvent(
            new InputEvent('input', { bubbles: true, inputType: 'insertText', data: next }),
          );
      } finally {
        applying = false;
      }
    }
    function kickIcon() {
      if (!btn || btn.dataset.state === 'busy') return;
      if (matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
      const ic = [...btn.querySelectorAll('svg[data-mark]')].find(
        (x) => getComputedStyle(x).display !== 'none',
      );
      if (!ic) return;
      ic.classList.remove('kick');
      void ic.getBoundingClientRect();
      ic.classList.add('kick');
      ic.addEventListener('animationend', () => ic.classList.remove('kick'), { once: true });
    }
    function positionPicker() {
      if (!picker || picker.hidden || !host?.isConnected) return;
      const root = document.fullscreenElement || document.documentElement;
      if (portal && portal.parentElement !== root) root.append(portal);
      const hb = (btn || host).getBoundingClientRect();
      const pw = picker.offsetWidth || 238,
        ph = picker.offsetHeight || 232;
      const pad = 8;
      let left = Math.round(hb.right - pw);
      left = Math.max(pad, Math.min(innerWidth - pw - pad, left));
      let top = Math.round(hb.top - ph - 8);
      if (top < pad && hb.bottom + ph + 8 <= innerHeight - pad) top = Math.round(hb.bottom + 8);
      else top = Math.max(pad, top);
      picker.style.left = left + 'px';
      picker.style.top = top + 'px';
    }
    function closePicker() {
      if (!picker || picker.hidden) return;
      picker.hidden = true;
      btn?.removeAttribute('aria-expanded');
    }
    function openPicker() {
      if (!host) return;
      buildPortal();
      if (!picker) return;
      picker.hidden = false;
      btn?.setAttribute('aria-expanded', 'true');
      renderBadge();
      positionPicker();
      // The portal lives under <html>, not under the composer host, so the
      // composer's own sync loop never repositions it after a viewport change
      // or layout shift while it is open.
      requestAnimationFrame(() => positionPicker());
    }
    function togglePicker() {
      if (picker && !picker.hidden) closePicker();
      else openPicker();
    }
    function setLabel(text) {
      if (!btn) return;
      btn.title = text;
      btn.setAttribute('aria-label', text);
    }
    function renderBadge() {
      if (!btn) return;
      const state = btn.dataset.state || 'idle';
      const lang = effectiveLang();
      if (portalShadow) {
        const autoBtn = portalShadow.querySelector('.autoOpt');
        if (autoBtn) autoBtn.classList.toggle('active', !manualLang);
        for (const opt of portalShadow.querySelectorAll('.opt[data-lang]')) {
          opt.classList.toggle('active', opt.dataset.lang === lang);
        }
      }
      const label = manualLang ? pickLabel(manualLang) : detectedLabel || pickLabel(lang) || '';
      if (state === 'busy') {
        setLabel(t('Menerjemahkan komentar…'));
        return;
      }
      if (state === 'undo') {
        setLabel(
          t('Kembalikan komentar asli{label} · klik kanan untuk ganti bahasa', {
            label: label ? ` (${label})` : '',
          }),
        );
        return;
      }
      if (state === 'error') {
        setLabel(t('Terjemahan belum berhasil. Coba klik lagi · klik kanan untuk ganti bahasa'));
        return;
      }
      setLabel(
        lang
          ? t('Terjemahkan komentar ke {lang} (klik kanan untuk ganti bahasa)', {
              lang: label || lang.toUpperCase(),
            })
          : t('Pilih bahasa host untuk menerjemahkan komentar'),
      );
    }
    function resetUndo() {
      if (applying) return;
      clearTimeout(errTimer);
      pendingId = '';
      undoState = null;
      if (btn) btn.dataset.state = 'idle';
      renderBadge();
    }
    function requestTranslate(toLang) {
      // Connector accepts at most 500 graphemes (prefs::valid_compose); clamp by
      // grapheme here so emoji/ZWJ clusters are never split mid-sequence.
      let text = readDraft(editor);
      if (text) {
        try {
          const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
          const units = Array.from(seg.segment(text), (u) => u.segment);
          if (units.length > 500) text = units.slice(0, 500).join('');
        } catch (_) {
          const cp = Array.from(text);
          if (cp.length > 500) text = cp.slice(0, 500).join('');
        }
      }
      if (!text) {
        editor?.focus?.();
        return;
      }
      const to = toLang || effectiveLang();
      if (!to) {
        openPicker();
        return;
      }
      clearTimeout(errTimer);
      pendingId = 'd' + ++seq;
      pendingDraft = text;
      closePicker();
      btn.dataset.state = 'busy';
      renderBadge();
      kickIcon();
      post({ type: 'compose', id: pendingId, text, to });
    }
    function buildPortal() {
      if (portal || !host) return;
      portal = document.createElement('div');
      portal.setAttribute('data-sela-picker', '');
      portal.style.cssText =
        'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
      portalShadow = portal.attachShadow({ mode: 'closed' });
      const pStyle = document.createElement('style');
      pStyle.textContent = `
        :host{font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;line-height:1.2}
        .picker{position:fixed;pointer-events:auto;box-sizing:border-box;width:min(238px,calc(100vw - 16px));padding:7px;border-radius:14px;background:rgba(24,25,28,.96);border:1px solid rgba(255,255,255,.14);box-shadow:0 16px 38px rgba(0,0,0,.55),0 2px 8px rgba(0,0,0,.32);backdrop-filter:blur(16px);color:#f5f5f7;display:grid;grid-template-columns:1fr 1fr;gap:3px;animation:selaPop .16s cubic-bezier(.2,.8,.2,1) both}
        .picker[hidden]{display:none!important}
        @keyframes selaPop{from{opacity:0;transform:translateY(5px) scale(.97)}to{opacity:1;transform:none}}
        .head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;padding:2px 5px 5px;border-bottom:1px solid rgba(255,255,255,.08);margin-bottom:2px}
        .title{font-size:10.5px;font-weight:650;color:rgba(245,245,247,.68);letter-spacing:.01em}
        button{appearance:none;border:none;background:transparent;color:inherit;font:inherit;cursor:pointer;display:inline-flex;align-items:center;margin:0;padding:0;box-sizing:border-box}
        .autoOpt{font-size:10px;font-weight:680;padding:3px 7px;border-radius:999px;color:rgba(245,245,247,.75);background:rgba(255,255,255,.07);transition:background .15s ease,color .15s ease}
        .autoOpt:hover{background:rgba(255,255,255,.14);color:#fff}
        .autoOpt.active{background:rgba(254,44,85,.22);color:#ff8da1}
        .opt{gap:6px;padding:6px 7px;border-radius:8px;font-size:11.5px;font-weight:550;color:rgba(245,245,247,.92);text-align:left;justify-content:flex-start;min-width:0;transition:background .14s ease,color .14s ease}
        .opt:hover{background:rgba(255,255,255,.1);color:#fff}
        .opt.active{background:rgba(243,106,62,.22);color:#ffb694}
        .opt b{font-size:9.5px;font-weight:760;color:rgba(245,245,247,.54);min-width:18px;font-variant-numeric:tabular-nums}
        .opt.active b{color:#ff9a6c}
        .opt span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      `;
      picker = document.createElement('div');
      picker.className = 'picker';
      picker.hidden = true;
      picker.setAttribute('role', 'listbox');
      picker.setAttribute('aria-label', t('Pilih bahasa tujuan komentar'));
      const head = document.createElement('div');
      head.className = 'head';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = t('Bahasa komentar');
      const autoBtn = document.createElement('button');
      autoBtn.type = 'button';
      autoBtn.className = 'autoOpt active';
      autoBtn.textContent = t('Otomatis');
      autoBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        manualLang = '';
        closePicker();
        post({ type: 'pickLang', lang: '' });
        renderBadge();
        if (readDraft(editor) && detectedLang) requestTranslate(detectedLang);
      });
      head.append(title, autoBtn);
      picker.append(head);
      for (const [code, label] of PICK_LANGS) {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = 'opt';
        opt.dataset.lang = code;
        // Build with DOM nodes, never innerHTML: YouTube's Trusted Types CSP
        // blocks Element.innerHTML assignment (the chip would throw while
        // building its button).
        opt.append(Object.assign(document.createElement('b'), { textContent: code.toUpperCase() }));
        opt.append(document.createElement('span'));
        opt.querySelector('span').textContent = pickLabel(code) || label;
        opt.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          manualLang = code;
          closePicker();
          post({ type: 'pickLang', lang: code });
          if (btn.dataset.state === 'undo') undoState = null;
          btn.dataset.state = 'idle';
          renderBadge();
          if (readDraft(editor)) requestTranslate(code);
        });
        picker.append(opt);
      }
      portalShadow.append(pStyle, picker);
      (document.fullscreenElement || document.documentElement).append(portal);
    }
    function build() {
      if (host) return;
      host = document.createElement('span');
      host.setAttribute('data-sela-compose', '');
      host.style.cssText =
        'all:initial;display:inline-flex;align-items:center;justify-content:center;align-self:center;flex:0 0 auto;max-height:100%;margin:0;padding:0;vertical-align:middle;';
      shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `
        :host{font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;line-height:1;display:inline-flex;align-items:center;align-self:center;flex:0 0 auto;max-height:100%;--sela-h:24px;--icon:20px;--ease-out:cubic-bezier(.22,1,.36,1);--ease-spring:cubic-bezier(.34,1.56,.64,1)}
        button{appearance:none;background:transparent;font:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;margin:0;box-sizing:border-box}
        /* The circle is painted by ::before at --sela-h and every mark is pinned
           to the same point. Light mode rests as a ghost line icon and reveals a
           soft native-like disc on hover/focus/press; dark mode wears the native
           neutral disc. Motion only transforms the button/icon, never layout. */
        .selaBtn{position:relative;width:var(--sela-h);height:var(--sela-h);min-width:var(--sela-h);min-height:var(--sela-h);max-width:none;max-height:none;aspect-ratio:1/1;flex:0 0 auto;align-self:center;padding:0;margin:0;border:0;border-radius:50%;background:transparent;box-shadow:none;color:var(--sela-fg,rgba(22,24,35,.92));transition:color .16s var(--ease-out),transform .32s var(--ease-spring);transform-origin:center;user-select:none;-webkit-tap-highlight-color:transparent}
        .selaBtn:active{transform:scale(.9);transition-duration:.08s}
        .selaBtn::before{content:'';position:absolute;left:50%;top:50%;width:var(--sela-h);height:var(--sela-h);margin:0;translate:-50% -50%;border-radius:50%;box-sizing:border-box;border:var(--sela-bw,0) solid var(--sela-bd,transparent);background:var(--sela-bg,transparent);transition:background .16s var(--ease-out),border-color .16s var(--ease-out),box-shadow .16s var(--ease-out);pointer-events:none}
        .selaBtn svg[data-mark]{display:none;position:absolute;left:50%;top:50%;width:var(--icon);height:var(--icon);margin:0;translate:-50% -50%;transform-origin:center;overflow:visible;pointer-events:none;will-change:transform}
        .selaBtn[data-state="idle"] svg[data-mark="translate"],.selaBtn[data-state="undo"] svg[data-mark="undo"],.selaBtn[data-state="busy"] svg[data-mark="busy"],.selaBtn[data-state="error"] svg[data-mark="error"]{display:block}
        .selaBtn:hover,.selaBtn[aria-expanded="true"]{color:var(--sela-fg-h,var(--sela-fg,#161823))}
        .selaBtn:hover::before{background:var(--sela-bg-h,var(--sela-bg,transparent));border-color:var(--sela-bd-h,var(--sela-bd,transparent))}
        .selaBtn[aria-expanded="true"]::before,.selaBtn:active::before{background:var(--sela-bg-a,var(--sela-bg-h,var(--sela-bg,transparent)));border-color:var(--sela-bd-h,var(--sela-bd,transparent))}
        .selaBtn:focus-visible{outline:none}
        .selaBtn:focus-visible::before{box-shadow:0 0 0 2px rgba(254,44,85,.55)}
        /* Undo keeps the neutral surface and only tints the arrow: a second
           solid-pink disc next to Kirim reads as a duplicate primary action. */
        .selaBtn[data-state="undo"]{color:var(--sela-undo,#d91c42)}
        .selaBtn[data-state="undo"]:hover{color:var(--sela-undo-h,#b81536)}
        .selaBtn[data-state="busy"]{cursor:progress;color:var(--sela-fg,rgba(22,24,35,.7))}
        .selaBtn[data-state="busy"] svg[data-mark="busy"] circle{animation:selaDot 1s ease-in-out infinite}
        .selaBtn[data-state="busy"] svg[data-mark="busy"] circle:nth-child(2){animation-delay:.15s}
        .selaBtn[data-state="busy"] svg[data-mark="busy"] circle:nth-child(3){animation-delay:.3s}
        @keyframes selaDot{0%,80%,100%{opacity:.35}40%{opacity:1}}
        .selaBtn[data-state="error"]{color:var(--sela-err,#b26a00)}
        .selaBtn[data-state="error"]::before{box-shadow:inset 0 0 0 1px var(--sela-err-bd,rgba(178,106,0,.45))}
        .selaBtn svg[data-mark].kick{animation:selaKick .42s var(--ease-spring) both}
        .selaBtn[data-state="undo"] svg[data-mark].kick{animation-name:selaUndoKick}
        .selaBtn[data-state="error"] svg[data-mark].kick{animation-name:selaErrorKick}
        @keyframes selaKick{0%{transform:rotate(0deg) scale(1) translateY(0)}28%{transform:rotate(-7deg) scale(.9) translateY(1px)}100%{transform:rotate(0deg) scale(1) translateY(0)}}
        @keyframes selaUndoKick{0%{transform:translateX(0) scale(1)}30%{transform:translateX(-2px) scale(.94)}100%{transform:translateX(0) scale(1)}}
        @keyframes selaErrorKick{0%,100%{transform:translateX(0) rotate(0deg)}28%{transform:translateX(-1.5px) rotate(-5deg)}65%{transform:translateX(1.2px) rotate(4deg)}}
        @media (prefers-reduced-motion:reduce){
          .selaBtn,.selaBtn::before,.selaBtn::after,.selaBtn svg[data-mark],.selaBtn[data-state="busy"] svg[data-mark] circle{transition:none!important;animation:none!important}
        }
      `;
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'selaBtn';
      btn.dataset.state = 'idle';
      btn.setAttribute('aria-label', t('Terjemahkan komentar ke bahasa host'));
      btn.setAttribute('aria-haspopup', 'listbox');
      // Every icon is drawn on a 24x24 grid with its ink centred on (12,12), so
      // a circle always holds a balanced mark - text glyphs sat off-centre
      // because their ink hangs off the font baseline.
      // SVG marks are built with createElementNS instead of innerHTML: YouTube
      // enforces Trusted Types on Element.innerHTML, which throws on the host
      // page and left the chip without its buttons.
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const svg = (mark, attrs, shapes) => {
        const el = document.createElementNS(SVG_NS, 'svg');
        el.setAttribute('data-mark', mark);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        for (const [tag, a] of shapes) {
          const node = document.createElementNS(SVG_NS, tag);
          for (const [k, v] of Object.entries(a)) node.setAttribute(k, v);
          el.append(node);
        }
        return el;
      };
      btn.append(
        svg(
          'translate',
          {
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '1.8',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
          },
          [
            ['path', { d: 'm5 8 6 6' }],
            ['path', { d: 'm4 14 6-6 2-3' }],
            ['path', { d: 'M2 5h12' }],
            ['path', { d: 'M7 2h1' }],
            ['path', { d: 'm22 22-5-10-5 10' }],
            ['path', { d: 'M14 18h6' }],
          ],
        ),
        svg(
          'undo',
          {
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '2.2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
          },
          [
            ['path', { d: 'M8.25 14.5 2 8.25l6.25-6.25' }],
            ['path', { d: 'M2 8.25h13.13a6.88 6.88 0 0 1 0 13.75H10.75' }],
          ],
        ),
        svg('busy', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' }, [
          ['circle', { cx: '3.88', cy: '12', r: '1.88' }],
          ['circle', { cx: '12', cy: '12', r: '1.88' }],
          ['circle', { cx: '20.12', cy: '12', r: '1.88' }],
        ]),
        svg(
          'error',
          {
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '2',
            'stroke-linecap': 'round',
            'aria-hidden': 'true',
          },
          [
            ['circle', { cx: '12', cy: '12', r: '9' }],
            ['path', { d: 'M12 6.8v6.4' }],
            ['path', { d: 'M12 17.2v.01' }],
          ],
        ),
      );
      pressTimer = 0;
      longPressed = false;
      btn.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        longPressed = false;
        clearTimeout(pressTimer);
        pressTimer = setTimeout(() => {
          longPressed = true;
          togglePicker();
        }, 460);
      });
      const cancelHold = () => clearTimeout(pressTimer);
      btn.addEventListener('pointerup', cancelHold);
      btn.addEventListener('pointerleave', cancelHold);
      btn.addEventListener('pointercancel', cancelHold);
      btn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        cancelHold();
        togglePicker();
      });
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        cancelHold();
        if (longPressed) {
          longPressed = false;
          return;
        }
        if (ev.altKey || ev.shiftKey) {
          togglePicker();
          return;
        }
        if (btn.dataset.state === 'busy') return;
        if (btn.dataset.state === 'undo' && undoState) {
          const prev = undoState.original;
          undoState = null;
          btn.dataset.state = 'idle';
          writeDraft(editor, prev);
          kickIcon();
          renderBadge();
          return;
        }
        if (!readDraft(editor)) {
          togglePicker();
          return;
        }
        requestTranslate('');
      });
      shadow.append(style, btn);
      renderBadge();
      // Every state swap brings a different mark into view; re-fit and
      // re-centre it straight away so busy/undo/error are as exact as idle.
      // WAAPI/CSS animations on the icon wrapper do not fire DOM mutations:
      // poll getAnimations cheaply (no layout) so the optical centring can
      // follow a running animation while it lasts.
      if (!animWatch)
        animWatch = setInterval(() => {
          if (document.hidden || !host?.isConnected) return;
          if (likeIconAnimating(likeState)) queueSync(32);
        }, 120);
      if (typeof MutationObserver === 'function') {
        new MutationObserver((records) => {
          if (records.some((r) => r.oldValue !== r.target.getAttribute(r.attributeName))) {
            queueSync(0);
          }
        }).observe(btn, {
          attributes: true,
          attributeOldValue: true,
          attributeFilter: ['data-state', 'data-light', 'aria-expanded'],
        });
      }
    }
    let composerOffTimer = 0,
      barObserver = null,
      observedBar = null,
      listenerBar = null,
      mutObserver = null,
      likeMutObserver = null,
      syncingLike = false,
      syncTimer = 0,
      heartbeat = 0,
      animWatch = 0,
      editorSettleTimer = 0;
    function queueSync(ms = 90) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        if (host?.parentElement) syncTone();
      }, ms);
    }
    const onBarFocus = () => queueSync(0);
    function watchBar(pillEl) {
      const bar = pillEl || host?.parentElement;
      if (!bar || bar === observedBar) return;
      if (listenerBar) {
        listenerBar.removeEventListener('focusin', onBarFocus, true);
        listenerBar.removeEventListener('pointerdown', onBarFocus, true);
        listenerBar = null;
      }
      observedBar = bar;
      if (barObserver) barObserver.disconnect();
      // TikTok re-lays out the composer on zoom, panel toggles and language
      // switches without always firing window.resize; follow the bar itself.
      if (typeof ResizeObserver === 'function') {
        barObserver = new ResizeObserver(() => queueSync(0));
        barObserver.observe(bar);
      }
      // A re-render (new comment, language switch, panel toggle) can replace
      // Emoji or Kirim with fresh nodes, which silently drops the inline
      // geometry we pinned on the old ones: the row then shows two native
      // buttons and one Sela. Watch the bar's children, not its attributes -
      // our own writes are attributes and must never feed back.
      if (typeof MutationObserver === 'function') {
        if (mutObserver) mutObserver.disconnect();
        mutObserver = new MutationObserver((records) => {
          for (const r of records) {
            if (r.type !== 'childList') continue;
            const nodes = [...r.addedNodes, ...r.removedNodes];
            if (nodes.some((n) => n !== host)) {
              queueSync(80);
              return;
            }
          }
        });
        mutObserver.observe(bar, { childList: true, subtree: true });
      }
      // Cheap safety net for changes no observer reports (a node kept in place
      // but re-styled by the page, a composer swapped under a wrapper).
      if (!heartbeat)
        heartbeat = setInterval(() => {
          if (document.hidden || !host?.isConnected || !barEl?.isConnected) return;
          syncTone();
        }, 2000);
      bar.addEventListener('focusin', onBarFocus, true);
      bar.addEventListener('pointerdown', onBarFocus, true);
      listenerBar = bar;
    }
    // Our own button has to survive whatever the row does to its box: a
    // stretched flex line, an inherited zoom, a page !important rule. The
    // shadow stylesheet already sizes it, these inline declarations win every
    // comparison inside the shadow tree and are the ones the pixel test
    // measures.
    let selfD = 0,
      selfBtn = null;
    function applySelfBox(d, ic) {
      if (!btn) return;
      if (selfD !== d || selfBtn !== btn) {
        selfD = d;
        selfBtn = btn;
        const px = `${d}px`;
        for (const p of ['width', 'height', 'min-width', 'min-height'])
          btn.style.setProperty(p, px, 'important');
        for (const [p, v] of [
          ['max-width', 'none'],
          ['max-height', 'none'],
          ['flex', '0 0 auto'],
          ['align-self', 'center'],
          ['box-sizing', 'border-box'],
          ['padding', '0'],
          ['margin', '0'],
          ['border', '0'],
        ])
          btn.style.setProperty(p, v, 'important');
        host.style.setProperty('--sela-h', px);
      }
      if (ic > 0) {
        const want = Math.round(ic * 2) / 2;
        for (const svg of btn.querySelectorAll('svg[data-mark]')) {
          const v = `${want}px`;
          if (svg.style.getPropertyValue('width') !== v) {
            svg.style.setProperty('width', v, 'important');
            svg.style.setProperty('height', v, 'important');
            host.style.setProperty('--icon', v);
          }
        }
      }
      centreSelf();
    }
    // The marks are drawn on a 24x24 grid, but "drawn on a grid" is not the
    // same as "optically centred": a round line cap adds half a stroke all
    // round. Measure the ink and put its true centre on the circle's centre.
    function centreSelf() {
      if (!btn) return;
      for (const svg of btn.querySelectorAll('svg[data-mark]')) {
        if (getComputedStyle(svg).display === 'none') continue;
        let bb = null;
        try {
          bb = svg.getBBox();
        } catch {
          bb = null;
        }
        if (!bb || !(bb.width > 0) || !(bb.height > 0)) continue;
        const r = svg.getBoundingClientRect();
        const k = r.width > 0 ? r.width / 24 : 1;
        const dx = (12 - (bb.x + bb.width / 2)) * k,
          dy = (12 - (bb.y + bb.height / 2)) * k;
        const t =
          Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05
            ? `calc(-50% + ${dx.toFixed(2)}px) calc(-50% + ${dy.toFixed(2)}px)`
            : '-50% -50%';
        if (svg.style.getPropertyValue('translate') !== t)
          svg.style.setProperty('translate', t, 'important');
      }
    }
    // Ink size, measured the way it is painted (geometry expanded by half the
    // stroke on each side), so a stroke-heavy glyph and a hairline glyph end up
    // the same weight as TikTok's own icons instead of 1.3x out.
    function selfIconSize(d, target) {
      let ink = 0;
      for (const svg of btn?.querySelectorAll('svg[data-mark]') || []) {
        if (getComputedStyle(svg).display === 'none') continue;
        let bb = null;
        try {
          bb = svg.getBBox();
        } catch {
          bb = null;
        }
        if (!bb || !(bb.width > 0) || !(bb.height > 0)) continue;
        const sw = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
        const vb = svg.viewBox.baseVal;
        const unit = vb && vb.width ? vb.width / 24 : 1;
        ink = Math.max(bb.width + sw, bb.height + sw) / unit;
      }
      if (!(ink > 0)) return d * 0.56 * 1.2;
      return (target * 24) / ink;
    }
    const _rgba = (el) => {
      const m = (getComputedStyle(el).backgroundColor || '').match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const _lum = (c) => {
      const f = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const _sat = (c) => {
      const mx = Math.max(c.r, c.g, c.b),
        mn = Math.min(c.r, c.g, c.b);
      return mx > 0 ? (mx - mn) / mx : 0;
    };
    const _mix = (c, f) => {
      const t = (v) =>
        Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f)));
      return `rgb(${t(c.r)},${t(c.g)},${t(c.b)})`;
    };
    // Wear the surface the row already uses. In the dark composer Emoji paints
    // a solid #c1c1c1 disc and Kirim a neutral grey, so a translucent chip
    // reads as a visitor from another app; in the light demo the same rule
    // hands us the white disc. Only a neutral colour is adopted - cloning the
    // pink Kirim would read as a second primary action - and the mark colour
    // follows the contrast.
    // The paint of a disc, however TikTok built it in this deploy: a solid
    // background, a gradient, a pseudo element, or a filled <svg> (their DM
    // send control is literally an <svg data-e2e="dm-new-send-btn">, and the
    // LIVE emoji face is one filled circle drawn as an svg). Hashed class names
    // change every deploy, so read the computed paint, never a class.
    function paintOf(node, minAlpha = 0.5) {
      if (!node || node.nodeType !== 1) return null;
      const grab = (str) => {
        const m = (str || '').match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const v = m[1].split(',').map(Number);
        return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
      };
      const solid = (c) => (c && c.a >= minAlpha ? c : null);
      let c = solid(grab(getComputedStyle(node).backgroundColor));
      if (c) return c;
      const bgi = getComputedStyle(node).backgroundImage || '';
      if (bgi && bgi !== 'none') {
        c = solid(grab(bgi));
        if (c) return c;
      }
      for (const pseudo of ['::before', '::after']) {
        const cs = getComputedStyle(node, pseudo);
        if (!cs || cs.content === 'none' || cs.content === 'normal') continue;
        c = solid(grab(cs.backgroundColor));
        if (c) return c;
        if (cs.backgroundImage && cs.backgroundImage !== 'none') {
          c = solid(grab(cs.backgroundImage));
          if (c) return c;
        }
      }
      // ...or a filled shape inside an <svg>: take the biggest painted shape
      // (the disc), not the arrow drawn on top of it, and never the svg's
      // inherited default fill, which is black and means nothing here.
      const svg = node.matches?.('svg') ? node : node.querySelector?.('svg');
      if (svg) {
        const vb = svg.viewBox?.baseVal;
        const r = svg.getBoundingClientRect();
        const z = zoomOf(svg);
        const areaAll =
          vb && vb.width > 0 && vb.height > 0
            ? vb.width * vb.height
            : Math.max(1, (r.width / z) * (r.height / z));
        let best = null,
          bestA = 0;
        for (const sh of svg.querySelectorAll('circle,ellipse,rect,path,polygon')) {
          const sc = getComputedStyle(sh);
          if (sc.display === 'none' || sc.visibility === 'hidden' || sc.opacity === '0') continue;
          const f = solid(grab(sc.fill));
          if (!f) continue;
          let a = 0,
            ratio = 1;
          try {
            const bb = sh.getBBox();
            a = bb.width * bb.height;
            ratio = bb.width / Math.max(1, bb.height);
          } catch {}
          // A disc paint is round; a chevron arrow or face glyph inside a
          // painted button must never be sampled as the button's surface.
          const roundShape =
            /^(circle|ellipse)$/i.test(sh.tagName) || (ratio >= 0.88 && ratio <= 1.14);
          if (!roundShape) continue;
          if (a > bestA) {
            bestA = a;
            best = f;
          }
        }
        if (best && bestA >= areaAll * 0.35) return best;
        if (!best && svg.getAttribute('fill') && paintedDisc(svg)) {
          c = solid(grab(getComputedStyle(svg).fill));
          if (c) return c;
        }
      }
      return null;
    }
    // Surface paint of a native button (background, gradient or pseudo only -
    // never a child icon glyph). Used to give Sela the same disc as native Send
    // in dark mode without mistaking Emoji's dark line glyph for a surface.
    function boxPaint(node, minAlpha = 0.05) {
      if (!node || node.nodeType !== 1) return null;
      const grab = (str) => {
        const m = (str || '').match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const v = m[1].split(',').map(Number);
        return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
      };
      const solid = (c) => (c && c.a >= minAlpha ? c : null);
      let c = solid(grab(getComputedStyle(node).backgroundColor));
      if (c) return c;
      const bgi = getComputedStyle(node).backgroundImage || '';
      if (bgi && bgi !== 'none') {
        c = solid(grab(bgi));
        if (c) return c;
      }
      for (const pseudo of ['::before', '::after']) {
        const cs = getComputedStyle(node, pseudo);
        if (!cs || cs.content === 'none' || cs.content === 'normal') continue;
        c = solid(grab(cs.backgroundColor));
        if (c) return c;
        if (cs.backgroundImage && cs.backgroundImage !== 'none') {
          c = solid(grab(cs.backgroundImage));
          if (c) return c;
        }
      }
      return null;
    }
    function opaqueBackdrop() {
      let base = { r: 255, g: 255, b: 255 },
        found = false;
      for (let p = host?.parentElement, d = 0; p && d < 12; p = p.parentElement, d++) {
        const m = (getComputedStyle(p).backgroundColor || '').match(/rgba?\(([^)]+)\)/);
        if (!m) continue;
        const v = m[1].split(',').map(Number),
          a = v.length > 3 ? v[3] : 1;
        if (a >= 0.5) {
          base = { r: v[0], g: v[1], b: v[2] };
          found = true;
          break;
        }
      }
      if (!found) {
        const m = (getComputedStyle(document.body).backgroundColor || '').match(/rgba?\(([^)]+)\)/);
        if (m) {
          const v = m[1].split(',').map(Number),
            a = v.length > 3 ? v[3] : 1;
          if (a >= 0.5) base = { r: v[0], g: v[1], b: v[2] };
        }
      }
      return base;
    }
    function applyAppearance(isLight, native) {
      const set = (p, v) => {
        if (host.style.getPropertyValue(p) !== v) host.style.setProperty(p, v);
      };
      const mode = isLight ? 'ghost' : 'disc';
      // Write on change only: same-value dataset writes still emit
      // MutationObserver records and would re-trigger the sync loop.
      btn.dataset.mode = mode;
      host.dataset.mode = mode;
      if (isLight) {
        surfaceCache = null;
        // Light TikTok uses bare line icons: Sela rests as a dark 文A glyph and
        // only reveals a soft neutral disc on hover / focus / press.
        set('--sela-bg', 'transparent');
        set('--sela-bg-h', 'rgba(22,24,35,.06)');
        set('--sela-bg-a', 'rgba(22,24,35,.10)');
        set('--sela-bd', 'transparent');
        set('--sela-bd-h', 'transparent');
        set('--sela-bw', '0');
        set('--sela-fg', 'rgba(22,24,35,.92)');
        set('--sela-fg-h', '#161823');
        set('--sela-undo', '#d91c42');
        set('--sela-undo-h', '#b81536');
        set('--sela-err', '#b26a00');
        set('--sela-err-bd', 'rgba(178,106,0,.45)');
        return;
      }
      // Dark TikTok uses filled neutral discs. Copy a neutral native surface
      // (verbatim alpha) and remember it across empty/typing state changes;
      // saturated Send (e.g. pink) and Emoji line glyphs are never sampled.
      let pick = null;
      const neutral = (c) =>
        c &&
        c.a >= 0.05 &&
        !(_sat(c) > 0.22 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > 28);
      for (const el of [native?.sendEl, native?.emojiEl]) {
        if (!el) continue;
        const choices = [];
        choices.push(boxPaint(el, 0.05));
        if (el === native.sendEl) {
          choices.push(
            paintOf(el, 0.05),
            boxPaint(el.parentElement, 0.05),
            boxPaint(el.parentElement?.parentElement, 0.05),
          );
        } else if (el === native.emojiEl) {
          const p = paintOf(el, 0.05);
          // A light-filled SVG disc (dark theme) is a real surface; a dark
          // line glyph (light theme) is not.
          if (p && _lum(p) > 0.32) choices.push(p);
        }
        const c = choices.find(neutral);
        if (c) {
          pick = c;
          break;
        }
      }
      if (pick) surfaceCache = pick;
      else pick = surfaceCache || { r: 255, g: 255, b: 255, a: 0.14 };
      const alpha = pick.a >= 0.99 ? 1 : Math.max(0.06, Math.min(1, pick.a));
      const r = Math.round(pick.r),
        g = Math.round(pick.g),
        b = Math.round(pick.b);
      const base = opaqueBackdrop();
      const eff = {
        r: pick.r * alpha + base.r * (1 - alpha),
        g: pick.g * alpha + base.g * (1 - alpha),
        b: pick.b * alpha + base.b * (1 - alpha),
      };
      const lightBg = _lum(eff) > 0.42;
      const bgCss =
        alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${+alpha.toFixed(3)})`;
      let bgH, bgA;
      if (alpha < 1) {
        bgH = `rgba(${r},${g},${b},${+Math.min(1, alpha + 0.06).toFixed(3)})`;
        bgA = `rgba(${r},${g},${b},${+Math.min(1, alpha + 0.12).toFixed(3)})`;
      } else {
        bgH = _mix(pick, lightBg ? 0.93 : 1.12);
        bgA = _mix(pick, lightBg ? 0.86 : 1.2);
      }
      set('--sela-bg', bgCss);
      set('--sela-bg-h', bgH);
      set('--sela-bg-a', bgA);
      set('--sela-bd', 'transparent');
      set('--sela-bd-h', 'transparent');
      set('--sela-bw', '0');
      set('--sela-fg', lightBg ? 'rgba(22,24,35,.9)' : 'rgba(255,255,255,.95)');
      set('--sela-fg-h', lightBg ? '#161823' : '#fff');
      set('--sela-undo', lightBg ? '#d91c42' : '#ff8098');
      set('--sela-undo-h', lightBg ? '#b81536' : '#ff9aae');
      set('--sela-err', lightBg ? '#b26a00' : '#ffb020');
      set('--sela-err-bd', lightBg ? 'rgba(178,106,0,.45)' : 'rgba(255,176,32,.5)');
    }
    function isPaintedFormBox(el) {
      if (!el || el.nodeType !== 1) return false;
      const cs = getComputedStyle(el);
      const m = (cs.backgroundColor || '').match(/rgba?\(([^)]+)\)/);
      let alpha = 0;
      if (m) {
        const v = m[1].split(',');
        alpha = v.length > 3 ? Number(v[3]) : 1;
      }
      const border = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0;
      const img = cs.backgroundImage && cs.backgroundImage !== 'none';
      const rad = Math.max(
        parseFloat(cs.borderTopLeftRadius) || 0,
        parseFloat(cs.borderTopRightRadius) || 0,
      );
      return (alpha > 0.05 || border || img) && rad >= 8;
    }
    // Measure the visible rounded comment pill, not TikTok's padded outer row
    // (56px = 40px pill + p-8) and not the multiline editor growth. D is 80% of
    // the pill height: 32px in the real 40px form, with 4px top/bottom inset.
    function measureForm() {
      let pill = null,
        best = Infinity;
      for (
        let p = editor?.parentElement, d = 0;
        p && p !== document.body && d < 10;
        p = p.parentElement, d++
      ) {
        const r = p.getBoundingClientRect();
        if (!(r.width > 0) || !(r.height > 0)) continue;
        const z = zoomOf(p) || 1,
          h = r.height / z;
        if (h < 16 || h > 600) continue;
        if (!isPaintedFormBox(p)) continue;
        const cs = getComputedStyle(p);
        const vert =
          (parseFloat(cs.paddingTop) || 0) +
          (parseFloat(cs.paddingBottom) || 0) +
          (parseFloat(cs.borderTopWidth) || 0) +
          (parseFloat(cs.borderBottomWidth) || 0);
        if (vert > 24) continue;
        if (h < best) {
          best = h;
          pill = p;
        }
      }
      let H = 40,
        W = 0;
      if (pill) {
        const r = pill.getBoundingClientRect(),
          z = zoomOf(pill) || 1;
        H = r.height / z;
        W = r.width / z;
      } else if (editor) {
        const r = editor.getBoundingClientRect(),
          z = zoomOf(editor) || 1;
        if (r.height > 0) H = Math.max(24, r.height / z + 2);
      }
      return { pill, H, W };
    }
    // Native TikTok control box + Emoji ink. Sela adopts the native size; the
    // extension never resizes Emoji / Send / Love themselves.
    function measureNative(outerBar) {
      const scopes = [barEl, outerBar, host?.parentElement].filter(Boolean);
      let emojiEl = null;
      for (const s of scopes) {
        emojiEl = s.querySelector?.('[data-e2e="room-chat-emoji-btn"],[data-e2e*="emoji" i]');
        if (emojiEl) break;
      }
      if (!emojiEl) {
        const peers = discoverControls().filter((c) => c !== submitBtn);
        emojiEl = peers[0] || null;
      }
      let sendEl = submitBtn || null;
      if (!sendEl) {
        for (const s of scopes) {
          sendEl = s.querySelector?.('[data-e2e="room-chat-send-btn"],[data-e2e*="chat-send" i]');
          if (sendEl) break;
        }
      }
      const sizeOf = (el) => {
        if (!el) return 0;
        const r = el.getBoundingClientRect(),
          z = zoomOf(el) || 1;
        const w = r.width / z,
          h = r.height / z;
        return w > 0 && h > 0 ? Math.max(w, h) : 0;
      };
      let box = sizeOf(emojiEl);
      if (emojiEl) {
        const d = discOf(emojiEl);
        if (d) box = Math.max(box, sizeOf(d));
      }
      box = box || sizeOf(sendEl) || 24;
      box = Math.max(16, Math.min(40, Math.round(box * 2) / 2));
      let emojiInk = 0;
      const svg = emojiEl?.matches?.('svg') ? emojiEl : emojiEl?.querySelector?.('svg');
      if (svg) {
        const r = svg.getBoundingClientRect(),
          vb = svg.viewBox?.baseVal,
          fb = svgFaceBounds(svg);
        if (fb && vb && vb.width && vb.height && r.width > 0) {
          const sx = r.width / vb.width,
            sy = r.height / vb.height;
          emojiInk = Math.max(fb.width * sx, fb.height * sy);
        }
      }
      if (!(emojiInk > 0)) emojiInk = box * 0.92;
      return { emojiEl, sendEl, box, emojiInk };
    }
    function shown(el) {
      if (!el?.isConnected) return false;
      if (el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    }
    function visibleRowBoxes(row) {
      if (!row) return [];
      const out = [];
      for (const el of row.children) if (shown(el)) out.push(el);
      return out;
    }
    function footerLayout(row) {
      const er = editor?.getBoundingClientRect(),
        rr = row?.getBoundingClientRect();
      if (!er || !rr) return false;
      return rr.top >= er.bottom - 1;
    }
    function restoreLayout() {
      for (const entry of layoutEntries) {
        if (entry.node) restoreProps(entry.node, entry.orig);
      }
      layoutEntries = [];
      layoutRow = null;
      editorPadBase = null;
    }
    function layoutSet(node, p, v) {
      if (!node) return;
      setTracked(layoutEntries, node, p, v);
    }
    function layoutUnset(node, p) {
      const rec = layoutEntries.find((r) => r.node === node && r.applied?.[p] != null);
      if (!rec) return;
      const orig = (rec.orig || []).find(([q]) => q === p);
      node.style.removeProperty(p);
      const mine = OURS.get(node);
      if (mine) delete mine[p];
      delete rec.applied[p];
      if (orig && orig[1]) node.style.setProperty(p, orig[1], orig[2] || '');
      if (!node.getAttribute('style')) node.removeAttribute('style');
    }
    function layoutRelease(node, p) {
      const rec = layoutEntries.find((r) => r.node === node && r.applied?.[p] != null);
      if (!rec) return;
      const cur = node.style.getPropertyValue(p);
      if (cur === rec.applied[p]) layoutUnset(node, p);
      else {
        delete rec.applied[p];
        const mine = OURS.get(node);
        if (mine) delete mine[p];
      }
      if (!Object.keys(rec.applied || {}).length) {
        layoutEntries = layoutEntries.filter((r) => r !== rec);
        if (rec.node === layoutRow && !layoutEntries.some((r) => r.node === layoutRow))
          layoutRow = null;
      }
    }
    // Preserve TikTok's own vertical placement (centre in single-line, footer
    // bottom in multiline) and only correct horizontal overflow if a host page
    // fails to anchor the row 8px inside the pill. With Sela sized to the native
    // control box the native insertion itself normally needs no translation.
    function alignControlsRow(form) {
      const row = host?.parentElement;
      if (!row || row === host || row === document.body || row.contains(editor)) return;
      if (!form?.pill) return;
      if (layoutRow && layoutRow !== row) restoreLayout();
      const cs = getComputedStyle(row);
      if (!/flex|grid/.test(cs.display)) return;
      layoutRow = row;
      const boxes = visibleRowBoxes(row);
      if (!boxes.length) return;
      const zRow = zoomOf(row) || 1;
      const pillR = form.pill.getBoundingClientRect();
      const zPill = zoomOf(form.pill) || 1;
      if (!(pillR.width > 0)) return;
      const rightMost = Math.max(...boxes.map((el) => el.getBoundingClientRect().right));
      const dx = (pillR.right - GAP_PX * zPill - rightMost) / zRow;
      if (Math.abs(dx) <= 0.35) {
        const rec = layoutEntries.find((r) => r.node === row && r.applied?.translate != null);
        if (rec && row.style.getPropertyValue('translate') !== rec.applied.translate) {
          // React replaced the inline style and removed our translate: stop
          // tracking it instead of restoring a stale value on cleanup.
          delete rec.applied.translate;
          const mine = OURS.get(row);
          if (mine) delete mine.translate;
          if (!Object.keys(rec.applied).length) {
            layoutEntries = layoutEntries.filter((r) => r !== rec);
            if (layoutRow === row) layoutRow = null;
          }
        }
        return;
      }
      const ct = getComputedStyle(row).translate;
      let bx = 0,
        by = 0;
      if (ct && ct !== 'none') {
        const parts = ct.match(/-?(?:\d+\.?\d*|\.\d+)(?:px)?/g) || [];
        if (parts.length) bx = parseFloat(parts[0]) || 0;
        if (parts.length > 1) by = parseFloat(parts[1]) || 0;
      }
      const nx = bx + dx;
      layoutSet(row, 'translate', `${nx.toFixed(2)}px ${by.toFixed(2)}px`);
    }
    // Reserve end padding only when the buttons physically overlap the editor
    // vertically (single-line overlay). In TikTok's multiline layout the footer
    // sits below the full-width editor, so touching padding would shrink text
    // and bloat the form - skip it and restore any earlier reserve.
    function reserveEditorSpace() {
      const row = host?.parentElement;
      if (!row || row === host || row.contains(editor) || !editor) return;
      if (footerLayout(row)) {
        layoutRelease(editor, 'padding-right');
        return;
      }
      const boxes = visibleRowBoxes(row);
      if (!boxes.length) return;
      const leftMost = Math.min(...boxes.map((el) => el.getBoundingClientRect().left));
      const er = editor.getBoundingClientRect();
      const z = zoomOf(editor) || 1;
      const cs = getComputedStyle(editor);
      const padR = parseFloat(cs.paddingRight) || 0;
      if (editorPadBase === null) editorPadBase = padR;
      const base = editorPadBase;
      const wantRight = leftMost - GAP_PX * z;
      const needed = (er.right - base * z - wantRight) / z;
      if (needed > 0.5) {
        const want = Math.ceil(base + needed);
        if (Math.abs(padR - want) > 0.5) layoutSet(editor, 'padding-right', want + 'px');
      } else if (
        layoutEntries.some((r) => r.node === editor && r.applied?.['padding-right'] != null)
      ) {
        layoutRelease(editor, 'padding-right');
      }
    }
    function syncTone() {
      if (!btn || !host?.parentElement) return;
      if (LIVE_SITE && SITE_ID !== 'tiktok') {
        // Twitch/YouTube keep their native controls as-is; only our own button
        // is sized and toned.
        watchBar(host.parentElement);
        styleSiteControl();
        return;
      }
      if (layoutEntries.some((e) => !e.node?.isConnected)) restoreLayout();
      let light = '0',
        toneFound = false,
        pillEl = editor?.closest('[data-e2e="live-chat-input-container"]') || null;
      let capsuleEl = null;
      for (
        let p = host.parentElement, d = 0;
        p && p !== document.documentElement && d < 12;
        p = p.parentElement, d++
      ) {
        if (!capsuleEl && editor && p.contains(editor)) capsuleEl = p;
        if (!pillEl && editor && p.contains(editor)) pillEl = p;
        if (!toneFound) {
          const bg = getComputedStyle(p).backgroundColor;
          const m = bg?.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
          if (m && (m[4] === undefined || Number(m[4]) >= 0.5)) {
            const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
            light = lum > 0.62 ? '1' : '0';
            toneFound = true;
            if (!pillEl && !editor) pillEl = p;
          }
        }
      }
      if (!toneFound) {
        // The page may paint its theme on a distant ancestor: fall back to the
        // page text colour (dark text = light theme, light text = dark theme).
        const tc =
          getComputedStyle(document.body).color ||
          getComputedStyle(document.documentElement).color ||
          '';
        const m = tc.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (m) {
          const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
          light = lum < 0.55 ? '1' : '0';
        }
      }
      if (!capsuleEl) capsuleEl = pillEl || host.parentElement;
      const outerBar = resolveOuterBar(capsuleEl, pillEl);
      watchBar(outerBar);
      barEl = capsuleEl || outerBar || host.parentElement;
      btn.dataset.light = light;
      host.dataset.light = light;
      const form = measureForm();
      const native = measureNative(outerBar);
      const isLight = light === '1';
      applyAppearance(isLight, native);
      const iconPx = isLight
        ? Math.max(14, Math.min(22, Math.round(native.box * GHOST_RATIO * 2) / 2))
        : Math.round(native.box * DISC_RATIO * 2) / 2;
      applySelfBox(native.box, selfIconSize(native.box, iconPx));
      alignControlsRow(form);
      reserveEditorSpace();
      syncLike(outerBar, capsuleEl);
    }
    // Every icon in the comment form - ours, the Emoji button's and Kirim's -
    // is fitted to the same *ink* size and pinned to the centre of its button.
    // The size is measured from the artwork itself (SVG viewBox + ink bbox), so
    // an icon that ships with padding inside its viewBox still ends up the same
    // size as one that fills its box.
    // TikTok paints the disc on the control itself in some layouts and on a
    // wrapper in others (the screenshots show a transparent 24px button inside
    // a painted 38x40 wrapper). Resolve the element that actually paints the
    // circle before touching anything.
    function discOf(el) {
      // The element that actually paints the circle is not always the button:
      // TikTok paints it on a wrapper in some layouts and on a child in others
      // (the 2026-12-21 screenshot shows a 24px transparent button with a 69px
      // face painted inside it). Look up, down and at the element itself, and
      // keep the LARGEST painted round box - that is the disc the eye sees.
      let best = null,
        bestArea = 0;
      const consider = (node) => {
        if (!node || node === document.body || node === document.documentElement) return;
        if (editor && node.contains(editor)) return;
        const r = node.getBoundingClientRect();
        const z = zoomOf(node);
        const w = r.width / z,
          h = r.height / z;
        if (w < 16 || w > 120 || h < 16 || h > 120) return;
        // a stretched slot (38x24 until we square it) is still the disc; a bare
        // glyph is not a disc at all, so ask what is PAINTED, not just what is big
        const ratio = w / Math.max(1, h);
        if (ratio < 0.6 || ratio > 1.7) return;
        if (!paintedDisc(node)) return;
        const area = r.width * r.height;
        if (area > bestArea) {
          bestArea = area;
          best = node;
        }
      };
      consider(el);
      for (let node = el.parentElement, i = 0; node && i < 4; node = node.parentElement, i++)
        consider(node);
      let level = [el];
      for (let depth = 0; depth < 2 && level.length; depth++) {
        const next = [];
        for (const node of level) {
          if (/^(svg|img|canvas)$/i.test(node.tagName)) continue;
          for (const child of node.children) {
            consider(child);
            next.push(child);
          }
        }
        level = next;
      }
      return best;
    }
    // A disc is a ROUND PAINTED box: a background, a border, a gradient, or a
    // filled circle/ellipse (or neutral round face <path>) inside an svg. A
    // bare saturated glyph is not a disc however it is filled - TikTok swaps a
    // heart (a pink/red filled <path>) into the row's trailing slot when the
    // field is empty, and squaring that heart is what pushed the love out of
    // place once the row re-rendered.
    function svgFaceBounds(svg) {
      if (!svg || svg.tagName?.toLowerCase() !== 'svg') return null;
      const vb = svg.viewBox?.baseVal;
      if (!vb || !(vb.width > 0) || !(vb.height > 0)) return null;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity,
        found = false;
      for (const sh of svg.querySelectorAll('circle,ellipse,path,polygon')) {
        const sc = getComputedStyle(sh);
        if (sc.display === 'none' || sc.visibility === 'hidden' || sc.opacity === '0') continue;
        const filled = sc.fill && sc.fill !== 'none' && !/rgba\(0, 0, 0, 0\)/.test(sc.fill);
        const stroked = sc.stroke && sc.stroke !== 'none' && (parseFloat(sc.strokeWidth) || 0) > 0;
        if (!filled && !stroked) continue;
        try {
          const bb = sh.getBBox();
          if (bb.width > 0 && bb.height > 0) {
            const sw = stroked ? parseFloat(sc.strokeWidth) || 0 : 0;
            x0 = Math.min(x0, bb.x - sw / 2);
            y0 = Math.min(y0, bb.y - sw / 2);
            x1 = Math.max(x1, bb.x + bb.width + sw / 2);
            y1 = Math.max(y1, bb.y + bb.height + sw / 2);
            found = true;
          }
        } catch {}
      }
      if (!found) return null;
      return { x: x0, y: y0, width: x1 - x0, height: y1 - y0, vbw: vb.width, vbh: vb.height };
    }
    function paintedPseudos(el) {
      if (!el || el.nodeType !== 1) return [];
      const out = [];
      for (const which of ['before', 'after']) {
        let cs = null;
        try {
          cs = getComputedStyle(el, '::' + which);
        } catch {
          continue;
        }
        if (!cs || cs.content === 'none' || cs.content === 'normal' || cs.display === 'none')
          continue;
        const bg = cs.backgroundColor || '',
          img = cs.backgroundImage || '';
        const painted =
          (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') ||
          (img && img !== 'none') ||
          (parseFloat(cs.borderTopWidth) || 0) > 0;
        if (!painted) continue;
        const br = cs.borderRadius || '';
        const rad = parseFloat(cs.borderTopLeftRadius) || 0;
        const w = parseFloat(cs.width) || 0,
          h = parseFloat(cs.height) || 0;
        const lookRound =
          /50%|9999|999px/.test(br) || (rad > 1 && (!w || !h || rad >= Math.min(w, h) * 0.2));
        if (lookRound) out.push(which);
      }
      return out;
    }
    function paintedDisc(el) {
      if (!el || el.nodeType !== 1) return false;
      if (paintedPseudos(el).length) return true;
      const cs = getComputedStyle(el);
      if (
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        parseFloat(cs.borderTopWidth) > 0 ||
        (cs.backgroundImage && cs.backgroundImage !== 'none')
      )
        return true;
      // only the element's OWN paint counts: a transparent button that merely
      // CONTAINS a stroked face is not a disc, otherwise it becomes one as soon
      // as we square it and the wrapper below it is discovered a second time
      const svg = el.matches?.('svg') ? el : null;
      if (svg) {
        for (const sh of svg.querySelectorAll('circle,ellipse')) {
          const sc = getComputedStyle(sh);
          const filled = sc.fill && sc.fill !== 'none' && !/rgba\(0, 0, 0, 0\)/.test(sc.fill);
          const stroked =
            sc.stroke && sc.stroke !== 'none' && (parseFloat(sc.strokeWidth) || 0) > 0;
          if (filled || stroked) return true;
        }
        // Emoji in 2026 TikTok LIVE is often a single compound <path> painting
        // a neutral grey (#c1c1c1) round disc with eye/mouth cutouts (plus an
        // invisible <rect width="24" height="24" fill="none"/>). Accept a
        // nearly-square neutral filled <path> that spans >=70% of the viewBox,
        // while still rejecting saturated glyphs like the #fe2c55 heart.
        const vb = svg.viewBox?.baseVal;
        if (vb && vb.width > 0 && vb.height > 0) {
          for (const sh of svg.querySelectorAll('path')) {
            const m = (getComputedStyle(sh).fill || '').match(/rgba?\(([^)]+)\)/);
            if (!m) continue;
            const p = m[1].split(',').map(Number);
            const c = { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
            if (
              c.a < 0.5 ||
              (_sat(c) > 0.24 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > 28)
            )
              continue;
            try {
              const bb = sh.getBBox();
              const ratio = bb.width / Math.max(0.01, bb.height);
              if (bb.width >= vb.width * 0.7 && ratio >= 0.92 && ratio <= 1.08) return true;
            } catch {}
          }
        }
      }
      return false;
    }
    // The like/heart control is never enrolled in harmonizePeers: it sits in
    // its own outer slot (either a bare heart glyph or a larger dark circle
    // beside the pill) and is aligned separately by syncLike().
    const LIKISH = /like|heart|love|suka/i;
    function hasHeartInk(el) {
      if (!el || el.nodeType !== 1) return false;
      const svg = el.matches?.('svg') ? el : el.querySelector?.('svg');
      if (!svg) return false;
      let hasPink = false,
        hasDiscFill = false;
      const vb = svg.viewBox?.baseVal;
      const vba = vb && vb.width > 0 && vb.height > 0 ? vb.width * vb.height : 0;
      for (const sh of svg.querySelectorAll('path,circle,ellipse,polygon')) {
        const sc = getComputedStyle(sh);
        if (sc.display === 'none' || sc.visibility === 'hidden' || sc.opacity === '0') continue;
        const m = (sc.fill || '').match(/rgba?\(([^)]+)\)/);
        if (!m) continue;
        const p = m[1].split(',').map(Number);
        const a = p.length > 3 ? p[3] : 1;
        if (a < 0.5) continue;
        if (
          p[0] > 180 &&
          p[1] < 95 &&
          p[2] > 40 &&
          p[2] < 150 &&
          _sat({ r: p[0], g: p[1], b: p[2] }) > 0.45
        ) {
          if (sh.tagName.toLowerCase() === 'circle' && vba > 0) {
            try {
              const bb = sh.getBBox();
              if (bb.width * bb.height >= vba * 0.55) hasDiscFill = true;
            } catch {}
          } else hasPink = true;
        }
      }
      return hasPink && !hasDiscFill;
    }
    function isLikeControl(el) {
      if (!el || el.nodeType !== 1) return false;
      const hay = `${el.getAttribute?.('data-e2e') || ''} ${el.getAttribute?.('aria-label') || ''} ${el.getAttribute?.('title') || ''} ${typeof el.className === 'string' ? el.className : ''}`;
      return LIKISH.test(hay) || hasHeartInk(el);
    }
    // Screen-space bounding box of ONLY the visibly painted primitives inside
    // an <svg>, ignoring <rect width="24" height="24" fill="none"/> spacer
    // boxes and any background disc shape passed in skipSet.
    function paintedInkBox(svg, skipSet = null) {
      if (!svg || svg.nodeType !== 1) return null;
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity,
        found = false;
      for (const sh of svg.querySelectorAll('path,circle,ellipse,rect,polygon,polyline,line')) {
        if (skipSet && skipSet.has(sh)) continue;
        const sc = getComputedStyle(sh);
        if (sc.display === 'none' || sc.visibility === 'hidden' || sc.opacity === '0') continue;
        const filled = sc.fill && sc.fill !== 'none' && !/rgba\(0, 0, 0, 0\)/.test(sc.fill);
        const stroked =
          sc.stroke &&
          sc.stroke !== 'none' &&
          !/rgba\(0, 0, 0, 0\)/.test(sc.stroke) &&
          (parseFloat(sc.strokeWidth) || 0) > 0;
        if (!filled && !stroked) continue;
        const r = sh.getBoundingClientRect();
        if (!(r.width > 0) || !(r.height > 0)) continue;
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
        found = true;
      }
      if (!found) return null;
      const width = right - left,
        height = bottom - top;
      return {
        left,
        top,
        right,
        bottom,
        width,
        height,
        cx: (left + right) / 2,
        cy: (top + bottom) / 2,
      };
    }
    // Closed-loop optical & geometric centring for the outer Like/Heart disc,
    // backed by a document-level !important stylesheet so TikTok's own off-centre
    // wrapper chain (`div.relative.w-40.h-40` -> `div[aria-haspopup="dialog"]` ->
    // `div.w-[38px].h-[38px][data-e2e="room-chat-like-btn"]` ->
    // `div[style="width: 24px; height: 24px; transform: none;"]` -> `<svg>`) and
    // React inline style resets are deterministically overwritten.
    // Bare heart glyphs without a painted disc are left 100% untouched.
    let likeState = null,
      likeStyleEl = null,
      observedLikeSlot = null;
    const HEART_OPTICAL_Y = 0.03;
    const LIKE_ATTRS = [
      'data-sela-like-slot',
      'data-sela-like-wrap',
      'data-sela-like-disc',
      'data-sela-like-icon-box',
      'data-sela-like-svg',
    ];
    // Static layout lives here, in author !important rules with doubled
    // attribute selectors so they also beat a page's own !important utility
    // rules. The one thing these rules deliberately never touch is transform:
    // TikTok animates the icon wrapper with transform, and an important
    // transform would freeze that motion. Measured offsets are applied with
    // the independent `translate` property (see syncLike).
    const LIKE_CSS = `
html [data-sela-like-disc][data-sela-like-disc]{box-sizing:border-box!important;padding:0!important;margin:0!important;border-radius:9999px!important;line-height:0!important;}
html [data-sela-like-icon-box][data-sela-like-icon-box]{margin:0!important;padding:0!important;line-height:0!important;flex:0 0 auto!important;}
html [data-sela-like-svg][data-sela-like-svg]{margin:0!important;padding:0!important;vertical-align:middle!important;}
`.trim();
    function ensureLikeStyle() {
      if (likeStyleEl?.isConnected) return;
      likeStyleEl = document.querySelector('style[data-sela-like-style]');
      if (!likeStyleEl) {
        likeStyleEl = document.createElement('style');
        likeStyleEl.setAttribute('data-sela-like-style', '');
        likeStyleEl.textContent = LIKE_CSS;
        (document.head || document.documentElement).appendChild(likeStyleEl);
      }
    }
    function removeLikeStyle() {
      if (likeStyleEl?.isConnected) likeStyleEl.remove();
      for (const el of document.querySelectorAll('style[data-sela-like-style]')) el.remove();
      likeStyleEl = null;
    }
    function likeEntryIntact(entry) {
      if (!entry?.node?.isConnected) return false;
      for (const p of Object.keys(entry.applied || {})) {
        if (
          entry.node.style.getPropertyValue(p) !== entry.applied[p] ||
          entry.node.style.getPropertyPriority(p) !== 'important'
        )
          return false;
      }
      return true;
    }
    function likeMarksIntact(st) {
      if (
        !st?.control?.isConnected ||
        !st.disc?.isConnected ||
        !st.slot?.isConnected ||
        !likeStyleEl?.isConnected ||
        !visible(st.control) ||
        !visible(st.disc)
      )
        return false;
      if (
        !(st.attrNodes || []).every(
          (n) => n.isConnected && LIKE_ATTRS.some((a) => n.hasAttribute(a)),
        )
      )
        return false;
      return (st.entries || []).every(likeEntryIntact);
    }
    function likeGeometrySig(disc, slot, capsule, svg) {
      const vals = [];
      const push = (el) => {
        if (!el) {
          vals.push('-');
          return;
        }
        const r = el.getBoundingClientRect();
        vals.push(r.left.toFixed(2), r.top.toFixed(2), r.width.toFixed(2), r.height.toFixed(2));
      };
      push(disc);
      push(slot);
      if (capsule && capsule !== disc && !disc.contains(capsule)) push(capsule);
      if (svg?.isConnected) {
        const cs = getComputedStyle(svg);
        vals.push(cs.width, cs.height, svg.getAttribute('viewBox') || '');
      }
      return vals.join('|');
    }
    function likeIconAnimating(st) {
      return (st?.attrNodes || []).some(
        (n) =>
          n?.isConnected &&
          typeof n.getAnimations === 'function' &&
          n.getAnimations().some((a) => a.playState === 'running'),
      );
    }
    function likeIconTransformSig(st) {
      return (st?.attrNodes || [])
        .filter(
          (n) =>
            n?.isConnected &&
            (n.hasAttribute?.('data-sela-like-icon-box') || n.hasAttribute?.('data-sela-like-svg')),
        )
        .map((n) => {
          const cs = getComputedStyle(n);
          return [cs.transform, cs.translate, cs.rotate, cs.scale].join('/');
        })
        .join('|');
    }
    function likeTargetCenter(outerBar, capsuleEl, slot) {
      const sr = slot.getBoundingClientRect();
      const out = { x: sr.left + sr.width / 2, y: sr.top + sr.height / 2 };
      // Prefer the painted pill/form centre over an arbitrary inner editor
      // wrapper so Emoji, Sela, Kirim and the love disc share one centre line.
      let painted = null;
      for (
        let p = editor?.parentElement, d = 0;
        p && p !== document.body && d < 7;
        p = p.parentElement, d++
      ) {
        if (!p.contains(editor)) continue;
        const cs = getComputedStyle(p);
        const m = (cs.backgroundColor || '').match(/rgba?\(([^)]+)\)/);
        let alpha = 0;
        if (m) {
          const v = m[1].split(',');
          alpha = v.length > 3 ? Number(v[3]) : 1;
        }
        if (alpha > 0.05) {
          const r = p.getBoundingClientRect();
          if (r.height > 0 && r.height / zoomOf(p) <= 80) {
            painted = r;
            break;
          }
        }
        if (p === outerBar) break;
      }
      const cr =
        painted || (capsuleEl && capsuleEl.isConnected ? capsuleEl.getBoundingClientRect() : null);
      if (cr && cr.height > 0) out.y = cr.top + cr.height / 2;
      return out;
    }
    function likeDriftExceeds(st, capsuleEl) {
      const disc = st?.disc;
      if (!disc?.isConnected) return true;
      const dr = disc.getBoundingClientRect();
      const z = zoomOf(disc) || 1;
      const tc = likeTargetCenter(st.outerBar, capsuleEl, st.slot);
      if (
        Math.abs(dr.left + dr.width / 2 - tc.x) / z > 0.4 ||
        Math.abs(dr.top + dr.height / 2 - tc.y) / z > 0.4
      )
        return true;
      if (st.svg?.isConnected) {
        const ink = paintedInkBox(st.svg, st.skip || new Set());
        if (ink && ink.width > 0 && ink.height > 0) {
          const wantCx = dr.left + dr.width / 2;
          const wantCy = dr.top + dr.height / 2 + HEART_OPTICAL_Y * ink.height;
          if (Math.abs(ink.cx - wantCx) / z > 0.35) return true;
          if (Math.abs(ink.cy - wantCy) / z > 0.45) return true;
        }
      }
      return false;
    }
    function likeNodeHidden(el) {
      if (!el?.isConnected) return false;
      if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return true;
      const s = el.style;
      if (
        s &&
        (s.display === 'none' ||
          s.visibility === 'hidden' ||
          s.opacity === '0' ||
          s.width === '0px' ||
          s.height === '0px')
      )
        return true;
      const cs = getComputedStyle(el);
      return (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        cs.opacity === '0' ||
        parseFloat(cs.width) === 0 ||
        parseFloat(cs.height) === 0
      );
    }
    function likeMutationNeedsSync(records) {
      const st = likeState;
      if (!st) return true;
      // A style/class change that hides or reveals the control must be handled
      // immediately, even if the attributes Sela owns are still intact.
      if (st.control && (!st.control.isConnected || !visible(st.control))) return true;
      if (st.disc && (!st.disc.isConnected || !visible(st.disc))) return true;
      for (const r of records) {
        if (r.type === 'childList') return true;
        if (r.type !== 'attributes') continue;
        const t = r.target;
        if (r.attributeName === 'class' || r.attributeName === 'hidden') return true;
        if (r.attributeName !== 'style') continue;
        if (likeNodeHidden(t)) return true;
        if (t.hasAttribute?.('data-sela-like-icon-box')) {
          // Pure transform animation frames on the icon wrapper are TikTok's;
          // ignore them unless they hide or collapse the control.
          continue;
        }
        return true;
      }
      return false;
    }
    function watchLikeSlot(slot) {
      if (!slot || slot === observedLikeSlot || typeof MutationObserver !== 'function') return;
      observedLikeSlot = slot;
      if (likeMutObserver) likeMutObserver.disconnect();
      likeMutObserver = new MutationObserver((records) => {
        if (syncingLike) return;
        if (!likeMutationNeedsSync(records)) return;
        queueSync(0);
      });
      likeMutObserver.observe(slot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
      });
    }
    function resolveOuterBar(capsuleEl, pillEl) {
      const start = pillEl || capsuleEl;
      if (!start) return null;
      if (findLikeControl(start, capsuleEl)) return start;
      for (
        let p = start.parentElement, d = 0;
        p && p !== document.body && p !== document.documentElement && d < 6;
        p = p.parentElement, d++
      ) {
        if (findLikeControl(p, capsuleEl)) return p;
        const r = p.getBoundingClientRect();
        const z = zoomOf(p);
        if (r.height > 0 && r.height / z > 110) break;
      }
      return start;
    }
    function markLikeAttr(attrNodes, node, attr) {
      if (!node || node.nodeType !== 1) return;
      if (!node.hasAttribute(attr)) node.setAttribute(attr, '');
      if (!attrNodes.includes(node)) attrNodes.push(node);
    }
    function setTracked(entries, node, p, v, pri = 'important') {
      let entry = entries.find((e) => e.node === node);
      if (!entry) {
        entry = { node, orig: snapProps(node), applied: {} };
        entries.push(entry);
      }
      const cur = node.style.getPropertyValue(p),
        curPri = node.style.getPropertyPriority(p);
      if (entry.applied[p] != null && cur !== entry.applied[p]) {
        entry.orig = (entry.orig || []).map(([q, ov, op]) =>
          q === p ? [q, cur, curPri] : [q, ov, op],
        );
      }
      if (cur !== v || curPri !== pri) node.style.setProperty(p, v, pri);
      const norm = node.style.getPropertyValue(p) || v;
      entry.applied[p] = norm;
      noteOurs(node, p, norm);
    }
    function restoreLike() {
      if (likeMutObserver) {
        likeMutObserver.disconnect();
        likeMutObserver = null;
        observedLikeSlot = null;
      }
      if (likeState) {
        syncingLike = true;
        try {
          for (const entry of likeState.entries) {
            if (entry.node) restoreProps(entry.node, entry.orig);
          }
          for (const node of likeState.attrNodes || []) {
            if (!node) continue;
            for (const a of LIKE_ATTRS) node.removeAttribute(a);
          }
        } finally {
          syncingLike = false;
        }
        likeState = null;
      }
      for (const el of document.querySelectorAll(LIKE_ATTRS.map((a) => `[${a}]`).join(','))) {
        for (const a of LIKE_ATTRS) el.removeAttribute(a);
      }
      removeLikeStyle();
    }
    function findLikeControl(outerBar, capsuleEl) {
      const root = outerBar || capsuleEl?.parentElement;
      if (!root || root === document.body) return null;
      const direct = root.querySelector?.(
        '[data-e2e="room-chat-like-btn"],[data-e2e*="like-btn" i]',
      );
      if (
        direct &&
        direct !== host &&
        !host?.contains(direct) &&
        !direct.contains(editor) &&
        visible(direct)
      ) {
        if (!capsuleEl || capsuleEl === root || !capsuleEl.contains(direct)) return direct;
      }
      const seen = new Set(),
        cands = [];
      const push = (el) => {
        if (!el || el.nodeType !== 1 || seen.has(el)) return;
        if (el === host || host?.contains(el) || el === submitBtn || el.contains(editor)) return;
        if (capsuleEl && capsuleEl !== root && capsuleEl.contains(el)) return;
        seen.add(el);
        if (isLikeControl(el)) cands.push(el);
      };
      for (const el of root.querySelectorAll('[data-e2e],button,[role="button"],a,div,span,svg'))
        push(el);
      let best = null,
        bestScore = -1;
      for (const el of cands) {
        if (!visible(el)) continue;
        let depth = 0;
        for (let p = el; p && p !== root; p = p.parentElement) depth++;
        const e2e = el.matches('[data-e2e="room-chat-like-btn"],[data-e2e*="like-btn" i]');
        const clickable = el.matches('button,[role="button"],a');
        const disc = !/^(svg|img)$/i.test(el.tagName) && paintedDisc(el);
        const score =
          (e2e ? 1000 : 0) +
          (disc ? 120 : 0) +
          (clickable ? 80 : 0) +
          depth -
          (el.querySelector?.('svg') ? 2 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
      return best;
    }
    function syncLike(outerBar, capsuleEl) {
      let control = null;
      // While TikTok hides the like control (typing state), pause rather than
      // fight it. No display is forced any more, so keeping the numeric state
      // is harmless and makes the re-show instant and already centred. Check
      // this before outerBar matching because resolveOuterBar can shrink to
      // the pill while the like column is display:none.
      if (likeState && likeState.control?.isConnected && !visible(likeState.control)) return;
      if (likeState && likeState.disc?.isConnected && !visible(likeState.disc)) return;
      if (
        likeState &&
        likeState.outerBar === outerBar &&
        likeState.control?.isConnected &&
        outerBar?.contains(likeState.control)
      ) {
        control = likeState.control;
      } else {
        control = findLikeControl(outerBar, capsuleEl);
      }
      if (!control) {
        if (likeState || likeStyleEl) restoreLike();
        return;
      }
      // Fast path: nothing changed since the last pass (both the 250ms tick
      // and the 2s heartbeat land here) - no writes, no attribute mutations.
      if (
        likeState &&
        likeState.control === control &&
        likeState.outerBar === outerBar &&
        likeMarksIntact(likeState)
      ) {
        const sig = likeGeometrySig(likeState.disc, likeState.slot, capsuleEl, likeState.svg);
        const tfSig = likeIconTransformSig(likeState);
        if (
          sig === likeState.sig &&
          tfSig === likeState.tfSig &&
          !likeDriftExceeds(likeState, capsuleEl)
        ) {
          watchLikeSlot(likeState.slot);
          // A running transform animation keeps moving the heart: re-measure
          // while it runs (bounded to the animation's own lifetime).
          if (likeIconAnimating(likeState)) queueSync(32);
          return;
        }
      }
      // Look for a painted circular container on or around this control (never
      // climbing into capsuleEl or outerBar). If there is NO painted disc (a
      // bare heart SVG like LOVE_PAGE), do not touch a single style property.
      let disc = null,
        bestA = 0;
      const checkDisc = (node) => {
        if (
          !node ||
          node.nodeType !== 1 ||
          node === outerBar ||
          node === capsuleEl ||
          node === document.body
        )
          return;
        if (node.contains(editor) || node === host || host?.contains(node)) return;
        const r = node.getBoundingClientRect();
        const z = zoomOf(node);
        const w = r.width / z,
          h = r.height / z;
        if (w < 16 || w > 120 || h < 16 || h > 120) return;
        const ratio = w / Math.max(1, h);
        if (ratio < 0.6 || ratio > 1.7) return;
        if (!paintedDisc(node)) return;
        const a = r.width * r.height;
        if (a > bestA) {
          bestA = a;
          disc = node;
        }
      };
      checkDisc(control);
      for (
        let p = control.parentElement, i = 0;
        p && i < 3 && p !== outerBar && p !== capsuleEl;
        p = p.parentElement, i++
      )
        checkDisc(p);
      let level = Array.from(control.children || []);
      for (let depth = 0; depth < 3 && level.length; depth++) {
        const next = [];
        for (const ch of level) {
          checkDisc(ch);
          for (const gc of ch.children || []) next.push(gc);
        }
        level = next;
      }
      if (!disc) {
        if (likeState || likeStyleEl) restoreLike();
        return;
      }
      if (
        likeState &&
        (likeState.control !== control ||
          likeState.disc !== disc ||
          !likeState.entries.every((e) => e.node.isConnected))
      ) {
        restoreLike();
      }
      if (!likeState)
        likeState = {
          control,
          disc,
          outerBar,
          entries: [],
          attrNodes: [],
          slot: null,
          svg: null,
          sig: '',
          tfSig: '',
          skip: new Set(),
        };
      else likeState.outerBar = outerBar;
      const entries = likeState.entries,
        attrNodes = likeState.attrNodes;
      for (let i = attrNodes.length - 1; i >= 0; i--)
        if (!attrNodes[i]?.isConnected) attrNodes.splice(i, 1);
      syncingLike = true;
      try {
        ensureLikeStyle();
        // Refresh any inline property the page/React rewrote since our last pass
        for (const e of entries) {
          for (const p of BOX_PROPS) {
            const cur = e.node.style.getPropertyValue(p),
              curPri = e.node.style.getPropertyPriority(p);
            if (e.applied?.[p] != null && cur !== e.applied[p]) {
              e.orig = (e.orig || []).map(([q, ov, op]) =>
                q === p ? [q, cur, curPri] : [q, ov, op],
              );
            }
          }
        }
        // Resolve the ancestor chain down to `disc` (e.g. `div#likeCol` ->
        // `div.relative.w-40.h-40` -> `div[aria-haspopup="dialog"]` ->
        // `[data-e2e="room-chat-like-btn"]`). Wrappers are marked for cleanup
        // and observation only: their display/layout is never overridden, so
        // TikTok can hide them freely when the comment form is active.
        let slot = disc;
        const wrappers = [];
        while (
          slot.parentElement &&
          slot.parentElement !== outerBar &&
          slot.parentElement !== document.body &&
          !slot.parentElement.contains(editor)
        ) {
          wrappers.push(slot.parentElement);
          slot = slot.parentElement;
        }
        markLikeAttr(attrNodes, slot, 'data-sela-like-slot');
        for (const wNode of wrappers) {
          if (wNode === slot) continue;
          markLikeAttr(attrNodes, wNode, 'data-sela-like-wrap');
        }
        // Preserve the native 38px Love disc (no resize): only mark it for
        // cleanup and centre it inside its 40px slot / pill centre line.
        const mediaDisc = /^(svg|img|canvas)$/i.test(disc.tagName);
        if (!mediaDisc) markLikeAttr(attrNodes, disc, 'data-sela-like-disc');
        // Centre the disc inside its slot and on the capsule centre line
        // with a measured translate on the disc itself. No wrapper flex is
        // involved, so hiding any wrapper/disc keeps working natively.
        setTracked(entries, disc, 'translate', 'none');
        const dr0 = disc.getBoundingClientRect();
        const zSlot = zoomOf(disc);
        const tc = likeTargetCenter(outerBar, capsuleEl, slot);
        const dxSlot = (tc.x - (dr0.left + dr0.width / 2)) / zSlot;
        const dySlot = (tc.y - (dr0.top + dr0.height / 2)) / zSlot;
        if (Math.abs(dxSlot) > 0.02 || Math.abs(dySlot) > 0.02) {
          setTracked(entries, disc, 'translate', `${dxSlot.toFixed(2)}px ${dySlot.toFixed(2)}px`);
        }
        // 3. Mark every inner icon wrapper (CSS only neutralises margins and
        //    line-height; it never sets display). Then always run the
        //    closed-loop optical centring on the heart ink using translate.
        //    translate composes with any TikTok transform/animation, and the
        //    rendered ink is measured so persistent wrapper transforms are
        //    compensated instead of disabling the correction.
        const svg = disc.matches?.('svg')
          ? disc
          : disc.querySelector?.('svg') || control.querySelector?.('svg');
        const skip = new Set();
        if (svg) {
          for (
            let iw = svg.parentElement;
            iw && iw !== disc && iw !== control.parentElement && disc.contains(iw);
            iw = iw.parentElement
          ) {
            markLikeAttr(attrNodes, iw, 'data-sela-like-icon-box');
          }
          if (svg === disc) {
            const vb = svg.viewBox?.baseVal;
            const vba = vb && vb.width > 0 && vb.height > 0 ? vb.width * vb.height : 0;
            for (const sh of svg.querySelectorAll('circle,ellipse,rect,path')) {
              if (vba > 0) {
                try {
                  const bb = sh.getBBox();
                  if (bb.width * bb.height >= vba * 0.55) skip.add(sh);
                } catch {}
              }
            }
          }
          const targetEl =
            svg === disc
              ? [...svg.querySelectorAll('path,polygon,g')].find((n) => !skip.has(n))
              : svg;
          if (targetEl) {
            if (targetEl === svg) markLikeAttr(attrNodes, svg, 'data-sela-like-svg');
            setTracked(entries, targetEl, 'translate', 'none');
            const dr = disc.getBoundingClientRect();
            const ink = paintedInkBox(svg, skip);
            if (ink && ink.width > 0 && ink.height > 0) {
              const wantCx = dr.left + dr.width / 2;
              const wantCy = dr.top + dr.height / 2 + HEART_OPTICAL_Y * ink.height;
              if (targetEl === svg) {
                const sr = svg.getBoundingClientRect();
                const cs = getComputedStyle(svg);
                const lw = parseFloat(cs.width) || 0,
                  lh = parseFloat(cs.height) || 0;
                const sx = lw > 0 && sr.width > 0 ? sr.width / lw : zoomOf(disc) || 1;
                const sy = lh > 0 && sr.height > 0 ? sr.height / lh : zoomOf(disc) || 1;
                const dx = (wantCx - ink.cx) / sx;
                const dy = (wantCy - ink.cy) / sy;
                if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
                  setTracked(entries, svg, 'translate', `${dx.toFixed(2)}px ${dy.toFixed(2)}px`);
                }
              } else {
                const sr = svg.getBoundingClientRect();
                const vb = svg.viewBox?.baseVal;
                const sx = vb && vb.width > 0 && sr.width > 0 ? vb.width / sr.width : 1;
                const sy = vb && vb.height > 0 && sr.height > 0 ? vb.height / sr.height : 1;
                const dx = (wantCx - ink.cx) * sx;
                const dy = (wantCy - ink.cy) * sy;
                if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
                  setTracked(
                    entries,
                    targetEl,
                    'translate',
                    `${dx.toFixed(2)}px ${dy.toFixed(2)}px`,
                  );
                }
              }
            }
          }
        } else {
          const img = disc.querySelector?.('img,canvas') || control.querySelector?.('img,canvas');
          if (img) {
            setTracked(entries, img, 'margin', '0');
            setTracked(entries, img, 'translate', 'none');
            const dr = disc.getBoundingClientRect(),
              ir = img.getBoundingClientRect();
            const ics = getComputedStyle(img);
            const ilw = parseFloat(ics.width) || 0,
              ilh = parseFloat(ics.height) || 0;
            const zImg = zoomOf(disc) || 1;
            const isx = ilw > 0 && ir.width > 0 ? ir.width / ilw : zImg;
            const isy = ilh > 0 && ir.height > 0 ? ir.height / ilh : zImg;
            const dx = (dr.left + dr.width / 2 - (ir.left + ir.width / 2)) / isx;
            const dy =
              (dr.top + dr.height / 2 + HEART_OPTICAL_Y * ir.height - (ir.top + ir.height / 2)) /
              isy;
            if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
              setTracked(entries, img, 'translate', `${dx.toFixed(2)}px ${dy.toFixed(2)}px`);
            }
          }
        }
        likeState.slot = slot;
        likeState.svg = svg || null;
        likeState.skip = skip || new Set();
        watchLikeSlot(slot);
        likeState.sig = likeGeometrySig(disc, slot, capsuleEl, svg);
        likeState.tfSig = likeIconTransformSig(likeState);
        if (likeMutObserver) likeMutObserver.takeRecords();
        if (likeIconAnimating(likeState)) queueSync(32);
      } finally {
        syncingLike = false;
      }
    }
    // getBoundingClientRect is in zoomed pixels; every size we compare or set
    // is in CSS px, so divide by the page's own zoom (CSS zoom or a scaled
    // wrapper) before judging a box. Without this a 61px disc at 250% measures
    // 152.5 and falls outside every 16..120px window in the file.
    function zoomOf(el) {
      if (!el || !el.isConnected) return 1;
      for (
        let n = el, i = 0;
        n && n !== document.documentElement && i < 6;
        n = n.parentElement, i++
      ) {
        const cs = getComputedStyle(n);
        const w = parseFloat(cs.width);
        const r = n.getBoundingClientRect();
        if (w > 0 && r.width > 0) {
          // computed width is the content box for content-box elements; add
          // padding/border so a 236px-wide input is not mistaken for 108% zoom.
          let layoutW = w;
          if (cs.boxSizing !== 'border-box') {
            layoutW +=
              (parseFloat(cs.paddingLeft) || 0) +
              (parseFloat(cs.paddingRight) || 0) +
              (parseFloat(cs.borderLeftWidth) || 0) +
              (parseFloat(cs.borderRightWidth) || 0);
          }
          const z = r.width / Math.max(1, layoutW);
          if (z > 0.1 && z < 10) return z;
        }
      }
      return 1;
    }
    const BOX_PROPS = [
      'width',
      'height',
      'min-width',
      'min-height',
      'max-width',
      'max-height',
      'padding',
      'padding-top',
      'padding-right',
      'padding-bottom',
      'padding-left',
      'margin',
      'margin-top',
      'margin-bottom',
      'margin-left',
      'margin-right',
      'gap',
      'row-gap',
      'column-gap',
      'top',
      'right',
      'bottom',
      'left',
      'border-radius',
      'box-sizing',
      'flex',
      'align-self',
      'display',
      'align-items',
      'justify-content',
      'place-items',
      'place-content',
      'line-height',
      'transform',
      'translate',
      'aspect-ratio',
      'border',
      'background-clip',
    ];
    // A node can enter a record AFTER an earlier record already boxified it (a
    // control that is re-discovered as a child, or the reverse). Snapshotting
    // the live inline style then captures our own declarations as "the page's"
    // and dispose puts them back - which is how a restored disc kept a width of
    // 38px. Remember what we set and never mistake it for the page's.
    const OURS = new WeakMap();
    function noteOurs(node, p, v) {
      const m = OURS.get(node) || {};
      if (v === null || v === undefined) delete m[p];
      else m[p] = v;
      OURS.set(node, m);
    }
    // The snapshot must describe the PAGE's declarations only. Ours are taken
    // off for the duration of the snapshot and put straight back, so a record
    // created after an earlier pass cannot mistake our own width for the page's
    // (that is what left a restored disc at 38px).
    function snapProps(node) {
      const mine = OURS.get(node) || {};
      const saved = [];
      for (const p of Object.keys(mine)) {
        saved.push([p, node.style.getPropertyValue(p), node.style.getPropertyPriority(p)]);
        node.style.removeProperty(p);
      }
      const snap = BOX_PROPS.map((p) => [
        p,
        node.style.getPropertyValue(p),
        node.style.getPropertyPriority(p),
      ]);
      for (const [p, v, pr] of saved) if (v) node.style.setProperty(p, v, pr);
      return snap;
    }
    function restoreProps(node, snap) {
      const mine = OURS.get(node) || {};
      // remove everything we ever wrote, not just today's list: an older pass
      // may have set a property that a later BOX_PROPS no longer names
      for (const p of new Set([...BOX_PROPS, ...Object.keys(mine)])) node.style.removeProperty(p);
      OURS.delete(node);
      for (const [p, v, pr] of snap || []) if (v) node.style.setProperty(p, v, pr);
      if (!node.getAttribute('style')) node.removeAttribute('style');
    }
    // The controls of the composer row, judged by the box of the element that
    // paints the disc (never by the transparent, often stretched button).
    function discoverControls() {
      const controls = [],
        byDisc = new Set();
      const add = (el) => {
        if (!el || el === host || host?.contains(el) || el.contains(editor)) return;
        if (isLikeControl(el) || isLikeControl(el.parentElement)) return;
        const disc = discOf(el);
        // null = nothing square and painted in this control's stack: a bare icon
        // button such as the heart. It has no diameter to share, so it is left
        // exactly as TikTok drew it.
        if (!disc || byDisc.has(disc)) return;
        const dr = disc.getBoundingClientRect();
        const z = zoomOf(disc);
        if (dr.width / z < 16 || dr.width / z > 120 || dr.height / z < 16 || dr.height / z > 120)
          return;
        // no "must already be square" test: a 38x24 slot is precisely the oval
        // this pass exists to square, and rejecting it left the painted wrapper
        // untouched while the transparent button inside turned round.
        byDisc.add(disc);
        controls.push(el);
      };
      if (submitBtn) add(submitBtn);
      if (barEl) {
        for (const el of barEl.querySelectorAll('[data-e2e],button,[role="button"],a,svg')) {
          if (el === submitBtn) continue;
          const cand =
            el.tagName?.toLowerCase() === 'svg'
              ? el.closest('button,[role="button"],a,[data-e2e]') || el.parentElement || el
              : el;
          if (cand === submitBtn || cand === barEl) continue;
          add(cand);
        }
      }
      // Not every control is a <button>: TikTok also ships clickable <span>s
      // and <div>s, and a control we never notice is a control that keeps its
      // native size (Emoji stayed 39px while every button around it was
      // squared). The row itself is the best list available - its children are
      // exactly the slots next to the text field.
      const row = host?.parentElement;
      if (row) for (const el of row.children) add(el);
      return controls;
    }
    function findTarget() {
      const editors = LIVE_SITE && SITE_ID !== 'tiktok' ? LIVE_SITE.editors : EDITORS;
      const submits = LIVE_SITE && SITE_ID !== 'tiktok' ? LIVE_SITE.submits : SUBMITS;
      for (const el of document.querySelectorAll(editors)) {
        if (!visible(el)) continue;
        if (LIVE_SITE && SITE_ID !== 'tiktok') {
          // Scope the send control to this editor's own composer: a page can
          // hold more than one (clip modals, cached chat frames).
          const scope =
            SITE_ID === 'twitch'
              ? el.closest('.chat-input, form')
              : el.closest('yt-live-chat-message-input-renderer');
          // Inside a composer scope, only its own send control counts; never
          // borrow another composer's button from elsewhere on the page.
          const postBtn = scope ? scope.querySelector(submits) : document.querySelector(submits);
          if (!postBtn) continue;
          return { el, postBtn };
        }
        let bar = el.parentElement,
          postBtn = null;
        for (
          let depth = 0;
          bar && bar !== document.body && depth < 4;
          depth++, bar = bar.parentElement
        ) {
          for (const cand of bar.querySelectorAll(SUBMITS)) {
            if (cand !== host && !host?.contains(cand)) {
              postBtn = cand;
              break;
            }
          }
          if (postBtn) break;
          const buttons = Array.from(bar.querySelectorAll('button,[role="button"]')).filter(
            (b) =>
              b !== el &&
              b !== host &&
              !host?.contains(b) &&
              el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING &&
              !/emoji|emot|mention/i.test(
                `${b.getAttribute('aria-label') || ''} ${b.dataset?.e2e || ''}`,
              ),
          );
          if (buttons.length) {
            postBtn = buttons.at(-1);
            break;
          }
        }
        return { el, postBtn };
      }
      return null;
    }
    function detachListeners() {
      editor?.removeEventListener('input', resetUndo);
      editor?.removeEventListener('keydown', onEditorKey);
      submitBtn?.removeEventListener('click', resetUndo);
    }
    function onEditorKey(ev) {
      if (ev.key === 'Enter') setTimeout(resetUndo, 0);
      else if (ev.key === 'Escape') closePicker();
    }
    function onDocKey(ev) {
      if (ev.key === 'Escape') closePicker();
    }
    function onDocPointer(ev) {
      if (!picker || picker.hidden) return;
      const path = ev.composedPath?.() || [];
      if (
        ev.target === host ||
        ev.target === portal ||
        path.includes(host) ||
        path.includes(portal)
      )
        return;
      closePicker();
    }
    function onResize() {
      syncTone();
      positionPicker();
    }
    function attachGlobal() {
      document.addEventListener('pointerdown', onDocPointer, true);
      document.addEventListener('keydown', onDocKey, true);
      addEventListener('resize', onResize);
      addEventListener('scroll', positionPicker, { passive: true, capture: true });
      document.addEventListener('fullscreenchange', onResize);
    }
    function detachGlobal() {
      document.removeEventListener('pointerdown', onDocPointer, true);
      document.removeEventListener('keydown', onDocKey, true);
      removeEventListener('resize', onResize);
      removeEventListener('scroll', positionPicker, true);
      document.removeEventListener('fullscreenchange', onResize);
    }
    function sync() {
      const found = findTarget();
      if (!found) {
        if (host?.isConnected || editor || likeState || likeStyleEl) {
          closePicker();
          detachListeners();
          detachGlobal();
          host?.remove();
          if (portal) {
            portal.remove();
            portal = null;
            portalShadow = null;
            picker = null;
          }
          editor = submitBtn = null;
          if (listenerBar) {
            listenerBar.removeEventListener('focusin', onBarFocus, true);
            listenerBar.removeEventListener('pointerdown', onBarFocus, true);
            listenerBar = null;
          }
          if (barObserver) {
            barObserver.disconnect();
            barObserver = null;
            observedBar = null;
          }
          if (mutObserver) {
            mutObserver.disconnect();
            mutObserver = null;
          }
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = 0;
          }
          if (animWatch) {
            clearInterval(animWatch);
            animWatch = 0;
          }
          restoreLayout();
          restoreLike();
          if (announced) {
            if (SITE_ID === 'tiktok' || !SITE_ID) {
              announced = false;
              post({ type: 'composer', active: false });
            } else if (!composerOffTimer) {
              // Twitch re-renders its composer buttons on focus; a quick
              // remount must not announce composer:false→true and make the
              // panel re-post hostLang. Debounce the off signal.
              composerOffTimer = setTimeout(() => {
                composerOffTimer = 0;
                if (announced && !editor && !submitBtn && !findTarget()) {
                  announced = false;
                  post({ type: 'composer', active: false });
                }
              }, 160);
            }
          }
        }
        return;
      }
      clearTimeout(composerOffTimer);
      composerOffTimer = 0;
      build();
      if (editor !== found.el || submitBtn !== found.postBtn) {
        detachListeners();
        if (editor !== found.el) {
          restoreLayout();
          surfaceCache = null;
          // A replaced editor starts clean: stale undo state would write the
          // previous editor's draft into the new one.
          pendingId = '';
          undoState = null;
          clearTimeout(errTimer);
          if (btn && btn.dataset.state !== 'idle') {
            btn.dataset.state = 'idle';
            renderBadge();
          }
        }
        editor = found.el;
        submitBtn = found.postBtn;
        editor.addEventListener('input', resetUndo);
        // Typing toggles the native Send/Love controls (their 300ms transform
        // transition moves the buttons): resync now and once the transition has
        // finished so the single-line editor reserve tracks the final layout.
        editor.addEventListener('input', () => {
          queueSync(0);
          clearTimeout(editorSettleTimer);
          editorSettleTimer = setTimeout(() => queueSync(0), 380);
        });
        editor.addEventListener('keydown', onEditorKey);
        submitBtn?.addEventListener('click', resetUndo);
      }
      if (LIVE_SITE && SITE_ID !== 'tiktok') {
        placeSiteControl();
        styleSiteControl();
      } else {
        let anchor = submitBtn ? discOf(submitBtn) || submitBtn : null;
        // the chip belongs in the ROW, next to the send control - never inside
        // it. discOf can now return a painted svg that lives inside the button
        // (the 2026 deploy paints the disc with an svg), and inserting the chip
        // there pushed the arrow out of its own button.
        if (anchor && submitBtn && submitBtn.contains(anchor)) anchor = submitBtn;
        if (anchor?.parentElement) {
          if (host.parentElement !== anchor.parentElement || host.nextElementSibling !== anchor) {
            anchor.parentElement.insertBefore(host, anchor);
          }
        } else if (editor.parentElement && host.parentElement !== editor.parentElement) {
          editor.parentElement.append(host);
        }
      }
      syncTone();
      if (picker && !picker.hidden) positionPicker();
      if (!announced) {
        announced = true;
        attachGlobal();
        post({ type: 'composer', active: true });
      }
    }
    // Twitch + YouTube: the translate control lives in the composer's own
    // actions row beside the native buttons. Twitch: right end of
    // .chat-input__buttons-container, just left of the purple Chat pill (32px
    // row, 32px disc, 20px mark). YouTube: inside #picker-buttons (emoji row),
    // last child before the Send button. Native icons stay untouched.
    function siteHost() {
      if (SITE_ID === 'twitch') {
        const row = submitBtn?.closest('.chat-input__buttons-container');
        if (row) return row;
        const pill = editor?.closest('.chat-input');
        return pill ? pill.querySelector('.chat-input__buttons-container') : null;
      }
      if (SITE_ID === 'youtube') {
        const box = editor?.closest('yt-live-chat-message-input-renderer') || document;
        // YouTube ships two composer skins: the older emoji row (#picker-buttons)
        // and the rounded pill with the emoji inside it and the send arrow in
        // its own button. Walk the known rows and take the first one that is
        // actually laid out; if none is, the caller falls back to the send
        // button's parent.
        const hasBox = (el) => {
          if (!el || host?.contains(el) || !visible(el)) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const picker = box.querySelector('#picker-buttons, picker-buttons');
        if (hasBox(picker)) return picker;
        // Current pill skin: the emoji sits inside the pill and the send arrow
        // is its own button, both children of #input-panel. The chip rides at
        // the end of that panel row, just before the send button.
        const sendEl = box.querySelector('#send-button, send-button');
        if (sendEl) {
          for (let row = sendEl.parentElement; row && row !== box; row = row.parentElement) {
            if (row.id === 'input-panel') return row;
          }
          if (hasBox(sendEl.parentElement)) return sendEl.parentElement;
        }
        const panel = box.querySelector('#input-panel, #input-container');
        if (hasBox(panel)) return panel;
        return null;
      }
      return null;
    }
    function placeSiteControl() {
      if (SITE_ID === 'twitch') {
        const row = siteHost();
        const anchor =
          submitBtn?.closest('.chat-input__buttons-container > *') || submitBtn || null;
        if (row && anchor?.parentElement === row) {
          if (host.parentElement !== row || host.nextElementSibling !== anchor) {
            row.insertBefore(host, anchor);
          }
        } else if (row && host.parentElement !== row) {
          row.append(host);
        } else if (editor?.parentElement && host.parentElement !== editor.parentElement) {
          editor.parentElement.append(host);
        }
        return;
      }
      if (SITE_ID === 'youtube') {
        const row = siteHost();
        if (row) {
          // In the composer's picker row (or the pill row) sit just before
          // the send control so the chip lands next to the send arrow; rows
          // without it keep the chip as their last child.
          const anchor = submitBtn?.closest('#send-button, send-button') || submitBtn;
          const before = anchor && anchor.parentElement === row ? anchor : null;
          if (before) {
            if (host.parentElement !== row || host.nextElementSibling !== before) {
              row.insertBefore(host, before);
            }
          } else if (host.parentElement !== row || host.nextElementSibling !== null) {
            row.append(host);
          }
        } else if (submitBtn?.parentElement) {
          if (
            host.parentElement !== submitBtn.parentElement ||
            host.nextElementSibling !== submitBtn
          )
            submitBtn.parentElement.insertBefore(host, submitBtn);
        } else if (editor?.parentElement && host.parentElement !== editor.parentElement) {
          editor.parentElement.append(host);
        }
      }
    }
    function styleSiteControl() {
      if (!btn) return;
      const row = host?.parentElement;
      let size = 32;
      if (row) {
        const r = row.getBoundingClientRect();
        const z = zoomOf(row) || 1;
        // Twitch actions row is 32px high; YouTube picker buttons are 40px and
        // the send button 36px, so match the row but stay inside its height.
        if (r.height > 0) size = Math.max(24, Math.min(40, Math.round(r.height / z)));
      }
      const dark = (() => {
        const html = document.documentElement;
        // Site theme hooks are authoritative when present:
        // Twitch marks <html class="... tw-root--theme-light|dark">,
        // YouTube marks <html dark> for the dark theme.
        if (SITE_ID === 'twitch' && /tw-root--theme-(light|dark)/.test(html.className || ''))
          return /tw-root--theme-dark/.test(html.className);
        if (
          SITE_ID === 'youtube' &&
          (html.hasAttribute('dark') || html.style.colorScheme === 'dark')
        )
          return true;
        const parse = (str) => {
          const m = (str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
          if (!m) return null;
          const alpha = m[4] === undefined ? 1 : Number(m[4]);
          if (alpha < 0.5) return null;
          return (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) / 255;
        };
        const box = editor?.closest('yt-live-chat-message-input-renderer, .chat-input');
        for (const el of [box, document.body, document.documentElement]) {
          if (!el) continue;
          const lum = parse(getComputedStyle(el).backgroundColor);
          if (lum !== null) return lum < 0.55;
        }
        const tc = parse(getComputedStyle(document.body).color);
        return tc === null ? true : tc > 0.55;
      })();
      if (btn.dataset.light !== (dark ? '0' : '1')) {
        btn.dataset.light = dark ? '0' : '1';
        host.dataset.light = dark ? '0' : '1';
      }
      // Ghost glyph matching native secondary buttons; neutral disc on hover.
      const set = (p, v) => {
        if (host.style.getPropertyValue(p) !== v) host.style.setProperty(p, v);
      };
      if (!dark) {
        set('--sela-bg', 'transparent');
        set('--sela-bg-h', 'rgba(22,24,35,.08)');
        set('--sela-bg-a', 'rgba(22,24,35,.12)');
        set('--sela-fg', 'rgba(22,24,35,.88)');
        set('--sela-fg-h', '#0f0f0f');
        set('--sela-undo', '#d91c42');
        set('--sela-undo-h', '#b81536');
        set('--sela-err', '#b26a00');
        set('--sela-err-bd', 'rgba(178,106,0,.45)');
      } else {
        set('--sela-bg', 'transparent');
        set('--sela-bg-h', 'rgba(255,255,255,.12)');
        set('--sela-bg-a', 'rgba(255,255,255,.18)');
        set('--sela-fg', 'rgba(255,255,255,.92)');
        set('--sela-fg-h', '#fff');
        set('--sela-undo', '#ff8098');
        set('--sela-undo-h', '#ff9aae');
        set('--sela-err', '#ffb020');
        set('--sela-err-bd', 'rgba(255,176,32,.5)');
      }
      set('--sela-bd', 'transparent');
      set('--sela-bd-h', 'transparent');
      set('--sela-bw', '0');
      // YouTube: the idle #picker-buttons row holds the reaction (heart) pill
      // with a 12px left margin. The chip appended after it had no margin, so
      // its disc touched the heart disc. Give it the same 12px left lead as the
      // native sibling whenever something visible precedes it in the row.
      if (SITE_ID === 'youtube' && host) {
        const prev = host.previousElementSibling;
        const lead = prev && visible(prev) ? '12px' : '0px';
        set('margin-left', lead);
        set('margin-right', '0px');
      }
      applySelfBox(size, size * 0.62);
    }
    function setHostLang(msg) {
      if (msg.source === 'manual') {
        manualLang = msg.lang || '';
      } else {
        detectedLang = msg.lang || '';
        detectedLabel = msg.label || '';
        // Any non-manual source releases the manual override, including chat.
        manualLang = '';
      }
      if (btn && btn.dataset.state !== 'undo' && btn.dataset.state !== 'busy') renderBadge();
    }
    function receiveComposed(msg) {
      if (!pendingId || msg.id !== pendingId) return;
      pendingId = '';
      if (msg.reason === 'NO_LANG') {
        btn.dataset.state = 'idle';
        renderBadge();
        openPicker();
        return;
      }
      if (!msg.text) {
        btn.dataset.state = 'error';
        kickIcon();
        renderBadge();
        clearTimeout(errTimer);
        errTimer = setTimeout(() => {
          if (btn?.dataset.state === 'error') {
            btn.dataset.state = 'idle';
            renderBadge();
          }
        }, 1500);
        return;
      }
      if (msg.lang && !detectedLang) {
        detectedLang = msg.lang;
        detectedLabel = msg.label || '';
      }
      if (editor?.isConnected) {
        undoState = { original: pendingDraft, translated: msg.text };
        writeDraft(editor, msg.text);
        btn.dataset.state = 'undo';
        kickIcon();
        renderBadge();
      } else if (btn) {
        // Editor vanished mid-request: never leave the button stuck in "busy".
        btn.dataset.state = 'idle';
        undoState = null;
        renderBadge();
      }
    }
    function dispose() {
      clearTimeout(errTimer);
      clearTimeout(pressTimer);
      pressTimer = 0;
      clearTimeout(editorSettleTimer);
      editorSettleTimer = 0;
      clearTimeout(composerOffTimer);
      composerOffTimer = 0;
      clearTimeout(syncTimer);
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = 0;
      }
      if (animWatch) {
        clearInterval(animWatch);
        animWatch = 0;
      }
      detachGlobal();
      if (listenerBar) {
        listenerBar.removeEventListener('focusin', onBarFocus, true);
        listenerBar.removeEventListener('pointerdown', onBarFocus, true);
        listenerBar = null;
      }
      if (barObserver) {
        barObserver.disconnect();
        barObserver = null;
        observedBar = null;
      }
      if (mutObserver) {
        mutObserver.disconnect();
        mutObserver = null;
      }
      if (likeMutObserver) {
        likeMutObserver.disconnect();
        likeMutObserver = null;
        observedLikeSlot = null;
      }
      document.removeEventListener('fullscreenchange', onResize);
      detachListeners();
      host?.remove();
      if (portal) {
        portal.remove();
        portal = null;
        portalShadow = null;
        picker = null;
      }
      restoreLayout();
      restoreLike();
      host = shadow = btn = portal = portalShadow = picker = editor = submitBtn = undoState = null;
      surfaceCache = null;
      announced = false;
      pendingId = '';
      selfD = 0;
      selfBtn = null;
    }
    return { sync, setHostLang, setUiLang, receiveComposed, dispose };
  }
  // YouTube LIVE: chat rows and the message box live in the same-origin
  // /live_chat iframe. The iframe content script reads them and talks to the
  // main frame over a MessageChannel; the main frame owns the only extension
  // port and forwards every message to the panel unchanged.
  if (YT_CHAT_FRAME) {
    const seen = new WeakMap(),
      avatarOf = new WeakMap(),
      recent = new Map();
    let link = null,
      watching = false,
      observer,
      scanTimer,
      tick,
      lastStatus = '';
    const send = (message) => {
      try {
        link?.postMessage(message);
      } catch {}
    };
    const composer = composerLayer(send);
    function stop() {
      watching = false;
      clearTimeout(scanTimer);
      clearInterval(tick);
      observer?.disconnect();
      observer = null;
      composer.dispose();
      seen.clear?.();
      recent.clear();
    }
    function scan() {
      scanTimer = null;
      if (!watching) return;
      composer.sync();
      const rows = Array.from(document.querySelectorAll(YT_ROW));
      const area = rows.some(visible) || !!document.querySelector(YT_CHAT);
      const status = `true:${area}`;
      if (lastStatus !== status) {
        lastStatus = status;
        send({ type: 'room', video: true, chat: area });
      }
      if (!area) return;
      const result = [],
        late = new Map(),
        now = Date.now(),
        clips = new Map();
      let capped = false;
      for (const [k, time] of recent) if (now - time > 2400) recent.delete(k);
      for (const row of rows) {
        const msg = siteRead(row, clips);
        if (!msg) continue;
        const key = msg.author + '\x00' + msg.text;
        const avatar = msg.avatar || '';
        if (seen.get(row) === key) {
          if (avatar && avatar !== avatarOf.get(row)) {
            avatarOf.set(row, avatar);
            late.set(msg.author, avatar);
          }
          continue;
        }
        if (recent.has(key)) continue;
        if (result.length >= 20) {
          capped = true;
          continue;
        }
        seen.set(row, key);
        avatarOf.set(row, avatar);
        recent.set(key, now);
        if (recent.size > 250) recent.delete(recent.keys().next().value);
        result.push(msg);
      }
      if (result.length) send({ type: 'rows', rows: result });
      if (late.size) {
        const items = [...late].map(([author, avatar]) => ({ author, avatar }));
        for (let i = 0; i < items.length; i += 20)
          send({ type: 'avatars', items: items.slice(i, i + 20) });
      }
      if (capped) soon();
    }
    function soon() {
      if (watching && !scanTimer) scanTimer = setTimeout(scan, 120);
    }
    function receive(msg) {
      if (msg?.__sela === 'stop') return stop();
      if (msg?.__sela === 'link') return;
      if (msg?.type === 'composed') return composer.receiveComposed(msg);
      if (msg?.type === 'hostLang') return composer.setHostLang(msg);
      if (msg?.type === 'uiLang') return composer.setUiLang(msg.lang);
      if (msg?.type === 'watch') {
        stop();
        watching = true;
        if (msg.uiLang) composer.setUiLang(msg.uiLang);
        observer = new MutationObserver((changes) => {
          for (const m of changes) {
            const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
            if (
              target?.closest(`${YT_CHAT},${YT_ROW},${YT_EDITORS}`) ||
              Array.from(m.addedNodes).some(
                (n) =>
                  n.nodeType === 1 &&
                  (n.matches(`${YT_CHAT},${YT_ROW},${YT_EDITORS}`) ||
                    n.querySelector(`${YT_CHAT},${YT_ROW},${YT_EDITORS}`)),
              )
            ) {
              soon();
              break;
            }
          }
        });
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          characterData: true,
        });
        let i = 0;
        tick = setInterval(() => {
          if (!watching) return;
          if (++i % 4 === 0) composer.sync();
          if (i % 5 === 0) soon();
        }, 250);
        scan();
      }
    }
    addEventListener('message', (ev) => {
      if (ev.source !== window.parent) return;
      const msg = ev.data;
      if (!msg || msg.__sela !== 'link') return;
      const port = ev.ports?.[0];
      if (!port) {
        // A second hello for an already-linked frame: let the main frame know
        // over the open port rather than re-handshaking.
        if (link) send({ __sela: 'hello' });
        return;
      }
      link = port;
      port.onmessage = (e) => receive(e.data);
      port.start?.();
      send({ __sela: 'hello' });
    });
    // Tell the main frame this frame is ready (it creates the channel).
    try {
      window.parent.postMessage({ __sela: 'frame-ready' }, location.origin);
    } catch {}
  }
  let currentStop;
  chrome.runtime.onConnect.addListener((port) => {
    if (
      port.name !== 'sela' ||
      port.sender?.id !== chrome.runtime.id ||
      port.sender?.tab?.url?.startsWith('http')
    )
      return;
    const seen = new WeakMap(),
      avatarOf = new WeakMap(),
      recent = new Map();
    const captions = captionLayer();
    let path,
      watchSearch = '',
      chat = false,
      ended = false,
      observer,
      scanTimer,
      tick,
      lastStatus = '',
      lastUiLang = 'en',
      lastWatched = false;
    const frameWins = new Set();
    const onFrameReady = (ev) => {
      if (ev.origin !== location.origin) return;
      if (ev.data?.__sela === 'frame-ready') {
        frameWins.add(ev.source);
        if (!frameLink || !frameLinkAlive) {
          if (frameLink) {
            frameLink.close?.();
            frameLink = null;
          }
          connectChatFrame();
        } else if (frameWin === ev.source) {
          frameLink.postMessage({ __sela: 'link' });
        }
      }
    };
    const post = (message) => {
      try {
        port.postMessage(message);
      } catch {
        stop();
      }
    };
    const composer = composerLayer(post);
    // YouTube main frame: connect to the live-chat iframe over a MessageChannel
    // and forward its rows/composer messages to the panel (and the reverse).
    let frameLink = null,
      frameLinkAlive = false,
      frameLinkTimer = 0,
      frameIframe = null,
      frameWin = null,
      needTimer = 0,
      needSentAt = 0;
    function chatIframe() {
      return document.querySelector(
        'ytd-live-chat-frame iframe#chatframe, ytd-live-chat-frame iframe, iframe#chatframe',
      );
    }
    // A late-mounted or reloaded /live_chat iframe has no content script (the
    // one-shot executeScript at attach only covered frames that existed then).
    // Ask the panel to inject again, throttled, while the chat frame is
    // visible but no link is established.
    function watchChatFrame() {
      if (SITE_ID !== 'youtube' || ended || !chat) return;
      clearTimeout(needTimer);
      needTimer = setTimeout(() => {
        needTimer = 0;
        if (ended) return;
        const iframe = chatIframe();
        const win = iframe?.contentWindow;
        if (iframe && win && visible(iframe)) {
          if (frameWin && frameWin !== win) {
            // The iframe element re-created its window: old port is dead.
            frameLink?.close?.();
            frameLink = null;
          }
          if (!frameLink || !frameLinkAlive) {
            // A frame without its content script cannot answer the link
            // handshake. Only a frame that already announced itself
            // (frame-ready, tracked in frameWins) can be linked; otherwise ask
            // the panel to inject the script into the new frame.
            if (frameLink && !frameLinkAlive) {
              frameLink.close?.();
              frameLink = null;
            }
            if (!frameLink && frameWins.has(win)) connectChatFrame();
            if (!frameLink && Date.now() - needSentAt > 1000) {
              needSentAt = Date.now();
              post({ type: 'needFrame' });
            }
          }
        }
        if (!frameLink) watchChatFrame();
      }, 350);
    }
    function connectChatFrame() {
      if (SITE_ID !== 'youtube' || frameLink) return;
      const iframe = chatIframe();
      const win = iframe?.contentWindow;
      if (!win) return;
      const channel = new MessageChannel();
      frameLink = channel.port1;
      frameLinkAlive = false;
      frameIframe = iframe;
      frameWin = win;
      iframe.addEventListener('load', onIframeLoad, { once: true });
      frameLink.onmessage = (ev) => {
        const msg = ev.data;
        if (msg?.__sela === 'hello') {
          frameLinkAlive = true;
          clearTimeout(frameLinkTimer);
          if (path && chat && lastWatched) {
            frameLink.postMessage({ type: 'watch', uiLang: lastUiLang, chat: true });
          }
          return;
        }
        if (msg?.__sela === 'frame-ready') return;
        post(msg);
      };
      // The port is transferred only if the frame script is listening; a
      // frame without the script never says hello.
      clearTimeout(frameLinkTimer);
      frameLinkTimer = setTimeout(() => {
        if (frameLink === channel.port1 && !frameLinkAlive) {
          frameLink.close?.();
          frameLink = null;
          watchChatFrame();
        }
      }, 800);
      win.postMessage({ __sela: 'link' }, location.origin, [channel.port2]);
    }
    function onIframeLoad() {
      // The chat document (re)loaded: its script is gone unless the panel
      // re-injects; drop the stale port and ask for a fresh injection.
      frameLink?.close?.();
      frameLink = null;
      frameLinkAlive = false;
      clearTimeout(frameLinkTimer);
      frameWin = null;
      frameWins.delete(chatIframe()?.contentWindow);
      needSentAt = 0;
      watchChatFrame();
    }
    function stop() {
      if (ended) return;
      ended = true;
      frameLink?.close?.();
      frameLink = null;
      clearTimeout(scanTimer);
      clearTimeout(needTimer);
      clearTimeout(frameLinkTimer);
      needTimer = 0;
      clearInterval(tick);
      observer?.disconnect();
      frameIframe?.removeEventListener('load', onIframeLoad);
      captions.dispose();
      composer.dispose();
      recent.clear();
      removeEventListener('pagehide', leave);
      removeEventListener('popstate', check);
      removeEventListener('message', onFrameReady);
      removeEventListener('resize', captions.move);
      removeEventListener('scroll', captions.move, true);
      document.removeEventListener('fullscreenchange', captions.move);
      if (currentStop === stop) currentStop = null;
      try {
        port.disconnect();
      } catch {}
    }
    function leave() {
      if (!ended) post({ type: 'leave' });
      stop();
    }
    // YouTube live rooms: watch?v=<id> and /live/<id> name the same video, and
    // YouTube canonicalizes the latter to the former, so compare the video id
    // rather than the raw path/search.
    function ytVideoId(loc) {
      const p = loc.pathname || '';
      const fromPath = /^\/live\/([A-Za-z0-9_-]{11})/.exec(p)?.[1];
      if (fromPath) return fromPath;
      if (p === '/watch' || p === '/watch/') {
        const m = /[?&]v=([A-Za-z0-9_-]{11})(?:&|$)/.exec(loc.search || '');
        if (m) return m[1];
      }
      return '';
    }
    function check() {
      if (ended) return false;
      if (SITE_ID === 'youtube') {
        const id = ytVideoId(location);
        if (id && watchSearch) {
          if (id !== watchSearch) {
            leave();
            return false;
          }
          return true;
        }
      }
      if (location.pathname !== path) {
        leave();
        return false;
      }
      return true;
    }
    function scan() {
      scanTimer = null;
      if (!check()) return;
      composer.sync();
      // Iterate every chat row: previously-seen rows are skipped cheaply, and
      // the 20-per-message cap + soon() loop drains new rows without ever
      // dropping the oldest ones when more than 50 rows are present.
      const site = LIVE_SITE || null;
      const rows = chat ? Array.from(document.querySelectorAll(site ? site.row : ROW)) : [];
      let area =
        chat &&
        (rows.some(visible) ||
          Array.from(document.querySelectorAll(site ? site.chat : CHAT)).some(visible));
      if (chat && SITE_ID === 'youtube' && !area) {
        // YouTube renders chat inside ytd-live-chat-frame; an open (visible)
        // frame is enough even before the iframe relay reports rows.
        const frame = document.querySelector('ytd-live-chat-frame iframe, iframe#chatframe');
        area = !!frame && visible(frame);
      }
      const player = !!video();
      const status = `${player}:${area}`;
      if (lastStatus !== status) {
        post({ type: 'room', video: player, chat: area });
        lastStatus = status;
      }
      if (!chat || !area) return;
      // The bridge accepts at most 20 rows per message. Only rows actually
      // emitted are marked seen; the rest wait for the next scan.
      const result = [],
        late = new Map(),
        now = Date.now(),
        clips = new Map();
      let capped = false;
      for (const [k, time] of recent) if (now - time > 2400) recent.delete(k);
      for (const row of rows) {
        const msg = read(row, clips);
        if (!msg) continue;
        const key = msg.author + '\x00' + msg.text;
        const avatar = msg.avatar || '';
        if (seen.get(row) === key) {
          // React lists hydrate pictures a beat after the text mounts. Send a
          // light update once, never a second copy of the comment itself.
          if (avatar && avatar !== avatarOf.get(row)) {
            avatarOf.set(row, avatar);
            late.set(msg.author, avatar);
          }
          continue;
        }
        if (recent.has(key)) continue;
        if (result.length >= 20) {
          // Left unseen so the next scan picks it up; never drop it.
          capped = true;
          continue;
        }
        // Mark seen only for rows actually emitted: a same-text repeat from the
        // same author a moment later lives in a different node and must be
        // re-evaluated once the dedupe window expires.
        seen.set(row, key);
        avatarOf.set(row, avatar);
        recent.set(key, now);
        if (recent.size > 250) recent.delete(recent.keys().next().value);
        result.push(msg);
      }
      if (result.length) post({ type: 'rows', rows: result });
      if (late.size) {
        // The bridge accepts at most 20 entries per message: split late avatar
        // updates into batches instead of letting session.js drop the earliest.
        const items = [...late].map(([author, avatar]) => ({ author, avatar }));
        for (let i = 0; i < items.length; i += 20)
          post({ type: 'avatars', items: items.slice(i, i + 20) });
      }
      if (capped) soon();
    }
    function soon() {
      if (!ended && !scanTimer) scanTimer = setTimeout(scan, 120);
    }
    port.onDisconnect.addListener(stop);
    port.onMessage.addListener((msg) => {
      if (ended) return;
      if (msg.type === 'stop') return stop();
      if (frameLink && ['composed', 'hostLang', 'uiLang', 'style'].includes(msg.type)) {
        frameLink.postMessage(msg);
      }
      if (msg.type === 'watch' && !path) {
        path = msg.path;
        watchSearch = ytVideoId(location);
        if (!check()) return;
        currentStop?.();
        currentStop = stop;
        captions.font(msg.font, 'Sela Lora', '400 700');
        captions.font(msg.thaiFont, 'Sela Thai', '100 900');
        if (msg.uiLang) {
          lastUiLang = msg.uiLang;
          composer.setUiLang(msg.uiLang);
        }
        chat = msg.chat === true;
        lastWatched = true;
        if (SITE_ID === 'youtube' && chat) {
          // The frame script announced itself when it loaded (possibly before
          // this listener existed), so try to link now; onFrameReady handles
          // frames that announce later, watchChatFrame() asks for re-injection
          // when a frame mounts without the script.
          connectChatFrame();
          addEventListener('message', onFrameReady);
          watchChatFrame();
        }
        addEventListener('pagehide', leave);
        addEventListener('popstate', check);
        addEventListener('resize', captions.move);
        addEventListener('scroll', captions.move, { passive: true, capture: true });
        document.addEventListener('fullscreenchange', captions.move);
        if (chat) {
          observer = new MutationObserver((changes) => {
            if (!check()) return;
            for (const m of changes) {
              const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
              const watchSel = LIVE_SITE
                ? `${LIVE_SITE.chat},${LIVE_SITE.row},${LIVE_SITE.editors}`
                : `${CHAT},${ROW},${EDITORS}`;
              if (
                target?.closest(watchSel) ||
                Array.from(m.addedNodes).some(
                  (n) => n.nodeType === 1 && (n.matches(watchSel) || n.querySelector(watchSel)),
                )
              ) {
                soon();
                break;
              }
            }
          });
          observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            characterData: true,
          });
        }
        let i = 0;
        // Captions move every 250ms; the heavier composer syncTone/geometry pass
        // (reflow chain) runs once per second unless a mutation triggered soon().
        tick = setInterval(() => {
          if (check()) {
            captions.move();
            if (++i % 4 === 0) composer.sync();
            if (i % 5 === 0) soon();
          }
        }, 250);
        scan();
      } else if (msg.type === 'caption' && path && check()) captions.show(msg);
      else if (msg.type === 'style' && path && check()) captions.style(msg);
      else if (msg.type === 'hostLang' && path && check()) composer.setHostLang(msg);
      else if (msg.type === 'composed' && path && check()) composer.receiveComposed(msg);
      else if (msg.type === 'uiLang' && path && check()) composer.setUiLang(msg.lang);
    });
  });
})();
