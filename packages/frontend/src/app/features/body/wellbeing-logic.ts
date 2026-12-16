/**
 * Well-being goals and targets as the Body page shows them (docs/WELLBEING_PLAN.md, part 1). The numbers are
 * worked out by the backend (body/targets.ts); this turns them into words: each tile's number and line, and each
 * target's "Why this number?". Plain logic, tested by wellbeing-logic.spec.ts.
 */
import type { Unit } from './body-logic';

export type Goal = 'recomp' | 'lose_slowly' | 'gain' | 'steady' | 'active' | 'energy' | 'veg';
export type TargetKey = 'protein' | 'water' | 'movement' | 'strength' | 'balance' | 'veg' | 'sleep';
export type Basis =
  | { kind: 'per-kg'; perKg: [number, number]; weightKg: number; adjusted: boolean; older: boolean }
  | { kind: 'guide'; guide: 'adults' | 'children' | 'older' | 'general' }
  | { kind: 'own' }
  | { kind: 'ask-doctor' }
  | { kind: 'need-weigh-in' };

export interface Target {
  key: TargetKey;
  lo: number | null;
  hi: number | null;
  unit: 'g' | 'glasses' | 'min' | 'days' | 'servings' | 'hours';
  per: 'day' | 'week';
  main: boolean;
  perMeal?: [number, number];
  basis: Basis;
}

export interface Wellbeing {
  personId: number;
  canEdit: boolean;
  age: number;
  choices: Goal[];
  goal: { goal: Goal; started: string } | null;
  past: { goal: Goal; started: string; ended: string }[];
  targets: Target[];
  limits?: { protein: boolean; fluids: boolean; asked: boolean };
  overrides?: Partial<Record<TargetKey, number>>;
  sharedWithAdmins?: boolean;
  hasAccount: boolean;
}

export const GOAL_TEXT: Record<Goal, { icon: string; label: string; about: string }> = {
  recomp: { icon: '💪', label: 'Get stronger, same weight', about: 'Keep your weight about where it is while building muscle.' },
  lose_slowly: { icon: '🌿', label: 'Lose a little, slowly', about: 'A gentle pace that keeps your muscle.' },
  gain: { icon: '🍚', label: 'Put on a little weight', about: 'Eat enough, and build strength as you do.' },
  steady: { icon: '🧍', label: 'Stay steady on my feet', about: 'Leg strength and balance, so walking and stairs stay easy.' },
  active: { icon: '🚶', label: 'Move more every day', about: 'More walking, play, sport or tai chi.' },
  energy: { icon: '⚡', label: 'More energy', about: 'Water, sleep and moving through the day.' },
  veg: { icon: '🥦', label: 'More vegetables and fruit', about: 'Five servings a day, a little at a time.' },
};

export const TARGET_TITLE: Record<TargetKey, string> = {
  protein: 'Protein', water: 'Water', movement: 'Moving', strength: 'Strength', balance: 'Balance', veg: 'Fruit & veg', sleep: 'Sleep',
};

/** The word after a number: "glasses", "min", "days"… (singular for 1). */
const UNIT_WORD: Record<Target['unit'], [string, string]> = {
  g: ['g', 'g'], glasses: ['glass', 'glasses'], min: ['min', 'min'], days: ['day', 'days'], servings: ['serving', 'servings'], hours: ['hour', 'hours'],
};
export const unitWord = (unit: Target['unit'], n: number) => UNIT_WORD[unit][n === 1 ? 0 : 1];

const range = (lo: number, hi: number | null) => (hi == null || hi === lo ? `${lo}` : `${lo}–${hi}`);

/** What a tile shows: the number ("90–105 g") and the line under it ("a day · about 30–35 g a meal"). */
export function targetText(t: Target, unit: Unit): { big: string; small: string } {
  if (t.basis.kind === 'ask-doctor') return { big: 'Ask your doctor', small: 'then enter their number' };
  if (t.lo == null) return { big: '–', small: 'after your first weigh-in' };
  const big = `${range(t.lo, t.hi)} ${unitWord(t.unit, t.hi ?? t.lo)}`;
  const per = t.key === 'sleep' ? 'a night' : t.per === 'day' ? 'a day' : 'a week';
  let extra = '';
  if (t.perMeal) extra = ` · about ${range(t.perMeal[0], t.perMeal[1])} g a meal`;
  else if (t.key === 'water') extra = unit === 'lb' ? ' · 8 oz each' : ' · 250 ml each';
  return { big, small: per + extra };
}

/** "Why this number?" in a sentence or two. weight: how the person's weight is written ("142.6 lb"). */
export function whyText(t: Target, weight: (kg: number) => string): string {
  const b = t.basis;
  if (b.kind === 'own') return 'The number you entered.';
  if (b.kind === 'ask-doctor') {
    return 'You said a doctor asked you to limit this, so HomeHub doesn’t suggest a number. Enter the one they gave you.';
  }
  if (b.kind === 'need-weigh-in') return 'This is worked out from your weight. It appears after your first weigh-in.';
  if (b.kind === 'per-kg') {
    const w = weight(b.weightKg);
    if (t.key === 'water') {
      return `About ${b.perKg[0]}–${b.perKg[1]} ml from drinks for each kg you weigh (${w}). More on hot days and after exercise.`;
    }
    let s = `${b.perKg[0]}–${b.perKg[1]} g for each kg ` + (b.adjusted
      ? `of ${w}, the weight at a BMI of 25 for your height, so it isn’t pushed up by body fat.`
      : `you weigh (${w}, your recent weight).`);
    s += b.older ? ' From 65, at least 1.2 g per kg helps keep muscle.' : ' That’s the range usually suggested for adults building or keeping muscle.';
    return s;
  }
  const child = b.guide === 'children';
  switch (t.key) {
    case 'water':
      return child ? 'What’s usually suggested from drinks at this age.' : 'A common starting point until HomeHub has your weight.';
    case 'movement':
      return child
        ? 'At least 60 minutes a day of active play or sport, for ages 6 to 17.'
        : `At least 150 minutes a week of moderate movement, such as brisk walking or tai chi${t.hi ? '; up to 300 helps more' : ''}.`;
    case 'strength':
      return child
        ? 'Muscle- and bone-strengthening, such as climbing, jumping or sport, on 3 days a week, as part of the 60 minutes.'
        : 'Muscle-strengthening on 2 or more days a week: bands, weights, sit-to-stands, or push-ups against a wall.';
    case 'balance':
      return 'Balance practice on 3 days a week helps prevent falls. Tai chi counts.';
    case 'veg':
      return 'Five servings of fruit and vegetables a day. A serving is about a handful.';
    case 'sleep':
      return child ? 'What’s usually suggested for this age.' : 'What’s usually suggested for adults your age.';
    default:
      return '';
  }
}

/** "Since Dec 16" / "Since Dec 16, 2025". */
export function sinceText(day: string, now = new Date()): string {
  const d = new Date(`${day}T12:00:00`);
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return `Since ${d.toLocaleDateString('en-US', opts)}`;
}
