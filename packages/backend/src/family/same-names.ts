/**
 * Another name for something the household buys, learned as it's used. "How much did I pay for scallion?" found
 * nothing on 2026-12-11: the receipts said "Green onion", and HomeHub knew it as green onion, 蔥 and hành lá. Claude
 * knows scallions are green onions, but it was only given the word it asked about.
 *
 * - **Taught:** "scallions are green onions", 蔥即係青蔥, "hành lá là green onion": the word not known yet becomes
 *   another name for the thing that is, as the household's own word (it beats a receipt's or Claude's).
 * - **Matched by Claude:** when the shopping tool is asked about a name HomeHub doesn't know (a price, or what was
 *   bought), Claude is given the names of what the household has bought, once; when one is another name for
 *   exactly that thing, it asks again with that name and says which word it stood for (`same_as`). The answer is
 *   HomeHub's, and the word is kept, so the next time HomeHub answers without Claude.
 *
 * A word is never taken as another name for something it's part of, or that's part of it (onion and green
 * onion, milk and oat milk): those are different things. Nothing here leaves the HomeHub but the names given to
 * Claude, which the shopping tool sends already.
 */
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { logger } from '../logger';
import { langOf } from './page';
import { itemName } from './prices';
import { addName, findProduct, listProducts, type Product } from './products';
import { cleanItem } from './purchases';
import { cleanName, itemsNotSaid, sameKey, type ShoppingAnswer } from './shopping';

/** At most this many names are given to Claude: the household's products, by name. */
const MOST_KNOWN = 400;
/** A name is a few words, not a sentence. */
const MOST_WORDS = 4;

/** "onion" in "green onion", "oat milk" holding "milk": one is part of the other, so they're different things. */
export function nestedNames(a: string, b: string): boolean {
  const x = ` ${sameKey(a)} `, y = ` ${sameKey(b)} `;
  if (x.trim() === y.trim()) return false;
  return x.includes(y) || y.includes(x) || (/\p{Script=Han}/u.test(x + y) && (x.trim().includes(y.trim()) || y.trim().includes(x.trim())));
}

const words = (s: string) => sameKey(s).split(' ').filter(Boolean).length;

/** The names Claude may choose from: what the household has bought, in English as kept. */
export function knownItemNames(): string[] {
  return listProducts().map((p) => p.name).slice(0, MOST_KNOWN);
}

/** Of the things a price or history call asks about, those HomeHub has no product for. */
export function unknownItems(args: Record<string, unknown>): string[] {
  const op = args['action'];
  if (op !== 'price' && op !== 'history') return [];
  const items = Array.isArray(args['items']) ? args['items'].filter((i): i is string => typeof i === 'string') : [];
  const named = (op === 'price' ? items.slice(0, 1).map(cleanName) : items.map(cleanItem)).filter(Boolean);
  return named.filter((i) => !findProduct(i));
}

/**
 * Claude's `same_as`: each word the person said and the known name it asked with instead. Kept when the known
 * name is a product, the word isn't known yet, the person really said it, and neither is part of the other.
 * Returns what was kept, as "said → product".
 */
export function learnSameAs(raw: unknown, heard: string): string[] {
  if (!Array.isArray(raw)) return [];
  const kept: string[] = [];
  for (const pair of raw.slice(0, 6)) {
    if (!pair || typeof pair !== 'object') continue;
    const said = cleanItem(String((pair as Record<string, unknown>)['said'] ?? ''));
    const known = cleanItem(String((pair as Record<string, unknown>)['known'] ?? ''));
    if (!said || !known || words(said) > MOST_WORDS || !sameKey(said)) continue;
    const product = findProduct(known);
    if (!product || findProduct(said)) continue;
    if (itemsNotSaid([said], heard)) continue;
    if (nestedNames(said, known) || nestedNames(said, product.name)) continue;
    addName(product.id, said, 'claude');
    logger.info({ product: product.id }, 'Claude matched a name the household used to a thing it has bought; kept as another name for it');
    kept.push(`${said} → ${product.name}`);
  }
  return kept;
}

export interface Teach { said: string; known: string; lang: Lang }

const ARTICLE = /^(?:the|a|an|some|our|my|those|these)\s+/i;
const tidy = (s: string) => cleanName(s.replace(/[.!?。！？，,]+$/u, '').replace(/(?:嘅|的|啊|呀|嚟|喎|囉|嘛)+$/u, '')).replace(ARTICLE, '').trim();

