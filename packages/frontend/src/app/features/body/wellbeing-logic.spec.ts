import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { activityAnswer, activityAsking, toggleActivity, withUsual, mealNow, waterOf, MEALS, reviewFoods, rowAmount, reviewRows, addedTo, photoSweet, photoWater, averageText, mealLines, SHARES, fromPhoto, photoPlants, SLEEP_HOURS, fillGroups, mealText, sizeGrams, answerFor, choiceOf, fillDayName, foodsAnswer, withHours, fillableInWeek, gramsText, ringText, sinceText, targetText, whyText, type Ring, type RingRow, type Target } from './wellbeing-logic.ts';

const t = (over: Partial<Target>): Target => ({
  key: 'protein', lo: 90, hi: 105, unit: 'g', per: 'day', main: true, perMeal: [30, 35],
  basis: { kind: 'per-kg', perKg: [1.4, 1.6], weightKg: 64.7, adjusted: false, older: false }, ...over,
});
const lb = (kg: number) => `${(kg / 0.45359237).toFixed(1)} lb`;

describe('well-being targets in words', () => {
  it('shows protein a day and a meal', () => {
    assert.deepEqual(targetText(t({}), 'lb'), { big: '90–105 g', small: 'a day · about 30–35 g a meal' });
  });

  it('shows one number alone, singular when it’s one, and sleep a night', () => {
    assert.deepEqual(targetText(t({ key: 'strength', lo: 2, hi: null, unit: 'days', per: 'week', perMeal: undefined }), 'kg'),
      { big: '2 days', small: 'a week' });
    assert.equal(targetText(t({ key: 'sleep', lo: 7, hi: 9, unit: 'hours', perMeal: undefined }), 'kg').small, 'a night');
    assert.equal(targetText(t({ key: 'water', lo: 1, hi: null, unit: 'glasses', perMeal: undefined }), 'kg').big, '1 glass');
    assert.equal(targetText(t({ key: 'water', lo: 8, hi: 9, unit: 'glasses', perMeal: undefined }), 'lb').small, 'a day · 8 oz each');
  });

  it('asks for the doctor’s number, or waits for a weigh-in', () => {
    assert.equal(targetText(t({ lo: null, hi: null, basis: { kind: 'ask-doctor' } }), 'lb').big, 'Ask your doctor');
    assert.equal(targetText(t({ lo: null, hi: null, basis: { kind: 'need-weigh-in' } }), 'lb').small, 'after your first weigh-in');
  });

  it('says why, in the person’s unit', () => {
    assert.match(whyText(t({}), lb), /^1\.4–1\.6 g for each kg you weigh \(142\.6 lb, your recent weight\)\. That’s the range/);
    const adjusted = t({ basis: { kind: 'per-kg', perKg: [1.2, 1.6], weightKg: 72.3, adjusted: true, older: true } });
    assert.match(whyText(adjusted, lb), /the weight at a BMI of 25 for your height.*From 65, at least 1\.2 g/);
    assert.match(whyText(t({ key: 'movement', lo: 150, hi: 300, unit: 'min', per: 'week', basis: { kind: 'guide', guide: 'adults' } }), lb), /up to 300 helps more/);
    assert.match(whyText(t({ key: 'movement', lo: 60, hi: null, unit: 'min', basis: { kind: 'guide', guide: 'children' } }), lb), /ages 6 to 17/);
    assert.equal(whyText(t({ basis: { kind: 'own' } }), lb), 'The number you entered.');
  });

  it('says since when', () => {
    assert.equal(sinceText('2026-12-16', new Date('2026-12-20T12:00:00')), 'Since Dec 16');
    assert.equal(sinceText('2025-11-02', new Date('2026-12-20T12:00:00')), 'Since Nov 2, 2025');
  });
});

