/**
 * The household's own recipes: Grandma's 豉油雞, kept on this HomeHub and nowhere else, shown on the same recipe
 * card as the built-in ones (index.ts), and suggested for dinner like them, as family favourites.
 *
 * A recipe is written, or read by Claude from a photo or pasted text, in one language: the draft, which someone
 * checks before it's saved. On saving, Claude writes it in the other three languages from that checked draft, so
 * the four never drift apart; an edit is saved the same way. Without Claude it's kept in the language it was
 * written in. What was written or read is kept as `original`, so nothing's lost in translation.
 *
 * Only the names, steps and amounts go to Claude (a photo to be read, and isn't kept). Whoever added a recipe, or an
 * administrator, may change or delete it; everyone at home may cook from it. Kept in `household_recipes`, in the
 * JSON backup.
 */
import { getDb } from '../../db';
import { logger } from '../../logger';
import { aiMode, anthropicOptions, CLAUDE_MODEL, claudeErrorText, explainKey, overLimit, recordClaudeFailure, recordClaudeUse } from '../../nlp/ai-choice';
import type { Photo } from '../receipts';
import { findProduct, listProducts, usualName } from '../products';
import type { RecipeCard, RecipeIngredient, RecipeStep, Words } from './types';

export type Lang = keyof Words;
export const LANGS: Lang[] = ['en', 'yue', 'zh', 'vi'];
export type OwnCuisine = 'chinese' | 'vietnamese' | 'american' | 'other';
const CUISINES: OwnCuisine[] = ['chinese', 'vietnamese', 'american', 'other'];
const LANG_NAME: Record<Lang, string> = {
  en: 'English',
  yue: 'Cantonese as Hong Kong families write it, in Traditional Chinese characters',
  zh: 'Mandarin, in Simplified Chinese characters',
  vi: 'Vietnamese, with all its marks',
};

export class RecipeError extends Error {
  constructor(readonly reason: 'bad' | 'not_found' | 'not_yours' | 'no_claude' | 'over_limit' | 'too_many' | 'not_recipe' | 'failed' | 'full', message: string = reason) { super(message); }
}

/** What's checked before a recipe is kept. */
export const OWN_LIMITS = { name: 80, label: 40, ingredients: 30, ingredient: 120, amount: 60, steps: 30, step: 700, tip: 500, original: 8_000, recipes: 500, perHour: 30 };

export interface DraftIngredient { name: string; amount: string; match: string | null; pantry: boolean; optional: boolean }
export interface DraftStep { text: string; min: number | null }
/** A recipe in one language, as it's written and checked. */
export interface RecipeDraft {
  lang: Lang; name: string; label: string | null; cuisine: OwnCuisine;
  serves: number; prepMin: number; cookMin: number;
  ingredients: DraftIngredient[]; steps: DraftStep[]; tip: string | null;
  /** The recipe as written, or as read from the photo. */
  original: string | null;
}

export interface OwnRecipe {
  /** As every recipe is known: "own-12". */
  key: string; id: number; label: string | null; addedBy: number | null; sourceLang: Lang; original: string | null;
  cuisine: OwnCuisine; names: Words; card: RecipeCard; createdAt: string; updatedAt: string;
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};

