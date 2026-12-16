import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sinceText, targetText, whyText, type Target } from './wellbeing-logic.ts';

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
