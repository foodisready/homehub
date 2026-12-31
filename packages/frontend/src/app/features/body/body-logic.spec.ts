import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  againstText, chartReadings, historyGroups, isMorning, weighsBothTimes, claimGap, whenInSentence, axisFor, byDay, changeText, chartPoints, cmFromFeetInches, dayText, feetInches, heightText, inRange, inUnit,
  compareReading, shortChange, sparkline, MEASURES, measureChange, measureText, rangeBar, rangeLabel, rangeOf, measureGuide, readingAgo, weightText, whenText, type Person, type Reading,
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

  it('gives each measure a usual range, or says what a good number is where there is none', () => {
    const ranges = { bmi: [18.5, 25], bodyFatPct: [13, 24], waterPct: [50, 65], visceralFat: [1, 12], skeletalMusclePct: [49, 59],
      proteinPct: [16, 20], subcutaneousFatPct: [8.6, 16.7], weightKg: [51.6, 69.7] } as Person['ranges'];
    assert.equal(rangeLabel('weight', rangeOf('weight', ranges)!, 'lb'), '114–154 lb');
    assert.equal(rangeLabel('bmi', rangeOf('bmi', ranges)!, 'lb'), '18.5–25');
    assert.equal(rangeLabel('subcutaneousFatPct', rangeOf('subcutaneousFatPct', ranges)!, 'kg'), '8.6–16.7%');
    assert.equal(rangeOf('weight', { ...ranges, weightKg: undefined }), null, 'none under 18');
    assert.equal(rangeOf('metabolicAge', ranges), null);
    // Every measure has one or the other.
    const r = { ...reading('2026-12-22T21:54:00Z', 64.8), metrics: { ...reading('2026-12-22T21:54:00Z', 64.8).metrics!, metabolicAge: 41, boneKg: 2.6, bmr: 1502, muscleKg: 50, fatFreeKg: 53 } };
    const p = { age: 62, sex: 'male' as const, unit: 'lb' as const };
    for (const m of MEASURES) assert.ok(rangeOf(m.key, ranges) || measureGuide(m.key, r, p), m.key);
    assert.equal(measureGuide('metabolicAge', r, p), 'Good is your own age (62) or younger. Yours is 21 years younger.');
    assert.match(measureGuide('metabolicAge', { ...r, metrics: { ...r.metrics!, metabolicAge: 63 } }, p)!, /Yours is 1 year older; more muscle/);
    assert.match(measureGuide('boneKg', r, p)!, /^Usually 3–5% of your weight \(4\.3–7\.1 lb for you\); yours is 4\.0%\./);
    assert.equal(measureGuide('bodyFatPct', r, p), null, 'has a range');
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

  const at = (y: number, m: number, d: number, h = 7) => new Date(y, m, d, h).toISOString();

  it('folds the last 8 weeks by week, with averages', () => {
    const now = new Date(2026, 11, 16, 9); // a Wednesday
    const w = historyGroups([
      reading(at(2026, 11, 16), 64), reading(at(2026, 11, 14), 65, null), reading(at(2026, 11, 13), 66, 19), reading(at(2026, 11, 7), 66, 20),
      reading(at(2026, 11, 1), 67), reading(at(2026, 10, 30), 67), reading(at(2026, 10, 27), 68),
    ], now);
    assert.deepEqual(w.map((x) => [x.kind, x.label, x.readings.length]), [
      ['week', 'This week', 2], ['week', 'Last week', 2], ['week', 'Nov 30 – Dec 6', 2], ['week', 'Nov 23 – 29', 1],
    ]);
    assert.equal(w[0].key, 'w:2026-12-14');
    assert.equal(w[0].avgKg, 64.5);
    assert.equal(w[0].avgFatPct, 20, 'the weigh-in in shoes has no body fat, so it is left out of the average');
    assert.equal(w[1].avgFatPct, 19.5);
    assert.deepEqual(w[0].days.map((d) => d.day), ['Today', 'Mon, Dec 14']);
  });

  it('folds older ones by month for a year, then by year', () => {
    const now = new Date(2026, 11, 16, 9);
    const rs = [];
    // Twice a day, every day, for two and a half years.
    for (let t = new Date(2024, 6, 1); t <= now; t.setDate(t.getDate() + 1)) {
      rs.push(reading(at(t.getFullYear(), t.getMonth(), t.getDate(), 7), 66), reading(at(t.getFullYear(), t.getMonth(), t.getDate(), 21), 67));
    }
    const g = historyGroups(rs.filter((r) => Date.parse(r.at) <= now.getTime()), now);
    assert.deepEqual(g.map((x) => x.label), [
      'This week', 'Last week', 'Nov 30 – Dec 6', 'Nov 23 – 29', 'Nov 16 – 22', 'Nov 9 – 15', 'Nov 2 – 8', 'Oct 26 – Nov 1',
      'Oct 1 – 25', 'September', 'August', 'July', 'June', 'May', 'April', 'March', 'February', 'January',
      '2025', '2024',
    ]);
    assert.equal(g.length, 20, 'two and a half years, twice a day: 20 rows');
    const oct = g[8];
    assert.equal(oct.kind, 'month');
    assert.equal(oct.days.length, 25, 'one row per day');
    assert.equal(oct.days[0].readings.length, 2);
    const y2025 = g[18];
    assert.equal(y2025.kind, 'year');
    assert.equal(y2025.months.length, 12);
    assert.equal(y2025.months[0].label, 'December');
    assert.equal(y2025.months[0].key, 'y:2025:m:12');
    assert.equal(y2025.days.length, 0);
  });

  it('averages only the mornings when there are evenings too', () => {
    const now = new Date(2026, 11, 16, 22);
    const [w] = historyGroups([reading(at(2026, 11, 16, 7), 66, 19), reading(at(2026, 11, 16, 21), 67.5, 18), reading(at(2026, 11, 15, 7), 66.4, 19.4)], now);
    assert.equal(w.averageOf, 'morning');
    assert.equal(w.avgKg, 66.2);
    assert.equal(w.avgFatPct, 19.2);
    const [e] = historyGroups([reading(at(2026, 11, 16, 21), 67.5), reading(at(2026, 11, 15, 20), 67.1)], now);
    assert.equal(e.averageOf, null, 'evenings only: their own average');
  });

  it('averages only the evenings when switched to them', () => {
    const now = new Date(2026, 11, 16, 22);
    const rs = [reading(at(2026, 11, 16, 7), 66), reading(at(2026, 11, 16, 21), 67.5), reading(at(2026, 11, 15, 20), 67.1), reading(at(2026, 11, 15, 7), 66.4)];
    const [w] = historyGroups(rs, now, 'evening');
    assert.equal(w.averageOf, 'evening');
    assert.equal(w.avgKg, 67.3);
    const [m] = historyGroups(rs.filter((r) => isMorning(r.at)), now, 'evening');
    assert.equal(m.averageOf, null, 'mornings only: their own average, whatever is switched');
  });

  it('draws the mornings or the evenings, and offers the switch only with two of each', () => {
    const rs = [reading(at(2026, 11, 14, 7), 66), reading(at(2026, 11, 14, 21), 67.5), reading(at(2026, 11, 15, 7), 66.2), reading(at(2026, 11, 15, 20), 67.1)];
    assert.deepEqual(chartReadings(rs).readings.map((r) => r.weightKg), [66, 66.2]);
    assert.equal(chartReadings(rs).only, 'morning');
    assert.deepEqual(chartReadings(rs, 'evening').readings.map((r) => r.weightKg), [67.5, 67.1]);
    assert.equal(chartReadings(rs, 'evening').only, 'evening');
    assert.equal(chartReadings(rs.slice(0, 3), 'evening').only, null, 'one evening: the line is all of them');
    assert.equal(weighsBothTimes(rs), true);
    assert.equal(weighsBothTimes(rs.slice(0, 3)), false);
  });

  it('names a year the 12 months cut into by the months it keeps', () => {
    const now = new Date(2027, 3, 10);
    const g = historyGroups([reading(at(2026, 1, 3), 66), reading(at(2026, 0, 3), 66)], now);
    assert.deepEqual(g.map((x) => x.label), ['Jan – Apr 2026']);
    assert.deepEqual(g[0].months.map((m) => m.label), ['February', 'January']);
  });

  it('names weeks across a month or a year', () => {
    assert.equal(historyGroups([reading(at(2026, 11, 31), 66)], new Date(2027, 0, 20))[0].label, 'Dec 28, 2026 – Jan 3, 2027');
  });
});