/** A draft as sent, checked: a name, at least one ingredient and one step, nothing too long. */
export function checkDraft(raw: unknown): RecipeDraft {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lang = LANGS.includes(o['lang'] as Lang) ? (o['lang'] as Lang) : null;
  if (!lang) throw new RecipeError('bad', 'Say which language it’s written in.');
  const name = text(o['name'], OWN_LIMITS.name);
  if (!name) throw new RecipeError('bad', 'Give the dish a name.');
  const ingredients = (Array.isArray(o['ingredients']) ? o['ingredients'] : []).slice(0, OWN_LIMITS.ingredients).flatMap((r): DraftIngredient[] => {
    const i = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const n = text(i['name'], OWN_LIMITS.ingredient);
    if (!n) return [];
    const said = text(i['match'], 40).toLowerCase();
    // The name HomeHub uses: what the household has bought by another name, or the usual one (scallion: green onion).
    const match = said ? (findProduct(said)?.slug ?? usualName(said)) : null;
    return [{ name: n, amount: text(i['amount'], OWN_LIMITS.amount), match: i['pantry'] === true ? null : match, pantry: i['pantry'] === true, optional: i['optional'] === true }];
  });
  if (!ingredients.length) throw new RecipeError('bad', 'Add what goes in it.');
  const steps = (Array.isArray(o['steps']) ? o['steps'] : []).slice(0, OWN_LIMITS.steps).flatMap((r): DraftStep[] => {
    const s = (r && typeof r === 'object' ? r : { text: r }) as Record<string, unknown>;
    const t = text(s['text'], OWN_LIMITS.step);
    const n = typeof s['min'] === 'number' ? s['min'] : typeof s['min'] === 'string' && s['min'].trim() ? Number(s['min']) : NaN;
    const min = Number.isFinite(n) && n >= 1 ? Math.min(600, Math.round(n)) : null;
    return t ? [{ text: t, min }] : [];
  });
  if (!steps.length) throw new RecipeError('bad', 'Add how to make it.');
  const original = typeof o['original'] === 'string' && o['original'].trim() ? o['original'].trim().slice(0, OWN_LIMITS.original) : null;
  return {
    lang, name, label: text(o['label'], OWN_LIMITS.label) || null,
    cuisine: CUISINES.includes(o['cuisine'] as OwnCuisine) ? (o['cuisine'] as OwnCuisine) : 'other',
    serves: int(o['serves'], 1, 20, 4), prepMin: int(o['prepMin'], 0, 1440, 15), cookMin: int(o['cookMin'], 0, 1440, 20),
    ingredients, steps, tip: text(o['tip'], OWN_LIMITS.tip) || null, original,
  };
}

// ── Kept ──

interface Row { id: number; label: string | null; added_by: number | null; source_lang: string; original: string | null; cuisine: string; names: string; card: string; created_at: string; updated_at: string }

const keyOf = (id: number) => `own-${id}`;
export const isOwnKey = (key: string): boolean => /^own-\d+$/.test(key);
const idOf = (key: string): number | null => (isOwnKey(key) ? Number(key.slice(4)) : null);

function toOwn(r: Row): OwnRecipe | null {
  try {
    return {
      key: keyOf(r.id), id: r.id, label: r.label, addedBy: r.added_by, sourceLang: (LANGS.includes(r.source_lang as Lang) ? r.source_lang : 'en') as Lang,
      original: r.original, cuisine: (CUISINES.includes(r.cuisine as OwnCuisine) ? r.cuisine : 'other') as OwnCuisine,
      names: JSON.parse(r.names) as Words, card: { ...(JSON.parse(r.card) as RecipeCard), id: keyOf(r.id) }, createdAt: r.created_at, updatedAt: r.updated_at,
    };
  } catch (err) {
    logger.warn({ id: r.id, err: (err as Error).message }, 'A family recipe couldn’t be read; left out');
    return null;
  }
}

export function ownRecipes(): OwnRecipe[] {
  return (getDb().prepare('SELECT * FROM household_recipes ORDER BY id').all() as Row[]).map(toOwn).filter((o): o is OwnRecipe => o !== null);
}

export function ownRecipe(key: string): OwnRecipe | null {
  const id = idOf(key);
  if (id === null) return null;
  const r = getDb().prepare('SELECT * FROM household_recipes WHERE id = ?').get(id) as Row | undefined;
  return r ? toOwn(r) : null;
}

/** What dinner ideas need of it: each thing bought for it (not the pantry, not the optional) that names a product. */
export function ownNeeds(o: OwnRecipe): string[][] {
  return o.card.ingredients.filter((i) => !i.pantry && !i.optional && i.match).map((i) => [i.match!]);
}

/** The recipe as written in one language, to change it: the language it was written in, unless asked for another. */
export function draftOf(o: OwnRecipe, lang: Lang = o.sourceLang): RecipeDraft {
  return {
    lang, name: o.names[lang], label: o.label, cuisine: o.cuisine, serves: o.card.serves, prepMin: o.card.prepMin, cookMin: o.card.cookMin,
    ingredients: o.card.ingredients.map((i) => ({ name: i[lang], amount: i.amount[lang], match: i.match ?? null, pantry: !!i.pantry, optional: !!i.optional })),
    steps: o.card.steps.map((s) => ({ text: s[lang], min: s.min ?? null })),
    tip: o.card.tip?.[lang] ?? null, original: o.original,
  };
}

/** The draft in the other languages, field by field in the same order; null where it wasn't translated. */
export interface Translation { name: string; ingredients: { name: string; amount: string }[]; steps: string[]; tip: string | null }

