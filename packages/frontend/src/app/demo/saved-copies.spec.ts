import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readImport } from '../features/shopping/shopping-import.ts';
import { exportFile, stateFromPlan } from './demo-home.ts';
import { SHOPPING_VERSION } from './version.ts';

/**
 * HomeHub Shopping's promise from 1.0: a saved copy written by any version opens in every later one. saved-copies/
 * holds one file in each shape the copy has had; when the copy changes, add one, never change or remove one.
 */
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'saved-copies');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

describe('saved copies from every version open', () => {
  it('has the files', () => assert.ok(files.length >= 4));
  for (const f of files) {
    it(f, () => {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const plan = readImport(JSON.stringify(raw));
      assert.ok(typeof plan !== 'string', `${f}: ${plan}`);
      assert.equal(plan.items.length, raw.items.length, 'every item');
      assert.equal(plan.trips.length, raw.trips.length, 'every trip');
      const s = stateFromPlan(plan, new Date('2027-01-05T12:00:00'));
      assert.deepEqual(s.trips.map((t) => [t.day, t.store, t.totalCents, t.kind, t.items.length]), raw.trips.map((t: { day: string; store: string; totalCents: number; kind: string; items: unknown[] }) => [t.day, t.store, t.totalCents, t.kind, t.items.length]));
      for (const k of ['kitchen', 'products', 'aisles', 'aisleOrder', 'returnDays'] as const) if (raw[k]) assert.deepEqual(s[k], raw[k], k);
      // Saved again, it reads back the same.
      const again = readImport(JSON.stringify(exportFile(s)));
      assert.deepEqual(again, plan);
    });
  }
  it('a copy says which version wrote it', () => {
    assert.equal(exportFile({ nextId: 1, items: [], trips: [] }).app, `HomeHub Shopping ${SHOPPING_VERSION}`);
  });
});
