/** The Shopping page's plain logic: money, months, a receipt's sums and photo sizes. No Angular, so Node tests it. */

import { t, listJoin, uiLang, type UiLang } from '../../shared/ui-lang';

/** The dates' locale for the language on screen: en-US, as ever, in HomeHub's own app. */
const LOCALE: Record<UiLang, string> = { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN', es: 'es-US' };
export const locale = (): string => LOCALE[uiLang()];

export type Category = 'produce' | 'meat' | 'dairy' | 'bakery' | 'pantry' | 'frozen' | 'snacks' | 'household' | 'personal' | 'other';

export const CATEGORY_NAME: Record<Category, string> = {
  produce: 'Fruit & vegetables', meat: 'Meat & fish', dairy: 'Dairy & eggs', bakery: 'Bakery', pantry: 'Pantry',
  frozen: 'Frozen', snacks: 'Snacks & drinks', household: 'Household', personal: 'Personal care', other: 'Other',
};

/** "$1,234.50" from cents; "−$1.00" for a saving. */
export function money(cents: number): string {
  const s = (Math.abs(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  return cents < 0 ? `−${s}` : s;
}

/** Cents from what was typed: "12.5", "$12.50", "1,234", "-1.00". Null when it isn't an amount. */
export function parseMoney(typed: string | number | null | undefined, allowNegative = false): number | null {
  if (typed === null || typed === undefined) return null;
  const t = String(typed).trim().replace(/^\$|\s|,(?=\d{3}\b)/g, '').replace(/^(-|−)\$/, '-');
  if (!/^[-−]?\d+(?:\.\d{1,2})?$|^[-−]?\.\d{1,2}$/.test(t)) return null;
  const n = Math.round(Number(t.replace('−', '-')) * 100);
  if (!Number.isFinite(n) || (!allowNegative && n < 0) || Math.abs(n) > 10_000_000) return null;
  return n;
}

/** The amount as typed into a box: "12.50", or "" for none. */
export const moneyInput = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "December 2026" from "2026-12"; short: "Dec". */
export function monthName(month: string, short = false): string {
  const [y, m] = month.split('-').map(Number);
  if (uiLang() !== 'en' && m >= 1 && m <= 12) {
    return new Date(y, m - 1, 1).toLocaleDateString(locale(), short ? { month: 'short' } : { year: 'numeric', month: 'long' });
  }
  const name = MONTHS[m - 1] ?? month;
  return short ? name.slice(0, 3) : `${name} ${y}`;
}

/** The month `n` months after (or before, when negative) "YYYY-MM". */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Today as YYYY-MM-DD, on this phone's clock. */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** "Fri, Dec 5" from "2026-12-05". */
export function dayName(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or the day. */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(min) || min < 1) return t('just now');
  if (min < 60) return t('{n} min ago', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('{n} h ago', { n: h });
  const days = Math.floor(h / 24);
  if (days === 1) return t('yesterday');
  if (days < 7) return t('{n} days ago', { n: days });
  return new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}

/**
 * Whether a receipt's lines and tax add up to its total. A few cents either way is rounding; more means a line
 * was cut off or misread, and the household should look.
 */
export function receiptCheck(lineCents: (number | null)[], taxCents: number | null, totalCents: number | null): { sum: number; off: number | null } {
  const sum = lineCents.reduce<number>((s, c) => s + (c ?? 0), 0) + (taxCents ?? 0);
  if (totalCents === null) return { sum, off: null };
  const off = totalCents - sum;
  return { sum, off: Math.abs(off) <= 5 ? 0 : off };
}

/**
 * The size to send a photo at: what Claude reads anyway (the long side at most 1568 pixels, and about 1.15
 * million pixels), so nothing bigger is uploaded for nothing. Never larger than the photo.
 */
export function photoSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, 1568 / Math.max(width, height), Math.sqrt(1_150_000 / (width * height)));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Splits "milk, eggs, bread" typed in the box; one item when there's no comma. */
export function typedItems(typed: string): string[] {
  return typed.split(/[,，、;\n]/).map((s) => s.trim()).filter(Boolean);
}

/**
 * What's typed or dictated in the add box, as items (2026-12-21): "add … to the list" left off, split at commas and
 * new lines; and when dictation ran several together with no commas ("lemon onion lime bell pepper"), that split too
 * (`run`: aisle-words.ts splitRun), offered before adding since a name like "cream cheese" may be one thing. split is
 * null when it's no different.
 */
export function typedPlan(typed: string, run: (s: string) => string[] | null): { names: string[]; split: string[] | null } {
  const t = typed.trim().replace(/[.!?。]+$/u, '')
    .replace(/^(?:please\s+)?(?:add|put)\s+/i, '')
    .replace(/\s+(?:to|on|onto)\s+(?:the|my|our)\s+(?:shopping\s+|grocery\s+)?list$/i, '')
    // 加臘腸豉油落購物清單, 把鸡蛋加到购物清单
    .replace(/^(?:請|请)?(?:把|將|将|加|買|买)(?=\p{Script=Han})/u, '').replace(/(?:加)?(?:落|到|入|進|进)?(?:個|个)?(?:購物|购物|買餸|买菜|街市)(?:清單|清单|單|单|車|车)$/u, '');
  const names = typedItems(t).map((n) => n.replace(/[.!?。]+$/u, '').trim()).filter(Boolean);
  const split = names.flatMap((n) => run(n) ?? [n]);
  return { names, split: split.length > names.length ? split : null };
}

/** How often something is bought: "every ~5 days", "every ~3 weeks", "every ~2 months". */
export function everyText(days: number): string {
  if (days <= 1) return t('every day or so');
  if (days < 12) return t('every ~{n} days', { n: days });
  if (days < 56) { const w = Math.round(days / 7); return w === 1 ? t('every ~1 week') : t('every ~{n} weeks', { n: w }); }
  const m = Math.round(days / 30);
  return m === 1 ? t('every ~1 month') : t('every ~{n} months', { n: m });
}

/** "today", "yesterday", "9 days ago". */
export function daysAgoText(days: number): string {
  return days <= 0 ? t('today') : days === 1 ? t('yesterday') : t('{n} days ago', { n: days });
}

/** "today", "1 day left", "3 days left", "may be past its best". */
export function leftText(daysLeft: number): string {
  if (daysLeft < 0) return t('may be past its best');
  if (daysLeft === 0) return t('use today');
  return daysLeft === 1 ? t('1 day left') : t('{n} days left', { n: daysLeft });
}

/** "bought today", "bought yesterday", "bought Mon", "bought Dec 1". */
export function boughtText(day: string, now = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  const then = new Date(y, m - 1, d);
  const n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - then.getTime()) / 86_400_000);
  if (n <= 0) return t('bought today');
  if (n === 1) return t('bought yesterday');
  if (n < 7) return t('bought {day}', { day: then.toLocaleDateString(locale(), { weekday: 'short' }) });
  return t('bought {day}', { day: then.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) });
}

