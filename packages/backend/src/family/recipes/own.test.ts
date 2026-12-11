/**
 * The household's own recipes: checked, kept in four languages from the checked draft (Claude a stand-in), changed
 * and deleted only by whoever added them or an administrator, read from a photo or text, and in the recipe book and
 * dinner ideas like the built-in ones. Against a temp SQLite DB.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-own-recipes-test-'));

let db: Database.Database;
let own: typeof import('./own');
let rc: typeof import('./index');
let dn: typeof import('../dinner');

const grandma = {
  lang: 'yue', name: '婆婆豉油雞', label: 'Grandma’s', cuisine: 'chinese', serves: 4, prepMin: 10, cookMin: 35,
  ingredients: [
    { name: '雞髀', amount: '2磅', match: 'chicken thigh' },
    { name: '薑', amount: '一舊', match: 'ginger' },
    { name: '老抽', amount: '3湯匙', pantry: true },
    { name: '芫荽', amount: '', match: 'cilantro', optional: true },
  ],
  steps: [{ text: '雞抹乾，用老抽醃。', min: 20 }, { text: '慢火浸熟。', min: 25 }, { text: '斬件上碟。' }],
  tip: '火要細。', original: '婆婆話：雞要慢火浸。',
};

/** A stand-in translator: each language's words marked, one for one; English left out to show the fallback. */
const fake: import('./own').Translator = async (d, to) => to === 'en' ? null : ({
  name: `${to}:${d.name}`, ingredients: d.ingredients.map((i) => ({ name: `${to}:${i.name}`, amount: i.amount && `${to}:${i.amount}` })),
  steps: d.steps.map((s) => `${to}:${s.text}`), tip: d.tip && `${to}:${d.tip}`,
});

const ME = { userId: 1, admin: false };
const OTHER = { userId: 2, admin: false };
const ADMIN = { userId: 3, admin: true };

