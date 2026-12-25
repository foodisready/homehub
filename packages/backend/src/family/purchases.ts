/**
 * What was bought: questions about the trips the household saved (receipts, and trips typed in with what came
 * off the list), asked by voice or in Chat (docs/USER_GUIDE.md "What you bought").
 *
 * "Did I get garlic in November?" (2026-12-10, which Chat couldn't answer), "when did we last buy rice?", "how
 * often do we buy milk?", "how much did we spend at H Mart this month?", "what did we buy at Costco last time?",
 * "where did we get the tofu?", "has milk gone up?", "is $4.50 a good price for eggs?"; 十一月有冇買蒜頭？,
 * 上個月喺H Mart使咗幾多錢？, 鸡蛋贵了吗？, "tháng này tiêu bao nhiêu?". Each answer comes from the saved trips
 * only, says what it looked at, and says so when it can't tell (a trip saved with only its total).
 *
 * Rules read the usual ways of asking; with Claude, any other way goes to it, and it asks HomeHub here through
 * the shopping tool's "history" (family/shopping.ts). Nothing here leaves the HomeHub.
 */
import { getDb } from '../db';
import { say } from '../messages/say';
import { fold } from '../nlp/fold';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { dayKey } from './checkin';
import { langOf } from './page';
import { findProduct, unitOf, type Product, type Unit } from './products';
import { daysAgo, itemName, money, priceSummary, when as dayCell, type PriceTable } from './prices';
import { CATEGORIES, cleanName, splitItems, type Category, type ShoppingAnswer } from './shopping';
import { PURCHASE_QS, type PurchaseQ } from './purchase-questions';

// ── Periods ─────────────────────────────────────────────────────

export type PeriodKind = 'ever' | 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month'
  | 'this_year' | 'last_year' | 'month' | 'days' | 'day' | 'range';
/** Days from and to, both included (YYYY-MM-DD); from null: since the first trip. */
export interface Period { kind: PeriodKind; from: string | null; to: string }

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const addDays = (day: string, n: number) => daysAgo(day, -n);
const lastOfMonth = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
const dayCount = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86_400_000);

export function period(kind: PeriodKind, today: string, opts: { month?: number; year?: number; n?: number; day?: string; from?: string; to?: string } = {}): Period {
  const [y, m] = today.split('-').map(Number);
  const monday = addDays(today, -((new Date(`${today}T12:00:00`).getDay() + 6) % 7));
  switch (kind) {
    case 'ever': return { kind, from: null, to: today };
    case 'today': return { kind, from: today, to: today };
    case 'yesterday': { const d = addDays(today, -1); return { kind, from: d, to: d }; }
    case 'this_week': return { kind, from: monday, to: today };
    case 'last_week': return { kind, from: addDays(monday, -7), to: addDays(monday, -1) };
    case 'this_month': return { kind, from: `${y}-${pad(m)}-01`, to: today };
    case 'last_month': { const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1]; return { kind, from: `${py}-${pad(pm)}-01`, to: lastOfMonth(py, pm) }; }
    case 'this_year': return { kind, from: `${y}-01-01`, to: today };
    case 'last_year': return { kind, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case 'month': {
      const mo = opts.month!;
      // "November" is the last one: this year's, unless it's still to come.
      const yr = opts.year ?? (mo <= m ? y : y - 1);
      return { kind, from: `${yr}-${pad(mo)}-01`, to: lastOfMonth(yr, mo) < today ? lastOfMonth(yr, mo) : today };
    }
    case 'days': return { kind, from: addDays(today, -(opts.n! - 1)), to: today };
    case 'day': return { kind, from: opts.day!, to: opts.day! };
    case 'range': return { kind, from: opts.from ?? null, to: opts.to ?? today };
  }
}

function dateWords(day: string, lang: Lang): string {
  const [, mo, d] = day.split('-').map(Number);
  return say('purchases.date', lang, { monthName: MONTH_NAMES[mo - 1], month: mo, day: d });
}

/** "in November", 上個月, "tuần này": a period as said. */
export function periodWords(p: Period, lang: Lang, today: string): string {
  switch (p.kind) {
    case 'month': {
      const [yr, mo] = p.from!.split('-').map(Number);
      const recent = p.from! > daysAgo(today, 365);
      return recent ? say('purchases.period.month', lang, { monthName: MONTH_NAMES[mo - 1], month: mo })
        : say('purchases.period.month_year', lang, { monthName: MONTH_NAMES[mo - 1], month: mo, year: yr });
    }
    case 'days': return say('purchases.period.days', lang, { n: dayCount(p.from!, p.to) + 1 });
    case 'day': return dayWhen(p.from!, lang, today);
    case 'range': return p.from
      ? say('purchases.period.range', lang, { from: dateWords(p.from, lang), to: dateWords(p.to, lang) })
      : say('purchases.period.ever', lang);
    default: return say(`purchases.period.${p.kind}`, lang);
  }
}

/** "today", "on Saturday", "on November 3": shopping.when.* */
function dayWhen(day: string, lang: Lang, today: string): string {
  if (day === today) return say('shopping.when.today', lang);
  if (day === addDays(today, -1)) return say('shopping.when.yesterday', lang);
  const [y, mo, d] = day.split('-').map(Number);
  if (day > addDays(today, -7)) {
    const weekday = say((['setup.day.sunday', 'setup.day.monday', 'setup.day.tuesday', 'setup.day.wednesday', 'setup.day.thursday', 'setup.day.friday', 'setup.day.saturday'] as const)[new Date(y, mo - 1, d).getDay()], lang);
    return say('shopping.when.weekday', lang, { weekday });
  }
  return say('shopping.when.date', lang, { monthName: MONTH_NAMES[mo - 1], month: mo, day: d });
}

// ── What was saved ──────────────────────────────────────────────

interface Line { name: string; priceCents: number | null; quantity: number | null; unit: Unit | null; category: Category | null; productId: number | null }
interface SavedTrip { id: number; day: string; store: string | null; totalCents: number; taxCents: number | null; items: Line[]; dining: boolean; tipCents: number | null;
  /** An online order that isn't groceries (Amazon, Temu): asked about by its shop or its things, not in groceries' spending. */
  online: boolean }

function tripsIn(p: Period): SavedTrip[] {
  const db = getDb();
  const rows = db.prepare('SELECT id, day, store, total_cents, tax_cents, kind, tip_cents FROM shopping_trips WHERE day >= ? AND day <= ? ORDER BY day, id')
    .all(p.from ?? '0000-00-00', p.to) as { id: number; day: string; store: string | null; total_cents: number; tax_cents: number | null; kind: string | null; tip_cents: number | null }[];
  if (!rows.length) return [];
  const items = db.prepare(`SELECT trip_id, name, price_cents, quantity, unit, category, product_id FROM shopping_trip_items
    WHERE trip_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`).all(...rows.map((r) => r.id)) as
    { trip_id: number; name: string; price_cents: number | null; quantity: number | null; unit: string | null; category: string | null; product_id: number | null }[];
  return rows.map((r) => ({
    id: r.id, day: r.day, store: r.store, totalCents: r.total_cents, taxCents: r.tax_cents, dining: r.kind === 'dining', online: r.kind === 'online', tipCents: r.tip_cents,
    items: items.filter((i) => i.trip_id === r.id).map((i) => ({
      name: i.name, priceCents: i.price_cents, quantity: i.quantity, unit: unitOf(i.unit),
      category: CATEGORIES.includes(i.category as Category) ? (i.category as Category) : null, productId: i.product_id,
    })),
  }));
}

