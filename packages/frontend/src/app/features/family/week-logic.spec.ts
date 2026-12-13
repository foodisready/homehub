import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { askedLine, morningText, personLine, type Morning, type PersonWeek } from './week-logic.ts';

const m = (over: Partial<Morning> = {}): Morning => ({ day: '2026-12-09', weekday: 3, firstAt: null, what: null, homehubOff: false, offDay: false, late: false, ...over });
const p = (over: Partial<PersonWeek> = {}): PersonWeek => ({
  checkinId: 1, name: '嫲嫲', by: '11:00', mornings: [m({ firstAt: '2026-12-09T15:10:00Z' })], usual: '07:10', lateDays: [], noSign: [],
  asked: { days: 0, ok: 0, notOk: 0, noAnswer: 0 }, ...over,
});

describe('the week on the Family page', () => {
  it('each morning: its time, late, no sign, or HomeHub off', () => {
    assert.equal(morningText(m({ homehubOff: true })).tone, 'off');
    assert.equal(morningText(m()).text, 'No sign');
    assert.equal(morningText(m({ offDay: true })).text, '—');
    assert.equal(morningText(m({ firstAt: '2026-12-09T15:10:00Z', late: true })).tone, 'late');
  });

  it('calls out a run of late mornings first, then mornings with no sign, else all is well', () => {
    assert.match(personLine(p({ lateDays: ['2026-12-09', '2026-12-10', '2026-12-11'] })).text, /^Up later than usual on 3 days \(Wed, Thu, Fri\)\. .* give 嫲嫲 a call\.$/);
    assert.equal(personLine(p({ lateDays: ['2026-12-09'], noSign: ['2026-12-09'] })).text, 'No sign by 11:00 AM on Wed.');
    assert.equal(personLine(p()).tone, 'good');
    assert.equal(personLine(p({ asked: { days: 2, ok: 1, notOk: 1, noAnswer: 0 } })).tone, 'warn', 'not OK comes first');
  });

  it('says how "are you OK?" was answered', () => {
    assert.equal(askedLine(p()), null);
    assert.equal(askedLine(p({ asked: { days: 3, ok: 3, notOk: 0, noAnswer: 0 } })), 'Asked “are you OK?” on 3 days: OK each time.');
    assert.equal(askedLine(p({ asked: { days: 2, ok: 1, notOk: 0, noAnswer: 1 } })), 'Asked “are you OK?” on 2 days: OK 1, no answer 1.');
  });
});
