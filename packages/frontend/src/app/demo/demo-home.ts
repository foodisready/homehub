/**
 * The shopping try-out on GitHub Pages (2026-12-20): a stand-in for HomeHub's shopping API that lives in the
 * visitor's browser, so the real Shopping page and Shop mode run with no HomeHub. It keeps the list, the cart and
 * the trips typed at Done shopping, says what each thing cost last time from those trips, and adds up Spending, as
 * the backend's family/shopping.ts and family/prices.ts do in a simpler way. Nothing is sent anywhere.
 * "Save my list" writes it to a file (`exportFile`) that HomeHub's Shopping page imports (features/shopping/shopping-import.ts).
 */
import type { Category, CartUnit, LastPrice, PriceBook } from '../features/shopping/shopping-logic';
import type { ImportPlan } from '../features/shopping/shopping-import';
import { t } from '../shared/ui-lang';
import { RETURN_CHOICES, storeKey } from '../features/shopping/returns-logic';
import { SHOPPING_VERSION } from './version';

export interface DemoItem {
  id: number; name: string; addedAt: string; ticked: boolean; tickedAt: string | null;
  cartQuantity: number | null; cartPriceCents: number | null; cartUnit: CartUnit | null;
  /** Set aside at one shop while going on to another, waiting for its receipt. */
  held?: { store: string; day: string } | null;
}
export interface DemoTripItem {
  name: string; priceCents: number | null; quantity: number | null; category: Category | null; unit: string | null;
  /** Taken back to the shop (the trip's total lowered by its price) or kept, from Can still return (returns-logic.ts). */
  ret?: 'returned' | 'kept';
}
export interface DemoTrip {
  id: number; day: string; store: string | null; totalCents: number; taxCents: number | null; source: 'typed' | 'receipt';
  kind: 'groceries' | 'dining' | 'online'; tipCents: number | null; items: DemoTripItem[];
  /** An order brought in from Amazon's file: its order number, so the same file again adds nothing (2026-12-24). */
  orderRef?: string | null;
  /** From Try with a sample list: shown, but never saved to the file for HomeHub. */
  sample?: boolean;
}
export interface DemoState {
  nextId: number; items: DemoItem[]; trips: DemoTrip[];
  /** Running low's Not yet and Don't suggest, by name (sameKey). */
  products?: Record<string, { remind?: 'yes' | 'never'; snoozeUntil?: string }>;
  /** Moved to another part of the store in Shop mode, by name (sameKey). */
  aisles?: Record<string, Category>;
  /** The visitor's store's order of its parts; missing for the usual one. */
  aisleOrder?: Category[] | null;
  /** The Kitchen tab's marks (demo-kitchen.ts): a trip's thing used, in the freezer, thrown out or taken out. */
  kitchen?: KitchenMark[];
  /** How many days each shop gives for returns, by storeKey (returns-logic.ts); 0: don't track. */
  returnDays?: Record<string, number>;
}
/** key: the trip's day and the thing's name (demo-kitchen.ts markKey); at: the day it was marked. */
export interface KitchenMark { key: string; done: 'used' | 'frozen' | 'wasted' | 'out'; at: string }

export const emptyState = (): DemoState => ({ nextId: 1, items: [], trips: [] });

type Guess = (name: string) => Category | null;

const POUNDS: Record<string, number> = { lb: 1, kg: 2.20462, oz: 1 / 16 };
const today = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** What it cost last time: the newest trip with a price for it. Per pound when weighed, per one for several, else the line. */
export function lastPrice(name: string, trips: readonly DemoTrip[]): LastPrice | null {
  const key = sameKey(name);
  const newest = [...trips].filter((t) => t.kind === 'groceries').sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
  for (const t of newest) {
    const l = t.items.find((i) => sameKey(i.name) === key && i.priceCents !== null && i.priceCents > 0);
    if (!l) continue;
    const line = l.priceCents!;
    const lbs = l.unit && POUNDS[l.unit] && l.quantity ? l.quantity * POUNDS[l.unit] : null;
    if (lbs) return { cents: Math.round(line / lbs), per: 'lb', lineCents: line, store: t.store, day: t.day, unit: l.unit };
    if (l.unit === 'each' && l.quantity && Number.isInteger(l.quantity) && l.quantity > 1) {
      return { cents: Math.round(line / l.quantity), per: 'each', lineCents: line, store: t.store, day: t.day, unit: 'each' };
    }
    return { cents: line, per: 'line', lineCents: line, store: t.store, day: t.day, unit: l.unit };
  }
  return null;
}