describe('the daily question and the weekly ring in words', () => {
  const row = (over: Partial<RingRow>): RingRow => ({ topic: 'protein', marks: [true, false, true], met: 2, asked: 3, ...over });

  it('turns a tap into the answer to send', () => {
    assert.deepEqual(answerFor('yesno', 'no'), { yes: false });
    assert.deepEqual(answerFor('minutes', '45'), { minutes: 45 });
    assert.deepEqual(answerFor('sleep', 'well'), { sleep: 'well' });
    assert.deepEqual(answerFor('count', '6'), { n: 6 });
  });

  it('adds up the protein of the foods tapped, about, to 5 g', () => {
    const foods = [{ key: 'egg', label: 'Eggs', grams: 12 }, { key: 'chicken', label: 'Chicken', grams: 25 }];
    assert.equal(gramsText(foods, new Set(['egg', 'chicken'])), 'about 35 g');
    assert.equal(gramsText(foods, new Set()), '');
  });

  it('says each ring row: met of asked, minutes or days of the week’s target, an average', () => {
    assert.equal(ringText(row({})), '2 of 3');
    assert.equal(ringText(row({ topic: 'movement', total: { n: 112, of: 150, unit: 'min' } })), '112 of 150 min');
    assert.equal(ringText(row({ topic: 'strength', total: { n: 2, of: 2, unit: 'days' } })), '2 of 2 days ✓');
    assert.equal(ringText(row({ topic: 'energy', marks: [null, null], average: 3.5 })), '3.5 of 5');
    assert.equal(ringText(row({ topic: 'water', marks: [null], met: 0, asked: 1 })), '1 answer');
  });
});

describe('filling in a day', () => {
  const ring = (from: string, todayIndex: number): Ring => ({
    from, to: '', rows: [],
    days: Array.from({ length: 7 }, (_, i) => ({ day: new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), answered: i <= todayIndex ? false : null })),
  });

  it('offers today and the two days before, within this week', () => {
    assert.deepEqual(fillableInWeek(ring('2026-12-14', 3)), ['2026-12-17', '2026-12-16', '2026-12-15']);
    assert.deepEqual(fillableInWeek(ring('2026-12-14', 0)), ['2026-12-14'], 'on a Monday, the days before are last week');
  });

  it('names the days and finds an answer’s choice', () => {
    const days = ['2026-12-17', '2026-12-16', '2026-12-15'];
    assert.deepEqual(days.map((d) => fillDayName(d, days)), ['Today', 'Yesterday', 'Tuesday']);
    assert.deepEqual([choiceOf({ n: 3 }), choiceOf({ yes: false }), choiceOf({ sleep: 'ok' }), choiceOf({ minutes: 45 }), choiceOf({ foods: ['egg'] }), choiceOf(null)],
      ['3', 'no', 'ok', '45', null, null]);
  });
});

describe('sleep hours', () => {
  it('adds hours to a sleep answer, and takes them off when tapped again', () => {
    assert.deepEqual(withHours({ sleep: 'ok' }, 7), { sleep: 'ok', hours: 7 });
    assert.deepEqual(withHours({ sleep: 'ok', hours: 7 }, 6), { sleep: 'ok', hours: 6 });
    assert.deepEqual(withHours({ sleep: 'ok', hours: 7 }, 7), { sleep: 'ok' });
    assert.deepEqual(SLEEP_HOURS.map((o) => o.label), ['≤4', '5', '6', '7', '8', '9', '10+']);
  });
});

describe('food sizes', () => {
  const choices = [{ key: 'meat', label: 'Pork or beef', grams: 22 }, { key: 'egg', label: 'Eggs', grams: 12 }];
  it('counts a little as half and a lot as one and a half, as the backend does', () => {
    assert.equal(gramsText(choices, new Set(['meat'])), 'about 20 g');
    assert.equal(gramsText(choices, new Set(['meat']), { meat: 'small' }), 'about 10 g');
    assert.equal(gramsText(choices, new Set(['meat', 'egg']), { meat: 'large' }), 'about 45 g');
  });
  it('gives each size its grams, for the buttons', () => {
    assert.deepEqual((['small', 'normal', 'large'] as const).map((z) => sizeGrams(20, z)), [10, 20, 30]);
    assert.deepEqual((['small', 'normal', 'large'] as const).map((z) => sizeGrams(25, z)), [13, 25, 38]);
  });
  it('sends sizes only for foods still picked', () => {
    assert.deepEqual(foodsAnswer(new Set(['meat']), {}), { foods: ['meat'] });
    assert.deepEqual(foodsAnswer(new Set(['meat']), { meat: 'small', egg: 'large' }), { foods: ['meat'], sizes: { meat: 'small' } });
    assert.deepEqual(foodsAnswer(new Set(['meat']), { egg: 'large' }), { foods: ['meat'] });
  });
});

