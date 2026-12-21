/**
 * A meal from a photo (docs/WELLBEING_PLAN.md, part 2): Claude (the HomeHub plan, or the household's own key) looks
 * at a dish and says what's on the whole plate: the protein foods the daily question offers, with about how many
 * grams of protein each, about how many servings of fruit and veg, and any drinks (glasses, and whether sweet). The app asks how much of it the person ate,
 * fills in the foods and sizes, and they check it and tap Done: nothing is saved from the photo itself.
 *
 * The photo goes to Claude to be read and isn't kept, here or by the relay.
 */
import { aiMode, anthropicOptions, CLAUDE_MODEL, claudeErrorText, explainKey, overLimit, recordClaudeFailure, recordClaudeUse } from '../nlp/ai-choice';
import { logger } from '../logger';
import { checkPhotos, type Photo } from '../family/receipts';
import { PROTEIN_FOODS, PROTEIN_G } from './nutrition';
import { vegIn } from './said-meal';
import { foodsNamed } from './spoken';

export class MealPhotoError extends Error {
  constructor(readonly reason: 'no_claude' | 'over_limit' | 'too_many' | 'not_food' | 'bad_photo' | 'failed', message: string = reason) { super(message); }
}

export type ProteinFood = typeof PROTEIN_FOODS[number];
export interface MealReading {
  /** The dish in a few plain words: "Shrimp with garlic chives". */
  dish: string;
  /** What Claude saw, to check it by: "About 15 medium shrimp". */
  seen: string;
  /** Protein foods on the whole plate, each with about how many grams of protein. */
  foods: { food: ProteinFood; grams: number }[];
  /** Servings of vegetables and of fruit on the whole plate (½ cup cooked or 1 cup raw veg; a fist of fruit or 1 cup cut). */
  veg: number;
  fruit: number;
  /** Drinks one person has (a mug, a glass, their own bowl of soup), each in glasses of 8 oz and whether it looks sweet. */
  drinks: { drink: string; glasses: number; sweet: boolean }[];
}

export const MEAL_PHOTO_LIMITS = { photos: 2, perHour: 20 };
const HOUR_MS = 3_600_000;
const asked = new Map<string, number[]>();

/** For tests. */
export function forgetMealAsks(): void { asked.clear(); }

function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= MEAL_PHOTO_LIMITS.perHour) { asked.set(who, recent); return false; }
  asked.set(who, [...recent, now]);
  return true;
}

/** Whether meals can be read from photos here. */
export const canReadMeals = (): boolean => !!explainKey();

/** The photos as sent: one or two of the same dish, base64 JPEG, PNG or WebP. */
export function checkMealPhotos(raw: unknown): Photo[] {
  if (!Array.isArray(raw) || !raw.length) throw new MealPhotoError('bad_photo', 'Add a photo of the meal.');
  if (raw.length > MEAL_PHOTO_LIMITS.photos) throw new MealPhotoError('bad_photo', `Use at most ${MEAL_PHOTO_LIMITS.photos} photos.`);
  try { return checkPhotos(raw); } catch (err) { throw new MealPhotoError('bad_photo', (err as Error).message); }
}

const SERVINGS = PROTEIN_FOODS.map((f) => `${f}: ${PROTEIN_G[f]} g`).join(', ');

