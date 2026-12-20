/**
 * Shop mode's aisles, against a temp SQLite DB: a guess from the name in each language, and what a receipt taught
 * winning over the guess, with the last price.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-aisles-test-'));

let db: Database.Database;
let a: typeof import('./aisles');
let s: typeof import('./shopping');

describe('Shop mode aisles', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    a = await import('./aisles');
    s = await import('./shopping');
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('guesses the part of the store from the name, in four languages', () => {
    const cases: [string, string | null][] = [
      ['Cilantro', 'produce'], ['Scallion', 'produce'], ['Rau răm', 'produce'], ['giá', 'produce'], ['菜心', 'produce'], ['牛油果', 'produce'],
      ['Beef bone', 'meat'], ['beef flank', 'meat'], ['cá hồi', 'meat'], ['豬肉', 'meat'],
      ['eggs', 'dairy'], ['雞蛋', 'dairy'], ['牛奶', 'dairy'], ['豆腐', 'dairy'],
      ['Coffee', 'pantry'], ['avocado oil', 'pantry'], ['Rice noodle', 'pantry'], ['nước mắm', 'pantry'], ['豉油', 'pantry'], ['beef bone broth', 'pantry'], ['peanut butter', 'pantry'],
      ['bánh mì', 'bakery'], ['frozen dumplings', 'frozen'],
      ['Paper plates', 'household'], ['Dishwashing soap', 'household'], ['toothpaste', 'personal'],
      ['White elephant gift', null],
    ];
    for (const [name, want] of cases) assert.equal(a.guessAisle(name), want, name);
    assert.equal(a.guessAisle('steakhouse gift card'), null, 'whole words only');
  });

  it('goes by what a receipt taught, with the last price', () => {
    assert.deepEqual(a.shopInfo('Gift card'), { aisle: 'other', lastCents: null });
    s.saveTrip({ day: '2026-12-10', store: 'H Mart', totalCents: 499, source: 'typed', items: [{ name: 'Gift card', priceCents: 499, quantity: 1, category: 'snacks' }] }, 'user:1');
    assert.deepEqual(a.shopInfo('gift card'), { aisle: 'snacks', lastCents: 499 });
  });
});
