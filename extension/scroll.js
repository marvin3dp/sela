// Measure both the viewing window and its contents. Hidden dialogs, a changed
// font, a growing list or expanded details can change either without scrolling.
export function watchEdges(view, ...contents) {
  function update() {
    const height = view.clientHeight;
    const end = height ? view.scrollHeight - height : 0;
    // Compare at CSS-pixel precision; don't discard a real 1px overflow.
    const top = Math.round(view.scrollTop);
    view.toggleAttribute('data-fade-top', end > 0 && top > 0);
    // Round both sides to CSS-pixel precision: comparing a rounded top with a
    // fractional end left data-fade-bottom stuck at the bottom when zoomed.
    view.toggleAttribute('data-fade-bottom', Math.round(end) - top > 0);
    if (end <= 0) view.removeAttribute('data-scrolling');
  }
  const observer = new ResizeObserver(update);
  for (const element of [view, ...contents]) observer.observe(element);
  view.addEventListener('scroll', update, { passive: true });
}

// Scroll events also come from live messages, layout changes and the automatic
// follower. Only the user's own input should cause the thumb to appear.
export function autoHide(view) {
  let timer,
    dragging = false;
  const mine = (e) => e.target.closest('.quietRail') === view;
  function hide() {
    clearTimeout(timer);
    dragging = false;
    view.removeAttribute('data-scrolling');
  }
  function reveal() {
    if (!view.clientHeight || view.scrollHeight <= view.clientHeight) return;
    view.setAttribute('data-scrolling', '');
    clearTimeout(timer);
    if (!dragging) timer = setTimeout(hide, 2000);
  }
  view.addEventListener(
    'wheel',
    (e) => {
      if (mine(e) && e.deltaY && !e.ctrlKey) reveal();
    },
    { passive: true },
  );
  view.addEventListener(
    'touchmove',
    (e) => {
      if (mine(e)) reveal();
    },
    { passive: true },
  );
  view.addEventListener('keydown', (e) => {
    if (
      mine(e) &&
      ['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)
    )
      reveal();
  });
  // Let a mouse user find the thumb without a wheel. Hover alone doesn't pin it.
  view.addEventListener(
    'pointermove',
    (e) => {
      if (mine(e) && e.clientX >= view.getBoundingClientRect().right - 16) reveal();
    },
    { passive: true },
  );
  view.addEventListener('pointerdown', (e) => {
    if (
      e.target !== view ||
      e.button !== 0 ||
      e.clientX < view.getBoundingClientRect().left + view.clientLeft + view.clientWidth
    )
      return;
    dragging = true;
    reveal();
  });
  function release() {
    if (dragging) {
      dragging = false;
      reveal();
    }
  }
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('blur', hide);
}