export const MEAL_SYSTEM = `You look at photos of a meal for a family's well-being log and estimate what is on the whole plate or bowl shown. The family often eats Cantonese, Chinese and Vietnamese home cooking; dishes are often shared.

Protein foods, by these keys only: egg (eggs), yogurt, tofu (tofu or soy), milk (milk or soy milk), fish (fish, shrimp or other seafood), chicken (chicken or other poultry except duck), meat (pork, beef, lamb, duck), beans (beans or lentils), cheese, nuts (nuts or seeds), shake (a protein shake), cha_lua (Vietnamese pork roll), oats (oats or oatmeal), rice (rice, congee, noodles, phở, bún, pasta).
One usual serving of each has about this much protein: ${SERVINGS}. For reference: a medium shrimp about 2 g, a large egg 6 g, a rice bowl of cooked rice or noodles 5 g, a palm-sized piece of meat or fish (100 g cooked) 20 to 25 g.

For each protein food you can see, estimate the grams of protein on the whole plate, from what you can count or the size of the portion against the plate, bowl, chopsticks or spoon. Leave out garnishes and sauces (bonito flakes, a few sesame seeds, fish sauce). Count shrimp, fish balls, slices of meat or eggs where you can.
Vegetables: servings on the whole plate, where a serving is ½ cup cooked or 1 cup raw; herbs, green onion and garnishes don't count. Starchy vegetables count too: sweet potato, taro, yam, pumpkin, corn, lotus root (a medium sweet potato or a fist-sized taro is about 2), but not fries or chips. Fruit: servings, where a serving is a fist-sized piece or 1 cup cut up. Use halves (1.5).
Drinks: each cup, mug, glass or bottle, and a bowl of soup for one, in glasses of 8 oz (250 ml): a mug of coffee or tea is about 1, a big mug 1.5, a 16.9 oz bottle 2, a bowl of soup 1. drink: a word or two ("Coffee", "Milk tea", "Soup"). sweet: true for soda, juice, milk tea or bubble tea, cà phê sữa đá or other sweetened coffee, sweetened soy milk; false for water, plain tea, black coffee or coffee with a little milk. When you can't tell, false. Leave out beer, wine and spirits, and a pot or tureen of soup for the table. A drink isn't a protein food: milk counts as milk only when it's a glass of milk or soy milk, or a latte, not a little in coffee or tea.
dish: what it is in a few plain English words ("Shrimp with garlic chives", "Honeydew and pomegranate"). seen: one short sentence of what you counted or judged ("About 15 medium shrimp and about 1 cup of cooked chives"), so the person can check it.
If the photos don't show food or drink, is_food is false.`;

export const MEAL_SCHEMA = {
  type: 'object',
  properties: {
    is_food: { type: 'boolean' },
    dish: { type: 'string' },
    seen: { type: 'string' },
    foods: {
      type: 'array',
      items: {
        type: 'object',
        properties: { food: { type: 'string', enum: [...PROTEIN_FOODS] }, grams: { type: 'number' } },
        required: ['food', 'grams'],
        additionalProperties: false,
      },
    },
    veg_servings: { type: 'number' },
    fruit_servings: { type: 'number' },
    drinks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { drink: { type: 'string' }, glasses: { type: 'number' }, sweet: { type: 'boolean' } },
        required: ['drink', 'glasses', 'sweet'],
        additionalProperties: false,
      },
    },
  },
  required: ['is_food', 'dish', 'seen', 'foods', 'veg_servings', 'fruit_servings', 'drinks'],
  additionalProperties: false,
} as const;

type Client = { messages: { create: (body: any) => Promise<any> } };

const half = (v: unknown, max: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return Math.min(max, Math.max(0, Math.round(n * 2) / 2));
};
const words = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What Claude said, checked: known foods only, each once (grams added), in sensible amounts; a few drinks at most. */
export function readingFrom(got: Record<string, unknown>): MealReading {
  if (got['is_food'] !== true) throw new MealPhotoError('not_food');
  const grams = new Map<ProteinFood, number>();
  for (const f of Array.isArray(got['foods']) ? got['foods'] : []) {
    const o = (f ?? {}) as Record<string, unknown>;
    const food = o['food'] as ProteinFood;
    const g = typeof o['grams'] === 'number' && Number.isFinite(o['grams']) ? o['grams'] : 0;
    if (!(PROTEIN_FOODS as readonly string[]).includes(food) || g <= 0) continue;
    grams.set(food, Math.min(200, (grams.get(food) ?? 0) + g));
  }
  return {
    dish: words(got['dish'], 80),
    seen: words(got['seen'], 200),
    foods: [...grams].map(([food, g]) => ({ food, grams: Math.round(g) })).filter((f) => f.grams > 0),
    veg: half(got['veg_servings'], 10),
    fruit: half(got['fruit_servings'], 10),
    drinks: (Array.isArray(got['drinks']) ? got['drinks'] : []).flatMap((d) => {
      const o = (d ?? {}) as Record<string, unknown>;
      const glasses = half(o['glasses'], 4);
      return glasses > 0 ? [{ drink: words(o['drink'], 30) || 'A drink', glasses, sweet: o['sweet'] === true }] : [];
    }).slice(0, 4),
  };
}