/**
 * The Dashboard's running-low line: "Jasmine rice, eggs and 2 more" (never "and 1 more": three are named), the first
 * name as it is, the rest in lower case.
 */
export function runningLowText(names: string[], show = 2): string {
  const low = (n: string, i: number) => (i > 0 && /^[\x00-\x7f]+$/.test(n) ? n.toLowerCase() : n);
  const first = names.slice(0, names.length === show + 1 ? show + 1 : show).map(low);
  const more = names.length - first.length;
  if (more > 0) return t('{list} and {n} more', { list: listJoin(first), n: more });
  return first.length > 1 ? t('{list} and {last}', { list: listJoin(first.slice(0, -1)), last: first[first.length - 1] }) : first.join('');
}

/** The Kitchen card's Use soon line: "Fish fillet today and tofu tomorrow", two named, the rest counted. */
export function useSoonText(items: { name: string; daysLeft: number }[]): string {
  const when = (name: string, d: number) => (d <= 0 ? t('{name} today', { name }) : d === 1 ? t('{name} tomorrow', { name }) : t('{name} in {n} days', { name, n: d }));
  return runningLowText(items.map((i) => when(i.name, i.daysLeft)));
}

/** Fresh food to eat first (the backend's family/use-soon.ts). thawed: the day it came out of the freezer. */
export interface FreshItem { id: number; productId: number; name: string; day: string; keepsDays: number; daysLeft: number; freezable?: boolean; thawed?: string | null }

/** The same thing bought together, one row: "Pork belly ×3". */
export interface FreshGroup { key: string; ids: number[]; productId: number; name: string; count: number; day: string; daysLeft: number; freezable: boolean; thawed: boolean }

export function groupFresh(items: FreshItem[]): FreshGroup[] {
  const by = new Map<string, FreshGroup>();
  for (const f of items) {
    const key = `${f.productId}:${f.day}:${f.daysLeft}:${f.thawed ? 't' : ''}`;
    const g = by.get(key);
    if (g) { g.ids.push(f.id); g.count++; continue; }
    by.set(key, { key, ids: [f.id], productId: f.productId, name: f.name, count: 1, day: f.day, daysLeft: f.daysLeft, freezable: !!f.freezable, thawed: !!f.thawed });
  }
  return [...by.values()];
}

