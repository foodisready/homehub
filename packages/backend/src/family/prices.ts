/**
 * Price memory: what each thing cost, from the receipts the household has saved (docs/SHOPPING_SMARTS_PLAN.md).
 *
 * "How much was milk last time?", 上次牛奶幾錢？, 鸡蛋一般多少钱？, "mua trứng ở đâu rẻ nhất?": the last price, the
 * usual range and the cheapest shop, said in the language asked. The item sheet shows the same, the list what
 * it will roughly cost, and the receipt check what costs much more, or less, than usual.
 *
 * Food sold by weight is compared by the pound; everything else by the line's price (or each, when a count is
 * printed). "Usual" is the middle half of the last six months' prices, with three or more. Nothing here leaves
 * the HomeHub.
 */
import { getDb } from '../db';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { dayKey } from './checkin';
import { langOf } from './page';
import { findProduct, hintOf, unitOf, type Product, type Unit } from './products';
import { cleanName, listItems, splitItems, type ShoppingAnswer } from './shopping';

export interface PricePoint { day: string; store: string | null; priceCents: number; quantity: number | null; unit: Unit | null }
export type Basis = 'lb' | 'item';
export interface StorePrice { store: string; low: number; high: number; median: number; times: number; lastDay: string }
export interface PriceSummary {
  basis: Basis;
  last: PricePoint & { value: number };
  /** The middle half of the last six months, with three prices or more. */
  usual: { low: number; high: number; median: number } | null;
  /** Each shop, cheapest first (by its median), from the last year. */
  stores: StorePrice[];
  /** The last year's prices, oldest first, for the item sheet's little chart. */
  recent: { day: string; value: number }[];
}

const POUNDS: Partial<Record<Unit, number>> = { lb: 1, kg: 2.20462, oz: 1 / 16 };
const USUAL_DAYS = 183;
const YEAR_DAYS = 366;

/** Cents a pound, for something weighed. */
export function perPound(p: PricePoint): number | null {
  const f = p.unit ? POUNDS[p.unit] : undefined;
  return f && p.quantity && p.quantity > 0 ? Math.round(p.priceCents / (p.quantity * f)) : null;
}

/** Weighed things by the pound, when most of their prices were weighed. */
export function basisOf(points: PricePoint[]): Basis {
  const weighed = points.filter((p) => perPound(p) !== null).length;
  return weighed > 0 && weighed * 2 >= points.length ? 'lb' : 'item';
}

/** A price as compared: a pound's, or the line's (each, for a count of several). */
export function valueOf(p: PricePoint, basis: Basis): number | null {
  if (basis === 'lb') return perPound(p);
  if (p.unit === 'each' && p.quantity && Number.isInteger(p.quantity) && p.quantity > 1) return Math.round(p.priceCents / p.quantity);
  return p.priceCents;
}

const quantile = (sorted: number[], q: number): number => {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo));
};

export const daysAgo = (today: string, n: number) => dayKey(new Date(Date.parse(`${today}T12:00:00`) - n * 86_400_000));

/** What the prices say, or null without any. `points` oldest first. */
export function summarize(points: PricePoint[], today = dayKey(new Date())): PriceSummary | null {
  const year = points.filter((p) => p.day >= daysAgo(today, YEAR_DAYS) && p.priceCents > 0);
  if (!year.length) return null;
  const basis = basisOf(year);
  const valued = year.map((p) => ({ ...p, value: valueOf(p, basis) })).filter((p): p is PricePoint & { value: number } => p.value !== null);
  if (!valued.length) return null;
  const recentHalf = valued.filter((p) => p.day >= daysAgo(today, USUAL_DAYS)).map((p) => p.value).sort((a, b) => a - b);
  const usual = recentHalf.length >= 3
    ? { low: quantile(recentHalf, 0.25), high: quantile(recentHalf, 0.75), median: quantile(recentHalf, 0.5) }
    : null;
  const byStore = new Map<string, { store: string; values: number[]; lastDay: string }>();
  for (const p of valued) {
    if (!p.store) continue;
    const key = p.store.toLowerCase();
    const s = byStore.get(key) ?? { store: p.store, values: [], lastDay: p.day };
    s.values.push(p.value);
    if (p.day >= s.lastDay) { s.lastDay = p.day; s.store = p.store; }
    byStore.set(key, s);
  }
  const stores = [...byStore.values()].map((s) => {
    const v = [...s.values].sort((a, b) => a - b);
    return { store: s.store, low: v[0], high: v[v.length - 1], median: quantile(v, 0.5), times: v.length, lastDay: s.lastDay };
  }).sort((a, b) => a.median - b.median || b.times - a.times);
  return { basis, last: valued[valued.length - 1], usual, stores, recent: valued.slice(-24).map((p) => ({ day: p.day, value: p.value })) };
}

