import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TIP_DAYS, pickTip, putAway, tipFacts, type TipFacts, type TipMemo } from './tryout-tips.ts';

const facts = (f: Partial<TipFacts> = {}): TipFacts => ({ ownTrips: 0, pricedTrips: 0, meals: 0, sameDay: false, freshRecent: false, listed: 0, visitDays: 1, used: {}, ...f });
const fresh: TipMemo = { done: [] };

describe('HomeHub Shopping tips', () => {
  it('says nothing before there is anything to suggest', () => {
    assert.equal(pickTip(facts(), fresh, '2026-12-28').tip, null);
  });

  it('suggests only what has not been used yet, in order', () => {
    const f = facts({ ownTrips: 1, freshRecent: true, used: { shop: 1 } });
    assert.equal(pickTip(f, fresh, '2026-12-28').tip, 'kitchen');
    assert.equal(pickTip({ ...f, used: { shop: 1, kitchen: 2 } }, fresh, '2026-12-28').tip, 'scan');
    assert.equal(pickTip({ ...f, used: { shop: 1, kitchen: 1, scan: 1 } }, fresh, '2026-12-28').tip, 'recipes');
  });

  it('keeps the same tip through the day, and starts at most one new tip a day', () => {
    const f = facts({ ownTrips: 1, freshRecent: true, used: { shop: 1 } });
    const a = pickTip(f, fresh, '2026-12-28');
    const again = pickTip(f, a.memo, '2026-12-28');
    assert.equal(again.tip, 'kitchen');
    assert.deepEqual(again.memo, a.memo, 'nothing new to keep');
    const gone = putAway(a.memo, 'kitchen');
    assert.equal(pickTip(f, gone, '2026-12-28').tip, null, 'the next waits for another day');
    assert.equal(pickTip(f, gone, '2026-12-29').tip, 'scan');
  });

  it('goes once what it is about has been used, and the next waits a day', () => {
    const f = facts({ ownTrips: 1, freshRecent: true, used: { shop: 1 } });
    const a = pickTip(f, fresh, '2026-12-28');
    const used = pickTip({ ...f, used: { shop: 1, kitchen: 1 } }, a.memo, '2026-12-28');
    assert.equal(used.tip, null);
    assert.ok(used.memo.done.includes('kitchen'));
  });

  it('puts a tip away after it has been seen on three days', () => {
    const f = facts({ ownTrips: 1, freshRecent: true, used: { shop: 1 } });
    let m = fresh;
    const days = ['2026-12-28', '2026-12-30', '2027-01-02'];
    for (const d of days) { const r = pickTip(f, m, d); assert.equal(r.tip, 'kitchen', d); m = r.memo; }
    assert.equal(TIP_DAYS, days.length);
    const r = pickTip(f, m, '2027-01-05');
    assert.equal(r.tip, 'scan', 'unanswered, it makes way');
    assert.ok(r.memo.done.includes('kitchen'));
  });

  it('suggests keeping meals out after two grocery trips, until one is kept', () => {
    const f = facts({ ownTrips: 2, used: { recipes: 1 } });
    assert.equal(pickTip(f, fresh, '2026-12-28').tip, 'dining');
    assert.equal(pickTip(facts({ ownTrips: 1, used: { recipes: 1 } }), fresh, '2026-12-28').tip, null, 'not after one');
    const a = pickTip(f, fresh, '2026-12-28');
    const kept = pickTip({ ...f, meals: 1 }, a.memo, '2026-12-28');
    assert.equal(kept.tip, null, 'a meal out kept: it goes');
    assert.ok(kept.memo.done.includes('dining'));
  });

  it('No more tips means none', () => {
    const f = facts({ ownTrips: 3, freshRecent: true, sameDay: true });
    assert.equal(pickTip(f, { done: [], off: true }, '2026-12-28').tip, null);
  });

  it('reads the facts from the trips: own grocery trips, priced, two on one day, fresh food lately', () => {
    const trip = (day: string, items: { name: string; priceCents: number | null; category: string | null }[], more: { sample?: boolean; kind?: string } = {}) =>
      ({ day, kind: more.kind ?? 'groceries', sample: more.sample, items });
    const f = tipFacts([
      trip('2026-12-01', [{ name: 'Salt', priceCents: 199, category: null }]),
      trip('2026-12-20', [{ name: 'Bananas', priceCents: null, category: null }]),
      trip('2026-12-20', [{ name: 'Soap', priceCents: null, category: null }]),
      trip('2026-12-21', [], { kind: 'dining' }),
      trip('2026-12-22', [{ name: 'Milk', priceCents: 399, category: 'dairy' }], { sample: true }),
    ], 4, 2, { shop: 1 }, '2026-12-28', (n) => (/banana/i.test(n) ? 'produce' : null));
    assert.equal(f.ownTrips, 3);
    assert.equal(f.pricedTrips, 1);
    assert.equal(f.sameDay, true);
    assert.equal(f.meals, 1, 'the dining trip, not the sample');
    assert.equal(f.freshRecent, true, 'bananas, by their name');
    assert.equal(tipFacts([trip('2026-12-01', [{ name: 'Bananas', priceCents: null, category: 'produce' }])], 0, 1, {}, '2026-12-28').freshRecent, false, 'four weeks ago');
  });
});
