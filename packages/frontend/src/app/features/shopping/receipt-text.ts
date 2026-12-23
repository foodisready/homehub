/**
 * A receipt's lines, as the phone's own reader sees them (receipt-ocr.ts), made into what Done shopping fills in
 * (2026-12-22): the shop, the day, each item and its price (with the weight or count printed beside it), the tax and
 * the total, or for a restaurant's bill the tip. No Claude: the words are the receipt's own, tidied ("SMALL TARO ROOT
 * LB" becomes "Small taro root"), and an item on the shopping list takes the list's name. A line that may be misread is
 * marked unsure, and the items plus tax are checked against the total. Plain logic, tested by receipt-text.spec.ts.
 */
import { guessAisle } from './aisle-words';
import type { Category } from './shopping-logic';

/**
 * One piece of text the reader found, and where: [left, top, right, bottom] in the photo's pixels; with the reader's
 * own rectangle, its middle, angle (radians) and height, when it gives them. score: 0–1.
 */
export interface OcrLine { text: string; score: number; box: [number, number, number, number]; center?: [number, number]; angle?: number; width?: number; height?: number }

export interface ReceiptItem {
  /** null: a name whose price couldn't be read, kept when the items don't add up, to fill in. */
  name: string; priceCents: number | null; quantity: number | null; unit: 'lb' | 'kg' | 'oz' | 'each' | null; category: Category;
  listItemId: number | null;
  /** The reader wasn't sure of this line's letters or its price. */
  unsure: boolean;
}

export interface ReadReceipt {
  kind: 'groceries' | 'dining';
  store: string | null; day: string | null;
  totalCents: number | null; taxCents: number | null; tipCents: number | null;
  items: ReceiptItem[];
  /** The list items it found, to take off the list. */
  bought: number[];
  /** The items and tax come to the total (within 5 cents). */
  adds: boolean;
}

interface Row { text: string; amount: number | null; score: number; top: number; bottom: number }

// ── Rows ─────────────────────────────────────────────────────────────────────

/**
 * The pieces put into the receipt's printed rows: a name and its price are found apart, side by side. A piece joins a
 * row when their middles are within about half a line of each other.
 */
export function rowsOf(lines: OcrLine[]): { text: string; score: number; top: number; bottom: number }[] {
  // A photo taken at a slight angle: the rows run at the angle of the receipt's long lines, so each piece is placed by
  // where it falls across them, not straight down the photo.
  const long = lines.filter((l) => l.angle !== undefined && (l.width ?? 0) > 3 * (l.height ?? Infinity)).map((l) => l.angle!).sort((a, b) => a - b);
  const a = long.length ? long[Math.floor(long.length / 2)] : 0, cos = Math.cos(a), sin = Math.sin(a);
  const ls = lines.filter((l) => l.text.trim()).map((l) => {
    const [cx, cy] = l.center ?? [(l.box[0] + l.box[2]) / 2, (l.box[1] + l.box[3]) / 2];
    const h = Math.max(1, l.height ?? l.box[3] - l.box[1]), w = Math.max(1, l.width ?? l.box[2] - l.box[0]);
    const u = cx * cos + cy * sin, v = -cx * sin + cy * cos;
    return { ...l, u0: u - w / 2, u1: u + w / 2, mid: v, h };
  }).sort((x, y) => x.mid - y.mid);
  const rows: (typeof ls)[] = [];
  for (const l of ls) {
    const r = rows[rows.length - 1];
    if (r) {
      const mid = r.reduce((s, x) => s + x.mid, 0) / r.length, h = Math.min(l.h, ...r.map((x) => x.h));
      const overlaps = r.some((x) => Math.min(x.u1, l.u1) - Math.max(x.u0, l.u0) > 0.3 * Math.min(x.u1 - x.u0, l.u1 - l.u0));
      if (Math.abs(l.mid - mid) < 0.5 * h && !overlaps) { r.push(l); continue; }
    }
    rows.push([l]);
  }
  return rows.map((r) => {
    r.sort((x, y) => x.u0 - y.u0);
    return { text: r.map((x) => x.text.trim()).join('  '), score: Math.min(...r.map((x) => x.score)), top: Math.min(...r.map((x) => x.mid - x.h / 2)), bottom: Math.max(...r.map((x) => x.mid + x.h / 2)) };
  });
}

