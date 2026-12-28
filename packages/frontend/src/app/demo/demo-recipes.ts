/**
 * HomeHub Shopping's Recipes tab (2026-12-26): HomeHub's own built-in recipe book, the same 88 dishes in English,
 * Cantonese, Mandarin and Vietnamese, read straight from the backend's files (family/recipes/book.ts and
 * batch-*.ts: plain data, nothing from a database), so there's one book. Loaded the first time Recipes opens
 * (demo-api.ts), so the first screen stays as small as it was.
 *
 * What's home is what the Kitchen tab has (demo-kitchen.ts: fresh things from recent trips, and the freezer). An
 * ingredient is at home, on the list (by name, as HomeHub matches it), always in the pantry, or to buy; on the card,
 * tapping one says you have it at home after all.
 */
import { DISTINCT_WORDS, KEEP_WORDS, RECIPES, WIKIBOOKS, cuisineOf, type Cuisine } from '../../../../backend/src/family/recipes/book';
import type { RecipeCard, RecipeIngredient, Words } from '../../../../backend/src/family/recipes/types';
import { CARDS as A } from '../../../../backend/src/family/recipes/batch-a';
import { CARDS as B } from '../../../../backend/src/family/recipes/batch-b';
import { CARDS as C } from '../../../../backend/src/family/recipes/batch-c';
import { CARDS as D } from '../../../../backend/src/family/recipes/batch-d';
import { CARDS as E } from '../../../../backend/src/family/recipes/batch-e';
import { CARDS as F } from '../../../../backend/src/family/recipes/batch-f';
import { CARDS as G } from '../../../../backend/src/family/recipes/batch-g';
import { CARDS as H } from '../../../../backend/src/family/recipes/batch-h';
import { CARDS as I } from '../../../../backend/src/family/recipes/batch-i';
import { CARDS as J } from '../../../../backend/src/family/recipes/batch-j';

const CARDS: ReadonlyMap<string, RecipeCard> = new Map([...A, ...B, ...C, ...D, ...E, ...F, ...G, ...H, ...I, ...J].map((c) => [c.id, c]));

/** As the backend's sameKey: no case, accents or marks, single spaces, a plural s dropped. */
export function sameKey(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
    .replace(/[^\p{L}\p{N} %]/gu, '').replace(/\s+/g, ' ').trim()
    .split(' ').map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(?:es|s)$/, '') : w)).join(' ');
}

const DISTINCT = new Set(DISTINCT_WORDS.map(sameKey));
const KEEPS = new Set(KEEP_WORDS.map(sameKey));

/** As dinner.ts: the same thing, or a kind of it ("firm tofu", "roma tomato"), but green onion isn't onion. */
export function isIngredient(name: string, want: string): boolean {
  const s = sameKey(name), w = sameKey(want);
  return s === w || (s.endsWith(` ${w}`) && !DISTINCT.has(s));
}

const CJK = /[\u3400-\u9fff]/;
/** A name the visitor typed is this ingredient by its name in one of the other languages: the same, or a kind of it ("大番茄"). */
export function sameName(name: string, ing: Words): boolean {
  const k = sameKey(name);
  return [ing.yue, ing.zh, ing.vi].some((n) => {
    const w = sameKey(n);
    if (!w) return false;
    if (CJK.test(w)) return k === w || (k.endsWith(w) && k.length <= w.length + 2);
    return isIngredient(name, n);
  });
}

type HaveState = 'kitchen' | 'list' | 'pantry' | 'need';

export interface DemoRecipeView {
  id: string; names: Words; cuisine: Cuisine; card: RecipeCard;
  ingredients: (RecipeIngredient & { have: HaveState; daysLeft: null })[];
  wikibooks: { title: string; url: string } | null; own: null; madeToday: null;
}

/**
 * A recipe as the card shows it, with each ingredient at home (from the Kitchen tab, demo-kitchen.ts), on the list,
 * in the pantry or to buy. Null for no such dish.
 */
export function recipeView(id: string, listed: readonly string[], home: readonly string[] = []): DemoRecipeView | null {
  const r = RECIPES.find((x) => x.id === id), card = CARDS.get(id);
  if (!r || !card) return null;
  const ingredients = card.ingredients.map((ing) => {
    if (ing.pantry || !ing.match) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    const words = ing.match.split('|');
    // As recipes/index.ts: where the dish splits a group into things of their own, each is only itself.
    const split = card.ingredients.some((o) => o !== ing && o.match === ing.match);
    const named = ` ${sameKey(ing.en)} `;
    const own = split ? words.filter((w) => named.includes(` ${sameKey(w)} `)) : [];
    const tryWords = own.length ? own : words;
    // By HomeHub's English words, or by the ingredient's own name in Cantonese, Mandarin or Vietnamese, as a list
    // kept in those languages names it ("番茄", "cà chua").
    const is = (k: string) => tryWords.some((w) => isIngredient(k, w)) || sameName(k, ing);
    if (home.some(is)) return { ...ing, have: 'kitchen' as HaveState, daysLeft: null };
    const onList = listed.some(is);
    if (!onList && tryWords.every((w) => KEEPS.has(sameKey(w)))) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    return { ...ing, have: (onList ? 'list' : 'need') as HaveState, daysLeft: null };
  });
  const title = WIKIBOOKS[id];
  return {
    id, names: { en: r.en, yue: r.yue, zh: r.zh, vi: r.vi }, cuisine: cuisineOf(id), card, ingredients,
    wikibooks: title ? { title: title.replace(/^Cookbook:/, ''), url: `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':')}` } : null,
    own: null, madeToday: null,
  };
}

/**
 * Every dish, for the Recipes page, with how many of what it needs are home ("2/3", what you can make first). With
 * nothing in the Kitchen tab there's no badge (of: 0), rather than 0 on every dish. Search finds a dish by any name or
 * ingredient in any of the four languages.
 */
export function recipeList(listed: readonly string[], home: readonly string[] = []) {
  return RECIPES.flatMap((r) => {
    const v = recipeView(r.id, listed, home);
    if (!v) return [];
    const counted = v.ingredients.filter((i) => i.have !== 'pantry' && !i.optional);
    const have = counted.filter((i) => i.have === 'kitchen').length;
    return [{
      id: r.id, names: v.names, cuisine: v.cuisine, minutes: v.card.prepMin + v.card.cookMin, have, of: home.length ? counted.length : 0, useSoon: false,
      words: v.ingredients.filter((i) => i.have !== 'pantry').flatMap((i) => [i.en, i.yue, i.zh, i.vi]), own: null,
    }];
  });
}

/** Every ingredient's name in English, Cantonese, Mandarin and Vietnamese, once each: HomeHub Shopping's Ask finds a thing named in another language by them (chat-answer.ts). */
export function ingredientWords(): Words[] {
  const seen = new Map<string, Words>();
  for (const c of CARDS.values()) for (const i of c.ingredients) {
    if (i.en && !seen.has(i.en.toLowerCase())) seen.set(i.en.toLowerCase(), { en: i.en, yue: i.yue, zh: i.zh, vi: i.vi });
  }
  return [...seen.values()];
}
