/**
 * What the household buys, whatever it's called: "Milk, 2%, gallon" on one receipt, "MILK WHOLE" read as "Whole
 * milk" on another, and 牛奶 on the list are one product, milk. Price memory, running low and use soon
 * (docs/SHOPPING_SMARTS_PLAN.md) all count by product.
 *
 * Claude names the product while it reads a receipt (family/receipts.ts): plain English, singular ("milk",
 * "chicken thigh"), its Cantonese, Mandarin and Vietnamese names, and how long fresh food keeps. Every name a
 * product is read or said by is kept, so what people say finds it. When a receipt line is the same as an item
 * on the list, the list's word becomes another name for it: someone wrote 豉油, the receipt read "Soy sauce", and
 * 豉油 finds soy sauce from then on.
 *
 * Without Claude (a typed trip, or a line the household added or renamed), a thing is found by its name, or
 * becomes a product named as it was written. Nothing here leaves the HomeHub.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { emitShopping } from '../socket';
import { CATEGORIES, cleanName, sameKey, ShoppingError, type Category } from './shopping';

export const UNITS = ['lb', 'kg', 'oz', 'each'] as const;
export type Unit = typeof UNITS[number];

/** A product's names: `name` in English (or as first written, without a receipt), then the others. */
export interface ProductNames { name: string; yue: string | null; zh: string | null; vi: string | null }

export interface Product extends ProductNames {
  id: number;
  slug: string;
  category: Category | null;
  /** Fresh food: about how many days it keeps once bought. Null: it keeps. */
  keepsDays: number | null;
  /** 'never': not suggested when running low. */
  remind: 'yes' | 'never';
  snoozeUntil: string | null;
  /** The household has edited it, so receipts no longer change it. */
  fixed: boolean;
}

/** What a receipt line says the thing is (family/receipts.ts): from Claude, checked. */
export interface ProductHint { slug: string; yue: string | null; zh: string | null; vi: string | null; keepsDays: number | null }

export const PRODUCT_LIMITS = { slug: 60, name: 80, keepsDays: 365 };

export type Source = 'receipt' | 'list' | 'claude' | 'household';

interface ProductRow {
  id: number; slug: string; name_en: string; name_yue: string | null; name_zh: string | null; name_vi: string | null;
  category: string | null; keeps_days: number | null; remind: 'yes' | 'never'; snooze_until: string | null; fixed: number;
}

const toProduct = (r: ProductRow): Product => ({
  id: r.id, slug: r.slug, name: r.name_en, yue: r.name_yue, zh: r.name_zh, vi: r.name_vi,
  category: CATEGORIES.includes(r.category as Category) ? (r.category as Category) : null,
  keepsDays: r.keeps_days, remind: r.remind, snoozeUntil: r.snooze_until, fixed: !!r.fixed,
});

/** "Milk", from "milk". Chinese and other scripts are left as they are. */
const capital = (s: string) => s.charAt(0).toLocaleUpperCase('en-US') + s.slice(1);

/** A slug as kept: lower case, single spaces, no punctuation at the ends. Empty when there's nothing to it. */
export function slugOf(said: string): string {
  return cleanName(String(said ?? '')).toLowerCase().replace(/\s+/g, ' ').slice(0, PRODUCT_LIMITS.slug).trim();
}

/** A days count from 1 to a year, or null. */
export function keepsDaysOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= PRODUCT_LIMITS.keepsDays ? n : null;
}

/** A name as kept for a language, or null. */
const nameOf = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const n = cleanName(v);
  return n ? n : null;
};

/** The hint as sent by Claude or the Shopping page, checked; null when it doesn't name a thing. */
export function hintOf(raw: unknown): ProductHint | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const slug = typeof o['slug'] === 'string' ? slugOf(o['slug']) : '';
  if (!slug || !sameKey(slug)) return null;
  return { slug, yue: nameOf(o['yue']), zh: nameOf(o['zh']), vi: nameOf(o['vi']), keepsDays: keepsDaysOf(o['keepsDays']) };
}

export const unitOf = (v: unknown): Unit | null => (UNITS.includes(v as Unit) ? (v as Unit) : null);

/**
 * Receipt lines that aren't a thing bought: savings, deposits, bag fees, and lines printed only as a department.
 * Claude leaves these without a product; this catches them in typed trips and old receipts.
 */