/** A card in four languages: the draft's words in its own, each translation's in theirs, else the draft's. */
export function cardOf(d: RecipeDraft, id: string, tr: Partial<Record<Lang, Translation>>): { names: Words; card: RecipeCard } {
  const words = (pick: (t: Translation) => string | null | undefined, own: string): Words =>
    Object.fromEntries(LANGS.map((l) => [l, l === d.lang ? own : (tr[l] && pick(tr[l]!)) || own])) as unknown as Words;
  const ingredients: RecipeIngredient[] = d.ingredients.map((i, k) => ({
    ...words((t) => t.ingredients[k]?.name, i.name),
    amount: words((t) => t.ingredients[k]?.amount, i.amount),
    ...(i.match ? { match: i.match } : {}), ...(i.pantry ? { pantry: true } : {}), ...(i.optional ? { optional: true } : {}),
  }));
  const steps: RecipeStep[] = d.steps.map((s, k) => ({ ...words((t) => t.steps[k], s.text), ...(s.min ? { min: s.min } : {}) }));
  return {
    names: words((t) => t.name, d.name),
    card: { id, serves: d.serves, prepMin: d.prepMin, cookMin: d.cookMin, ingredients, steps, ...(d.tip ? { tip: words((t) => t.tip, d.tip) } : {}) },
  };
}

export interface Who { userId: number | null; admin: boolean }
const mayChange = (o: OwnRecipe, who: Who) => who.admin || (o.addedBy !== null && o.addedBy === who.userId);

/**
 * Keeps a recipe, new (no key) or changed, in four languages: translated by Claude when it's here (`translate`),
 * else as written. Returns its key.
 */
export async function saveOwn(raw: unknown, who: Who, key: string | null = null, translate: Translator | null = claudeTranslator()): Promise<string> {
  const d = checkDraft(raw);
  const was = key ? ownRecipe(key) : null;
  if (key && !was) throw new RecipeError('not_found', 'That recipe isn’t here any more.');
  if (was && !mayChange(was, who)) throw new RecipeError('not_yours', 'Only whoever added it, or an administrator, can change it.');
  if (!was && (getDb().prepare('SELECT COUNT(*) AS n FROM household_recipes').get() as { n: number }).n >= OWN_LIMITS.recipes) {
    throw new RecipeError('full', `HomeHub keeps up to ${OWN_LIMITS.recipes} family recipes.`);
  }
  const tr: Partial<Record<Lang, Translation>> = {};
  // Its words not changed (only who it's from, the times or its kind): the translations it has, without Claude.
  const same = was && was.sourceLang === d.lang && sameWords(draftOf(was, d.lang), d);
  if (same) {
    for (const l of LANGS) if (l !== d.lang) tr[l] = translationOf(was, l);
  } else if (translate) {
    // Each save asks Claude three times: it counts toward the same hourly limit as reading one.
    if (!allowed(`user:${who.userId ?? 0}`)) throw new RecipeError('too_many', 'That’s a lot of recipes in an hour. Try again a little later.');
    const others = LANGS.filter((l) => l !== d.lang);
    const got = await Promise.all(others.map((l) => translate(d, l).catch((err: Error) => { logger.warn({ to: l, err: err.message }, 'A family recipe wasn’t translated; kept as written there'); return null; })));
    others.forEach((l, k) => { const t = got[k]; if (t && fits(t, d)) tr[l] = t; });
  }
  const db = getDb();
  const id = was ? was.id : Number(db.prepare("INSERT INTO household_recipes (label, added_by, source_lang, cuisine, names, card) VALUES (?, ?, ?, ?, '{}', '{}')")
    .run(d.label, who.userId, d.lang, d.cuisine).lastInsertRowid);
  const { names, card } = cardOf(d, keyOf(id), tr);
  const { id: _drop, ...stored } = card;
  db.prepare("UPDATE household_recipes SET label = ?, source_lang = ?, original = ?, cuisine = ?, names = ?, card = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.label, d.lang, d.original, d.cuisine, JSON.stringify(names), JSON.stringify(stored), id);
  logger.info({ id, lang: d.lang, translated: Object.keys(tr) }, was ? 'Family recipe changed' : 'Family recipe added');
  return keyOf(id);
}

/** The words Claude would translate are the same: name, ingredients and amounts, steps, tip. */
function sameWords(a: RecipeDraft, b: RecipeDraft): boolean {
  const words = (d: RecipeDraft) => JSON.stringify([d.name, d.ingredients.map((i) => [i.name, i.amount]), d.steps.map((s) => s.text), d.tip ?? '']);
  return words(a) === words(b);
}

/** A kept recipe's words in one language, as a translation. */
function translationOf(o: OwnRecipe, l: Lang): Translation {
  return { name: o.names[l], ingredients: o.card.ingredients.map((i) => ({ name: i[l], amount: i.amount[l] })), steps: o.card.steps.map((s) => s[l]), tip: o.card.tip?.[l] ?? null };
}

/** A translation with every field the draft has, in the same order; else it isn't used. */
function fits(t: Translation, d: RecipeDraft): boolean {
  return !!t.name && t.ingredients.length === d.ingredients.length && t.steps.length === d.steps.length
    && t.ingredients.every((i) => !!i.name) && t.steps.every((s) => !!s);
}

export function deleteOwn(key: string, who: Who): void {
  const o = ownRecipe(key);
  if (!o) throw new RecipeError('not_found', 'That recipe isn’t here any more.');
  if (!mayChange(o, who)) throw new RecipeError('not_yours', 'Only whoever added it, or an administrator, can delete it.');
  getDb().prepare('DELETE FROM household_recipes WHERE id = ?').run(o.id);
  logger.info({ id: o.id }, 'Family recipe deleted');
}

// ── With Claude ──

type Client = { messages: { create: (body: Record<string, unknown>) => Promise<any> } };
export type Translator = (d: RecipeDraft, to: Lang) => Promise<Translation | null>;

export const canReadRecipes = (): boolean => !!explainKey();

const asked = new Map<string, number[]>();
export function forgetRecipeAsks(): void { asked.clear(); }
function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= OWN_LIMITS.perHour) { asked.set(who, recent); return false; }
  asked.set(who, [...recent, now]);
  return true;
}

