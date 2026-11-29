/**
 * Whether a phone's on-screen keyboard is up: a box to type in has the cursor, and the window has
 * shrunk for the keyboard. Kept as `keyboard-up` on <html>, which hides the bottom tab bar (styles.css).
 *
 * The cursor alone isn't enough: after a reply, Chat keeps the cursor in its box for the next message,
 * and closing the keyboard with the phone's back gesture leaves it there, so the tab bar stayed hidden
 * (2026-11-28). Android Chrome shrinks the window for the keyboard (interactive-widget in index.html);
 * Safari shrinks only the visible part; both are measured.
 */
const TYPING = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="color"], [type="file"])';
// A keyboard takes far more than this; a browser's address bar sliding away takes less.
const KEYBOARD_PX = 150;

export function watchKeyboard(): void {
  const vv = window.visualViewport;
  // The tallest the window has been at each width (so turning the phone starts again).
  const tallest = new Map<number, number>();
  const update = () => {
    const height = vv && Math.abs(vv.scale - 1) < 0.01 ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
    const width = window.innerWidth;
    tallest.set(width, Math.max(tallest.get(width) ?? 0, height));
    const typing = !!document.activeElement?.matches(TYPING);
    // With no way to tell the window's height for sure, a box with the cursor is taken as the keyboard up.
    const shrunk = vv ? tallest.get(width)! - height > KEYBOARD_PX : true;
    document.documentElement.classList.toggle('keyboard-up', typing && shrunk);
  };
  const later = () => requestAnimationFrame(update);
  window.addEventListener('resize', update);
  vv?.addEventListener('resize', update);
  document.addEventListener('focusin', later);
  document.addEventListener('focusout', later);
  update();
}