/**
 * Photos of one long receipt, top to bottom, made one: where the start of a photo repeats the end of the one before
 * (the overlap people leave), those rows are kept once.
 */
export function joinPhotos<T extends { text: string }>(photos: T[][]): T[] {
  const key = (r: T) => r.text.toLowerCase().replace(/[^a-z0-9]/g, '');
  let out: T[] = [];
  for (const rows of photos) {
    let best = 0;
    for (let n = Math.min(out.length, rows.length, 25); n >= 2; n--) {
      const tail = out.slice(-n).map(key), head = rows.slice(0, n).map(key);
      if (tail.filter((k, i) => k && k === head[i]).length >= Math.ceil(n * 0.7)) { best = n; break; }
    }
    out = [...out, ...rows.slice(best)];
  }
  return out;
}

// ── Amounts ──────────────────────────────────────────────────────────────────

// A price at the end of a row: "$4.99", "4.99 B", "$1.78 T1FW", "-1.30", and as readers see thermal print, "4 .99",
// "3 49", "5.29B" or "4.99 8" (the tax mark B read as 8).
const MONEY_END = /(-|−)?\$?\s?(\d{1,4})(?:\s?[.,]\s?|\s)(\d{2})(?:\s?[^\s\d.,$]{1,4}|\s[A-Za-z]?\d{1,2}[A-Za-z]{1,3}|\s\d)?\s*$/;

/** The price at the end of a row's text, in cents, and the text before it; null when it doesn't end in one. */
export function amountAtEnd(text: string): { cents: number; before: string } | null {
  const s = text.trim().replace(/\s+/g, ' ');
  const m = MONEY_END.exec(s);
  if (!m) return null;
  const [whole, neg, dollars, cents] = m;
  const before = s.slice(0, m.index).trim();
  const exact = /[.,]/.test(whole) || whole.includes('$');
  // Not a date, time, phone or long number: "11/29/2026 14 38", "770 936 88", "999999515".
  if (!exact && (/[/:\d]$|\d[\s-]\d{3}$/.test(before) || !/\p{L}/u.test(before))) return null;
  if (/\d$/.test(before) && !/\s$/.test(s.slice(0, m.index))) return null;
  // A deal or weight line's own price: "3 @ 3/1.99", "2.37 lb @ 8.99".
  if (/[/@]$/.test(before)) return null;
  const c = Number(dollars) * 100 + Number(cents);
  return { cents: neg ? -c : c, before };
}

// ── Kinds of row ─────────────────────────────────────────────────────────────

const WEIGHT = /([\dO]+(?:[.,\s][\dO]{1,3})?)\s*(lbs?|1bs?|ib|kg|oz)\s*\S{0,2}\s*\$?\s?(\d+(?:[.,\s]\d{2}))\s*\/\s*(lb|1b|ib|16|kg|oz)/i;
/** A weight line too blurred to read its numbers: "2.29 ib B $lv79/1b". */
const WEIGHTISH = /^\W*[\dO][\d.,\sO]*\s*(?:lbs?|1b|ib|kg|oz)\b.*\/\s*(?:lbs?|1b|ib|16|1T|kg|oz)\W*$/i;
const COUNT = /^(\d{1,3})\s*[@©]\s*(?:\d+\s*\/\s*)?\$?\s?(\d+(?:[.,\s]\d{2})?)/;
/** Lines that are never a thing bought. */
const NOT_ITEM = /sav\s?(?:ed|ings?)\b|you sav|regular price|m[ae]rk\s?d|discount|coupons?|cpn|\bchange\b|\bcard\b|master|visa|amex|discover|debit|credit|tender|\bcash\b|approv|\bauth|ref\s*#|sequence|points|item count|number of items|items sold|balanc|sub ?to|net sales|net subtotal|\btotal\b|\btax\b|\bta[x×](?![a-z])|\btip\b|gratuity|amount|\bpaid\b|\bdue\b|rounding|deposit refund/i;
const TOTAL = /balanc|total sales|grand total|^(?:\W*)total\b(?!\s*(?:tax|sav|number|coupon|item))|total amount|\bamount\b|credit card sale|^master|mastercard|^visa\b|^amex\b|^debit\b/i;
const NOT_TOTAL = /sub ?to|net (?:sales|subtotal)|tax|sav\s?(?:ed|ings?)|number|coupon|count|change|tip\b|discount/i;
const TAX = /\bta[x×k](?![a-z])|\bsales tax\b|\bhst\b|\bgst\b/i;
const TIP = /\btip\b|gratuity/i;
const DINING = /^\W*tip\b|gratuity|\btable\b|dine[\s-]?in|server\s*:|:\s*server\b|\bguests?\s*:/im;

