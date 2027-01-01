import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, exportFile, stateFromPlan, type DemoState, type DemoTrip } from './demo-home.ts';
import { kitchenView, markKey, marksOf, setMarks, thrownOutIn } from './demo-kitchen.ts';
import { readImport, type ImportPlan } from '../features/shopping/shopping-import.ts';
import type { Category } from '../features/shopping/shopping-logic.ts';

const guess = (n: string) => (/milk|egg/i.test(n) ? 'dairy' : null) as Category | null;
const trip = (id: number, day: string, lines: [string, number, Category | null][], kind: DemoTrip['kind'] = 'groceries'): DemoTrip => ({
  id, day, store: 'Corner Market', totalCents: lines.reduce((a, l) => a + l[1], 0), taxCents: null, source: 'typed', kind, tipCents: null,
  items: lines.map(([name, priceCents, category]) => ({ name, priceCents, quantity: null, category, unit: null })),
});
const state = (trips: DemoTrip[]): DemoState => ({ ...emptyState(), nextId: 50, trips });
const TODAY = '2026-12-26';

describe('HomeHub Shopping’s Kitchen tab', () => {
  it('shows fresh food from the last two weeks, newest first, and leaves out the pantry and household', () => {
    const s = state([
      trip(1, '2026-12-05', [['Bananas', 150, 'produce']]),
      trip(2, '2026-12-20', [['Bok choy', 398, 'produce'], ['Rice', 1899, 'pantry'], ['Paper towels', 899, 'household'], ['Milk', 389, null]]),
      trip(3, '2026-12-24', [['Salmon', 1299, 'meat']]),
      trip(4, '2026-12-23', [['Pho', 2400, null]], 'dining'),
    ]);
    const v = kitchenView(s, TODAY, guess);
    assert.deepEqual(v.kitchen.map((k) => k.name), ['Salmon', 'Bok choy', 'Milk']);
    assert.deepEqual(v.freezer, []);
  });

  it('puts the same thing bought twice in one row, dated by the latest trip', () => {
    const s = state([trip(1, '2026-12-18', [['Eggs', 399, 'dairy']]), trip(2, '2026-12-22', [['eggs', 449, 'dairy']])]);
    const [row] = kitchenView(s, TODAY, guess).kitchen;
    assert.equal(row.count, 2);
    assert.equal(row.day, '2026-12-22');
    assert.equal(row.keys.length, 2);
  });

  it('takes used and thrown-out things away, and moves frozen ones to the freezer and back out', () => {
    let s = state([trip(1, '2026-12-20', [['Chicken thighs', 1196, 'meat'], ['Spinach', 299, 'produce'], ['Milk', 389, 'dairy']])]);
    s = setMarks(s, [{ key: markKey('2026-12-20', 'Chicken thighs'), done: 'frozen' }, { key: markKey('2026-12-20', 'Spinach'), done: 'wasted' }], '2026-12-21');
    let v = kitchenView(s, TODAY, guess);
    assert.deepEqual(v.kitchen.map((k) => k.name), ['Milk']);
    assert.deepEqual(v.freezer.map((k) => [k.name, k.day]), [['Chicken thighs', '2026-12-21']]);
    s = setMarks(s, [{ key: markKey('2026-12-20', 'Chicken thighs'), done: 'out' }], TODAY);
    v = kitchenView(s, TODAY, guess);
    assert.deepEqual(v.kitchen.map((k) => [k.name, k.thawed]), [['Chicken thighs', true], ['Milk', false]]);
    // Out of the freezer, it shows for a few days only.
    assert.deepEqual(kitchenView(s, '2027-01-05', guess).kitchen, []);
  });

  it('keeps frozen food in the freezer long after two weeks, and frozen-aisle things start there', () => {
    let s = state([trip(1, '2026-10-01', [['Pork belly', 899, 'meat'], ['Frozen dumplings', 699, 'frozen']])]);
    s = setMarks(s, [{ key: markKey('2026-10-01', 'Pork belly'), done: 'frozen' }], '2026-10-02');
    assert.deepEqual(kitchenView(s, TODAY, guess).freezer.map((k) => k.name), ['Pork belly', 'Frozen dumplings']);
  });

  it('undoes a mark exactly, its day included', () => {
    const key = markKey('2026-12-20', 'Chicken thighs');
    let s = setMarks(state([trip(1, '2026-12-20', [['Chicken thighs', 1196, 'meat']])]), [{ key, done: 'frozen' }], '2026-12-21');
    const before = marksOf(s, [key]);
    s = setMarks(s, [{ key, done: 'used' }], TODAY);
    s = setMarks(s, before, TODAY);
    assert.deepEqual(s.kitchen, [{ key, done: 'frozen', at: '2026-12-21' }]);
    assert.deepEqual(marksOf(s, ['2026-12-20|nothing']), [{ key: '2026-12-20|nothing', done: null }]);
  });

  it('adds up what was thrown out in a month, and says nothing when the tab was never used', () => {
    const s0 = state([trip(1, '2026-12-20', [['Spinach', 299, 'produce'], ['Milk', 389, 'dairy']])]);
    assert.equal(thrownOutIn(s0, '2026-12'), null);
    const s = setMarks(s0, [{ key: markKey('2026-12-20', 'Spinach'), done: 'wasted' }, { key: markKey('2026-12-20', 'Milk'), done: 'used' }], TODAY);
    assert.deepEqual(thrownOutIn(s, '2026-12'), { cents: 299, items: 1 });
    assert.deepEqual(thrownOutIn(s, '2026-11'), { cents: 0, items: 0 });
  });

  it('ignores marks it can’t use, and drops marks for trips that are gone', () => {
    const s = setMarks(state([trip(1, '2026-12-20', [['Milk', 389, 'dairy']])]), [
      { key: 'no-bar', done: 'used' }, { key: markKey('2026-12-20', 'Milk'), done: 'eaten' as never }, { key: markKey('2025-01-01', 'Milk'), done: 'used' },
    ], TODAY);
    assert.deepEqual(s.kitchen, []);
  });

  it('keeps its marks in Save a copy, and a copy without them opens as before', () => {
    let s = state([trip(1, '2026-12-20', [['Spinach', 299, 'produce'], ['Milk', 389, 'dairy']])]);
    s = setMarks(s, [{ key: markKey('2026-12-20', 'Spinach'), done: 'wasted' }], TODAY);
    const now = new Date(`${TODAY}T15:00:00`);
    const plan = readImport(JSON.stringify(exportFile(s, now))) as ImportPlan;
    const back = stateFromPlan(plan, now);
    assert.deepEqual(kitchenView(back, TODAY, guess).kitchen.map((k) => k.name), ['Milk']);
    // An older file, or HomeHub's import: no kitchen, and the plan is the same shape as ever.
    const plain = readImport(JSON.stringify(exportFile(state(s.trips), now))) as ImportPlan;
    assert.equal('kitchen' in plain, false);
    assert.equal(stateFromPlan(plain, now).kitchen, undefined);
  });

  it('keeps running low’s choices, moved things and the store’s order in Save a copy too', () => {
    const now = new Date(`${TODAY}T15:00:00`);
    const order = ['pantry', 'produce', 'bakery', 'meat', 'dairy', 'frozen', 'snacks', 'household', 'personal', 'other'] as Category[];
    const s: DemoState = { ...state([trip(1, '2026-12-20', [['Milk', 389, 'dairy']])]),
      products: { milk: { remind: 'never' }, egg: { snoozeUntil: '2027-01-02' } }, aisles: { 'oat milk': 'dairy' }, aisleOrder: order };
    const plan = readImport(JSON.stringify(exportFile(s, now))) as ImportPlan;
    const back = stateFromPlan(plan, now);
    assert.deepEqual([back.products, back.aisles, back.aisleOrder], [s.products, s.aisles, order]);
    // What it can’t use is left out: a made-up choice, an unknown part, an order missing a part.
    const odd = readImport(JSON.stringify({ ...exportFile(s, now), products: { milk: { remind: 'maybe' } }, aisles: { tea: 'garage' }, aisleOrder: order.slice(1) })) as ImportPlan;
    assert.deepEqual(['products' in odd, 'aisles' in odd, 'aisleOrder' in odd], [false, false, false]);
  });
});