const storeKey = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** A shop the household has been to, as it was saved, from what was said ("hmart", "Costco", "kroger's"). */
export function knownStore(said: string): string | null {
  const key = storeKey(said.replace(/[’']s$/i, ''));
  if (key.length < 2) return null;
  const stores = getDb().prepare('SELECT store, MAX(day) AS last FROM shopping_trips WHERE store IS NOT NULL GROUP BY store ORDER BY last DESC')
    .all() as { store: string }[];
  const exact = stores.find((s) => storeKey(s.store) === key);
  if (exact) return exact.store;
  const near = stores.find((s) => { const k = storeKey(s.store); return (key.length >= 3 && k.includes(key)) || (k.length >= 3 && key.includes(k)); });
  return near?.store ?? null;
}
const atStore = (t: SavedTrip, store: string | null | undefined) => !store || (t.store !== null && storeKey(t.store) === storeKey(store));

// ── Asking ──────────────────────────────────────────────────────

export { PURCHASE_QS, type PurchaseQ };

export interface PurchaseAsk {
  q: PurchaseQ;
  lang: Lang;
  /** The thing, as said. */
  item?: string;
  /** Several things, as said ("beets and limes"): each answered in turn. */
  items?: string[];
  /** A shop, as said. */
  store?: string;
  category?: Category;
  /** null: the question's own default (so far, or this month for spending). */
  period: Period | null;
  /** For good_price: the price asked about, in cents. */
  priceCents?: number;
}

/** At most this many things in one question. */
const MOST_ITEMS = 6;

const DEFAULT_PERIOD: Partial<Record<PurchaseQ, PeriodKind>> = { top_items: 'this_month', dearest: 'this_month', top_stores: 'this_month', biggest: 'this_month', tax: 'this_month' };

const times = (n: number, lang: Lang) => n === 1 ? say('purchases.times.once', lang) : n === 2 ? say('purchases.times.twice', lang) : say('purchases.times.many', lang, { n });
const trips = (n: number, lang: Lang) => n === 1 ? say('purchases.trips.one', lang) : say('purchases.trips.many', lang, { n });
const $ = (cents: number, lang: Lang) => money(cents, 'item', lang);
const sep = (lang: Lang) => (lang === 'yue' || lang === 'zh' ? '' : ' ');
const answer = (parts: string[], lang: Lang): ShoppingAnswer => ({ response: parts.filter(Boolean).join(sep(lang)), actions: [], lang });

function line(day: string, store: string | null, cents: number | null, lang: Lang, today: string): string {
  const when = dayWhen(day, lang, today);
  if (cents === null) return store ? say('purchases.line_noprice', lang, { when, store }) : when;
  return store ? say('purchases.line', lang, { when, store, price: $(cents, lang) }) : say('purchases.line_nostore', lang, { when, price: $(cents, lang) });
}

/** Each trip the product was bought on, with what it came to there. */
function hitsOf(all: SavedTrip[], productId: number | null, store?: string | null) {
  if (productId === null) return [];
  return all.filter((t) => atStore(t, store)).flatMap((t) => {
    const mine = t.items.filter((i) => i.productId === productId);
    if (!mine.length) return [];
    const priced = mine.filter((i) => i.priceCents !== null);
    const pounds = mine.every((i) => i.unit && ['lb', 'kg', 'oz'].includes(i.unit) && i.quantity)
      ? mine.reduce((s, i) => s + i.quantity! * (i.unit === 'kg' ? 2.20462 : i.unit === 'oz' ? 1 / 16 : 1), 0) : null;
    return [{ day: t.day, store: t.store, cents: priced.length ? priced.reduce((s, i) => s + i.priceCents!, 0) : null, pounds }];
  });
}

const CATEGORY_IDS = {
  produce: 'purchases.category.produce', meat: 'purchases.category.meat', dairy: 'purchases.category.dairy', bakery: 'purchases.category.bakery',
  pantry: 'purchases.category.pantry', frozen: 'purchases.category.frozen', snacks: 'purchases.category.snacks',
  household: 'purchases.category.household', personal: 'purchases.category.personal', other: 'purchases.category.other',
} as const satisfies Record<Category, string>;

/** The answer, from the saved trips. */
export function runPurchaseAsk(ask: PurchaseAsk, today = dayKey(new Date())): ShoppingAnswer {
  // "Beets and limes": each, one after the other (2026-12-10, when only the beets were answered).
  if (ask.items && ask.items.length > 1) {
    const together = ask.q === 'bought' || ask.q === 'cost' ? boughtTogether({ ...ask, items: ask.items.slice(0, MOST_ITEMS) }, today) : null;
    if (together) return together;
    const each = ask.items.slice(0, MOST_ITEMS).map((item) => runPurchaseAsk({ ...ask, item, items: undefined }, today).response);
    // The same answer for each, such as "There are no shopping trips saved last month", is said once.
    return answer([...new Set(each)], ask.lang);
  }
  productCache.clear();
  const { lang } = ask;
  const p = ask.period ?? period(DEFAULT_PERIOD[ask.q] ?? ((ask.q === 'spent' && !ask.item && !ask.store && !ask.category) || ask.q === 'dining' ? 'this_month' : 'ever'), today);
  const when = periodWords(p, lang, today);
  const product: Product | null = ask.item ? findProduct(ask.item) : null;
  // In English, the word they used ("eggs", not the receipt's "egg"); in the others, its name in that language.
  const said = ask.item && /^[A-Z][a-z]/.test(ask.item) ? ask.item[0].toLowerCase() + ask.item.slice(1) : ask.item;
  const item = said ? (lang === 'en' ? said : itemName(product, said, lang)) : '';
  const store = ask.store ? knownStore(ask.store) ?? ask.store : null;
  const nameOf = (l: Line) => { const pr = l.productId !== null ? productById(l.productId) : null; return pr ? itemName(pr, l.name, lang) : l.name; };

  switch (ask.q) {
    case 'bought': case 'cost': case 'amount': case 'spent': case 'last': case 'often': case 'where': {
      if (ask.q === 'spent' && !ask.item) break;
      // What was bought: groceries' items (a meal out keeps none).
      const all = tripsIn(ask.q === 'last' || ask.q === 'often' || ask.q === 'where' ? period('ever', today) : p).filter((t) => !t.dining && atStore(t, store));
      const hits = hitsOf(all, product?.id ?? null);
      if (!hits.length) return notFound(all, item, p, lang, today, ask.q === 'last' || ask.q === 'often' || ask.q === 'where');
      const last = hits[hits.length - 1];
      if (ask.q === 'last') {
        const ago = dayCount(last.day, today);
        return answer([say('purchases.last', lang, { item, line: line(last.day, last.store, last.cents, lang, today) }),
          ago > 7 ? say('purchases.days_ago', lang, { n: ago }) : ''], lang);
      }
      if (ask.q === 'often') {
        if (hits.length < 3) return answer([say('purchases.often_few', lang, { item, lines: hits.map((h) => line(h.day, h.store, h.cents, lang, today)) })], lang);
        const n = Math.max(1, Math.round(dayCount(hits[0].day, last.day) / (hits.length - 1)));
        return answer([say('purchases.often', lang, { item, n, times: times(hits.length, lang), since: dateWords(hits[0].day, lang) })], lang);
      }
      if (ask.q === 'where') {
        const byStore = new Map<string, { store: string; n: number; last: string }>();
        for (const h of hits) if (h.store) {
          const k = storeKey(h.store);
          const s = byStore.get(k) ?? { store: h.store, n: 0, last: h.day };
          s.n++; s.last = h.day; byStore.set(k, s);
        }
        if (!byStore.size) return answer([say('purchases.last', lang, { item, line: line(last.day, last.store, last.cents, lang, today) })], lang);
        const stores = [...byStore.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last))
          .map((s) => say('purchases.store_times', lang, { store: s.store, times: times(s.n, lang) }));
        return answer([say('purchases.where', lang, { item, stores })], lang);
      }
      const priced = hits.filter((h) => h.cents !== null);
      if (ask.q === 'spent' || (ask.q === 'cost' && hits.length > 4)) {
        if (priced.length) {
          return answer([say('purchases.spent_item', lang, { price: $(priced.reduce((s, h) => s + h.cents!, 0), lang), item, period: when, times: times(hits.length, lang) })], lang);
        }
      }
      if (ask.q === 'amount' && hits.every((h) => h.pounds !== null)) {
        const amount = String(Math.round(hits.reduce((s, h) => s + h.pounds!, 0) * 10) / 10);
        return answer([say('purchases.amount_weight', lang, { amount, item, period: when, times: times(hits.length, lang) })], lang);
      }
      if (hits.length <= 4) return answer([say('purchases.bought', lang, { item, lines: hits.map((h) => line(h.day, h.store, h.cents, lang, today)) })], lang);
      return answer([say('purchases.bought_many', lang, { item, times: times(hits.length, lang), period: when, last: line(last.day, last.store, last.cents, lang, today) })], lang);
    }
    case 'trip': {
      const all = tripsIn(ask.period ?? period('ever', today)).filter((t) => (store ? atStore(t, store) : !t.dining && !t.online));
      if (!all.length) return store ? noStore(store, ask.period ? p : null, lang, today) : answer([say('purchases.no_trips', lang, { period: when })], lang);
      // A day: each trip that day; otherwise the last one.
      const shown = ask.period?.kind === 'day' || ask.period?.kind === 'today' || ask.period?.kind === 'yesterday' ? all.slice(-3) : all.slice(-1);
      return answer(shown.map((t) => tripWords(t, lang, today, nameOf)), lang);
    }
    case 'last_visit': {
      if (!store) break;
      const all = tripsIn(period('ever', today)).filter((t) => atStore(t, store));
      if (!all.length) return noStore(store, null, lang, today);
      const t = all[all.length - 1];
      return answer([say('purchases.last_visit', lang, { store: t.store ?? store, when: dayWhen(t.day, lang, today), price: $(t.totalCents, lang) })], lang);
    }
    case 'trend': case 'good_price': {
      const s = product ? priceSummary(product.id) : null;
      if (!s) return answer([say('shopping.price_none', lang, { item })], lang);
      const m = (c: number) => money(c, s.basis, lang);
      const usual = s.usual ? (s.usual.low === s.usual.high ? m(s.usual.median) : say('purchases.range', lang, { low: m(s.usual.low), high: m(s.usual.high) })) : null;
      if (ask.q === 'trend') {
        if (!s.usual) return answer([say('purchases.trend_few', lang, { item, lines: s.recent.slice(-4).map((r) => line(r.day, null, null, lang, today) + ' ' + m(r.value)) })], lang);
        const r = s.last.value / s.usual.median - 1;
        const id = r > 0.1 ? 'purchases.trend_up' : r < -0.1 ? 'purchases.trend_down' : 'purchases.trend_same';
        return answer([say(id, lang, { item, last: m(s.last.value), when: dayWhen(s.last.day, lang, today), usual: usual! })], lang);
      }
      const asked = ask.priceCents ?? 0;
      if (!s.usual) return answer([say('purchases.good_last', lang, { last: m(s.last.value), item, when: dayWhen(s.last.day, lang, today) })], lang);
      const price = m(asked);
      if (asked < s.usual.low) return answer([say('purchases.good_low', lang, { price, item, usual: usual! })], lang);
      if (asked <= s.usual.high) return answer([say('purchases.good_usual', lang, { price, item, usual: usual! })], lang);
      const best = s.stores[0];
      return answer([say('purchases.good_high', lang, { price, item, usual: usual! }),
        s.stores.length > 1 && best.median < asked ? say('purchases.good_cheapest', lang, { store: best.store, price: m(best.median) }) : ''], lang);
    }
  }

  // Eating out: restaurants' bills, apart from groceries.
  if (ask.q === 'dining') {
    const meals = tripsIn(p).filter((t) => t.dining && atStore(t, store));
    if (!meals.length) return answer([say('purchases.dining_none', lang, { period: when })], lang);
    const tips = meals.reduce((s, t) => s + (t.tipCents ?? 0), 0);
    // Where: the one meal's restaurant and day, or each restaurant, the most spent first ("which restaurant?", 2026-12-14).
    const places = new Map<string, { store: string; n: number; cents: number; last: string }>();
    for (const t of meals) if (t.store) {
      const k = storeKey(t.store);
      const pl = places.get(k) ?? { store: t.store, n: 0, cents: 0, last: t.day };
      pl.n++; pl.cents += t.totalCents; if (t.day > pl.last) pl.last = t.day; places.set(k, pl);
    }
    const ranked = [...places.values()].sort((a, b) => b.cents - a.cents);
    const shown = ranked.slice(0, DINING_PLACES);
    const where = meals.length === 1 && meals[0].store
      ? say('purchases.dining_one_at', lang, { store: meals[0].store, when: dayWhen(meals[0].day, lang, today) })
      : shown.length ? say('purchases.dining_at', lang, { places: shown.map((pl) => pl.n === 1
        ? say('purchases.dining_place', lang, { store: pl.store, price: $(pl.cents, lang) })
        : say('purchases.dining_place_times', lang, { store: pl.store, times: times(pl.n, lang), price: $(pl.cents, lang) })) }) : '';
    const total = say('purchases.dining', lang, { price: $(meals.reduce((s, t) => s + t.totalCents, 0), lang), period: when, times: times(meals.length, lang) });
    const tipped = tips > 0 ? say('purchases.dining_tip', lang, { price: $(tips, lang) }) : '';
    const said = answer([total, where, ranked.length > shown.length ? say('purchases.dining_more', lang, { n: ranked.length - shown.length }) : '', tipped], lang);
    if (meals.length < 2) return said;
    const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    if (ranked.length < 2) {
      // Two meals or more at one restaurant: a table in Chat, each meal, the latest first (2026-12-19).
      const byDay = [...meals].sort((a, b) => b.day.localeCompare(a.day));
      const table: PriceTable = {
        title: total,
        columns: [say('shopping.table.when', lang), say('purchases.table.restaurant', lang), say('purchases.table.spent', lang)],
        rows: byDay.map((t) => [cap(dayCell(t.day, lang, today, true)), t.store ?? '–', $(t.totalCents, lang)]),
        ...(tipped ? { note: tipped } : {}),
      };
      return { ...said, actions: [{ tool: 'show_table', args: {}, result: table }] };
    }
    // Two restaurants or more: a table in Chat, every one of them, under the month's total (chat answer-table.ts).
    const table: PriceTable = {
      title: total,
      columns: ['restaurant', 'times', 'spent', 'last'].map((c) => say(`purchases.table.${c}` as 'purchases.table.restaurant', lang)),
      rows: ranked.map((pl) => [pl.store, cap(times(pl.n, lang)), $(pl.cents, lang), cap(dayCell(pl.last, lang, today, true))]),
      ...(tipped ? { note: tipped } : {}),
    };
    return { ...said, actions: [{ tool: 'show_table', args: {}, result: table }] };
  }

  // Spending, the most, tax: over a period. Groceries, unless a place is named (a restaurant or an online shop, asked by name).
  const inPeriod = tripsIn(p);
  const all = inPeriod.filter((t) => (store ? atStore(t, store) : !t.dining && !t.online));
  if (!all.length) return store ? noStore(store, p, lang, today) : answer([say(ask.q === 'spent' ? 'purchases.spent_none' : 'purchases.no_trips', lang, { period: when })], lang);
  const lines = all.flatMap((t) => t.items.filter((i) => (i.priceCents ?? 0) > 0).map((i) => ({ ...i, day: t.day, store: t.store })));
  switch (ask.q) {
    case 'spent': {
      if (ask.category) {
        const cents = lines.filter((l) => (l.category ?? 'other') === ask.category).reduce((s, l) => s + l.priceCents!, 0);
        return answer([say('purchases.spent_category', lang, { price: $(cents, lang), category: say(CATEGORY_IDS[ask.category], lang), period: when })], lang);
      }
      const cents = all.reduce((s, t) => s + t.totalCents, 0);
      const out = store ? 0 : inPeriod.filter((t) => t.dining).reduce((s, t) => s + t.totalCents, 0);
      const ordered = store ? 0 : inPeriod.filter((t) => t.online).reduce((s, t) => s + t.totalCents, 0);
      return answer([store
        ? say('purchases.spent_store', lang, { price: $(cents, lang), store: all[all.length - 1].store ?? store, period: when, trips: trips(all.length, lang) })
        : say('purchases.spent', lang, { price: $(cents, lang), period: when, trips: trips(all.length, lang) }),
        out > 0 ? say('purchases.dining_also', lang, { price: $(out, lang) }) : '',
        ordered > 0 ? say('purchases.online_also', lang, { price: $(ordered, lang) }) : ''], lang);
    }
    case 'tax':
      return answer([say('purchases.tax', lang, { price: $(all.reduce((s, t) => s + (t.taxCents ?? 0), 0), lang), period: when })], lang);
    case 'biggest': {
      const t = [...all].sort((a, b) => b.totalCents - a.totalCents)[0];
      return answer([say('purchases.biggest', lang, { period: when, line: line(t.day, t.store, t.totalCents, lang, today) })], lang);
    }
    case 'top_stores': {
      const by = new Map<string, { store: string; n: number; cents: number }>();
      for (const t of all) if (t.store) {
        const k = storeKey(t.store);
        const s = by.get(k) ?? { store: t.store, n: 0, cents: 0 };
        s.n++; s.cents += t.totalCents; by.set(k, s);
      }
      if (!by.size) return answer([say('purchases.no_trips', lang, { period: when })], lang);
      const stores = [...by.values()].sort((a, b) => b.n - a.n || b.cents - a.cents).slice(0, 3)
        .map((s) => say('purchases.store_trips', lang, { store: s.store, trips: trips(s.n, lang), price: $(s.cents, lang) }));
      return answer([say('purchases.top_stores', lang, { period: when, stores })], lang);
    }
    case 'dearest': {
      if (!lines.length) return answer([say('purchases.no_trips', lang, { period: when })], lang);
      const l = [...lines].sort((a, b) => b.priceCents! - a.priceCents!)[0];
      return answer([say('purchases.dearest', lang, { period: when, item: nameOf(l), line: line(l.day, l.store, l.priceCents, lang, today) })], lang);
    }
    case 'top_items': default: {
      if (!lines.length) return answer([say('purchases.no_trips', lang, { period: when })], lang);
      const by = new Map<string, { name: string; cents: number }>();
      for (const l of lines) {
        const k = l.productId !== null ? `p${l.productId}` : `n${storeKey(l.name)}`;
        const s = by.get(k) ?? { name: nameOf(l), cents: 0 };
        s.cents += l.priceCents!; by.set(k, s);
      }
      const items = [...by.values()].sort((a, b) => b.cents - a.cents).slice(0, 3).map((s) => say('purchases.item_price', lang, { item: s.name, price: $(s.cents, lang) }));
      return answer([say('purchases.top_items', lang, { period: when, items })], lang);
    }
  }
}

/** "beets" as asked: in English the word said, in the others the thing's own name in that language. */
function askedName(said: string, lang: Lang): string {
  const word = /^[A-Z][a-z]/.test(said) ? said[0].toLowerCase() + said.slice(1) : said;
  return lang === 'en' ? word : itemName(findProduct(word), word, lang);
}

/**
 * Several things, each bought once in the period: said together by trip, "Yes, you bought beets ($1.76) and
 * limes ($1.78) on November 29 at Buford Highway Farmers Market.", and those not bought after. Null when one was
 * bought more than once, or none was: then each is answered on its own.
 */
function boughtTogether(ask: PurchaseAsk, today: string): ShoppingAnswer | null {
  productCache.clear();
  const { lang } = ask;
  const p = ask.period ?? period('ever', today);
  const store = ask.store ? knownStore(ask.store) ?? ask.store : null;
  const all = tripsIn(p).filter((t) => !t.dining && atStore(t, store));
  const groups = new Map<string, { day: string; store: string | null; items: string[] }>();
  const missing: string[] = [];
  for (const said of ask.items ?? []) {
    const name = askedName(said, lang);
    const hits = hitsOf(all, findProduct(said)?.id ?? null);
    if (hits.length > 1) return null;
    if (!hits.length) { missing.push(name); continue; }
    const h = hits[0];
    const key = `${h.day}|${h.store ?? ''}`;
    const g = groups.get(key) ?? { day: h.day, store: h.store, items: [] };
    g.items.push(h.cents !== null ? say('purchases.item_price', lang, { item: name, price: $(h.cents, lang) }) : name);
    groups.set(key, g);
  }
  if (!groups.size) return null;
  const parts = [...groups.values()].sort((a, b) => a.day.localeCompare(b.day)).map((g, i) => {
    const when = dayWhen(g.day, lang, today);
    if (i === 0) return g.store ? say('purchases.bought_together', lang, { items: g.items, when, store: g.store }) : say('purchases.bought_together_nostore', lang, { items: g.items, when });
    return g.store ? say('purchases.also_bought', lang, { items: g.items, when, store: g.store }) : say('purchases.also_bought_nostore', lang, { items: g.items, when });
  });
  if (missing.length) {
    // "ginger or carrot" in English; the others list them.
    const items = lang === 'en' && missing.length > 1 ? `${missing.slice(0, -1).join(', ')} or ${missing[missing.length - 1]}` : missing;
    parts.push(say('purchases.not_these', lang, { items, period: periodWords(p, lang, today) }));
    const untold = all.filter((t) => !t.items.length).length;
    if (untold) parts.push(untold === 1 ? say('purchases.untold_one', lang) : say('purchases.untold', lang, { n: untold }));
  }
  return answer(parts, lang);
}

const productCache = new Map<number, Product | null>();
function productById(id: number): Product | null {
  if (!productCache.has(id)) {
    const row = getDb().prepare('SELECT slug, name_en, name_yue, name_zh, name_vi FROM shopping_products WHERE id = ?').get(id) as
      { slug: string; name_en: string; name_yue: string | null; name_zh: string | null; name_vi: string | null } | undefined;
    productCache.set(id, row ? { id, slug: row.slug, name: row.name_en, yue: row.name_yue, zh: row.name_zh, vi: row.name_vi } as Product : null);
  }
  return productCache.get(id)!;
}

/** Not bought: on how many saved trips it was looked for, and those it can't tell for (only a total saved). */
function notFound(all: SavedTrip[], item: string, p: Period, lang: Lang, today: string, ever: boolean): ShoppingAnswer {
  const told = all.filter((t) => t.items.length).length;
  const untold = all.length - told;
  const untoldWords = untold === 1 ? say('purchases.untold_one', lang) : untold > 1 ? say('purchases.untold', lang, { n: untold }) : '';
  if (ever || p.kind === 'ever') return answer([say('purchases.never', lang, { item }), untoldWords], lang);
  const when = periodWords(p, lang, today);
  if (!told) return answer([say('purchases.no_trips', lang, { period: when }), untoldWords], lang);
  return answer([told === 1 ? say('purchases.not_bought_one', lang, { item, period: when }) : say('purchases.not_bought', lang, { item, trips: told, period: when }), untoldWords], lang);
}

function noStore(store: string, p: Period | null, lang: Lang, today: string): ShoppingAnswer {
  return answer([p && p.kind !== 'ever' ? say('purchases.spent_store_none', lang, { store, period: periodWords(p, lang, today) }) : say('purchases.never_store', lang, { store })], lang);
}

const TRIP_AT_MOST = 8;
function tripWords(t: SavedTrip, lang: Lang, today: string, nameOf: (l: Line) => string): string {
  const head = line(t.day, t.store, t.totalCents, lang, today);
  const names = [...new Set(t.items.filter((i) => (i.priceCents ?? 0) >= 0 && (i.productId !== null || i.priceCents === null)).map(nameOf))];
  if (!names.length) return say('purchases.trip_noitems', lang, { line: head });
  if (names.length <= TRIP_AT_MOST) return say('purchases.trip', lang, { line: head, items: names });
  return say('purchases.trip_more', lang, { line: head, items: names.slice(0, TRIP_AT_MOST), more: names.length - TRIP_AT_MOST });
}

// ── Reading what was said ───────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const EN_MONTH = String.raw`(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`;
const monthOf = (w: string) => MONTH_NAMES.findIndex((n) => n.toLowerCase().startsWith(w.toLowerCase().slice(0, 3))) + 1;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The last such weekday, today included. */
function lastWeekday(name: string, today: string): string {
  const want = WEEKDAYS.indexOf(name.toLowerCase());
  const back = (new Date(`${today}T12:00:00`).getDay() - want + 7) % 7;
  return addDays(today, -back);
}

/** A period said at the end of an English question (or at its start), and the question without it. */
function takeEnPeriod(s: string, today: string): { rest: string; p: Period | null } {
  const tries: [RegExp, (m: RegExpExecArray) => Period | null][] = [
    [/\s+(?:so\s+far|ever|of\s+all\s+time|all\s+time|in\s+total|altogether|overall)$/i, () => period('ever', today)],
    [/\s+(?:for\s+|from\s+)?today$/i, () => period('today', today)],
    [/\s+(?:for\s+|from\s+)?yesterday$/i, () => period('yesterday', today)],
    [/\s+(?:in\s+|during\s+|for\s+|over\s+|from\s+)?(?:the\s+)?(this|last|previous)\s+(week|month|year)(?:\s+so\s+far)?$/i,
      (m) => period(`${m[1].toLowerCase() === 'this' ? 'this' : 'last'}_${m[2].toLowerCase()}` as PeriodKind, today)],
    [/\s+(?:in\s+|over\s+|during\s+)?the\s+(?:last|past)\s+(\d{1,3}|a|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month)s?$/i, (m) => {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
      const days = n * ({ day: 1, week: 7, month: 30 } as Record<string, number>)[m[2].toLowerCase()];
      return days >= 1 && days <= 3660 ? period('days', today, { n: days }) : null;
    }],
    [/\s+(?:in\s+|over\s+|during\s+)?the\s+(?:past)\s+(week|month|year)$/i, (m) => period('days', today, { n: ({ week: 7, month: 30, year: 365 } as Record<string, number>)[m[1].toLowerCase()] })],
    [new RegExp(String.raw`\s+(?:back\s+)?(?:in|during|for|from|over)\s+(?:the\s+month\s+of\s+)?${EN_MONTH}(?:\s+(\d{4}))?$`, 'i'), (m) => period('month', today, { month: monthOf(m[1]), ...(m[2] ? { year: Number(m[2]) } : {}) })],
    [new RegExp(String.raw`\s+on\s+${EN_MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$`, 'i'), (m) => {
      const mo = monthOf(m[1]); const d = Number(m[2]);
      const [y] = today.split('-').map(Number);
      let day = `${m[3] ?? y}-${pad(mo)}-${pad(d)}`;
      if (!m[3] && day > today) day = `${y - 1}-${pad(mo)}-${pad(d)}`;
      return d >= 1 && d <= 31 ? period('day', today, { day }) : null;
    }],
    [/\s+(?:on\s+)?(?:last\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i, (m) => period('day', today, { day: lastWeekday(m[1], today) })],
    [new RegExp(String.raw`\s+since\s+${EN_MONTH}$`, 'i'), (m) => period('range', today, { from: period('month', today, { month: monthOf(m[1]) }).from!, to: today })],
    [/\s+(?:recently|lately)$/i, () => period('days', today, { n: 30 })],
  ];
  for (const [re, make] of tries) {
    const m = re.exec(s);
    if (m) { const p = make(m); if (p) return { rest: s.slice(0, m.index).trim(), p }; }
  }
  // At the start: "Last month, how much did we spend?", "In November did we buy garlic".
  const lead = /^(this|last)\s+(week|month|year)[,\s]+/i.exec(s);
  if (lead) return { rest: s.slice(lead[0].length), p: period(`${lead[1].toLowerCase()}_${lead[2].toLowerCase()}` as PeriodKind, today) };
  const leadMonth = new RegExp(String.raw`^(?:in|during)\s+${EN_MONTH}[,\s]+`, 'i').exec(s);
  if (leadMonth) return { rest: s.slice(leadMonth[0].length), p: period('month', today, { month: monthOf(leadMonth[1]) }) };
  return { rest: s, p: null };
}

const EN_CATEGORY: [RegExp, Category][] = [
  [/^(?:produce|fruits?|vegetables|veg|veggies|fruits?\s+and\s+veg(?:etables|gies)?|fresh\s+produce)$/i, 'produce'],
  [/^(?:meat|meats|fish|seafood|meat\s+and\s+fish)$/i, 'meat'],
  [/^(?:dairy|dairy\s+products)$/i, 'dairy'],
  [/^(?:bakery|baked\s+goods|bread\s+and\s+(?:pastries|baking))$/i, 'bakery'],
  [/^(?:pantry|pantry\s+(?:stuff|food|items)|dry\s+goods)$/i, 'pantry'],
  [/^(?:frozen|frozen\s+(?:food|stuff|things))$/i, 'frozen'],
  [/^(?:snacks?|junk\s+food|candy|sweets)$/i, 'snacks'],
  [/^(?:household|household\s+(?:stuff|things|items|goods)|cleaning\s+(?:stuff|supplies))$/i, 'household'],
  [/^(?:personal\s+care|toiletries)$/i, 'personal'],
];
const EN_TOTAL = /^(?:(?:the\s+|our\s+)?(?:groceries|grocery|grocery\s+shopping|shopping|food|everything|stuff|all|total|in\s+total|grocery\s+bills?))$/i;
const ZH_CATEGORY: [RegExp, Category][] = [
  [/^(?:蔬菜|蔬果|生果|水果|菜同生果|蔬菜水果|果菜)$/u, 'produce'],
  [/^(?:肉|肉類|肉类|魚|鱼|海鮮|海鲜|肉同魚|肉和鱼|魚肉|鱼肉)$/u, 'meat'],
  [/^(?:奶類|奶类|奶製品|奶制品|乳製品|乳制品)$/u, 'dairy'],
  [/^(?:麵包|面包|糕點|糕点|麵包糕點|面包糕点)$/u, 'bakery'],
  [/^(?:乾貨|干货|調味料|调味料|乾貨調味|干货调料)$/u, 'pantry'],
  [/^(?:急凍|急冻|冷凍|冷冻|急凍食品|冷冻食品|冰鮮|冰鲜)$/u, 'frozen'],
  [/^(?:零食|糖果)$/u, 'snacks'],
  [/^(?:日用品|家居用品|清潔用品|清洁用品)$/u, 'household'],
  [/^(?:個人護理|个人护理|護膚品|护肤品)$/u, 'personal'],
];
const ZH_TOTAL = /^(?:嘢|東西|东西|餸|菜|買嘢|買餸|买菜|買菜|买东西|街市|購物|购物)?$/u;
const VI_CATEGORY: [RegExp, Category][] = [
  [/^(?:rau|rau củ|rau củ quả|trái cây|hoa quả|rau quả)$/iu, 'produce'],
  [/^(?:thịt|cá|thịt cá|hải sản)$/iu, 'meat'],
  [/^(?:đồ sữa)$/iu, 'dairy'],
  [/^(?:đồ khô|gia vị)$/iu, 'pantry'],
  [/^(?:đồ đông lạnh)$/iu, 'frozen'],
  [/^(?:đồ ăn vặt|bánh kẹo|kẹo)$/iu, 'snacks'],
  [/^(?:đồ gia dụng|đồ dùng trong nhà)$/iu, 'household'],
];
const VI_TOTAL = /^(?:đồ|đi chợ|mua sắm|đồ ăn|tất cả|chợ)?$/iu;

// "buy buy ginger" (a word said twice, 2026-12-10): the verb isn't the thing.
export const cleanItem = (said: string) => cleanName(said).replace(/^(?:(?:buy|get|bought|got|purchase|purchased|pick\s+up|picked\s+up)\s+)+/i, '').replace(/^(?:the|a|an|some|any|our|my)\s+/i, '').replace(/^(?:啲|些|嗰啲|那些|[Dd](?=\s*\p{Script=Han}))\s*/u, '').trim();

/** "ginger carrot" → ginger and carrot, when each is something bought before and together they're not; else as said. */
function knownRun(part: string): string[] {
  const words = part.split(/\s+/);
  if (words.length < 2 || findProduct(part)) return [part];
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    let j = words.length;
    while (j > i && !findProduct(words.slice(i, j).join(' '))) j--;
    if (j === i) return [part];
    out.push(words.slice(i, j).join(' '));
    i = j;
  }
  return out;
}

/** Who's asking about something they named: a known thing, a shop, or (without Claude to ask) anything plainly bought. */
interface Reading { ask: PurchaseAsk; known: boolean; unsure?: true }

/**
 * A question about what was bought, if that's what this is. `known`: it names something bought before (or a shop
 * been to); a question about anything else is left to Claude when it's there.
 */
export function readPurchaseAsk(text: string, today = dayKey(new Date())): Reading | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 140) return null;
  const lang = langOf(t);
  if (lang === 'en') return readEn(t, today);
  if (lang === 'vi') return readVi(t, today);
  return readZh(t, lang, today);
}