const NOT_A_THING = /^(?:savings?|discounts?|coupons?|promo(?:tion)?s?|member savings|instant savings|bag(?:s| fee)?|paper bags?|plastic bags?|bottle deposits?|deposits?|crv|fees?|tax|tips?|grocery|groceries|produce|meat|meats|deli|dairy|bakery|seafood|frozen|misc(?:ellaneous)?|general merchandise|household|health (?:and|&) beauty|other)$/i;

/**
 * Other names for the same thing, so asking "how much were scallions?" finds green onion though no receipt has
 * said "scallion" yet. Only names that are truly the same thing; leek isn't green onion, yam isn't sweet potato.
 */
const SAME_THING: readonly (readonly string[])[] = [
  ['green onion', 'scallion', 'spring onion'],
  ['cilantro', 'coriander', 'coriander leaf', 'chinese parsley'],
  ['eggplant', 'aubergine'],
  ['zucchini', 'courgette'],
  ['bok choy', 'bok choi', 'pak choi', 'pak choy'],
  ['chickpea', 'garbanzo', 'garbanzo bean'],
  ['bell pepper', 'capsicum', 'sweet pepper'],
  ['shrimp', 'prawn'],
  ['ground beef', 'minced beef', 'beef mince'],
  ['ground pork', 'minced pork', 'pork mince'],
  ['snow pea', 'mangetout'],
  ['arugula', 'rocket'],
  ['napa cabbage', 'chinese cabbage', 'wombok'],
  ['daikon', 'white radish', 'daikon radish'],
  ['gai lan', 'chinese broccoli', 'kai lan'],
  ['choy sum', 'yu choy', 'yu choy sum'],
  ['cornstarch', 'corn starch', 'cornflour'],
  ['powdered sugar', 'icing sugar', 'confectioners sugar'],
];
let sameThing: Map<string, string[]> | null = null;
/** The other names for what this name (as a key) is, as keys. */
function otherNames(key: string): string[] {
  if (!sameThing) {
    sameThing = new Map();
    for (const group of SAME_THING) {
      const keys = group.map(sameKey);
      for (const k of keys) sameThing.set(k, keys.filter((o) => o !== k));
    }
  }
  return sameThing.get(key) ?? [];
}

/** The name HomeHub uses for a thing with other names ("scallion" → "green onion"); else the name as it is. */
export function usualName(name: string): string {
  const key = sameKey(name);
  const group = SAME_THING.find((g) => g.some((n) => sameKey(n) === key));
  return group ? group[0] : name;
}

/** The product a name is known by, if any; or, when none, by another name for the same thing. */
export function findProduct(name: string): Product | null {
  const key = sameKey(name);
  if (!key) return null;
  const find = getDb().prepare(`SELECT p.* FROM shopping_product_names n JOIN shopping_products p ON p.id = n.product_id WHERE n.name_key = ?`);
  for (const k of [key, ...otherNames(key)]) {
    const row = find.get(k) as ProductRow | undefined;
    if (row) return toProduct(row);
  }
  return null;
}

export function getProduct(id: number): Product | null {
  const row = getDb().prepare('SELECT * FROM shopping_products WHERE id = ?').get(id) as ProductRow | undefined;
  return row ? toProduct(row) : null;
}

/** Every product, by name, for the item sheet's "Same as…". */
export function listProducts(): Product[] {
  return (getDb().prepare('SELECT * FROM shopping_products ORDER BY name_en COLLATE NOCASE').all() as ProductRow[]).map(toProduct);
}

/**
 * Another name for a product. A name already taken by another product moves only when the new source is
 * surer: the household's own word always wins, a list match beats what a receipt or Claude said.
 */
export function addName(productId: number, name: string | null, source: Source): void {
  const key = name ? sameKey(name) : '';
  if (!key) return;
  const db = getDb();
  const had = db.prepare('SELECT product_id, source FROM shopping_product_names WHERE name_key = ?').get(key) as { product_id: number; source: Source } | undefined;
  if (!had) {
    db.prepare('INSERT INTO shopping_product_names (name_key, product_id, source) VALUES (?, ?, ?)').run(key, productId, source);
    return;
  }
  if (had.product_id === productId) {
    if (source === 'household' && had.source !== 'household') db.prepare('UPDATE shopping_product_names SET source = ? WHERE name_key = ?').run(source, key);
    return;
  }
  const rank: Record<Source, number> = { claude: 0, receipt: 0, list: 1, household: 2 };
  if (rank[source] > rank[had.source] || (source === 'list' && had.source === 'list')) {
    db.prepare('UPDATE shopping_product_names SET product_id = ?, source = ? WHERE name_key = ?').run(productId, source, key);
  }
}