describe('a week or a month before', () => {
  it('compares morning with morning when there is one near', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
    const rs = [reading(at(8, 7), 66), reading(at(9, 21), 67.6), reading(at(10, 7), 66.1), reading(at(16, 7), 65.8)];
    assert.equal(readingAgo(rs, 7)?.at, at(8, 7), 'Dec 9 evening is closer to a week, but Dec 8 morning is like for like');
    assert.equal(isMorning(at(16, 7)), true);
    assert.equal(isMorning(at(16, 21)), false);
    const evenings = [reading(at(9, 21), 67.6), reading(at(16, 7), 65.8)];
    assert.equal(readingAgo(evenings, 7)?.at, at(9, 21), 'no morning near: the evening is still better than nothing');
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

describe('comparing measures', () => {
  const rs = [
    reading('2026-11-19T13:00:00Z', 65.7, 19.6), reading('2026-12-10T13:00:00Z', 65.0, 19.0), reading('2026-12-12T13:00:00Z', 65.05, 18.9),
    reading('2026-12-18T13:00:00Z', 64.95, 18.7), reading('2026-12-19T14:30:00Z', 63.73, 18.4),
  ];
  const last = rs[4];
  it('compares with the weigh-in before, about a week before, or about a month before', () => {
    assert.equal(compareReading(rs, last.id, 'last'), rs[3]);
    assert.equal(compareReading(rs, last.id, 'week'), rs[2]);
    assert.equal(compareReading(rs, last.id, 'month'), rs[0]);
    assert.equal(compareReading(rs, rs[0].id, 'last'), null);
    // From an earlier weigh-in: counted back from it.
    assert.equal(compareReading(rs, rs[3].id, 'last'), rs[2]);
  });
  it('says a change in a few characters, in the person’s unit, and whether it went the better way', () => {
    assert.deepEqual(shortChange('weight', last, rs[3], 'lb'), { text: '−2.7', better: null });
    assert.deepEqual(shortChange('bodyFatPct', last, rs[3], 'lb'), { text: '−0.3', better: true });
    assert.deepEqual(shortChange('visceralFat', last, rs[3], 'lb'), { text: 'same', better: null });
    const more = { ...last, metrics: { ...last.metrics!, bmr: 1580 } };
    assert.deepEqual(shortChange('bmr', more, rs[3], 'kg'), { text: '+18', better: null });
    assert.equal(shortChange('bodyFatPct', reading('2026-12-19T14:30:00Z', 64, null), rs[3], 'lb'), null);
  });
  it('draws the month up to the weigh-in shown', () => {
    const s = sparkline(rs, 'bodyFatPct', last.id)!;
    assert.equal(s.points.split(' ').length, 4, 'Nov 19 is more than a month back');
    assert.equal(s.x, 300);
    assert.equal(s.y, 44);
    assert.equal(sparkline(rs, 'bodyFatPct', rs[0].id), null);
  });
});
