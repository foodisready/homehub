/**
 * The household's shopping list, and what the shopping cost.
 *
 * Anyone adds to the list: on the Shopping page, in Chat, or by voice in any of HomeHub's languages,
 * "add milk and eggs to the shopping list", 加牛奶落購物清單, 把鸡蛋加到购物清单, "thêm sữa vào danh sách mua sắm".
 * At the shop, items are ticked as they go in the cart; Done shopping records the trip (what it cost, typed in or
 * read from the receipt: family/receipts.ts) and takes what was bought off the list.
 *
 * Trips are kept, so the Shopping page can show each month's spending by shop and, for receipts, by kind of
 * thing, and suggest what's bought often. Money is kept in cents.
 */
import { getDb } from '../db';
import { splitChinese, splitRun } from './aisle-words';
import { logger } from '../logger';
import { say } from '../messages/say';
import { fold } from '../nlp/fold';
import { asHeard } from '../nlp/heard';
import { userIdOf } from '../nlp/help';
import type { Lang } from '../nlp/confirm';
import type { ActionTaken } from '../nlp/nlp.service';
import { emitShopping } from '../socket';
import { dayKey } from './checkin';
import { langOf, spokenName } from './page';
import { hintOf, learnListName, productFor, unitOf, type ProductHint, type Unit } from './products';
import { runPriceAsk, runPriceCommand, type PriceMode } from './prices';
import { boughtRecently, dueProducts, nameIn } from './restock';
import { when } from './prices';
import { runUseSoonAsk, runUseSoonCommand } from './use-soon';
import { runFreezerAsk, runFreezerCommand } from './freezer';
import { runDinnerAsk, runDinnerCommand } from './dinner';
import { runPurchaseCommand, runPurchaseTool } from './purchases';
import { PURCHASE_QS } from './purchase-questions';
import { knownItemNames, learnSameAs, runTeachCommand, unknownItems } from './same-names';

// ── What's kept ─────────────────────────────────────────────────

/** Kinds of thing bought, for spending by kind. Receipts are sorted into these (family/receipts.ts). */
export const CATEGORIES = ['produce', 'meat', 'dairy', 'bakery', 'pantry', 'frozen', 'snacks', 'household', 'personal', 'other'] as const;
export type Category = typeof CATEGORIES[number];

export interface ShoppingItem {
  id: number; name: string; addedBy: string | null; addedAt: string; ticked: boolean; tickedBy: string | null;
  /** Why HomeHub added it: 'dinner:<recipe id>' or 'low'; null when someone typed or said it. */
  addedFor: string | null;
  /** In the cart, typed in the shop: how many (or pounds), and what one (or a pound) costs. */
  cartQuantity?: number | null;
  cartPriceCents?: number | null;
  /** 'lb': the quantity is pounds and the price a pound's; 'each' (or null): a count and one's price. */
  cartUnit?: CartUnit | null;
  /** When it went in the cart: Shop mode's cart lists the latest first. */
  tickedAt?: string | null;
  /** Set aside at one shop while going on to another: bought there, waiting for that shop's receipt or total. */
  held?: { store: string; day: string } | null;
}
export interface TripItem {
  name: string; priceCents: number | null; quantity: number | null; category: Category | null;
  /** The product it is (family/products.ts); null for savings and fees. */
  productId?: number | null;
  unit?: Unit | null;
}
/** An item as sent to be saved: what the receipt said it is, and the list item it was. */
/** frozen: went into the freezer that day (the receipt's "Going in the freezer"). */
interface NewTripItem extends TripItem { hint?: ProductHint | null; listItemId?: number | null; frozen?: boolean }
/**
 * groceries: brought home. dining: a restaurant's bill, kept for spending only, with no items (2026-12-14). online:
 * an online order that isn't groceries (Amazon, Temu), kept for spending with its items, apart from groceries, and
 * not in prices, the kitchen or the list (2026-12-24).
 */
export type TripKind = 'groceries' | 'dining' | 'online';
export const tripKind = (v: unknown): TripKind => (v === 'dining' || v === 'online' ? v : 'groceries');

export interface Trip {
  id: number; day: string; store: string | null; totalCents: number; taxCents: number | null;
  source: 'typed' | 'receipt'; addedBy: string | null; items: TripItem[];
  kind: TripKind; tipCents: number | null;
  /** The shop's order number, for an order brought in from its file. */
  orderRef: string | null;
}
export interface NewTrip {
  day: string; store: string | null; totalCents: number; taxCents?: number | null; source: 'typed' | 'receipt';
  /** Groceries when left out. Dining out keeps no items and takes nothing off the list. */
  kind?: TripKind; tipCents?: number | null;
  /** What was bought; left out, the list items in `bought`, without prices. */
  items?: NewTripItem[];
  /** List items bought on this trip: they come off the list. */
  bought?: number[];
  /** An imported order's number at its shop (importOrders). */
  orderRef?: string | null;
}

export class ShoppingError extends Error {}

export const LIMITS = { name: 80, items: 200, perAdd: 20, tripItems: 200, store: 60, maxCents: 10_000_000 };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

interface ItemRow { id: number; name: string; added_by: string | null; added_at: string; ticked_at: string | null; ticked_by: string | null; added_for: string | null; cart_quantity?: number | null; cart_price_cents?: number | null; cart_unit?: string | null; held_store?: string | null; held_day?: string | null }
const toItem = (r: ItemRow): ShoppingItem => ({ id: r.id, name: r.name, addedBy: r.added_by, addedAt: r.added_at, ticked: !!r.ticked_at, tickedBy: r.ticked_by, addedFor: r.added_for ?? null,
  cartQuantity: r.cart_quantity ?? null, cartPriceCents: r.cart_price_cents ?? null, cartUnit: CART_UNITS.includes(r.cart_unit as CartUnit) ? r.cart_unit as CartUnit : null, tickedAt: r.ticked_at,
  held: r.ticked_at && r.held_store && r.held_day ? { store: r.held_store, day: r.held_day } : null });

/** Who did it, as the list shows it: a person's name; "voice" for a voice speaker. */
export function byWho(who: string): string | null {
  if (who === 'voice') return 'voice';
  const id = userIdOf(who);
  if (id === null) return null;
  const row = getDb().prepare('SELECT name FROM users WHERE id = ?').get(id) as { name: string } | undefined;
  return row ? spokenName(row.name) : null;
}

/** An item's name as it's kept: as said, trimmed, without "some" or "a". The Shopping page writes it with a capital. */
export function cleanName(said: string): string {
  let n = said.replace(/\s+/g, ' ').trim()
    .replace(/^(?:some|a|an|the|more|a few|a couple of|a bit of)\s+/i, '')
    .replace(/^(?:一啲|啲|一些|些|多啲|多些|一點|一点)/, '')
    .replace(/^(?:một ít|ít|thêm)\s+/i, '')
    .replace(/[\s。.!！?？,，、;；]+$/u, '')
    .replace(/^[\s"“”'‘’「」]+|[\s"“”'‘’「」]+$/gu, '');
  if (n.length > LIMITS.name) n = n.slice(0, LIMITS.name).trim();
  return n;
}

/** Two names for the same thing: "Eggs" and "egg", 雞蛋 and 鸡蛋. */
export function sameKey(name: string): string {
  return fold(name).replace(/[^\p{L}\p{N} %]/gu, '').replace(/\s+/g, ' ').trim()
    .split(' ').map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(?:es|s)$/, '') : w)).join(' ');
}

