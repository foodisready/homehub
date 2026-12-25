/**
 * Shopping ideas that need nothing from the household (docs/SHOPPING_SMARTS_PLAN.md, "More"), worked out on the phone
 * from what the Shopping page already has, so HomeHub and HomeHub Shopping show them alike (2026-12-23):
 * cheaper at… for the list, the month in a sentence, and before the holidays. No Angular, so Node tests it.
 */
import { t, listJoin } from '../../shared/ui-lang';
import { money, monthName, shiftMonth, type ShopItem } from './shopping-logic';

// ── Cheaper at… ──────────────────────────────────────────────────────────────

/** Less than this in all isn't worth a trip to another shop. */
const CHEAPER_WORTH = 200;

export interface CheaperAt { store: string; cents: number; names: string[] }

/**
 * The shop where what's still to get has cost the household less, going by its price book: for each thing last
 * bought elsewhere, what the cheapest shop's price would have saved on last time's amount. The shop saving the most,
 * when that's $2 or more; null otherwise.
 */
export function cheaperAt(items: readonly ShopItem[]): CheaperAt | null {
  const by = new Map<string, CheaperAt>();
  for (const i of items) {
    const l = i.last, c = i.book?.cheapest;
    if (i.ticked || !l || !c || l.cents <= 0) continue;
    if (c.store.trim().toLowerCase() === (l.store ?? '').trim().toLowerCase()) continue;
    if (c.cents > l.cents * 0.95) continue;
    // By the pound or each, last time's amount; a receipt's line ('line') as one, as Shop mode compares it.
    const amount = l.per !== 'line' && l.lineCents > 0 ? l.lineCents / l.cents : 1;
    const key = c.store.trim().toLowerCase();
    const g = by.get(key) ?? { store: c.store.trim(), cents: 0, names: [] };
    g.cents += Math.round((l.cents - c.cents) * amount);
    g.names.push(i.name);
    by.set(key, g);
  }
  const best = [...by.values()].sort((a, b) => b.cents - a.cents)[0];
  return best && best.cents >= CHEAPER_WORTH ? best : null;
}

/** "About $6 less at H Mart, going by what you’ve paid: eggs, tofu and scallions." */
export function cheaperText(c: CheaperAt): string {
  const names = c.names.length > 4 ? [...c.names.slice(0, 3), t('{n} more', { n: c.names.length - 3 })] : c.names;
  return t('About {amount} less at {store}, going by what you’ve paid: {names}.', { amount: money(Math.round(c.cents / 100) * 100), store: c.store, names: listJoin(names) });
}

// ── The month in a sentence ─────────────────────────────────────────────────

export interface MonthFacts {
  month: string; totalCents: number;
  months: { month: string; totalCents: number; trips: number }[];
  byStore: { store: string | null; cents: number; trips: number }[];
  trips: { kind?: 'groceries' | 'dining' | 'online' }[];
  dining?: { cents: number; trips: number } | null;
  /** Online orders that aren't groceries, by shop (2026-12-24). */
  online?: { store: string; cents: number; orders: number }[] | null;
  thrownOut?: { cents: number; items: number } | null;
}

/** Within this of the month before is "about the same". */
const SAME_SHARE = 0.05;

/**
 * A finished month in a sentence, at the top of Spending: "November: $412 on groceries in 6 trips, $38 less than
 * October. Most at H Mart ($210). $86 eating out. Nothing thrown out." Null for this month, or one with no shopping.
 * thrownOut is said only where Use soon keeps it (HomeHub, not HomeHub Shopping).
 */
export function monthSentence(s: MonthFacts, thisMonth: string, withThrownOut: boolean): string | null {
  if (s.month >= thisMonth) return null;
  const trips = s.trips.filter((x) => (x.kind ?? 'groceries') === 'groceries').length;
  if (!trips || s.totalCents <= 0) return null;
  const parts: string[] = [];
  const spent = trips === 1
    ? t('{month}: {amount} on groceries in 1 trip', { month: monthName(s.month), amount: money(s.totalCents) })
    : t('{month}: {amount} on groceries in {n} trips', { month: monthName(s.month), amount: money(s.totalCents), n: trips });
  const before = s.months.find((m) => m.month === shiftMonth(s.month, -1));
  let first = spent;
  if (before && before.totalCents > 0) {
    const diff = s.totalCents - before.totalCents, name = monthName(before.month);
    if (Math.abs(diff) <= before.totalCents * SAME_SHARE) first = t('{spent}, about the same as {month}', { spent, month: name });
    else if (diff < 0) first = t('{spent}, {amount} less than {month}', { spent, amount: money(-diff), month: name });
    else first = t('{spent}, {amount} more than {month}', { spent, amount: money(diff), month: name });
  }
  parts.push(`${first}.`);
  const top = s.byStore.filter((b) => b.store)[0];
  if (top && s.byStore.filter((b) => b.store).length > 1) parts.push(t('Most at {store} ({amount}).', { store: top.store!, amount: money(top.cents) }));
  if (s.dining?.trips) parts.push(t('{amount} eating out.', { amount: money(s.dining.cents) }));
  const ordered = (s.online ?? []).reduce((a, o) => a + o.cents, 0);
  if (ordered > 0) parts.push(t('{amount} in online orders.', { amount: money(ordered) }));
  if (withThrownOut && s.thrownOut) {
    parts.push(s.thrownOut.items ? t('{amount} thrown out.', { amount: money(s.thrownOut.cents) }) : t('Nothing thrown out.'));
  }
  return parts.join(' ');
}

