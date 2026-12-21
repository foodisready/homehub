/**
 * The shopping try-out on GitHub Pages (2026-12-20): a stand-in for HomeHub's shopping API that lives in the
 * visitor's browser, so the real Shopping page and Shop mode run with no HomeHub. It keeps the list, the cart and
 * the trips typed at Done shopping, says what each thing cost last time from those trips, and adds up Spending, as
 * the backend's family/shopping.ts and family/prices.ts do in a simpler way. Nothing is sent anywhere.
 * "Save my list" writes it to a file (`exportFile`) that HomeHub's Shopping page imports (features/shopping/shopping-import.ts).
 */
import type { Category, CartUnit, LastPrice } from '../features/shopping/shopping-logic';
import type { ImportPlan } from '../features/shopping/shopping-import';

export interface DemoItem {
  id: number; name: string; addedAt: string; ticked: boolean; tickedAt: string | null;
  cartQuantity: number | null; cartPriceCents: number | null; cartUnit: CartUnit | null;
}
export interface DemoTripItem { name: string; priceCents: number | null; quantity: number | null; category: Category | null; unit: string | null }
export interface DemoTrip {
  id: number; day: string; store: string | null; totalCents: number; taxCents: number | null; source: 'typed' | 'receipt';
  kind: 'groceries' | 'dining'; tipCents: number | null; items: DemoTripItem[];
  /** From Try with a sample list: shown, but never saved to the file for HomeHub. */
  sample?: boolean;
}
export interface DemoState { nextId: number; items: DemoItem[]; trips: DemoTrip[] }

export const emptyState = (): DemoState => ({ nextId: 1, items: [], trips: [] });

type Guess = (name: string) => Category | null;

/** The same thing whatever the case or spacing, with a plural s dropped, as the backend's sameKey roughly does. */
export function sameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').split(' ').map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(?:es|s)$/, '') : w)).join(' ');
}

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
function aisleOf(name: string, trips: readonly DemoTrip[], guess: Guess): Category {
  const key = sameKey(name);
  for (const t of trips) for (const i of t.items) if (i.category && sameKey(i.name) === key) return i.category;
  return guess(name) ?? 'other';
}

/** GET /api/shopping, as the Shopping page expects it. */
export function view(s: DemoState, guess: Guess) {
  const items = s.items.map((i) => {
    const last = lastPrice(i.name, s.trips);
    return { ...i, addedBy: null, tickedBy: null, reason: null, aisle: aisleOf(i.name, s.trips, guess), lastCents: last?.lineCents ?? null, last };
  });
  const open = items.filter((i) => !i.ticked);
  const priced = open.filter((i) => i.lastCents !== null);
  return {
    items,
    usual: [] as string[],
    stores: [...new Set(s.trips.map((t) => t.store).filter((x): x is string => !!x))],
    due: [],
    estimate: { cents: priced.reduce((a, i) => a + i.lastCents!, 0), priced: priced.length, unpriced: open.length - priced.length },
    receipts: { canRead: false, plan: false, privacy: null },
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
    if (items.length >= 200) throw new Error('The list can hold 200 items.');
    items.push({ id: nextId++, name, addedAt: now.toISOString(), ticked: false, tickedAt: null, cartQuantity: null, cartPriceCents: null, cartUnit: null });
    added.push(name);
  }
  return { state: { ...s, items, nextId }, added, already };
}

/** PATCH /api/shopping/items/:id: ticked, a new name, or the cart's quantity, price and unit. */
export function changeItem(s: DemoState, id: number, c: { ticked?: boolean; name?: string; quantity?: number | null; priceCents?: number | null; unit?: CartUnit | null }, now = new Date()): DemoState {
  if (!s.items.some((i) => i.id === id)) throw new Error('That item isn’t on the list any more.');
  return { ...s, items: s.items.map((i) => (i.id !== id ? i : {
    ...i,
    ...(typeof c.name === 'string' && c.name.trim() ? { name: c.name.trim().slice(0, 80) } : {}),
    ...(typeof c.ticked === 'boolean' ? { ticked: c.ticked, tickedAt: c.ticked ? now.toISOString() : null } : {}),
    ...(c.quantity !== undefined ? { cartQuantity: c.quantity } : {}),
    ...(c.priceCents !== undefined ? { cartPriceCents: c.priceCents } : {}),
    ...(c.unit !== undefined ? { cartUnit: c.unit } : {}),
  })) };
}

export function removeItem(s: DemoState, id: number): DemoState {
  return { ...s, items: s.items.filter((i) => i.id !== id) };
}