const num = (s: string) => Number(s.replace(/O/g, '0').replace(/\s/g, '.').replace(',', '.'));

// ── Shops ────────────────────────────────────────────────────────────────────

const KNOWN_SHOPS = ['H Mart', 'Kroger', 'Publix', 'Costco', 'Walmart', 'Target', 'Aldi', 'Lidl', 'Whole Foods', 'Trader Joe’s', 'Sprouts', 'Safeway',
  'Food Lion', 'Wegmans', 'H-E-B', 'Meijer', 'Harris Teeter', 'Sam’s Club', 'BJ’s', 'CVS', 'Walgreens', 'Home Depot', 'Lowe’s', 'IKEA',
  '99 Ranch', 'Patel Brothers', 'Buford Highway Farmers Market', 'City Farmers Market', 'Super H Mart', 'Lotte', 'Hong Kong Supermarket',
  'Crate & Barrel', 'Ralphs', 'Vons', 'Albertsons', 'Giant', 'Stop & Shop', 'Fresh Market', 'Sprouts Farmers Market', 'Dollar Tree'];

/** How different two strings are: the edits from one to the other. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const letters = (s: string) => s.toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]/g, '');

/** The shop: one the family has used or a well-known one, found near the top even when misread a little, else the first line of words. */
export function shopOf(rows: { text: string }[], known: string[] = []): string | null {
  const top = rows.slice(0, 10).map((r) => r.text);
  const names = [...new Set([...known, ...KNOWN_SHOPS])].filter((n) => letters(n).length >= 3);
  let best: { name: string; d: number; len: number } | null = null;
  const tops = [...top, ...top.slice(0, -1).map((t, i) => `${t} ${top[i + 1]}`)];
  for (const n of names) {
    const k = letters(n);
    for (const t of tops) {
      const l = letters(t);
      // In the row ("KrogerEVERYONE"), or the row itself misread a little ("Buford Hishwau Farmers Market").
      const d = l.includes(k) ? 0 : k.length >= 8 && Math.abs(l.length - k.length) <= 3 ? distance(l, k) : 99;
      if (d <= Math.floor(k.length / 6) && (!best || d < best.d || (d === best.d && k.length > best.len))) best = { name: n, d, len: k.length };
    }
  }
  if (best) return best.name;
  for (const t of top) {
    if (amountAtEnd(t)) break;
    const s = t.replace(/\(.*?\)|\s*\(.*$/g, '').trim();
    if (/^\d|https?:|www\.|\.com|tel\b|cashier|order|transaction|^\W*$/i.test(s)) continue;
    if ((s.match(/\p{L}/gu) ?? []).length >= 4 && (s.match(/\p{L}/gu) ?? []).length / s.length > 0.6) return tidy(s).slice(0, 60);
  }
  return null;
}

// ── Days ─────────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The day printed on it as YYYY-MM-DD, or null. Not one in the future or over a year ago. */
export function dayOf(rows: { text: string }[], now = new Date()): string | null {
  const iso = (y: number, m: number, d: number) => {
    if (y < 100) y += 2000;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    const age = (now.getTime() - dt.getTime()) / 86_400_000;
    if (age < -1 || age > 400) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  for (const { text } of rows) {
    const s = text.replace(/\s+/g, ' ');
    let m = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/.exec(s);
    if (m) { const r = iso(Number(m[3]), Number(m[1]), Number(m[2])); if (r) return r; }
    m = /(?<!\d)(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{4})/.exec(s);
    if (m && MONTHS.includes(m[2].toLowerCase())) { const r = iso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1])); if (r) return r; }
    m = /\b([A-Za-z]{3})[a-z]*\.?\s(\d{1,2}),?\s(\d{4})/.exec(s);
    if (m && MONTHS.includes(m[1].toLowerCase())) { const r = iso(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2])); if (r) return r; }
    m = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(s);
    if (m) { const r = iso(Number(m[1]), Number(m[2]), Number(m[3])); if (r) return r; }
  }
  return null;
}