/** A product's prices from the last year, oldest first. */
export function pricePoints(productId: number): PricePoint[] {
  const rows = getDb().prepare(`SELECT t.day, t.store, i.price_cents, i.quantity, i.unit FROM shopping_trip_items i
    JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.product_id = ? AND i.price_cents > 0 AND t.day >= ? ORDER BY t.day, t.id, i.id`)
    .all(productId, daysAgo(dayKey(new Date()), YEAR_DAYS)) as { day: string; store: string | null; price_cents: number; quantity: number | null; unit: string | null }[];
  return rows.map((r) => ({ day: r.day, store: r.store, priceCents: r.price_cents, quantity: r.quantity, unit: unitOf(r.unit) }));
}

export const priceSummary = (productId: number): PriceSummary | null => summarize(pricePoints(productId));

/**
 * Much dearer or cheaper than usual: 20% past the usual range. The percent is against the usual middle. It also
 * catches a misread price on the receipt check.
 */
export function priceFlag(p: PricePoint, s: PriceSummary | null): { dir: 'up' | 'down'; pct: number } | null {
  if (!s?.usual) return null;
  const v = valueOf(p, s.basis);
  if (v === null || !s.usual.median) return null;
  const pct = Math.round((v / s.usual.median - 1) * 100);
  if (v > s.usual.high * 1.2 && pct >= 20) return { dir: 'up', pct };
  if (v < s.usual.low * 0.8 && pct <= -20) return { dir: 'down', pct: -pct };
  return null;
}

/** The receipt check's lines, each with a flag when its price is far from usual. */
export function flagLines<T extends { name: string; priceCents: number; quantity: number | null; unit: Unit | null; product: unknown }>(
  lines: T[], today = dayKey(new Date()),
): (T & { priceFlag: { dir: 'up' | 'down'; pct: number } | null })[] {
  return lines.map((l) => {
    const hint = hintOf(l.product);
    const product = hint ? [hint.slug, hint.yue, hint.zh, hint.vi].map((n) => (n ? findProduct(n) : null)).find((p) => p) ?? null : findProduct(l.name);
    const flag = product && l.priceCents > 0
      ? priceFlag({ day: today, store: null, priceCents: l.priceCents, quantity: l.quantity, unit: l.unit }, priceSummary(product.id))
      : null;
    return { ...l, priceFlag: flag };
  });
}

/** What the list will roughly cost: each item's last price, where there is one. */
export function listEstimate(): { cents: number; priced: number; unpriced: number } {
  let cents = 0, priced = 0, unpriced = 0;
  for (const i of listItems().filter((x) => !x.ticked)) {
    const p = findProduct(i.name);
    const s = p ? priceSummary(p.id) : null;
    if (s) { cents += s.last.priceCents; priced++; } else unpriced++;
  }
  return { cents, priced, unpriced };
}

// ── Asked by voice and in Chat ──────────────────────────────────

export type PriceMode = 'last' | 'usual' | 'cheapest';
/** items: several things asked about at once ("leek, beef bone and beef shank"), item the first. */
export interface PriceAsk { item: string; mode: PriceMode; lang: Lang; known: boolean; items?: string[] }

