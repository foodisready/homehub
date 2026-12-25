/**
 * Amazon's order history, brought in to Spending (docs/ONLINE_PURCHASES_PLAN.md, 2026-12-24). The household asks
 * Amazon for it (Account → Request your data → Your Orders) and picks the file it emails: the zip, or the
 * Retail.OrderHistory CSV inside. It's read here on the phone, with rules and no AI, and shown before anything is
 * saved; the Shopping page then sends the orders to POST /api/shopping/orders/import, which leaves out any already
 * there by order number. Food and drink in an order count as groceries (the household said so, 12-24); the rest is
 * an online order, by shop. No Angular, so Node tests it.
 */
import { guessAisle, type AisleCategory } from './aisle-words';

export interface OrderItem { name: string; priceCents: number; quantity: number | null; category: AisleCategory | null }
/** One order's groceries, or the rest of it: what the import endpoint takes. */
export interface ImportOrder { orderRef: string; day: string; store: string; totalCents: number; kind: 'groceries' | 'online'; items: OrderItem[] }
export interface ReadOrders {
  orders: ImportOrder[];
  /** Orders found (each counted once, even when it's both groceries and the rest). */
  count: number;
  from: string; to: string;
  onlineCents: number; groceryCents: number;
  /** Left out: cancelled orders, and lines with no price or date. */
  cancelled: number;
}
export type OrdersError = 'not-amazon' | 'no-orders' | 'unreadable';

