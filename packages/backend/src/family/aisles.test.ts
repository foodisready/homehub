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
    assert.deepEqual(a.shopInfo('Gift card'), { aisle: 'other', lastCents: null, last: null, book: null });
    const day = new Date().toISOString().slice(0, 10);
    s.saveTrip({ day, store: 'H Mart', totalCents: 499, source: 'typed', items: [{ name: 'Gift card', priceCents: 499, quantity: 1, category: 'snacks' }] }, 'user:1');
    assert.deepEqual(a.shopInfo('gift card'), { aisle: 'snacks', lastCents: 499, last: { cents: 499, per: 'line', lineCents: 499, store: 'H Mart', day, unit: null },
      book: { low: 499, times: 1, usual: null, cheapest: null } });
  });

  it('says a weighed price by the pound, and several of one by each', () => {
    const day = new Date().toISOString().slice(0, 10);
    s.saveTrip({ day, store: 'H Mart', totalCents: 1200, source: 'typed', items: [
      { name: 'Beef shank', priceCents: 1047, quantity: 3, unit: 'lb', category: 'meat' },
      { name: 'Scallion', priceCents: 198, quantity: 2, unit: 'each', category: 'produce' },
    ] }, 'user:1');
    assert.deepEqual(a.shopInfo('beef shank').last, { cents: 349, per: 'lb', lineCents: 1047, store: 'H Mart', day, unit: 'lb' });
    assert.deepEqual(a.shopInfo('scallion').last, { cents: 99, per: 'each', lineCents: 198, store: 'H Mart', day, unit: 'each' });
  });

  it('keeps a deal’s price to a hundredth of a cent, so 3 for $2 comes to $2.00', () => {
    db.exec('DELETE FROM shopping_items');
    s.addItems(['Scallion'], 'user:1');
    const [sc] = s.listItems();
    s.setCart(sc.id, { quantity: 3, priceCents: 66.666666, unit: 'each' });
    assert.equal(s.listItems()[0].cartPriceCents, 66.67);
    const t = s.saveTrip({ day: new Date().toISOString().slice(0, 10), store: 'H Mart', totalCents: 200, source: 'typed', bought: [sc.id] } as never, 'user:1');
    assert.deepEqual(t.items.map((i) => [i.name, i.priceCents, i.quantity, i.unit ?? null]), [['Scallion', 200, 3, 'each']]);
  });

  it('keeps a thing where it was moved, and the store’s own order', () => {
    db.exec('DELETE FROM shopping_items');
    s.addItems(['Lap cheong'], 'user:1');
    assert.equal(a.shopInfo('Lap cheong').aisle, 'other');
    a.setAisle('lap cheong', 'meat');
    assert.equal(a.shopInfo('Lap Cheong').aisle, 'meat', 'by its name, on every list');
    assert.throws(() => a.setAisle('lap cheong', 'garden'), /isn’t known/);
    assert.equal(a.aisleOrder(), null);
    const order = ['dairy', 'produce', 'bakery', 'meat', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];
    assert.deepEqual(a.setAisleOrder(order), order);
    assert.deepEqual(a.aisleOrder(), order);
    assert.throws(() => a.setAisleOrder(['dairy']), /each part of the store once/);
    assert.equal(a.setAisleOrder(null), null);
    assert.equal(a.aisleOrder(), null);
  });

  it('keeps a price book: the lowest paid, the usual range, and the cheapest shop', () => {
    const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    for (const [n, store, cents] of [[40, 'H Mart', 399], [30, '99 Ranch', 329], [20, 'H Mart', 419], [10, '99 Ranch', 339]] as const) {
      s.saveTrip({ day: ago(n), store, totalCents: cents, source: 'typed', items: [{ name: 'Oyster sauce', priceCents: cents, quantity: 1, category: 'pantry' }] }, 'user:1');
    }
    assert.deepEqual(a.shopInfo('oyster sauce').book, { low: 329, times: 4, usual: { low: 337, high: 404 }, cheapest: { store: '99 Ranch', cents: 334 } });
  });

  it('keeps what was typed in the shop, and a trip without a receipt saves it as the prices', () => {
    db.exec('DELETE FROM shopping_items');
    s.addItems(['Bok choy', 'Pork belly', 'Tofu', 'Shrimp', 'Salmon'], 'user:1');
    const [bok, pork, tofu, shrimp, salmon] = s.listItems();
    s.setCart(bok.id, { quantity: 2, priceCents: 129 });
    s.setCart(pork.id, { quantity: 1.5, priceCents: 499, unit: 'lb' });
    assert.throws(() => s.setCart(tofu.id, { quantity: 0 }), /0\.1 to 99/);
    assert.throws(() => s.setCart(tofu.id, { unit: 'g' }), /each, lb, oz or kg/);
    s.setCart(shrimp.id, { quantity: 0.8, priceCents: 1500, unit: 'kg' });
    s.setCart(salmon.id, { priceCents: 1299, unit: 'lb' });
    assert.throws(() => s.setCart(salmon.id, { priceCents: -1 }), /0 to \$1,000/);
    assert.deepEqual(s.listItems().map((i) => [i.cartQuantity, i.cartPriceCents, i.cartUnit]), [[2, 129, null], [1.5, 499, 'lb'], [null, null, null], [0.8, 1500, 'kg'], [null, 1299, 'lb']]);
    const t = s.saveTrip({ day: new Date().toISOString().slice(0, 10), store: 'H Mart', totalCents: 3506, source: 'typed', bought: [bok.id, pork.id, tofu.id, shrimp.id, salmon.id] } as never, 'user:1');
    assert.deepEqual(t.items.map((i) => [i.name, i.priceCents, i.quantity, i.unit ?? null]), [['Bok choy', 258, 2, 'each'], ['Pork belly', 749, 1.5, 'lb'], ['Tofu', null, null, null], ['Shrimp', 1200, 0.8, 'kg'], ['Salmon', 1299, 1, 'lb']]);
    assert.equal(a.shopInfo('salmon').last?.per, 'lb', 'a pound price left at 1 lb is learned by the pound');
    assert.equal(a.shopInfo('shrimp').last?.per, 'lb', 'a kilogram price is learned by the pound');
    assert.equal(a.shopInfo('shrimp').last?.unit, 'kg', 'and the cart starts in kilograms');
    assert.equal(s.listItems().length, 0);
  });
});