describe('Fill in a day, grouped', () => {
  it('puts rows under Meals, Drinks, Moving, and Sleep and energy, leaving out empty ones', () => {
    const items = (['water', 'protein', 'sleep', 'veg', 'protein'] as const).map((topic, i) => ({ topic, i }));
    assert.deepEqual(fillGroups(items).map((g) => [g.title, g.items.map((x) => x.i)]), [['Meals', [1, 3, 4]], ['Drinks', [0]], ['Sleep and energy', [2]]]);
  });
  it('sets the meal’s total beside its aim', () => {
    assert.equal(mealText('about 25 g', [30, 35]), 'about 25 g · your aim 30–35 g');
    assert.equal(mealText('', [30, 35]), 'Your aim for a meal: 30–35 g');
    assert.equal(mealText('about 25 g'), 'about 25 g');
    assert.equal(mealText('', [30, 30]), 'Your aim for a meal: 30 g');
  });
});

describe('a meal from a photo', () => {
  const choices = [{ key: 'fish', label: 'Fish', grams: 20 }, { key: 'meat', label: 'Meat', grams: 22 }, { key: 'egg', label: 'Eggs', grams: 12 }];
  const shrimp = { dish: 'Shrimp with garlic chives', seen: 'About 15 shrimp', foods: [{ food: 'fish', grams: 30 }], veg: 2, fruit: 0, drinks: [] };

  it('the share eaten picks each food and its size', () => {
    assert.deepEqual(SHARES.map((s) => s.v), [1, 0.75, 0.5, 0.25]);
    // Most of 15 shrimp: about 22 g, one serving.
    let r = fromPhoto(choices, new Set(), {}, shrimp, 0.75);
    assert.deepEqual([...r.picked], ['fish']);
    assert.deepEqual(r.sizes, {});
    assert.equal(fromPhoto(choices, new Set(), {}, shrimp, 1).sizes['fish'], 'large');
    assert.equal(fromPhoto(choices, new Set(), {}, shrimp, 0.25).sizes['fish'], 'small');
    // A few slices of pork in congee, a quarter of the pot: left out.
    assert.equal(fromPhoto(choices, new Set(), {}, { ...shrimp, foods: [{ food: 'meat', grams: 10 }] }, 0.25).picked.size, 0);
    // Added to what's picked: a little fish already, and a quarter of this plate.
    r = fromPhoto(choices, new Set(['fish', 'egg']), { fish: 'small' }, shrimp, 0.25);
    assert.deepEqual([...r.picked].sort(), ['egg', 'fish']);
    assert.deepEqual(r.sizes, {});
    // A food not offered is skipped.
    assert.equal(fromPhoto(choices, new Set(), {}, { ...shrimp, foods: [{ food: 'tofu', grams: 20 }] }, 1).picked.size, 0);
  });

  it('fruit and veg in the share eaten', () => {
    assert.equal(photoPlants(shrimp, 0.75), 2);
    assert.equal(photoPlants({ ...shrimp, veg: 0, fruit: 2.5 }, 0.5), 1);
    assert.equal(photoPlants({ ...shrimp, veg: 0, fruit: 0 }, 1), 0);
  });

  it('drinks: whole glasses toward water, sweet ones counted', () => {
    const coffee = { ...shrimp, drinks: [{ drink: 'Coffee', glasses: 1, sweet: false }] };
    assert.equal(photoWater(coffee), 1);
    assert.equal(photoSweet(coffee), 0);
    const two = { ...shrimp, drinks: [{ drink: 'Milk tea', glasses: 1.5, sweet: true }, { drink: 'Soup', glasses: 0.5, sweet: false }] };
    assert.equal(photoWater(two), 2);
    assert.equal(photoSweet(two), 1);
    assert.equal(photoWater({ ...shrimp, drinks: [{ drink: 'Tea', glasses: 0.5, sweet: false }] }), 1);
    assert.equal(photoWater({ ...shrimp, drinks: [] }), 0);
  });

  it('the summary to check and change before Save: foods with sizes and grams, then the counts the day asks about', () => {
    const choices = [{ key: 'egg', label: 'Eggs', grams: 12 }, { key: 'fish', label: 'Fish, shrimp or seafood', grams: 20 }];
    const plate = { ...shrimp, foods: [{ food: 'egg', grams: 6 }], veg: 2, fruit: 0, drinks: [{ drink: 'Coffee', glasses: 1, sweet: false }, { drink: 'Milk tea', glasses: 1, sweet: true }] };
    const filled = fromPhoto(choices, new Set(), {}, plate, 1);
    const rows = reviewRows(choices, filled, plate, 1, new Set(['veg', 'water', 'sugary'] as const));
    assert.deepEqual(rows.map((r) => `${r.label}: ${rowAmount(r)}`), ['Eggs: a little · about 6 g', 'Fruit and veg: 2 servings', 'Water: 2 glasses (Coffee, Milk tea)', 'Sweet drinks: 1 (Milk tea)']);
    assert.ok(rows.every((r) => r.on));
    // Only what the day asks about.
    assert.deepEqual(reviewRows(choices, filled, plate, 1, new Set(['water'] as const)).map((r) => r.key), ['egg', 'water']);
    // Changed and unticked before Save.
    assert.equal(rowAmount({ ...rows[0], size: 'normal' }), 'about 12 g');
    assert.equal(rowAmount({ ...rows[2], n: 1, detail: 'Coffee' }), '1 glass (Coffee)');
    assert.deepEqual(reviewFoods([{ ...rows[0], size: 'large' }, { key: 'fish', label: 'Fish', on: false, food: 'fish', size: 'normal', grams: 20 }]), { picked: new Set(['egg']), sizes: { egg: 'large' } });
    assert.deepEqual(reviewFoods([{ ...rows[0], size: 'normal' }]), { picked: new Set(['egg']), sizes: {} });
  });

  it('adds to a day\'s count, up to its most', () => {
    assert.equal(addedTo({ kind: 'count', max: 12, answer: { n: 5 } }, 1), 6);
    assert.equal(addedTo({ kind: 'count', max: 12, answer: null }, 2), 2);
    assert.equal(addedTo({ kind: 'count', max: 8, answer: { n: 7 } }, 3), 8);
    assert.equal(addedTo({ kind: 'amount', answer: { n: 0 } }, 1), 1);
    assert.equal(addedTo({ kind: 'amount', answer: { n: 2 } }, 1), 2);
  });
});

