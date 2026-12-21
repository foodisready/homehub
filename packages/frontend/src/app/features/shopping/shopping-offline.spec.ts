import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, enqueue, pendingText, renumber, standInId, unreachable, type Op, type OfflineItem } from './shopping-offline.ts';

const item = (id: number, name: string, extra: Partial<OfflineItem> = {}): OfflineItem =>
  ({ id, name, ticked: false, tickedAt: null, tickedBy: null, addedBy: 'Mum', addedAt: '2026-12-19T10:00:00Z', ...extra });
const at = '2026-12-20T15:00:00Z';

describe('shopping with no signal', () => {
  it('merges changes to one item, the later value winning', () => {
    let q: Op[] = [];
    q = enqueue(q, { kind: 'patch', id: 1, change: { ticked: true }, at });
    q = enqueue(q, { kind: 'patch', id: 2, change: { ticked: true }, at });
    q = enqueue(q, { kind: 'patch', id: 1, change: { priceCents: 399, unit: 'lb' }, at: '2026-12-20T15:05:00Z' });
    q = enqueue(q, { kind: 'patch', id: 1, change: { ticked: false }, at: '2026-12-20T15:06:00Z' });
    assert.equal(q.length, 2);
    assert.deepEqual(q[0], { kind: 'patch', id: 1, change: { ticked: false, priceCents: 399, unit: 'lb' }, at: '2026-12-20T15:06:00Z' });
  });

  it('never sends an item added and removed here, and drops changes to one removed', () => {
    let q: Op[] = [];
    q = enqueue(q, { kind: 'add', id: -1, name: 'Milk', at });
    q = enqueue(q, { kind: 'add', id: -2, name: 'milk ', at });
    assert.equal(q.length, 1, 'the same name twice is one');
    q = enqueue(q, { kind: 'patch', id: -1, change: { ticked: true }, at });
    q = enqueue(q, { kind: 'delete', id: -1, at });
    assert.deepEqual(q, []);
    q = enqueue(q, { kind: 'patch', id: 5, change: { ticked: true }, at });
    q = enqueue(q, { kind: 'delete', id: 5, at });
    q = enqueue(q, { kind: 'patch', id: 5, change: { ticked: false }, at });
    assert.deepEqual(q, [{ kind: 'delete', id: 5, at }]);
  });

  it('shows the list with what was done here', () => {
    const items = [item(1, 'Eggs'), item(2, 'Rice'), item(3, 'Bok choy')];
    const q: Op[] = [
      { kind: 'patch', id: 1, change: { ticked: true, quantity: 2, priceCents: 499, unit: 'each' }, at },
      { kind: 'delete', id: 2, at },
      { kind: 'add', id: -1, name: 'Tofu', at },
      { kind: 'add', id: -2, name: 'bok choy', at },
      { kind: 'patch', id: -1, change: { ticked: true }, at },
    ];
    const out = applyOps(items, q, 'Dad');
    assert.deepEqual(out.map((i) => i.name), ['Eggs', 'Bok choy', 'Tofu'], 'Bok choy is already on it');
    assert.deepEqual({ ...out[0] }, { ...items[0], ticked: true, tickedAt: at, tickedBy: 'Dad', cartQuantity: 2, cartPriceCents: 499, cartUnit: 'each' });
    assert.equal(out[2].id, -1);
    assert.equal(out[2].addedBy, 'Dad');
    assert.equal(out[2].ticked, true);
    assert.equal(items[0].ticked, false, 'HomeHub’s list is left as it was');
  });

  it('moves queued changes to an added item’s own id, and picks stand-in ids', () => {
    const q: Op[] = [{ kind: 'patch', id: -1, change: { ticked: true }, at }, { kind: 'patch', id: 4, change: { ticked: true }, at }];
    assert.deepEqual(renumber(q, -1, 9).map((o) => o.id), [9, 4]);
    assert.equal(standInId([item(3, 'a')], []), -1);
    assert.equal(standInId([item(3, 'a'), item(-1, 'b')], [{ kind: 'add', id: -2, name: 'c', at }]), -3);
  });

  it('tells no signal from HomeHub saying no', () => {
    assert.equal(unreachable(0), true);
    assert.equal(unreachable(504), true);
    assert.equal(unreachable(400), false);
    assert.equal(unreachable(401), false);
    assert.equal(pendingText(1), '1 change to send');
    assert.equal(pendingText(3), '3 changes to send');
  });
});

describe('moving a thing with no signal', () => {
  it('shows it in its new part of the store at once, and sends it later', () => {
    const q = enqueue([], { kind: 'patch', id: 1, change: { aisle: 'meat' }, at });
    assert.equal((applyOps([item(1, 'Lap cheong', { aisle: 'other' } as never)], q, 'Me')[0] as unknown as { aisle: string }).aisle, 'meat');
  });
});