function withItem(q: PurchaseQ, lang: Lang, said: string, p: Period | null, extra: Partial<PurchaseAsk> = {}): Reading | null {
  let item = cleanItem(said);
  let store = extra.store;
  // "eggs at Costco": the shop, when it's one they go to.
  const at = /^(.+?)\s+(?:at|from)\s+(.+)$/i.exec(item);
  if (at && knownStore(at[2])) { item = at[1].trim(); store = at[2].trim(); }
  if (!item || item.length > 80) return null;
  // "beets and limes", 蒜頭同青檸: several things, unless it's one thing's name ("mac and cheese", 和牛).
  // "ginger carrot", said without a comma: known things one after another.
  const parts = findProduct(item) ? [item] : splitItems(item).flatMap(knownRun);
  if (parts.length > 1 && parts.length <= MOST_ITEMS) {
    return { ask: { q, lang, item: parts[0], items: parts, period: p, ...extra, ...(store ? { store } : {}) }, known: parts.some((x) => !!findProduct(x)) };
  }
  if (item.length > 50) return null;
  return { ask: { q, lang, item, period: p, ...extra, ...(store ? { store } : {}) }, known: !!findProduct(item) };
}

function spentOn(lang: Lang, said: string | undefined, store: string | undefined, p: Period | null, cats: [RegExp, Category][], total: RegExp): Reading | null {
  const on = said ? cleanItem(said) : '';
  const storeOk = store ? !!knownStore(store) : true;
  if (!on || total.test(on)) return { ask: { q: 'spent', lang, period: p, ...(store ? { store } : {}) }, known: storeOk };
  const cat = cats.find(([re]) => re.test(on))?.[1];
  if (cat) return { ask: { q: 'spent', lang, category: cat, period: p, ...(store ? { store } : {}) }, known: storeOk };
  return withItem('spent', lang, on, p, store ? { store } : {});
}

