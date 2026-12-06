/**
 * Zooming into one snapshot, as in a phone's photo viewer: the picture is scaled by `s` from its
 * top-left corner and moved by (x, y) px, and always covers the frame (w × h) it's shown in.
 */
export interface ShotView { s: number; x: number; y: number }

export const NO_ZOOM: ShotView = { s: 1, x: 0, y: 0 };
export const MAX_SHOT_ZOOM = 5;
/** A double tap zooms this far, where it was tapped. */
export const TAP_ZOOM = 2.5;

/** Keeps the picture covering the frame; back to normal at (nearly) 1×. */
export function clampView(v: ShotView, w: number, h: number): ShotView {
  const s = Math.min(MAX_SHOT_ZOOM, Math.max(1, v.s));
  if (s <= 1) return NO_ZOOM;
  return { s, x: Math.min(0, Math.max(w * (1 - s), v.x)), y: Math.min(0, Math.max(h * (1 - s), v.y)) };
}

/** Zooms to `scale`, keeping the point (px, py) of the frame over the same part of the picture. */
export function zoomAt(v: ShotView, scale: number, px: number, py: number, w: number, h: number): ShotView {
  const s = Math.min(MAX_SHOT_ZOOM, Math.max(1, scale));
  return clampView({ s, x: px - ((px - v.x) / v.s) * s, y: py - ((py - v.y) / v.s) * s }, w, h);
}

/** Moves a zoomed picture with a finger. */
export function panBy(v: ShotView, dx: number, dy: number, w: number, h: number): ShotView {
  return clampView({ s: v.s, x: v.x + dx, y: v.y + dy }, w, h);
}

/** Where a pinch ends: just above 1× is taken as back to normal. */
export function settled(v: ShotView, w: number, h: number): ShotView {
  return v.s < 1.1 ? NO_ZOOM : clampView(v, w, h);
}

export function cssOf(v: ShotView): string {
  return v.s === 1 ? '' : `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
}
