/**
 * The recipe book's cards: how to make each dinner idea, in four languages (types.ts), with what the household has
 * for it. Written for HomeHub and built in; nothing is fetched. A dish that Wikibooks Cookbook also has links there
 * (CC BY-SA, by its contributors), for another way to make it.
 */
import { RECIPES, isIngredient, kitchen, type InKitchen } from '../dinner';
import { KEEP_WORDS, WIKIBOOKS, cuisineOf, type Cuisine } from './book';
export { WIKIBOOKS, cuisineOf, type Cuisine } from './book';
import { findProduct } from '../products';
import { listItems, sameKey } from '../shopping';
import { CARDS as A } from './batch-a';
import { CARDS as B } from './batch-b';
import { CARDS as C } from './batch-c';
import { CARDS as D } from './batch-d';
import { CARDS as E } from './batch-e';
import { CARDS as F } from './batch-f';
import { CARDS as G } from './batch-g';
import { CARDS as H } from './batch-h';
import { CARDS as I } from './batch-i';
import { CARDS as J } from './batch-j';
import type { RecipeCard, RecipeIngredient, Words } from './types';
import { isOwnKey, ownRecipe, ownRecipes } from './own';

export type { RecipeCard, RecipeIngredient, RecipeStep, Words } from './types';

export const CARDS: ReadonlyMap<string, RecipeCard> = new Map([...A, ...B, ...C, ...D, ...E, ...F, ...G, ...H, ...I, ...J].map((c) => [c.id, c]));

/** Kept for months, so in the pantry unless seen (book.ts KEEP_WORDS). */
const KEEPS = new Set(KEEP_WORDS.map(sameKey));

/** Where an ingredient is: in the kitchen (and how soon it needs using), on the list, always there, or to buy. */
/** plain: a family recipe's ingredient that names no product, so whether it's home isn't known. */
export type HaveState = 'kitchen' | 'list' | 'pantry' | 'need' | 'plain';

export interface RecipeView {
  id: string;
  names: Words;
  cuisine: Cuisine;
  card: RecipeCard;
  ingredients: (RecipeIngredient & { have: HaveState; daysLeft: number | null })[];
  wikibooks: { title: string; url: string } | null;
  /** A family recipe (own.ts): its label ("Grandma's"), who added it (a user id), and how it was first written. */
  own: { label: string | null; addedBy: number | null; sourceLang: string; original: string | null } | null;
}

/** What's home and what's on the list, worked out once for many recipes. */
interface Home { have: InKitchen[]; listed: string[]; listedSlugs: string[] }

function homeNow(have: InKitchen[] = kitchen()): Home {
  const items = listItems();
  return { have, listed: items.map((i) => sameKey(i.name)), listedSlugs: items.map((i) => findProduct(i.name)?.slug).filter((s): s is string => !!s) };
}

/** A recipe as shown: the card, and for each ingredient whether the household has it. Null for no such dish. */
export function recipeView(id: string, have: InKitchen[] | Home = kitchen()): RecipeView | null {
  const mine = isOwnKey(id) ? ownRecipe(id) : null;
  const builtIn = mine ? null : RECIPES.find((r) => r.id === id);
  const card = mine ? mine.card : CARDS.get(id);
  const names: Words | null = mine ? mine.names : builtIn ? { en: builtIn.en, yue: builtIn.yue, zh: builtIn.zh, vi: builtIn.vi } : null;
  if (!names || !card) return null;
  const home = Array.isArray(have) ? homeNow(have) : have;
  const { listed, listedSlugs } = home;
  const ingredients = card.ingredients.map((ing) => {
    if (ing.pantry || (!ing.match && !mine)) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    // A family recipe's ingredient with no product named (written without Claude): listed as it is.
    if (!ing.match) return { ...ing, have: 'plain' as HaveState, daysLeft: null };
    const words = ing.match.split('|');
    // Its own name first ("ginger" of "ginger|green onion", as "Ginger, half sliced" names it), then any of its group.
    // Only where the dish splits its group into things of their own (ginger, and green onion, both for
    // "ginger|green onion") is each one only itself; one fish for a group of fish is any of them.
    const split = card.ingredients.some((o) => o !== ing && o.match === ing.match);
    const named = ` ${sameKey(ing.en)} `;
    const own = split ? words.filter((w) => named.includes(` ${sameKey(w)} `)) : [];
    const tryWords = own.length ? own : words;
    const found = home.have.filter((k) => tryWords.some((w) => isIngredient(k.product.slug, w)))
      .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))[0];
    if (found) return { ...ing, have: 'kitchen' as HaveState, daysLeft: found.daysLeft };
    const onList = tryWords.some((w) => listed.some((k) => isIngredient(k, w)) || listedSlugs.some((s) => isIngredient(s, w)));
    if (!onList && tryWords.every((w) => KEEPS.has(sameKey(w)))) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    return { ...ing, have: (onList ? 'list' : 'need') as HaveState, daysLeft: null };
  });
  const title = WIKIBOOKS[id];
  return {
    id, names, cuisine: mine ? mine.cuisine : cuisineOf(id), card, ingredients,
    wikibooks: title ? { title: title.replace(/^Cookbook:/, ''), url: `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':')}` } : null,
    own: mine ? { label: mine.label, addedBy: mine.addedBy, sourceLang: mine.sourceLang, original: mine.original } : null,
  };
}


export interface RecipeSummary {
  id: string; names: Words; cuisine: Cuisine; minutes: number;
  /** Of what's bought for it (not the pantry, not the optional): how many are home. */
  have: number; of: number;
  /** Something for it needs using in the next two days. */
  useSoon: boolean;
  /** Its ingredients in all four languages, for searching ("牛肉", "gà"). */
  words: string[];
  /** A family recipe: its label, and who added it. */
  own: { label: string | null; addedBy: number | null } | null;
}

/** Every recipe in the book, with what the household has for each: the Recipes page. */
export function recipeList(have: InKitchen[] = kitchen()): RecipeSummary[] {
  const home = homeNow(have);
  // The family's own first, newest first, then the book.
  const ids = [...ownRecipes().map((o) => o.key).reverse(), ...RECIPES.map((r) => r.id)];
  return ids.flatMap((id) => {
    const v = recipeView(id, home);
    if (!v) return [];
    const counted = v.ingredients.filter((i) => i.have !== 'pantry' && i.have !== 'plain' && !i.optional);
    return [{
      id, names: v.names, cuisine: v.cuisine, minutes: v.card.prepMin + v.card.cookMin,
      have: counted.filter((i) => i.have === 'kitchen').length, of: counted.length,
      useSoon: v.ingredients.some((i) => i.have === 'kitchen' && i.daysLeft !== null && i.daysLeft <= 2),
      words: v.ingredients.filter((i) => i.have !== 'pantry').flatMap((i) => [i.en, i.yue, i.zh, i.vi]),
      own: v.own ? { label: v.own.label, addedBy: v.own.addedBy } : null,
    }];
  });
}