/** Which part of the store: as a trip filed it, else guessed from the name. */
function aisleOf(name: string, trips: readonly DemoTrip[], guess: Guess, moved: DemoState['aisles'] = {}): Category {
  const key = sameKey(name);
  if (moved?.[key]) return moved[key];
  for (const t of trips) for (const i of t.items) if (i.category && sameKey(i.name) === key) return i.category;
  return guess(name) ?? 'other';
}

/** GET /api/shopping, as the Shopping page expects it. */
export function view(s: DemoState, guess: Guess, now = new Date()) {
  const items = s.items.map((i) => {
    const last = lastPrice(i.name, s.trips);
    const book = bookOf(pricesOf(sameKey(i.name), s.trips, today(now)), last?.per);
    return { ...i, addedBy: null, tickedBy: null, reason: null, aisle: aisleOf(i.name, s.trips, guess, s.aisles), lastCents: last?.lineCents ?? null, last, book };
  });
  const open = items.filter((i) => !i.ticked);
  const priced = open.filter((i) => i.lastCents !== null);
  return {
    items,
    usual: [] as string[],
    stores: [...new Set(s.trips.map((t) => t.store).filter((x): x is string => !!x))],
    due: dueItems(s, today(now)),
    estimate: { cents: priced.reduce((a, i) => a + i.lastCents!, 0), priced: priced.length, unpriced: open.length - priced.length },
    receipts: { canRead: false, plan: false, privacy: null },
    aisleOrder: s.aisleOrder ?? null,
  };
}

/** Adds what isn't on the list already: the names added, and those already there. */
export function addItems(s: DemoState, names: readonly string[], now = new Date()): { state: DemoState; added: string[]; already: string[] } {
  const items = [...s.items];
  let nextId = s.nextId;
  const added: string[] = [], already: string[] = [];
  for (const said of names) {
    const name = said.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) continue;
    const on = items.find((i) => sameKey(i.name) === sameKey(name));
    if (on) { already.push(on.name); continue; }
    if (items.length >= 200) throw new Error(t('The list can hold 200 items.'));
    items.push({ id: nextId++, name, addedAt: now.toISOString(), ticked: false, tickedAt: null, cartQuantity: null, cartPriceCents: null, cartUnit: null });
    added.push(name);
  }
  return { state: { ...s, items, nextId }, added, already };
}

/** PATCH /api/shopping/items/:id: ticked, a new name, or the cart's quantity, price and unit. */
export function changeItem(s: DemoState, id: number, c: { ticked?: boolean; name?: string; quantity?: number | null; priceCents?: number | null; unit?: CartUnit | null; aisle?: Category; held?: { store?: unknown; day?: unknown } | null }, now = new Date()): DemoState {
  const it = s.items.find((i) => i.id === id);
  if (!it) throw new Error(t('That item isn’t on the list any more.'));
  if (c.aisle !== undefined) {
    if (!AISLES.includes(c.aisle)) throw new Error(t('That part of the store isn’t known.'));
    s = { ...s, aisles: { ...s.aisles, [sameKey(it.name)]: c.aisle } };
  }
  let held: { store: string; day: string } | null | undefined;
  if (c.held === null) held = null;
  else if (c.held !== undefined) {
    const store = typeof c.held.store === 'string' ? c.held.store.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
    const day = typeof c.held.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.held.day) ? c.held.day : '';
    if (!store || !day) throw new Error(t('Say which shop it was bought at.'));
    if (!(c.ticked ?? it.ticked)) throw new Error(t('Only what’s in the cart can be set aside.'));
    held = { store, day };
  }
  return { ...s, items: s.items.map((i) => (i.id !== id ? i : {
    ...i,
    ...(typeof c.name === 'string' && c.name.trim() ? { name: c.name.trim().slice(0, 80) } : {}),
    ...(typeof c.ticked === 'boolean' ? { ticked: c.ticked, tickedAt: c.ticked ? now.toISOString() : null, ...(c.ticked ? {} : { held: null }) } : {}),
    ...(held !== undefined ? { held } : {}),
    ...(c.quantity !== undefined ? { cartQuantity: c.quantity } : {}),
    ...(c.priceCents !== undefined ? { cartPriceCents: c.priceCents } : {}),
    ...(c.unit !== undefined ? { cartUnit: c.unit } : {}),
  })) };
}