describe('family recipes', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../../db')).getDb();
    own = await import('./own');
    rc = await import('./index');
    dn = await import('../dinner');
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => { db.exec('DELETE FROM household_recipes; DELETE FROM dinner_made;'); own.forgetRecipeAsks(); });

  it('checks a draft: a name, what goes in it, how to make it, nothing too long', () => {
    assert.throws(() => own.checkDraft({ ...grandma, name: ' ' }), /name/);
    assert.throws(() => own.checkDraft({ ...grandma, ingredients: [] }), /goes in it/);
    assert.throws(() => own.checkDraft({ ...grandma, steps: [{ text: '' }] }), /how to make it/);
    assert.throws(() => own.checkDraft({ ...grandma, lang: 'fr' }), /language/);
    const d = own.checkDraft({ ...grandma, serves: 99, cuisine: 'martian', steps: [...grandma.steps, { text: 'x'.repeat(5000), min: 0 }] });
    assert.equal(d.serves, 20);
    assert.equal(d.cuisine, 'other');
    assert.equal(d.steps[3].text.length, own.OWN_LIMITS.step);
    assert.equal(d.steps[3].min, null);
    assert.equal(d.ingredients[2].match, null, 'the pantry names no product');
    const named = own.checkDraft({ ...grandma, ingredients: [{ name: '蔥', amount: '', match: 'Scallion' }, { name: '冬菇', amount: '4粒', match: 'shiitake mushroom' }] });
    assert.equal(named.ingredients[0].match, 'green onion', 'the name HomeHub uses for it');
    assert.equal(named.ingredients[1].match, 'shiitake mushroom', 'kept when nothing else is known');
  });

  it('keeps it in four languages from the checked draft, and as written where a translation didn’t come', async () => {
    const key = await own.saveOwn(grandma, ME, null, fake);
    assert.match(key, /^own-\d+$/);
    const o = own.ownRecipe(key)!;
    assert.deepEqual(o.names, { en: '婆婆豉油雞', yue: '婆婆豉油雞', zh: 'zh:婆婆豉油雞', vi: 'vi:婆婆豉油雞' });
    assert.equal(o.card.steps[0].zh, 'zh:雞抹乾，用老抽醃。');
    assert.equal(o.card.steps[0].min, 20);
    assert.equal(o.card.ingredients[3].amount.vi, '', 'an empty amount stays empty');
    assert.equal(o.card.tip?.vi, 'vi:火要細。');
    assert.equal(o.original, '婆婆話：雞要慢火浸。');
    assert.equal(o.label, 'Grandma’s');
    assert.deepEqual(own.ownNeeds(o), [['chicken thigh'], ['ginger']], 'what’s bought for it, not the pantry or the optional');
    // Written again in Mandarin: that's the draft now, and it's translated from there.
    const zh = own.draftOf(o, 'zh');
    assert.equal(zh.name, 'zh:婆婆豉油雞');
    await own.saveOwn({ ...zh, name: '外婆酱油鸡' }, ME, key, fake);
    const again = own.ownRecipe(key)!;
    assert.equal(again.sourceLang, 'zh');
    assert.equal(again.names.yue, 'yue:外婆酱油鸡');
  });

  it('isn’t translated again when its words didn’t change, and saving counts toward the hourly limit', async () => {
    let calls = 0;
    const counting: import('./own').Translator = async (d, to) => { calls++; return fake(d, to); };
    const key = await own.saveOwn(grandma, ME, null, counting);
    assert.equal(calls, 3);
    await own.saveOwn({ ...grandma, label: 'Mom’s', serves: 6, steps: grandma.steps.map((s) => ({ ...s, min: 5 })) }, ME, key, counting);
    assert.equal(calls, 3, 'only who it’s from, servings and timers changed: no Claude');
    assert.equal(own.ownRecipe(key)!.names.zh, 'zh:婆婆豉油雞', 'the translations kept');
    assert.equal(own.ownRecipe(key)!.card.steps[0].min, 5);
    own.forgetRecipeAsks();
    for (let n = 0; n < own.OWN_LIMITS.perHour; n++) await own.saveOwn({ ...grandma, name: `菜${n}` }, ME, key, counting);
    await assert.rejects(own.saveOwn({ ...grandma, name: '再改' }, ME, key, counting), /a lot of recipes in an hour/);
  });

  it('doesn’t use a translation that skips a step', async () => {
    const short: import('./own').Translator = async (d, to) => ({ ...(await fake(d, 'vi'))!, name: `${to}!`, steps: ['only one'] });
    const o = own.ownRecipe(await own.saveOwn(grandma, ME, null, short))!;
    assert.equal(o.names.vi, '婆婆豉油雞');
    assert.equal(o.card.steps[1].vi, '慢火浸熟。');
  });

  it('is changed or deleted only by whoever added it, or an administrator', async () => {
    const key = await own.saveOwn(grandma, ME, null, null);
    await assert.rejects(own.saveOwn(grandma, OTHER, key, null), (e: Error) => (e as { reason?: string }).reason === 'not_yours');
    assert.throws(() => own.deleteOwn(key, OTHER), /Only whoever added it/);
    await own.saveOwn({ ...grandma, label: 'Mom’s' }, ADMIN, key, null);
    assert.equal(own.ownRecipe(key)!.label, 'Mom’s');
    own.deleteOwn(key, ME);
    assert.equal(own.ownRecipe(key), null);
    await assert.rejects(own.saveOwn(grandma, ME, key, null), /isn’t here any more/);
  });

  it('is in the recipe book first, and a dinner idea as a family favourite', async () => {
    const key = await own.saveOwn(grandma, ME, null, null);
    const list = rc.recipeList([]);
    assert.equal(list[0].id, key);
    assert.deepEqual(list[0].own, { label: 'Grandma’s', addedBy: 1 });
    assert.equal(list.length, dn.RECIPES.length + 1);
    const view = rc.recipeView(key, [])!;
    assert.equal(view.own?.original, '婆婆話：雞要慢火浸。');
    assert.equal(view.ingredients.find((i) => i.yue === '老抽')?.have, 'pantry');
    // Written without Claude, an ingredient names no product: listed as it is, neither home nor to buy.
    const typed = rc.recipeView(await own.saveOwn({ ...grandma, ingredients: [{ name: '雞髀', amount: '2磅' }] }, ME, null, null), [])!;
    assert.equal(typed.ingredients[0].have, 'plain');
    assert.equal(rc.recipeList([]).find((r) => r.id === typed.id)!.of, 0);
    const thigh = { product: { id: 1, slug: 'chicken thigh', name: 'Chicken thigh' } as never, daysLeft: 2 };
    const idea = dn.dinnerIdeas('2026-12-11', 3, [thigh], new Map()).find((d) => d.recipe.id === key);
    assert.ok(idea, 'suggested with just one thing for it, as a favourite');
    assert.equal(idea!.favourite, true);
    assert.ok(dn.markMade(key, 1, '2026-12-11') > 0);
  });

  it('is read from what was typed by Claude into a draft to check, and says when it isn’t a recipe', async () => {
    let sent: any = null;
    const client = { messages: { create: async (body: any) => { sent = body; return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({
      is_recipe: true, name: 'Gà kho gừng của bà', cuisine: 'vietnamese', serves: 4, prep_min: 15, cook_min: 30,
      ingredients: [{ name: 'Gà', amount: '1 kg', match: 'chicken', pantry: false, optional: false }],
      steps: [{ text: 'Kho gà với gừng.', min: 30 }], tip: null, original: 'ignored for typed',
    }) }] }; } } };
    const d = await own.readOwnRecipe({ text: 'ga kho gung: 1kg ga, kho 30 phut' }, 'vi', 'user:1', { client });
    assert.equal(d.name, 'Gà kho gừng của bà');
    assert.equal(d.steps[0].min, 30);
    assert.equal(d.original, 'ga kho gung: 1kg ga, kho 30 phut', 'what was typed is kept as written');
    assert.match(sent.system, /Vietnamese/);
    const no = { messages: { create: async () => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ is_recipe: false, name: '', cuisine: 'other', serves: 0, prep_min: 0, cook_min: 0, ingredients: [], steps: [], tip: null, original: '' }) }] }) } };
    await assert.rejects(own.readOwnRecipe({ text: 'hello' }, 'en', 'user:1', { client: no }), /doesn’t look like a recipe/);
    await assert.rejects(own.readOwnRecipe({ text: ' ' }, 'en', 'user:1', { client }), /Add a photo/);
  });
});
