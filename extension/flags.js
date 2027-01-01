// Tiny vector marks are reliable on platforms that do not render flag emoji.
const flagShapes = {
  ja: '<circle cx="12" cy="8" r="4.8" fill="#d2163b"/>',
  id: '<path fill="#ea2638" d="M0 0h24v8H0z"/>',
  en: '<path fill="#233989" d="M0 0h24v16H0z"/><path d="m0 0 24 16M0 16 24 0" stroke="white" stroke-width="3.4"/><path d="m0 0 24 16M0 16 24 0" stroke="#ce2344" stroke-width="1.3"/><path d="M12 0v16M0 8h24" stroke="white" stroke-width="5.5"/><path d="M12 0v16M0 8h24" stroke="#ce2344" stroke-width="3.2"/>',
  ko: '<circle cx="12" cy="8" r="4.1" fill="#d83746"/><path d="M8 7 Q9 11 12 8 T16 9A4 4 0 0 1 8 7Z" fill="#17437f"/><path d="M4 6l2-3M18 3l2 3M4 10l2 3M18 13l2-3" stroke-width="1.5" stroke="#202020"/>',
  zh: '<path fill="#de292a" d="M0 0h24v16H0z"/><path fill="#FFDE00" d="m5 1 .9 2.7H9L6.6 5.4 7.4 8 5 6.4 2.6 8 3.4 5.4 1 3.7h3.1zM10 2h1v1h-1zM12 4h1v1h-1zM12 7h1v1h-1zM10 9h1v1h-1z"/>',
  fr: '<path fill="#1d409d" d="M0 0h8v16H0z"/><path fill="#e33e43" d="M16 0h8v16h-8z"/>',
  de: '<path fill="#222" d="M0 0h24v5.34H0z"/><path fill="#e03441" d="M0 5.34h24v5.34H0z"/><path fill="#ffcf22" d="M0 10.68h24v5.34H0z"/>',
  th: '<path fill="#c93247" d="M0 0h24v2.7H0zM0 13.3h24V16H0z"/><path fill="#273972" d="M0 5.3h24v5.4H0z"/>',
  vi: '<path fill="#da251d" d="M0 0h24v16H0z"/><path fill="#ff0" d="m12 3 1.15 3.5h3.65l-2.95 2.15 1.13 3.5L12 10l-2.98 2.15 1.13-3.5L7.2 6.5h3.65z"/>',
};
export function flag(node, code) {
  node.setAttribute('aria-hidden', 'true');
  if (code === 'auto') node.innerHTML = '<svg class="ic"><use href="#ic-globe"/></svg>';
  else if (Object.hasOwn(flagShapes, code))
    node.innerHTML = `<svg viewBox="0 0 24 16" preserveAspectRatio="none"><rect width="24" height="16" fill="white"/>${flagShapes[code]}</svg>`;
  else {
    const u = document.createElement('u');
    u.textContent = code;
    node.replaceChildren(u);
  }
}