function create(slug: string, name: string, category: Category | null): number {
  const db = getDb();
  const taken = db.prepare('SELECT id FROM shopping_products WHERE slug = ?').get(slug) as { id: number } | undefined;
  if (taken) return taken.id;
  return Number(db.prepare('INSERT INTO shopping_products (slug, name_en, category) VALUES (?, ?, ?)').run(slug, name, category).lastInsertRowid);
}

/**
 * The product a bought item is, found or made. With a receipt's hint: by its slug or any of its names, else a new
 * product, and the hint fills in what's still unknown about it (never what the household set). Without one: by
 * the item's name, else a new product with that name. Null for lines that aren't a thing (savings, fees).
 */
export function productFor(item: { name: string; priceCents?: number | null; category: Category | null; hint?: ProductHint | null }): number | null {
  if (item.priceCents !== null && item.priceCents !== undefined && item.priceCents < 0) return null;
  const name = cleanName(item.name);
  const hint = item.hint ?? null;
  if (!hint && (!name || NOT_A_THING.test(name.replace(/[.:]+$/, '')))) return null;
  const db = getDb();

  if (!hint) {
    const known = findProduct(name);
    if (known) return known.id;
    if (!sameKey(name)) return null;
    const id = create(slugOf(name) || name.toLowerCase().slice(0, PRODUCT_LIMITS.slug), capital(name), item.category);
    addName(id, name, 'receipt');
    return id;
  }

  const found = [hint.slug, hint.yue, hint.zh, hint.vi, name].map((n) => (n ? findProduct(n) : null)).find((p) => p) ?? null;
  const id = found?.id ?? create(hint.slug, capital(hint.slug), item.category);
  // Known only by a receipt's wording until now ("Milk, 2%, gallon", from before products): it takes the plain name.
  if (found && !found.fixed && found.slug !== hint.slug && !found.yue && !found.zh && !found.vi && !db.prepare('SELECT 1 FROM shopping_products WHERE slug = ?').get(hint.slug)) {
    db.prepare('UPDATE shopping_products SET slug = ?, name_en = ? WHERE id = ?').run(hint.slug, capital(hint.slug), id);
  }
  if (!found?.fixed) {
    db.prepare(`UPDATE shopping_products SET name_yue = COALESCE(name_yue, ?), name_zh = COALESCE(name_zh, ?), name_vi = COALESCE(name_vi, ?),
      category = COALESCE(category, ?), keeps_days = COALESCE(keeps_days, ?) WHERE id = ?`)
      .run(hint.yue, hint.zh, hint.vi, item.category, hint.keepsDays, id);
  }
  addName(id, hint.slug, 'claude');
  for (const n of [hint.yue, hint.zh, hint.vi]) addName(id, n, 'claude');
  if (name) addName(id, name, 'receipt');
  return id;
}

/** The list's word for a product it was matched to on a receipt, kept as another of its names. */
export function learnListName(productId: number, listName: string): void {
  addName(productId, listName, 'list');
}

export interface ProductChange {
  name?: string; yue?: string | null; zh?: string | null; vi?: string | null;
  category?: Category | null; keepsDays?: number | null; remind?: 'yes' | 'never';
}

