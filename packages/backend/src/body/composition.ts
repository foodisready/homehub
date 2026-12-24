/**
 * Body composition from a weigh-in: the 13 measures the Renpho app shows, worked out from what the bathroom
 * scale actually measures (weight, and the resistance between the feet pads) and the person's profile.
 *
 * Body fat and the measures derived from it use the coefficients of renpho-escs20m's body_metrics.py, which
 * were fitted to the values Renpho's own app and scales show:
 *   https://github.com/ronnnnnnnnnnnnn/renpho-escs20m (src/renpho_escs20m/body_metrics.py)
 *   MIT License, Copyright (c) 2026 Ron. Permission is hereby granted, free of charge, to any person obtaining
 *   a copy of this software and associated documentation files (the "Software"), to deal in the Software
 *   without restriction, including without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions: The above copyright notice and this permission
 *   notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED
 *   "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
 * Body fat uses its algorithm 0x04: the weigh-ins the family's Renpho app left on this scale (ES-CS20M,
 * 2026-12-14) match it, not 0x03.
 *
 * Three are HomeHub's own, and only rough, since a foot-to-foot scale can't measure them: subcutaneous fat,
 * visceral fat (from fat mass for height, age and sex) and metabolic age (the age at which the average
 * person of this weight, height and sex burns what this BMR does, by Mifflin–St Jeor). Everything here is
 * for trends: Renpho's own formulas are secret, so numbers can differ from its app.
 */

export type Sex = 'male' | 'female';

export interface Profile { sex: Sex; age: number; heightCm: number; athlete: boolean }

export interface Metrics {
  bmi: number;
  bodyFatPct: number | null;
  fatFreeKg: number | null;
  waterPct: number | null;
  skeletalMusclePct: number | null;
  muscleKg: number | null;
  boneKg: number | null;
  proteinPct: number | null;
  subcutaneousFatPct: number | null;
  visceralFat: number | null;
  bmr: number | null;
  metabolicAge: number | null;
}

/** Healthy bands, for the app's range bars: [low, high]. weightKg (BMI 18.5–25 at their height) only for adults. */
export interface Ranges {
  bmi: [number, number]; bodyFatPct: [number, number]; waterPct: [number, number]; visceralFat: [number, number];
  skeletalMusclePct: [number, number]; proteinPct: [number, number]; subcutaneousFatPct: [number, number];
  weightKg?: [number, number];
}

/** Half up, like the app: 22.45 → 22.5. */
const round = (x: number, digits = 1) => { const s = 10 ** digits; return Math.floor(x * s + 0.5) / s; };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Whole years on `today` (YYYY-MM-DD both): a birthday later this year doesn't count yet. */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** The Renpho app counts height in whole centimetres. */
const metres = (heightCm: number) => Math.trunc(heightCm) / 100;

export const bmiOf = (weightKg: number, heightCm: number) => round(weightKg / metres(heightCm) ** 2);

/** Body fat %, from impedance (algorithm 0x04). The athlete curve leaves impedance out, as Renpho's does. */
export function bodyFatPct(weightKg: number, resistance: number, p: Profile): number {
  const bmi = weightKg / metres(p.heightCm) ** 2;
  const [cBmi, cAge, cInt] = p.sex === 'male'
    ? (p.athlete ? [0.7678, 0.0292, -6.5417] : [1.524, 0.103, -21.992])
    : (p.athlete ? [0.9310, 0.0326, -4.5527] : [1.545, 0.097, -12.689]);
  let bf = cBmi * bmi + cAge * p.age + cInt;
  if (!p.athlete) bf -= 500 / resistance;
  return clamp(round(bf), 1, 60);
}

/** All 13 (with weight, which the reading has). Without resistance (shoes on) only BMI can be worked out. */
/** Body composition is worked out from this age; younger, a weigh-in has weight and BMI only. */
export const ADULT_AGE = 18;

