/**
 * Well-being goals and the daily or weekly targets worked out from them (docs/WELLBEING_PLAN.md, part 1).
 * Pure: no database. Every target says what it came from (`basis`), so the app can show "Why this number?".
 *
 * Sources, kept general on purpose (education, not treatment):
 * - Protein: about 1.2–1.6 g per kg for adults building or keeping muscle, 1.6–2.0 while losing weight (sports-nutrition
 *   position stands);
 *   at least 1.0–1.2 g/kg from 65 (the PROT-AGE group's advice for older adults). Above a BMI of 30 it's worked
 *   out from the weight at a BMI of 25, so it isn't inflated by fat mass.
 * - Water from drinks: about 30–35 ml per kg for adults; for children, by age (US dietary reference intakes).
 * - Movement and strength: 150+ minutes of moderate activity and 2+ strength days a week for adults, 60 minutes a
 *   day and 3 strength days for 6–17 year olds, balance practice 3 days a week from 65 (WHO / US activity
 *   guidelines).
 * - Fruit and vegetables: 5 servings a day. Sleep: by age (AASM / National Sleep Foundation).
 */

import { ADULT_AGE } from './composition';

export const GOALS = ['recomp', 'lose_slowly', 'gain', 'steady', 'active', 'energy', 'veg'] as const;
export type Goal = typeof GOALS[number];
export type TargetKey = 'protein' | 'water' | 'movement' | 'strength' | 'balance' | 'veg' | 'sleep';

/** Goals start at this age; weight-based goals (and any protein number) at ADULT. */
export const MIN_AGE = 6;
export const ADULT = ADULT_AGE;
const OLDER = 65;

interface GoalDef { adultsOnly: boolean; main: TargetKey[] }
export const GOAL_DEFS: Record<Goal, GoalDef> = {
  recomp: { adultsOnly: true, main: ['protein', 'strength', 'movement'] },
  lose_slowly: { adultsOnly: true, main: ['protein', 'veg', 'movement'] },
  gain: { adultsOnly: true, main: ['protein', 'strength'] },
  steady: { adultsOnly: true, main: ['protein', 'strength', 'balance', 'movement'] },
  active: { adultsOnly: false, main: ['movement', 'strength', 'water'] },
  energy: { adultsOnly: false, main: ['water', 'sleep', 'movement'] },
  veg: { adultsOnly: false, main: ['veg', 'water'] },
};
const ORDER: TargetKey[] = ['protein', 'water', 'movement', 'strength', 'balance', 'veg', 'sleep'];

/** The goals someone this age may pick: none under 6, no weight-based ones under 18. */
export function goalsFor(age: number): Goal[] {
  if (age < MIN_AGE) return [];
  return GOALS.filter((g) => age >= ADULT || !GOAL_DEFS[g].adultsOnly);
}

export type Unit = 'g' | 'glasses' | 'min' | 'days' | 'servings' | 'hours';
export type Basis =
  | { kind: 'per-kg'; perKg: [number, number]; weightKg: number; adjusted: boolean; older: boolean }
  | { kind: 'guide'; guide: 'adults' | 'children' | 'older' | 'general' }
  /** A number the person entered ("my doctor gave me a different number"). */
  | { kind: 'own' }
  /** A doctor limits this: HomeHub shows no number until the person enters theirs. */
  | { kind: 'ask-doctor' }
  /** Worked out from weight, and there's no recent weigh-in yet. */
  | { kind: 'need-weigh-in' };

export interface Target {
  key: TargetKey;
  /** null when there's no number to show (ask-doctor, need-weigh-in). */
  lo: number | null;
  hi: number | null;
  unit: Unit;
  per: 'day' | 'week';
  /** The goal's own targets come first and show as tiles; the rest are "also good for you". */
  main: boolean;
  /** Protein only: the day's range spread over three meals. */
  perMeal?: [number, number];
  basis: Basis;
}

export interface Limits { protein: boolean; fluids: boolean }
export type Overrides = Partial<Record<TargetKey, number>>;
export interface TargetInput {
  goal: Goal;
  age: number;
  heightCm: number;
  /** Recent morning weight (body/wellbeing.ts), or null with no weigh-in in the last 90 days. */
  weightKg: number | null;
  limits: Limits;
  overrides: Overrides;
}

const round5 = (g: number) => Math.round(g / 5) * 5;
const GLASS_ML = 250;
/** Water by weight stops growing here: very heavy people aren't told to drink gallons. */
const WATER_MAX_ML = 4000;

export function targetsFor(input: TargetInput): Target[] {
  const { goal, age } = input;
  const child = age < ADULT;
  const older = age >= OLDER;
  const def = GOAL_DEFS[goal];
  const keys = ORDER.filter((k) => {
    if (k === 'protein') return !child;
    if (k === 'balance') return !child && (goal === 'steady' || older);
    return true;
  });
  const main = (k: TargetKey) => def.main.includes(k);
  const out = keys.map((k) => target(k, input, child, older, main(k)));
  // The goal's own targets first, in the order the goal lists them.
  return [
    ...def.main.map((k) => out.find((t) => t.key === k)).filter((t): t is Target => !!t),
    ...out.filter((t) => !t.main),
  ];
}

