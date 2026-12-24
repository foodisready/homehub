/**
 * The bathroom scale for Claude: "am I losing weight this month?", "what's my muscle mass in kg?", "how does
 * my body fat compare to last week?", whatever words are used. The rules (question.ts) answer the usual
 * questions at once; this is for the rest. Read only, and only the asker's own weigh-ins: from Chat, the
 * signed-in person's; from a speaker, whoever weighed in during the last 15 minutes.
 */
import { getDb } from '../db';
import { homeToday, isMorning, latestOf, personRowById, type PersonRow } from './body';
import { ADULT_AGE, ageOn, metricsOf, rangesFor, type Metrics, type Profile } from './composition';

export const BODY_TOOL = {
  type: 'function',
  function: {
    name: 'get_body_measurements',
    description: 'The asker’s weigh-ins on the household’s bathroom scale: weight (kg and lb), BMI, body fat, fat-free weight, muscle mass, '
      + 'skeletal muscle, body water, protein, bone mass, resting calories (BMR), metabolic age, fat under the skin and visceral fat; '
      + 'each with where it stood a week, a month and three months before and at the first weigh-in, healthy ranges, and weekly averages '
      + 'for trends. Use for any question about their weight or body, including how they are doing or progressing. Only the person '
      + 'asking: never someone else’s.',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'How many days of weekly averages to include (default 90, at most 365).' },
      },
    },
  },
} as const;

const VOICE_RECENT_MS = 15 * 60_000;
const DAY = 86_400_000;
const LB = 2.20462;
const r1 = (x: number) => Math.round(x * 10) / 10;

type Key = 'weightKg' | keyof Metrics;
const KEYS: Key[] = ['weightKg', 'bmi', 'bodyFatPct', 'fatFreeKg', 'muscleKg', 'skeletalMusclePct', 'waterPct', 'proteinPct', 'boneKg',
  'bmr', 'metabolicAge', 'subcutaneousFatPct', 'visceralFat'];

interface Row { at: string; weight_kg: number; resistance: number | null }
interface Point { at: string; values: Partial<Record<Key, number>> }

function whoIsAsking(who: string): PersonRow | { error: string } {
  const userId = /^user:(\d+)$/.exec(who)?.[1];
  if (userId) {
    const p = getDb().prepare('SELECT * FROM body_people WHERE user_id = ?').get(Number(userId)) as PersonRow | undefined;
    return p ?? { error: 'This person has no body profile linked to their account. They can set one up on the Body page (Profile → HomeHub account).' };
  }
  if (who === 'voice') {
    const since = new Date(Date.now() - VOICE_RECENT_MS).toISOString();
    const recent = getDb().prepare('SELECT person_id FROM weigh_ins WHERE person_id IS NOT NULL AND at >= ? ORDER BY at DESC LIMIT 1')
      .get(since) as { person_id: number } | undefined;
    const p = recent ? personRowById(recent.person_id) : undefined;
    if (p) return p;
  }
  return { error: 'HomeHub can’t tell who is asking. They can ask in Chat while signed in, or step on the scale first.' };
}

/** A weigh-in's measures, today's profile (as the Body page shows them). Barefoot ones only have body fat and the rest. */
function pointOf(r: Row, profile: Profile): Point {
  const m = metricsOf(r.weight_kg, r.resistance, profile);
  const values: Partial<Record<Key, number>> = { weightKg: r1(r.weight_kg) };
  for (const k of KEYS) if (k !== 'weightKg' && m[k] != null) values[k] = m[k]!;
  return { at: r.at, values };
}

/** The latest weigh-in at or before `ms` that has `key`, if any. */
function asOf(points: Point[], ms: number, key: Key): Point | undefined {
  for (let i = points.length - 1; i >= 0; i--) if (Date.parse(points[i].at) <= ms && points[i].values[key] != null) return points[i];
  return undefined;
}