// The most things answered in one question.
const MOST_PRICES = 6;

const MONEY_TAIL = '(?:幾錢|几钱|幾多錢|几多钱|多少錢|多少钱|咩價|什麼價|什么价)';
const ZH_END = '(?:呀|啊|呢|嚟|嘅|的|㗎|喎|啦)*';

const TRAILING_WHEN = /\s+(?:(?:from|on|in|at|for|during|of)\s+)?(?:the\s+|our\s+|my\s+)?(?:(?:last|previous|latest|most\s+recent)\s+(?:time|trip|visit|receipt|order|week|month|shop(?:ping)?(?:\s+(?:trip|list|run|receipt))?|grocery(?:\s+(?:trip|run|list))?)|previously|before|recently|lately|last\s+time|or\s+(?:something|so|anything)(?:\s+like\s+that)?|again|then|at\s+the\s+(?:store|shop|market|supermarket))$/i;
const ZH_WHEN = /(?:上次|上一次|之前|最近|喺上次|在上次)$/u;
const VI_WHEN = /\s+(?:lần\s+trước|hôm\s+trước|gần\s+đây)$/iu;

/** The longest known product name that `said` starts with (whole words; or characters, in Chinese), if any. */
function knownStart(said: string): string | null {
  if (/[\u3400-\u9fff]/u.test(said)) {
    for (let n = said.length - 1; n >= 1; n--) { const c = said.slice(0, n); if (findProduct(c)) return c; }
    return null;
  }
  const words = said.split(/\s+/);
  for (let n = words.length - 1; n >= 1; n--) { const c = words.slice(0, n).join(' '); if (findProduct(c)) return c; }
  return null;
}

/**
 * A question about what something costs, if that's what this is. `known`: the thing is something bought before;
 * a question that could be about anything ("how much is X?") counts only then.
 */