/** The household's change: kept as said, and receipts no longer change it. */
export function updateProduct(id: number, change: ProductChange): Product {
  const p = getProduct(id);
  if (!p) throw new ShoppingError('That item isn’t known.');
  const next = { ...p };
  if (change.name !== undefined) {
    const n = nameOf(change.name);
    if (!n) throw new ShoppingError('The name can’t be empty.');
    next.name = n;
  }
  for (const k of ['yue', 'zh', 'vi'] as const) if (change[k] !== undefined) next[k] = nameOf(change[k]);
  if (change.category !== undefined) {
    if (change.category !== null && !CATEGORIES.includes(change.category)) throw new ShoppingError('That kind isn’t known.');
    next.category = change.category;
  }
  if (change.keepsDays !== undefined) {
    if (change.keepsDays !== null && keepsDaysOf(change.keepsDays) === null) throw new ShoppingError(`Keeps is a number of days, 1 to ${PRODUCT_LIMITS.keepsDays}.`);
    next.keepsDays = change.keepsDays === null ? null : keepsDaysOf(change.keepsDays);
  }
  if (change.remind !== undefined) {
    if (change.remind !== 'yes' && change.remind !== 'never') throw new ShoppingError('remind is yes or never.');
    next.remind = change.remind;
  }
  const db = getDb();
  db.transaction(() => {
    db.prepare(`UPDATE shopping_products SET name_en = ?, name_yue = ?, name_zh = ?, name_vi = ?, category = ?, keeps_days = ?, remind = ?, fixed = 1 WHERE id = ?`)
      .run(next.name, next.yue, next.zh, next.vi, next.category, next.keepsDays, next.remind, id);
    for (const n of [next.name, next.yue, next.zh, next.vi]) addName(id, n, 'household');
  })();
  emitShopping();
  return getProduct(id)!;
}

/**
 * "This is the same as…": everything bought as `fromId` becomes `intoId`, with all its names. What `intoId` doesn't
 * know yet comes from `fromId`.
 */
export function mergeProducts(fromId: number, intoId: number): Product {
  if (fromId === intoId) throw new ShoppingError('That’s the same item.');
  const from = getProduct(fromId), into = getProduct(intoId);
  if (!from || !into) throw new ShoppingError('That item isn’t known.');
  const db = getDb();
  db.transaction(() => {
    db.prepare('UPDATE shopping_trip_items SET product_id = ? WHERE product_id = ?').run(intoId, fromId);
    db.prepare('UPDATE shopping_product_names SET product_id = ? WHERE product_id = ?').run(intoId, fromId);
    db.prepare(`UPDATE shopping_products SET name_yue = COALESCE(name_yue, ?), name_zh = COALESCE(name_zh, ?), name_vi = COALESCE(name_vi, ?),
      category = COALESCE(category, ?), keeps_days = COALESCE(keeps_days, ?), fixed = 1 WHERE id = ?`)
      .run(from.yue, from.zh, from.vi, from.category, from.keepsDays, intoId);
    db.prepare('DELETE FROM shopping_products WHERE id = ?').run(fromId);
    // Its old name stays another name for it, so the next receipt finds the merged one.
    addName(intoId, from.slug, 'household');
    addName(intoId, from.name, 'household');
  })();
  logger.info({ from: fromId, into: intoId }, 'Shopping products merged');
  emitShopping();
  return getProduct(intoId)!;
}

/** What the item sheet shows of a product's buying: how often, and the last time. */
export function productHistory(id: number): { trips: number; lastDay: string | null; lastStore: string | null } {
  const row = getDb().prepare(`SELECT COUNT(DISTINCT t.id) AS trips, MAX(t.day) AS last FROM shopping_trip_items i
    JOIN shopping_trips t ON t.id = i.trip_id WHERE i.product_id = ?`).get(id) as { trips: number; last: string | null };
  const lastStore = row.last
    ? (getDb().prepare(`SELECT t.store FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
        WHERE i.product_id = ? ORDER BY t.day DESC, t.id DESC LIMIT 1`).get(id) as { store: string | null } | undefined)?.store ?? null
    : null;
  return { trips: row.trips, lastDay: row.last, lastStore };
}

/**
 * Trip items saved before products, or restored from an older backup: matched by name, once. Lines that aren't a
 * thing stay without one.
 */
export function linkOldItems(): number {
  const db = getDb();
  const rows = db.prepare(`SELECT i.id, i.name, i.price_cents, i.category FROM shopping_trip_items i WHERE i.product_id IS NULL`)
    .all() as { id: number; name: string; price_cents: number | null; category: string | null }[];
  if (!rows.length) return 0;
  let linked = 0;
  db.transaction(() => {
    const set = db.prepare('UPDATE shopping_trip_items SET product_id = ? WHERE id = ?');
    for (const r of rows) {
      const category = CATEGORIES.includes(r.category as Category) ? (r.category as Category) : null;
      const id = productFor({ name: r.name, priceCents: r.price_cents, category });
      if (id !== null) { set.run(id, r.id); linked++; }
    }
  })();
  if (linked) logger.info({ linked, of: rows.length }, 'Shopping: old trip items matched to products');
  return linked;
}