const WE = String.raw`(?:we|i|you|us|my\s+family|the\s+family)`;
// Restaurants named in an eating-out answer, the most spent first.
const DINING_PLACES = 4;
// Eating out, in each language: asked about apart from groceries.
const EN_DINING = /\b(?:eat(?:ing)?\s+out|dining\s+out|dine\s+out|restaurants?|take-?\s?out|takeaway|food\s+delivery|meals?\s+out)\b/i;
const ZH_DINING = /出街食|出去食|喺出面食|喺外面食|在外面吃|出去吃|外出就餐|外出用餐|下館子|下馆子|餐廳|餐厅|飯館|饭馆|酒樓|酒楼|茶樓|茶楼|外賣|外卖/u;
const VI_DINING = /ăn\s+ngoài|đi\s+ăn|nhà\s+hàng|quán\s+ăn|đồ\s+ăn\s+mang\s+về/iu;
const BUY = String.raw`(?:buy|get|pick\s+up|purchase|order)`;
const BOUGHT = String.raw`(?:bought|got|gotten|picked\s+up|purchased|ordered)`;
const PRICE = String.raw`\$?\s?(\d{1,4}(?:\.\d{1,2})?)(?:\s*(?:dollars?|bucks))?(\s*(?:a|per|\/)\s*(?:pound|lb))?`;
const GOOD = String.raw`(?:a\s+)?(?:good|fair|ok|okay|decent|reasonable|cheap|great)(?:\s+(?:price|deal))?`;