/** POST /api/shopping/trips: what Done shopping saves. Without lines, the cart's typed prices are its lines. What was bought comes off the list. */
export function saveTrip(s: DemoState, b: Record<string, unknown>, now = new Date()): { state: DemoState; trip: DemoTrip } {
  const day = String(b['day'] ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new Error('The day isn’t a date.');
  if (day > today(new Date(now.getTime() + 86_400_000))) throw new Error('The day is in the future.');
  const totalCents = Number(b['totalCents']);
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error('The total isn’t an amount.');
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
      return { name: i.name, priceCents: c === null ? null : Math.round(c * (q ?? 1)), quantity: q ?? (weighed && c !== null ? 1 : null), category: null, unit: weighed ? i.cartUnit : q !== null && q > 1 ? 'each' : null };
    });
  const tax = b['taxCents'], tip = b['tipCents'];
  const trip: DemoTrip = {
    id: s.nextId, day, store: typeof b['store'] === 'string' && b['store'].trim() ? b['store'].trim().slice(0, 60) : null, totalCents,
    taxCents: typeof tax === 'number' ? tax : null, source: b['source'] === 'receipt' ? 'receipt' : 'typed', kind,
    tipCents: kind === 'dining' && typeof tip === 'number' ? tip : null, items,
  };
  return { state: { nextId: s.nextId + 1, trips: [...s.trips, trip], items: s.items.filter((i) => !bought.has(i.id)) }, trip };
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
  const total = groceries.reduce((a, t) => a + t.totalCents, 0);
  const byStore = new Map<string | null, { store: string | null; cents: number; trips: number }>();
  for (const t of groceries) { const g = byStore.get(t.store) ?? { store: t.store, cents: 0, trips: 0 }; g.cents += t.totalCents; g.trips++; byStore.set(t.store, g); }
  const byCategory = new Map<Category, number>();
  let itemized = 0, tax = 0;
  for (const t of groceries) {
    tax += t.taxCents ?? 0;
    for (const i of t.items) {
      if (i.priceCents === null) continue;
      const c = i.category ?? guess(i.name) ?? 'other';
      byCategory.set(c, (byCategory.get(c) ?? 0) + i.priceCents);
      itemized += i.priceCents;
    }
  }
  const months = Array.from({ length: 6 }, (_, k) => shift(month, k - 5)).map((m) => {
    const ts = s.trips.filter((t) => t.day.startsWith(m));
    return { month: m, totalCents: ts.filter((t) => t.kind === 'groceries').reduce((a, t) => a + t.totalCents, 0), trips: ts.length,
      diningCents: ts.filter((t) => t.kind === 'dining').reduce((a, t) => a + t.totalCents, 0) };
  });
  return {
    month, totalCents: total,
    trips: inMonth.map((t) => ({ ...t, addedBy: null, items: t.items.map((i) => ({ ...i, productId: null })) })),
    byStore: [...byStore.values()].sort((a, b) => b.cents - a.cents),
    byCategory: [...byCategory].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents),
    taxCents: tax, notItemizedCents: Math.max(0, total - itemized - tax),
    months,
    dining: { cents: dining.reduce((a, t) => a + t.totalCents, 0), trips: dining.length, tipCents: dining.reduce((a, t) => a + (t.tipCents ?? 0), 0) },
    thrownOut: { cents: 0, items: 0 },
    pace: null,
  };
}

/** The file Save my list writes, for HomeHub's Import: the list with its cart, and the trips typed here (not the sample's). */
export function exportFile(s: DemoState, now = new Date()) {
  return {
    homehub: 'shopping-list', version: 1, saved: now.toISOString(),
    items: s.items.map((i) => ({ name: i.name, ticked: i.ticked, cartQuantity: i.cartQuantity, cartPriceCents: i.cartPriceCents, cartUnit: i.cartUnit })),
    trips: s.trips.filter((t) => !t.sample).map((t) => ({ day: t.day, store: t.store, totalCents: t.totalCents, taxCents: t.taxCents, kind: t.kind, tipCents: t.tipCents, items: t.items })),
  };
}

/**
 * Try with a sample list: a week's groceries to get, and two earlier trips with prices, so Shop mode shows what each
 * cost last time and Spending has something in it. The trips are marked as the sample's and kept out of the file.
 */
export function sampleState(now = new Date()): DemoState {
  const day = (n: number) => today(new Date(now.getTime() - n * 86_400_000));
  const t = (id: number, d: number, store: string, lines: [string, number, number | null, string | null, Category][]): DemoTrip => {
    const items = lines.map(([name, priceCents, quantity, unit, category]) => ({ name, priceCents, quantity, unit, category }));
    return { id, day: day(d), store, totalCents: items.reduce((a, i) => a + i.priceCents, 0), taxCents: null, source: 'typed', kind: 'groceries', tipCents: null, items, sample: true };
  };
  const trips = [
    t(1, 13, 'Corner Market', [['Bananas', 158, 2.4, 'lb', 'produce'], ['Eggs', 449, null, null, 'dairy'], ['Milk', 389, null, null, 'dairy'], ['Bread', 349, null, null, 'bakery'],
      ['Chicken thighs', 1196, 3.2, 'lb', 'meat'], ['Coffee', 999, null, null, 'pantry']]),
    t(2, 6, 'Fresh Foods', [['Bananas', 149, 2.3, 'lb', 'produce'], ['Bok choy', 398, 2, 'each', 'produce'], ['Tofu', 229, null, null, 'dairy'], ['Jasmine rice', 1899, null, null, 'pantry'],
      ['Salmon', 1548, 1.2, 'lb', 'meat'], ['Paper towels', 899, null, null, 'household']]),
  ];
  const names = ['Bananas', 'Bok choy', 'Tomatoes', 'Eggs', 'Milk', 'Tofu', 'Chicken thighs', 'Salmon', 'Bread', 'Coffee', 'Dish soap'];
  const added = addItems({ nextId: 3, items: [], trips }, names, now).state;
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
    id: id++, day: t.day, store: t.store, totalCents: t.totalCents, taxCents: t.taxCents, source: 'typed', kind: t.kind, tipCents: t.tipCents,
    items: t.items.map((i) => ({ name: i.name, priceCents: i.priceCents, quantity: i.quantity, category: i.category, unit: i.unit })),
  }));
  return { nextId: id, items, trips };
}
