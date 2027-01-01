// Offline player only. The playhead and settings belong to the same panel
// used by the extension. No duplicated script or parallel animation timer.
(() => {
  const byId = (id) => document.getElementById(id);
  const t = (key, vars) => {
    if (globalThis.SelaI18n) return globalThis.SelaI18n.t(key, vars);
    if (!vars) return key;
    return String(key).replace(/\{(\w+)\}/g, (m, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m,
    );
  };
  const control = (action, value) =>
    document.dispatchEvent(new CustomEvent('sela:control', { detail: { action, value } }));
  const stage = byId('stage'),
    time = byId('timeline'),
    play = byId('playerPause');
  const sub = byId('subtitle'),
    wrap = byId('subWrap'),
    controls = stage.querySelector('.transport');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let idle = false,
    state = null,
    scene = null,
    displayedTime = -1;
  function enlarge(value) {
    stage.classList.toggle('expanded', value);
    byId('expand').title = t(value ? 'Perkecil pemutar' : 'Perbesar pemutar');
    byId('expand').setAttribute('aria-label', byId('expand').title);
    layout();
    animateIcon(byId('expand'), 'spin');
  }
  byId('installGuide').onclick = () => byId('helpButton').click();
  byId('restartDemo').onclick = byId('replay').onclick = (e) => {
    animateIcon(e.currentTarget, 'spin');
    control('restart');
  };
  byId('ccButton').onclick = () => control('overlay');
  byId('styleButton').onclick = () => byId('settingsButton').click();
  byId('expand').onclick = () => enlarge(!stage.classList.contains('expanded'));
  play.onclick = () => control(idle ? 'restart' : 'play');
  time.oninput = () => {
    const seek = Number(time.value);
    if (idle) control('restart');
    control('seek', seek);
  };
  const commentInput = byId('demoCommentInput'),
    translateBtn = byId('demoTranslateBtn'),
    sendBtn = byId('demoSendBtn');
  let commentUndo = null,
    applyingDraft = false;
  function syncTranslateUI() {
    const isUndo = Boolean(commentUndo);
    translateBtn.dataset.state = isUndo ? 'undo' : 'idle';
    translateBtn.title = t(
      isUndo
        ? 'Kembalikan draf komentar asli (Jepang)'
        : 'Terjemahkan komentar ke bahasa host (Jepang)',
    );
    translateBtn.setAttribute('aria-label', translateBtn.title);
  }
  function sendComment() {
    const text = commentInput.value.trim();
    if (!text) {
      commentInput.focus();
      return;
    }
    const detail =
      commentUndo && commentUndo.translated === text
        ? { text, idText: commentUndo.idText, enText: commentUndo.enText }
        : (() => {
            const pair = translateDraftDemo(text);
            return { text, idText: pair?.idText || text, enText: pair?.enText || text };
          })();
    commentUndo = null;
    applyingDraft = true;
    commentInput.value = '';
    applyingDraft = false;
    syncTranslateUI();
    control('comment', detail);
  }
  commentInput.addEventListener('input', () => {
    if (applyingDraft) return;
    commentUndo = null;
    syncTranslateUI();
  });
  commentInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendComment();
    }
  });
  translateBtn.onclick = () => {
    if (commentUndo) {
      applyingDraft = true;
      commentInput.value = commentUndo.original;
      applyingDraft = false;
      commentUndo = null;
      syncTranslateUI();
      commentInput.focus();
      return;
    }
    const raw = commentInput.value.trim();
    if (!raw) {
      commentInput.focus();
      return;
    }
    const out = translateDraftDemo(raw);
    if (!out) return;
    commentUndo = { original: raw, translated: out.text, idText: out.idText, enText: out.enText };
    applyingDraft = true;
    commentInput.value = out.text;
    applyingDraft = false;
    syncTranslateUI();
  };
  sendBtn.onclick = sendComment;
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && stage.classList.contains('expanded')) enlarge(false);
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault();
      play.click();
    }
  });
  // Comment pictures now come from the panel's own code path (demo.js), so the
  // standalone page and the extension panel render exactly the same avatars.
  function layout() {
    if (!state) return;
    const { caption, lang, position, motion, size, pace, period, overlay } = state;
    sub.hidden = idle || !overlay || !caption;
    if (sub.hidden) {
      scene = null;
      sub.replaceChildren();
      return;
    }
    const height = stage.clientHeight,
      width = wrap.clientWidth;
    // Unlike a real player, the demo's transport is always visible. Reserve
    // its height, including when the layout switches to the narrow view.
    const clearance = height - controls.offsetTop + 5;
    const normal = SelaCaptions.offset(height, position);
    const margin = position === 'low' ? 0 : position === 'high' ? height * 0.117 : height * 0.045;
    wrap.style.bottom = Math.round(Math.max(normal, clearance + margin)) + 'px';
    scene = SelaCaptions.prepare(
      sub,
      { text: caption, lang, motion, size, pace },
      { width, height, duration: period },
    );
    scene.paint(state.at);
  }
  new ResizeObserver(layout).observe(stage);
  document.fonts.load('650 26px "Sela Lora"').then(layout, () => {});
  reduceMotion.addEventListener('change', layout);
  document.addEventListener('sela:demo', (e) => {
    const d = e.detail,
      prev = state;
    state = d;
    idle = d.mode === 'idle';
    if (prev?.mode !== d.mode) {
      byId('finished').hidden = !idle;
      byId('restartDemo').disabled = idle;
      time.max = d.length;
      byId('duration').textContent = seconds(d.length);
    }
    const tick = Math.floor(d.time / 100);
    if (displayedTime !== tick) {
      displayedTime = tick;
      byId('now').textContent = seconds(d.time);
      time.value = d.time;
      time.style.setProperty('--progress', `${(100 * d.time) / d.length}%`);
      time.setAttribute(
        'aria-valuetext',
        t('{a} dari {b}', { a: seconds(d.time), b: seconds(d.length) }),
      );
    }
    if (
      !prev ||
      prev.caption !== d.caption ||
      prev.lang !== d.lang ||
      prev.motion !== d.motion ||
      prev.size !== d.size ||
      prev.pace !== d.pace ||
      prev.position !== d.position ||
      prev.overlay !== d.overlay
    ) {
      byId('previewCodes').textContent = 'JA → ' + d.lang.toUpperCase();
      byId('ccButton').setAttribute('aria-pressed', String(d.overlay));
      byId('motionName').textContent = t(
        { word: 'Per kata', letter: 'Per huruf', instant: 'Langsung' }[d.motion],
      );
      layout();
    } else if (scene) scene.paint(d.at);
    if (
      prev?.playing !== d.playing ||
      prev?.mode !== d.mode ||
      prev?.time === d.length ||
      d.time === d.length
    ) {
      stage.classList.toggle('playing', d.playing);
      const ended = idle || d.time >= d.length;
      play.title = t(d.playing ? 'Jeda' : ended ? 'Putar ulang' : 'Putar');
      play.setAttribute('aria-label', play.title);
      icon(play, d.playing ? 'pause' : ended ? 'replay' : 'play');
    }
  });
})();