function readEn(t: string, today: string): Reading | null {
  const s0 = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+)?(?:(?:can|could)\s+you\s+(?:tell\s+me|check|look\s+up)\s+|tell\s+me\s+|do\s+you\s+know\s+|i\s+wonder\s+)?/i, '')
    .replace(/[’]/g, "'");
  const { rest: s, p } = takeEnPeriod(s0, today);
  const lang: Lang = 'en';
  let m: RegExpExecArray | null;
  // "How much did we spend eating out this month?", "what did we spend at restaurants?"
  if (EN_DINING.test(s) && /\b(?:spen[dt]|cost|how\s+much)\b/i.test(s)) return { ask: { q: 'dining', lang, period: p }, known: true };
  // "Which restaurant did we go to?", "where did we eat out this month?"
  if (/^(?:which|what)\s+restaurants?\b/i.test(s) || /^where\s+(?:did|have)\s+(?:we|i)\s+(?:been\s+)?(?:eat(?:en)?|eating|dine[d]?|dining)\s+out\b/i.test(s)
    || /^(?:which|what)\s+(?:places?|restaurants?)\s+(?:did|have)\s+(?:we|i)\s+(?:eat(?:en)?|been|gone|go)\b/i.test(s)) return { ask: { q: 'dining', lang, period: p }, known: true };
  const storeAsk = (q: PurchaseQ, said: string): Reading => {
    const store = said.replace(/^(?:the\s+)?/i, '').trim();
    return { ask: { q, lang, store, period: p }, known: !!knownStore(store) };
  };

  // The most, and the biggest.
  if (new RegExp(String.raw`^(?:which|what)\s+(?:store|shop|supermarket|grocery\s+store|market)\s+(?:do|did|have)\s+${WE}\s+(?:go\s+to|shop\s+at|use|visit(?:ed)?|been\s+to|gone\s+to|went\s+to)\s+(?:the\s+)?most(?:\s+often)?$`, 'i').test(s)
    || new RegExp(String.raw`^where\s+(?:do|did|have)\s+${WE}\s+shop(?:ped)?\s+(?:the\s+)?most(?:\s+often)?$`, 'i').test(s)) return { ask: { q: 'top_stores', lang, period: p }, known: true };
  if (new RegExp(String.raw`^what\s+(?:do|did|have)\s+${WE}\s+(?:spend|spent)\s+(?:the\s+)?most(?:\s+money)?\s+on$`, 'i').test(s)
    || new RegExp(String.raw`^what\s+(?:do|did)\s+${WE}\s+(?:buy|spend\s+money\s+on)\s+(?:the\s+)?most$`, 'i').test(s)
    || /^where\s+does\s+(?:all\s+)?(?:our|my|the)\s+(?:grocery\s+)?money\s+go$/i.test(s)) return { ask: { q: 'top_items', lang, period: p }, known: true };
  if (new RegExp(String.raw`^what(?:'s|\s+is|\s+was)\s+the\s+(?:most\s+expensive|priciest|dearest)\s+(?:thing|item)(?:\s+(?:that\s+)?${WE}\s+(?:bought|got|paid\s+for))?$`, 'i').test(s)) return { ask: { q: 'dearest', lang, period: p }, known: true };
  if (/^(?:what|which|when)\s+(?:was|is|were)\s+(?:our|the|my)\s+(?:biggest|largest|most\s+expensive)\s+(?:shop|shopping(?:\s+trip)?|trip|grocery\s+(?:trip|run|bill)|receipt|bill)$/i.test(s)) return { ask: { q: 'biggest', lang, period: p }, known: true };
  if (new RegExp(String.raw`^how\s+much\s+(?:in\s+)?(?:sales\s+)?tax(?:es)?\s+(?:did|have|do)\s+${WE}\s+(?:pay|paid)$`, 'i').test(s)) return { ask: { q: 'tax', lang, period: p }, known: true };

  // A shop: when last.
  if ((m = new RegExp(String.raw`^when\s+(?:did|have)\s+${WE}\s+(?:last\s+)?(?:go|gone|been|shop(?:ped)?|went)\s+(?:to|at)\s+(.+?)(?:\s+last)?$`, 'i').exec(s))
    ?? (m = new RegExp(String.raw`^when\s+(?:were|was)\s+${WE}\s+last\s+at\s+(.+)$`, 'i').exec(s))
    ?? (m = /^when\s+was\s+(?:our|the|my)\s+last\s+(?:trip|visit|shop(?:ping\s+trip)?|run)\s+(?:to|at)\s+(.+)$/i.exec(s))) return storeAsk('last_visit', m[1]);

  // A thing: when last, how often, how many, where.
  if ((m = new RegExp(String.raw`^when\s+(?:did|have)\s+${WE}\s+(?:last\s+)?${BUY}\s+(.+?)(?:\s+last)?$`, 'i').exec(s))
    ?? (m = new RegExp(String.raw`^when\s+was\s+the\s+last\s+time\s+${WE}\s+(?:${BOUGHT}|${BUY})\s+(.+)$`, 'i').exec(s))
    ?? (m = /^when\s+(?:was|were)\s+(.+?)\s+last\s+(?:bought|purchased)$/i.exec(s))
    ?? (m = new RegExp(String.raw`^how\s+long\s+(?:ago\s+did\s+${WE}\s+${BUY}|has\s+it\s+been\s+since\s+${WE}\s+(?:last\s+)?${BOUGHT})\s+(.+)$`, 'i').exec(s))) return withItem('last', lang, m[1], p);
  if ((m = new RegExp(String.raw`^how\s+often\s+(?:do|did|have)\s+${WE}\s+(?:${BUY}|${BOUGHT})\s+(.+)$`, 'i').exec(s))
    ?? (m = /^how\s+often\s+(?:is|are)\s+(.+?)\s+bought$/i.exec(s))) return withItem('often', lang, m[1], p);
  if ((m = new RegExp(String.raw`^how\s+many\s+times\s+(?:did|have|do)\s+${WE}\s+(?:${BUY}|${BOUGHT})\s+(.+)$`, 'i').exec(s))) return withItem('bought', lang, m[1], p);
  if ((m = new RegExp(String.raw`^how\s+(?:much|many)\s+(.+?)\s+(?:did|have|do)\s+${WE}\s+(?:${BUY}|${BOUGHT})$`, 'i').exec(s))) return withItem('amount', lang, m[1], p);
  if (!/cheap/i.test(s) && ((m = new RegExp(String.raw`^where\s+(?:did|do|have)\s+${WE}\s+(?:usually\s+|normally\s+)?(?:${BUY}|${BOUGHT})\s+(.+?)(?:\s+from)?$`, 'i').exec(s))
    ?? (m = /^where\s+(?:was|were|is|are)\s+(?:the\s+)?(.+?)\s+(?:bought|from)$/i.exec(s)))) return withItem('where', lang, m[1], p);

  // Spending.
  if ((m = new RegExp(String.raw`^how\s+much\s+(?:money\s+)?(?:did|have|do)\s+${WE}\s+(?:spend|spent)(?:\s+(?:on|for)\s+(.+?))?(?:\s+(?:at|in)\s+(.+?))?$`, 'i').exec(s))
    ?? (m = new RegExp(String.raw`^what\s+(?:did|have)\s+${WE}\s+(?:spend|spent)(?:\s+on\s+(.+?))?(?:\s+at\s+(.+?))?$`, 'i').exec(s))) {
    return spentOn(lang, m[1], m[2], p, EN_CATEGORY, EN_TOTAL);
  }
  if ((m = /^how\s+much\s+(?:was|were|did)\s+(?:our|the|my)?\s*(groceries|grocery\s+bills?|grocery\s+shopping|shopping)(?:\s+cost)?$/i.exec(s))) return { ask: { q: 'spent', lang, period: p }, known: true };

  // A trip.
  if ((m = new RegExp(String.raw`^what\s+(?:did|have)\s+(?:we|i)\s+(?:${BUY}|${BOUGHT})(?:\s+(?:at|from)\s+(.+?))?(?:\s+(?:last\s+time|the\s+last\s+time|on\s+(?:the|our)\s+last\s+trip))?$`, 'i').exec(s))
    ?? (m = /^what\s+was\s+on\s+(?:the|our|my)\s+last\s+receipt(?:\s+from\s+(.+))?$/i.exec(s))) {
    if (m[1]) return { ask: { q: 'trip', lang, store: m[1].replace(/^the\s+/i, '').trim(), period: p }, known: !!knownStore(m[1]) };
    return { ask: { q: 'trip', lang, period: p }, known: true };
  }

  // Prices over time.
  if ((m = /^(?:has|have|did)\s+(?:the\s+price\s+(?:of|for)\s+)?(.+?)\s+(?:gone|go|went|come|came)\s+(?:up|down)(?:\s+in\s+price)?$/i.exec(s))
    ?? (m = /^(?:is|are)\s+(.+?)\s+(?:getting\s+)?(?:more\s+expensive|pricier|dearer|cheaper)(?:\s+(?:now|lately|recently|these\s+days))?$/i.exec(s))
    ?? (m = /^(?:did|has|have)\s+(.+?)\s+(?:get|got|gotten|become|became)\s+(?:more\s+expensive|cheaper|pricier)$/i.exec(s))
    ?? (m = /^(?:has|have)\s+the\s+price\s+of\s+(.+?)\s+(?:gone\s+(?:up|down)|changed|risen|dropped)$/i.exec(s))) return withItem('trend', lang, m[1], p);
  if ((m = new RegExp(String.raw`^(?:is|are)\s+${PRICE}\s+${GOOD}\s+for\s+(.+)$`, 'i').exec(s))) return goodPrice(lang, m[3], m[1], p);
  if ((m = new RegExp(String.raw`^(?:is|are)\s+(.+?)\s+(?:at|for)\s+${PRICE}\s+${GOOD}$`, 'i').exec(s))) return goodPrice(lang, m[1], m[2], p);
  if ((m = new RegExp(String.raw`^(.+?)\s+(?:is|are|for|at)\s+${PRICE}[,\s]+(?:is\s+that|is\s+it|that's|it's)\s+${GOOD}$`, 'i').exec(s))) return goodPrice(lang, m[1], m[2], p);

  // Did we buy it: last, as it's the widest.
  if ((m = new RegExp(String.raw`^(?:did|have|had)\s+${WE}\s+(?:ever\s+|already\s+)?(?:${BUY}|${BOUGHT})\s+(?:any\s+|some\s+)?(.+?)(?:\s+(?:before|already|yet))?$`, 'i').exec(s))) {
    const r = withItem('bought', lang, m[1], p);
    // "Did I get the mail?": only something bought before, or with a period said, is taken as this.
    return r && (r.known || p) ? r : r && { ...r, known: false, unsure: true };
  }
  // "How much did I pay for garlic in November?", "what did eggs cost this year?": with a period, its prices then.
  if (p && ((m = new RegExp(String.raw`^(?:how\s+much|what)\s+(?:did|do)\s+${WE}\s+(?:pay|paid)\s+for\s+(.+)$`, 'i').exec(s))
    ?? (m = /^(?:how\s+much|what)\s+did\s+(.+?)\s+cost(?:\s+(?:us|me))?$/i.exec(s))
    ?? (m = /^how\s+much\s+(?:was|were)\s+(.+)$/i.exec(s)))) {
    if (EN_TOTAL.test(cleanItem(m[1]))) return { ask: { q: 'spent', lang, period: p }, known: true };
    return withItem('cost', lang, m[1], p);
  }
  return null;
}