describe('protein meals this week', () => {
  const r = {
    topic: 'protein' as const, marks: [false, false, true], met: 1, asked: 3, aim: 30, near: [false, true, false], averageGrams: 20,
    meals: [{ day: '2026-12-15', questionId: 'protein_lunch', grams: 10 }, { day: '2026-12-17', questionId: 'protein_lunch', grams: 25 }, { day: '2026-12-17', questionId: 'protein_dinner', grams: 30 }],
  };
  it('lists each meal newest first, with its grams and whether it reached the aim or came close', () => {
    assert.deepEqual(mealLines(r), [
      { label: 'Thu dinner', grams: 30, met: true, near: false },
      { label: 'Thu lunch', grams: 25, met: false, near: true },
      { label: 'Tue lunch', grams: 10, met: false, near: false },
    ]);
    assert.equal(averageText(r), 'about 20 g a meal');
    assert.equal(averageText({ ...r, meals: undefined }), '');
  });
});

describe('logging as it happens', () => {
  it('guesses the meal from the time of day', () => {
    const at = (h: number, m = 0) => mealNow(new Date(2026, 11, 18, h, m));
    assert.deepEqual([at(6), at(10, 29), at(10, 30), at(15, 29), at(15, 30), at(23)], ['protein_breakfast', 'protein_breakfast', 'protein_lunch', 'protein_lunch', 'protein_dinner', 'protein_dinner']);
    assert.deepEqual(MEALS.map((m) => m.label), ['Breakfast', 'Lunch', 'Dinner']);
  });

  it('says water today against the target', () => {
    assert.equal(waterOf(3, { lo: 8, hi: 10 }), 'of 8–10 glasses');
    assert.equal(waterOf(3, { lo: 8, hi: null }), 'of 8+ glasses');
    assert.equal(waterOf(1, null), 'glass');
    assert.equal(waterOf(2, undefined), 'glasses');
  });
});

