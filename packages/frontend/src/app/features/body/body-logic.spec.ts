import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  againstText, byWeek, claimGap, whenInSentence, axisFor, byDay, changeText, chartPoints, cmFromFeetInches, dayText, feetInches, heightText, inRange, inUnit,
  MEASURES, measureChange, measureText, rangeBar, readingAgo, weightText, whenText, type Person, type Reading,
} from './body-logic.ts';

const reading = (at: string, weightKg: number, bodyFatPct: number | null = 20): Reading => ({
  id: Date.parse(at), at, weightKg, resistance: bodyFatPct == null ? null : 450, guessed: false, personId: 1,
  metrics: {
    bmi: 22.8, bodyFatPct, fatFreeKg: bodyFatPct == null ? null : 52.6, waterPct: 57.8, skeletalMusclePct: 51.6,
    muscleKg: 49.9, boneKg: 2.76, proteinPct: 18.2, subcutaneousFatPct: 17.1, visceralFat: 6, bmr: 1562, metabolicAge: 33,
  },
});

describe('body units', () => {
  it('shows weight in pounds or kilograms, to one decimal', () => {
    assert.equal(weightText(65.85, 'lb'), '145.2 lb');
    assert.equal(weightText(65.85, 'kg'), '65.9 kg');
    assert.equal(inUnit(0.45359237, 'lb'), 1);
  });

  it('turns height into feet and inches and back', () => {
    assert.deepEqual(feetInches(167.6), { ft: 5, inch: 6 });
    assert.deepEqual(feetInches(182.9), { ft: 6, inch: 0 }, '71.97 in rounds to 6 ft, not 5 ft 12 in');
    assert.equal(cmFromFeetInches(5, 6), 167.6);
    assert.equal(heightText(167.6, 'lb'), '5 ft 6 in');
    assert.equal(heightText(167.6, 'kg'), '168 cm');
  });

  it('says a change plainly, without judging it', () => {
    assert.equal(changeText(-0.54, 'lb'), '1.2 lb less');
    assert.equal(changeText(0.4, 'kg'), '0.4 kg more');
    assert.equal(changeText(0.02, 'lb'), 'No change');
  });
});

describe('when a weigh-in was', () => {
  const now = new Date(2026, 11, 15, 9, 0);
  it('says the part of the day', () => {
    assert.equal(whenText(new Date(2026, 11, 15, 7, 42).toISOString(), now), 'This morning, 7:42 am');
    assert.equal(whenText(new Date(2026, 11, 14, 22, 51).toISOString(), now), 'Last night, 10:51 pm');
    assert.equal(whenText(new Date(2026, 11, 14, 18, 5).toISOString(), now), 'Yesterday evening, 6:05 pm');
    assert.equal(whenText(new Date(2026, 11, 10, 7, 0).toISOString(), now), 'Thu, Dec 10, 7:00 am');
    assert.equal(dayText(new Date(2025, 11, 10, 7, 0), now), 'Dec 10, 2025');
    assert.equal(whenText(new Date(2026, 11, 15, 21, 49).toISOString(), new Date(2026, 11, 15, 23, 0)), 'Tonight, 9:49 pm');
  });
  it('fits in a sentence', () => {
    assert.equal(whenInSentence(new Date(2026, 11, 14, 22, 51).toISOString(), now), 'last night at 10:51 pm');
    assert.equal(whenInSentence(new Date(2026, 11, 15, 7, 42).toISOString(), now), 'this morning at 7:42 am');
    assert.equal(whenInSentence(new Date(2026, 11, 10, 7, 0).toISOString(), now), 'on Thu, Dec 10 at 7:00 am');
  });
});

describe('changes over time', () => {
  const rs = [
    reading('2026-11-10T12:00:00Z', 67), reading('2026-12-01T12:00:00Z', 66.4),
    reading('2026-12-08T12:00:00Z', 66.2), reading('2026-12-15T12:00:00Z', 65.85),
  ];
  it('finds the reading about a week and a month before the latest', () => {
    assert.equal(readingAgo(rs, 7)?.at, '2026-12-08T12:00:00Z');
    assert.equal(readingAgo(rs, 30)?.at, '2026-11-10T12:00:00Z');
  });
  it('says nothing when the history is too short or too far back', () => {
    assert.equal(readingAgo(rs.slice(-1), 7), null);
    assert.equal(readingAgo([reading('2026-09-01T12:00:00Z', 70), rs[3]], 7), null);
  });
  it('puts a change against when it was from', () => {
    assert.equal(againstText('1.2 lb less', 'a week ago'), '1.2 lb less than a week ago');
    assert.equal(againstText('No change', 'a month ago'), 'Same as a month ago');
  });
  it('words each measure’s change in its own terms', () => {
    const a = reading('2026-12-15T12:00:00Z', 65.85, 18.4);
    const b = reading('2026-11-15T12:00:00Z', 66.85, 19.2);
    assert.equal(measureChange('weight', a, b, 'lb'), '2.2 lb less');
    assert.equal(measureChange('bodyFatPct', a, b, 'lb'), '0.8 points less');
    assert.equal(measureChange('bodyFatPct', reading('2026-12-15T12:00:00Z', 65, null), b, 'lb'), null, 'no body reading');
  });
});