function goodPrice(lang: Lang, said: string, amount: string, p: Period | null): Reading | null {
  const cents = Math.round(Number(amount.replace(',', '.')) * 100);
  if (!(cents > 0 && cents < 1_000_000)) return null;
  return withItem('good_price', lang, said, p, { priceCents: cents });
}

// Chinese: speech recognition puts spaces between characters.
const ZW = '(?:我哋|我們|我们|我|屋企|家裡|家里|我家)?';
const BUYZ = '(?:買|买)';
const ENDZ = '(?:呀|啊|呢|嘅|的|㗎|喎|啦|嗎|吗)*';
const SPENTZ = '(?:一共|總共|总共|總共|一共)?(?:使咗|使左|使了|花咗|花了|用咗|用了|洗咗|使|花)';
const MUCHZ = '(?:幾多|几多|多少)(?:錢|钱|銀|银|蚊)?';
const WHEREZ = '(?:邊度|边度|邊間|边间|哪裡|哪里|哪兒|哪儿|哪家|邊到|边到|哪間|哪间)';
const ZH_MONTH = '(十二|十一|十|[一二三四五六七八九]|1[0-2]|[1-9])';
const ZH_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

function takeZhPeriod(s: string, today: string): { rest: string; p: Period | null } {
  const tries: [RegExp, (m: RegExpExecArray) => Period][] = [
    [/(?:今個星期|今個禮拜|呢個星期|呢個禮拜|這個星期|这个星期|这周|這週|本周|本週|這個禮拜|这个礼拜)/u, () => period('this_week', today)],
    [/(?:上個星期|上個禮拜|上星期|上禮拜|上周|上週|上个星期|上礼拜|上个礼拜)/u, () => period('last_week', today)],
    [/(?:今個月|呢個月|這個月|这个月|本月)/u, () => period('this_month', today)],
    [/(?:上個月|上个月|上月)/u, () => period('last_month', today)],
    [/(?:今年|今個年)/u, () => period('this_year', today)],
    [/(?:舊年|旧年|去年)/u, () => period('last_year', today)],
    [/(?:今日|今天)/u, () => period('today', today)],
    [/(?:尋日|寻日|琴日|噚日|昨日|昨天)/u, () => period('yesterday', today)],
    [new RegExp(`${ZH_MONTH}月(?:份)?(?:度|入面|裡|里)?`, 'u'), (m) => period('month', today, { month: ZH_NUM[m[1]] ?? Number(m[1]) })],
    [/(?:最近|近排|呢排|這排|这阵子|這陣子)/u, () => period('days', today, { n: 30 })],
    [/(?:到而家|到現在|到现在|一直以嚟|一直以来|總共|总共|一共)/u, () => period('ever', today)],
  ];
  for (const [re, make] of tries) {
    const m = re.exec(s);
    if (m) {
      // "喺十一月", "在上个月": the word before it goes with it.
      const before = s.slice(0, m.index).replace(/(?:喺|在|於|于)$/u, '');
      return { rest: (before + s.slice(m.index + m[0].length)).replace(/^[，,\s]+/u, ''), p: make(m) };
    }
  }
  return { rest: s, p: null };
}