describe('a usual meal', () => {
  it('adds its foods at its sizes to what is picked', () => {
    assert.deepEqual(withUsual(new Set(), {}, { foods: ['egg', 'oats'], sizes: { egg: 'small' } }), { picked: new Set(['egg', 'oats']), sizes: { egg: 'small' } });
    assert.deepEqual(withUsual(new Set(['fish']), { fish: 'large' }, { foods: ['egg'] }), { picked: new Set(['fish', 'egg']), sizes: { fish: 'large' } });
  });
});

describe('what did you do yesterday', () => {
  const q = { text: 'What did you do yesterday?', hint: '', rest: 'Rest day', choices: [
    { key: 'walk', label: 'Walk', ask: 'Walk: how long?' }, { key: 'stretch', label: 'Stretching', ask: 'Stretching: how long?' }, { key: 'strength', label: 'Strength' },
  ] };
  it('asks how long for each timed thing tapped, in order, and is ready once all are said', () => {
    let p = toggleActivity({}, q, 'strength');
    assert.deepEqual(p, { strength: 0 });
    assert.equal(activityAsking(p, q), null);
    assert.deepEqual(activityAnswer(p), { strength: 0 });
    p = toggleActivity(toggleActivity(p, q, 'stretch'), q, 'walk');
    assert.equal(activityAsking(p, q)?.ask, 'Walk: how long?');
    assert.equal(activityAnswer(p), null);
    p = { ...p, walk: 30 };
    assert.equal(activityAsking(p, q)?.key, 'stretch');
    p = { ...p, stretch: 10 };
    assert.deepEqual(activityAnswer(p), { strength: 0, stretch: 10, walk: 30 });
    assert.deepEqual(toggleActivity(p, q, 'walk'), { strength: 0, stretch: 10 });
    assert.equal(activityAnswer({}), null);
  });
});

describe('The Today card', () => {
  it('says each target’s day or week so far, with a bar, and how many are reached', async () => {
    const { progressRows, progressSummary } = await import('./wellbeing-logic.ts');
    const rows = progressRows([
      { key: 'protein', now: 62, of: 120, unit: 'g', per: 'day' },
      { key: 'movement', now: 150, of: 150, unit: 'min', per: 'week', today: true },
      { key: 'strength', now: null, of: 2, unit: 'days', per: 'week', today: false },
      { key: 'water', now: 1, of: 8, unit: 'glasses', per: 'day' },
      { key: 'sleep', now: null, of: 7, unit: 'hours', per: 'day', sleep: 'well' },
      { key: 'veg', now: null, of: null, unit: 'servings', per: 'day' },
    ]);
    assert.deepEqual(rows.map((r) => [r.text, r.when]), [
      ['62 of 120 g', 'today'], ['150 of 150 min', 'this week · ✓ today'], ['0 of 2 days', 'this week'],
      ['1 of 8 glasses', 'today'], ['Slept well', 'last night'], ['Not yet', 'today'],
    ]);
    assert.deepEqual(rows.map((r) => r.done), [false, true, false, false, true, false]);
    assert.equal(rows[0].part, 62 / 120);
    assert.equal(rows[5].part, null, 'no number to reach: no bar');
    assert.equal(progressSummary(rows), '2 of 5 reached');
  });

  it('says an earlier day picked on the date bar as that day, that week and the night before', async () => {
    const { progressRows, progressHeading } = await import('./wellbeing-logic.ts');
    const rows = progressRows([
      { key: 'protein', now: 90, of: 90, unit: 'g', per: 'day' },
      { key: 'strength', now: 1, of: 2, unit: 'days', per: 'week', today: true },
      { key: 'movement', now: 40, of: 150, unit: 'min', per: 'week', today: false },
      { key: 'sleep', now: 6, of: 7, unit: 'hours', per: 'day' },
    ], true);
    assert.deepEqual(rows.map((r) => r.when), ['that day', 'that week · ✓ that day', 'that week', 'the night before']);
    const now = new Date(2026, 11, 24, 18, 8);
    assert.equal(progressHeading(null, now), 'Today');
    assert.equal(progressHeading('2026-12-24', now), 'Today');
    assert.equal(progressHeading('2026-12-23', now), 'Yesterday');
    assert.equal(progressHeading('2026-12-20', now), 'Sun, Dec 20');
    assert.equal(progressHeading('2025-12-20', now), 'Sat, Dec 20, 2025');
  });
});
