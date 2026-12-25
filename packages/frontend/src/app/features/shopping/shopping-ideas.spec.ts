import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cheaperAt, cheaperText, monthSentence, holidays, holidayAhead, holidayWindow, holidayBuys, holidayText, type MonthFacts } from './shopping-ideas.ts';
import type { ShopItem } from './shopping-logic.ts';

const item = (id: number, name: string, last: [number, string, number?, 'each' | 'lb' | 'line'?], cheapest: [string, number] | null): ShopItem => ({
  id, name, ticked: false,
  last: { cents: last[0], store: last[1], lineCents: last[2] ?? last[0], per: last[3] ?? 'each', day: '2026-12-01' },
  book: { low: cheapest?.[1] ?? last[0], times: 3, usual: null, cheapest: cheapest ? { store: cheapest[0], cents: cheapest[1] } : null },
});

describe('cheaper at…', () => {
  it('finds the shop that would have saved the most on what’s still to get', () => {
    const c = cheaperAt([
      item(1, 'eggs', [499, 'Kroger'], ['H Mart', 349]),
      item(2, 'tofu', [299, 'Kroger', 598], ['H Mart', 199]),        // two of them: $2.00 saved
      item(3, 'milk', [389, 'Kroger'], ['Publix', 359]),
      item(4, 'rice', [1999, 'H Mart'], ['H Mart', 1799]),          // already bought there last time
    ]);
    assert.deepEqual(c, { store: 'H Mart', cents: 350, names: ['eggs', 'tofu'] });
    assert.equal(cheaperText(c!), 'About $4.00 less at H Mart, going by what you’ve paid: eggs, tofu.');
  });

  it('says nothing under $2, for what’s ticked, or without a cheaper shop; a receipt line counts as one', () => {
    assert.equal(cheaperAt([item(1, 'eggs', [499, 'Kroger'], ['H Mart', 399])]), null);
    assert.equal(cheaperAt([{ ...item(1, 'eggs', [999, 'Kroger'], ['H Mart', 399]), ticked: true }]), null);
    assert.equal(cheaperAt([item(1, 'pack', [999, 'Kroger', 999, 'line'], ['H Mart', 399])])?.cents, 600);
    assert.equal(cheaperAt([item(1, 'eggs', [499, 'Kroger'], null)]), null);
  });

  it('weighs a price per pound by last time’s weight', () => {
    const c = cheaperAt([item(1, 'pork', [399, 'Kroger', 798, 'lb'], ['Buford Highway', 299])]);
    assert.equal(c?.cents, 200);
  });
});

describe('the month in a sentence', () => {
  const s: MonthFacts = {
    month: '2026-11', totalCents: 41_200,
    months: [{ month: '2026-10', totalCents: 45_000, trips: 5 }, { month: '2026-11', totalCents: 41_200, trips: 7 }],
    byStore: [{ store: 'H Mart', cents: 21_000, trips: 3 }, { store: 'Kroger', cents: 20_200, trips: 3 }],
    trips: [{}, {}, {}, {}, {}, {}, { kind: 'dining' }],
    dining: { cents: 8_600, trips: 1 }, thrownOut: { cents: 0, items: 0 },
  };
  it('says a finished month: what, how it compares, where most, eating out, thrown out', () => {
    assert.equal(monthSentence(s, '2026-12', true),
      'November 2026: $412.00 on groceries in 6 trips, $38.00 less than October 2026. Most at H Mart ($210.00). $86.00 eating out. Nothing thrown out.');
    assert.equal(monthSentence(s, '2026-12', false),
      'November 2026: $412.00 on groceries in 6 trips, $38.00 less than October 2026. Most at H Mart ($210.00). $86.00 eating out.');
  });
  it('says online orders after eating out, and doesn’t count them as grocery trips (2026-12-24)', () => {
    const o = { ...s, trips: [...s.trips, { kind: 'online' as const }], online: [{ store: 'Amazon', cents: 5_999, orders: 2 }, { store: 'Temu', cents: 800, orders: 1 }] };
    assert.equal(monthSentence(o, '2026-12', false),
      'November 2026: $412.00 on groceries in 6 trips, $38.00 less than October 2026. Most at H Mart ($210.00). $86.00 eating out. $67.99 in online orders.');
  });
  it('about the same, more, and nothing to compare with', () => {
    assert.match(monthSentence({ ...s, totalCents: 44_000 }, '2026-12', false)!, /about the same as October 2026/);
    assert.match(monthSentence({ ...s, totalCents: 50_000 }, '2026-12', false)!, /\$50\.00 more than October 2026/);
    assert.match(monthSentence({ ...s, months: [] }, '2026-12', false)!, /^November 2026: \$412\.00 on groceries in 6 trips\. /);
  });
  it('isn’t said for this month, or one with no shopping', () => {
    assert.equal(monthSentence(s, '2026-11', true), null);
    assert.equal(monthSentence({ ...s, trips: [], totalCents: 0 }, '2026-12', true), null);
  });
});