function readZh(t: string, lang: Lang, today: string): Reading | null {
  const s0 = t.replace(/(?<=[㐀-鿿])\s+|\s+(?=[㐀-鿿])/gu, '').replace(/^(?:請問|请问|想問|想问|問下|问下|你知唔知|你知不知道)/u, '');
  const { rest: s, p } = takeZhPeriod(s0, today);
  let m: RegExpExecArray | null;
  const has = (re: string) => new RegExp(re, 'u').test(s);
  // 出街食飯使咗幾多錢？ 这个月在外面吃饭花了多少？
  if (ZH_DINING.test(s) && has('(?:使|花|用)') && has('(?:幾多|几多|多少)')) return { ask: { q: 'dining', lang, period: p }, known: true };
  // 去咗邊間餐廳？ 喺邊度出街食飯？ 去了哪家餐厅？
  if (has('(?:邊間|边间|哪間|哪间|哪家|邊度|边度|哪裡|哪里)(?:餐廳|餐厅|酒樓|酒楼|茶樓|茶楼|飯館|饭馆)') || (ZH_DINING.test(s) && has('(?:邊間|边间|邊度|边度|哪家|哪間|哪间|哪裡|哪里)'))) return { ask: { q: 'dining', lang, period: p }, known: true };

  if (has(`(?:最常|最多|成日|經常|经常|通常)(?:去|喺|在)${WHEREZ}`) || has(`(?:去|喺|在)${WHEREZ}(?:買嘢|买东西|買餸|买菜)?(?:最多|最常)`)) return { ask: { q: 'top_stores', lang, period: p }, known: true };
  if (has('(?:使|花)(?:錢|钱)?(?:得)?(?:最多)(?:錢|钱)?(?:係|是|喺|在)(?:邊樣|边样|咩|乜嘢|什麼|什么|哪樣|哪样|邊啲|哪些)') || has('(?:邊樣|边样|咩|乜嘢|什么|什麼|哪樣|哪样)(?:嘢|東西|东西)?(?:使|花)(?:錢|钱)?(?:得)?最多')) return { ask: { q: 'top_items', lang, period: p }, known: true };
  if (has('(?:最貴|最贵)(?:嘅|的|嗰樣|那样)(?:係|是)?(?:咩|乜嘢|什么|什麼|邊樣|哪样)') || has(`${BUYZ}(?:咗|了|過|过)?(?:咩|乜嘢|什么|什麼)(?:最貴|最贵)`)) return { ask: { q: 'dearest', lang, period: p }, known: true };
  if (has('(?:邊次|哪次|边次|哪一次|邊一次)(?:買嘢|买东西|買餸)?(?:使|花)(?:得|錢|钱)?最多')) return { ask: { q: 'biggest', lang, period: p }, known: true };
  if (has(`(?:稅|税)(?:一共|總共|总共)?(?:交咗|交了|付咗|付了|俾咗|畀咗|係|是)?${MUCHZ}`)) return { ask: { q: 'tax', lang, period: p }, known: true };

  // Prices: up, down, or a good price.
  if ((m = new RegExp(`^(.+?)(\\d+(?:\\.\\d+)?)(?:蚊|块|塊|元|美元)(半)?(?:一磅|每磅)?(?:係咪|是不是|算唔算|算不算)?(?:平唔平|貴唔貴|贵不贵|便宜吗|便宜嗎|抵唔抵|划算吗|劃算嗎|值唔值|值不值|算平|好價|好价|抵買|抵买|平|抵|便宜)${ENDZ}$`, 'u').exec(s))) {
    const amount = String(Number(m[2]) + (m[3] ? 0.5 : 0));
    return goodPrice(lang, m[1], amount, p);
  }
  if ((m = new RegExp(`^(.+?)(?:係咪|是不是|是否|有冇|有没有|有沒有)?(?:貴咗|贵了|起咗價|起价|起價|加咗價|加价|加價|涨价|漲價|涨价了|升咗價|平咗|便宜了|跌咗價|跌价|跌價|降价|降價)(?:未|吗|嗎|呀|啊|冇|没有|了)?${ENDZ}$`, 'u').exec(s))) return withItem('trend', lang, m[1], p);

  // A shop: what was spent there, what was bought there.
  if ((m = new RegExp(`^${ZW}(?:喺|在|去)(.+?)${SPENTZ}${MUCHZ}${ENDZ}$`, 'u').exec(s))) return spentOn(lang, undefined, m[1], p, ZH_CATEGORY, ZH_TOTAL);
  if ((m = new RegExp(`^${ZW}(?:上次|最近一次|對上一次|对上一次)?(?:喺|在|去)(.+?)${BUYZ}(?:咗|了|過|过)?(?:啲|些)?(?:咩|乜|乜嘢|咩嘢|什麼|什么|甚麼|啥)(?:嘢|東西|东西)?${ENDZ}$`, 'u').exec(s))) {
    return { ask: { q: 'trip', lang, store: m[1], period: p }, known: !!knownStore(m[1]) };
  }
  if (new RegExp(`^${ZW}(?:上次|對上一次|对上一次)?${BUYZ}(?:咗|了|過|过)(?:啲|些)?(?:咩|乜|乜嘢|咩嘢|什麼|什么|甚麼|啥)(?:嘢|東西|东西)?${ENDZ}$`, 'u').test(s)) return { ask: { q: 'trip', lang, period: p }, known: true };
  if ((m = new RegExp(`^${ZW}(?:上次|最近|最後一次|最后一次|對上一次|对上一次)?(?:係|是)?(?:幾時|几时|什麼時候|什么时候|何時|何时|哪天|邊日|边日|邊一日)${BUYZ}(?:過|过|咗|了|嘅|的)?(.+?)${ENDZ}$`, 'u').exec(s))
    ?? (m = new RegExp(`^(.+?)(?:上次|最近|最後一次|最后一次)?(?:係|是)?(?:幾時|几时|什麼時候|什么时候|哪天|邊日|边日)${BUYZ}(?:嘅|的|咗|了|過|过)?${ENDZ}$`, 'u').exec(s))
    ?? (m = new RegExp(`^${ZW}(?:上次|最後一次|最后一次)${BUYZ}(.+?)(?:係|是)(?:幾時|几时|什麼時候|什么时候|哪天|邊日)${ENDZ}$`, 'u').exec(s))) return withItem('last', lang, m[1], p);
  if ((m = new RegExp(`^${ZW}(?:通常|一般|平時|平时)?(?:隔)?(?:幾耐|几耐|多久|多長時間|多长时间)${BUYZ}一次(.+?)${ENDZ}$`, 'u').exec(s))
    ?? (m = new RegExp(`^${ZW}${BUYZ}?(.+?)(?:通常|一般|平時|平时)?(?:隔)?(?:幾耐|几耐|多久)${BUYZ}?一次${ENDZ}$`, 'u').exec(s))) return withItem('often', lang, m[1], p);
  if (!has('(?:最平|最便宜|至平|平啲|便宜啲)') && ((m = new RegExp(`^${ZW}(?:喺|在|去)?${WHEREZ}${BUYZ}(?:嘅|的|咗|了|過|过)(.+?)${ENDZ}$`, 'u').exec(s))
    ?? (m = new RegExp(`^(.+?)(?:係|是)?(?:喺|在|去)${WHEREZ}${BUYZ}(?:嘅|的|咗|了|過|过)${ENDZ}$`, 'u').exec(s)))) return withItem('where', lang, m[1], p);

  // Spending.
  if ((m = new RegExp(`^${ZW}${BUYZ}(.+?)${SPENTZ}${MUCHZ}${ENDZ}$`, 'u').exec(s))) return spentOn(lang, m[1], undefined, p, ZH_CATEGORY, ZH_TOTAL);
  if (new RegExp(`^${ZW}(?:買嘢|买东西|買餸|买菜|買菜|購物|购物|行街市)?${SPENTZ}${MUCHZ}${ENDZ}$`, 'u').test(s)) return { ask: { q: 'spent', lang, period: p }, known: true };

  // Did we buy it.
  if ((m = new RegExp(`^${ZW}(?:有冇|有沒有|有没有|有無|有无)${BUYZ}(?:過|过|咗|了|到)?(.+?)${ENDZ}$`, 'u').exec(s))
    ?? (m = new RegExp(`^${ZW}${BUYZ}(?:過|过|咗|了)(.+?)(?:未|吗|嗎|冇|没有|沒有)${ENDZ}$`, 'u').exec(s))) {
    const r = withItem('bought', lang, m[1], p);
    return r && (r.known || p) ? r : r && { ...r, known: false, unsure: true };
  }
  return null;
}

const VI_WE = String.raw`(?:nhà\s+mình\s+|mình\s+|tôi\s+|em\s+|anh\s+|chị\s+|chúng\s+ta\s+|chúng\s+tôi\s+|tụi\s+mình\s+)?`;

function takeViPeriod(s: string, today: string): { rest: string; p: Period | null } {
  const tries: [RegExp, (m: RegExpExecArray) => Period][] = [
    [/\s*(?:trong\s+|vào\s+|hồi\s+)?tuần\s+này/iu, () => period('this_week', today)],
    [/\s*(?:trong\s+|vào\s+|hồi\s+)?tuần\s+(?:trước|rồi)/iu, () => period('last_week', today)],
    [/\s*(?:trong\s+|vào\s+|hồi\s+)?tháng\s+này/iu, () => period('this_month', today)],
    [/\s*(?:trong\s+|vào\s+|hồi\s+)?tháng\s+(?:trước|rồi)/iu, () => period('last_month', today)],
    [/\s*(?:trong\s+|vào\s+|hồi\s+)?tháng\s+(1[0-2]|[1-9])\b/iu, (m) => period('month', today, { month: Number(m[1]) })],
    [/\s*(?:trong\s+)?năm\s+nay/iu, () => period('this_year', today)],
    [/\s*(?:trong\s+)?năm\s+(?:ngoái|rồi|trước)/iu, () => period('last_year', today)],
    [/\s*hôm\s+nay/iu, () => period('today', today)],
    [/\s*hôm\s+qua/iu, () => period('yesterday', today)],
    [/\s*(?:dạo\s+này|gần\s+đây)/iu, () => period('days', today, { n: 30 })],
    [/\s*(?:từ\s+trước\s+(?:tới|đến)\s+(?:giờ|nay)|tới\s+giờ|tổng\s+cộng)/iu, () => period('ever', today)],
  ];
  for (const [re, make] of tries) {
    const m = re.exec(s);
    if (m) return { rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), p: make(m) };
  }
  return { rest: s, p: null };
}