const AISLES: readonly Category[] = ['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];

/** PUT /api/shopping/aisle-order: the visitor's store's order (each part once), or null for the usual one. */
export function setAisleOrder(s: DemoState, order: unknown): DemoState {
  if (order === null || order === undefined) return { ...s, aisleOrder: null };
  if (!Array.isArray(order) || order.length !== AISLES.length || !AISLES.every((a) => order.includes(a))) throw new Error(t('The order must have each part of the store once.'));
  return { ...s, aisleOrder: order as Category[] };
}

export function removeItem(s: DemoState, id: number): DemoState {
  return { ...s, items: s.items.filter((i) => i.id !== id) };
}

/** POST /api/shopping/trips: what Done shopping saves. Without lines, the cart's typed prices are its lines. What was bought comes off the list. */
export function saveTrip(s: DemoState, b: Record<string, unknown>, now = new Date()): { state: DemoState; trip: DemoTrip } {
  const day = String(b['day'] ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new Error(t('The day isn’t a date.'));
  if (day > today(new Date(now.getTime() + 86_400_000))) throw new Error(t('The day is in the future.'));
  const totalCents = Number(b['totalCents']);
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error(t('The total isn’t an amount.'));
  const kind = b['kind'] === 'dining' ? 'dining' : 'groceries';
  const bought = kind === 'groceries' && Array.isArray(b['bought']) ? new Set((b['bought'] as unknown[]).map(Number)) : new Set<number>();
  const onList = s.items.filter((i) => bought.has(i.id));
  const items: DemoTripItem[] = kind === 'dining' ? [] : Array.isArray(b['items'])
    ? (b['items'] as Record<string, unknown>[]).filter((i) => String(i['name'] ?? '').trim()).map((i) => ({
      name: String(i['name']).trim(), priceCents: typeof i['priceCents'] === 'number' ? i['priceCents'] : null,
      quantity: typeof i['quantity'] === 'number' ? i['quantity'] : null, category: (i['category'] as Category) ?? null, unit: typeof i['unit'] === 'string' ? i['unit'] : null }))
    : onList.map((i) => {
      const q = i.cartQuantity, c = i.cartPriceCents;
      const weighed = i.cartUnit === 'lb' || i.cartUnit === 'oz' || i.cartUnit === 'kg';
      return { name: i.name, priceCents: c === null ? null : Math.round(c * (q ?? 1)), quantity: q ?? (weighed && c !== null ? 1 : null), category: s.aisles?.[sameKey(i.name)] ?? null, unit: weighed ? i.cartUnit : q !== null && q > 1 ? 'each' : null };
    });
  const tax = b['taxCents'], tip = b['tipCents'];
  const trip: DemoTrip = {
    id: s.nextId, day, store: typeof b['store'] === 'string' && b['store'].trim() ? b['store'].trim().slice(0, 60) : null, totalCents,
    taxCents: typeof tax === 'number' ? tax : null, source: b['source'] === 'receipt' ? 'receipt' : 'typed', kind,
    tipCents: kind === 'dining' && typeof tip === 'number' ? tip : null, items,
  };
  return { state: { ...s, nextId: s.nextId + 1, trips: [...s.trips, trip], items: s.items.filter((i) => !bought.has(i.id)) }, trip };
}

/** POST /api/shopping/orders/import: Amazon orders read on the phone (amazon-orders.ts), each once by order number and kind. */
export function importOrders(s: DemoState, raw: unknown, now = new Date()): { state: DemoState; added: number; already: number } {
  if (!Array.isArray(raw) || !raw.length) throw new Error(t('There are no orders to bring in.'));
  let state = s, added = 0, already = 0;
  for (const o of raw as Record<string, unknown>[]) {
    const ref = typeof o['orderRef'] === 'string' ? o['orderRef'].trim().slice(0, 60) : '';
    const kind = o['kind'] === 'groceries' ? 'groceries' : 'online';
    if (!ref) throw new Error(t('An order has no order number.'));
    if (state.trips.some((x) => x.orderRef === ref && x.kind === kind)) { already++; continue; }
    const r = saveTrip(state, { ...o, kind: 'groceries', bought: [], source: 'typed' }, now);
    state = { ...state, nextId: r.state.nextId, trips: [...state.trips, { ...r.trip, kind, orderRef: ref }] };
    added++;
  }
  return { state, added, already };
}

// ── Can still return (returns-logic.ts) ─────────────────────────

/** PUT /api/shopping/returns/window: how long a shop gives, 14, 30 or 90 days, or 0 for don't track. */
export function setReturnDays(s: DemoState, store: unknown, days: unknown): DemoState {
  if (typeof store !== 'string' || !store.trim()) throw new Error(t('Which shop is it for?'));
  const n = Number(days);
  if (n !== 0 && !(RETURN_CHOICES as readonly number[]).includes(n)) throw new Error(t('That didn’t work.'));
  return { ...s, returnDays: { ...s.returnDays, [storeKey(store)]: n } };
}

/** POST /api/shopping/returns/mark: a line returned (its price off the trip's total), kept, or back as it was (null). */
export function markReturn(s: DemoState, tripId: unknown, index: unknown, done: unknown): DemoState {
  const trip = s.trips.find((x) => x.id === Number(tripId));
  const line = trip?.items[Number(index)];
  if (!trip || !line || (done !== 'returned' && done !== 'kept' && done !== null)) throw new Error(t('That didn’t work.'));
  const was = line.ret === 'returned' ? line.priceCents ?? 0 : 0, now = done === 'returned' ? line.priceCents ?? 0 : 0;
  const items = trip.items.map((i, k) => (k !== Number(index) ? i : done ? { ...i, ret: done as 'returned' | 'kept' } : (({ ret: _, ...rest }) => rest)(i)));
  const changed: DemoTrip = { ...trip, items, totalCents: Math.max(0, trip.totalCents + was - now) };
  return { ...s, trips: s.trips.map((x) => (x.id === trip.id ? changed : x)) };
}

export function deleteTrip(s: DemoState, id: number): DemoState {
  return { ...s, trips: s.trips.filter((t) => t.id !== id) };
}

const shift = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** GET /api/shopping/spending?month=: that month's groceries by shop and kind, its trips, and the six months to it. */
export function spending(s: DemoState, month: string, guess: Guess) {
  const inMonth = s.trips.filter((t) => t.day.startsWith(month)).sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
  const groceries = inMonth.filter((t) => t.kind === 'groceries'), dining = inMonth.filter((t) => t.kind === 'dining');
  const online = new Map<string, { store: string; cents: number; orders: number }>();
  for (const t of inMonth.filter((x) => x.kind === 'online')) {
    const name = t.store ?? 'Online', o = online.get(name.toLowerCase()) ?? { store: name, cents: 0, orders: 0 };
    o.cents += t.totalCents; o.orders++;
    online.set(name.toLowerCase(), o);
  }
  const total = groceries.reduce((a, t) => a + t.totalCents, 0);
  const byStore = new Map<string | null, { store: string | null; cents: number; trips: number }>();
  for (const t of groceries) { const g = byStore.get(t.store) ?? { store: t.store, cents: 0, trips: 0 }; g.cents += t.totalCents; g.trips++; byStore.set(t.store, g); }
  const byCategory = new Map<Category, number>();
  let itemized = 0, tax = 0;
  for (const t of groceries) {
    tax += t.taxCents ?? 0;
    for (const i of t.items) {
      if (i.priceCents === null || i.ret === 'returned') continue;
      const c = i.category ?? guess(i.name) ?? 'other';
      byCategory.set(c, (byCategory.get(c) ?? 0) + i.priceCents);
      itemized += i.priceCents;
    }
  }
  const months = Array.from({ length: 6 }, (_, k) => shift(month, k - 5)).map((m) => {
    const ts = s.trips.filter((t) => t.day.startsWith(m));
    return { month: m, totalCents: ts.filter((t) => t.kind === 'groceries').reduce((a, t) => a + t.totalCents, 0), trips: ts.length,
      diningCents: ts.filter((t) => t.kind === 'dining').reduce((a, t) => a + t.totalCents, 0),
      onlineCents: ts.filter((t) => t.kind === 'online').reduce((a, t) => a + t.totalCents, 0) };
  });
  return {
    month, totalCents: total,
    trips: inMonth.map((t) => ({ ...t, addedBy: null, items: t.items.map((i) => ({ ...i, productId: productId(i.name) })) })),
    byStore: [...byStore.values()].sort((a, b) => b.cents - a.cents),
    byCategory: [...byCategory].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents),
    taxCents: tax, notItemizedCents: Math.max(0, total - itemized - tax),
    months,
    dining: { cents: dining.reduce((a, t) => a + t.totalCents, 0), trips: dining.length, tipCents: dining.reduce((a, t) => a + (t.tipCents ?? 0), 0) },
    online: [...online.values()].sort((a, b) => b.cents - a.cents),
    thrownOut: { cents: 0, items: 0 },
    pace: null,
  };
}

/** The file Save my list writes, for HomeHub's Import: the list with its cart, and the trips typed here (not the sample's). */
export function exportFile(s: DemoState, now = new Date()) {
  return {
    homehub: 'shopping-list', version: 1, saved: now.toISOString(), app: `HomeHub Shopping ${SHOPPING_VERSION}`,
    items: s.items.map((i) => ({ name: i.name, ticked: i.ticked, cartQuantity: i.cartQuantity, cartPriceCents: i.cartPriceCents, cartUnit: i.cartUnit })),
    trips: s.trips.filter((t) => !t.sample).map((t) => ({ day: t.day, store: t.store, totalCents: t.totalCents, taxCents: t.taxCents, kind: t.kind, tipCents: t.tipCents, items: t.items, ...(t.orderRef ? { orderRef: t.orderRef } : {}) })),
    // HomeHub Shopping's own, for Open a saved copy: the Kitchen marks, running low's choices, things moved to another
    // part of the store and the store's order. HomeHub's own import leaves them out.
    ...(s.kitchen?.length ? { kitchen: s.kitchen } : {}),
    ...(s.products && Object.keys(s.products).length ? { products: s.products } : {}),
    ...(s.aisles && Object.keys(s.aisles).length ? { aisles: s.aisles } : {}),
    ...(s.aisleOrder ? { aisleOrder: s.aisleOrder } : {}),
    ...(s.returnDays && Object.keys(s.returnDays).length ? { returnDays: s.returnDays } : {}),
  };
}

/** A sample thing's name in the language on screen (ui-words/tryout.ts), so the sample list reads as theirs would. */
export const sampleName = (en: string): string => t(en + '|sample');

/**
 * Try with a sample list: a week's groceries to get, and four earlier trips with prices (Greek yogurt every week, so it's running low), so Shop mode shows what each
 * cost last time and Spending has something in it. The trips are marked as the sample's and kept out of the file.
 */
export function sampleState(now = new Date()): DemoState {
  const day = (n: number) => today(new Date(now.getTime() - n * 86_400_000));
  const trip = (id: number, d: number, store: string, lines: [string, number, number | null, string | null, Category][]): DemoTrip => {
    const items = lines.map(([name, priceCents, quantity, unit, category]) => ({ name: sampleName(name), priceCents, quantity, unit, category }));
    return { id, day: day(d), store, totalCents: items.reduce((a, i) => a + i.priceCents, 0), taxCents: null, source: 'typed', kind: 'groceries', tipCents: null, items, sample: true };
  };
  const trips = [
    trip(3, 27, 'Fresh Foods', [['Bananas', 155, 2.5, 'lb', 'produce'], ['Eggs', 399, null, null, 'dairy'], ['Greek yogurt', 549, null, null, 'dairy'], ['Salmon', 1299, 1, 'lb', 'meat'],
      ['Jasmine rice', 1799, null, null, 'pantry']]),
    trip(4, 20, 'Corner Market', [['Bananas', 166, 2.4, 'lb', 'produce'], ['Eggs', 479, null, null, 'dairy'], ['Greek yogurt', 599, null, null, 'dairy'], ['Milk', 389, null, null, 'dairy'],
      ['Tofu', 249, null, null, 'dairy']]),
    trip(1, 13, 'Corner Market', [['Bananas', 158, 2.4, 'lb', 'produce'], ['Eggs', 449, null, null, 'dairy'], ['Milk', 389, null, null, 'dairy'], ['Bread', 349, null, null, 'bakery'],
      ['Chicken thighs', 1196, 3.2, 'lb', 'meat'], ['Coffee', 999, null, null, 'pantry'], ['Greek yogurt', 579, null, null, 'dairy']]),
    trip(2, 6, 'Fresh Foods', [['Bananas', 149, 2.3, 'lb', 'produce'], ['Bok choy', 398, 2, 'each', 'produce'], ['Tofu', 229, null, null, 'dairy'], ['Jasmine rice', 1899, null, null, 'pantry'],
      ['Salmon', 1548, 1.2, 'lb', 'meat'], ['Paper towels', 899, null, null, 'household']]),
  ];
  const names = ['Bananas', 'Bok choy', 'Tomatoes', 'Eggs', 'Milk', 'Tofu', 'Chicken thighs', 'Salmon', 'Bread', 'Coffee', 'Dish soap'];
  const added = addItems({ nextId: 5, items: [], trips }, names.map(sampleName), now).state;
  return added;
}

/** Open a saved copy: what a Save my list file holds (checked by shopping-import.ts readImport), as the try-out's own. */
export function stateFromPlan(p: ImportPlan, now = new Date()): DemoState {
  let id = 1;
  const items: DemoItem[] = p.items.map((i) => ({
    id: id++, name: i.name, addedAt: now.toISOString(), ticked: i.ticked, tickedAt: i.ticked ? now.toISOString() : null,
    cartQuantity: i.quantity, cartPriceCents: i.priceCents, cartUnit: i.unit,
  }));
  const trips: DemoTrip[] = p.trips.map((t) => ({
    id: id++, day: t.day, store: t.store, totalCents: t.totalCents, taxCents: t.taxCents, source: 'typed', kind: t.kind, tipCents: t.tipCents, ...(t.orderRef ? { orderRef: t.orderRef } : {}),
    items: t.items.map((i) => ({ name: i.name, priceCents: i.priceCents, quantity: i.quantity, category: i.category, unit: i.unit, ...(i.ret ? { ret: i.ret } : {}) })),
  }));
  return {
    nextId: id, items, trips, ...(p.kitchen?.length ? { kitchen: p.kitchen } : {}), ...(p.products ? { products: p.products } : {}),
    ...(p.aisles ? { aisles: p.aisles } : {}), ...(p.aisleOrder ? { aisleOrder: p.aisleOrder } : {}),
    ...(p.returnDays ? { returnDays: p.returnDays } : {}),
  };
}

// ── The price book and running low ─────────────────────────────
/*
 * The try-out's price book and running low (2026-12-21), from the trips kept in the browser: what HomeHub's
 * family/prices.ts (summarize) and family/restock.ts (rhythmOf) work out from its receipts, in a simpler way. A thing
 * is known by its name (sameKey), and given a number from it so the item sheet can be opened as in HomeHub.
 */

export type Basis = 'lb' | 'item';
export interface Prices {
  basis: Basis;
  last: { day: string; store: string | null; value: number };
  usual: { low: number; high: number; median: number } | null;
  stores: { store: string; low: number; high: number; median: number; times: number }[];
  recent: { day: string; value: number }[];
}
export interface Rhythm { every: number; since: number; steady: boolean; ratio: number }

const DAY_MS = 86_400_000;
const daysAgo = (day: string, n: number) => today(new Date(Date.parse(`${day}T12:00:00`) - n * DAY_MS));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);
const quantile = (sorted: number[], q: number) => {
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo));
};

