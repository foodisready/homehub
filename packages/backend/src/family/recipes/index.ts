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
import type { RecipeCard, RecipeIngredient, Words } from './types';

export type { RecipeCard, RecipeIngredient, RecipeStep, Words } from './types';

export const CARDS: ReadonlyMap<string, RecipeCard> = new Map([...A, ...B, ...C, ...D, ...E, ...F].map((c) => [c.id, c]));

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
export type HaveState = 'kitchen' | 'list' | 'pantry' | 'need';

export interface RecipeView {
  id: string;
  names: Words;
  card: RecipeCard;
  ingredients: (RecipeIngredient & { have: HaveState; daysLeft: number | null })[];
  wikibooks: { title: string; url: string } | null;
}

/** A recipe as shown: the card, and for each ingredient whether the household has it. Null for no such dish. */
export function recipeView(id: string, have: InKitchen[] = kitchen()): RecipeView | null {
  const recipe = RECIPES.find((r) => r.id === id);
  const card = CARDS.get(id);
  if (!recipe || !card) return null;
  const listed = listItems().map((i) => sameKey(i.name));
  const listedSlugs = listItems().map((i) => findProduct(i.name)?.slug).filter((s): s is string => !!s);
  const ingredients = card.ingredients.map((ing) => {
    if (ing.pantry || !ing.match) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    const words = ing.match.split('|');
    // Its own name first ("ginger" of "ginger|green onion", as "Ginger, half sliced" names it), then any of its group.
    // Only where the dish splits its group into things of their own (ginger, and green onion, both for
    // "ginger|green onion") is each one only itself; one fish for a group of fish is any of them.
    const split = card.ingredients.some((o) => o !== ing && o.match === ing.match);
    const named = ` ${sameKey(ing.en)} `;
    const own = split ? words.filter((w) => named.includes(` ${sameKey(w)} `)) : [];
    const tryWords = own.length ? own : words;
    const found = have.filter((k) => tryWords.some((w) => isIngredient(k.product.slug, w)))
      .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))[0];
    if (found) return { ...ing, have: 'kitchen' as HaveState, daysLeft: found.daysLeft };
    const onList = tryWords.some((w) => listed.some((k) => isIngredient(k, w)) || listedSlugs.some((s) => isIngredient(s, w)));
    if (!onList && tryWords.every((w) => KEEPS.has(sameKey(w)))) return { ...ing, have: 'pantry' as HaveState, daysLeft: null };
    return { ...ing, have: (onList ? 'list' : 'need') as HaveState, daysLeft: null };
  });
  const title = WIKIBOOKS[id];
  return {
    id, names: { en: recipe.en, yue: recipe.yue, zh: recipe.zh, vi: recipe.vi }, card, ingredients,
    wikibooks: title ? { title: title.replace(/^Cookbook:/, ''), url: `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':')}` } : null,
  };
}