async function clientFor(timeout: number, given?: Client): Promise<Client> {
  if (given) return given;
  const key = explainKey();
  if (!key) throw new RecipeError('no_claude', 'Reading a recipe needs Claude: the HomeHub plan, or your own Claude key (Settings → AI).');
  if (aiMode() !== 'plan' && overLimit()) throw new RecipeError('over_limit', 'This month’s Claude limit is reached.');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return new Anthropic({ ...anthropicOptions(key), timeout, maxRetries: 0 }) as unknown as Client;
}

async function ask(client: Client, system: string, content: unknown[], schema: Record<string, unknown>, maxTokens: number, what: string): Promise<Record<string, unknown>> {
  let res: any;
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    logger.warn({ status: e.status, err: e.message }, `${what}: Claude didn’t answer`);
    recordClaudeFailure(claudeErrorText(e.status, e.message ?? ''));
    throw new RecipeError('failed', claudeErrorText(e.status, e.message ?? ''));
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new RecipeError('failed', res.stop_reason === 'max_tokens' ? 'The recipe is too long to read at once.' : 'Claude couldn’t read it.');
  const out = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(out) as Record<string, unknown>; } catch { throw new RecipeError('failed', 'Claude’s answer couldn’t be read.'); }
}

const READ_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_recipe', 'name', 'cuisine', 'serves', 'prep_min', 'cook_min', 'ingredients', 'steps', 'tip', 'original'],
  properties: {
    is_recipe: { type: 'boolean' },
    name: { type: 'string' },
    cuisine: { type: 'string', enum: CUISINES },
    serves: { type: 'integer' }, prep_min: { type: 'integer' }, cook_min: { type: 'integer' },
    ingredients: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount', 'match', 'pantry', 'optional'], properties: {
      name: { type: 'string' }, amount: { type: 'string' }, match: { type: ['string', 'null'] }, pantry: { type: 'boolean' }, optional: { type: 'boolean' },
    } } },
    steps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'min'], properties: { text: { type: 'string' }, min: { type: ['integer', 'null'] } } } },
    tip: { type: ['string', 'null'] },
    original: { type: 'string' },
  },
};

const READ_SYSTEM = (lang: Lang) => `You turn a family's recipe into a tidy recipe card for their home app. The recipe may be a photo of a handwritten card, a cookbook page or a message, or text typed any way, in any language.
Write the card in ${LANG_NAME[lang]}, keeping the family's own way of making it: don't add ingredients or steps that aren't there, and don't change amounts. Where an amount isn't given, leave it empty rather than guess.
- name: the dish's everyday name.
- serves, prep_min, cook_min: as the recipe says; where it doesn't, what a home cook would expect (most dishes serve 4; prep is the chopping, mixing and marinating before cooking, rarely 0).
- ingredients: each with its amount as written (converted to the card's language, keeping the numbers and units); match: the plainest everyday English name of what's bought, singular and lower case ("chicken thigh", "bok choy", "ground pork", "shiitake", "green onion"), and when it's one of the household's things listed below, that name exactly; or null for water; pantry: true for what's always in the kitchen (oil, salt, sugar, soy sauce, garlic, the usual sauces and spices); optional: true for garnish or "if you like".
- steps: short, in order; min: the minutes a step mostly waits (steaming, simmering, marinating, baking), else null.
- tip: a tip given in the recipe, else null.
- original: the recipe exactly as written or as it reads in the photo, in its own language, line by line.
- is_recipe: false if it isn't a recipe at all; then leave the rest empty.`;

