/**
 * The grocery words: which part of the store, and splitting things dictated one after another. The app's Shopping
 * page has its own copy (packages/frontend/src/app/features/shopping/aisle-words.ts), kept the same as this file.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { guessAisle, splitRun } from './aisle-words';

describe('Grocery words', () => {
  it('splits things dictated with no commas, keeping two-word things together', () => {
    assert.deepEqual(splitRun('lime scallion garlic bell pepper tomato'), ['lime', 'scallion', 'garlic', 'bell pepper', 'tomato']);
    assert.deepEqual(splitRun('chicken thighs soy sauce eggs'), ['chicken thighs', 'soy sauce', 'eggs']);
    assert.deepEqual(splitRun('beef bone broth milk and olive oil'), ['beef bone broth', 'milk', 'olive oil']);
    assert.deepEqual(splitRun('paper towels dish soap bananas'), ['paper towels', 'dish soap', 'bananas']);
    assert.deepEqual(splitRun('green onion bok choy jasmine rice'), ['green onion', 'bok choy', 'jasmine rice']);
  });

  it('leaves one thing, and names it can’t read, as they are', () => {
    for (const one of ['pork belly', 'Kirkland olive oil', 'milk', 'rau răm ngò gai', '雞蛋 牛奶', 'something unusual']) assert.equal(splitRun(one), null, one);
    assert.equal(guessAisle('bell pepper'), 'produce');
    assert.equal(guessAisle('red peppers'), 'produce');
    assert.equal(guessAisle('black pepper'), 'pantry');
  });

  it('is the same file as the app’s copy', () => {
    const app = path.join(__dirname, '../../../frontend/src/app/features/shopping/aisle-words.ts');
    const own = path.join(__dirname, '../../src/family/aisle-words.ts');
    if (!fs.existsSync(app) || !fs.existsSync(own)) return;
    assert.equal(fs.readFileSync(app, 'utf8'), fs.readFileSync(own, 'utf8'), 'copy packages/backend/src/family/aisle-words.ts to the frontend');
  });
});