/** What's in the freezer, a line a product (the backend's freezer()). */
export interface FreezerItem { productId: number; name: string; ids: number[]; count: number; since: string; days: number; long: boolean }

/** How long it's been in: "frozen today", "frozen 5 days ago", "frozen 3 weeks ago", "frozen 3 months ago". */
export function freezerAgeText(days: number): string {
  if (days <= 0) return t('frozen today');
  if (days === 1) return t('frozen yesterday');
  if (days < 14) return t('frozen {n} days ago', { n: days });
  if (days < 60) return t('frozen {n} weeks ago', { n: Math.round(days / 7) });
  return t('frozen {n} months ago', { n: Math.round(days / 30) });
}

/** The Kitchen card's Freezer line: "Pork belly ×2, beef shank and chicken". */
export function freezerText(items: { name: string; count: number }[]): string {
  return runningLowText(items.map((i) => (i.count > 1 ? `${i.name} ×${i.count}` : i.name)));
}

/** The Kitchen card's Dinner line: "Beef stew · 2 more ideas". */
export function dinnerText(dishes: string[]): string {
  const more = dishes.length - 1;
  return more > 0 ? (more > 1 ? t('{dish} · {n} more ideas', { dish: dishes[0], n: more }) : t('{dish} · 1 more idea', { dish: dishes[0] })) : dishes[0] ?? '';
}

/** The backend's spending pace (family/shopping.ts spendingPace). */
export interface SpendingPace { paceCents: number; usualCents: number; compared: 'much-less' | 'less' | 'same' | 'more' | 'much-more' }

const paceWords = (c: SpendingPace['compared']): string => ({
  'much-less': t('a lot less than usual'), less: t('a little less than usual'), same: t('about usual'),
  more: t('a little more than usual'), 'much-more': t('a lot more than usual'),
})[c];

/** "$450" for a rough amount: to the nearest $10 from $100, the nearest dollar below. */
export function roughMoney(cents: number): string {
  const dollars = cents >= 10_000 ? Math.round(cents / 1000) * 10 : Math.round(cents / 100);
  return `$${dollars.toLocaleString('en-US')}`;
}

/** "On pace for about $450 this month, a little more than usual ($410)." */
export function paceText(p: SpendingPace): string {
  return t('On pace for about {pace} this month, {compared} ({usual}).', { pace: roughMoney(p.paceCents), compared: paceWords(p.compared), usual: roughMoney(p.usualCents) });
}

// ── Shop mode: the list by part of the store (2026-12-19) ──────────────────────────

