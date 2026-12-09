/**
 * Running low: what the household buys at a steady pace, and is about due to buy again
 * (docs/SHOPPING_SMARTS_PLAN.md). "Rice: every ~3 weeks, 22 days ago."
 *
 * A product's rhythm is the middle gap between the days it was bought, from the last year, with three buys or
 * more. Only a steady one is suggested: gaps between 0.4 and 2.2 times the rhythm. It's due from 85% of the
 * rhythm, and stops being suggested at three times it (they may have stopped buying it). Never anything on the
 * list or in the cart, snoozed ("Not yet"), or turned off ("Don't suggest"). HomeHub only says these when asked.
 */
import { getDb } from '../db';
import { emitShopping } from '../socket';
import { dayKey } from './checkin';
import { findProduct, getProduct, type Product } from './products';
import { listItems, ShoppingError } from './shopping';

export interface Rhythm {
  /** The middle gap between buys, in days. */
  every: number;
  /** Days since it was last bought. */
  since: number;
  lastDay: string;
  /** Gaps regular enough to suggest it. */
  steady: boolean;
  /** since / every: 1 is right on time. */
  ratio: number;
}
export interface Due { productId: number; name: string; every: number; since: number; ratio: number; product: Product }

export const RESTOCK = { minBuys: 3, dueAt: 0.85, dropAt: 3, show: 6, yearDays: 366, homeAt: 1 };

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);
const median = (v: number[]) => { const s = [...v].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The rhythm of buying from the days it was bought (any order, repeats ignored), or null with too few. */
export function rhythmOf(days: string[], today = dayKey(new Date())): Rhythm | null {
  const d = [...new Set(days)].filter((x) => x <= today).sort();
  if (d.length < RESTOCK.minBuys) return null;
  const gaps = d.slice(1).map((x, i) => daysBetween(d[i], x)).filter((g) => g > 0);
  if (gaps.length < RESTOCK.minBuys - 1) return null;
  const every = Math.max(1, Math.round(median(gaps)));
  // Steady: gaps between 0.4 and 2.2 times the rhythm. All of them with only a few; three in four with more,
  // so one long trip away doesn't stop it.
  const near = gaps.filter((g) => g >= every * 0.4 && g <= every * 2.2).length;
  const steady = near >= (gaps.length <= 4 ? gaps.length : Math.ceil(gaps.length * 0.75));
  const lastDay = d[d.length - 1];
  const since = daysBetween(lastDay, today);
  return { every, since, lastDay, steady, ratio: since / every };
}

/** Each product's buying days from the last year, the whole household's. */
function buyingDays(today: string): Map<number, string[]> {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - RESTOCK.yearDays * DAY_MS));
  const rows = getDb().prepare(`SELECT DISTINCT i.product_id AS id, t.day FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.product_id IS NOT NULL AND (i.price_cents IS NULL OR i.price_cents > 0) AND t.day >= ?`).all(since) as { id: number; day: string }[];
  const by = new Map<number, string[]>();
  for (const r of rows) by.set(r.id, [...(by.get(r.id) ?? []), r.day]);
  return by;
}

/** What's on the list or in the cart now, as products. */
function onList(): Set<number> {
  const ids = new Set<number>();
  for (const i of listItems()) { const p = findProduct(i.name); if (p) ids.add(p.id); }
  return ids;
}

/** What looks due, most overdue first; at most `limit`. */
export function dueProducts(today = dayKey(new Date()), limit = RESTOCK.show): Due[] {
  const listed = onList();
  const due: Due[] = [];
  for (const [id, days] of buyingDays(today)) {
    if (listed.has(id)) continue;
    const r = rhythmOf(days, today);
    if (!r || !r.steady || r.ratio < RESTOCK.dueAt || r.ratio >= RESTOCK.dropAt) continue;
    const p = getProduct(id);
    if (!p || p.remind === 'never' || (p.snoozeUntil && p.snoozeUntil > today)) continue;
    due.push({ productId: id, name: p.name, every: r.every, since: r.since, ratio: r.ratio, product: p });
  }
  return due.sort((a, b) => b.ratio - a.ratio || a.name.localeCompare(b.name)).slice(0, limit);
}

/**
 * For the Dashboard: only what's at or past its usual gap (the Shopping page also shows what's nearly due), so the
 * Home screen nudges only when it's time.
 */
export function runningOut(today = dayKey(new Date())): Due[] {
  return dueProducts(today).filter((d) => d.ratio >= RESTOCK.homeAt);
}

/** A product's rhythm, for the item sheet; null with too few buys. */
export function productRhythm(id: number, today = dayKey(new Date())): Rhythm | null {
  return rhythmOf(buyingDays(today).get(id) ?? [], today);
}

/** "Not yet": not suggested again for half its rhythm (at least two days). */
export function snooze(id: number, today = dayKey(new Date())): string {
  const p = getProduct(id);
  if (!p) throw new ShoppingError('That item isn’t known.');
  const r = productRhythm(id, today);
  const until = dayKey(new Date(Date.parse(`${today}T12:00:00`) + Math.max(2, Math.round((r?.every ?? 4) / 2)) * DAY_MS));
  getDb().prepare('UPDATE shopping_products SET snooze_until = ? WHERE id = ?').run(until, id);
  emitShopping();
  return until;
}

/** "Don't suggest" ('never'), or suggest again ('yes'). The household's choice, kept as it is. */
export function setRemind(id: number, remind: 'yes' | 'never'): void {
  if (remind !== 'yes' && remind !== 'never') throw new ShoppingError('remind is yes or never.');
  if (!getDb().prepare('UPDATE shopping_products SET remind = ?, snooze_until = NULL WHERE id = ?').run(remind, id).changes) {
    throw new ShoppingError('That item isn’t known.');
  }
  emitShopping();
}

/** A product's name in the language asked, when it's known in it. */
export function nameIn(p: Product, lang: string): string {
  const own = lang === 'yue' ? p.yue : lang === 'zh' ? p.zh : lang === 'vi' ? p.vi : null;
  return own ?? p.name;
}

export interface Recent { name: string; productId: number; day: string; store: string | null; since: number }

/**
 * "Already got it?": of these names just added to the list, those bought so recently that it may be a mistake.
 * Recently: within half its usual rhythm, or half its fridge life for fresh food, else three days. A note, never
 * a block: they're added all the same.
 */
export function boughtRecently(names: string[], today = dayKey(new Date())): Recent[] {
  const out: Recent[] = [];
  const seen = new Set<number>();
  for (const name of names) {
    const p = findProduct(name);
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const last = getDb().prepare(`SELECT t.day, t.store FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
      WHERE i.product_id = ? AND (i.price_cents IS NULL OR i.price_cents > 0) AND t.day <= ? ORDER BY t.day DESC, t.id DESC LIMIT 1`)
      .get(p.id, today) as { day: string; store: string | null } | undefined;
    if (!last) continue;
    const since = daysBetween(last.day, today);
    const r = productRhythm(p.id, today);
    const within = r?.steady ? Math.max(1, Math.floor(r.every / 2)) : p.keepsDays ? Math.max(1, Math.floor(p.keepsDays / 2)) : 3;
    if (since <= within) out.push({ name, productId: p.id, day: last.day, store: last.store, since });
  }
  return out;
}
