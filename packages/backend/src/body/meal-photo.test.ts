/**
 * A meal read from a photo by Claude (a stand-in client, against a temp SQLite DB): what's sent, and what Claude's
 * answer becomes once checked.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-meal-photo-test-'));

let db: Database.Database;
let m: typeof import('./meal-photo');

const photo = { data: Buffer.from('not really a jpeg').toString('base64'), type: 'image/jpeg' };
const answer = (o: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] });
const shrimp = {
  is_food: true, dish: 'Shrimp with garlic chives', seen: 'About 15 medium shrimp and about 1 cup of cooked chives',
  foods: [{ food: 'fish', grams: 30 }], veg_servings: 2, fruit_servings: 0,
  drinks: [{ drink: 'Coffee', glasses: 1, sweet: false }],
};

describe('meal photo', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    m = await import('./meal-photo');
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => m.forgetMealAsks());

  it('sends the photo with the foods and their grams, and gives back the whole plate', async () => {
    let sent: any;
    const client = { messages: { async create(body: unknown) { sent = body; return answer(shrimp); } } };
    const r = await m.readMeal([photo], 'user:1', { client });
    assert.deepEqual(r, { dish: 'Shrimp with garlic chives', seen: 'About 15 medium shrimp and about 1 cup of cooked chives', foods: [{ food: 'fish', grams: 30 }], veg: 2, fruit: 0, drinks: [{ drink: 'Coffee', glasses: 1, sweet: false }] });
    assert.equal(sent.messages[0].content[0].type, 'image');
    assert.equal(sent.messages[0].content[0].source.data, photo.data);
    assert.match(sent.system, /fish: 20 g/);
    assert.match(sent.system, /meat \(pork, beef, lamb, duck\)/);
    assert.match(sent.system, /cà phê sữa đá/);
    assert.ok(sent.output_config.format.schema.required.includes('drinks'));
    assert.equal(sent.output_config.format.type, 'json_schema');
    assert.ok(sent.output_config.format.schema.properties.foods.items.properties.food.enum.includes('cha_lua'));
    await assert.rejects(m.readMeal([photo], 'user:1'), (e: unknown) => (e as { reason: string }).reason === 'no_claude');
  });

  it('reads a meal described in words: Claude for any dish, HomeHub’s own food words without it', async () => {
    let sent: any;
    const client = { messages: { async create(body: unknown) { sent = body; return answer({ ...shrimp, dish: 'Beef brisket noodle soup', foods: [{ food: 'meat', grams: 12 }, { food: 'rice', grams: 3 }], drinks: [] }); } } };
    const r = await m.readMealText('  beef brisket noodle soup,   half a bowl ', 'user:1', { client });
    assert.deepEqual(r.foods, [{ food: 'meat', grams: 12 }, { food: 'rice', grams: 3 }]);
    assert.deepEqual(sent.messages[0].content, [{ type: 'text', text: 'What I had: beef brisket noodle soup, half a bowl' }]);
    assert.match(sent.system, /^Someone describes/);
    assert.doesNotMatch(sent.system, /whole plate|photos don/);
    assert.deepEqual(m.mealFromWords('叉燒飯同菜心'), { dish: '叉燒飯同菜心', seen: '', foods: [{ food: 'meat', grams: 22 }, { food: 'rice', grams: 5 }], veg: 1, fruit: 0, drinks: [] });
    assert.deepEqual(m.mealFromWords('2 eggs and toast')?.foods, [{ food: 'egg', grams: 12 }]);
    assert.equal(m.mealFromWords('a burrito'), null, 'no food word: for Claude');
    await assert.rejects(m.readMealText('   ', 'user:1', { client }), /Say what you had/);
  });

  it('keeps known foods only, each once, with sensible amounts', () => {
    const r = m.readingFrom({
      is_food: true, dish: '  Fruit   bowl ', seen: 'Honeydew and pomegranate',
      foods: [{ food: 'fish', grams: 12.4 }, { food: 'fish', grams: 8 }, { food: 'pizza', grams: 10 }, { food: 'egg', grams: 0 }, { food: 'meat', grams: 900 }],
      veg_servings: -1, fruit_servings: 2.7,
      drinks: [{ drink: ' Milk   tea ', glasses: 1.2, sweet: true }, { drink: 'Water', glasses: 0, sweet: false }, { drink: '', glasses: 9, sweet: 'yes' }],
    });
    assert.equal(r.dish, 'Fruit bowl');
    assert.deepEqual(r.foods, [{ food: 'fish', grams: 20 }, { food: 'meat', grams: 200 }]);
    assert.equal(r.veg, 0);
    assert.equal(r.fruit, 2.5);
    assert.deepEqual(r.drinks, [{ drink: 'Milk tea', glasses: 1, sweet: true }, { drink: 'A drink', glasses: 4, sweet: false }]);
    assert.deepEqual(m.readingFrom({ is_food: true, dish: 'Fish', seen: '', foods: [], veg_servings: 0, fruit_servings: 0 }).drinks, []);
    assert.throws(() => m.readingFrom({ is_food: false }), (e: unknown) => (e as { reason: string }).reason === 'not_food');
  });

  it('one or two photos, and a few dozen an hour each', async () => {
    assert.throws(() => m.checkMealPhotos([]), /Add a photo of the meal/);
    assert.throws(() => m.checkMealPhotos([photo, photo, photo]), /at most 2/);
    assert.throws(() => m.checkMealPhotos([{ data: 'x', type: 'image/gif' }]), (e: unknown) => (e as { reason: string }).reason === 'bad_photo');
    assert.equal(m.checkMealPhotos([photo]).length, 1);
    const client = { messages: { async create() { return answer({ is_food: false, dish: '', seen: '', foods: [], veg_servings: 0, fruit_servings: 0 }); } } };
    for (let n = 0; n < m.MEAL_PHOTO_LIMITS.perHour; n++) await assert.rejects(m.readMeal([photo], 'user:9', { client }), (e: unknown) => (e as { reason: string }).reason === 'not_food');
    await assert.rejects(m.readMeal([photo], 'user:9', { client }), (e: unknown) => (e as { reason: string }).reason === 'too_many');
  });
});