export function runBodyTool(args: Record<string, unknown>, who: string): unknown {
  const person = whoIsAsking(who);
  if ('error' in person) return person;
  const latest = latestOf(person);
  if (!latest) return { name: person.name, error: 'No weigh-ins yet. Step on the scale barefoot.' };
  const age = ageOn(person.birth_date, homeToday());
  const profile: Profile = { sex: person.sex, age, heightCm: person.height_cm, athlete: !!person.athlete };
  const rows = getDb().prepare('SELECT at, weight_kg, resistance FROM weigh_ins WHERE person_id = ? ORDER BY at, id').all(person.id) as Row[];
  const points = rows.map((r) => pointOf(r, profile));
  const now = Date.parse(points[points.length - 1].at);

  // Each measure: now, and before, so the model can tell how it moved.
  const measures: Record<string, unknown> = {};
  for (const key of KEYS) {
    const last = asOf(points, now, key);
    if (!last) continue;
    // Before: morning with morning (or evening with evening) when one is within a day and a half.
    const then = (ms: number) => {
      const alike = points.filter((p) => p !== last && p.values[key] != null && isMorning(p.at) === isMorning(last.at) && Math.abs(Date.parse(p.at) - ms) <= 1.5 * DAY)
        .sort((a, b) => Math.abs(Date.parse(a.at) - ms) - Math.abs(Date.parse(b.at) - ms))[0];
      const p = alike ?? asOf(points, ms, key);
      return p && p !== last ? { at: p.at, value: p.values[key] } : undefined;
    };
    const first = points.find((p) => p.values[key] != null);
    measures[key] = {
      now: last.values[key], at: last.at,
      weekBefore: then(now - 7 * DAY), monthBefore: then(now - 30 * DAY), threeMonthsBefore: then(now - 90 * DAY),
      first: first && first !== last ? { at: first.at, value: first.values[key] } : undefined,
    };
  }

  // Weekly averages, so one heavy morning doesn't read as a trend.
  const days = Math.min(365, Math.max(7, Number(args.days) || 90));
  const weeks = new Map<number, Point[]>();
  for (const p of points) {
    const ago = Math.floor((now - Date.parse(p.at)) / (7 * DAY));
    if (ago * 7 < days) weeks.set(ago, [...(weeks.get(ago) ?? []), p]);
  }
  // Mornings and evenings both: weekly averages are of the mornings, the steadier ones.
  const mornings = points.filter((p) => isMorning(p.at)).length;
  const morningAverages = mornings > 0 && mornings < points.length;
  const avg = (all: Point[], k: Key) => {
    const ps = morningAverages && all.some((p) => isMorning(p.at)) ? all.filter((p) => isMorning(p.at)) : all;
    const v = ps.map((p) => p.values[k]).filter((x): x is number => x != null);
    return v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : undefined;
  };
  const weekly = [...weeks.entries()].sort((a, b) => b[0] - a[0]).map(([ago, ps]) => ({
    weekEnding: new Date(now - ago * 7 * DAY).toISOString().slice(0, 10), weighIns: ps.length,
    weightKg: avg(ps, 'weightKg'), bodyFatPct: avg(ps, 'bodyFatPct'), muscleKg: avg(ps, 'muscleKg'), waterPct: avg(ps, 'waterPct'), visceralFat: avg(ps, 'visceralFat'),
  }));

  return {
    name: person.name,
    unitTheyUse: person.unit,
    poundsPerKg: LB,
    profile: { sex: person.sex, age, heightCm: person.height_cm },
    weighIns: points.length,
    measures,
    ...(age < ADULT_AGE ? {
      under18: 'Body fat, muscle and the other measures aren’t worked out under 18 (the formulas are for adults), so there is weight '
        + '(and BMI, which for children is read by age percentile, not the adult range) only. Don’t estimate body composition, '
        + 'suggest losing weight, or compare with adult ranges; for growth, point to their doctor.',
    } : { healthyRanges: rangesFor(person.sex, age, person.height_cm) }),
    weekly,
    weeklyAveragesAreMornings: morningAverages,
    note: 'Times are UTC: say dates in the home’s time zone. Weights and masses are kg: give them in unitTheyUse unless asked. '
      + 'bmr is kcal a day; visceralFat is a 1–30 rating, 1–12 usual. Everything after weight is worked out from weight and the '
      + 'resistance through bare feet (a weigh-in in shoes has weight and BMI only): good for trends over weeks, not exact, and a '
      + 'day’s change is mostly water. Evenings run 0.5–1.5 kg above mornings with food and water: compare morning with morning; '
      + 'when weeklyAveragesAreMornings, the weekly averages are of the morning weigh-ins only. Not medical advice.',
  };
}
