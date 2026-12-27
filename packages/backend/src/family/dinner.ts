/**
 * Tonight's dinner: a few everyday home dishes that use what's in the kitchen, what needs eating first above all
 * (docs/SHOPPING_SMARTS_PLAN.md). "Tofu and ground pork need using: 麻婆豆腐?"
 *
 * The kitchen is worked out from the trips: fresh food still within its fridge life and not marked used or thrown
 * out, and things that keep, bought in the last two months. Not what's on the list: that's still to buy. Rice,
 * garlic, oil and the usual sauces are taken as always there.
 *
 * The recipe book is built in, 88 dishes from Cantonese, Mandarin, Vietnamese and American family
 * cooking, each with the main things it needs (any one of the alternatives in a group). Nothing is sent anywhere.
 *
 * Dishes the family likes: "We made it" on an idea is kept (`dinner_made`). A dish made twice in half a year is a
 * family favourite: it comes before others, and is suggested with just one thing for it in the kitchen (the rest go
 * on the list in one tap). A dish made in the last few days isn't suggested again yet.
 */
import { getDb } from '../db';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { dayKey } from './checkin';
import { langOf } from './page';
import { getProduct, type Product } from './products';
import { nameIn } from './restock';
import { listItems, sameKey, ShoppingError, type ShoppingAnswer } from './shopping';
import { emitShopping } from '../socket';
import { findProduct } from './products';
import { THAWED_KEEPS } from './use-soon';
import { isOwnKey, ownNeeds, ownRecipes } from './recipes/own';
import { RECIPES, DISTINCT_WORDS, type Recipe } from './recipes/book';

export { RECIPES, type Recipe } from './recipes/book';

/**
 * The built-in book and the household's own recipes (recipes/own.ts), whose needs are what's bought for them. A
 * family recipe is a favourite from the start.
 */
export function allRecipes(): Recipe[] {
  return [...RECIPES, ...ownRecipes().map((o) => ({ id: o.key, en: o.names.en, yue: o.names.yue, zh: o.names.zh, vi: o.names.vi, needs: ownNeeds(o) }))];
}

/** Things that end like another but aren’t it (recipes/book.ts DISTINCT_WORDS). */
const DISTINCT = new Set(DISTINCT_WORDS.map((n) => sameKey(n)));

/** Whether a product (by its slug) is this ingredient: the same, or a kind of it ("firm tofu", "roma tomato"). */
export function isIngredient(slug: string, want: string): boolean {
  const s = sameKey(slug), w = sameKey(want);
  return s === w || (s.endsWith(` ${w}`) && !DISTINCT.has(s));
}

/** frozen: in the freezer, so it keeps, but needs taking out the day before. */
export interface InKitchen { product: Product; daysLeft: number | null; frozen?: boolean }

const DAY_MS = 86_400_000;
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);

/**
 * What's likely in the kitchen: each product's latest purchase, if it's fresh and still within its fridge life
 * (up to three days past, as Use soon) and not used or thrown out, or keeps and was bought in the last 60 days.
 * Not what's on the list now.
 */
export function kitchen(today = dayKey(new Date())): InKitchen[] {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - 400 * DAY_MS));
  const rows = getDb().prepare(`SELECT i.product_id AS id, t.day, i.used_at, i.frozen_at, i.thawed_at FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.product_id IS NOT NULL AND (i.price_cents IS NULL OR i.price_cents > 0) AND t.day >= ? AND t.day <= ? ORDER BY t.day, i.id`)
    .all(since, today) as { id: number; day: string; used_at: string | null; frozen_at: string | null; thawed_at: string | null }[];
  const latest = new Map<number, { day: string; used: boolean }>();
  // In the freezer (family/use-soon.ts): there however long ago it was bought, until it's taken out.
  const frozen = new Set<number>();
  for (const r of rows) {
    if (r.frozen_at && !r.used_at) {
      if (r.thawed_at) latest.set(r.id, { day: dayKey(new Date(Date.parse(`${r.thawed_at}T12:00:00`) - Math.max(0, (getProduct(r.id)?.keepsDays ?? THAWED_KEEPS) - THAWED_KEEPS) * DAY_MS)), used: false });
      else frozen.add(r.id);
      continue;
    }
    latest.set(r.id, { day: r.day, used: r.used_at !== null });
  }
  const listed = new Set(listItems().map((i) => findProduct(i.name)?.id).filter((x): x is number => x !== undefined));
  const out: InKitchen[] = [];
  for (const [id, l] of latest) {
    if (listed.has(id) || l.used) continue;
    const p = getProduct(id);
    if (!p || p.category === 'household' || p.category === 'personal' || p.category === 'other') continue;
    const age = between(l.day, today);
    if (p.keepsDays) {
      const daysLeft = p.keepsDays - age;
      if (daysLeft > -3) out.push({ product: p, daysLeft });
    } else if (age <= 60) {
      out.push({ product: p, daysLeft: null });
    }
  }
  for (const id of frozen) {
    if (listed.has(id) || out.some((k) => k.product.id === id)) continue;
    const p = getProduct(id);
    if (p) out.push({ product: p, daysLeft: null, frozen: true });
  }
  return out;
}