/** The same thing whatever the case or spacing, with a plural s dropped (demo-home.ts sameKey). */
export function sameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').split(' ').map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(?:es|s)$/, '') : w)).join(' ');
}

/** A number for a thing, from its name, so it stays the same between visits. */
export function productId(name: string): number {
  let h = 7;
  for (const c of sameKey(name)) h = (h * 31 + c.charCodeAt(0)) % 2_000_000_011;
  return h + 1;
}

interface Point { day: string; store: string | null; priceCents: number; quantity: number | null; unit: string | null; tripId: number }

/** Every time it was bought (groceries), oldest first. */
export function boughtOf(key: string, trips: readonly DemoTrip[]): Point[] {
  const out: Point[] = [];
  for (const t of trips) {
    if (t.kind !== 'groceries') continue;
    for (const i of t.items) {
      if (sameKey(i.name) === key) out.push({ day: t.day, store: t.store, priceCents: i.priceCents ?? 0, quantity: i.quantity, unit: i.unit, tripId: t.id });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.tripId - b.tripId);
}

const perPound = (p: Point) => { const f = p.unit ? POUNDS[p.unit] : undefined; return f && p.quantity && p.quantity > 0 ? Math.round(p.priceCents / (p.quantity * f)) : null; };
const valueOf = (p: Point, basis: Basis) => basis === 'lb' ? perPound(p)
  : p.unit === 'each' && p.quantity && Number.isInteger(p.quantity) && p.quantity > 1 ? Math.round(p.priceCents / p.quantity) : p.priceCents;

/** What its prices from the last year say (family/prices.ts summarize); null without any. */
export function pricesOf(key: string, trips: readonly DemoTrip[], today: string): Prices | null {
  const year = boughtOf(key, trips).filter((p) => p.day >= daysAgo(today, 366) && p.priceCents > 0);
  if (!year.length) return null;
  const weighed = year.filter((p) => perPound(p) !== null).length;
  const basis: Basis = weighed > 0 && weighed * 2 >= year.length ? 'lb' : 'item';
  const valued = year.map((p) => ({ ...p, value: valueOf(p, basis) })).filter((p): p is Point & { value: number } => p.value !== null);
  if (!valued.length) return null;
  const half = valued.filter((p) => p.day >= daysAgo(today, 183)).map((p) => p.value).sort((a, b) => a - b);
  const usual = half.length >= 3 ? { low: quantile(half, 0.25), high: quantile(half, 0.75), median: quantile(half, 0.5) } : null;
  const byStore = new Map<string, { store: string; values: number[] }>();
  for (const p of valued) {
    if (!p.store) continue;
    const s = byStore.get(p.store.toLowerCase()) ?? { store: p.store, values: [] };
    s.values.push(p.value);
    byStore.set(p.store.toLowerCase(), s);
  }
  const stores = [...byStore.values()].map((s) => {
    const v = [...s.values].sort((a, b) => a - b);
    return { store: s.store, low: v[0], high: v[v.length - 1], median: quantile(v, 0.5), times: v.length };
  }).sort((a, b) => a.median - b.median || b.times - a.times);
  const last = valued[valued.length - 1];
  return { basis, last: { day: last.day, store: last.store, value: last.value }, usual, stores, recent: valued.slice(-24).map((p) => ({ day: p.day, value: p.value })) };
}

/** Shop mode's price book, when its prices are in the unit of the last price shown (by the pound, or not). */
export function bookOf(p: Prices | null, lastPer: 'lb' | 'each' | 'line' | undefined): PriceBook | null {
  if (!p || !lastPer || (lastPer === 'lb') !== (p.basis === 'lb')) return null;
  return {
    low: Math.min(...p.recent.map((r) => r.value)), times: p.recent.length,
    usual: p.usual ? { low: p.usual.low, high: p.usual.high } : null,
    cheapest: p.stores.length >= 2 ? { store: p.stores[0].store, cents: p.stores[0].median } : null,
  };
}

/** How often it's bought (family/restock.ts rhythmOf): with three buys or more, from the last year. */
export function rhythmOf(days: string[], today: string): Rhythm | null {
  const d = [...new Set(days)].filter((x) => x <= today && x >= daysAgo(today, 366)).sort();
  if (d.length < 3) return null;
  const gaps = d.slice(1).map((x, i) => daysBetween(d[i], x)).filter((g) => g > 0);
  if (gaps.length < 2) return null;
  const s = [...gaps].sort((a, b) => a - b), m = s.length >> 1;
  const every = Math.max(1, Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2));
  const near = gaps.filter((g) => g >= every * 0.4 && g <= every * 2.2).length;
  const steady = near >= (gaps.length <= 4 ? gaps.length : Math.ceil(gaps.length * 0.75));
  const since = daysBetween(d[d.length - 1], today);
  return { every, since, steady, ratio: since / every };
}