/** The order a store is usually walked: fresh food first, the middle aisles, then the rest (backend family/aisles.ts). */
export const AISLE_ORDER: readonly Category[] = ['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];
export const AISLE_ICON: Record<Category, string> = {
  produce: '🥬', bakery: '🥖', meat: '🥩', dairy: '🥚', frozen: '🧊', pantry: '🫙', snacks: '🥤', household: '🧽', personal: '🧴', other: '🛍️',
};

/** What it cost last time (backend family/aisles.ts LastPrice): a pound's, one's, or the receipt line's. */
export interface LastPrice {
  cents: number; per: 'lb' | 'each' | 'line'; lineCents: number; store: string | null; day: string;
  /** How the receipt weighed or counted it ('oz', 'kg'…); the cart starts in it. */
  unit?: string | null;
}
/** What a price in the cart is for: one, or a pound, ounce or kilogram. */
export type CartUnit = 'each' | 'lb' | 'oz' | 'kg';
export const CART_UNITS: readonly CartUnit[] = ['each', 'lb', 'oz', 'kg'];
/** Pounds in one of each weight. */
const POUNDS: Record<Exclude<CartUnit, 'each'>, number> = { lb: 1, oz: 1 / 16, kg: 2.20462 };
const weighed = (u: string | null | undefined): u is Exclude<CartUnit, 'each'> => u === 'lb' || u === 'oz' || u === 'kg';
/**
 * The price book for one thing (backend family/aisles.ts PriceBook), in the unit of its last price: the lowest paid,
 * how many times, the usual range, and the cheapest shop when it's been bought at two or more.
 */
export interface PriceBook { low: number; times: number; usual: { low: number; high: number } | null; cheapest: { store: string; cents: number } | null }
export interface ShopItem {
  id: number; name: string; ticked: boolean; aisle?: Category | null; lastCents?: number | null; reason?: string | null; last?: LastPrice | null;
  book?: PriceBook | null;
  /** In the cart, typed in the shop. */
  cartQuantity?: number | null; cartPriceCents?: number | null; cartUnit?: CartUnit | null;
  /** When it went in the cart. */
  tickedAt?: string | null;
  /** Set aside at another shop, waiting for its receipt: not in this cart. */
  held?: { store: string; day: string } | null;
}
export interface Aisle<T extends ShopItem> { aisle: Category; name: string; icon: string; left: T[]; all: number }

/** What's still to get, by aisle in walking order (the household's store's, when set), each in the list's order; aisles with nothing left are dropped. */
export function aisleGroups<T extends ShopItem>(items: readonly T[], order: readonly Category[] | null = null): Aisle<T>[] {
  return (order?.length === AISLE_ORDER.length ? order : AISLE_ORDER).map((a) => {
    const here = items.filter((i) => (i.aisle ?? 'other') === a);
    return { aisle: a, name: aisleName(a), icon: AISLE_ICON[a], left: here.filter((i) => !i.ticked), all: here.length };
  }).filter((g) => g.left.length);
}

/** "Fruit & vegetables done ✓" when ticking this one finished its aisle; null otherwise. */
export function aisleDone(items: readonly ShopItem[], ticked: ShopItem): string | null {
  const a = ticked.aisle ?? 'other';
  const here = items.filter((i) => (i.aisle ?? 'other') === a);
  return here.length > 1 && here.every((i) => i.ticked || i.id === ticked.id) ? t('{aisle} done ✓', { aisle: aisleName(a) }) : null;
}

/** "about $28.74 left" from the last prices of what's left; '' when none has a price. */
export function toGoText(items: readonly ShopItem[]): string {
  // A price typed ahead (the price panel) counts over last time's.
  const cost = (i: ShopItem) => (i.cartPriceCents != null ? cartLine(i) : i.last?.lineCents ?? i.lastCents ?? null);
  const priced = items.filter((i) => !i.ticked && cost(i) !== null);
  return priced.length ? t('about {amount} left', { amount: money(priced.reduce((s, i) => s + cost(i)!, 0)) }) : '';
}

/** What's still to get should roughly cost: a price typed ahead, else last time's; null when none has a price. */
export function toGoCents(items: readonly ShopItem[]): number | null {
  const cost = (i: ShopItem) => (i.cartPriceCents != null ? cartLine(i) : i.last?.lineCents ?? i.lastCents ?? null);
  const priced = items.filter((i) => !i.ticked && cost(i) !== null);
  return priced.length ? priced.reduce((s, i) => s + cost(i)!, 0) : null;
}

/**
 * The trip's budget in Shop mode (2026-12-21): what's left of it after what's in the cart, and whether the rest of
 * the list (at last time's prices) looks like going over. ok: false once it's over, or heading over.
 */
export function budgetText(budgetCents: number, cartCents: number, toGo: number | null): { text: string; ok: boolean } {
  const left = budgetCents - cartCents;
  if (left < 0) return { text: t('{over} over your {budget} budget', { over: money(-left), budget: money(budgetCents) }), ok: false };
  if (toGo !== null && toGo > left) return { text: t('{left} left of {budget} · the rest is about {rest}', { left: money(left), budget: money(budgetCents), rest: money(toGo) }), ok: false };
  return { text: t('{left} left of {budget}', { left: money(left), budget: money(budgetCents) }), ok: true };
}

/**
 * Checking the till without reading the receipt (2026-12-21): the receipt's total, typed at Done shopping, against
 * what the cart came to. A few cents (or 1%) either way is the same. unpriced: names in the cart with no price, which
 * may explain a receipt that's more.
 */
export function tillCheck(cartCents: number, receiptCents: number, unpriced: readonly string[]): { text: string; ok: boolean } {
  const diff = receiptCents - cartCents;
  if (Math.abs(diff) <= Math.max(5, Math.round(cartCents / 100))) return { text: t('✓ Matches your cart ({cart}).', { cart: money(cartCents) }), ok: true };
  if (diff > 0) {
    const names = listJoin(unpriced.slice(0, 4));
    const why = unpriced.length
      ? (unpriced.length > 4 ? t('Not priced in the cart: {names} and {n} more.', { names, n: unpriced.length - 4 }) : t('Not priced in the cart: {names}.', { names }))
      : t('Tax, or something rung up twice? Check the receipt.');
    return { text: t('The receipt is {diff} more than your cart ({cart}). {why}', { diff: money(diff), cart: money(cartCents), why }), ok: false };
  }
  return { text: t('The receipt is {diff} less than your cart ({cart}): a sale, or something not rung up?', { diff: money(-diff), cart: money(cartCents) }), ok: false };
}

/** "$3.49/lb", "$0.99 each", "$1.99": a last price as Shop mode shows it. */
export function lastPriceText(l: LastPrice): string {
  const price = money(l.cents);
  return l.per === 'lb' ? t('{price}/lb', { price }) : l.per === 'each' ? t('{price} each', { price }) : t('{price} total', { price });
}

/** "last time at H Mart": under a last price. */
export function lastPriceNote(l: LastPrice): string {
  return l.store ? t('last time at {store}', { store: l.store }) : t('last time');
}

/** A price in the unit the price book keeps it in: a pound's, or one's. */
const bookPrice = (cents: number, l: LastPrice) => (l.per === 'lb' ? t('{price}/lb', { price: money(cents) }) : money(cents));

/**
 * Is it a good price? (2026-12-21) A price typed in the shop against what this household has paid: the lowest yet,
 * under or over the usual range, or, with too few prices for a range, against last time; and a shop where it's been
 * cheaper (10% or more). Null when there's nothing to say, or the price is in a unit it can't be compared in.
 */
export function priceVerdict(i: ShopItem, unit: CartUnit, cents: number): { text: string; good: boolean } | null {
  const l = i.last, b = i.book;
  if (!l || cents <= 0) return null;
  const v = l.per === 'lb' ? (weighed(unit) ? Math.round(cents / POUNDS[unit]) : null) : unit === 'each' ? cents : null;
  if (v === null) return null;
  let text = '', good = false;
  if (b && b.times >= 2 && v < b.low) { text = t('👍 The lowest you’ve paid'); good = true; }
  else if (b && b.times >= 2 && v === b.low) { text = t('👍 As low as you’ve paid'); good = true; }
  else if (b?.usual && v < b.usual.low) { text = t('👍 A good price: you usually pay {range}', { range: range(b.usual, l) }); good = true; }
  else if (b?.usual && v > Math.round(b.usual.high * 1.1)) text = t('More than usual: you usually pay {range}', { range: range(b.usual, l) });
  else if (!b?.usual && v >= Math.round(l.cents * 1.15)) text = t('{n}% more than last time ({price})', { n: Math.round((v / l.cents - 1) * 100), price: bookPrice(l.cents, l) });
  else if (!b?.usual && v <= Math.round(l.cents * 0.9)) { text = t('👍 Less than last time ({price})', { price: bookPrice(l.cents, l) }); good = true; }
  const c = b?.cheapest;
  if (c && c.cents <= v * 0.9) text = `${text ? `${text} · ` : ''}${t('cheaper at {store} ({price})', { store: c.store, price: bookPrice(c.cents, l) })}`;
  return text ? { text, good } : null;
}
const range = (u: { low: number; high: number }, l: LastPrice) => (u.low === u.high ? bookPrice(u.low, l)
  : l.per === 'lb' ? t('{low}–{high}/lb', { low: money(u.low), high: money(u.high) }) : `${money(u.low)}–${money(u.high)}`);

/** "usually $3.29–$3.49 · cheapest at 99 Ranch ($3.29)": under a last price, before one's typed. '' when there's nothing. */
export function bookNote(i: ShopItem): string {
  const l = i.last, b = i.book;
  if (!l || !b) return '';
  const parts = [b.usual ? t('usually {range}', { range: range(b.usual, l) }) : ''];
  if (b.cheapest && b.cheapest.cents < l.cents) parts.push(t('cheaper at {store} ({price})', { store: b.cheapest.store, price: bookPrice(b.cheapest.cents, l) }));
  return parts.filter(Boolean).join(' · ');
}

/** In the cart: as typed, else as last time's receipt weighed it (pounds, or its ounces or kilograms), else a count. */
export const cartUnit = (i: ShopItem): CartUnit =>
  i.cartUnit ?? (i.last?.per === 'lb' ? (weighed(i.last.unit) ? i.last.unit : 'lb') : 'each');

/** Last time's price in this unit, in cents: a pound's as an ounce's or kilogram's; null when it can't be. */
export function lastIn(l: LastPrice | null | undefined, unit: CartUnit): number | null {
  if (!l) return null;
  if (l.per === 'lb') return weighed(unit) ? Math.round(l.cents * POUNDS[unit]) : null;
  return unit === 'each' ? l.cents : null;
}

/**
 * A deal typed in the price box (2026-12-21): "3/2", "3 for 2", "3 for $2.00", "3/$5" is 3 for $2, and so on. One's
 * price is kept to a hundredth of a cent so the line comes to the deal's total exactly ($2.00, not $2.01). Null when
 * it isn't a deal.
 */
export function parseDeal(typed: string): { count: number; totalCents: number; eachCents: number } | null {
  const m = /^\s*(\d{1,2})\s*(?:\/|for|個|个|隻|只|cho)\s*\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:元|蚊)?\s*$/i.exec(typed);
  if (!m) return null;
  const count = Number(m[1]), totalCents = parseMoney(m[2]);
  if (count < 2 || totalCents === null || totalCents <= 0) return null;
  return { count, totalCents, eachCents: Math.round((totalCents / count) * 100) / 100 };
}

