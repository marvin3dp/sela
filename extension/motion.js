// Shared motion vocabulary for the unpacked extension and the offline demo.
// Every click responds on pointer-down, keeps the SAME icon (unless a control's
// real state changes, such as play/pause or theme), articulates the icon's own
// parts on a continuous damped spring (~0.44s), and is interruptible at any
// frame. All effects stay inside the glyph or a clipped ripple, so no control
// ever changes its layout box.
const selaReduce = matchMedia('(prefers-reduced-motion: reduce)');
const selaTimers = new WeakMap();
const selaKinds = {
  '#ic-cog': 'gear',
  '#ic-history': 'clock',
  '#ic-help': 'wiggle',
  '#ic-close': 'scissor',
  '#ic-cc': 'pop',
  '#ic-arrow': 'nudge',
  '#ic-down': 'chevron',
  '#ic-replay': 'spin',
  '#ic-sound': 'wave',
  '#ic-chat': 'chat',
};
function selaMark(node, attribute, value) {
  if (!node) return;
  if (selaReduce.matches) {
    node.removeAttribute(attribute);
    return;
  }
  const timers = selaTimers.get(node) || {};
  clearTimeout(timers[attribute]);
  node.removeAttribute(attribute);
  void node.getBoundingClientRect(); // restart cleanly even on rapid, repeated clicks (SVG-safe)
  node.setAttribute(attribute, value);
  // A dialog can close (display:none) before animationend fires; 560ms outlives
  // every 420-480ms spring while tidying hidden controls promptly.
  timers[attribute] = setTimeout(() => {
    node.removeAttribute(attribute);
    timers[attribute] = 0;
  }, 560);
  selaTimers.set(node, timers);
}
function selaKind(glyph, svg) {
  const href = glyph?.getAttribute?.('href');
  if (href && selaKinds[href]) return selaKinds[href];
  if (svg?.classList?.contains('bookIcon')) return 'book';
  if (svg?.classList?.contains('expandIcon') || svg?.classList?.contains('shrinkIcon'))
    return 'spin';
  return 'tap';
}
export function pulse(node, kind = 'bump') {
  selaMark(node, 'data-pulse', kind);
}
export function animateIcon(node, kind = 'auto') {
  if (!node) return;
  const svg = node.matches?.('svg')
    ? node
    : [...node.querySelectorAll('.ic')].find((n) => n.getClientRects().length) ||
      node.querySelector('.ic');
  const glyph = svg?.querySelector('use') || (node.matches?.('use') ? node : svg);
  if (!glyph) return;
  selaMark(glyph, 'data-icon', kind === 'auto' ? selaKind(glyph, svg) : kind);
}
// Change the sprite glyph only when a control's actual state changes; a live
// tick must never restart a play/pause animation. Also used by viewer.js.
export function icon(button, which, kind = 'swap') {
  const use = button?.querySelector?.('use');
  if (!use) return;
  const next = '#ic-' + which;
  if (use.getAttribute('href') === next) return;
  use.setAttribute('href', next);
  animateIcon(button, kind);
}
function selaPress(target, x, y) {
  const button = target?.closest?.('button,summary');
  if (!button || button.disabled || selaReduce.matches) return;
  selaMark(button, 'data-tap', '');
  if (Number.isFinite(x)) {
    const rect = button.getBoundingClientRect();
    button.style.setProperty('--tap-x', x - rect.x + 'px');
    button.style.setProperty('--tap-y', y - rect.y + 'px');
  }
  animateIcon(button, 'auto');
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (e.isPrimary) selaPress(e.target, e.clientX, e.clientY);
  },
  true,
);
document.addEventListener(
  'keydown',
  (e) => {
    if (e.repeat || !['Enter', ' '].includes(e.key)) return;
    selaPress(e.target);
  },
  true,
);
document.addEventListener(
  'change',
  (e) => {
    if (selaReduce.matches) return;
    const node = e.target;
    if (node?.matches?.('.source .switch')) animateIcon(node.closest('.source'), 'auto');
    if (node?.matches?.('select')) {
      const chevron = node.parentElement?.querySelector('.ic.tiny');
      if (chevron) animateIcon(chevron, 'chevron');
      const arrow = node.closest('.route')?.querySelector('.arrow');
      if (arrow) animateIcon(arrow, 'nudge');
    }
  },
  true,
);
document.addEventListener(
  'animationend',
  (e) => {
    const node = e.target;
    if (node?.hasAttribute?.('data-icon')) node.removeAttribute('data-icon');
    if (node?.hasAttribute?.('data-pulse')) node.removeAttribute('data-pulse');
    if (node?.matches?.('button[data-tap],summary[data-tap]')) node.removeAttribute('data-tap');
  },
  true,
);