export function readPriceAsk(text: string): PriceAsk | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 120) return null;
  const lang = langOf(t);
  const ask = (said: string | undefined, mode: PriceMode, sure: boolean): PriceAsk | null => {
    // When, and talk around it, isn't the thing: "tofu from the last time", "tofu on the last shopping list or
    // something", "tofu in the last trip", "tofu previously" (2026-12-09).
    let item = cleanName(said ?? '').replace(/^(?:the|a|an|some)\s+/i, '');
    for (let i = 0; i < 3; i++) item = item.replace(TRAILING_WHEN, '').trim();
    item = item.replace(ZH_WHEN, '').replace(VI_WHEN, '').trim();
    if (!item || item.length > 80) return null;
    // "leek, beef bone, beef shank", 韭菜同牛骨: each thing, unless it's one thing's name. Only the first was
    // answered before (2026-12-14). Known: all of them are, so Claude reads a misspelt one ("beed shank").
    const parts = findProduct(item) ? [item] : splitItems(item);
    if (parts.length > 1 && parts.length <= MOST_PRICES) {
      const names = parts.map((x) => (findProduct(x) ? x : knownStart(x) ?? x));
      if (!sure && !names.some((x) => findProduct(x))) return null;
      return { item: names[0], items: names, mode, lang, known: names.every((x) => !!findProduct(x)) };
    }
    if (item.length > 60) return null;
    // Else the longest known name it starts with: "tofu on sale" is tofu.
    const name = findProduct(item) ? item : knownStart(item);
    if (name) return { item: name, mode, lang, known: true };
    return sure && item.length <= 40 ? { item, mode, lang, known: false } : null;
  };

  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+)?(?:tell me\s+|do you know\s+)?/i, '');
    let m = /^how\s+much\s+(?:was|were)\s+(.+?)(?:\s+last\s+time)?$/i.exec(s)
      ?? /^(?:how\s+much\s+|what\s+)(?:did\s+|do\s+)?(?:we|i)\s+(?:pay|paid)\s+for\s+(.+?)(?:\s+last\s+time)?$/i.exec(s)
      ?? /^(?:how\s+much\s+|what\s+)did\s+(.+?)\s+cost(?:\s+(?:us|me))?(?:\s+last\s+time)?$/i.exec(s);
    if (m) return ask(m[1], 'last', true);
    m = /^how\s+much\s+(?:is|are|does|do)\s+(.+?)\s+(?:usually|normally)(?:\s+cost)?$/i.exec(s)
      ?? /^how\s+much\s+(?:is|are|does|do)\s+(.+?)\s+(?:usually|normally)\s+cost$/i.exec(s)
      ?? /^what\s+(?:is|are|does|do)\s+(.+?)\s+(?:usually|normally)\s+cost$/i.exec(s);
    if (m) return ask(m[1], 'usual', true);
    m = /^where\s+(?:is|are)\s+(.+?)\s+(?:the\s+)?cheapest$/i.exec(s)
      ?? /^where\s+(?:can|should|do)\s+(?:we|i)\s+(?:buy|get)\s+(.+?)\s+(?:the\s+)?cheapest$/i.exec(s)
      ?? /^where\s+(?:are|is)\s+(?:the\s+)?cheapest\s+(.+)$/i.exec(s)
      ?? /^which\s+(?:store|shop)\s+(?:has|sells)\s+(?:the\s+)?cheapest\s+(.+)$/i.exec(s);
    if (m) return ask(m[1], 'cheapest', true);
    m = /^how\s+much\s+(?:is|are|does|do)\s+(.+?)(?:\s+cost)?$/i.exec(s) ?? /^what(?:'s|’s|\s+is)\s+the\s+price\s+of\s+(.+)$/i.exec(s);
    if (m) return ask(m[1], 'last', false);
    return null;
  }

  if (lang === 'vi') {
    const s = t.replace(/\s+(?:vậy|thế|nhỉ|hả|ạ)$/iu, '');
    let m = /^(?:mua\s+)?(.+?)\s+ở\s+đâu\s+(?:là\s+)?rẻ\s+nhất$/iu.exec(s) ?? /^(?:chỗ|tiệm|cửa\s+hàng)\s+nào\s+bán\s+(.+?)\s+rẻ\s+nhất$/iu.exec(s);
    if (m) return ask(m[1], 'cheapest', true);
    m = /^(.+?)\s+(?:thường|bình\s+thường)\s+(?:giá\s+)?(?:bao\s+nhiêu|mấy)(?:\s+tiền)?$/iu.exec(s);
    if (m) return ask(m[1], 'usual', true);
    m = /^(?:lần\s+trước\s+)(?:mua\s+)?(.+?)\s+(?:giá\s+)?(?:bao\s+nhiêu|mấy)(?:\s+tiền)?$/iu.exec(s)
      ?? /^(?:mua\s+)?(.+?)\s+lần\s+trước\s+(?:giá\s+)?(?:bao\s+nhiêu|mấy)(?:\s+tiền)?$/iu.exec(s);
    if (m) return ask(m[1], 'last', true);
    m = /^(?:mua\s+)?(.+?)\s+(?:giá\s+)?(?:bao\s+nhiêu|mấy)\s*(?:tiền)?$/iu.exec(s) ?? /^giá\s+(.+?)\s+(?:là\s+)?(?:bao\s+nhiêu|mấy)(?:\s+tiền)?$/iu.exec(s);
    if (m) return ask(m[1], 'last', false);
    return null;
  }

  // Cantonese and Mandarin; speech recognition puts spaces between characters.
  const s = t.replace(/(?<=[㐀-鿿])\s+|\s+(?=[㐀-鿿])/gu, '').replace(/^(?:請問|请问|想問|想问|問下|问下)/u, '');
  let m = new RegExp(`^(?:去)?(?:邊度|边度|邊間|边间|邊到|边到|哪裡|哪里|哪兒|哪儿|哪家|哪間|哪间)(?:買|买)(.+?)(?:最平|最便宜|至平|平啲|便宜啲|比較便宜|比较便宜)${ZH_END}$`, 'u').exec(s)
    ?? new RegExp(`^(.+?)(?:喺|在|去)?(?:邊度|边度|邊間|边间|哪裡|哪里|哪家)(?:買|买)?(?:最平|最便宜|至平)${ZH_END}$`, 'u').exec(s);
  if (m) return ask(m[1], 'cheapest', true);
  m = new RegExp(`^(.+?)(?:通常|平時|平时|一般|正常)(?:要|係|是|賣|卖)?${MONEY_TAIL}${ZH_END}$`, 'u').exec(s);
  if (m) return ask(m[1], 'usual', true);
  m = new RegExp(`^(?:上次|上一次|上回|之前|對上一次|对上一次)(?:買|买)?(?:嘅|的)?(.+?)(?:係|是|要)?${MONEY_TAIL}${ZH_END}$`, 'u').exec(s)
    ?? new RegExp(`^(.+?)(?:上次|上一次|上回|之前)(?:買|买)?(?:係|是|要)?${MONEY_TAIL}${ZH_END}$`, 'u').exec(s);
  if (m) return ask(m[1], 'last', true);
  m = new RegExp(`^(?:買|买)?(.+?)(?:要|係|是|賣|卖)?${MONEY_TAIL}${ZH_END}$`, 'u').exec(s);
  if (m) return ask(m[1], 'last', false);
  return null;
}