/** Food and drink: these kinds count as groceries. */
const FOOD = new Set<AisleCategory>(['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'snacks']);
/**
 * Not food, though a food word is in the name: a rice cooker, a water bottle, a coffee maker, dog food. Amazon's names
 * are long, so a food word alone isn't enough. "24 bottles" of water and K-Cups are food, so only "bottle" and "cup".
 */
const NOT_FOOD = /\b(?:makers?|cookers?|kettles?|bottle|filters?|lamps?|cases?|covers?|chargers?|cables?|holders?|containers?|grinders?|machines?|mugs?|(?<!k-)cup|tumblers?|dispensers?|storage|organi[sz]ers?|racks?|stands?|toys?|books?|kindle|shirts?|socks|shoes|pillows?|mats?|towels?|brush(?:es)?|warmers?|scales?|pots?|pans?|skillets?|woks?|knives|knife|spoons?|forks?|chopsticks|bowls?|plates?|lids?|trays?|candles?|soap|shampoo|lotion|vitamins?|supplements?|capsules|softgels|gummies|tablets?|dogs?|cats?|pets?|puppy|kitten|plants?|garden|fertili[sz]er|seeds? for|decor|ornaments?|sticker|keychain|phone|iphone|samsung|usb|battery|batteries|replacement|compatible|refill|cartridges?|ink|toner|set of|pack of \d+ (?:sheets|bags))\b/i;

/** Whether an Amazon line is food or drink, and its kind when it is. */
export function groceryKind(name: string): AisleCategory | null {
  if (NOT_FOOD.test(name)) return null;
  const k = guessAisle(name);
  return k && FOOD.has(k) ? k : null;
}

/** Amazon's names run long ("Anker USB C Charger, 20W Fast…"): up to the first comma or dash past 12 letters, at most 80. */
export function shortName(name: string): string {
  const s = name.replace(/\s+/g, ' ').trim();
  const cut = s.slice(12).search(/\s*(?:,|\s-\s|\s\|\s|\(|–)/);
  const short = cut >= 0 ? s.slice(0, 12 + cut) : s;
  return short.length > 80 ? short.slice(0, 79).replace(/\s+\S*$/, '') + '…' : short;
}

/** A CSV's rows, quotes and all (RFC 4180). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** "$1,234.56", "12.99", "'12.99'" → cents; null for "Not Available" or nothing. */
export function moneyCents(v: string | undefined): number | null {
  const s = (v ?? '').replace(/[$,'\s]/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

const pad = (n: number) => String(n).padStart(2, '0');
/** An order's day on this phone's calendar: "2026-12-05T18:22:11Z", "2026-12-05 18:22:11 UTC", "12/05/2026". */
export function orderDay(v: string | undefined): string | null {
  const s = (v ?? '').trim();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${pad(+us[1])}-${pad(+us[2])}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const iso = s.replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(?:UTC|Z)?$/i, '$1T$2Z');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(iso) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The column for each thing, by its name in the header, whatever order or version of the file. */
function columns(header: string[]) {
  const h = header.map((x) => x.trim().toLowerCase());
  const at = (...names: string[]) => { for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; };
  return {
    id: at('order id'), date: at('order date'), name: at('product name', 'title'), total: at('total owed', 'item total', 'total amount'),
    unit: at('unit price'), qty: at('quantity'), status: at('order status'),
  };
}

/**
 * The orders in one or more of Amazon's order history CSVs, split into groceries and the rest; orders dated after
 * today are left out. A string when the files aren't Amazon's order history or hold no orders.
 */
export function readAmazonOrders(csvs: readonly string[], today: string): ReadOrders | OrdersError {
  const lines = new Map<string, { day: string; items: OrderItem[] }>();
  const cancelled = new Set<string>();
  let amazon = false;
  for (const text of csvs) {
    const [header, ...rows] = parseCsv(text);
    if (!header) continue;
    const c = columns(header);
    if (c.id < 0 || c.date < 0 || c.name < 0 || (c.total < 0 && c.unit < 0)) continue;
    amazon = true;
    for (const r of rows) {
      const ref = (r[c.id] ?? '').trim();
      if (!ref) continue;
      if (c.status >= 0 && /cancel/i.test(r[c.status] ?? '')) { cancelled.add(ref); continue; }
      const day = orderDay(r[c.date]);
      const qty = c.qty >= 0 ? Number(r[c.qty]) : NaN;
      const quantity = Number.isFinite(qty) && qty > 0 ? qty : null;
      const total = c.total >= 0 ? moneyCents(r[c.total]) : null;
      const unit = c.unit >= 0 ? moneyCents(r[c.unit]) : null;
      const priceCents = total ?? (unit !== null ? Math.round(unit * (quantity ?? 1)) : null);
      const name = (r[c.name] ?? '').trim();
      if (!day || day > today || !name || priceCents === null || priceCents <= 0) continue;
      const o = lines.get(ref) ?? { day, items: [] };
      o.items.push({ name: shortName(name), priceCents, quantity, category: groceryKind(name) });
      lines.set(ref, o);
    }
  }
  if (!amazon) return 'not-amazon';
  const orders: ImportOrder[] = [];
  for (const [ref, o] of lines) {
    const food = o.items.filter((i) => i.category), rest = o.items.filter((i) => !i.category);
    for (const [kind, items] of [['groceries', food], ['online', rest]] as const) {
      if (items.length) orders.push({ orderRef: ref, day: o.day, store: 'Amazon', kind, items, totalCents: items.reduce((s, i) => s + i.priceCents, 0) });
    }
  }
  if (!orders.length) return 'no-orders';
  orders.sort((a, b) => a.day.localeCompare(b.day));
  const sum = (k: 'groceries' | 'online') => orders.filter((o) => o.kind === k).reduce((s, o) => s + o.totalCents, 0);
  return { orders, count: lines.size, from: orders[0].day, to: orders[orders.length - 1].day, onlineCents: sum('online'), groceryCents: sum('groceries'), cancelled: cancelled.size };
}

/**
 * Moves one order's line between groceries and the rest (the preview's tick): the orders as they'd be saved. key is
 * `${orderRef}|${name}`, the line's order and name.
 */
export function withGroceries(orders: readonly ImportOrder[], notFood: ReadonlySet<string>): ImportOrder[] {
  const by = new Map<string, { day: string; items: OrderItem[] }>();
  for (const o of orders) {
    const g = by.get(o.orderRef) ?? { day: o.day, items: [] };
    g.items.push(...o.items);
    by.set(o.orderRef, g);
  }
  const out: ImportOrder[] = [];
  for (const [ref, g] of by) {
    const food = g.items.filter((i) => i.category && !notFood.has(`${ref}|${i.name}`));
    const rest = g.items.filter((i) => !food.includes(i)).map((i) => ({ ...i, category: null }));
    for (const [kind, items] of [['groceries', food], ['online', rest]] as const) {
      if (items.length) out.push({ orderRef: ref, day: g.day, store: 'Amazon', kind, items, totalCents: items.reduce((s, i) => s + i.priceCents, 0) });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** The order history CSVs in Amazon's zip (Your Orders/Retail.OrderHistory.1/Retail.OrderHistory.1.csv, …). */
export async function csvsInZip(bytes: Uint8Array): Promise<string[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The central directory's end: its last 22 bytes and up to 64 KB of comment before them.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: string[] = [];
  for (let n = 0; n < count && v.getUint32(at, true) === 0x02014b50; n++) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true), extra = v.getUint16(at + 30, true), comment = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extra + comment;
    if (!/OrderHistory[^/]*\.csv$/i.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out.push(new TextDecoder().decode(data));
    else if (method === 8) {
      const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.push(await new Response(stream).text());
    }
  }
  return out;
}

/** What a picked file holds: a zip's order CSVs, or the CSV itself. */
export async function readOrderFile(file: { name: string; arrayBuffer(): Promise<ArrayBuffer> }, today: string): Promise<ReadOrders | OrdersError> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const csvs = zip ? await csvsInZip(bytes) : [new TextDecoder().decode(bytes)];
    return csvs.length ? readAmazonOrders(csvs, today) : 'not-amazon';
  } catch {
    return 'unreadable';
  }
}

/** For the preview: each month with orders, the newest first. */
export function byMonth(orders: readonly ImportOrder[]): { month: string; orders: number; onlineCents: number; groceryCents: number }[] {
  const m = new Map<string, { month: string; refs: Set<string>; onlineCents: number; groceryCents: number }>();
  for (const o of orders) {
    const k = o.day.slice(0, 7), g = m.get(k) ?? { month: k, refs: new Set(), onlineCents: 0, groceryCents: 0 };
    g.refs.add(o.orderRef);
    if (o.kind === 'online') g.onlineCents += o.totalCents; else g.groceryCents += o.totalCents;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.month.localeCompare(a.month)).map((g) => ({ month: g.month, orders: g.refs.size, onlineCents: g.onlineCents, groceryCents: g.groceryCents }));
}
