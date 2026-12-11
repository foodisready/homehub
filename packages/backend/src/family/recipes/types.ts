/**
 * How to make each dinner idea (family/dinner.ts RECIPES): written once for HomeHub, in English, Cantonese,
 * Mandarin and Vietnamese, and built in, so a recipe opens without Claude or the internet. Shown on the Shopping
 * page and the Dashboard's Kitchen card when a dish is tapped (GET /api/shopping/dinner/:id/recipe).
 */

/** The same words in each language: Cantonese in Traditional characters as spoken, Mandarin in Simplified. */
export interface Words { en: string; yue: string; zh: string; vi: string }

export interface RecipeIngredient extends Words {
  /** How much, in each language: "1 lb (450 g)", "1磅（450克）", "1 磅（450 克）", "1 pound (450 g)". Empty for "to taste". */
  amount: Words;
  /**
   * Which of the household's things this is, as dinner.ts names them ("ground pork|pork"): it's shown as in the
   * kitchen, on the list or still needed. Leave out for what's always there (`pantry`).
   */
  match?: string;
  /** Rice, oil, salt, sugar, soy sauce, garlic and the usual sauces: taken as always there. */
  pantry?: boolean;
  /** Nice to have: the dish works without it. */
  optional?: boolean;
}

export interface RecipeStep extends Words {
  /** Minutes this step waits on (simmer, steam, rest): a timer is offered. Leave out for active steps. */
  min?: number;
}

export interface RecipeCard {
  /** dinner.ts's recipe id. */
  id: string;
  serves: number;
  /** Hands-on minutes, and cooking minutes after that. */
  prepMin: number;
  cookMin: number;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  /** One tip a grandmother would give. */
  tip?: Words;
}
