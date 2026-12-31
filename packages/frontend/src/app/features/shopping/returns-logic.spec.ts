import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countsForReturn, returnIcs, returnSoonText, returnsView, untilText, type ReturnTrip } from './returns-logic.ts';
import { emptyState, markReturn, saveTrip, setReturnDays, spending, exportFile, stateFromPlan } from '../../demo/demo-home.ts';
import { readImport } from './shopping-import.ts';

const none = () => null;
const trip = (id: number, day: string, store: string | null, items: ReturnTrip['items'], kind: ReturnTrip['kind'] = 'groceries'): ReturnTrip => ({ id, day, store, kind, items });
const line = (name: string, priceCents: number | null, category: ReturnTrip['items'][number]['category']) => ({ name, priceCents, category });

describe('can still return: which lines count', () => {
  it('household, personal care and other at $15 or more; any line of an online order; never food or a meal out', () => {
    assert.equal(countsForReturn('groceries', 'household', 3499), true);
    assert.equal(countsForReturn('groceries', 'personal', 1500), true);
    assert.equal(countsForReturn('groceries', null, 2000), true, 'unknown counts as other');
    assert.equal(countsForReturn('groceries', 'household', 1499), false);
    assert.equal(countsForReturn('groceries', 'meat', 4000), false);
    assert.equal(countsForReturn('online', 'pantry', 799), true);
    assert.equal(countsForReturn('dining', 'other', 9000), false);
    assert.equal(countsForReturn('online', null, null), false);
  });
});

describe('can still return: the view', () => {
  const trips = [
    trip(1, '2026-12-20', 'Target', [line('Lamp', 3499, 'household'), line('Milk', 389, 'dairy')]),
    trip(2, '2026-12-28', 'Amazon', [line('Phone case', 1299, null)], 'online'),
    trip(3, '2026-12-30', 'Costco', [line('Vacuum', 19999, 'household')]),
  ];
  it('asks about the newest shop not yet answered; Amazon starts at 30 days', () => {
    const v = returnsView(trips, {}, '2026-12-31', none);
    assert.equal(v.ask, 'Costco');
    assert.deepEqual(v.items.map((l) => [l.name, l.until, l.daysLeft]), [['Phone case', '2027-01-27', 27]]);
  });
  it('lists what can still go back, most urgent first, and stops after the last day', () => {
    const v = returnsView(trips, { target: 14, costco: 90 }, '2026-12-31', none);
    assert.equal(v.ask, null);
    assert.deepEqual(v.items.map((l) => [l.name, l.daysLeft]), [['Lamp', 3], ['Phone case', 27], ['Vacuum', 89]]);
    assert.deepEqual(returnsView(trips, { target: 14, costco: 90 }, '2027-01-04', none).items.map((l) => l.name), ['Phone case', 'Vacuum']);
    assert.deepEqual(v.windows, [{ store: 'Amazon', days: 30 }, { store: 'Costco', days: 90 }, { store: 'Target', days: 14 }]);
  });
  it('leaves out shops not tracked, lines already returned or kept, and trips more than 90 days old for the question', () => {
    const marked = [trip(1, '2026-12-20', 'Target', [{ ...line('Lamp', 3499, 'household'), ret: 'kept' as const }])];
    assert.deepEqual(returnsView(marked, { target: 30 }, '2026-12-31', none).items, []);
    assert.deepEqual(returnsView(trips, { target: 0, costco: 0, amazon: 0 }, '2026-12-31', none).items, []);
    assert.equal(returnsView([trip(1, '2026-08-01', 'Target', [line('Lamp', 3499, 'household')])], {}, '2026-12-31', none).ask, null);
  });
  it('says the last day as people do', () => {
    assert.equal(untilText({ until: '2027-01-01', daysLeft: 1 }), 'until tomorrow');
    assert.equal(untilText({ until: '2026-12-31', daysLeft: 0 }), 'today is the last day');
    assert.equal(untilText({ until: '2027-01-29', daysLeft: 29 }), 'until Fri, Jan 29');
    const v = returnsView(trips, { target: 12, costco: 90 }, '2026-12-31', none);
    assert.equal(returnSoonText(v.items.slice(0, 1)), 'Return by tomorrow: Lamp, Target $34.99');
    assert.equal(returnSoonText(v.items), 'Return by tomorrow: Lamp, Target $34.99 and 2 more');
  });
  it('makes an all-day calendar entry with an alert the day before', () => {
    const ics = returnIcs(returnsView(trips, { target: 14, costco: 90 }, '2026-12-31', none).items[0], new Date('2026-12-31T15:00:00Z'));
    assert.match(ics, /DTSTART;VALUE=DATE:20270103\r\nDTEND;VALUE=DATE:20270104/);
    assert.match(ics, /SUMMARY:Last day to return Lamp \(Target\)/);
    assert.match(ics, /TRIGGER:-PT15H/);
  });
});

describe('can still return in HomeHub Shopping', () => {
  const now = new Date('2026-12-31T12:00:00');
  const start = () => saveTrip(emptyState(), { day: '2026-12-30', store: 'Target', totalCents: 4000, items: [{ name: 'Lamp', priceCents: 3499, category: 'household' }, { name: 'Milk', priceCents: 389, category: 'dairy' }] }, now).state;
  it('Returned takes its price off the trip and Spending; Undo puts it back', () => {
    let s = setReturnDays(start(), 'Target ', 30);
    assert.deepEqual(s.returnDays, { target: 30 });
    s = markReturn(s, 1, 0, 'returned');
    assert.equal(s.trips[0].totalCents, 501);
    const sp = spending(s, '2026-12', () => null);
    assert.equal(sp.totalCents, 501);
    assert.deepEqual(sp.byCategory.map((c) => c.category), ['dairy']);
    assert.deepEqual(returnsView(s.trips, s.returnDays!, '2026-12-31', () => null).items, []);
    s = markReturn(s, 1, 0, null);
    assert.equal(s.trips[0].totalCents, 4000);
    assert.equal(s.trips[0].items[0].ret, undefined);
    assert.equal(markReturn(markReturn(s, 1, 0, 'kept'), 1, 0, 'returned').trips[0].totalCents, 501, 'kept, then returned');
  });
  it('the shops’ answers and the marks go into a saved copy and come back', () => {
    const s = markReturn(setReturnDays(start(), 'Target', 14), 1, 0, 'kept');
    const plan = readImport(JSON.stringify(exportFile(s, now)));
    assert.ok(typeof plan !== 'string');
    const back = stateFromPlan(plan, now);
    assert.deepEqual(back.returnDays, { target: 14 });
    assert.equal(back.trips[0].items[0].ret, 'kept');
  });
  it('only 14, 30, 90 or 0 days', () => {
    assert.throws(() => setReturnDays(start(), 'Target', 45));
    assert.throws(() => setReturnDays(start(), '', 30));
  });
});