const WEEKDAYS = ['setup.day.sunday', 'setup.day.monday', 'setup.day.tuesday', 'setup.day.wednesday', 'setup.day.thursday', 'setup.day.friday', 'setup.day.saturday'] as const;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "today", "on Friday", "on November 29", in the language asked. */
export function when(day: string, lang: Lang, today: string, cell = false): string {
  if (day === today) return say('shopping.when.today', lang);
  if (day === daysAgo(today, 1)) return say('shopping.when.yesterday', lang);
  const [y, mo, d] = day.split('-').map(Number);
  if (day > daysAgo(today, 7)) {
    const weekday = say(WEEKDAYS[new Date(y, mo - 1, d).getDay()], lang);
    return cell ? weekday : say('shopping.when.weekday', lang, { weekday });
  }
  return say(cell ? 'shopping.table.date' : 'shopping.when.date', lang, { monthName: MONTHS[mo - 1], month: mo, day: d });
}

/** A table for Chat to show in place of the sentences: what Chat's bubble shows (chat.component.ts). */
export interface PriceTable { columns: string[]; rows: string[][]; note?: string; title?: string }

function priceTable(items: string[], lang: Lang, today: string, note: string | undefined): PriceTable {
  const sums = items.map((item) => { const p = findProduct(item)!; return { name: itemName(p, item, lang), s: priceSummary(p.id)! }; });
  const usual = sums.some(({ s }) => s.usual && s.usual.low !== s.usual.high);
  const columns = ['item', 'price', 'store', 'when', ...(usual ? ['usual'] : [])].map((c) => say(`shopping.table.${c}` as 'shopping.table.item', lang));
  const rows = sums.map(({ name, s }) => {
    const $ = (c: number) => money(c, s.basis, lang);
    const range = s.usual && s.usual.low !== s.usual.high ? say('shopping.table.range', lang, { low: $(s.usual.low), high: $(s.usual.high) }) : '';
    const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    return [cap(name), $(s.last.value), s.last.store ?? '', cap(when(s.last.day, lang, today, true)), ...(usual ? [range] : [])];
  });
  return note ? { columns, rows, note } : { columns, rows };
}

/** "$3.49", 3.49蚊, "3.49 đô"; by the pound for something weighed. */
export function money(cents: number, basis: Basis, lang: Lang): string {
  const amount = (cents / 100).toFixed(2).replace(/\.00$/, '');
  const m = say('shopping.money', lang, { amount });
  return basis === 'lb' ? say('shopping.per_pound', lang, { price: m }) : m;
}