/** "3 for $2.00" under a line priced by a deal (one's price not whole cents); '' otherwise. */
export function dealText(i: ShopItem): string {
  const c = i.cartPriceCents, q = i.cartQuantity ?? 1;
  if (c == null || Number.isInteger(c) || !Number.isInteger(q) || q < 2) return '';
  return t('{n} for {total}', { n: q, total: money(Math.round(c * q)) });
}

/** "$3.99/lb", "$1.29": a price in the cart's unit. */
export const unitPriceText = (cents: number, unit: CartUnit): string => {
  const price = money(cents);
  return unit === 'each' ? price : unit === 'lb' ? t('{price}/lb', { price }) : unit === 'oz' ? t('{price}/oz', { price }) : t('{price}/kg', { price });
};

/** A cart unit as Shop mode's unit button shows it: "each", "lb", "oz", "kg". */
export const unitWord = (unit: CartUnit): string => (unit === 'each' ? t('each') : unit === 'lb' ? t('lb') : unit === 'oz' ? t('oz') : t('kg'));

/** What a price is for, in the unit menu: "each", "per lb". */
export const unitChoice = (unit: CartUnit): string => (unit === 'each' ? t('each') : unit === 'lb' ? t('per lb') : unit === 'oz' ? t('per oz') : t('per kg'));