/** What "X is Y" says about a meal, a day or a thing pointed at, not another name: "dinner is chicken", 今晚係雞. */
const NOT_A_NAME = /^(?:dinner|lunch|breakfast|supper|brunch|tonight|today|tomorrow|it|this|that|this one|that one|these ones|what|which|who|there|here|everything|nothing|something|food|snack|dessert|the best|my favou?rite|今晚|今日|聽日|琴日|晚餐|晚飯|早餐|午餐|宵夜|呢個|嗰個|呢啲|嗰啲|今天|明天|昨天|晚饭|早饭|午饭|这个|那个|这些|那些|tối nay|hôm nay|ngày mai|bữa tối|bữa trưa|bữa sáng|cái này|cái đó|món này)$/iu;

/**
 * The two names in "X is the same as Y" (either way round: `plain` false), or in a plain "X is Y", 蔥係青蔥, "X là Y"
 * (`plain` true: only the word not known yet first, as people put it). Each side tidied; null when it isn't put so.
 */
function sides(text: string): { a: string; b: string; plain: boolean } | null {
  const t = text.trim().replace(/[.!?。！？]+$/u, '').replace(/^(?:remember|note|fyi|just so you know|btw)[,:]?\s+(?:that\s+)?/i, '');
  const said =
    /^(.+?)\s+and\s+(.+?)\s+are\s+(?:the\s+)?same(?:\s+thing)?$/i.exec(t)
    ?? /^(.+?)\s+(?:is|are)\s+(?:also\s+)?(?:(?:the\s+)?same(?:\s+thing)?\s+as|called|known\s+as|another\s+(?:name|word)\s+for|what\s+we\s+call)\s+(.+)$/i.exec(t)
    ?? /^(.+?)\s+(?:means|=)\s+(.+)$/i.exec(t)
    ?? /^(.+?)(?:同埋|同|和|跟)(.+?)(?:係|是)(?:同一樣|同一样|一樣|一样)(?:嘅|的)?(?:嘢|東西|东西)?$/u.exec(t)
    ?? /^(.+?)(?:即係|亦即係|又叫做|又叫|也叫做|也叫|即是)(.+)$/u.exec(t)
    ?? /^(.+?)\s+(?:cũng\s+)?(?:còn\s+gọi\s+là|cũng\s+gọi\s+là|tức\s+là)\s+(.+)$/iu.exec(t);
  const plain = said ? null
    : /^(.+?)\s+(?:is|are)\s+(?:just\s+)?(.+)$/i.exec(t)
    ?? /^(.+?)(?:就係|就是|係|是)(.+)$/u.exec(t)
    ?? /^(.+?)\s+(?:cũng\s+)?là\s+(.+)$/iu.exec(t);
  const m = said ?? plain;
  if (!m) return null;
  const a = tidy(m[1]), b = tidy(m[2]);
  if (!a || !b || words(a) > MOST_WORDS || words(b) > MOST_WORDS || !sameKey(a) || !sameKey(b)) return null;
  return { a, b, plain: !said };
}

/**
 * "Scallions are green onions": one side a thing the household has bought, the other a word HomeHub doesn't know
 * yet. Null for anything else, so "milk is out", "dinner is ready" or 今日係星期五 go on to what they are.
 */
export function readTeach(text: string): Teach | { said: string; known: string; lang: Lang; both: Product | 'same' } | null {
  const s = sides(text);
  if (!s) return null;
  const lang = langOf(text);
  const { a, b, plain } = s;
  const pa = findProduct(a), pb = findProduct(b);
  if (pa && pb) {
    if (pa.id === pb.id) return plain ? null : { said: a, known: b, lang, both: 'same' };
    // Both bought, as different things: only when it was clearly said to be one ("X is the same as Y").
    return plain || nestedNames(a, b) ? null : { said: a, known: b, lang, both: pb };
  }
  if (!pa && !pb) return null;
  // A plain "X is Y" only teaches X: "milk is out" doesn't make "out" milk.
  if (plain && (pa || NOT_A_NAME.test(a) || words(a) > 3)) return null;
  const [said, known] = pa ? [b, a] : [a, b];
  if (nestedNames(said, known)) return null;
  return { said, known, lang };
}

/** Says, and keeps, another name taught by voice or in Chat. Null when it wasn't one. */
export function runTeachCommand(text: string, heard?: Lang | null): ShoppingAnswer | null {
  const t = readTeach(text);
  if (!t) return null;
  const lang = asHeard(t.lang, heard);
  const product = findProduct(t.known)!;
  const item = itemName(product, t.known, lang);
  if ('both' in t) {
    return t.both === 'same'
      ? { response: say('shopping.taught_already', lang, { said: t.said, item }), actions: [], lang }
      : { response: say('shopping.taught_both', lang, { said: t.said, item }), actions: [], lang };
  }
  addName(product.id, t.said, 'household');
  logger.info({ product: product.id }, 'Taught another name for a thing the household buys');
  return { response: say('shopping.taught', lang, { said: t.said, item }), actions: [], lang };
}