export function listItems(): ShoppingItem[] {
  return (getDb().prepare('SELECT * FROM shopping_items ORDER BY id').all() as ItemRow[]).map(toItem);
}

/** Why HomeHub adds something: a dinner idea's missing ingredient, or running low. */
export const ADDED_FOR = /^(?:dinner:[a-z0-9-]{1,40}|low)$/;

/**
 * Adds what isn't on the list yet. Names already on it (in the cart too) are left as they are. `addedFor`: why
 * HomeHub added them ('dinner:<recipe id>' or 'low'), shown under each so nobody wonders.
 */
export function addItems(names: string[], who: string, addedFor: string | null = null): { added: string[]; already: string[] } {
  if (addedFor !== null && !ADDED_FOR.test(addedFor)) throw new ShoppingError('That reason isn’t known.');
  const db = getDb();
  const on = new Map(listItems().map((i) => [sameKey(i.name), i.name]));
  const added: string[] = [], already: string[] = [];
  const by = byWho(who);
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO shopping_items (name, added_by, added_at, added_for) VALUES (?, ?, ?, ?)');
  db.transaction(() => {
    for (const said of names.slice(0, LIMITS.perAdd)) {
      const name = cleanName(said);
      const key = sameKey(name);
      if (!key) continue;
      if (on.has(key)) { already.push(on.get(key)!); continue; }
      if (on.size >= LIMITS.items) throw new ShoppingError(`The list can hold ${LIMITS.items} items.`);
      insert.run(name, by, now, addedFor);
      on.set(key, name);
      added.push(name);
    }
  })();
  if (added.length) { logger.info({ count: added.length, by: who }, 'Shopping list: added'); emitShopping(); }
  return { added, already };
}

export function tickItem(id: number, ticked: boolean, who: string): ShoppingItem {
  // Out of the cart is out of a shop it was set aside at too.
  const r = getDb().prepare(`UPDATE shopping_items SET ticked_at = ?, ticked_by = ?${ticked ? '' : ', held_store = NULL, held_day = NULL'} WHERE id = ?`)
    .run(ticked ? new Date().toISOString() : null, ticked ? byWho(who) : null, id);
  if (!r.changes) throw new ShoppingError('That item isn’t on the list any more.');
  emitShopping();
  return toItem(getDb().prepare('SELECT * FROM shopping_items WHERE id = ?').get(id) as ItemRow);
}

/** What's typed in the shop for an item in the cart: how many (0.1–99, or pounds), a price for one (or a pound) in cents, and which; null clears it. */
/** What a price typed in the shop is for: one, or a pound, ounce or kilogram. */
export const CART_UNITS = ['each', 'lb', 'oz', 'kg'] as const;
export type CartUnit = typeof CART_UNITS[number];