describe('HomeHub Shopping’s Kitchen: use these first, by age only', () => {
  it('meat and fish from 3 days ago, anything else fresh from 6, out of the freezer from 2; the oldest trip of a thing decides', () => {
    const s = state([
      trip(1, '2026-12-23', [['Chicken thighs', 1196, 'meat'], ['Bok choy', 398, 'produce']]),
      trip(2, '2026-12-24', [['Salmon', 1299, 'meat']]),
      trip(3, '2026-12-20', [['Milk', 389, 'dairy']]),
      trip(4, '2026-12-25', [['Milk', 399, 'dairy']]),
      trip(5, '2026-12-01', [['Shrimp', 899, 'frozen']]),
    ]);
    const first = (v: ReturnType<typeof kitchenView>) => v.kitchen.filter((k) => k.first).map((k) => k.name).sort();
    assert.deepEqual(first(kitchenView(s, TODAY, guess)), ['Chicken thighs', 'Milk']);
    const out = setMarks(s, [{ key: markKey('2026-12-01', 'Shrimp'), done: 'out' }], '2026-12-24');
    assert.deepEqual(first(kitchenView(out, TODAY, guess)), ['Chicken thighs', 'Milk', 'Shrimp']);
    assert.deepEqual(first(kitchenView(out, '2026-12-24', guess)), []);
  });
});
