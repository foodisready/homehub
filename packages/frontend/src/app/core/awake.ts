import { computed, signal } from '@angular/core';

/**
 * Something on screen someone is using from a step away: a recipe open, a cooking timer going. While anything
 * holds it, a wall tablet doesn't go home after two minutes (wall-return.service.ts), dim for the night
 * (wall-frame.component.ts) or lock itself (lock.service.ts): the cook's hands are busy. Locking by hand still
 * works. Each holder names itself, so two recipes open don't release each other.
 */
const holds = signal<ReadonlySet<string>>(new Set());

export const awakeHeld = computed(() => holds().size > 0);

export function holdAwake(key: string, on: boolean): void {
  if (holds().has(key) === on) return;
  holds.update((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
}