function readVi(t: string, today: string): Reading | null {
  const s0 = t.replace(/\s+(?:vậy|thế|nhỉ|hả|ạ|vậy\s+ta)$/iu, '').replace(/^(?:cho\s+(?:tôi|mình|em)\s+hỏi|cho\s+hỏi)[,\s]+/iu, '');
  const { rest: s, p } = takeViPeriod(s0, today);
  const lang: Lang = 'vi';
  let m: RegExpExecArray | null;
  // "Tháng này ăn ngoài hết bao nhiêu?"
  if (VI_DINING.test(s) && /bao\s+nhiêu/iu.test(s)) return { ask: { q: 'dining', lang, period: p }, known: true };
  // "Đi ăn nhà hàng nào?", "ăn ngoài ở đâu?"
  if (/nhà\s+hàng\s+nào|quán\s+(?:ăn\s+)?nào/iu.test(s) || (VI_DINING.test(s) && /ở\s+đâu/iu.test(s))) return { ask: { q: 'dining', lang, period: p }, known: true };

  if (/(?:đi|mua\s+(?:ở|tại))\s+(?:chỗ|tiệm|siêu\s+thị|cửa\s+hàng)\s+nào\s+nhiều\s+nhất/iu.test(s)) return { ask: { q: 'top_stores', lang, period: p }, known: true };
  if (/(?:tiêu|chi|xài|tốn)\s+(?:tiền\s+)?nhiều\s+nhất\s+(?:vào|cho)\s+(?:cái\s+|món\s+)?gì/iu.test(s)) return { ask: { q: 'top_items', lang, period: p }, known: true };
  if (/món\s+(?:nào|gì)\s+đắt\s+nhất/iu.test(s)) return { ask: { q: 'dearest', lang, period: p }, known: true };
  if (/thuế\s+(?:hết\s+|là\s+)?bao\s+nhiêu/iu.test(s)) return { ask: { q: 'tax', lang, period: p }, known: true };

  if ((m = /^(?:giá\s+)?(.+?)\s+(?:có\s+)?(?:lên|tăng|giảm|xuống)\s+giá\s+(?:không|chưa)$/iu.exec(s))
    ?? (m = /^giá\s+(.+?)\s+(?:có\s+)?(?:tăng|giảm)\s+(?:không|chưa)$/iu.exec(s))) return withItem('trend', lang, m[1], p);
  if ((m = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:đô|\$|usd)?(?:\s+một\s+pound)?\s+(?:có\s+)?(?:là\s+)?(?:rẻ|được|hời|đắt|mắc)\s+không$/iu.exec(s))) return goodPrice(lang, m[1], m[2], p);

  if ((m = /^(?:ở|tại)\s+(.+?)\s+(?:đã\s+)?(?:tiêu|chi|xài|tốn)\s+(?:hết\s+)?bao\s+nhiêu(?:\s+tiền)?$/iu.exec(s))) return spentOn(lang, undefined, m[1], p, VI_CATEGORY, VI_TOTAL);
  if ((m = new RegExp(String.raw`^${VI_WE}(?:đã\s+)?(?:tiêu|chi|xài|tốn)\s+(?:hết\s+)?bao\s+nhiêu(?:\s+tiền)?(?:\s+(?:ở|tại)\s+(.+?))?(?:\s+(?:cho|vào|mua)\s+(.+?))?$`, 'iu').exec(s))) return spentOn(lang, m[2], m[1], p, VI_CATEGORY, VI_TOTAL);
  if ((m = new RegExp(String.raw`^${VI_WE}mua\s+(.+?)\s+(?:hết|tốn)\s+bao\s+nhiêu(?:\s+tiền)?$`, 'iu').exec(s))) return spentOn(lang, m[1], undefined, p, VI_CATEGORY, VI_TOTAL);

  if ((m = new RegExp(String.raw`^(?:lần\s+trước\s+)?(?:ở|tại)\s+(.+?)\s+${VI_WE}(?:đã\s+)?mua\s+(?:những\s+)?(?:gì|cái\s+gì|món\s+gì)(?:\s+lần\s+trước)?$`, 'iu').exec(s))
    ?? (m = new RegExp(String.raw`^(?:lần\s+trước\s+)?${VI_WE}(?:đã\s+)?mua\s+(?:những\s+)?(?:gì|cái\s+gì|món\s+gì)(?:\s+(?:ở|tại)\s+(.+?))?(?:\s+lần\s+trước)?$`, 'iu').exec(s))) {
    if (m[1]) return { ask: { q: 'trip', lang, store: m[1], period: p }, known: !!knownStore(m[1]) };
    return { ask: { q: 'trip', lang, period: p }, known: true };
  }
  if ((m = new RegExp(String.raw`^(?:lần\s+cuối\s+)?${VI_WE}mua\s+(.+?)\s+(?:lần\s+cuối\s+)?(?:là\s+)?(?:khi\s+nào|hồi\s+nào|lúc\s+nào|bao\s+giờ|hôm\s+nào|ngày\s+nào)$`, 'iu').exec(s))) return withItem('last', lang, m[1], p);
  if ((m = new RegExp(String.raw`^bao\s+lâu\s+(?:thì\s+)?${VI_WE}mua\s+(.+?)\s+một\s+lần$`, 'iu').exec(s))
    ?? (m = new RegExp(String.raw`^${VI_WE}(?:thường\s+)?mua\s+(.+?)\s+bao\s+lâu\s+một\s+lần$`, 'iu').exec(s))) return withItem('often', lang, m[1], p);
  if ((m = new RegExp(String.raw`^${VI_WE}(?:đã\s+|thường\s+)?mua\s+(.+?)\s+ở\s+đâu$`, 'iu').exec(s))) return withItem('where', lang, m[1], p);
  if ((m = new RegExp(String.raw`^${VI_WE}(?:có\s+)?(?:đã\s+)?mua\s+(.+?)\s+(?:không|chưa)$`, 'iu').exec(s)) && !/bao\s+nhiêu|rẻ|giá/iu.test(m[1])) {
    const r = withItem('bought', lang, m[1], p);
    return r && (r.known || p) ? r : r && { ...r, known: false, unsure: true };
  }
  return null;
}

/**
 * heard: the language a voice speaker heard (Cantonese or Mandarin). aiAvailable: Claude is there, so a question
 * about something the rules can't name, or a shop never been to, is left to it.
 */
export function runPurchaseCommand(text: string, heard?: Lang | null, aiAvailable = false, today = dayKey(new Date())): ShoppingAnswer | null {
  const r = readPurchaseAsk(text, today);
  if (!r) return null;
  // Something never bought, or a shop never been to: Claude reads it better when it's there. A price going up, or a
  // good price, only for something bought before ("has the electricity gone up?" isn't one).
  if (!r.known && (aiAvailable || r.unsure || r.ask.q === 'trend' || r.ask.q === 'good_price')) return null;
  return runPurchaseAsk({ ...r.ask, lang: asHeard(r.ask.lang, heard) }, today);
}

// ── For Claude ──────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The period Claude gave (from and to, days), named as it would be said when it's a whole one. */
export function periodFromDays(from: unknown, to: unknown, today: string): Period | null {
  const f = typeof from === 'string' && DAY.test(from) ? from : null;
  let tt = typeof to === 'string' && DAY.test(to) ? to : null;
  if (!f && !tt) return null;
  if (!tt || tt > today) tt = today;
  if (f && f > tt) return null;
  if (f === tt) {
    if (f === today) return period('today', today);
    if (f === addDays(today, -1)) return period('yesterday', today);
    return period('day', today, { day: f! });
  }
  if (f && f.endsWith('-01')) {
    const [y, mo] = f.split('-').map(Number);
    if (tt === lastOfMonth(y, mo) || (tt === today && today.startsWith(f.slice(0, 7)))) {
      if (today.startsWith(f.slice(0, 7))) return period('this_month', today);
      return { kind: 'month', from: f, to: tt };
    }
    if (f.endsWith('-01-01') && (tt === `${y}-12-31` || (tt === today && today.startsWith(String(y))))) {
      return today.startsWith(String(y)) ? period('this_year', today) : { kind: 'range', from: f, to: tt };
    }
  }
  return period('range', today, { from: f ?? undefined, to: tt });
}

/** The shopping tool's "history": Claude's question, answered from the saved trips. */
export function runPurchaseTool(args: Record<string, unknown>, lang: Lang, today = dayKey(new Date())): ShoppingAnswer | { error: string } {
  const q = args['question'];
  if (!PURCHASE_QS.includes(q as PurchaseQ)) return { error: `question must be one of ${PURCHASE_QS.join(', ')}` };
  const items = Array.isArray(args['items']) ? args['items'].filter((i): i is string => typeof i === 'string').map(cleanItem).filter(Boolean) : [];
  const item = items[0] ?? '';
  const store = typeof args['store'] === 'string' && args['store'].trim() ? args['store'].trim().slice(0, 60) : undefined;
  const category = CATEGORIES.includes(args['category'] as Category) ? (args['category'] as Category) : undefined;
  const needsItem: PurchaseQ[] = ['bought', 'last', 'often', 'amount', 'cost', 'where', 'trend', 'good_price'];
  if (needsItem.includes(q as PurchaseQ) && !item) return { error: 'items is required: the one thing asked about' };
  if (q === 'last_visit' && !store) return { error: 'store is required for last_visit' };
  const priceCents = typeof args['price'] === 'number' ? Math.round(args['price'] * 100) : undefined;
  if (q === 'good_price' && !(priceCents && priceCents > 0)) return { error: 'price is required for good_price: the price asked about, in dollars' };
  productCache.clear();
  return runPurchaseAsk({
    q: q as PurchaseQ, lang, period: periodFromDays(args['from'], args['to'], today),
    ...(item ? { item } : {}), ...(items.length > 1 ? { items } : {}), ...(store ? { store } : {}), ...(category ? { category } : {}), ...(priceCents ? { priceCents } : {}),
  }, today);
}