/** Dishes the family likes: how far back "made" counts, how often makes a favourite, and the days before it comes back. */
export const FAVOURITE = { days: 180, often: 2, rest: 3 } as const;

export interface Made { times: number; last: string }

/** Each dish made in the last half year: how many times, and the last day. */
export function madeLately(today = dayKey(new Date())): Map<string, Made> {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - FAVOURITE.days * DAY_MS));
  const rows = getDb().prepare('SELECT recipe_id AS id, COUNT(*) AS n, MAX(day) AS last FROM dinner_made WHERE day >= ? AND day <= ? GROUP BY recipe_id')
    .all(since, today) as { id: string; n: number; last: string }[];
  return new Map(rows.map((r) => [r.id, { times: r.n, last: r.last }]));
}

/** "We made it": kept once a dish a day. Its id, to undo it. */
export function markMade(recipeId: string, userId: number | null, today = dayKey(new Date())): number {
  if (!allRecipes().some((r) => r.id === recipeId)) throw new ShoppingError('That dish isn’t known.');
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO dinner_made (recipe_id, day, made_by) VALUES (?, ?, ?)').run(recipeId, today, userId);
  const id = (db.prepare('SELECT id FROM dinner_made WHERE recipe_id = ? AND day = ?').get(recipeId, today) as { id: number }).id;
  emitShopping();
  return id;
}

/** Undo "We made it". */
export function unmarkMade(id: number): void {
  if (!getDb().prepare('DELETE FROM dinner_made WHERE id = ?').run(id).changes) throw new ShoppingError('That isn’t known.');
  emitShopping();
}

/** Today's "We made it"s, by dish: their ids, to undo. */
export function madeToday(today = dayKey(new Date())): Map<string, number> {
  const rows = getDb().prepare('SELECT id, recipe_id FROM dinner_made WHERE day = ?').all(today) as { id: number; recipe_id: string }[];
  return new Map(rows.map((r) => [r.recipe_id, r.id]));
}

export interface DinnerIdea {
  recipe: Recipe;
  /** What it uses from the kitchen, needed soonest first. */
  uses: InKitchen[];
  /** What it still needs: the first of each missing group. */
  missing: string[];
  /** Of those, what's on the shopping list already (the recipe's word). */
  onList: string[];
  score: number;
  /** Times the family made it in the last half year; a favourite at FAVOURITE.often. */
  made: number;
  favourite: boolean;
}

/**
 * Dishes that use what's in the kitchen, best first: fresh food due soon counts most, then other fresh food,
 * then what keeps; each thing missing counts against it. The family's favourites come first, but one place is
 * kept for a dish using what needs eating in the next two days. A dish needs at least one fresh thing from the
 * kitchen, and half of what it needs; a favourite, just one thing.
 */
export function dinnerIdeas(today = dayKey(new Date()), limit = 3, have: InKitchen[] = kitchen(today), made: Map<string, Made> = madeLately(today),
  { keepToday = false }: { keepToday?: boolean } = {}): DinnerIdea[] {
  const ideas: DinnerIdea[] = [];
  const listed = listItems().map((i) => sameKey(i.name));
  const listedProducts = listItems().map((i) => findProduct(i.name)?.slug).filter((x): x is string => !!x);
  const onTheList = (group: string[]) => group.some((w) => listed.some((k) => isIngredient(k, w)) || listedProducts.some((s) => isIngredient(s, w)));
  for (const recipe of allRecipes()) {
    const m = made.get(recipe.id);
    // Made in the last few days: not suggested yet. Made today stays on the card (keepToday), so it can be undone.
    if (m && between(m.last, today) < FAVOURITE.rest && !(keepToday && m.last === today)) continue;
    const favourite = (m?.times ?? 0) >= FAVOURITE.often || isOwnKey(recipe.id);
    const uses: InKitchen[] = [];
    const missing: string[] = [];
    const onList: string[] = [];
    for (const group of recipe.needs) {
      const found = have.filter((k) => group.some((w) => isIngredient(k.product.slug, w)))
        .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))[0];
      if (found) uses.push(found);
      else { missing.push(group[0]); if (onTheList(group)) onList.push(group[0]); }
    }
    const fresh = uses.filter((u) => u.daysLeft !== null);
    if (favourite ? !uses.length : !fresh.length || uses.length * 2 < recipe.needs.length) continue;
    // Among favourites, the more it's made the better; a dish made once counts a little.
    // A family recipe not made yet counts as made twice: a favourite from the start.
    const liked = favourite ? Math.min(m?.times ?? FAVOURITE.often, 6) : m ? 1 : 0;
    const score = uses.reduce((s, u) => s + (u.daysLeft === null ? 1 : u.daysLeft <= 2 ? 4 : 2), 0) - missing.length * 1.5 + liked;
    ideas.push({ recipe, uses: [...new Map(uses.map((u) => [u.product.id, u])).values()].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999)), missing, onList, score, made: m?.times ?? 0, favourite });
  }
  const sorted = ideas.sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.score - a.score);
  const top = sorted.slice(0, limit);
  // Favourites come first, but what needs eating in the next two days keeps a place: the best dish that uses it.
  const due = (d: DinnerIdea) => d.uses.some((u) => u.daysLeft !== null && u.daysLeft <= 2);
  if (limit > 1 && top.length === limit && !top.some(due)) {
    const rescue = sorted.slice(limit).filter(due).sort((a, b) => b.score - a.score)[0];
    if (rescue) top[limit - 1] = rescue;
  }
  return top;
}