/** Running low: bought at a steady pace and about due again, not on the list, snoozed or turned off. Most overdue first, six at most. */
export function dueItems(s: DemoState, today: string): { productId: number; name: string; every: number; since: number }[] {
  const listed = new Set(s.items.map((i) => sameKey(i.name)));
  const names = new Map<string, string>();
  for (const t of [...s.trips].sort((a, b) => a.day.localeCompare(b.day))) if (t.kind === 'groceries') for (const i of t.items) names.set(sameKey(i.name), i.name);
  const out: { productId: number; name: string; every: number; since: number; ratio: number }[] = [];
  for (const [key, name] of names) {
    if (listed.has(key)) continue;
    const pref = s.products?.[key];
    if (pref?.remind === 'never' || (pref?.snoozeUntil && pref.snoozeUntil > today)) continue;
    const r = rhythmOf(boughtOf(key, s.trips).map((p) => p.day), today);
    if (!r || !r.steady || r.ratio < 0.85 || r.ratio >= 3) continue;
    out.push({ productId: productId(name), name, every: r.every, since: r.since, ratio: r.ratio });
  }
  return out.sort((a, b) => b.ratio - a.ratio || a.name.localeCompare(b.name)).slice(0, 6).map(({ ratio: _, ...d }) => d);
}