export function setCart(id: number, change: { quantity?: unknown; priceCents?: unknown; unit?: unknown }): void {
  const sets: string[] = [], vals: (number | string | null)[] = [];
  if (change.unit !== undefined) {
    if (change.unit !== null && !CART_UNITS.includes(change.unit as CartUnit)) throw new ShoppingError('The unit must be each, lb, oz or kg.');
    sets.push('cart_unit = ?'); vals.push(change.unit as CartUnit | null);
  }
  if (change.quantity !== undefined) {
    const q = change.quantity === null ? null : Number(change.quantity);
    if (q !== null && !(Number.isFinite(q) && q >= 0.1 && q <= 99)) throw new ShoppingError('The quantity must be 0.1 to 99.');
    sets.push('cart_quantity = ?'); vals.push(q === null ? null : Math.round(q * 100) / 100);
  }
  if (change.priceCents !== undefined) {
    // One's price; to a hundredth of a cent for a deal, "3 for $2" is 66.67¢ each, so the line comes to $2.00.
    const c = change.priceCents === null ? null : Number(change.priceCents);
    if (c !== null && !(Number.isFinite(c) && c >= 0 && c <= 100_000)) throw new ShoppingError('The price must be 0 to $1,000.');
    sets.push('cart_price_cents = ?'); vals.push(c === null ? null : Math.round(c * 100) / 100);
  }
  if (!sets.length) return;
  const r = getDb().prepare(`UPDATE shopping_items SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  if (!r.changes) throw new ShoppingError('That item isn’t on the list.');
  emitShopping();
}

/**
 * Sets an item in the cart aside at a shop, to go on to another: bought there on that day, waiting for its receipt
 * or its total (Done shopping saves it as that shop's trip). null puts it back in the cart. Only for what's in the cart.
 */
export function setHeld(id: number, held: unknown): void {
  let store: string | null = null, day: string | null = null;
  if (held !== null) {
    const h = held as { store?: unknown; day?: unknown };
    store = typeof h?.store === 'string' ? h.store.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
    day = typeof h?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.day) ? h.day : '';
    if (!store) throw new ShoppingError('Say which shop it was bought at.');
    if (!day) throw new ShoppingError('The day must be YYYY-MM-DD.');
  }
  const row = getDb().prepare('SELECT ticked_at FROM shopping_items WHERE id = ?').get(id) as { ticked_at: string | null } | undefined;
  if (!row) throw new ShoppingError('That item isn’t on the list.');
  if (store && !row.ticked_at) throw new ShoppingError('Only what’s in the cart can be set aside.');
  getDb().prepare('UPDATE shopping_items SET held_store = ?, held_day = ? WHERE id = ?').run(store, day, id);
  emitShopping();
}

export function renameItem(id: number, name: string): ShoppingItem {
  const n = cleanName(name);
  if (!sameKey(n)) throw new ShoppingError('Give the item a name.');
  const r = getDb().prepare('UPDATE shopping_items SET name = ? WHERE id = ?').run(n, id);
  if (!r.changes) throw new ShoppingError('That item isn’t on the list any more.');
  emitShopping();
  return toItem(getDb().prepare('SELECT * FROM shopping_items WHERE id = ?').get(id) as ItemRow);
}

export function deleteItem(id: number): void {
  if (getDb().prepare('DELETE FROM shopping_items WHERE id = ?').run(id).changes) emitShopping();
}

/** Takes these off the list, by name: the same name, or the only item whose name has it in it ("milk": "Oat milk"). */
export function removeByNames(names: string[]): { removed: string[]; notOn: string[] } {
  const items = listItems();
  const removed: string[] = [], notOn: string[] = [];
  const del = getDb().prepare('DELETE FROM shopping_items WHERE id = ?');
  const gone = new Set<number>();
  for (const said of names.slice(0, LIMITS.perAdd)) {
    const name = cleanName(said);
    const key = sameKey(name);
    if (!key) continue;
    const left = items.filter((i) => !gone.has(i.id));
    const exact = left.filter((i) => sameKey(i.name) === key);
    const partly = exact.length ? exact : left.filter((i) => ` ${sameKey(i.name)} `.includes(` ${key} `));
    const hit = exact.length ? exact : partly.length === 1 ? partly : [];
    if (!hit.length) { notOn.push(name); continue; }
    for (const i of hit) { del.run(i.id); gone.add(i.id); removed.push(i.name); }
  }
  if (removed.length) emitShopping();
  return { removed, notOn };
}

/**
 * What's often bought and isn't on the list now: names on two or more trips in the last six months, most
 * bought first. One tap on the Shopping page adds one back.
 */
export function usualItems(limit = 12): string[] {
  const since = dayKey(new Date(Date.now() - 183 * 86_400_000));
  const rows = getDb().prepare(`
    SELECT i.name, t.day, t.id AS trip FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE t.day >= ? AND (i.price_cents IS NULL OR i.price_cents > 0) ORDER BY t.day DESC, i.id DESC`).all(since) as { name: string; day: string; trip: number }[];
  const on = new Set(listItems().map((i) => sameKey(i.name)));
  const seen = new Map<string, { name: string; trips: Set<number>; last: string }>();
  for (const r of rows) {
    const key = sameKey(r.name);
    if (!key || on.has(key)) continue;
    const s = seen.get(key) ?? { name: r.name, trips: new Set<number>(), last: r.day };
    s.trips.add(r.trip);
    seen.set(key, s);
  }
  return [...seen.values()].filter((s) => s.trips.size >= 2)
    .sort((a, b) => b.trips.size - a.trips.size || b.last.localeCompare(a.last))
    .slice(0, limit).map((s) => s.name);
}

/** Shops already used, most recent first, for the Done shopping form. */
export function recentStores(limit = 10): string[] {
  return (getDb().prepare(`SELECT store, MAX(day) AS last FROM shopping_trips WHERE store IS NOT NULL AND store != '' AND kind = 'groceries'
    GROUP BY lower(store) ORDER BY last DESC LIMIT ?`).all(limit) as { store: string }[]).map((r) => r.store);
}

// ── Trips ───────────────────────────────────────────────────────

const cents = (v: unknown, what: string, allowNegative = false): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > LIMITS.maxCents || (!allowNegative && n < 0)) throw new ShoppingError(`${what} isn’t an amount.`);
  return n;
};

function tripItems(items: unknown): NewTripItem[] {
  if (!Array.isArray(items)) throw new ShoppingError('items must be a list.');
  if (items.length > LIMITS.tripItems) throw new ShoppingError(`A trip can have ${LIMITS.tripItems} items.`);
  return items.map((raw) => {
    const i = (raw ?? {}) as Record<string, unknown>;
    const name = cleanName(String(i['name'] ?? ''));
    if (!name) throw new ShoppingError('Each item needs a name.');
    const category = CATEGORIES.includes(i['category'] as Category) ? (i['category'] as Category) : null;
    const quantity = i['quantity'] === null || i['quantity'] === undefined || i['quantity'] === '' ? null : Number(i['quantity']);
    return {
      name,
      priceCents: i['priceCents'] === null || i['priceCents'] === undefined || i['priceCents'] === '' ? null : cents(i['priceCents'], `${name}’s price`, true),
      quantity: quantity !== null && Number.isFinite(quantity) && quantity > 0 && quantity < 10_000 ? quantity : null,
      category,
      unit: unitOf(i['unit']),
      hint: hintOf(i['product']),
      listItemId: Number.isInteger(i['listItemId']) ? (i['listItemId'] as number) : null,
      frozen: i['frozen'] === true,
    };
  });
}

/** Records a trip, and takes what was bought off the list. */
export function saveTrip(trip: NewTrip, who: string, quiet = false): Trip {
  if (typeof trip.day !== 'string' || !DAY.test(trip.day) || Number.isNaN(Date.parse(trip.day))) throw new ShoppingError('The day isn’t a date.');
  if (trip.day > dayKey(new Date(Date.now() + 86_400_000))) throw new ShoppingError('The day is in the future.');
  const totalCents = cents(trip.totalCents, 'The total');
  const taxCents = trip.taxCents === null || trip.taxCents === undefined ? null : cents(trip.taxCents, 'The tax');
  const store = typeof trip.store === 'string' && trip.store.trim() ? trip.store.trim().slice(0, LIMITS.store) : null;
  const source = trip.source === 'receipt' ? 'receipt' : 'typed';
  const kind = tripKind(trip.kind);
  const tipCents = kind === 'dining' && trip.tipCents !== null && trip.tipCents !== undefined ? cents(trip.tipCents, 'The tip') : null;
  const bought = kind === 'groceries' && Array.isArray(trip.bought) ? [...new Set(trip.bought.map(Number).filter(Number.isInteger))] : [];
  const db = getDb();
  const onList = bought.length
    ? db.prepare(`SELECT * FROM shopping_items WHERE id IN (${bought.map(() => '?').join(',')})`).all(...bought) as ItemRow[]
    : [];
  // Without a receipt, what was typed in the shop: one's price times how many (a pound's, ounce's or kilogram's, for
  // one weighed: cartUnit).
  const items: NewTripItem[] = kind === 'dining' ? [] : trip.items !== undefined ? tripItems(trip.items) : onList.map((r) => {
    const q = r.cart_quantity ?? null, c = r.cart_price_cents ?? null;
    const weighed = r.cart_unit === 'lb' || r.cart_unit === 'oz' || r.cart_unit === 'kg';
    const unit: Unit | null = weighed ? r.cart_unit as Unit : q !== null && q > 1 ? 'each' : null;
    // A weighed price left at Shop mode's 1 lb (or oz, kg) is for 1 of it, so it's learned by the pound.
    return { name: r.name, priceCents: c === null ? null : Math.round(c * (q ?? 1)), quantity: q ?? (weighed && c !== null ? 1 : null), category: null, unit };
  });
  const by = byWho(who);
  const orderRef = typeof trip.orderRef === 'string' && trip.orderRef.trim() ? trip.orderRef.trim().slice(0, 60) : null;
  const id = db.transaction(() => {
    const tripId = Number(db.prepare('INSERT INTO shopping_trips (day, store, total_cents, tax_cents, source, added_by, kind, tip_cents, order_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(trip.day, store, totalCents, taxCents, source, by, kind, tipCents, orderRef).lastInsertRowid);
    const add = db.prepare('INSERT INTO shopping_trip_items (trip_id, name, price_cents, quantity, category, product_id, unit, frozen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const listName = new Map(onList.map((r) => [r.id, r.name]));
    for (const i of items) {
      // An online order's things (a phone case, ink) aren't food the household keeps: no product, so no prices.
      const productId = kind === 'online' ? null : productFor({ name: i.name, priceCents: i.priceCents, category: i.category, hint: i.hint });
      add.run(tripId, i.name, i.priceCents, i.quantity, i.category, productId, i.unit ?? null, i.frozen && productId !== null ? trip.day : null);
      // The receipt's line was this list item, and the household agreed it was bought: the list's word is another name for it.
      const said = i.listItemId !== null && i.listItemId !== undefined ? listName.get(i.listItemId) : undefined;
      if (productId !== null && said) learnListName(productId, said);
    }
    const del = db.prepare('DELETE FROM shopping_items WHERE id = ?');
    for (const r of onList) del.run(r.id);
    return tripId;
  })();
  if (!quiet) {
    logger.info({ trip: id, source, kind, items: items.length, cleared: onList.length }, 'Shopping trip recorded');
    emitShopping();
  }
  return getTrip(id)!;
}

/** At most this many orders in one import call; the page sends a long history in parts. */
export const IMPORT_MOST = 500;

/**
 * Orders brought in from a shop's file (Amazon's order history, read on the phone: features/shopping/amazon-orders.ts),
 * each a groceries or online trip with its order number. One already here (same number and kind) is left out, so
 * importing the same file again adds nothing. All or nothing: a bad one saves none.
 */
export function importOrders(raw: unknown, who: string): { added: number; already: number } {
  if (!Array.isArray(raw) || !raw.length) throw new ShoppingError('There are no orders to bring in.');
  if (raw.length > IMPORT_MOST) throw new ShoppingError(`At most ${IMPORT_MOST} orders at a time.`);
  const db = getDb();
  const here = db.prepare('SELECT 1 FROM shopping_trips WHERE order_ref = ? AND kind = ?');
  let added = 0, already = 0;
  db.transaction(() => {
    for (const o of raw as Record<string, unknown>[]) {
      const ref = typeof o?.['orderRef'] === 'string' ? o['orderRef'].trim() : '';
      if (!ref) throw new ShoppingError('An order has no order number.');
      const kind: TripKind = o['kind'] === 'groceries' ? 'groceries' : 'online';
      if (here.get(ref.slice(0, 60), kind)) { already++; continue; }
      saveTrip({ day: o['day'] as string, store: (o['store'] as string | null) ?? null, totalCents: o['totalCents'] as number,
        taxCents: (o['taxCents'] as number | null | undefined) ?? null, source: 'typed', kind, orderRef: ref,
        items: Array.isArray(o['items']) ? o['items'] as never : [] }, who, true);
      added++;
    }
  })();
  logger.info({ added, already }, 'Orders imported');
  if (added) emitShopping();
  return { added, already };
}

/**
 * Trips brought in from HomeHub Shopping's saved copy (the phone's try-out: Import a saved list). A trip already here
 * (the same day, shop, total, kind and lines, whoever saved it) is left out, so importing the same file again adds
 * nothing; two alike in the file are both kept when neither is here yet. Orders with a number go through
 * importOrders. All or nothing: a bad one saves none.
 */
export function importTrips(raw: unknown, who: string): { added: number; already: number } {
  if (!Array.isArray(raw) || !raw.length) throw new ShoppingError('There are no trips to bring in.');
  if (raw.length > IMPORT_MOST) throw new ShoppingError(`At most ${IMPORT_MOST} trips at a time.`);
  const db = getDb();
  const onDay = db.prepare('SELECT * FROM shopping_trips WHERE day = ? AND order_ref IS NULL');
  // How many of each trip are here: counted per day, as the file's trips come to that day.
  const here = new Map<string, Map<string, number>>();
  const hereOn = (day: string) => {
    let m = here.get(day);
    if (!m) {
      m = new Map();
      for (const t of withItems(onDay.all(day) as TripRow[])) { const k = tripPrint(t); m.set(k, (m.get(k) ?? 0) + 1); }
      here.set(day, m);
    }
    return m;
  };
  let added = 0, already = 0;
  db.transaction(() => {
    for (const o of raw as Record<string, unknown>[]) {
      const kind: TripKind = o?.['kind'] === 'dining' ? 'dining' : 'groceries';
      const trip: NewTrip = { day: o?.['day'] as string, store: (o?.['store'] as string | null) ?? null, totalCents: o?.['totalCents'] as number,
        taxCents: (o?.['taxCents'] as number | null | undefined) ?? null, source: 'typed', kind,
        tipCents: kind === 'dining' ? (o['tipCents'] as number | null | undefined) ?? null : null,
        items: kind === 'dining' ? [] : Array.isArray(o?.['items']) ? o['items'] as never : [] };
      const m = typeof trip.day === 'string' && DAY.test(trip.day) ? hereOn(trip.day) : null;
      const k = m ? tripPrint({ ...trip, store: typeof trip.store === 'string' ? trip.store.trim().slice(0, LIMITS.store) : null,
        items: (trip.items as { name?: unknown; priceCents?: unknown }[]).map((i) => ({ name: cleanName(String(i?.name ?? '')), priceCents: i?.priceCents ?? null })) }) : '';
      // Counted against what was here before this import, so two alike in the file both go in.
      if (m && (m.get(k) ?? 0) > 0) { m.set(k, m.get(k)! - 1); already++; continue; }
      saveTrip(trip, who, true);
      added++;
    }
  })();
  logger.info({ added, already }, 'Trips imported');
  if (added) emitShopping();
  return { added, already };
}

/** A trip as importTrips compares it: day, shop (any case), kind, total, tax, tip and its lines' names and prices. */
function tripPrint(t: { day: string; store: string | null; kind?: TripKind | string; totalCents: unknown; taxCents?: unknown; tipCents?: unknown; items?: readonly { name: string; priceCents: unknown }[] }): string {
  const lines = (t.items ?? []).map((i) => `${sameKey(i.name)}=${i.priceCents ?? ''}`).sort();
  return [t.day, (t.store ?? '').trim().toLowerCase(), t.kind ?? 'groceries', t.totalCents, t.taxCents ?? '', t.tipCents ?? '', ...lines].join('|');
}

interface TripRow { id: number; day: string; store: string | null; total_cents: number; tax_cents: number | null; source: 'typed' | 'receipt'; added_by: string | null; kind: string | null; tip_cents: number | null; order_ref?: string | null }
interface TripItemRow { trip_id: number; name: string; price_cents: number | null; quantity: number | null; category: string | null; product_id: number | null; unit: string | null }

function withItems(rows: TripRow[]): Trip[] {
  if (!rows.length) return [];
  const items = getDb().prepare(`SELECT * FROM shopping_trip_items WHERE trip_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`)
    .all(...rows.map((r) => r.id)) as TripItemRow[];
  return rows.map((r) => ({
    id: r.id, day: r.day, store: r.store, totalCents: r.total_cents, taxCents: r.tax_cents, source: r.source, addedBy: r.added_by,
    kind: tripKind(r.kind), tipCents: r.tip_cents, orderRef: r.order_ref ?? null,
    items: items.filter((i) => i.trip_id === r.id).map((i) => ({
      name: i.name, priceCents: i.price_cents, quantity: i.quantity,
      category: CATEGORIES.includes(i.category as Category) ? (i.category as Category) : null,
      productId: i.product_id, unit: unitOf(i.unit),
    })),
  }));
}

export function getTrip(id: number): Trip | null {
  return withItems(getDb().prepare('SELECT * FROM shopping_trips WHERE id = ?').all(id) as TripRow[])[0] ?? null;
}

export function deleteTrip(id: number): void {
  if (getDb().prepare('DELETE FROM shopping_trips WHERE id = ?').run(id).changes) emitShopping();
}

export interface MonthSpending {
  month: string;
  totalCents: number;
  trips: Trip[];
  byStore: { store: string | null; cents: number; trips: number }[];
  /** From receipts' items, by kind; the rest of the month's total is in notItemizedCents and taxCents. */
  byCategory: { category: Category; cents: number }[];
  taxCents: number;
  notItemizedCents: number;
  /** The months before and including this one, oldest first: up to 12. Groceries; dining out and online apart. */
  months: { month: string; totalCents: number; trips: number; diningCents: number; onlineCents: number }[];
  /** Eating out this month: restaurants' bills, not in totalCents. */
  dining: { cents: number; trips: number; tipCents: number };
  /** Online orders this month that aren't groceries, by shop, the most first: not in totalCents. */
  online: { store: string; cents: number; orders: number }[];
}

const monthAfter = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const monthBefore = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 - n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export function spending(month = dayKey(new Date()).slice(0, 7)): MonthSpending {
  if (!MONTH.test(month)) throw new ShoppingError('month must be YYYY-MM.');
  const db = getDb();
  const trips = withItems(db.prepare('SELECT * FROM shopping_trips WHERE day >= ? AND day < ? ORDER BY day DESC, id DESC')
    .all(`${month}-01`, `${monthAfter(month)}-01`) as TripRow[]);
  const stores = new Map<string, { store: string | null; cents: number; trips: number }>();
  const kinds = new Map<Category, number>();
  let taxCents = 0, notItemizedCents = 0;
  const dining = { cents: 0, trips: 0, tipCents: 0 };
  const online = new Map<string, { store: string; cents: number; orders: number }>();
  for (const t of trips) {
    if (t.kind === 'dining') { dining.cents += t.totalCents; dining.trips += 1; dining.tipCents += t.tipCents ?? 0; continue; }
    if (t.kind === 'online') {
      const name = t.store?.trim() || 'Online', o = online.get(name.toLowerCase()) ?? { store: name, cents: 0, orders: 0 };
      o.cents += t.totalCents; o.orders += 1;
      online.set(name.toLowerCase(), o);
      continue;
    }
    const key = (t.store ?? '').toLowerCase();
    const s = stores.get(key) ?? { store: t.store, cents: 0, trips: 0 };
    s.cents += t.totalCents; s.trips += 1;
    stores.set(key, s);
    const priced = t.items.filter((i) => i.priceCents !== null);
    if (!priced.length) { notItemizedCents += t.totalCents; continue; }
    taxCents += t.taxCents ?? 0;
    for (const i of priced) kinds.set(i.category ?? 'other', (kinds.get(i.category ?? 'other') ?? 0) + i.priceCents!);
  }
  const first = monthBefore(month, 11);
  const months = db.prepare(`SELECT substr(day, 1, 7) AS month,
      SUM(CASE WHEN kind = 'groceries' THEN total_cents ELSE 0 END) AS total, SUM(kind = 'groceries') AS trips,
      SUM(CASE WHEN kind = 'dining' THEN total_cents ELSE 0 END) AS dining,
      SUM(CASE WHEN kind = 'online' THEN total_cents ELSE 0 END) AS online FROM shopping_trips
    WHERE day >= ? AND day < ? GROUP BY month ORDER BY month`).all(`${first}-01`, `${monthAfter(month)}-01`) as { month: string; total: number; trips: number; dining: number; online: number }[];
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const series: MonthSpending['months'] = [];
  for (let n = 11; n >= 0; n--) {
    const m = monthBefore(month, n);
    const row = byMonth.get(m);
    if (row || series.length) series.push({ month: m, totalCents: row?.total ?? 0, trips: row?.trips ?? 0, diningCents: row?.dining ?? 0, onlineCents: row?.online ?? 0 });
  }
  return {
    month,
    totalCents: trips.filter((t) => t.kind === 'groceries').reduce((s, t) => s + t.totalCents, 0),
    trips,
    byStore: [...stores.values()].sort((a, b) => b.cents - a.cents),
    byCategory: [...kinds.entries()].filter(([, c]) => c > 0).map(([category, c]) => ({ category, cents: c })).sort((a, b) => b.cents - a.cents),
    taxCents,
    notItemizedCents,
    months: series.length ? series : [{ month, totalCents: 0, trips: 0, diningCents: 0, onlineCents: 0 }],
    dining,
    online: [...online.values()].sort((a, b) => b.cents - a.cents),
  };
}

/**
 * Spending pace: "On pace for about $450 this month, a little more than usual ($410)." No budget to set:
 * usual is the middle of the three months before, and it's said only for the month we're in, once a week
 * of it has gone, and once HomeHub has three whole months of trips to compare with (the first trip ever
 * no later than the 7th of the earliest one, and a trip in each). Until then it stays quiet.
 */
export const PACE = { fromDay: 8, months: 3, same: 0.1, little: 0.25 } as const;

export interface SpendingPace {
  /** What the month will come to at this rate. */
  paceCents: number;
  /** The middle of the three months before. */
  usualCents: number;
  compared: 'much-less' | 'less' | 'same' | 'more' | 'much-more';
}

export function spendingPace(today = dayKey(new Date())): SpendingPace | null {
  const month = today.slice(0, 7);
  const day = Number(today.slice(8, 10));
  if (!MONTH.test(month) || !(day >= PACE.fromDay)) return null;
  const db = getDb();
  const earliest = monthBefore(month, PACE.months);
  // Groceries only: eating out is its own spending.
  const first = (db.prepare("SELECT MIN(day) AS day FROM shopping_trips WHERE kind = 'groceries'").get() as { day: string | null }).day;
  if (!first || first > `${earliest}-${String(PACE.fromDay - 1).padStart(2, '0')}`) return null;
  const totals: number[] = [];
  for (let n = 1; n <= PACE.months; n++) {
    const m = monthBefore(month, n);
    const row = db.prepare("SELECT COUNT(*) AS trips, COALESCE(SUM(total_cents), 0) AS total FROM shopping_trips WHERE day >= ? AND day < ? AND kind = 'groceries'")
      .get(`${m}-01`, `${monthAfter(m)}-01`) as { trips: number; total: number };
    if (!row.trips) return null;
    totals.push(row.total);
  }
  const usualCents = [...totals].sort((a, b) => a - b)[Math.floor(PACE.months / 2)];
  if (usualCents <= 0) return null;
  const spent = (db.prepare("SELECT COALESCE(SUM(total_cents), 0) AS total FROM shopping_trips WHERE day >= ? AND day <= ? AND kind = 'groceries'")
    .get(`${month}-01`, today) as { total: number }).total;
  const [y, mo] = month.split('-').map(Number);
  const days = new Date(y, mo, 0).getDate();
  const paceCents = Math.round(spent * days / Math.min(day, days));
  const r = paceCents / usualCents - 1;
  const compared = r < -PACE.little ? 'much-less' : r < -PACE.same ? 'less' : r <= PACE.same ? 'same' : r <= PACE.little ? 'more' : 'much-more';
  return { paceCents, usualCents, compared };
}

// ── Voice and Chat ──────────────────────────────────────────────

export type ShoppingAsk = { op: 'add' | 'remove'; items: string[]; lang: Lang } | { op: 'read'; lang: Lang } | { op: 'usual'; lang: Lang };
export interface ShoppingAnswer { response: string; actions: ActionTaken[]; lang: Lang }

// Kept together when a list is split on "and".
const ONE_THING = /\b(mac(?:aroni)? and cheese|half and half|salt and pepper|sweet and sour|bread and butter|fish and chips|chips and salsa|pork and beans|peanut butter and jelly|black and white)\b/gi;

/**
 * "milk, eggs and bread", 牛奶、雞蛋同麵包, "sữa và trứng": each thing. Said with nothing between them, as speech
 * recognition often writes it (加雞蛋牛奶麵包落購物清單, "add lemon onion lime garlic to the list"), the grocery words
 * split it, as the Shopping page's add box does (aisle-words.ts splitRun): Chinese by its names, English only when
 * that makes three or more, so "cream cheese" and "garlic bread" stay one thing. Vietnamese isn't split this way.
 */
export function splitItems(said: string): string[] {
  const kept: string[] = [];
  const t = said.replace(ONE_THING, (m) => { kept.push(m); return `\u0000${kept.length - 1}\u0000`; });
  return t.split(/\s*(?:,|，|、|;|；|&|(?<!\p{L})(?:and|plus|và|với)(?!\p{L})|同埋|仲有|還有|还有|以及|同|和|及|跟)\s*/iu)
    .map((p) => p.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[Number(n)]))
    .map(cleanName)
    .flatMap((p) => {
      if (kept.some((k) => p.toLowerCase() === k.toLowerCase())) return [p];
      const run = splitRun(p);
      return run && (splitChinese(p) || run.length >= 3) ? run.map(cleanName) : [p];
    })
    .filter((p) => p && sameKey(p));
}

// The list by any of its names: the shopping list, cart, basket or bag.
const EN_LIST = String.raw`(?:the\s+|our\s+|my\s+)?(?:(?:shopping|grocery|groceries)(?:\s+(?:list|cart|basket|bag))?|cart)`;
// Also 街市袋 and 街市單 (the market bag and list), the shopping cart, and 收條 (the receipt), as people say them;
// 街時代 is how speech recognition hears 街市袋.
const ZH_LIST = '(?:個|个|張|张)?(?:購物清單|购物清单|購物單|购物单|購物列表|购物列表|購物車|购物车|購物籃|购物篮|購物袋|购物袋|買嘢清單|买东西清单|買嘢單|買餸清單|买菜清单|買菜清單|買餸單|買菜單|买菜单|街市清單|街市单|街市單|街市袋|街時代|街时代|收條|收条|清單|清单)';
const ZH_IN = '(?:度|入面|裡面|里面|裡|里|上面|上)?';
const ZH_TAIL = '(?:啦|吧|呀|喇|啊|先|唔該|唔该|謝謝|谢谢)*';
const VI_LIST = String.raw`(?:danh\s+sách(?:\s+(?:mua\s+sắm|đi\s+chợ|chợ|mua\s+đồ|đồ\s+cần\s+mua|đi\s+siêu\s+thị))?|giỏ(?:\s+(?:hàng|đồ|mua\s+sắm|đi\s+chợ|chợ))?)`;

/** A shopping-list command, if that's what this is. */
export function readShopping(text: string): ShoppingAsk | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 300) return null;
  const lang = langOf(t);
  const items = (said: string, op: 'add' | 'remove'): ShoppingAsk | null => {
    const list = splitItems(said);
    return list.length ? { op, items: list, lang } : null;
  };

  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+|can you\s+|could you\s+|would you\s+)?/i, '').replace(/\s+please$/i, '');
    // "Add the usual": what's running low (family/restock.ts).
    if (new RegExp(String.raw`^(?:add|put)\s+(?:(?:the|our)\s+usuals?(?:\s+(?:stuff|things|items))?|what\s+(?:we(?:'re|’re|\s+are)\s+(?:running\s+)?low\s+on|we\s+usually\s+buy|(?:is|'s|’s)\s+running\s+low))(?:\s+(?:to|on|onto)\s+(?:${EN_LIST}|the\s+list|our\s+list))?$`, 'i').test(s)) {
      return { op: 'usual', lang };
    }
    let m = new RegExp(String.raw`^(?:add|put|write)\s+(.+?)\s+(?:to|on|onto|in|into)\s+(?:${EN_LIST}|the\s+list|our\s+list|my\s+list)$`, 'i').exec(s);
    if (m) return items(m[1], 'add');
    m = new RegExp(String.raw`^add\s+to\s+${EN_LIST}\s*[:,]?\s+(.+)$`, 'i').exec(s);
    if (m) return items(m[1], 'add');
    m = new RegExp(String.raw`^(?:remove|delete|take|cross|scratch|tick)\s+(.+?)\s+(?:off(?:\s+of)?|from|out\s+of)\s+(?:${EN_LIST}|the\s+list|our\s+list|my\s+list)$`, 'i').exec(s);
    if (m) return items(m[1], 'remove');
    if (/^(?:(?:show|tell)\s+me\s+)?(?:what(?:'s|’s|\s+is|\s+are)\s+(?:on|in)|read(?:\s+me|\s+out)?|tell\s+me|show(?:\s+me)?|check)\s+(?:the\s+|our\s+|my\s+)?(?:(?:shopping|grocery)\s+(?:list|cart|basket|bag)|cart)$/i.test(s)
      || /^what\s+(?:do|should)\s+(?:we|i)\s+(?:need\s+to\s+)?(?:buy|get)(?:\s+(?:at|from)\s+the\s+(?:store|supermarket|shops?|grocery store))?$/i.test(s)
      || /^what\s+do\s+we\s+need\s+(?:from|at)\s+the\s+(?:store|supermarket|shops?|grocery store)$/i.test(s)) {
      return { op: 'read', lang };
    }
    return null;
  }

  if (lang === 'vi') {
    const s = t.replace(/^(?:làm ơn|vui lòng|hãy)\s+/i, '').replace(/\s+(?:giùm|giúp|dùm)(?:\s+(?:tôi|mình|con|em))?$/i, '');
    if (new RegExp(String.raw`^thêm\s+(?:những\s+|các\s+)?(?:thứ|món|đồ)\s+(?:(?:hay|thường)\s+mua|sắp\s+hết)(?:\s+vào\s+${VI_LIST})?$`, 'iu').test(s)) {
      return { op: 'usual', lang };
    }
    let m = new RegExp(String.raw`^(?:thêm|ghi|bỏ|cho)\s+(.+?)\s+vào\s+${VI_LIST}$`, 'iu').exec(s);
    if (m) return items(m[1], 'add');
    m = new RegExp(String.raw`^(?:xóa|xoá|bỏ|gạch(?:\s+bỏ)?|gỡ)\s+(.+?)\s+(?:khỏi|ra\s+khỏi)\s+${VI_LIST}$`, 'iu').exec(s);
    if (m) return items(m[1], 'remove');
    if (new RegExp(String.raw`^${VI_LIST}\s+(?:có\s+gì|có\s+những\s+gì|gồm\s+những\s+gì|gồm\s+gì)(?:\s+(?:vậy|thế|không|nhỉ))?$`, 'iu').test(s)
      || new RegExp(String.raw`^(?:đọc|xem)\s+${VI_LIST}$`, 'iu').test(s)
      || /^(?:cần|phải)\s+mua\s+(?:những\s+)?gì(?:\s+(?:vậy|thế|nhỉ))?$/iu.test(s)) {
      return { op: 'read', lang };
    }
    return null;
  }

  // Cantonese and Mandarin.
  // Speech recognition puts spaces between characters; a name in letters keeps its own (加 oat milk 落購物清單).
  const s = t.replace(/^(?:幫我|帮我|請|请|麻煩你|麻烦你|麻煩|麻烦|唔該|唔该)+/u, '')
    .replace(/(?<=[\u3400-\u9fff，、])\s+|\s+(?=[\u3400-\u9fff，、])/gu, '');
  // 加返平時嗰啲, 加返就快用晒嘅嘢, 把常买的加到购物清单: what's running low.
  const USUAL = '(?:(?:平時|平时|平常|一般|經常|经常|成日|常)(?:買開|买开|用開|用开|買|买)?|(?:就快|快)(?:用晒|用完|冇晒|没了|吃完|食晒))(?:嗰啲|那些|的|嘅)(?:嘢|東西|东西)?';
  if (new RegExp(`^(?:加|添|放)(?:返|埋|上)?${USUAL}(?:(?:落|入|進|进|到)${ZH_LIST}${ZH_IN})?${ZH_TAIL}$`, 'u').test(s)
    || new RegExp(`^(?:將|将|把)${USUAL}(?:加|添|放)(?:落|入|進|进|到)${ZH_LIST}${ZH_IN}${ZH_TAIL}$`, 'u').test(s)) {
    return { op: 'usual', lang };
  }
  let m = new RegExp(`^(?:加|添|放|寫|写|記|记)(?:返|多|埋)?(.+?)(?:落|入|進|进|到|喺|在)${ZH_LIST}${ZH_IN}${ZH_TAIL}$`, 'u').exec(s);
  if (m) return items(m[1], 'add');
  m = new RegExp(`^(?:將|将|把)(.+?)(?:加|添|放|寫|写|記|记)(?:落|入|進|进|到)${ZH_LIST}${ZH_IN}${ZH_TAIL}$`, 'u').exec(s);
  if (m) return items(m[1], 'add');
  m = new RegExp(`^${ZH_LIST}${ZH_IN}(?:加|添)(?:返|多|埋|上)?(.+?)${ZH_TAIL}$`, 'u').exec(s);
  if (m) return items(m[1], 'add');
  const OUT = '(?:剔走|剔除|剔咗|刪除|删除|刪咗|删咗|删掉|刪掉|拿掉|攞走|攞咗|去掉|移除|劃走|划掉)';
  m = new RegExp(`^(?:將|将|把)?(.+?)(?:由|從|从)${ZH_LIST}${ZH_IN}${OUT}${ZH_TAIL}$`, 'u').exec(s);
  if (m) return items(m[1], 'remove');
  m = new RegExp(`^(?:喺|在)?${ZH_LIST}${ZH_IN}${OUT}(.+?)${ZH_TAIL}$`, 'u').exec(s);
  if (m) return items(m[1], 'remove');
  if (new RegExp(`^${ZH_LIST}${ZH_IN}(?:有|有啲|有些)(?:咩|乜嘢|乜|什麼|什么|啲咩|哪些|啲乜)(?:嘢|東西|东西)?(?:呀|啊|嘅|的|呢)?$`, 'u').test(s)
    || new RegExp(`^(?:讀|读|睇|看|念|講|讲)(?:吓|下|一下)?${ZH_LIST}${ZH_TAIL}$`, 'u').test(s)
    || /^(?:要|需要|仲要|还要|還要)買(?:啲)?(?:咩|乜嘢|乜|什麼|什么)(?:嘢|東西|东西)?(?:呀|啊|呢)?$/u.test(s)) {
    return { op: 'read', lang };
  }
  return null;
}

const READ_AT_MOST = 12;

export function runShoppingAsk(ask: ShoppingAsk, who: string): ShoppingAnswer {
  const { lang } = ask;
  const action = (args: Record<string, unknown>, result: Record<string, unknown>): ActionTaken => ({ tool: 'shopping_list', args, result });
  if (ask.op === 'read') {
    const openItems = listItems().filter((i) => !i.ticked);
    const open = openItems.map((i) => i.name);
    // What's running low, after the list: "Running low, maybe: rice and eggs." Only when asked, never said by itself.
    const low = dueProducts().map((d) => nameIn(d.product, lang));
    const also = low.length ? say('shopping.running_low', lang, { items: low }) : '';
    const join = (a: string) => (also ? `${a}${lang === 'yue' || lang === 'zh' ? '' : ' '}${also}` : a);
    if (!open.length) return { response: join(say('shopping.empty', lang)), actions: [], lang };
    const response = open.length > READ_AT_MOST + 1
      ? say('shopping.list_more', lang, { items: open.slice(0, READ_AT_MOST), more: open.length - READ_AT_MOST })
      : say('shopping.list', lang, { items: open });
    // In Chat, two or more show as bullets, every one, each to tick off in the shop by its id (the sentence stays for reading aloud).
    const shown: ActionTaken[] = open.length > 1
      ? [{ tool: 'show_list', args: {}, result: { title: say('shopping.list_title', lang, { n: open.length }), items: open, ids: openItems.map((i) => i.id), ...(also ? { note: also } : {}) } }]
      : [];
    return { response: join(response), actions: shown, lang };
  }
  if (ask.op === 'usual') {
    const low = dueProducts().map((d) => nameIn(d.product, lang));
    if (!low.length) return { response: say('shopping.nothing_low', lang), actions: [], lang };
    const { added } = addItems(low, who, 'low');
    if (!added.length) return { response: say('shopping.nothing_low', lang), actions: [], lang };
    return { response: say('shopping.added', lang, { items: added }), actions: [action({ add: added }, { success: true })], lang };
  }
  if (ask.op === 'remove') {
    const { removed, notOn } = removeByNames(ask.items);
    if (!removed.length) return { response: say('shopping.not_on', lang, { items: notOn }), actions: [], lang };
    return { response: say('shopping.removed', lang, { items: removed }), actions: [action({ remove: removed }, { success: true })], lang };
  }
  const { added, already } = addItems(ask.items, who);
  if (!added.length) return { response: say('shopping.already', lang, { items: already }), actions: [], lang };
  const response = already.length ? say('shopping.added_already', lang, { added, already }) : say('shopping.added', lang, { items: added });
  // "Already got it?": added all the same, with when it was last bought, so a mistake is noticed.
  const today = dayKey(new Date());
  const notes = boughtRecently(added, today).slice(0, 2).map((r) => r.store
    ? say('shopping.bought_recently', lang, { item: r.name, when: when(r.day, lang, today), store: r.store })
    : say('shopping.bought_recently_nostore', lang, { item: r.name, when: when(r.day, lang, today) }));
  const sep = lang === 'yue' || lang === 'zh' ? '' : ' ';
  return { response: [response, ...notes].join(sep), actions: [action({ add: added }, { success: true })], lang };
}

/**
 * heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. aiAvailable: Chat with
 * Claude, which takes what the rules aren't sure of (a price question about a thing they can't name).
 */
export function runShoppingCommand(text: string, who: string, heard?: Lang | null, aiAvailable = false): ShoppingAnswer | null {
  const ask = readShopping(text);
  if (ask) return runShoppingAsk({ ...ask, lang: asHeard(ask.lang, heard) }, who);
  // "Did I get garlic in November?", 上個月喺H Mart使咗幾多錢？: what was bought (family/purchases.ts), before the
  // price questions, so "how much did I pay for garlic in November?" is November's, not the last time's.
  // "How much was milk last time?", 上次牛奶幾錢？: price memory (family/prices.ts).
  // "What should we use up?", 雪櫃有咩要食咗佢？: fresh food to eat first (family/use-soon.ts).
  // "What's for dinner?", 今晚食咩好？: dishes from what's in the kitchen (family/dinner.ts).
  // "Scallions are green onions", 蔥即係青蔥: another name for something bought (family/same-names.ts).
  // "I put the pork belly in the freezer", 冰格有咩？: the freezer (family/freezer.ts), before "X is Y" (same names).
  return runFreezerCommand(text, heard) ?? runTeachCommand(text, heard) ?? runPurchaseCommand(text, heard, aiAvailable) ?? runPriceCommand(text, heard, aiAvailable) ?? runUseSoonCommand(text, heard) ?? runDinnerCommand(text, heard);
}

/**
 * Words that may be about shopping, for the voice speaker's Claude fallback (nlp.service.ts): a price, buying,
 * running out, the list, the fridge or freezer, dinner. Only then is Claude given the shopping tool for what was heard.
 */
export const SHOPPING_WORDS = /幾錢|几钱|多少錢|多少钱|價|价|買|买|冇晒|冇咗|沒有了|没有了|没了|用晒|用完|食晒|吃完|購物|购物|清單|清单|街市|餸|雪櫃|雪柜|冰箱|冰格|冷凍|冷冻|今晚食|今晚吃|今晚煮|使咗|花咗|花了|收據|收据|\b(?:price|cost|costs|pay|paid|how much|going for|buy|bought|shopping|grocer(?:y|ies)|list|out of|run out|ran out|running low|dinner|cook|use up|fridge|freezer|spend|spent|receipts?|tax)\b|bao nhiêu|giá|mua|hết|chợ|danh sách|nấu|ăn gì|tủ lạnh|tủ đông|tiêu|hóa đơn/i;

/**
 * What Claude would add or take off, each as it was said: a word that wasn't in what was heard isn't taken (Claude
 * mustn't put on the list something nobody asked for). The error to give Claude, or null when they all were.
 */
export function itemsNotSaid(items: string[], heard: string): string | null {
  const squash = (t: string) => fold(t).replace(/[\s.,!?。，！？、]+/gu, '');
  const said = squash(heard);
  const missing = items.filter((i) => !said.includes(squash(i)) && !said.includes(squash(i).replace(/(?:es|s)$/, '')));
  return missing.length ? `Not said: ${missing.join(', ')}. Use only words that were said.` : null;
}

/** Claude's tool in Chat, for what the rules don't read: "we're out of eggs and milk", 冇晒豉油. */
export const SHOPPING_TOOL = {
  type: 'function' as const,
  function: {
    name: 'shopping_list',
    description: 'The household’s shopping list. "add" what someone says they need to buy or have run out of; "remove" what they say to take off it; '
      + '"read" to say what is on it; "use_soon" for fresh food to eat first; "freezer" for what is in the freezer; "dinner" for dinner ideas from what is in the kitchen; "usual" to add what the household is running low on ("add the usual"); "price" for what things cost, from the household’s receipts (mode "last": last time, "usual": usually, '
      + '"cheapest": which shop is cheapest); "history" for what was bought, from the household’s saved trips: say which "question" '
      + '(bought: whether and when a thing was bought; last: when it was last bought; often: how often; amount: how much of it; cost: what it cost each time; '
      + 'spent: money spent on groceries, on a thing in items, a category, at a store, or in all; dining: money spent eating out (restaurant bills, kept apart from groceries); online orders that aren’t groceries (Amazon, Temu) are kept apart too: ask spent with that store; trip: what was bought on a trip, at a store or on a day; where: which shops it was bought at; '
      + 'last_visit: the last trip to a store; top_items: what most was spent on; dearest: the most expensive thing; top_stores: the shops gone to most; '
      + 'biggest: the biggest trip; tax: tax paid; trend: whether a thing’s price went up or down; good_price: whether "price" is a good price for it), '
      + 'with "from" and "to" (YYYY-MM-DD, both included) when a time was said ("in November": its first and last day). Never make up an answer: say what it returns. '
      + 'Use only items the person named, each short, as they said it ("milk", "雞蛋", "nước mắm").',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'read', 'price', 'usual', 'use_soon', 'freezer', 'dinner', 'history'] },
        items: { type: 'array', items: { type: 'string' }, description: 'For add and remove: the items. For price: each thing asked about, all in one call. For history: each thing asked about, all in one call ("beets and limes": both).' },
        mode: { type: 'string', enum: ['last', 'usual', 'cheapest'], description: 'For price.' },
        question: { type: 'string', enum: [...PURCHASE_QS], description: 'For history.' },
        store: { type: 'string', description: 'For history: a shop, as said.' },
        category: { type: 'string', enum: [...CATEGORIES], description: 'For history’s spent: a kind of thing.' },
        from: { type: 'string', description: 'For history: the first day asked about, YYYY-MM-DD.' },
        to: { type: 'string', description: 'For history: the last day asked about, YYYY-MM-DD.' },
        price: { type: 'number', description: 'For history’s good_price: the price asked about, in dollars.' },
        same_as: {
          type: 'array',
          description: 'For price and history, only when asking again after notKnown: for each word the person said that is another name for exactly the same thing as one in knownItems (scallion and green onion; not onion and green onion, or milk and oat milk, which are different things), the word they said and the known name now in items. HomeHub remembers it.',
          items: { type: 'object', properties: { said: { type: 'string' }, known: { type: 'string' } }, required: ['said', 'known'] },
        },
      },
      required: ['action'],
    },
  },
};

/** One Claude turn's shopping tool calls: whether the known names were given yet, and the answer given then. */
export interface ShoppingToolTurn { offered: boolean; missed: ShoppingAnswer | null }

/**
 * A shopping tool call from Claude, in Chat or on a voice speaker. A price or history question about a name HomeHub
 * doesn't know isn't the answer yet, the first time: Claude is given the names of what the household has bought, to
 * ask again with the one that's the same thing (family/same-names.ts), and HomeHub's answer is kept in case it
 * doesn't (`turn.missed`, said when Claude stops). heard: what the person said, so only their words are learned.
 */
export function shoppingToolStep(args: Record<string, unknown>, who: string, lang: Lang, heard: string, turn: ShoppingToolTurn):
  { final: ShoppingAnswer } | { reply: Record<string, unknown> } | { error: string } {
  const asks = args['action'] === 'price' || args['action'] === 'history';
  if (asks) learnSameAs(args['same_as'], heard);
  const r = runShoppingTool(args, who, lang);
  if ('error' in r) return r;
  if (asks && !turn.offered) {
    const notKnown = unknownItems(args);
    const knownItems = notKnown.length ? knownItemNames() : [];
    if (knownItems.length) {
      turn.offered = true;
      turn.missed = r;
      return { reply: {
        notKnown, knownItems,
        note: 'HomeHub has nothing saved by the names in notKnown. If one is another name for exactly the same thing as one in knownItems, call shopping_list once more with that known name in items and same_as [{said, known}]. If none is, call nothing more: HomeHub will answer.',
      } };
    }
  }
  return { final: r };
}

export function runShoppingTool(args: Record<string, unknown>, who: string, lang: Lang): ShoppingAnswer | { error: string } {
  const op = args['action'];
  if (op === 'read' || op === 'usual') return runShoppingAsk(op === 'read' ? { op, lang } : { op, lang }, who);
  if (op === 'use_soon') return runUseSoonAsk(lang);
  if (op === 'freezer') return runFreezerAsk(lang);
  if (op === 'dinner') return runDinnerAsk(lang);
  if (op === 'history') return runPurchaseTool(args, lang);
  if (op === 'price') {
    const items = Array.isArray(args['items']) ? args['items'].filter((i): i is string => typeof i === 'string').map(cleanName).filter(Boolean).slice(0, 6) : [];
    if (!items.length) return { error: 'items is required: the things to price' };
    const mode: PriceMode = args['mode'] === 'usual' || args['mode'] === 'cheapest' ? args['mode'] : 'last';
    return runPriceAsk({ item: items[0], items: items.length > 1 ? items : undefined, mode, lang, known: true });
  }
  if (op !== 'add' && op !== 'remove') return { error: 'action must be add, remove, read, usual, use_soon, freezer, dinner, price or history' };
  const items = Array.isArray(args['items']) ? args['items'].filter((i): i is string => typeof i === 'string').map(cleanName).filter(Boolean) : [];
  if (!items.length) return { error: 'items is required: what to add or remove' };
  return runShoppingAsk({ op, items, lang }, who);
}