// ── Before the holidays ─────────────────────────────────────────────────────

export type HolidayId = 'lunar-new-year' | 'thanksgiving' | 'christmas';
export interface Holiday { id: HolidayId; day: string }

/** Lunar New Year (Tết the same day), by year. */
const LUNAR_NEW_YEAR: Record<number, string> = {
  2025: '01-29', 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03',
  2031: '01-23', 2032: '02-11', 2033: '01-31', 2034: '02-19', 2035: '02-08', 2036: '01-28',
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const daysBetween = (a: string, b: string) => Math.round((dayOf(b).getTime() - dayOf(a).getTime()) / 86_400_000);
const addDays = (s: string, n: number) => { const d = dayOf(s); d.setDate(d.getDate() + n); return iso(d); };

/** The holidays in a year, each on its day. */
export function holidays(year: number): Holiday[] {
  const nov1 = new Date(year, 10, 1).getDay();
  const thanks = 1 + ((4 - nov1 + 7) % 7) + 21;
  const out: Holiday[] = [
    { id: 'thanksgiving', day: `${year}-11-${String(thanks).padStart(2, '0')}` },
    { id: 'christmas', day: `${year}-12-25` },
  ];
  if (LUNAR_NEW_YEAR[year]) out.unshift({ id: 'lunar-new-year', day: `${year}-${LUNAR_NEW_YEAR[year]}` });
  return out;
}

/** Said this many days ahead, up to the day before. */
export const HOLIDAY_AHEAD = 10;
/** Last year's shopping for it: this many days up to the day before. */
const HOLIDAY_SHOPPING_DAYS = 14;

/** The holiday coming within 10 days (not today), with last year's: null when none is. */
export function holidayAhead(today: string): { holiday: Holiday; inDays: number; lastYear: Holiday } | null {
  const year = Number(today.slice(0, 4));
  for (const h of [...holidays(year), ...holidays(year + 1)]) {
    const n = daysBetween(today, h.day);
    if (n < 1 || n > HOLIDAY_AHEAD) continue;
    const lastYear = holidays(Number(h.day.slice(0, 4)) - 1).find((x) => x.id === h.id);
    return lastYear ? { holiday: h, inDays: n, lastYear } : null;
  }
  return null;
}

/** The days last year's shopping for a holiday is looked for in, and the months they fall in. */
export function holidayWindow(h: Holiday): { from: string; to: string; months: string[] } {
  const from = addDays(h.day, -HOLIDAY_SHOPPING_DAYS), to = addDays(h.day, -1);
  const months = [...new Set([from.slice(0, 7), to.slice(0, 7)])];
  return { from, to, months };
}

export interface PastTrip { day: string; kind?: 'groceries' | 'dining' | 'online'; items: { name: string; priceCents: number | null }[] }

/** At most this many things are offered. */
const HOLIDAY_MOST = 8;

/**
 * What was bought for a holiday last year and not otherwise: the things in grocery trips in the two weeks before it
 * that weren't bought in the rest of those months (so milk and eggs aren't offered), nor are on the list now. The
 * dearest first, the name as it was first written.
 */
export function holidayBuys(trips: readonly PastTrip[], h: Holiday, onList: readonly string[]): string[] {
  const w = holidayWindow(h);
  const key = (n: string) => n.trim().toLowerCase();
  const inWindow = (d: string) => d >= w.from && d <= w.to;
  const groceries = trips.filter((x) => (x.kind ?? 'groceries') === 'groceries' && w.months.includes(x.day.slice(0, 7)));
  const usual = new Set(groceries.filter((x) => !inWindow(x.day)).flatMap((x) => x.items.map((i) => key(i.name))));
  const listed = new Set(onList.map(key));
  const found = new Map<string, { name: string; cents: number }>();
  for (const x of groceries.filter((g) => inWindow(g.day))) for (const i of x.items) {
    const k = key(i.name);
    if (!k || usual.has(k) || listed.has(k)) continue;
    const f = found.get(k) ?? { name: i.name.trim(), cents: 0 };
    f.cents += i.priceCents ?? 0;
    found.set(k, f);
  }
  return [...found.values()].sort((a, b) => b.cents - a.cents).slice(0, HOLIDAY_MOST).map((f) => f.name);
}

export const HOLIDAY_ICON: Record<HolidayId, string> = { 'lunar-new-year': '🧧', thanksgiving: '🦃', christmas: '🎄' };
export const holidayName = (id: HolidayId): string =>
  id === 'lunar-new-year' ? t('Lunar New Year') : id === 'thanksgiving' ? t('Thanksgiving') : t('Christmas');

/** "Lunar New Year is in 6 days. Last year before it you bought glutinous rice, dried shiitake and mandarins." */
export function holidayText(id: HolidayId, inDays: number, names: readonly string[]): string {
  const when = inDays === 1 ? t('{holiday} is tomorrow.', { holiday: holidayName(id) }) : t('{holiday} is in {n} days.', { holiday: holidayName(id), n: inDays });
  return `${when} ${t('Last year before it you bought {names}.', { names: listJoin(names) })}`;
}
