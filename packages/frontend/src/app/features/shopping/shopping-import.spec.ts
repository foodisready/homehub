import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cartChange, importText, readImport, type ImportPlan } from './shopping-import.ts';
import { addItems, changeItem, emptyState, exportFile, saveTrip } from '../../demo/demo-home.ts';

describe('import a saved list', () => {
  it('reads what the try-out saves', () => {
    let s = addItems(emptyState(), ['Salmon', 'Rice', 'Eggs']).state;
    s = changeItem(s, 1, { ticked: true, priceCents: 1299, unit: 'lb', quantity: 1.4 });
    s = changeItem(s, 3, { ticked: true, priceCents: 449 });
    s = saveTrip(s, { day: '2026-12-18', store: 'Fresh Foods', totalCents: 449, source: 'typed', bought: [3] }).state;
    const p = readImport(JSON.stringify(exportFile(s))) as ImportPlan;
    assert.deepEqual(p.items, [
      { name: 'Salmon', ticked: true, quantity: 1.4, priceCents: 1299, unit: 'lb' },
      { name: 'Rice', ticked: false, quantity: null, priceCents: null, unit: null },
    ]);
    assert.deepEqual(p.trips, [{ day: '2026-12-18', store: 'Fresh Foods', totalCents: 449, taxCents: null, kind: 'groceries', tipCents: null,
      items: [{ name: 'Eggs', priceCents: 449, quantity: null, category: null, unit: null }] }]);
    assert.deepEqual(cartChange(p.items[0]), { ticked: true, quantity: 1.4, priceCents: 1299, unit: 'lb' });
    assert.equal(cartChange(p.items[1]), null);
    assert.equal(importText(p), '2 items and 1 trip');
  });

  it('says so when a file isn’t one, and drops what doesn’t make sense', () => {
    assert.match(readImport('not json') as string, /isn’t a saved shopping list/);
    assert.match(readImport('{"homehub":"something-else","version":1}') as string, /isn’t a saved/);
    assert.match(readImport('{"homehub":"shopping-list","version":1,"items":[],"trips":[]}') as string, /nothing in that file/);
    const p = readImport(JSON.stringify({ homehub: 'shopping-list', version: 1,
      items: [{ name: '  ' }, { name: 'Tea', cartQuantity: 500, cartPriceCents: -3, cartUnit: 'g' }],
      trips: [{ day: 'yesterday', totalCents: 5 }, { day: '2026-12-01', totalCents: 1.5 }] })) as ImportPlan;
    assert.deepEqual(p, { items: [{ name: 'Tea', ticked: false, quantity: null, priceCents: null, unit: null }], trips: [] });
  });
});