describe('measures', () => {
  it('lists the 13 the Renpho app shows', () => {
    assert.equal(MEASURES.length, 13);
    assert.equal(new Set(MEASURES.map((m) => m.key)).size, 13);
  });
  it('formats each kind of value', () => {
    const r = reading('2026-12-15T12:00:00Z', 65.85);
    assert.equal(measureText('bodyFatPct', r, 'lb'), '20.0%');
    assert.equal(measureText('muscleKg', r, 'kg'), '49.9 kg');
    assert.equal(measureText('bmr', r, 'kg'), '1,562 kcal');
    assert.equal(measureText('metabolicAge', r, 'kg'), '33 yrs');
    assert.equal(measureText('fatFreeKg', reading('2026-12-15T12:00:00Z', 65, null), 'kg'), '—');
  });
});

describe('healthy-range bar', () => {
  it('places the band and the marker, and says where the value is', () => {
    const b = rangeBar(18, [11, 22]);
    assert.equal(b.where, 'within');
    assert.ok(b.start > 0 && b.end < 100 && b.marker > b.start && b.marker < b.end);
    assert.equal(rangeBar(30, [11, 22]).where, 'above');
    assert.equal(rangeBar(-50, [11, 22]).marker, 0, 'clamped to the bar');
  });
});

describe('chart', () => {
  it('pads a flat line and picks round ticks', () => {
    const a = axisFor([65.8, 65.9]);
    assert.ok(a.min <= 64.85 && a.max >= 66.85);
    assert.ok(a.ticks.length >= 2 && a.ticks.every((t) => Number.isFinite(t)));
  });
  it('scales points into the box, skipping missing values', () => {
    const rs = [reading('2026-12-01T00:00:00Z', 60), reading('2026-12-02T00:00:00Z', 70, null)];
    const axis = { min: 60, max: 70, ticks: [] };
    const from = Date.parse('2026-12-01T00:00:00Z');
    const to = Date.parse('2026-12-02T00:00:00Z');
    assert.deepEqual(chartPoints(rs, (r) => r.weightKg, axis, from, to, 100, 50).map((p) => [p.x, p.y]), [[0, 50], [100, 0]]);
    assert.equal(chartPoints(rs, (r) => r.metrics?.bodyFatPct ?? null, axis, from, to, 100, 50).length, 1);
  });
  it('keeps only the chosen range', () => {
    const now = Date.parse('2026-12-15T00:00:00Z');
    const rs = [reading('2026-10-01T00:00:00Z', 60), reading('2026-12-10T00:00:00Z', 61)];
    assert.equal(inRange(rs, 30, now).length, 1);
    assert.equal(inRange(rs, 0, now).length, 2);
  });
});

describe('history', () => {
  it('groups weigh-ins by day, newest first', () => {
    const now = new Date(2026, 11, 15, 9);
    const g = byDay([
      reading(new Date(2026, 11, 14, 7).toISOString(), 66), reading(new Date(2026, 11, 15, 7).toISOString(), 65.9),
      reading(new Date(2026, 11, 14, 21).toISOString(), 66.3),
    ], now);
    assert.deepEqual(g.map((d) => [d.day, d.readings.length]), [['Today', 1], ['Yesterday', 2]]);
    assert.equal(g[1].readings[0].weightKg, 66.3);
  });

  it('groups weigh-ins by week, Monday to Sunday, with averages', () => {
    const now = new Date(2026, 11, 16, 9); // a Wednesday
    const at = (m: number, d: number, h = 7) => new Date(2026, m, d, h).toISOString();
    const w = byWeek([
      reading(at(11, 16), 64), reading(at(11, 14), 65, null), reading(at(11, 13), 66, 19), reading(at(11, 7), 66, 20),
      reading(at(11, 1), 67), reading(at(10, 30), 67), reading(at(10, 27), 68),
    ], now);
    assert.deepEqual(w.map((x) => [x.label, x.readings.length]), [
      ['This week', 2], ['Last week', 2], ['Nov 30 – Dec 6', 2], ['Nov 23 – 29', 1],
    ]);
    assert.equal(w[0].key, '2026-12-14');
    assert.equal(w[0].avgKg, 64.5);
    assert.equal(w[0].avgFatPct, 20, 'the weigh-in in shoes has no body fat, so it is left out of the average');
    assert.equal(w[1].avgFatPct, 19.5);
    assert.deepEqual(w[0].days.map((d) => d.day), ['Today', 'Mon, Dec 14']);
  });

  it('names weeks across a month or a year', () => {
    const now = new Date(2026, 11, 16);
    assert.equal(byWeek([reading(new Date(2026, 9, 1, 7).toISOString(), 66)], now)[0].label, 'Sep 28 – Oct 4');
    assert.equal(byWeek([reading(new Date(2025, 11, 31, 7).toISOString(), 66)], now)[0].label, 'Dec 29, 2025 – Jan 4, 2026');
    assert.equal(byWeek([reading(new Date(2025, 5, 4, 7).toISOString(), 66)], now)[0].label, 'Jun 2 – 8, 2025');
  });
});

describe('claiming a weigh-in', () => {
  const person = (latest: Reading | null) => ({ latest } as Person);
  const now = Date.parse('2026-12-15T12:00:00Z');
  it('asks only when the weight is further from their last than the scale would match', () => {
    const last = reading('2026-12-14T12:00:00Z', 65.85);
    assert.equal(claimGap(66.9, person(last), now), null, '1 kg: close enough');
    const gap = claimGap(80, person(last), now)!;
    assert.equal(changeText(gap.deltaKg, 'lb'), '31.2 lb more');
    assert.equal(gap.last, last);
    assert.equal(claimGap(110, person(reading('2026-12-14T12:00:00Z', 108)), now), null, '2 kg of 108 is under 3%');
  });
  it('doesn’t ask with nothing recent to compare', () => {
    assert.equal(claimGap(80, person(null), now), null);
    assert.equal(claimGap(80, person(reading('2026-08-01T12:00:00Z', 65.85)), now), null);
  });
});
