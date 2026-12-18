/**
 * Foods the daily question offers (docs/WELLBEING_PLAN.md, part 2), each standing for a typical serving, so a
 * tap counts toward a meal's protein without anyone weighing or counting. The grams are rough on purpose and the
 * app says "about". Labels are in the message catalog (wellbeing.food.<key>), in all four languages.
 *
 * Protein per serving, from USDA FoodData Central and Vietnamese and Chinese food tables, rounded:
 * 2 eggs 12 g; Greek yogurt ¾ cup 15 g; firm tofu 100 g 10 g; a cup of milk or soy milk 8 g; fish or seafood
 * 100 g 20 g; chicken 100 g 25 g; pork or beef 100 g 22 g; beans or lentils ½ cup 7 g; cheese 30 g 7 g; nuts or
 * seeds ¼ cup 7 g; a protein shake 20 g; chả lụa 2 slices (60 g) 8 g; oats or oatmeal ½ cup dry (40 g) 5 g; a bowl of
 * rice or noodles (about 1 cup cooked: rice 4–5 g, noodles 6–8 g, phở or bún) 5 g, small but in most of the family's meals.
 */

export const PROTEIN_FOODS = ['egg', 'yogurt', 'tofu', 'milk', 'fish', 'chicken', 'meat', 'beans', 'cheese', 'nuts', 'shake', 'cha_lua', 'oats', 'rice'] as const;
/** For "beans, lentils, oats or berries?": fibre, which counts for having any. */
export const FIBRE_FOODS = ['beans', 'oats', 'berries', 'grains', 'nuts'] as const;

export type FoodKey = typeof PROTEIN_FOODS[number] | typeof FIBRE_FOODS[number];

/** Grams of protein in one serving. */
export const PROTEIN_G: Record<typeof PROTEIN_FOODS[number], number> = {
  egg: 12, yogurt: 15, tofu: 10, milk: 8, fish: 20, chicken: 25, meat: 22, beans: 7, cheese: 7, nuts: 7, shake: 20, cha_lua: 8, oats: 5, rice: 5,
};

/** A food's portion when it isn't the usual serving: a little (½) or a lot (1½). */
export type Size = 'small' | 'large';
export const SIZE_TIMES: Record<Size, number> = { small: 0.5, large: 1.5 };

/** About how much protein these foods add up to, rounded to 5 g; `sizes` for any that weren't one serving. */
export function proteinGrams(foods: readonly string[], sizes: Partial<Record<string, Size>> = {}): number {
  const g = foods.reduce((sum, f) => sum + (PROTEIN_G[f as keyof typeof PROTEIN_G] ?? 0) * (SIZE_TIMES[sizes[f] as Size] ?? 1), 0);
  return Math.round(g / 5) * 5;
}