/** Why something's on the list, as HomeHub sends it ("running low", "for Beef stew"), in the language on screen. */
export function reasonText(reason: string | null | undefined): string {
  if (!reason) return '';
  if (reason === 'running low') return t('running low');
  const dish = /^for (.+)$/.exec(reason);
  return dish ? t('for {dish}', { dish: dish[1] }) : reason;
}

/** How many, as typed or 1; pounds start at 1 too. */
export const cartQuantity = (i: ShopItem): number => i.cartQuantity ?? 1;

/** One line in the cart: price × how many, in cents; null without a price. */
export function cartLine(i: ShopItem): number | null {
  return i.cartPriceCents == null ? null : Math.round(i.cartPriceCents * cartQuantity(i));
}

/** The cart so far: what's priced, and how many in it have no price yet. */
export function cartSubtotal(items: readonly ShopItem[]): { cents: number; unpriced: number } {
  const inCart = items.filter((i) => i.ticked && !i.held);
  return { cents: inCart.reduce((s, i) => s + (cartLine(i) ?? 0), 0), unpriced: inCart.filter((i) => cartLine(i) === null).length };
}

/** The sales tax rate typed in the cart, in percent (8.875 for 8.875%): above 0 and at most 25, else null. */
export function parseTaxRate(typed: string | number | null | undefined): number | null {
  const n = Number(String(typed ?? '').trim().replace(/%$/, '').trim());
  return String(typed ?? '').trim() && Number.isFinite(n) && n > 0 && n <= 25 ? Math.round(n * 1000) / 1000 : null;
}

/** The tax on a subtotal at a rate, to the cent; null with no rate. */
export function cartTax(cents: number, rate: number | null): number | null {
  return rate === null ? null : Math.round((cents * rate) / 100);
}

const TAX_RATE_KEY = 'homehub.shop.tax-rate';
/** The rate kept on this phone from the last time it was typed, for the next trip. */
export function savedTaxRate(): number | null {
  try { return parseTaxRate(localStorage.getItem(TAX_RATE_KEY)); } catch { return null; }
}
export function saveTaxRate(rate: number | null): void {
  try { if (rate === null) localStorage.removeItem(TAX_RATE_KEY); else localStorage.setItem(TAX_RATE_KEY, String(rate)); } catch { /* private browsing */ }
}

/** How far − and + go: 1 for a count or ounces, ¼ for pounds (deli by the quarter pound) and kilograms. */
export function quantityStep(u: CartUnit | null | undefined): number { return u === 'lb' || u === 'kg' ? 0.25 : 1; }

/** The next quantity: ± 1 for a count or ounces (1–99), ± ¼ for pounds and kilograms. */
export function stepQuantity(i: ShopItem, dir: 1 | -1): number {
  const step = quantityStep(cartUnit(i)), min = step, q = cartQuantity(i);
  // − at the least there is takes it out: 0, and it goes back on the list.
  if (dir < 0 && q <= min) return 0;
  return Math.min(99, Math.max(min, snapQuantity(q, dir, step)));
}