function target(key: TargetKey, input: TargetInput, child: boolean, older: boolean, main: boolean): Target {
  const own = input.overrides[key];
  const base = (lo: number | null, hi: number | null, unit: Unit, per: 'day' | 'week', basis: Basis): Target =>
    ({ key, lo, hi, unit, per, main, basis });
  const unitOf: Record<TargetKey, [Unit, 'day' | 'week']> = {
    protein: ['g', 'day'], water: ['glasses', 'day'], movement: child ? ['min', 'day'] : ['min', 'week'],
    strength: ['days', 'week'], balance: ['days', 'week'], veg: ['servings', 'day'], sleep: ['hours', 'day'],
  };
  const [unit, per] = unitOf[key];
  if (own != null) {
    const t = base(own, null, unit, per, { kind: 'own' });
    if (key === 'protein') t.perMeal = [round5(own / 3), round5(own / 3)];
    return t;
  }
  if ((key === 'protein' && input.limits.protein) || (key === 'water' && input.limits.fluids)) {
    return base(null, null, unit, per, { kind: 'ask-doctor' });
  }
  const { age, goal } = input;
  switch (key) {
    case 'protein': {
      if (input.weightKg == null) return base(null, null, unit, per, { kind: 'need-weigh-in' });
      let [lo, hi] = PROTEIN_PER_KG[goal];
      if (older) { lo = Math.max(lo, 1.2); hi = Math.max(hi, lo + 0.2); }
      const m = input.heightCm / 100;
      const adjusted = input.weightKg / (m * m) >= 30;
      const kg = adjusted ? 25 * m * m : input.weightKg;
      const t = base(round5(lo * kg), round5(hi * kg), unit, per,
        { kind: 'per-kg', perKg: [lo, Math.round(hi * 10) / 10], weightKg: Math.round(kg * 10) / 10, adjusted, older });
      t.perMeal = [round5((t.lo as number) / 3), round5((t.hi as number) / 3)];
      return t;
    }
    case 'water': {
      if (child) {
        const [lo, hi] = age < 9 ? [5, 5] : age < 14 ? [7, 8] : [8, 11];
        return base(lo, hi === lo ? null : hi, unit, per, { kind: 'guide', guide: 'children' });
      }
      if (input.weightKg == null) return base(8, 10, unit, per, { kind: 'guide', guide: 'general' });
      const glasses = (mlPerKg: number) => Math.round(Math.min(WATER_MAX_ML, mlPerKg * input.weightKg!) / GLASS_ML);
      return base(glasses(30), glasses(35), unit, per,
        { kind: 'per-kg', perKg: [30, 35], weightKg: Math.round(input.weightKg * 10) / 10, adjusted: false, older });
    }
    case 'movement':
      if (child) return base(60, null, unit, per, { kind: 'guide', guide: 'children' });
      return base(150, goal === 'lose_slowly' || goal === 'active' ? 300 : null, unit, per,
        { kind: 'guide', guide: older ? 'older' : 'adults' });
    case 'strength':
      if (child) return base(3, null, unit, per, { kind: 'guide', guide: 'children' });
      return base(2, goal === 'recomp' || goal === 'gain' ? 3 : null, unit, per, { kind: 'guide', guide: older ? 'older' : 'adults' });
    case 'balance':
      return base(3, null, unit, per, { kind: 'guide', guide: older ? 'older' : 'adults' });
    case 'veg':
      return base(5, null, unit, per, { kind: 'guide', guide: child ? 'children' : 'adults' });
    case 'sleep': {
      const [lo, hi] = age < 13 ? [9, 12] : age < ADULT ? [8, 10] : older ? [7, 8] : [7, 9];
      return base(lo, hi, unit, per, { kind: 'guide', guide: child ? 'children' : older ? 'older' : 'adults' });
    }
  }
}

/** Grams of protein per kg a day, by goal (adults; raised to at least 1.2 from 65). */
const PROTEIN_PER_KG: Record<Goal, [number, number]> = {
  recomp: [1.4, 1.6],
  // Losing weight, more protein keeps the muscle: 1.6–2.2 g/kg is what studies of a calorie deficit support.
  lose_slowly: [1.6, 2.0],
  gain: [1.4, 1.6],
  steady: [1.2, 1.5],
  active: [1.2, 1.4],
  energy: [1.0, 1.2],
  veg: [1.0, 1.2],
};

/** The highest number someone may enter for each target, as a typo guard. */
export const OVERRIDE_MAX: Record<TargetKey, number> = {
  protein: 400, water: 30, movement: 2000, strength: 7, balance: 7, veg: 20, sleep: 14,
};