describe('before the holidays', () => {
  it('knows the days', () => {
    assert.deepEqual(holidays(2026).map((h) => h.day), ['2026-02-17', '2026-11-26', '2026-12-25']);
    assert.equal(holidays(2027).find((h) => h.id === 'thanksgiving')!.day, '2027-11-25');
    assert.equal(holidays(2027).find((h) => h.id === 'lunar-new-year')!.day, '2027-02-06');
  });
  it('is said from 10 days ahead to the day before', () => {
    assert.equal(holidayAhead('2027-01-26'), null);
    assert.deepEqual(holidayAhead('2027-01-27'), { holiday: { id: 'lunar-new-year', day: '2027-02-06' }, inDays: 10, lastYear: { id: 'lunar-new-year', day: '2026-02-17' } });
    assert.equal(holidayAhead('2027-02-05')?.inDays, 1);
    assert.equal(holidayAhead('2027-02-06'), null);
    assert.equal(holidayAhead('2026-12-20')?.holiday.id, 'christmas');
    assert.equal(holidayAhead('2026-12-20')?.lastYear.day, '2025-12-25');
  });
  it('looks in the two weeks before last year’s, across a month’s end', () => {
    assert.deepEqual(holidayWindow({ id: 'lunar-new-year', day: '2026-02-17' }), { from: '2026-02-03', to: '2026-02-16', months: ['2026-02'] });
    assert.deepEqual(holidayWindow({ id: 'lunar-new-year', day: '2027-02-06' }).months, ['2027-01', '2027-02']);
  });
  it('offers what was bought for it and not otherwise, nor on the list, dearest first', () => {
    const h = { id: 'lunar-new-year' as const, day: '2026-02-17' };
    const trips = [
      { day: '2026-02-01', items: [{ name: 'Milk', priceCents: 389 }, { name: 'Eggs', priceCents: 499 }] },
      { day: '2026-02-10', items: [{ name: 'Milk', priceCents: 389 }, { name: 'Glutinous rice', priceCents: 699 }, { name: 'Mandarins', priceCents: 1299 }] },
      { day: '2026-02-14', items: [{ name: 'Dried shiitake', priceCents: 1599 }, { name: 'mandarins', priceCents: 1299 }, { name: 'Soy sauce', priceCents: 399 }] },
      { day: '2026-02-12', kind: 'dining' as const, items: [{ name: 'Roast duck', priceCents: 3000 }] },
      { day: '2026-02-24', items: [{ name: 'Eggs', priceCents: 499 }] },
    ];
    assert.deepEqual(holidayBuys(trips, h, ['soy sauce']), ['Mandarins', 'Dried shiitake', 'Glutinous rice']);
    assert.equal(holidayText('lunar-new-year', 6, ['Mandarins', 'Dried shiitake', 'Glutinous rice']),
      'Lunar New Year is in 6 days. Last year before it you bought Mandarins, Dried shiitake, Glutinous rice.');
    assert.equal(holidayText('thanksgiving', 1, ['Turkey']), 'Thanksgiving is tomorrow. Last year before it you bought Turkey.');
  });
});