/** One step up or down, to the next whole step: 1.3 lb goes to 1.5 or 1.25, a weight off the scale onto the quarters. */
export function snapQuantity(q: number, dir: 1 | -1, step: number): number {
  const n = Math.round((q / step) * 1000) / 1000;
  const next = dir > 0 ? Math.floor(n) + 1 : Math.ceil(n) - 1;
  return Math.round(next * step * 100) / 100;
}

/** "1½", "2", "¾", "1.3": a quantity as shown, quarters as fractions. */
export function quantityText(q: number): string {
  const whole = Math.floor(q), frac = Math.round((q - whole) * 100) / 100;
  if (frac === 0) return String(whole);
  const f = ({ 0.25: '¼', 0.5: '½', 0.75: '¾' } as Record<number, string>)[frac];
  if (f) return whole ? `${whole}${f}` : f;
  return String(q);
}

/** What's in the cart, the latest put in first (the one just picked up, to price, is at the top). */
export function cartItems<T extends ShopItem>(items: readonly T[]): T[] {
  return items.filter((i) => i.ticked && !i.held).sort((a, b) => (b.tickedAt ?? '').localeCompare(a.tickedAt ?? '') || b.id - a.id);
}

/** A receipt line as checked against the cart. */
export interface CheckLine { name: string; priceCents: number | null; quantity: number | null; unit: string | null; listItemId: number | null }
export interface CartIssue { id: number; name: string; kind: 'more' | 'less' | 'twice' | 'count' | 'missing'; text: string }

/**
 * The receipt against what was typed in the shop: only what's different, for each item in the cart with a price:
 * charged more or less (by the pound for one weighed, when the receipt prints its weight), rung up twice, a
 * different count, or not on the receipt. A few cents or 3% either way is taken as the same.
 */
export function cartCheck(items: readonly ShopItem[], lines: readonly CheckLine[]): { issues: CartIssue[]; checked: number } {
  const issues: CartIssue[] = [];
  let checked = 0;
  const off = (a: number, b: number) => Math.abs(a - b) > Math.max(5, Math.round(b * 0.03));
  const key = (n: string) => n.trim().toLowerCase();
  for (const c of items.filter((x) => x.ticked && x.cartPriceCents != null)) {
    const saw = c.cartPriceCents!, u = cartUnit(c), q = cartQuantity(c);
    const issue = (kind: CartIssue['kind'], text: string) => issues.push({ id: c.id, name: c.name, kind, text });
    const l = lines.find((x) => x.listItemId === c.id && x.priceCents !== null);
    if (!l) { issue('missing', t('Not found on the receipt')); continue; }
    const charged = l.priceCents!;
    if (lines.some((x) => x !== l && x.priceCents === charged && key(x.name) === key(l.name)) && !(u === 'each' && q > 1)) {
      issue('twice', t('Rang up twice ({price} each time)', { price: money(charged) }));
      continue;
    }
    let mine: number | null = null, theirs: number | null = null;
    if (weighed(u)) {
      // By weight: compared per unit, and only when the receipt says how much it weighed.
      if (l.quantity && weighed(l.unit)) { mine = saw; theirs = Math.round(charged / (l.quantity * POUNDS[l.unit]) * POUNDS[u]); }
    } else if (l.quantity && l.unit !== null && !weighed(l.unit) && Math.round(l.quantity) !== q) {
      checked++;
      issue('count', t('Charged for {n}, you have {q}', { n: l.quantity, q }));
      continue;
    } else { mine = saw * q; theirs = charged; }
    if (mine === null || theirs === null) continue;
    checked++;
    if (!off(theirs, mine)) continue;
    const say = (c: number) => (weighed(u) ? unitPriceText(c, u) : money(c));
    issue(theirs > mine ? 'more' : 'less', t('Charged {theirs}, you saw {mine}', { theirs: say(theirs), mine: say(mine) }));
  }
  return { issues, checked };
}

// ── Sending the list, and spending as a spreadsheet (2026-12-21) ──

/** Where anyone can open a shared list: the shopping try-out on GitHub Pages. */
export const TRYOUT_URL = 'https://foodisready.github.io/homehub/shopping/';
const SHARE_MOST = 60;

/** A link that opens these on the try-out's list ("#add=Milk,Eggs"), each name kept whole. */
export function shareLink(base: string, names: readonly string[]): string {
  return `${base}#add=${names.slice(0, SHARE_MOST).map((n) => encodeURIComponent(n.trim().slice(0, 80))).join(',')}`;
}

/** What Send list sends: the names on one line, so pasting it into HomeHub's add box adds each, and the link. */
export function shareText(names: readonly string[], link: string): string {
  return `${t('Shopping list: {names}', { names: listJoin(names.slice(0, SHARE_MOST)) })}\n\n${t('Tick it off on your phone: {link}', { link })}`;
}

