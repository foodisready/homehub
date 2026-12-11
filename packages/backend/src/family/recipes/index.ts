/**
 * The recipe book's cards: how to make each dinner idea, in four languages (types.ts), with what the household has
 * for it. Written for HomeHub and built in; nothing is fetched. A dish that Wikibooks Cookbook also has links there
 * (CC BY-SA, by its contributors), for another way to make it.
 */
import { RECIPES, isIngredient, kitchen, type InKitchen } from '../dinner';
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

/** Wikibooks Cookbook pages for the same dish (checked 2026-12-11). */
export const WIKIBOOKS: Readonly<Record<string, string>> = {
  'tomato-egg': 'Cookbook:Stir-fried tomato and scrambled eggs',
  'mapo-tofu': 'Cookbook:Mapo Tofu',
  'sweet-sour-pork': 'Cookbook:Sweet and Sour Chinese Pork',
  'egg-fried-rice': 'Cookbook:Fried Rice',
  'shrimp-fried-rice': 'Cookbook:Fried Rice',
  'chow-mein': 'Cookbook:Chow Mein',
  'kung-pao': 'Cookbook:Kung Pao Chicken',
  'pork-congee': 'Cookbook:Chinese Rice Porridge (Congee)',
  'soy-chicken': 'Cookbook:Soy Sauce Chicken',
  'pho-bo': 'Cookbook:Phở Bò (Vietnamese Beef Noodle Soup)',
  'goi-cuon': 'Cookbook:Summer Rolls',
  'bun-bo-hue': 'Cookbook:Vietnamese Rice Noodle and Beef Soup (Bún bò Huế)',
  chili: 'Cookbook:Chili con Carne',
  tacos: 'Cookbook:Tacos',
  omelette: 'Cookbook:French Omelette',
  'beef-stew': 'Cookbook:Beef Stew I',
  'pork-chops': 'Cookbook:Pan-Seared Pork Chops',
  'grilled-cheese': 'Cookbook:Grilled Cheese Sandwich',
  'mac-cheese': 'Cookbook:Macaroni and Cheese',
  'roast-chicken': 'Cookbook:Roast Chicken',
};

/**
 * Bought now and then and kept for months (sauces, dried things): not counted as needed when HomeHub hasn't seen
 * them bought lately, as the kitchen only knows what keeps for 60 days after a trip. In the pantry, unless seen.
 */
const KEEPS = new Set(['oyster sauce', 'hoisin sauce', 'peanut butter', 'chili flakes', 'chili oil', 'ketchup', 'sichuan peppercorn',
  'dried tangerine peel', 'candied date', 'red date', 'dried scallop', 'dried shrimp', 'kelp', 'glass noodle', 'wood ear mushroom',
  'rice flour', 'coconut milk', 'tamarind', 'peanut', 'curry powder'].map(sameKey));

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

/** Where a dish is from, for the Recipes page's groups (dinner.ts lists them in this order). */
/** Where a dish is from; a family recipe may be from anywhere ('other'). */
export type Cuisine = 'chinese' | 'vietnamese' | 'american' | 'other';
const VIETNAMESE = new Set(['pho-bo', 'canh-chua', 'thit-kho', 'ca-kho', 'bun-thit-nuong', 'goi-cuon', 'ga-xao-sa-ot', 'bo-luc-lac', 'bun-bo-hue',
  'rau-muong', 'tofu-tomato', 'papaya-salad', 'cha-trung', 'banh-xeo', 'taro-soup', 'ca-ri-ga', 'canh-ca-chua',
  'bun-cha', 'com-tam', 'chao-ga', 'bo-kho', 'banh-mi', 'ga-kho-gung', 'muc-xao', 'suon-ram']);
const AMERICAN = new Set(['chili', 'spaghetti', 'tacos', 'roast-chicken', 'omelette', 'baked-salmon', 'grilled-cheese', 'mac-cheese', 'burgers',
  'chicken-salad', 'pancakes', 'beef-stew', 'pork-chops', 'meatloaf', 'chicken-noodle-soup', 'sheet-pan-sausage', 'shrimp-scampi', 'quesadillas', 'french-toast']);
export const cuisineOf = (id: string): Cuisine => (VIETNAMESE.has(id) ? 'vietnamese' : AMERICAN.has(id) ? 'american' : 'chinese');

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