/** Reads a recipe from photos or text into a draft in `lang`, for someone to check before it's kept. */
export async function readOwnRecipe(given: { text?: string | null; photos?: Photo[] }, lang: Lang, who: string, opts: { client?: Client } = {}): Promise<RecipeDraft> {
  const typed = typeof given.text === 'string' ? given.text.trim().slice(0, OWN_LIMITS.original) : '';
  const photos = given.photos ?? [];
  if (!typed && !photos.length) throw new RecipeError('bad', 'Add a photo, or type or paste the recipe.');
  const client = await clientFor(90_000, opts.client);
  if (!allowed(who)) throw new RecipeError('too_many', 'That’s a lot of recipes in an hour. Try again a little later.');
  const content = [
    ...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } })),
    { type: 'text', text: `${typed ? `The recipe:\n${typed}` : 'The recipe is in the photos, in order.'}\n\nThe household's things, as HomeHub names them: ${JSON.stringify(listProducts().map((p) => p.slug).slice(0, 400))}` },
  ];
  const t0 = Date.now();
  const got = await ask(client, READ_SYSTEM(lang), content, READ_SCHEMA, photos.length ? 16_000 : 4_000, 'Family recipe read');
  if (got['is_recipe'] === false) throw new RecipeError('not_recipe', 'That doesn’t look like a recipe. Try a clearer photo, or type it.');
  const draft = checkDraft({
    lang, name: got['name'], cuisine: got['cuisine'], serves: got['serves'], prepMin: got['prep_min'], cookMin: got['cook_min'],
    ingredients: got['ingredients'], steps: got['steps'], tip: got['tip'],
    original: typed || (typeof got['original'] === 'string' ? got['original'] : null),
  });
  logger.info({ ms: Date.now() - t0, photos: photos.length, ingredients: draft.ingredients.length, steps: draft.steps.length }, 'Family recipe read');
  return draft;
}

const TRANSLATE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['name', 'ingredients', 'steps', 'tip'],
  properties: {
    name: { type: 'string' },
    ingredients: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount'], properties: { name: { type: 'string' }, amount: { type: 'string' } } } },
    steps: { type: 'array', items: { type: 'string' } },
    tip: { type: ['string', 'null'] },
  },
};

/** Claude, as the HomeHub plan or the household's key, translating a checked draft; null when there's no Claude. */
export function claudeTranslator(opts: { client?: Client } = {}): Translator | null {
  if (!opts.client && !explainKey()) return null;
  return async (d, to) => {
    const client = await clientFor(60_000, opts.client);
    const source = { name: d.name, ingredients: d.ingredients.map((i) => ({ name: i.name, amount: i.amount })), steps: d.steps.map((s) => s.text), tip: d.tip };
    const got = await ask(client,
      `You translate a family's recipe for their home app into ${LANG_NAME[to]}, as a home cook in that language would say it. Keep every ingredient, amount and step, in the same order, one for one; keep numbers and units (in Chinese 湯匙/汤匙 for tbsp, 茶匙 for tsp; in Vietnamese muỗng canh, muỗng cà phê, cốc, and soy sauce is nước tương). Translate what's meant, not word for word: 熟油 is oil heated until hot, not an oil of something; a family's name for the dish ("Grandma's") stays in it. The dish's name: its usual name in that language, if it has one. An empty amount stays empty.`,
      [{ type: 'text', text: JSON.stringify(source) }], TRANSLATE_SCHEMA, 4_000, 'Family recipe translated');
    const ing = Array.isArray(got['ingredients']) ? got['ingredients'] as Record<string, unknown>[] : [];
    return {
      name: text(got['name'], OWN_LIMITS.name),
      ingredients: ing.map((i) => ({ name: text(i?.['name'], OWN_LIMITS.ingredient), amount: text(i?.['amount'], OWN_LIMITS.amount) })),
      steps: (Array.isArray(got['steps']) ? got['steps'] : []).map((s) => text(s, OWN_LIMITS.step)),
      tip: text(got['tip'], OWN_LIMITS.tip) || null,
    };
  };
}
