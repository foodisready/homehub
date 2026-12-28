import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setAisleOrder, addItems, changeItem, emptyState, exportFile, importOrders, lastPrice, productId, productSheet, rhythmOf, setRemind, snooze, removeItem, sampleState, saveTrip, spending, stateFromPlan, view, type DemoState } from './demo-home.ts';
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

  it('keeps the Kitchen marks, running low’s choices and moved aisles when a trip is saved', () => {
    const s: DemoState = { ...addItems(emptyState(), ['Milk'], now).state,
      products: { milk: { remind: 'never' } }, aisles: { milk: 'dairy' }, aisleOrder: ['dairy', 'produce'],
      kitchen: [{ key: '2026-12-18|milk', done: 'used', at: '2026-12-19' }] };
    const r = saveTrip(s, { day: '2026-12-20', store: 'Kroger', totalCents: 399, source: 'typed', bought: [1] }, now);
    assert.deepEqual(r.state.products, s.products);
    assert.deepEqual(r.state.aisles, s.aisles);
    assert.deepEqual(r.state.aisleOrder, s.aisleOrder);
    assert.deepEqual(r.state.kitchen, s.kitchen);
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
    assert.equal(sp.totalCents, s.trips.filter((t) => t.day.startsWith('2026-12')).reduce((a, t) => a + t.totalCents, 0));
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

describe('Amazon orders in the try-out (2026-12-24)', () => {
  it('brings them in once each, by shop and apart from groceries, and keeps them in the saved file', () => {
    const orders = [
      { orderRef: '111-1', day: '2026-12-05', store: 'Amazon', totalCents: 2599, kind: 'online', items: [{ name: 'USB-C charger', priceCents: 2599, quantity: 1, category: null }] },
      { orderRef: '111-2', day: '2026-12-08', store: 'Amazon', totalCents: 1200, kind: 'groceries', items: [{ name: 'Almonds', priceCents: 1200, quantity: 1, category: 'snacks' }] },
    ];
    const r = importOrders(emptyState(), orders, now);
    assert.deepEqual([r.added, r.already], [2, 0]);
    const again = importOrders(r.state, orders, now);
    assert.deepEqual([again.added, again.already], [0, 2]);
    const sp = spending(again.state, '2026-12', guess);
    assert.equal(sp.totalCents, 1200);
    assert.deepEqual(sp.online, [{ store: 'Amazon', cents: 2599, orders: 1 }]);
    assert.equal(sp.months.at(-1)!.onlineCents, 2599);
    const file = exportFile(again.state, now);
    assert.deepEqual(file.trips.map((t) => [t.kind, t.orderRef]), [['online', '111-1'], ['groceries', '111-2']]);
    const plan = readImport(JSON.stringify(file)) as ImportPlan;
    assert.deepEqual(plan.trips.map((t) => [t.kind, t.orderRef]), [['online', '111-1'], ['groceries', '111-2']], 'HomeHub’s Import keeps them as orders');
    assert.throws(() => importOrders(emptyState(), [{ ...orders[0], orderRef: '' }], now), /order number/);
  });
});

describe('the try-out’s price book and running low', () => {
  it('says the usual price and the cheapest shop, and what’s running low', () => {
    const s = sampleState(now);
    const v = view(s, guess, now);
    const eggs = v.items.find((i) => i.name === 'Eggs')!;
    assert.deepEqual(eggs.book, { low: 399, times: 3, usual: { low: 424, high: 464 }, cheapest: { store: 'Fresh Foods', cents: 399 } });
    assert.equal(v.items.find((i) => i.name === 'Bananas')!.book!.usual !== null, true, 'by the pound, four times');
    assert.deepEqual(v.due.map((d) => [d.name, d.every, d.since]), [['Greek yogurt', 7, 13]]);
    const id = v.due[0].productId;
    assert.equal(id, productId('greek yogurts'), 'the same number from the same name');
    const sheet = productSheet(s, id, guess, '2026-12-20');
    assert.deepEqual([sheet.history.trips, sheet.prices!.stores.map((x) => x.store), sheet.rhythm], [3, ['Fresh Foods', 'Corner Market'], { every: 7, since: 13, steady: true }]);
    assert.deepEqual(view(snooze(s, id, '2026-12-20'), guess, now).due, [], 'Not yet');
    const never = setRemind(s, id, 'never');
    assert.deepEqual(view(never, guess, now).due, [], 'Don’t suggest');
    assert.equal(productSheet(never, id, guess, '2026-12-20').product.remind, 'never');
    assert.equal(view(setRemind(never, id, 'yes'), guess, now).due.length, 1);
    assert.equal(view(addItems(s, ['greek yogurt'], now).state, guess, now).due.length, 0, 'not while it’s on the list');
    assert.equal(spending(s, '2026-11', guess).trips[0].items[0].productId, productId(spending(s, '2026-11', guess).trips[0].items[0].name));
  });

  it('works out a rhythm only when it’s steady', () => {
    assert.deepEqual(rhythmOf(['2026-12-01', '2026-12-08', '2026-12-15'], '2026-12-20'), { every: 7, since: 5, steady: true, ratio: 5 / 7 });
    assert.equal(rhythmOf(['2026-12-01', '2026-12-08'], '2026-12-20'), null);
    assert.equal(rhythmOf(['2026-09-01', '2026-12-01', '2026-12-03', '2026-12-05'], '2026-12-20')!.steady, false);
  });
});

describe('moving things, and the store’s order, in the try-out', () => {
  it('keeps a thing where it was moved, by name, and the visitor’s order', () => {
    let s = addItems(emptyState(), ['Lap cheong', 'Milk'], now).state;
    assert.equal(view(s, guess, now).items[0].aisle, 'other');
    s = changeItem(s, 1, { aisle: 'meat' }, now);
    assert.equal(view(s, guess, now).items[0].aisle, 'meat');
    assert.throws(() => changeItem(s, 1, { aisle: 'garden' as never }, now), /isn’t known/);
    s = changeItem(s, 1, { ticked: true, priceCents: 899 }, now);
    s = saveTrip(s, { day: '2026-12-20', totalCents: 899, bought: [1] }, now).state;
    assert.equal(s.trips[0].items[0].category, 'meat', 'the trip files it there too');
    s = addItems(s, ['lap cheong'], now).state;
    assert.equal(view(s, guess, now).items.find((i) => i.name === 'lap cheong')!.aisle, 'meat', 'on the next list');
    const order = ['dairy', 'produce', 'bakery', 'meat', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];
    assert.deepEqual(view(setAisleOrder(s, order), guess, now).aisleOrder, order);
    assert.throws(() => setAisleOrder(s, ['dairy']), /each part/);
    assert.equal(view(setAisleOrder(s, null), guess, now).aisleOrder, null);
  });
});