/** The thing, named in the language asked when its name in it is known. */
export function itemName(p: Product | null, said: string, lang: Lang): string {
  if (!p) return said;
  const own = lang === 'yue' ? p.yue : lang === 'zh' ? p.zh : lang === 'vi' ? p.vi : null;
  if (own) return own;
  if (lang === 'en') return /^[\x00-\x7f]+$/.test(p.name) ? p.name.toLowerCase() : p.name;
  return said;
}

export function runPriceAsk(ask: PriceAsk, today = dayKey(new Date())): ShoppingAnswer {
  const { lang } = ask;
  if (ask.items && ask.items.length > 1) {
    // Each thing with a price in turn, as if asked about alone; those without one said together, once.
    const priced = (item: string) => { const p = findProduct(item); return !!(p && priceSummary(p.id)); };
    const each = ask.items.filter(priced).map((item) => runPriceAsk({ ...ask, item, items: undefined }, today).response);
    const none = ask.items.filter((item) => !priced(item)).map((item) => itemName(findProduct(item), item, lang));
    const missing = none.length === 1 ? say('shopping.price_none', lang, { item: none[0] })
      : none.length ? say('shopping.price_none_many', lang, { items: none }) : undefined;
    if (missing) each.push(missing);
    const response = each.join(lang === 'yue' || lang === 'zh' ? '' : ' ');
    // Two or more with a price, and not "where is it cheapest": a table in Chat. Spoken, the sentences.
    const withPrice = ask.items.filter(priced);
    if (withPrice.length < 2 || ask.mode === 'cheapest') return { response, actions: [], lang };
    return { response, actions: [{ tool: 'show_table', args: {}, result: priceTable(withPrice, lang, today, missing) }], lang };
  }
  const product = findProduct(ask.item);
  const s = product ? priceSummary(product.id) : null;
  const item = itemName(product, ask.item, lang);
  if (!s) return { response: say('shopping.price_none', lang, { item }), actions: [], lang };
  const $ = (c: number) => money(c, s.basis, lang);
  const parts: string[] = [];
  if (ask.mode === 'cheapest' && s.stores.length) {
    const [best, ...rest] = s.stores;
    if (!rest.length) parts.push(say('shopping.price_one_store', lang, { item, store: best.store, price: $(best.median) }));
    else {
      parts.push(say('shopping.price_cheapest', lang, { item, store: best.store, price: $(best.median) }));
      const next = rest[0];
      parts.push(say('shopping.price_other', lang, { store: next.store, price: $(next.median) }));
    }
  } else {
    const w = when(s.last.day, lang, today);
    parts.push(s.last.store
      ? say('shopping.price_last', lang, { item, price: $(s.last.value), store: s.last.store, when: w })
      : say('shopping.price_last_nostore', lang, { item, price: $(s.last.value), when: w }));
    if (s.usual && s.usual.low !== s.usual.high) parts.push(say('shopping.price_usual', lang, { low: $(s.usual.low), high: $(s.usual.high) }));
    else if (ask.mode === 'usual' && s.usual) parts.push(say('shopping.price_usual_one', lang, { price: $(s.usual.median) }));
  }
  return { response: parts.join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: [], lang };
}

/**
 * heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. aiAvailable: Claude
 * is there to ask instead, so a price question about something the rules can't name is left to it (rules first,
 * the AI as the fallback): it reads any wording, and asks HomeHub through the shopping tool's price.
 */
export function runPriceCommand(text: string, heard?: Lang | null, aiAvailable = false): ShoppingAnswer | null {
  const ask = readPriceAsk(text);
  if (!ask || (!ask.known && aiAvailable)) return null;
  return runPriceAsk({ ...ask, lang: asHeard(ask.lang, heard) });
}