export function metricsOf(weightKg: number, resistance: number | null, p: Profile): Metrics {
  const bmi = bmiOf(weightKg, p.heightCm);
  const none: Metrics = {
    bmi, bodyFatPct: null, fatFreeKg: null, waterPct: null, skeletalMusclePct: null, muscleKg: null, boneKg: null,
    proteinPct: null, subcutaneousFatPct: null, visceralFat: null, bmr: null, metabolicAge: null,
  };
  // The formulas are fitted to adults: under 18 they'd be wrong, and children aren't shown body fat (docs/WELLBEING_PLAN.md).
  if (p.age < ADULT_AGE) return none;
  if (!resistance || resistance <= 0 || weightKg <= 0) return none;

  const male = p.sex === 'male';
  const bf = bodyFatPct(weightKg, resistance, p);
  const fatKg = bf * weightKg / 100;
  const pick = (m: [number, number], f: [number, number]) => (male ? m : f);
  const fromFat = ([c, k]: [number, number]) => round(c + k * bf);

  const softLeanPct = fromFat(pick([94.992, -0.94969], [93.988, -0.93960]));
  const softLeanKg = clamp(round(weightKg * softLeanPct / 100, 2), 3.75, 110);
  const boneKg = clamp(round(weightKg - softLeanKg - fatKg, 2), 1, 7);
  const [bmrC, bmrK] = pick([372.7023, 430.9015], [370.5818, 359.6167]);
  const bmr = clamp(Math.round(bmrC + bmrK * boneKg), 900, 2500);

  return {
    bmi,
    bodyFatPct: bf,
    fatFreeKg: round(clamp(weightKg * (100 - bf) / 100, 5, 200)),
    waterPct: clamp(fromFat(pick([72.202, -0.72223], [68.651, -0.68725])), 20, 80),
    skeletalMusclePct: clamp(fromFat(pick([64.713, -0.65508], [58.390, -0.58654])), 17.5, 70),
    muscleKg: round(weightKg - boneKg - fatKg),
    boneKg: round(boneKg),
    proteinPct: clamp(fromFat(pick([22.787, -0.22735], [25.340, -0.30245])), 5, 24),
    subcutaneousFatPct: subcutaneousFat(bf, p.sex),
    visceralFat: visceralFat(fatKg, p),
    bmr,
    metabolicAge: metabolicAge(bmr, weightKg, p),
  };
}

/** Rough: most body fat lies under the skin; men carry more of the rest around the organs than women do. */
export const subcutaneousFat = (bodyFat: number, sex: Sex) => round(bodyFat * (sex === 'male' ? 0.88 : 0.92));

/**
 * Rough visceral fat rating, 1–30 (12 and under is the healthy band scales use). It rises with fat mass for
 * height (fat mass index), from age 30, and more in men. A lean adult comes out 1–6, an obese one 13+.
 */
export function visceralFat(fatKg: number, p: Profile): number {
  const fmi = fatKg / metres(p.heightCm) ** 2;
  const rating = (fmi - (p.sex === 'male' ? 3 : 5)) * 1.6 + Math.max(0, p.age - 30) * 0.1 + (p.sex === 'male' ? 1 : 0);
  return clamp(Math.round(rating), 1, 30);
}

/** The age at which the average person of this weight, height and sex has this BMR (Mifflin–St Jeor). */
export function metabolicAge(bmr: number, weightKg: number, p: Profile): number {
  const byAge0 = 10 * weightKg + 6.25 * p.heightCm + (p.sex === 'male' ? 5 : -161);
  return clamp(Math.round((byAge0 - bmr) / 5), 12, 90);
}

/**
 * Healthy bands. Body fat by age and sex from Gallagher et al. 2000 (Am J Clin Nutr 72:694), under 20 as
 * 20–39; body water, skeletal muscle, protein and fat under the skin as smart scales commonly give them (Renpho's
 * standard bands); BMI by the WHO, and weight as BMI 18.5–25 at the person's height (adults only); visceral fat
 * 1–12 as scales rate it.
 */
export function rangesFor(sex: Sex, age: number, heightCm?: number | null): Ranges {
  const male = sex === 'male';
  const fat: [number, number] = male
    ? (age < 40 ? [8, 19] : age < 60 ? [11, 21] : [13, 24])
    : (age < 40 ? [21, 32] : age < 60 ? [23, 33] : [24, 35]);
  const m2 = heightCm ? metres(heightCm) ** 2 : 0;
  return {
    bmi: [18.5, 25], bodyFatPct: fat, waterPct: male ? [50, 65] : [45, 60], visceralFat: [1, 12],
    skeletalMusclePct: male ? [49, 59] : [40, 50], proteinPct: [16, 20], subcutaneousFatPct: male ? [8.6, 16.7] : [18.5, 26.7],
    ...(m2 && age >= ADULT_AGE ? { weightKg: [Math.round(18.5 * m2 * 10) / 10, Math.round(25 * m2 * 10) / 10] as [number, number] } : {}),
  };
}
