import { computed, signal } from '@angular/core';
import { isWallHome } from './wall-home';

/**
 * Something on a wall tablet someone is using from a step away: a recipe open, a cooking timer going. While
 * anything holds it, the wall display doesn't go home after two minutes (wall-return.service.ts), dim for the
 * night (wall-frame.component.ts) or lock itself (lock.service.ts): the cook's hands are busy. Locking by hand
 * still works. Each holder names itself, so two recipes open don't release each other.
 *
 * Only on a wall display, and only while someone's been there in the last hour: a recipe left open overnight,
 * or on a phone, doesn't keep a screen unlocked (the security review of 2026-12-11).
 */
const holds = signal<ReadonlySet<string>>(new Set());
/** Untouched this long, a hold no longer counts. */
export const HOLD_MAX_MS = 60 * 60 * 1000;
let lastTouch = Date.now();
let watching = false;

function watchTouches(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const touched = () => { lastTouch = Date.now(); };
  for (const kind of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(kind, touched, { capture: true, passive: true });
}

/** Something holds it, whether or not it still counts (for the wall's night screen, as a signal). */
export const awakeHolders = computed(() => holds().size > 0);

/** Whether a wall tablet is held awake now: something holds it, and someone touched it in the last hour. */
export function awakeHeld(now = Date.now()): boolean {
  return awakeHolders() && isWallHome() && now - lastTouch < HOLD_MAX_MS;
}

export function holdAwake(key: string, on: boolean): void {
  if (on) { watchTouches(); if (!holds().size) lastTouch = Date.now(); }
  if (holds().has(key) === on) return;
  holds.update((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
}
