import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, bodyFatPct, bmiOf, metricsOf, rangesFor, type Profile } from './composition';

describe('body composition from a weigh-in', () => {
  // The test weigh-in through the relay (2026-12-14): 65.85 kg, 408 Ω, the stand-in profile the scale had
  // (male, born 1980-01-01, 170 cm), for which the scale itself worked out 16.5% body fat and BMI 22.8.
  const standIn: Profile = { sex: 'male', age: 46, heightCm: 170, athlete: false };

  it('gets body fat and BMI close to what the scale worked out itself', () => {
    assert.equal(bmiOf(65.85, 170), 22.8);
    const bf = bodyFatPct(65.85, 408, standIn);
    assert.ok(Math.abs(bf - 16.5) <= 0.4, `body fat ${bf}`);
  });

  it('matches the weigh-ins the family’s Renpho app left on the scale (algorithm 0x04)', () => {
    // 65.75 kg, 466 Ω, BMI 23.4 (about 167.6 cm), 18.9% body fat. Neither 0x03 curve can reach it; 0x04 does
    // for a man of about 61 (his age isn't on the scale, so within a few tenths).
    const bf = bodyFatPct(65.75, 466, { sex: 'male', age: 61, heightCm: 167.6, athlete: false });
    assert.ok(Math.abs(bf - 18.9) <= 0.3, `body fat ${bf}`);
  });

  it('works out all 13, in sensible ranges', () => {
    const m = metricsOf(65.85, 408, standIn);
    assert.equal(m.bodyFatPct, 16.2);
    assert.equal(m.fatFreeKg, 55.2);
    assert.ok(m.waterPct! > 55 && m.waterPct! < 65);
    assert.ok(m.skeletalMusclePct! > 45 && m.skeletalMusclePct! < 60);
    assert.ok(m.boneKg! > 2 && m.boneKg! < 4);
    assert.ok(Math.abs(m.muscleKg! + m.boneKg! + 65.85 * m.bodyFatPct! / 100 - 65.85) < 0.2, 'muscle + bone + fat = weight');
    assert.ok(m.proteinPct! > 15 && m.proteinPct! < 22);
    assert.ok(m.subcutaneousFatPct! < m.bodyFatPct!);
    assert.ok(m.visceralFat! >= 1 && m.visceralFat! <= 8, `visceral ${m.visceralFat}`);
    assert.ok(m.bmr! > 1300 && m.bmr! < 1800, `bmr ${m.bmr}`);
    assert.ok(m.metabolicAge! < 46, `a lean man of 46 is metabolically younger: ${m.metabolicAge}`);
  });

  it('rates an obese man’s visceral fat high and his metabolic age older', () => {
    const m = metricsOf(110, 430, { sex: 'male', age: 50, heightCm: 175, athlete: false });
    assert.ok(m.bodyFatPct! > 30);
    assert.ok(m.visceralFat! > 12, `visceral ${m.visceralFat}`);
    assert.ok(m.metabolicAge! > 50, `metabolic age ${m.metabolicAge}`);
  });

  it('gives a woman more body fat than a man of the same build, and her own ranges', () => {
    const woman = metricsOf(60, 520, { sex: 'female', age: 35, heightCm: 163, athlete: false });
    const man = metricsOf(60, 520, { sex: 'male', age: 35, heightCm: 163, athlete: false });
    assert.ok(woman.bodyFatPct! > man.bodyFatPct! + 5);
    assert.deepEqual(rangesFor('female', 35).bodyFatPct, [21, 32]);
    assert.deepEqual(rangesFor('male', 65).bodyFatPct, [13, 24]);
    // Weight from BMI 18.5–25 at their height (5 ft 6 in: about 117–154 lb), for adults only.
    assert.deepEqual(rangesFor('male', 62, 167.6).weightKg, [51.6, 69.7]);
    assert.equal(rangesFor('male', 12, 150).weightKg, undefined);
    assert.deepEqual([rangesFor('male', 62).skeletalMusclePct, rangesFor('female', 40).subcutaneousFatPct, rangesFor('female', 40).proteinPct], [[49, 59], [18.5, 26.7], [16, 20]]);
  });

  it('uses the athlete curve when asked, which reads less fat', () => {
    const p = { sex: 'male' as const, age: 30, heightCm: 180, athlete: false };
    assert.ok(bodyFatPct(80, 450, { ...p, athlete: true }) < bodyFatPct(80, 450, p));
  });

  it('works out only BMI with shoes on (no resistance)', () => {
    const m = metricsOf(70, null, standIn);
    assert.equal(m.bmi, 24.2);
    assert.equal(m.bodyFatPct, null);
    assert.equal(m.metabolicAge, null);
  });

  it('counts age in whole years, birthdays included', () => {
    assert.equal(ageOn('1980-12-15', '2026-12-14'), 45);
    assert.equal(ageOn('1980-12-14', '2026-12-14'), 46);
    assert.equal(ageOn('2000-02-29', '2026-02-28'), 25);
  });
  it('works nothing out under 18: the formulas are for adults', () => {
    const m = metricsOf(40, 520, { sex: 'female', age: 12, heightCm: 150, athlete: false });
    assert.equal(m.bodyFatPct, null);
    assert.equal(m.muscleKg, null);
    assert.equal(m.bmi, 17.8);
    assert.notEqual(metricsOf(40, 520, { sex: 'female', age: 18, heightCm: 150, athlete: false }).bodyFatPct, null);
  });
});