// ── Names ────────────────────────────────────────────────────────────────────

/** A receipt's name for a thing, tidied: no codes, weight words or tax marks, and in sentence case when it was all capitals. */
export function tidy(name: string): string {
  let s = name.replace(/\s+/g, ' ').trim()
    .replace(/^(?:WT|W|N|SC|\d{4,}\w?|#\s?\d+|[A-Z]?\d{1,3}\.|[a-z])\s+/, '')    // a weighed mark, an item code, "P16." on a menu
    .replace(/^[A-Z0-9]{1,4}\/(?=[A-Z])/i, '')                               // a brand code: "PMO/EXTRA-SOFT TOFU"
    .replace(/\s+(?:\[.*|\(\d+\/.*)$/, '')                               // "[FAMILY…", "(12/$29.99)"
    .replace(/\s+\$?\d*[.,]\d{1,2}\s?\w?$/, '')                         // a price misread too far to be one: ".28"
    .replace(/(?:\s+(?:LB|LBS|EA|EACH|KG|OZ|PC|\d+#|#\d*))+$/i, '')     // sold by: "LB", "EA", "5#"
    .replace(/\s+\d+(?:\.\d+)?\s?(?:[o0]z|lb|g|kg|ml|l)\b\.?$/i, '')       // a size at the end: "11oz", "5oz", "1 L"
    .trim();
  // English then Vietnamese, as some markets print them: "GREEN POMELO I BUOI DA XANH".
  const two = /^(.{3,}?)\s(?:I|\||l|1)\s(.{3,})$/.exec(s);
  if (two) s = two[1];
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) s = s.charAt(0) + s.slice(1).toLowerCase();
  return s.replace(/\s+/g, ' ').trim();
}

/** Words of a name for matching: lower case, one each (limes → lime, tomatoes → tomato). */
function words(s: string): string[] {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1)
    .map((w) => w.replace(/(?:oes|ies)$/, (e) => (e === 'ies' ? 'y' : 'o')).replace(/(?<=[^s])s$/, ''));
}
const sameWord = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && distance(a, b) <= 1);

/** The shopping list item a receipt line is, when every word of the list's name is in the line's: "Lime" for "LIMES". */
export function listMatch(name: string, list: { id: number; name: string }[], taken: Set<number>): { id: number; name: string } | null {
  const w = words(name);
  let best: { id: number; name: string; n: number } | null = null;
  for (const i of list) {
    if (taken.has(i.id)) continue;
    const lw = words(i.name);
    if (!lw.length || !lw.every((x) => w.some((y) => sameWord(x, y)))) continue;
    if (!best || lw.length > best.n) best = { id: i.id, name: i.name, n: lw.length };
  }
  return best && { id: best.id, name: best.name };
}

// ── The receipt ──────────────────────────────────────────────────────────────

const UNSURE = 0.85;

/** The receipt in these rows (from rowsOf, joined across photos). list: the shopping list, to match. stores: shops used before. */
export function readReceipt(rowsIn: { text: string; score: number; top?: number; bottom?: number }[], o: { list?: { id: number; name: string }[]; stores?: string[]; now?: Date } = {}): ReadReceipt {
  const rows: Row[] = rowsIn.map((r) => {
    const a = amountAtEnd(r.text);
    return { text: a ? a.before : r.text.trim(), amount: a ? a.cents : null, score: r.score, top: r.top ?? 0, bottom: r.bottom ?? 0 };
  });
  const all = rowsIn.map((r) => r.text).join('\n');
  const kind: 'groceries' | 'dining' = DINING.test(all) ? 'dining' : 'groceries';
  const store = shopOf(rowsIn, o.stores);
  const day = dayOf(rowsIn, o.now);

  // Where the items end: the first subtotal, tax or total line.
  const endAt = rows.findIndex((r) => r.amount !== null && (/sub ?to|net sales|net subtotal|^\W*total\b|balanc/i.test(r.text) || TAX.test(r.text)));
  const end = endAt < 0 ? rows.length : endAt;

  let tax: number | null = null, tip: number | null = null;
  const totals: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.amount === null || r.amount < 0) continue;
    if (tax === null && TAX.test(r.text) && !/total\s+tax/i.test(r.text) && i >= end - 1) tax = r.amount;
    else if (tax === null && /total\s+tax/i.test(r.text)) tax = r.amount;
    if (tip === null && TIP.test(r.text)) tip = r.amount;
    if (TOTAL.test(r.text) && !NOT_TOTAL.test(r.text)) totals.push(r.amount);
  }

  // The tax misread: the total less the subtotal printed above it.
  if (tax === null) {
    const sub = rows.find((r) => r.amount !== null && /sub ?to|net sales|net subtotal/i.test(r.text) && r.amount !== Math.max(...totals))?.amount ?? null;
    const paid = totals.length ? Math.max(...totals) : null;
    if (sub !== null && paid !== null && paid - sub > 0 && paid - sub < 0.2 * paid && rows.some((r) => TAX.test(r.text))) tax = paid - sub;
  }

  const items: ReceiptItem[] = [];
  if (kind === 'groceries') {
    type Qty = { quantity: number; unit: ReceiptItem['unit']; each: number | null };
    let pending: Qty | null = null;
    let nameOnly: Row | null = null;          // a name printed with its price on the next row ("1 @ $39.95   $39.95")
    let priceOnly: { cents: number; qty: Qty | null; score: number } | null = null;  // a weight row that took the price, before its name
    const qtyOf = (t: string): Qty | null => {
      const w = WEIGHT.exec(t);
      if (w) {
        const u = w[4].toLowerCase().replace(/^1b|^ib/, 'lb') as 'lb' | 'kg' | 'oz';
        return { quantity: num(w[1]), unit: u === 'lb' || u === 'kg' || u === 'oz' ? u : 'lb', each: Math.round(num(w[3]) * 100) };
      }
      if (WEIGHTISH.test(t)) return { quantity: NaN, unit: 'lb', each: null };
      const c = COUNT.exec(t);
      if (c && !/\p{L}{3,}/u.test(t.replace(/\beach\b/i, ''))) return { quantity: Number(c[1]), unit: 'each', each: /\//.test(t.split('@')[1] ?? '') ? null : Math.round(num(c[2]) * 100) };
      return null;
    };
    const fits = (q: Qty, cents: number) => !Number.isNaN(q.quantity) && (q.each === null || q.unit === 'each' || Math.abs(Math.round(q.quantity * q.each) - cents) <= 2);
    // A name whose price was never found: kept in its place for now, unpriced.
    const dangle = () => {
      if (!nameOnly) return;
      const name = tidy(nameOnly.text);
      // Not before the first item: that's the shop's name and address.
      if (items.length && (name.match(/\p{L}/gu) ?? []).length >= 3) items.push({ name, priceCents: null, quantity: null, unit: null, category: (guessAisle(name) as Category | null) ?? 'other', listItemId: null, unsure: true });
      nameOnly = null;
    };
    const push = (text: string, cents: number, q: Qty | null, score: number) => {
      const name = tidy(text);
      if ((name.match(/\p{L}/gu) ?? []).length < 2) return;
      const w = q && fits(q, cents) ? q : null;
      items.push({ name, priceCents: cents, quantity: w ? w.quantity : null, unit: w ? w.unit : null, category: (guessAisle(name) as Category | null) ?? 'other', listItemId: null, unsure: score < UNSURE });
    };
    for (let i = 0; i < end; i++) {
      const r = rows[i];
      // "1 @ $9.99 each (24/$233.99)": a count line whose last number is a case's price, not an item's.
      if (/\(\s*\d+\s*\/|\beach\b/i.test(r.text) && /^\W*\d{1,3}\s*\S?\s*\$?\d/.test(r.text)) {
        const c = /^\W*(\d{1,3})/.exec(r.text)!;
        pending = { quantity: Number(c[1]), unit: 'each', each: null };
        continue;
      }
      const q = qtyOf(r.text);
      if (q) {
        if (r.amount !== null && nameOnly) { push(nameOnly.text, r.amount, q, Math.min(r.score, nameOnly.score)); nameOnly = null; }
        else if (r.amount !== null && items.length && !priceOnly && /[a-z]{3}/i.test(rows[i + 1]?.text ?? '') && rows[i + 1]?.amount === null) priceOnly = { cents: r.amount, qty: q, score: r.score };
        else if (r.amount !== null) priceOnly = { cents: r.amount, qty: q, score: r.score };
        else {
          // Printed below its item (it multiplies out to the price above), or above the next one.
          const last = items[items.length - 1];
          if (last && last.priceCents !== null && last.quantity === null && q.each !== null && q.unit !== 'each' && Math.abs(Math.round(q.quantity * q.each) - last.priceCents) <= 2 && !pending) { last.quantity = q.quantity; last.unit = q.unit; }
          else pending = q;
        }
        continue;
      }
      if (NOT_ITEM.test(r.text)) continue;
      const lettersIn = (r.text.match(/\p{L}/gu) ?? []).length;
      if (r.amount === null) {
        if (lettersIn < 3) continue;
        if (priceOnly) { dangle(); push(r.text, priceOnly.cents, priceOnly.qty ?? pending, Math.min(r.score, priceOnly.score)); priceOnly = null; pending = null; }
        else { dangle(); nameOnly = r; }
        continue;
      }
      if (lettersIn < 2) { if (nameOnly) { push(nameOnly.text, r.amount, pending, Math.min(nameOnly.score, r.score)); nameOnly = null; pending = null; } continue; }
      if (r.amount <= 0) continue;
      dangle();
      push(r.text, r.amount, pending, r.score);
      pending = null; nameOnly = null; priceOnly = null;
    }
    dangle();
  }

  // The total: the amount paid, which the items and tax come to when they were all read. Else the one printed most.
  const sum = items.reduce((s, i) => s + (i.priceCents ?? 0), 0) + (tax ?? 0);
  let total: number | null = null;
  if (kind === 'dining') total = totals.length ? Math.max(...totals) : null;
  else if (totals.length) {
    total = totals.find((t) => Math.abs(t - sum) <= 5) ?? null;
    if (total === null) {
      const n = new Map<number, number>();
      for (const t of totals) n.set(t, (n.get(t) ?? 0) + 1);
      total = [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }
  }
  const adds = total !== null && kind === 'groceries' && Math.abs(total - sum) <= 5;
  // Unpriced names: only worth asking about when something's missing, and only a few (else they're the reader's noise).
  const unpriced = items.filter((i) => i.priceCents === null);
  if (adds || unpriced.length > 3) for (const u of unpriced) items.splice(items.indexOf(u), 1);
  // When it adds up, every price is right: nothing to check.
  if (adds) for (const i of items) i.unsure = false;

  // On the shopping list: the line takes the list's name.
  const taken = new Set<number>();
  for (const i of items) {
    const m = listMatch(i.name, o.list ?? [], taken);
    if (m) { i.listItemId = m.id; i.name = m.name; taken.add(m.id); const g = guessAisle(m.name) as Category | null; if (g) i.category = g; }
  }
  return { kind, store, day, totalCents: total, taxCents: tax, tipCents: kind === 'dining' ? tip : null, items, bought: [...taken], adds };
}
