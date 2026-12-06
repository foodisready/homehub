/**
 * Pinch to zoom the page's content, not the whole screen. The browser's own pinch-zoom magnifies
 * everything, so the bottom tab bar slid half off the screen and pages were cut off at the side
 * (2026-12-06). It's turned off (index.html's viewport, and Safari's gesture events below), and two
 * fingers on the content set CSS `zoom` on it instead: the words get bigger and wrap to the screen,
 * the top bar and tab bar stay as they are. Pinched back in, it's normal again. Each device keeps its
 * own size.
 *
 * Places with their own pinch (the floor map, a room's tiles, a camera) are marked `data-own-pinch`
 * and left to it.
 */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 1.75;
const KEY = 'hh.contentZoom';

/** The zoom for fingers now `d` apart that started `d0` apart at `z0`: stepped by 5%, near 100% snaps to it. */
export function pinchedZoom(z0: number, d0: number, d: number, max = MAX_ZOOM): number {
  if (!(d0 > 0) || !(d > 0)) return z0;
  const z = Math.min(max, Math.max(MIN_ZOOM, z0 * (d / d0)));
  const stepped = Math.round(z * 20) / 20;
  return z < 1.05 ? 1 : stepped;
}

/** The scroll that keeps the point `at` px down the screen in place as the zoom goes from `from` to `to`. */
export function scrollFor(scrollY: number, at: number, from: number, to: number): number {
  return Math.max(0, ((scrollY + at) * to) / from - at);
}

export function storedZoom(): number {
  try {
    const z = Number(localStorage.getItem(KEY));
    return z >= MIN_ZOOM && z <= MAX_ZOOM ? z : 1;
  } catch { return 1; }
}

/**
 * Watches for pinches on `el` (the page content) and zooms it. `onZoom` hears each change, while the
 * fingers are down too (`live`), to show how big it is.
 */
export function watchContentZoom(el: HTMLElement, onZoom: (z: number, live: boolean) => void): void {
  let zoom = storedZoom();
  const apply = (z: number) => { el.style.setProperty('zoom', z === 1 ? '' : String(z)); };
  apply(zoom);

  // Safari ignores the viewport's "no zooming" for a pinch; these events are its pinch, only ever two fingers.
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  let pinch: { d0: number; z0: number } | null = null;
  let frame = 0;
  let want = zoom;
  const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t: TouchList) => (t[0].clientY + t[1].clientY) / 2;

  el.addEventListener('touchstart', (e) => {
    const target = e.target as Element | null;
    if (el.classList.contains('no-zoom')) return;
    if (e.touches.length !== 2 || target?.closest('[data-own-pinch]')) { if (e.touches.length > 2) pinch = null; return; }
    pinch = { d0: spread(e.touches), z0: zoom };
  }, { passive: true });

  el.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    want = pinchedZoom(pinch.z0, pinch.d0, spread(e.touches));
    const at = mid(e.touches);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (want === zoom) return;
      const y = scrollFor(window.scrollY, at, zoom, want);
      zoom = want;
      apply(zoom);
      window.scrollTo(window.scrollX, y);
      onZoom(zoom, true);
    });
  }, { passive: true });

  const end = (e: TouchEvent) => {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    try { localStorage.setItem(KEY, String(zoom)); } catch { /* this visit only */ }
    onZoom(zoom, false);
  };
  el.addEventListener('touchend', end, { passive: true });
  el.addEventListener('touchcancel', end, { passive: true });
}
