/**
 * HomeHub Shopping's Kitchen tab (2026-12-26): what's in the kitchen, from the trips saved on this phone. Fresh
 * things (fruit and vegetables, meat and fish, dairy and eggs, bakery) bought in the last two weeks, and what's in
 * the freezer, each marked Used, Freezer, Thrown out or Take out with a tap. Nothing is said aloud and nothing
 * guesses how long a thing keeps: it says when it was bought. HomeHub's own Kitchen tab (family/use-soon.ts) knows
 * how long each thing keeps, reminds on the speakers and suggests dinner; this is the phone's simple version.
 *
 * A mark is kept by the trip's day and the thing's name (sameKey), so it survives Save a copy, which numbers trips
 * again.
 */
import type { Category } from '../features/shopping/shopping-logic';
import type { DemoState, KitchenMark } from './demo-home';
import { sameKey } from './demo-home';

type Guess = (name: string) => Category | null;

const FRESH: ReadonlySet<Category> = new Set(['produce', 'meat', 'dairy', 'bakery']);
/** Fresh things show this long after the trip unless marked. */
export const FRESH_DAYS = 14;
/** Out of the freezer, a thing shows this long. */
export const THAWED_DAYS = 4;
/**
 * Use these first (2026-12-31): by age alone, not by how long each thing keeps (that stays HomeHub's): fresh meat and
 * fish from this many days ago, anything else fresh from FIRST_DAYS, and what came out of the freezer from FIRST_THAWED.
 */
export const FIRST_MEAT_DAYS = 3;
export const FIRST_DAYS = 6;
export const FIRST_THAWED = 2;
/** In the freezer this long, then it's taken as gone. */
export const FROZEN_DAYS = 180;

export interface KitchenThing {
  /** The marks this row stands for: the same thing bought on several trips is one row. */
  keys: string[];
  name: string;
  aisle: Category;
  /** The latest trip's day, or the day it came out of (or went into) the freezer. */
  day: string;
  count: number;
  /** Out of the freezer (in the kitchen list). */
  thawed: boolean;
  /** Old enough to use first (FIRST_*), in the kitchen list. */
  first?: boolean;
}

export interface KitchenView { kitchen: KitchenThing[]; freezer: KitchenThing[] }

const DAY_MS = 86_400_000;
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);
export const markKey = (day: string, name: string): string => `${day}|${sameKey(name)}`;

/** What's in the kitchen and the freezer today. */
export function kitchenView(s: DemoState, today: string, guess: Guess): KitchenView {
  const marks = new Map((s.kitchen ?? []).map((m) => [m.key, m]));
  const kitchen = new Map<string, KitchenThing>(), freezer = new Map<string, KitchenThing>();
  const put = (into: Map<string, KitchenThing>, key: string, name: string, aisle: Category, day: string, thawed: boolean) => {
    const k = `${sameKey(name)}|${thawed}`, had = into.get(k);
    if (!had) { into.set(k, { keys: [key], name, aisle, day, count: 1, thawed }); return; }
    if (had.keys.includes(key)) return;
    had.keys.push(key); had.count++;
    if (day > had.day) { had.day = day; had.name = name; }
  };
  for (const trip of s.trips) {
    if (trip.kind !== 'groceries') continue;
    for (const item of trip.items) {
      const aisle = item.category ?? guess(item.name) ?? 'other';
      if (!FRESH.has(aisle) && aisle !== 'frozen') continue;
      const key = markKey(trip.day, item.name), mark = marks.get(key);
      if (mark?.done === 'used' || mark?.done === 'wasted') continue;
      if (mark?.done === 'frozen' || (!mark && aisle === 'frozen')) {
        const since = mark?.at ?? trip.day;
        if (daysBetween(since, today) <= FROZEN_DAYS) put(freezer, key, item.name, aisle, since, false);
      } else if (mark?.done === 'out') {
        if (daysBetween(mark.at, today) <= THAWED_DAYS) put(kitchen, key, item.name, aisle, mark.at, true);
      } else if (daysBetween(trip.day, today) <= FRESH_DAYS && trip.day <= today) {
        put(kitchen, key, item.name, aisle, trip.day, false);
      }
    }
  }
  const newest = (a: KitchenThing, b: KitchenThing) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name);
  // The oldest of the same thing decides: a row's day is its newest trip, so look at every trip it stands for.
  for (const k of kitchen.values()) {
    const age = Math.max(...k.keys.map((key) => daysBetween(marks.get(key)?.at && k.thawed ? marks.get(key)!.at : key.split('|')[0], today)));
    k.first = k.thawed ? age >= FIRST_THAWED : age >= (k.aisle === 'meat' ? FIRST_MEAT_DAYS : FIRST_DAYS);
  }
  return { kitchen: [...kitchen.values()].sort(newest), freezer: [...freezer.values()].sort(newest) };
}

export interface MarkChange { key: string; done: KitchenMark['done'] | null; at?: string }

/** What these keys are marked now (done null for none): what Undo puts back. */
export function marksOf(s: DemoState, keys: readonly string[]): MarkChange[] {
  const had = new Map((s.kitchen ?? []).map((m) => [m.key, m]));
  return keys.map((key) => { const m = had.get(key); return m ? { key, done: m.done, at: m.at } : { key, done: null }; });
}

/** Sets (or, with done null, clears) the marks for these keys: on `at` when given (Undo), else today. */
export function setMarks(s: DemoState, marks: readonly MarkChange[], today: string): DemoState {
  const keep = new Map((s.kitchen ?? []).map((m) => [m.key, m]));
  for (const m of marks) {
    if (typeof m.key !== 'string' || !m.key.includes('|')) continue;
    if (m.done === null) keep.delete(m.key);
    else if (['used', 'frozen', 'wasted', 'out'].includes(m.done)) {
      const at = typeof m.at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.at) ? m.at : today;
      keep.set(m.key, { key: m.key, done: m.done, at });
    }
  }
  // Marks for trips long gone are dropped, so the state doesn't grow for ever.
  const known = new Set(s.trips.flatMap((t) => t.items.map((i) => markKey(t.day, i.name))));
  return { ...s, kitchen: [...keep.values()].filter((m) => known.has(m.key)) };
}

/** Thrown out in a month: what those lines cost, from their trips. Null when the Kitchen tab has never been used. */
export function thrownOutIn(s: DemoState, month: string): { cents: number; items: number } | null {
  if (!s.kitchen?.length) return null;
  const wasted = new Set(s.kitchen.filter((m) => m.done === 'wasted' && m.at.startsWith(month)).map((m) => m.key));
  let cents = 0, items = 0;
  for (const t of s.trips) for (const i of t.items) {
    const k = markKey(t.day, i.name);
    if (!wasted.has(k)) continue;
    wasted.delete(k);
    items++; cents += i.priceCents ?? 0;
  }
  return { cents, items };
}