// ── Asked by voice and in Chat ──────────────────────────────────

/** "What's for dinner?", 今晚食咩好？, 今晚吃什么？, "tối nay ăn gì?": the language asked in, or null. */
export function readDinnerAsk(text: string): Lang | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 80) return null;
  const lang = langOf(t);
  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+)?/i, '');
    return /^what(?:'s|’s|\s+is|\s+(?:should|shall|can|could)\s+(?:we|i)\s+(?:have|make|cook|eat))\s+(?:for\s+)?(?:dinner|supper)(?:\s+tonight)?$/i.test(s)
      || /^what\s+(?:should|shall|can|could)\s+(?:we|i)\s+(?:make|cook)(?:\s+(?:tonight|today))?$/i.test(s)
      || /^(?:any\s+)?(?:dinner|supper)\s+ideas?(?:\s+for\s+tonight)?$/i.test(s)
      ? lang : null;
  }
  if (lang === 'vi') {
    const s = t.replace(/\s+(?:vậy|thế|nhỉ|hả|ạ)$/iu, '');
    return /^(?:tối\s+nay|bữa\s+tối(?:\s+nay)?)\s+(?:ăn|nấu|làm)\s+(?:gì|món\s+gì)(?:\s+(?:đây|ngon))?$/iu.test(s)
      || /^(?:nên|có\s+thể)\s+nấu\s+(?:gì|món\s+gì)\s+(?:tối\s+nay|bữa\s+tối)$/iu.test(s)
      ? lang : null;
  }
  const s = t.replace(/\s+/gu, '');
  return /^(?:今晚|今日晚餐|今天晚上|今晚夜|晚餐|晚饭|晚飯)(?:應該|应该|可以)?(?:食|吃|煮|做)(?:咩|乜嘢|乜|什麼|什么|啲咩)(?:餸|菜|好|好呢|好呀)?(?:呀|啊|呢|好)?$/u.test(s)
    ? lang : null;
}

export function runDinnerAsk(lang: Lang, today = dayKey(new Date())): ShoppingAnswer {
  const ideas = dinnerIdeas(today, 2);
  if (!ideas.length) return { response: say('shopping.dinner_none', lang), actions: [], lang };
  const dish = (r: Recipe) => (lang === 'en' ? r.en : r[lang as 'yue' | 'zh' | 'vi']);
  const item = (k: InKitchen) => { const n = nameIn(k.product, lang); return lang === 'en' && /^[\x00-\x7f]+$/.test(n) ? n.toLowerCase() : n; };
  const [first, second] = ideas;
  const parts = [say(first.favourite ? 'shopping.dinner_favourite' : 'shopping.dinner', lang, { dish: dish(first.recipe), items: first.uses.slice(0, 3).map(item) })];
  // What it still needs, named as a known product in the language asked; in English, the recipe's word.
  const needs = first.missing.map((w) => { const p = findProduct(w); return p ? item({ product: p, daysLeft: null }) : lang === 'en' ? w : null; })
    .filter((n): n is string => !!n);
  if (needs.length) parts.push(say('shopping.dinner_needs', lang, { items: needs }));
  // What it uses from the freezer needs taking out first.
  const frozen = first.uses.slice(0, 3).filter((u) => u.frozen).map(item);
  if (frozen.length) parts.push(say('shopping.dinner_thaw', lang, { items: frozen }));
  if (second) parts.push(say('shopping.dinner_or', lang, { dish: dish(second.recipe) }));
  return { response: parts.join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: [], lang };
}

/** heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. */
export function runDinnerCommand(text: string, heard?: Lang | null): ShoppingAnswer | null {
  const lang = readDinnerAsk(text);
  return lang ? runDinnerAsk(asHeard(lang, heard)) : null;
}
