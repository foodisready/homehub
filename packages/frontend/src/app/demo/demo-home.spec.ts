import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addItems, changeItem, emptyState, exportFile, lastPrice, removeItem, sampleState, saveTrip, spending, stateFromPlan, view, type DemoState } from './demo-home.ts';
import { readImport, type ImportPlan } from '../features/shopping/shopping-import.ts';
// The page itself uses the backend's family/aisle-words.ts; a stand-in here.
const guess = (n: string) => (/milk|egg/i.test(n) ? 'dairy' : null) as never;
const now = new Date('2026-12-20T15:00:00');

describe('the shopping try-out', () => {
  it('keeps a list, with the same name once', () => {
    let s: DemoState = emptyState();
    const r = addItems(s, ['Milk', 'eggs', ' milk '], now);
    assert.deepEqual([r.added, r.already], [['Milk', 'eggs'], ['Milk']]);
    s = r.state;
    s = changeItem(s, 1, { ticked: true, quantity: 2, priceCents: 389, unit: 'each' }, now);
    s = removeItem(s, 2);
    const v = view(s, guess);
    assert.deepEqual(v.items.map((i) => [i.name, i.ticked, i.aisle, i.cartPriceCents]), [['Milk', true, 'dairy', 389]]);
    assert.equal(v.receipts.canRead, false, 'no Claude in the try-out');
    assert.throws(() => changeItem(s, 99, { ticked: true }), /isn’t on the list/);
  });

  it('saves a trip from the cart, takes it off the list, and remembers the prices', () => {
    let s = addItems(emptyState(), ['Bananas', 'Eggs', 'Salt', 'Salmon'], now).state;
    s = changeItem(s, 1, { ticked: true, quantity: 2.5, priceCents: 69, unit: 'lb' }, now);
    s = changeItem(s, 2, { ticked: true, quantity: 2, priceCents: 449, unit: 'each' }, now);
    s = changeItem(s, 4, { ticked: true, priceCents: 1299, unit: 'lb' }, now);
    const r = saveTrip(s, { day: '2026-12-20', store: 'Fresh Foods', totalCents: 2370, source: 'typed', bought: [1, 2, 4] }, now);
    assert.deepEqual(r.state.items.map((i) => i.name), ['Salt']);
    assert.deepEqual(r.trip.items, [
      { name: 'Bananas', priceCents: 173, quantity: 2.5, category: null, unit: 'lb' },
      { name: 'Eggs', priceCents: 898, quantity: 2, category: null, unit: 'each' },
      { name: 'Salmon', priceCents: 1299, quantity: 1, category: null, unit: 'lb' },
    ]);
    assert.equal(lastPrice('salmon', r.state.trips)!.per, 'lb', 'a pound price left at 1 lb');
    const s2 = addItems(r.state, ['banana', 'eggs'], now).state;
    const v = view(s2, guess);
    assert.deepEqual(v.items.find((i) => i.name === 'banana')!.last, { cents: 69, per: 'lb', lineCents: 173, store: 'Fresh Foods', day: '2026-12-20', unit: 'lb' });
    assert.equal(v.items.find((i) => i.name === 'eggs')!.last!.per, 'each');
    assert.equal(v.estimate.cents, 173 + 898);
    assert.throws(() => saveTrip(s, { day: '2027-01-05', totalCents: 1 }, now), /future/);
  });

  it('adds up a month', () => {
    const s = sampleState(now);
    const sp = spending(s, '2026-12', guess);
    assert.equal(sp.trips.length, 2);
    assert.equal(sp.totalCents, s.trips.reduce((a, t) => a + t.totalCents, 0));
    assert.equal(sp.notItemizedCents, 0);
    assert.equal(sp.months.length, 6);
    assert.equal(sp.months[5].month, '2026-12');
    assert.equal(sp.byCategory[0].category, 'pantry');
  });

  it('starts a sample with last prices, and keeps its trips out of the file', () => {
    const s = sampleState(now);
    const v = view(s, guess);
    assert.equal(v.items.length, 11);
    assert.equal(v.items.find((i) => i.name === 'Bananas')!.last!.store, 'Fresh Foods', 'the newer trip');
    assert.equal(v.items.find((i) => i.name === 'Tomatoes')!.last, null);
    assert.equal(lastPrice('bok choy', s.trips)!.per, 'each');
    const f = exportFile(s, now);
    assert.equal(f.homehub, 'shopping-list');
    assert.equal(f.items.length, 11);
    assert.deepEqual(f.trips, []);
  });

  it('opens a saved copy as it was', () => {
    let s = addItems(emptyState(), ['Salmon', 'Rice', 'Eggs'], now).state;
    s = changeItem(s, 1, { ticked: true, priceCents: 1299, unit: 'lb', quantity: 1.4 }, now);
    s = changeItem(s, 3, { ticked: true, priceCents: 449 }, now);
    s = saveTrip(s, { day: '2026-12-18', store: 'Fresh Foods', totalCents: 449, source: 'typed', bought: [3] }, now).state;
    const back = stateFromPlan(readImport(JSON.stringify(exportFile(s, now))) as ImportPlan, now);
    assert.deepEqual(back.items.map((i) => [i.name, i.ticked, i.cartPriceCents, i.cartUnit, i.cartQuantity]), [['Salmon', true, 1299, 'lb', 1.4], ['Rice', false, null, null, null]]);
    assert.deepEqual(back.trips.map((t) => [t.day, t.store, t.totalCents, t.items.length]), [['2026-12-18', 'Fresh Foods', 449, 1]]);
    assert.equal(back.nextId, 4);
    assert.equal(lastPrice('eggs', back.trips)!.cents, 449);
  });
});
