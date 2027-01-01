import { icon, pulse } from './motion.js';
const tr = (key, vars) => (globalThis.SelaI18n ? globalThis.SelaI18n.t(key, vars) : key);

// Following and reading are different intents. Only a deliberate press of the
// pause button locks the feed. Returning to the end after scrolling resumes it.
export function createFollower(feed, list, toggle, jump) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let mode = 'follow',
    unread = 0,
    frame = 0,
    prior = 0,
    written = 0,
    immediate = false;
  let layoutPending = false,
    previousEnd = 0,
    inputUntil = 0;
  const bottom = () => Math.max(0, feed.scrollHeight - feed.clientHeight);
  const auto = toggle.querySelector('span');
  function render() {
    const following = mode === 'follow';
    feed.dataset.follow = mode;
    toggle.setAttribute('aria-pressed', String(!following));
    const label = unread
      ? unread === 1
        ? '1 komentar baru'
        : tr('{n} komentar baru', { n: unread > 99 ? '99+' : unread })
      : mode === 'paused'
        ? tr('Lanjut')
        : tr('Terbaru');
    toggle.title = tr(following ? 'Jeda gulir otomatis' : 'Lanjutkan gulir otomatis');
    toggle.setAttribute('aria-label', following ? toggle.title : `${label} · ${toggle.title}`);
    const glyph = following ? 'pause' : mode === 'paused' && !unread ? 'play' : 'down';
    icon(toggle, glyph, 'flip');
    auto.hidden = !following;
    jump.hidden = following;
    jump.textContent = following ? '' : label;
  }
  function cancel() {
    cancelAnimationFrame(frame);
    frame = prior = 0;
    immediate = false;
  }
  function tick(now) {
    frame = 0;
    if (mode !== 'follow' || !feed.clientHeight) {
      prior = 0;
      return;
    }
    const end = bottom(),
      gap = end - feed.scrollTop;
    if (!immediate && movingUp(feed.scrollTop, end)) {
      written = feed.scrollTop;
      set('reading');
      return;
    }
    const dt = prior ? Math.max(1, now - prior) : 16;
    // One easing loop with a moving target, not many queued smooth scrolls.
    // Snap over a backlog. Only the feed scrolls, never the enclosing page.
    const snap =
      immediate || reduce.matches || gap < 1.5 || gap > Math.max(410, feed.clientHeight * 1.75);
    // Clamp all the way, not one pixel short: even a sliver triggers an edge fade.
    const next = feed.scrollTop + Math.max(1, gap * (1 - Math.exp(-dt / 43)));
    feed.scrollTop = snap || end - next < 1.5 ? feed.scrollHeight : next;
    written = feed.scrollTop;
    previousEnd = end;
    layoutPending = false;
    immediate = false;
    if (end - written > 1) {
      prior = now;
      frame = requestAnimationFrame(tick);
    } else prior = 0;
  }
  function refresh(snap = false) {
    if (mode !== 'follow') return;
    layoutPending = true;
    if (snap) immediate = true;
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function set(next) {
    cancel();
    mode = next;
    inputUntil = 0;
    if (mode === 'follow') {
      unread = 0;
      refresh(true);
    }
    render();
  }
  function added(count) {
    if (mode === 'follow') refresh();
    else if (count > 0) {
      unread += count;
      render();
      pulse(jump, 'bump');
    }
  }
  // Trimming old rows can clamp scrollTop, followed by a taller host in the
  // very same frame. A smaller y alone is not evidence of manual scrolling.
  // Honor real up-scrolls even mid-reflow; otherwise an unchanged range also
  // allows direct scrollbar drags and assistive scrolling without a wheel.
  function rememberInput() {
    inputUntil = performance.now() + 280;
  }
  function movingUp(y, end) {
    return (
      y < written - 1 &&
      end - y > 5 &&
      (performance.now() < inputUntil || (!layoutPending && end === previousEnd))
    );
  }
  feed.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY < 0 && feed.scrollTop > 0) rememberInput();
    },
    { passive: true },
  );
  feed.addEventListener('touchmove', rememberInput, { passive: true });
  feed.addEventListener(
    'pointermove',
    (e) => {
      if (e.buttons) rememberInput();
    },
    { passive: true },
  );
  feed.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.code === 'Space' && e.shiftKey))
      rememberInput();
  });
  feed.addEventListener(
    'scroll',
    () => {
      const y = feed.scrollTop,
        end = bottom();
      if (mode === 'follow' && movingUp(y, end)) set('reading');
      else if (mode === 'reading' && end - y <= 5) set('follow');
      else if (mode === 'follow' && end - y > 1 && !frame) refresh();
      // A scroll range can contract without changing the layout box (e.g.
      // the last item's visual overflow). Track clamps at the edge as well.
      if (end - y <= 1) previousEnd = end;
      written = y;
    },
    { passive: true },
  );
  toggle.addEventListener('click', () => set(mode === 'follow' ? 'paused' : 'follow'));
  // A taller host card shrinks the viewport; late translations or fonts alter
  // the list. Both must keep the newest message visible when pinned.
  const observer = new ResizeObserver(() => refresh());
  observer.observe(feed);
  observer.observe(list);
  render();
  return {
    added,
    refresh,
    relabel: render,
    reset() {
      written = 0;
      set('follow');
    },
  };
}