/** Reads the meal in these photos. `who`: the person asking, for the hourly limit. */
export async function readMeal(photos: Photo[], who: string, opts: { client?: Client } = {}): Promise<MealReading> {
  return askClaude(MEAL_SYSTEM, [
    ...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } })),
    { type: 'text', text: photos.length > 1 ? 'These photos are of the same meal.' : 'What is on this plate?' },
  ], who, opts, `${photos.length} photo${photos.length === 1 ? '' : 's'}`);
}

/**
 * A meal described in words, when the foods to tap don't fit it (2026-12-21): "beef brisket noodle soup, half a
 * bowl", 叉燒飯, "bún bò Huế". The same reading as a photo, of what the person had (their own portion, so the app
 * doesn't ask how much of it they ate). Asked only when HomeHub's own food words find nothing in it (mealFromWords).
 */
export const MEAL_TEXT_SYSTEM = MEAL_SYSTEM
  .replace('You look at photos of a meal for a family\'s well-being log and estimate what is on the whole plate or bowl shown.',
    'Someone describes, in English, Cantonese, Mandarin or Vietnamese, a meal they ate, for their well-being log. Estimate what they had: their own portion, as they describe it (a usual one-person portion when they don\'t say how much).')
  .replace('If the photos don\'t show food or drink, is_food is false.', 'If it isn\'t a description of food or drink, is_food is false.')
  .replace(/on the whole plate/g, 'in what they had');

/** The words of a described meal, at most this long. */
export const MEAL_TEXT_MAX = 200;

export async function readMealText(text: string, who: string, opts: { client?: Client } = {}): Promise<MealReading> {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, MEAL_TEXT_MAX);
  if (!t) throw new MealPhotoError('bad_photo', 'Say what you had.');
  return askClaude(MEAL_TEXT_SYSTEM, [{ type: 'text', text: `What I had: ${t}` }], who, opts, 'words');
}

/**
 * A described meal by HomeHub's own food words (body/spoken.ts), in any of the four languages: each protein food
 * named, at one usual serving, and the vegetables named. Null when none is named, for Claude to read it.
 */
export function mealFromWords(text: string): MealReading | null {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, MEAL_TEXT_MAX);
  const foods = foodsNamed(t, PROTEIN_FOODS) as ProteinFood[];
  if (!foods.length) return null;
  return { dish: t, seen: '', foods: foods.map((food) => ({ food, grams: PROTEIN_G[food] })), veg: vegIn(t), fruit: 0, drinks: [] };
}

async function askClaude(system: string, content: unknown[], who: string, opts: { client?: Client }, what: string): Promise<MealReading> {
  const apiKey = explainKey();
  if (!apiKey && !opts.client) throw new MealPhotoError('no_claude');
  if (aiMode() !== 'plan' && overLimit()) throw new MealPhotoError('over_limit');
  if (!allowed(who)) throw new MealPhotoError('too_many');

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client: Client = opts.client ?? new Anthropic({ ...anthropicOptions(apiKey!), timeout: 60_000, maxRetries: 0 });
  let res: any;
  const t0 = Date.now();
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 4_000,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: MEAL_SCHEMA } },
    });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    logger.warn({ status: e.status, err: e.message }, 'Meal photo not read');
    recordClaudeFailure(claudeErrorText(e.status, e.message ?? ''));
    throw new MealPhotoError('failed', claudeErrorText(e.status, e.message ?? ''));
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new MealPhotoError('failed', 'Claude couldn’t read it.');
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let got: Record<string, unknown>;
  try { got = JSON.parse(text); } catch { throw new MealPhotoError('failed', 'Claude’s answer couldn’t be read.'); }
  const reading = readingFrom(got);
  // No dish names or counts in the log: what someone ate is theirs.
  logger.info({ ms: Date.now() - t0, from: what, foods: reading.foods.length }, 'Meal read');
  return reading;
}