/** The names in a shared link's "#add=…", or null when it isn't one. */
export function sharedNames(hash: string): string[] | null {
  const m = /^#add=(.+)$/.exec(hash);
  if (!m) return null;
  const seen = new Set<string>(), out: string[] = [];
  for (const part of m[1].split(',')) {
    let n: string;
    try { n = decodeURIComponent(part).replace(/\s+/g, ' ').trim().slice(0, 80); } catch { continue; }
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
    if (out.length >= SHARE_MOST) break;
  }
  return out.length ? out : null;
}

export interface CsvTrip {
  day: string; store: string | null; kind?: 'groceries' | 'dining' | 'online'; totalCents: number; taxCents?: number | null; tipCents?: number | null;
  items: { name: string; priceCents: number | null; quantity: number | null; category: Category | null; unit?: string | null }[];
}

const cell = (v: string | number | null | undefined): string => {
  const s = v === null || v === undefined ? '' : String(v);
  // A leading =, +, - or @ would be read as a formula by a spreadsheet.
  const safe = /^[=+\-@]/.test(s) && typeof v === 'string' ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));

/**
 * Spending as a spreadsheet (.csv): a row for each thing bought, with its trip's day, shop and total, and a row for a
 * trip with nothing itemized, tax or a tip. Opens in Excel, Numbers and Google Sheets.
 */
export function tripsCsv(trips: readonly CsvTrip[]): string {
  const rows: (string | number | null)[][] = [['Date', 'Shop', 'Kind', 'Item', 'Aisle', 'Quantity', 'Unit', 'Price', 'Trip total']];
  for (const t of [...trips].sort((a, b) => a.day.localeCompare(b.day))) {
    const kind = t.kind === 'dining' ? 'Eating out' : t.kind === 'online' ? 'Online order' : 'Groceries';
    const base = [t.day, t.store ?? '', kind];
    for (const i of t.items) rows.push([...base, i.name, i.category ? CATEGORY_NAME[i.category] : '', i.quantity, i.unit ?? '', dollars(i.priceCents), dollars(t.totalCents)]);
    if (t.taxCents) rows.push([...base, 'Tax', '', null, '', dollars(t.taxCents), dollars(t.totalCents)]);
    if (t.tipCents) rows.push([...base, 'Tip', '', null, '', dollars(t.tipCents), dollars(t.totalCents)]);
    if (!t.items.length && !t.taxCents && !t.tipCents) rows.push([...base, '', '', null, '', '', dollars(t.totalCents)]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** An aisle's name as Shop mode heads it: "Anything else" for other. */
export const aisleName = (a: Category): string => (a === 'other' ? t('Anything else') : t(CATEGORY_NAME[a]));

/** The store's order with one part moved up (-1) or down (1). */
export function moveAisle(order: readonly Category[], a: Category, dir: -1 | 1): Category[] {
  const out = [...order], i = out.indexOf(a), j = i + dir;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** A cart set aside at one shop while going on to another (ShopItem.held), waiting for its receipt. */
export interface WaitingTrip { key: string; store: string; day: string; ids: number[]; names: string[]; cents: number; unpriced: number }

/** The key Done shopping is opened for: one shop's set-aside cart. */
export const heldKey = (h: { store: string; day: string }): string => `${h.day}|${h.store.trim().toLowerCase()}`;

/** What's set aside, by shop and day, oldest first: each with what its cart came to (as Shop mode added it up). */
export function waitingTrips(items: readonly ShopItem[]): WaitingTrip[] {
  const by = new Map<string, WaitingTrip>();
  for (const i of items) {
    if (!i.ticked || !i.held) continue;
    const k = heldKey(i.held);
    const w = by.get(k) ?? { key: k, store: i.held.store, day: i.held.day, ids: [], names: [], cents: 0, unpriced: 0 };
    w.ids.push(i.id); w.names.push(i.name);
    const c = cartLine(i);
    if (c === null) w.unpriced++; else w.cents += c;
    by.set(k, w);
  }
  return [...by.values()].sort((a, b) => a.day.localeCompare(b.day) || a.store.localeCompare(b.store));
}

/**
 * The list as Done shopping sees it for one of them: for a set-aside cart ('<key>'), its items are the cart and the
 * rest in the cart aren't; for the cart in hand (null), what's set aside isn't in it.
 */
export function itemsForDone<T extends ShopItem>(items: readonly T[], key: string | null): T[] {
  return items.map((i) => {
    if (key && i.held && heldKey(i.held) === key) return { ...i, held: null };
    if (i.held || (key && i.ticked)) return { ...i, ticked: false, held: null };
    return i;
  });
}
