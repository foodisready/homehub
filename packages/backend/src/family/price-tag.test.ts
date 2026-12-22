/**
 * A price from a photo in the shop: what Claude read, checked, against a temp SQLite DB with a stand-in Claude.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-price-tag-test-'));

let db: Database.Database;
let t: typeof import('./price-tag');

describe('Price tag photos', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    t = await import('./price-tag');
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('keeps a price per pound, a scale’s weight, and one of a deal', () => {
    assert.deepEqual(t.tagFrom({ is_price: true, price: 3.99, unit: 'lb', quantity: null }), { priceCents: 399, unit: 'lb', quantity: null, name: null });
    assert.deepEqual(t.tagFrom({ is_price: true, price: 3.99, unit: 'lb', quantity: 1.234 }), { priceCents: 399, unit: 'lb', quantity: 1.23, name: null });
    assert.deepEqual(t.tagFrom({ is_price: true, price: 2.5, unit: 'each', quantity: 2 }), { priceCents: 250, unit: 'each', quantity: null, name: null }, 'no weight for a count');
    assert.deepEqual(t.tagFrom({ is_price: true, price: 1.2, unit: 'g', quantity: null }), { priceCents: 120, unit: 'each', quantity: null, name: null });
    assert.deepEqual(t.tagFrom({ is_price: true, price: 0.69, unit: 'lb', quantity: null, name: '  Organic   bananas ' }), { priceCents: 69, unit: 'lb', quantity: null, name: 'Organic bananas' }, 'the name, tidied');
    assert.equal(t.tagFrom({ is_price: true, price: 1, unit: 'each', quantity: null, name: 'x'.repeat(80) }).name?.length, 60);
    assert.equal(t.tagFrom({ is_price: true, price: 1, unit: 'each', quantity: null, name: '  ' }).name, null);
    for (const bad of [{ is_price: false, price: 0, unit: 'each', quantity: null }, { is_price: true, price: 0, unit: 'each', quantity: null }, { is_price: true, price: 5000, unit: 'each', quantity: null }]) {
      assert.throws(() => t.tagFrom(bad), (e: unknown) => (e as { reason: string }).reason === 'not_receipt');
    }
  });

  it('asks Claude with the photo, and limits how often', async () => {
    const photo = { data: 'AAAA', type: 'image/jpeg' };
    let sent: any;
    const client = { messages: { async create(body: unknown) {
      sent = body;
      return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: '{"is_price":true,"price":1.99,"unit":"each","quantity":null,"name":"Greek yogurt"}' }] };
    } } };
    assert.deepEqual(await t.readPriceTag(photo, 'user:1', { client }), { priceCents: 199, unit: 'each', quantity: null, name: 'Greek yogurt' });
    assert.equal(sent.messages[0].content[0].source.data, 'AAAA');
    await assert.rejects(t.readPriceTag(photo, 'user:1'), (e: unknown) => (e as { reason: string }).reason === 'no_claude');
    for (let n = 1; n < t.PRICE_TAG_PER_HOUR; n++) await t.readPriceTag(photo, 'user:1', { client });
    await assert.rejects(t.readPriceTag(photo, 'user:1', { client }), (e: unknown) => (e as { reason: string }).reason === 'too_many');
  });
});
