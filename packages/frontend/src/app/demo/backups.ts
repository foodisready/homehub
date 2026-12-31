/**
 * HomeHub Shopping's backups on the phone (2026-12-31): a copy of everything (the list, trips, Kitchen marks,
 * aisles) made once a week, the first time it's opened 7 days or more after the last, and before Open a saved copy,
 * Start over or Bring back replaces it. Only the last 3 are kept: the 4th replaces the 1st. They're kept where the
 * list is (demo-store.ts), so they protect against mistakes, not a lost phone or a cleared browser: Save a copy
 * does that.
 */
import type { DemoState } from './demo-home';

export interface Backup { at: string; state: DemoState }

export const BACKUPS_KEPT = 3;
export const BACKUP_EVERY_DAYS = 7;
const DAY_MS = 86_400_000;

/** Something of the visitor's own, not just the sample. */
export const hasOwn = (s: DemoState) => s.items.length > 0 || s.trips.some((t) => !t.sample);

/**
 * The backups with one of `s` added, newest first, or null when none is needed: nothing of the visitor's own (an
 * emptied list must never push the good copies out), the same as the newest, or, for the weekly one, less than a
 * week since the newest.
 */
export function withBackup(list: readonly Backup[], s: DemoState, now: Date, weekly: boolean): Backup[] | null {
  if (!hasOwn(s)) return null;
  const last = list[0];
  if (last && JSON.stringify(last.state) === JSON.stringify(s)) return null;
  if (weekly && last && now.getTime() - Date.parse(last.at) < BACKUP_EVERY_DAYS * DAY_MS) return null;
  return [{ at: now.toISOString(), state: JSON.parse(JSON.stringify(s)) as DemoState }, ...list].slice(0, BACKUPS_KEPT);
}

/** What a backup holds, for its row: things on the list and the visitor's own trips. */
export function backupCounts(b: Backup): { items: number; trips: number } {
  return { items: b.state.items.length, trips: b.state.trips.filter((t) => !t.sample).length };
}

/** Stored backups as read back: anything that isn't one is left out. */
export function validBackups(v: unknown): Backup[] {
  if (!Array.isArray(v)) return [];
  return v.filter((b): b is Backup => !!b && typeof b.at === 'string' && !!b.state && Array.isArray(b.state.items) && Array.isArray(b.state.trips))
    .slice(0, BACKUPS_KEPT);
}