/** The thing with this number, by any trip or list item that has its name. */
export function nameOf(s: DemoState, id: number): string | null {
  for (const t of s.trips) for (const i of t.items) if (productId(i.name) === id) return i.name;
  for (const i of s.items) if (productId(i.name) === id) return i.name;
  return null;
}

/** GET /api/shopping/products/:id: the item sheet, as HomeHub's (read-only in the try-out). */
export function productSheet(s: DemoState, id: number, guess: (n: string) => string | null, today: string) {
  const name = nameOf(s, id);
  if (!name) throw new Error(t('That item isn’t known.'));
  const key = sameKey(name);
  const bought = boughtOf(key, s.trips);
  const lastBuy = bought[bought.length - 1];
  const category = bought.map((b) => s.trips.find((t) => t.id === b.tripId)?.items.find((i) => sameKey(i.name) === key)?.category).find((c) => c) ?? guess(name);
  const r = rhythmOf(bought.map((b) => b.day), today);
  return {
    product: { id, slug: key, name, yue: null, zh: null, vi: null, category: category ?? null, keepsDays: null, remind: s.products?.[key]?.remind ?? 'yes', fixed: false },
    history: { trips: new Set(bought.map((b) => b.tripId)).size, lastDay: lastBuy?.day ?? null, lastStore: lastBuy?.store ?? null },
    prices: pricesOf(key, s.trips, today),
    rhythm: r ? { every: r.every, since: r.since, steady: r.steady } : null,
  };
}

/** "Not yet": not suggested for half its rhythm (two days at least). */
export function snooze(s: DemoState, id: number, today: string): DemoState {
  const name = nameOf(s, id);
  if (!name) throw new Error(t('That item isn’t known.'));
  const key = sameKey(name);
  const r = rhythmOf(boughtOf(key, s.trips).map((p) => p.day), today);
  const until = daysAgo(today, -Math.max(2, Math.round((r?.every ?? 4) / 2)));
  return { ...s, products: { ...s.products, [key]: { ...s.products?.[key], snoozeUntil: until } } };
}

/** "Don't suggest" ('never'), or suggest again ('yes'). */
export function setRemind(s: DemoState, id: number, remind: unknown): DemoState {
  if (remind !== 'yes' && remind !== 'never') throw new Error('remind is yes or never.');
  const name = nameOf(s, id);
  if (!name) throw new Error(t('That item isn’t known.'));
  const key = sameKey(name);
  return { ...s, products: { ...s.products, [key]: { remind, snoozeUntil: undefined } } };
}
