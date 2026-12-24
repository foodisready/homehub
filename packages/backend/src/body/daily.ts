import { getDb } from '../db';
import type { Lang } from '../language/lang';
import type { MessageId } from '../messages/catalog';
import { say } from '../messages/say';
import { BodyError } from './body';
import { FIBRE_FOODS, PROTEIN_FOODS, PROTEIN_G, SIZE_TIMES, proteinGrams, type FoodKey, type Size } from './nutrition';
import { ADULT, type Goal, type Target, type TargetKey } from './targets';

/**
 * One question a day, and the weekly ring (docs/WELLBEING_PLAN.md, part 2). Each person with a goal is asked one
 * small question a day, picked by rules: what their goal is about first, then whatever's been asked least this
 * week, never the same one two days running. It's answered with a tap (or, later, a word to the speaker), and
 * "One more?" offers another, up to three a day. "Skip today" ends the day's questions.
 *
 * The weekly ring counts, Monday to Sunday, how the answers went: "Protein at a meal 3 of 4", "112 of 150 min".
 * A day with no answer is just grey: nothing resets. A doctor's limit on protein or fluids means those aren't asked.
 *
 * Who sees and answers: whoever may change the goal (body/wellbeing.ts checks it before calling these).
 */

export type Topic = 'protein' | 'water' | 'movement' | 'strength' | 'balance' | 'veg' | 'sleep' | 'sugary' | 'fibre' | 'alcohol' | 'stress' | 'energy';
export type AnswerKind = 'foods' | 'count' | 'minutes' | 'yesno' | 'sleep' | 'amount' | 'scale';

export interface QuestionDef {
  id: string;
  topic: Topic;
  kind: AnswerKind;
  /** The day the answer is about. */
  about: 'today' | 'yesterday';
  adultsOnly?: boolean;
  /** Asked at most once a week. */
  weekly?: boolean;
  foods?: readonly FoodKey[];
  /** The most a count can be. */
  max?: number;
}

export const QUESTIONS: readonly QuestionDef[] = [
  { id: 'protein_breakfast', topic: 'protein', kind: 'foods', about: 'today', foods: PROTEIN_FOODS },
  { id: 'protein_lunch', topic: 'protein', kind: 'foods', about: 'yesterday', foods: PROTEIN_FOODS },
  { id: 'protein_dinner', topic: 'protein', kind: 'foods', about: 'yesterday', foods: PROTEIN_FOODS },
  { id: 'water', topic: 'water', kind: 'count', about: 'yesterday', max: 12 },
  { id: 'movement', topic: 'movement', kind: 'minutes', about: 'yesterday' },
  { id: 'strength', topic: 'strength', kind: 'yesno', about: 'yesterday' },
  { id: 'balance', topic: 'balance', kind: 'yesno', about: 'yesterday' },
  { id: 'veg', topic: 'veg', kind: 'count', about: 'yesterday', max: 8 },
  { id: 'sleep', topic: 'sleep', kind: 'sleep', about: 'today' },
  { id: 'sugary', topic: 'sugary', kind: 'amount', about: 'yesterday' },
  { id: 'fibre', topic: 'fibre', kind: 'foods', about: 'yesterday', foods: FIBRE_FOODS },
  { id: 'alcohol', topic: 'alcohol', kind: 'amount', about: 'yesterday', adultsOnly: true, weekly: true },
  { id: 'stress', topic: 'stress', kind: 'scale', about: 'today', adultsOnly: true, weekly: true },
  { id: 'energy', topic: 'energy', kind: 'scale', about: 'today' },
];
const byId = new Map(QUESTIONS.map((q) => [q.id, q]));

/** Topics that go with a goal beyond its targets (lowering visceral fat: sugary drinks, fibre, alcohol, stress). */
const GOAL_EXTRAS: Record<Goal, Topic[]> = {
  recomp: [], gain: [], steady: [], active: ['energy'],
  lose_slowly: ['sugary', 'fibre', 'alcohol', 'stress'],
  energy: ['energy', 'sugary'],
  veg: ['fibre'],
};

/** Questions a day at most: the first, and two "One more?". */
export const MAX_A_DAY = 3;
/** Minutes in one answer at most. */
const MAX_MINUTES = 600;

/**
 * "What did you do yesterday?": the app asks moving, strength and balance in one question, each thing done tapped,
 * with minutes for the timed ones (strength just tapped). Walking, tai chi and sport count as moving minutes; tai
 * chi and stretching as balance practice; strength as a strength day. Nothing tapped is a rest day. The answer is
 * saved on each of the three questions the person is asked (the others as filled in), so the ring counts them.
 */
export const ACTIVITIES = ['walk', 'stretch', 'taichi', 'strength', 'sport'] as const;
export type ActivityKey = typeof ACTIVITIES[number];
export type Activity = Partial<Record<ActivityKey, number>>;
const MOVING: readonly ActivityKey[] = ['walk', 'taichi', 'sport'];
const BALANCING: readonly ActivityKey[] = ['taichi', 'stretch'];
/** The questions "What did you do yesterday?" answers. Their ids are their topics. */
export const ACTIVITY_TOPICS: readonly Topic[] = ['movement', 'strength', 'balance'];

export type Answer =
  | { foods: string[]; sizes?: Partial<Record<string, Size>>; note?: string } | { none: true } | { n: number }
  | { minutes: number; activity?: Activity } | { yes: boolean; activity?: Activity }
  | { sleep: 'well' | 'ok' | 'badly'; hours?: number } | { skipped: true };

/** Hours of sleep in an answer, at most (to the half hour). */
const MAX_SLEEP_HOURS = 14;

interface AnswerRow { id: number; person_id: number; asked_day: string; day: string; topic: Topic; question_id: string; answer: string; via: string; at: string }

/** `serving`: one serving of a food, as its grams count it ("palm-sized piece"). */
export interface Choice { key: string; label: string; serving?: string; grams?: number }
export interface QuestionView {
  id: string;
  topic: Topic;
  kind: AnswerKind;
  text: string;
  /** Foods to tap (the person's usual ones first), or the answers to pick from. */
  choices: Choice[];
  max?: number;
  /** What one counts as: "A glass is 8 oz (250 ml)…". */
  hint?: string;
  /** Protein at a meal: the person's own aim for one meal, in grams, to set the running total beside. */
  aim?: [number, number];
  /** The day the answer is about: yesterday for "Protein at lunch yesterday?", so a meal photo's drinks go there too. */
  day: string;
  /** Protein at a meal: what this person usually has at it, to fill in with one tap ("Eggs, Oats · about 15 g"). */
  usual?: UsualMeal[];
  /** Moving, strength or balance: the app asks "What did you do yesterday?" instead, answered with `{ activity }`. */
  activity?: ActivityQuestion;
}
/** `ask`: how long, for the timed ones ("Walk: how long?"). */
export interface ActivityQuestion { text: string; hint: string; choices: { key: ActivityKey; label: string; ask?: string }[]; rest: string }
export interface UsualMeal { foods: string[]; sizes?: Partial<Record<string, Size>>; text: string; grams: number }
/** `value`: the answer itself ({ sleep: 'ok', hours: 6 }), so the app can add to it (hours to a sleep answer). */
export interface AnsweredView { questionId: string; topic: Topic; text: string; answer: string; value: Answer; reply: string }
export interface Today {
  question: QuestionView | null;
  answered: AnsweredView[];
  /** "Skip today" was tapped. */
  skipped: boolean;
  /** Home's today: the day Log a meal and the water count add to. */
  day: string;
  /** Glasses of water today so far, added to as they're drunk (+1); null when the goal doesn't ask about water. */
  water: { n: number; max: number } | null;
  /** The person's own targets, how far along today (or this week, for weekly ones): the Body page's Today card. */
  progress: Progress[];
}

/**
 * One target's progress (2026-12-21). `now` is what's been answered about today (protein from the meals logged,
 * glasses of water, servings of vegetables, last night's sleep in hours), or this week so far for a weekly target
 * (minutes moving, days of strength or balance); null when nothing's been said yet. `of` is the target's low end.
 */
export interface Progress {
  key: TargetKey;
  now: number | null;
  of: number | null;
  unit: Target['unit'];
  per: 'day' | 'week';
  /** Weekly targets: whether today has counted yet (moved, or did strength or balance today). */
  today?: boolean;
  /** Sleep: how it went, when said without hours. */
  sleep?: 'well' | 'ok' | 'badly';
}

export interface RingRow {
  topic: Topic;
  /** Each answer this week in order: met its target, or not (null: there's no target to meet, such as energy). */
  marks: (boolean | null)[];
  met: number;
  asked: number;
  /** Minutes or days added up this week, against the week's target. */
  total?: { n: number; of: number | null; unit: 'min' | 'days' };
  /** For 1-to-5 answers (energy, stress): their average. */
  average?: number;
  /** Protein: the grams a meal counts from (the low end of the meal's aim). */
  aim?: number;
  /** Protein: beside `marks`, meals not on target but close (two thirds of `aim` or more), shown half filled. */
  near?: boolean[];
  /** Protein: each meal answered, in order, with its grams ("Not really" is 0). */
  meals?: { day: string; questionId: string; grams: number }[];
  /** Protein: the meals' average, rounded to 5 g. */
  averageGrams?: number;
}
export interface Ring {
  from: string;
  to: string;
  /** Monday to Sunday: whether anything was answered that day (future days: null). */
  days: { day: string; answered: boolean | null }[];
  rows: RingRow[];
}

export interface DailyContext {
  personId: number;
  age: number;
  goal: Goal;
  targets: Target[];
  today: string;
}

// ── Days ─────────────────────────────────────────────────────────

const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
export const addDays = (day: string, n: number) => new Date(dayMs(day) + n * 86_400_000).toISOString().slice(0, 10);
/** The Monday of the week a day is in. */
export const mondayOf = (day: string) => addDays(day, -((new Date(dayMs(day)).getUTCDay() + 6) % 7));

// ── Reading answers ──────────────────────────────────────────────

function parse(s: string): Answer | null { try { return JSON.parse(s) as Answer; } catch { return null; } }

const isSkip = (r: AnswerRow) => { const a = parse(r.answer); return !!a && 'skipped' in a; };

function answersSince(personId: number, fromDay: string): AnswerRow[] {
  return getDb().prepare('SELECT * FROM wellbeing_answers WHERE person_id = ? AND asked_day >= ? ORDER BY asked_day, at')
    .all(personId, fromDay) as AnswerRow[];
}

const target = (ctx: DailyContext, key: TargetKey) => ctx.targets.find((t) => t.key === key);

/** Whether an answer met its target: null when there's none to meet. */
export function metOf(q: QuestionDef, a: Answer, targets: Target[]): boolean | null {
  if ('skipped' in a) return null;
  const t = (key: TargetKey) => targets.find((x) => x.key === key);
  switch (q.topic) {
    case 'protein': {
      if ('none' in a) return false;
      const per = t('protein')?.perMeal;
      return per && 'foods' in a ? proteinGrams(a.foods, a.sizes) >= per[0] : null;
    }
    case 'fibre': return 'foods' in a && a.foods.length > 0;
    case 'water': case 'veg': {
      const lo = t(q.topic)?.lo;
      return lo != null && 'n' in a ? a.n >= lo : null;
    }
    case 'movement': {
      const m = t('movement');
      if (!m?.lo || !('minutes' in a)) return null;
      // A day's share of a weekly target (150 → 30), or the whole of a daily one (children's 60).
      return a.minutes >= (m.per === 'day' ? m.lo : Math.round(m.lo / 5));
    }
    case 'strength': case 'balance': return 'yes' in a ? a.yes : null;
    case 'sleep': return 'sleep' in a ? a.sleep === 'well' : null;
    case 'sugary': case 'alcohol': return 'n' in a ? a.n === 0 : null;
    default: return null;
  }
}

// ── Picking today's question ─────────────────────────────────────

/** The topics this person may be asked about, and how much each matters to their goal (3 most). */
export function topicsFor(ctx: DailyContext): Map<Topic, number> {
  const out = new Map<Topic, number>();
  for (const t of ctx.targets) {
    // A doctor limits it: HomeHub doesn't nudge it either way.
    if (t.basis.kind === 'ask-doctor') continue;
    out.set(t.key, t.main ? 3 : 1);
  }
  for (const x of GOAL_EXTRAS[ctx.goal]) if (!out.has(x)) out.set(x, 2);
  if (!out.has('energy')) out.set('energy', 1);
  return out;
}

/** The same order for a day and a person, different from day to day, so ties don't always go the same way. */
function spread(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 1000 / 1000;
}

export function pickQuestion(ctx: DailyContext, rows = answersSince(ctx.personId, addDays(ctx.today, -6))): QuestionDef | null {
  // Filled in by hand isn't asked: it doesn't count towards the day's three, nor as asked the day before.
  const todays = rows.filter((r) => r.asked_day === ctx.today && r.via !== 'fill');
  if (todays.length >= MAX_A_DAY || todays.some(isSkip)) return null;
  // "Skip today" isn't an answer: the question it was on may come again tomorrow.
  rows = rows.filter((r) => !isSkip(r));
  const topics = topicsFor(ctx);
  const yesterday = addDays(ctx.today, -1);
  const monday = mondayOf(ctx.today);
  let best: { q: QuestionDef; score: number } | null = null;
  for (const q of QUESTIONS) {
    const weight = topics.get(q.topic);
    if (!weight || (q.adultsOnly && ctx.age < ADULT)) continue;
    if (rows.some((r) => r.question_id === q.id && (r.via === 'fill' ? r.asked_day === ctx.today : r.asked_day >= yesterday || q.weekly))) continue;
    if (todays.some((r) => r.topic === q.topic)) continue;
    const thisWeek = rows.filter((r) => r.topic === q.topic && r.asked_day >= monday).length;
    const score = weight * 10 - thisWeek * 4 + spread(`${ctx.personId}:${ctx.today}:${q.id}`) * 3;
    if (!best || score > best.score) best = { q, score };
  }
  return best?.q ?? null;
}

// ── Showing it ───────────────────────────────────────────────────

const label = (id: string, lang: Lang) => say(id as MessageId, lang);

/** The foods this person picked most in the last 60 days first, then the table's order. */
function usualFirst(personId: number, foods: readonly FoodKey[], today: string): FoodKey[] {
  const count = new Map<string, number>();
  for (const r of answersSince(personId, addDays(today, -60))) {
    const a = parse(r.answer);
    if (a && 'foods' in a) for (const f of a.foods) count.set(f, (count.get(f) ?? 0) + 1);
  }
  return [...foods].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
}

export function choicesFor(q: QuestionDef, personId: number, today: string, lang: Lang): Choice[] {
  switch (q.kind) {
    case 'foods': return usualFirst(personId, q.foods ?? [], today).map((f) => ({
      key: f, label: label(`wellbeing.food.${f}`, lang), serving: say(`wellbeing.serving.${f}` as MessageId, lang),
      ...(q.topic === 'protein' ? { grams: PROTEIN_G[f as keyof typeof PROTEIN_G] } : {}),
    }));
    case 'yesno': return [{ key: 'yes', label: say('wellbeing.a.yes', lang) }, { key: 'no', label: say('wellbeing.a.no', lang) }];
    case 'sleep': return (['well', 'ok', 'badly'] as const).map((k) => ({ key: k, label: say(`wellbeing.a.${k}`, lang) }));
    case 'amount': return [{ key: '0', label: say('wellbeing.a.none', lang) }, { key: '1', label: '1' }, { key: '2', label: '2+' }];
    // Each point in words, so it's clear which end is good: energy 5 is great, stress 5 is a lot.
    case 'scale': return [1, 2, 3, 4, 5].map((n) => ({ key: String(n), label: `${n} · ${say(`wellbeing.scale.${q.topic}.${SCALE_WORDS[n]}` as MessageId, lang)}` }));
    case 'minutes': return [0, 10, 20, 30, 45, 60, 90].map((n) => ({ key: String(n), label: n === 90 ? '90+' : String(n) }));
    case 'count': return Array.from({ length: (q.max ?? 8) + 1 }, (_, n) => ({ key: String(n), label: n === q.max ? `${n}+` : String(n) }));
  }
}

/** The points of a 1-to-5 answer, as their messages name them (wellbeing.scale.energy.four). */
const SCALE_WORDS = ['', 'one', 'two', 'three', 'four', 'five'];

/** Topics whose answer needs saying what one counts as (a serving, a glass, a drink). */
const HINTED: readonly Topic[] = ['protein', 'water', 'veg', 'movement', 'strength', 'balance', 'sleep', 'sugary', 'alcohol'];

export function questionView(q: QuestionDef, ctx: DailyContext, lang: Lang = 'en'): QuestionView {
  const aim = q.topic === 'protein' ? target(ctx, 'protein')?.perMeal : undefined;
  return {
    id: q.id, topic: q.topic, kind: q.kind, text: say(`wellbeing.q.${q.id}` as MessageId, lang),
    choices: choicesFor(q, ctx.personId, ctx.today, lang), ...(q.max ? { max: q.max } : {}),
    ...(HINTED.includes(q.topic) ? { hint: say(`wellbeing.hint.${q.topic}` as MessageId, lang) } : {}),
    ...(aim ? { aim } : {}),
    day: q.about === 'yesterday' ? addDays(ctx.today, -1) : ctx.today,
    ...(q.topic === 'protein' ? { usual: usualMeals(ctx.personId, q.id, ctx.today, lang) } : {}),
    ...(ACTIVITY_TOPICS.includes(q.topic) ? { activity: activityQuestion(lang) } : {}),
  };
}

export function activityQuestion(lang: Lang = 'en'): ActivityQuestion {
  return {
    text: say('wellbeing.q.activity', lang), hint: say('wellbeing.hint.activity', lang),
    choices: ACTIVITIES.map((k) => {
      const label = say(`wellbeing.act.${k}` as MessageId, lang);
      return { key: k, label, ...(k === 'strength' ? {} : { ask: say('wellbeing.act.how_long', lang, { what: label }) }) };
    }),
    rest: say('wellbeing.act.rest', lang),
  };
}

/** "Walk 30 min, Stretching 15 min, Strength"; a rest day with nothing in it. */
export function activityText(a: Activity, lang: Lang = 'en'): string {
  const done = ACTIVITIES.filter((k) => a[k] != null);
  if (!done.length) return say('wellbeing.act.rest', lang);
  return done.map((k) => say(`wellbeing.act.${k}` as MessageId, lang) + (k !== 'strength' && a[k] ? ` ${a[k]} min` : ''))
    .join(lang === 'yue' || lang === 'zh' ? '、' : ', ');
}

/** Reads `{ walk: 30, strength: 0 }`: things done, each with its minutes (0 when not said). */
export function readActivity(input: unknown): Activity {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BodyError('activity must be an object');
  const out: Activity = {};
  for (const [k, v] of Object.entries(input)) {
    if (!(ACTIVITIES as readonly string[]).includes(k) || !Number.isInteger(v) || (v as number) < 0 || (v as number) > MAX_MINUTES) {
      throw new BodyError('activity must be walk, stretch, taichi, strength or sport, each with 0 to 600 minutes');
    }
    out[k as ActivityKey] = v as number;
  }
  return out;
}

/** What one of the three questions makes of the activity. */
export function activityAnswer(topic: Topic, a: Activity): Answer {
  if (topic === 'movement') return { minutes: Math.min(MAX_MINUTES, MOVING.reduce((n, k) => n + (a[k] ?? 0), 0)), activity: a };
  if (topic === 'strength') return { yes: a.strength != null, activity: a };
  return { yes: BALANCING.some((k) => a[k] != null), activity: a };
}

/** A meal counts as usual once it's been had this many times in the last USUAL_DAYS. */
const USUAL_TIMES = 3;
const USUAL_DAYS = 42;

/**
 * What a person usually has at this meal: the same foods at the same sizes, three times or more in the last six
 * weeks, the most often first, two at most. Found from their answers, so it follows them as their habits change.
 */
export function usualMeals(personId: number, questionId: string, today: string, lang: Lang = 'en'): UsualMeal[] {
  const seen = new Map<string, { n: number; last: string; foods: string[]; sizes: Partial<Record<string, Size>> }>();
  const rows = getDb().prepare('SELECT answer, day FROM wellbeing_answers WHERE person_id = ? AND question_id = ? AND day >= ?')
    .all(personId, questionId, addDays(today, -USUAL_DAYS)) as { answer: string; day: string }[];
  for (const r of rows) {
    const a = parse(r.answer);
    if (!a || !('foods' in a) || !a.foods.length) continue;
    const foods = [...a.foods].sort();
    const sizes = a.sizes ?? {};
    const key = foods.map((f) => `${f}:${sizes[f as FoodKey] ?? ''}`).join(',');
    const had = seen.get(key);
    seen.set(key, { n: (had?.n ?? 0) + 1, last: had && had.last > r.day ? had.last : r.day, foods: a.foods, sizes });
  }
  return [...seen.values()].filter((m) => m.n >= USUAL_TIMES).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 2)
    .map((m) => {
      const answer = { foods: m.foods, ...(Object.keys(m.sizes).length ? { sizes: m.sizes } : {}) };
      return { ...answer, text: answerText(byId.get(questionId)!, answer, lang), grams: proteinGrams(m.foods, m.sizes) };
    });
}

/** The answer in words: "Eggs, Tofu", "6", "45 min", "Yes". */
export function answerText(q: QuestionDef, a: Answer, lang: Lang = 'en'): string {
  if ('skipped' in a) return '';
  if ('activity' in a && a.activity) return activityText(a.activity, lang);
  if ('none' in a) return say('wellbeing.a.not_really', lang);
  if ('foods' in a) {
    return a.foods.map((f) => label(`wellbeing.food.${f}`, lang) + (a.sizes?.[f] ? ` (${say(`wellbeing.size.${a.sizes[f]}` as MessageId, lang)})` : ''))
      .join(lang === 'yue' || lang === 'zh' ? '、' : ', ') + (a.note ? ` · ${a.note}` : '');
  }
  if ('minutes' in a) return `${a.minutes} min`;
  if ('yes' in a) return say(a.yes ? 'wellbeing.a.yes' : 'wellbeing.a.no', lang);
  if ('sleep' in a) return say(`wellbeing.a.${a.sleep}`, lang) + (a.hours != null ? ` · ${a.hours} h` : '');
  if (q.kind === 'amount') return a.n === 0 ? say('wellbeing.a.none', lang) : a.n >= 2 ? '2+' : '1';
  if (q.kind === 'scale') return `${a.n} · ${say(`wellbeing.scale.${q.topic}.${SCALE_WORDS[a.n]}` as MessageId, lang)}`;
  return String(a.n);
}

/**
 * What HomeHub says back, for the person themself (the app): the grams, and how it compares with their target.
 * `spoken` leaves out anything private (a target), for a speaker others may hear.
 */
export function replyFor(q: QuestionDef, a: Answer, ctx: DailyContext, ring: Ring | null, lang: Lang = 'en', spoken = false): string {
  if ('skipped' in a) return say('wellbeing.r.skipped', lang);
  const thanks = say('wellbeing.r.thanks', lang);
  if (spoken) return thanks;
  const met = metOf(q, a, ctx.targets);
  const row = ring?.rows.find((r) => r.topic === q.topic);
  const parts: string[] = [];
  if ('activity' in a && a.activity) {
    // Everything it counted toward this week: the minutes, then the strength days.
    const act = a.activity;
    const moving = ring?.rows.find((r) => r.topic === 'movement')?.total;
    const strength = ring?.rows.find((r) => r.topic === 'strength')?.total;
    if (!ACTIVITIES.some((k) => act[k] != null)) return say('wellbeing.r.rest', lang);
    if (moving && MOVING.some((k) => act[k] != null)) parts.push(say('wellbeing.r.minutes_week', lang, { n: moving.n }));
    if (strength?.of && act.strength != null) parts.push(say('wellbeing.r.strength_week', lang, { n: strength.n, of: strength.of }));
    return parts.length ? parts.join(' ') : thanks;
  }
  if (q.topic === 'protein' && 'foods' in a) {
    parts.push(say('wellbeing.r.protein', lang, { g: proteinGrams(a.foods, a.sizes) }));
    const per = target(ctx, 'protein')?.perMeal;
    if (met) parts.push(say('wellbeing.r.on_target', lang));
    else if (per) parts.push(say('wellbeing.r.meal_aim', lang, { lo: per[0], hi: per[1] }));
  } else if (q.topic === 'movement' && row?.total) {
    parts.push(say('wellbeing.r.minutes_week', lang, { n: row.total.n }));
  } else if ((q.topic === 'strength' || q.topic === 'balance') && row?.total?.of && met) {
    parts.push(say('wellbeing.r.days_week', lang, { n: row.total.n, of: row.total.of }));
  } else if (q.topic === 'fibre' && met) {
    parts.push(say('wellbeing.r.fibre_good', lang));
  } else if (q.topic === 'sleep' && 'sleep' in a && a.hours != null && target(ctx, 'sleep')?.lo != null) {
    // Hours against what's suggested for their age (7–9 for adults, 7–8 from 65).
    const t = target(ctx, 'sleep')!;
    const range = { lo: t.lo!, hi: t.hi ?? t.lo! };
    parts.push(say(a.hours >= range.lo ? 'wellbeing.r.sleep_enough' : 'wellbeing.r.sleep_aim', lang, range));
  } else if ((q.topic === 'sugary' || q.topic === 'alcohol') && met) {
    parts.push(say('wellbeing.r.none_good', lang));
  } else if (met) {
    parts.push(say('wellbeing.r.on_target', lang));
  } else if (met === false && (q.topic === 'water' || q.topic === 'veg')) {
    parts.push(say('wellbeing.r.aim', lang, { lo: target(ctx, q.topic)?.lo ?? 0 }));
  }
  return parts.length ? parts.join(' ') : thanks;
}

// ── The weekly ring ──────────────────────────────────────────────

const RING_ORDER: Topic[] = ['protein', 'water', 'movement', 'strength', 'balance', 'veg', 'sleep', 'fibre', 'sugary', 'alcohol', 'energy', 'stress'];

export function ringFor(ctx: DailyContext, rows = answersSince(ctx.personId, mondayOf(ctx.today))): Ring {
  const from = mondayOf(ctx.today);
  const to = addDays(from, 6);
  // By the day each answer is about ("water yesterday" counts on yesterday), so a day filled in counts where it belongs.
  const week = rows.filter((r) => r.day >= from && r.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at));
  // A day is answered when there's an answer about it, so the day it opens to fill in shows the same.
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({
    day, answered: day > ctx.today ? null : week.some((r) => r.day === day && !isSkip(r)),
  }));
  const main = new Set(ctx.targets.filter((t) => t.main).map((t) => t.key as Topic));
  const rowsOut: RingRow[] = [];
  for (const topic of RING_ORDER) {
    const mine = week.flatMap((r) => {
      const q = byId.get(r.question_id);
      const a = parse(r.answer);
      return r.topic === topic && q && a && !('skipped' in a) ? [{ q, a }] : [];
    });
    if (!mine.length) continue;
    const marks = mine.map(({ q, a }) => metOf(q, a, ctx.targets));
    const row: RingRow = { topic, marks, met: marks.filter((m) => m === true).length, asked: mine.length };
    if (topic === 'movement') {
      const m = target(ctx, 'movement');
      const n = mine.reduce((s, { a }) => s + ('minutes' in a ? a.minutes : 0), 0);
      if (m?.per !== 'day') row.total = { n, of: m?.lo ?? null, unit: 'min' };
    } else if (topic === 'strength' || topic === 'balance') {
      row.total = { n: row.met, of: target(ctx, topic)?.lo ?? null, unit: 'days' };
    } else if (topic === 'protein') {
      const aim = target(ctx, 'protein')?.perMeal?.[0];
      if (aim) {
        const meals = week.flatMap((r) => {
          const a = r.topic === 'protein' ? parse(r.answer) : null;
          if (!a || 'skipped' in a || !byId.has(r.question_id)) return [];
          return [{ day: r.day, questionId: r.question_id, grams: 'foods' in a ? proteinGrams(a.foods, a.sizes) : 0 }];
        });
        row.aim = aim;
        row.meals = meals;
        row.near = meals.map((m) => m.grams < aim && m.grams >= aim * 2 / 3);
        row.averageGrams = Math.round(meals.reduce((s, m) => s + m.grams, 0) / meals.length / 5) * 5;
      }
    } else if (topic === 'energy' || topic === 'stress') {
      const ns = mine.flatMap(({ a }) => ('n' in a ? [a.n] : []));
      if (ns.length) row.average = Math.round((ns.reduce((s, n) => s + n, 0) / ns.length) * 10) / 10;
    }
    rowsOut.push(row);
  }
  // The goal's own targets first.
  rowsOut.sort((a, b) => Number(main.has(b.topic)) - Number(main.has(a.topic)));
  return { from, to, days, rows: rowsOut };
}

// ── Today ────────────────────────────────────────────────────────

export function todayFor(ctx: DailyContext, lang: Lang = 'en'): Today {
  const rows = answersSince(ctx.personId, addDays(ctx.today, -6));
  const ring = ringFor(ctx, rows);
  const todays = rows.filter((r) => r.asked_day === ctx.today && r.via !== 'fill');
  const answered: AnsweredView[] = [];
  let skipped = false;
  for (const r of todays) {
    const q = byId.get(r.question_id);
    const a = parse(r.answer);
    if (!q || !a) continue;
    if ('skipped' in a) { skipped = true; continue; }
    answered.push({ questionId: q.id, topic: q.topic, text: say(`wellbeing.q.${q.id}` as MessageId, lang), answer: answerText(q, a, lang), value: a, reply: replyFor(q, a, ctx, ring, lang) });
  }
  const next = pickQuestion(ctx, rows);
  const water = fillQuestions(ctx).find((q) => q.topic === 'water');
  const drunk = water && rows.find((r) => r.question_id === water.id && r.day === ctx.today);
  const n = drunk ? parse(drunk.answer) : null;
  return {
    question: next ? questionView(next, ctx, lang) : null, answered, skipped, day: ctx.today,
    water: water ? { n: n && 'n' in n ? n.n : 0, max: water.max ?? 12 } : null,
    progress: progressFor(ctx, rows),
  };
}

/**
 * The Today card for an earlier day (2026-12-24): each target as that day ended, and the weekly ones from its Monday up to
 * it, so the card follows the weigh-in picked on the Body page's date bar. Today's targets, since past ones aren't kept.
 */
export function progressOn(ctx: DailyContext, day: string): Progress[] {
  return progressFor({ ...ctx, today: day }, answersSince(ctx.personId, mondayOf(day)));
}

/** Each of the person's targets, as far as today (or this week) has gone, in the order of the Goal card. */
export function progressFor(ctx: DailyContext, rows: AnswerRow[]): Progress[] {
  const answers = (topic: Topic, from: string) => rows.flatMap((r) => {
    const a = r.topic === topic && r.day >= from && r.day <= ctx.today ? parse(r.answer) : null;
    return a && !('skipped' in a) ? [{ day: r.day, a }] : [];
  });
  const todays = (topic: Topic) => answers(topic, ctx.today);
  const week = (topic: Topic) => answers(topic, mondayOf(ctx.today));
  const out: Progress[] = [];
  for (const t of [...ctx.targets].sort((x, y) => Number(y.main) - Number(x.main))) {
    const base = { key: t.key, of: t.lo, unit: t.unit, per: t.per };
    switch (t.key) {
      case 'protein': {
        const meals = todays('protein');
        out.push({ ...base, now: meals.length ? meals.reduce((g, { a }) => g + ('foods' in a ? proteinGrams(a.foods, a.sizes) : 0), 0) : null });
        break;
      }
      case 'water': case 'veg': {
        // The latest count about today (water's +1 keeps one answer up to date).
        const last = todays(t.key).at(-1)?.a;
        out.push({ ...base, now: last && 'n' in last ? last.n : null });
        break;
      }
      case 'sleep': {
        const last = todays('sleep').at(-1)?.a;
        out.push({ ...base, now: last && 'sleep' in last ? last.hours ?? null : null, ...(last && 'sleep' in last ? { sleep: last.sleep } : {}) });
        break;
      }
      case 'movement': {
        const mins = (xs: { a: Answer }[]) => xs.reduce((m, { a }) => m + ('minutes' in a ? a.minutes : 0), 0);
        const all = t.per === 'day' ? todays('movement') : week('movement');
        out.push({ ...base, now: all.length ? mins(all) : null, ...(t.per === 'week' ? { today: mins(todays('movement')) > 0 } : {}) });
        break;
      }
      case 'strength': case 'balance': {
        const yes = week(t.key).filter(({ a }) => 'yes' in a && a.yes);
        const days = new Set(yes.map((x) => x.day));
        out.push({ ...base, now: week(t.key).length ? days.size : null, today: days.has(ctx.today) });
        break;
      }
    }
  }
  return out;
}

// ── Answering ────────────────────────────────────────────────────

/** Reads an answer to one question, or throws a BodyError saying what's wrong. */
export function readAnswer(q: QuestionDef, input: unknown): Answer {
  const a = input as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new BodyError('answer must be an object');
  if (a.skipped === true) return { skipped: true };
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  switch (q.kind) {
    case 'foods': {
      if (a.none === true) return { none: true };
      const foods = a.foods;
      if (!Array.isArray(foods) || !foods.length || foods.length > 8 || !foods.every((f) => (q.foods as readonly string[]).includes(f as string))) {
        throw new BodyError('foods must be one or more of the foods offered');
      }
      const list = [...new Set(foods as string[])];
      // A portion for any protein food that wasn't one serving: { meat: 'small' }. Normal isn't sent.
      // The meal in the person's own words, when they described it ("Or describe it"): kept with it, shown after it.
      let note: string | undefined;
      if (a.note != null) {
        if (q.topic !== 'protein' || typeof a.note !== 'string') throw new BodyError('note is the meal in a few words');
        note = a.note.replace(/\s+/g, ' ').trim().slice(0, 120) || undefined;
      }
      const withNote = <T extends object>(x: T) => (note ? { ...x, note } : x);
      const sizes = a.sizes;
      if (sizes == null) return withNote({ foods: list });
      if (q.topic !== 'protein' || typeof sizes !== 'object' || Array.isArray(sizes)
        || !Object.entries(sizes).every(([f, s]) => list.includes(f) && Object.hasOwn(SIZE_TIMES, s as string))) {
        throw new BodyError('sizes must be small or large, for foods in the answer');
      }
      return withNote(Object.keys(sizes).length ? { foods: list, sizes: sizes as Record<string, Size> } : { foods: list });
    }
    case 'count': if (int(a.n, 0, q.max ?? 12)) return { n: a.n as number }; break;
    case 'minutes': if (int(a.minutes, 0, MAX_MINUTES)) return { minutes: a.minutes as number }; break;
    case 'yesno': if (typeof a.yes === 'boolean') return { yes: a.yes }; break;
    case 'sleep': {
      if (a.sleep !== 'well' && a.sleep !== 'ok' && a.sleep !== 'badly') break;
      if (a.hours == null) return { sleep: a.sleep };
      // Hours are optional, to the half hour.
      const h = a.hours;
      if (typeof h === 'number' && Number.isInteger(h * 2) && h >= 0 && h <= MAX_SLEEP_HOURS) return { sleep: a.sleep, hours: h };
      throw new BodyError('hours must be 0 to 14, to the half hour');
    }
    case 'amount': if (int(a.n, 0, 2)) return { n: a.n as number }; break;
    case 'scale': if (int(a.n, 1, 5)) return { n: a.n as number }; break;
  }
  throw new BodyError('That isn’t an answer to this question');
}

export type Via = 'app' | 'push' | 'speaker' | 'fill';

/**
 * Saves an answer to one of today's questions (answering it again changes it). A question is answerable when it's
 * the one offered or one already answered today; "Skip today" ({ skipped: true }) works on the offered one.
 */
export function recordAnswer(ctx: DailyContext, questionId: unknown, input: unknown, via: Via, now = new Date(), askedOnSpeaker = false): void {
  const q = typeof questionId === 'string' ? byId.get(questionId) : undefined;
  if (!q) throw new BodyError('There’s no such question');
  const rows = answersSince(ctx.personId, addDays(ctx.today, -6));
  const already = rows.some((r) => r.asked_day === ctx.today && r.question_id === q.id);
  // A speaker asked this one: it's answerable even if the app has moved on since.
  if (!already && !askedOnSpeaker && pickQuestion(ctx, rows)?.id !== q.id) throw new BodyError('That question isn’t being asked now', 'CONFLICT');
  const act = ACTIVITY_TOPICS.includes(q.topic) && input && typeof input === 'object' && 'activity' in input
    ? readActivity((input as { activity: unknown }).activity) : null;
  const answer = act ? activityAnswer(q.topic, act) : readAnswer(q, input);
  const day = q.about === 'yesterday' ? addDays(ctx.today, -1) : ctx.today;
  getDb().prepare(`INSERT INTO wellbeing_answers (person_id, asked_day, day, topic, question_id, answer, via, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(person_id, asked_day, question_id) DO UPDATE SET answer = excluded.answer, via = excluded.via, at = excluded.at`)
    .run(ctx.personId, ctx.today, day, q.topic, q.id, JSON.stringify(answer), via, now.toISOString());
  if (!act) return;
  // The other two of moving, strength and balance the person is asked about, as if filled in: not one of the day's
  // three questions, and not asked again today. One already answered today keeps how it was answered.
  const topics = topicsFor(ctx);
  for (const t of ACTIVITY_TOPICS) {
    const other = byId.get(t);
    if (t === q.topic || !other || !topics.has(t)) continue;
    getDb().prepare(`INSERT INTO wellbeing_answers (person_id, asked_day, day, topic, question_id, answer, via, at) VALUES (?, ?, ?, ?, ?, ?, 'fill', ?)
      ON CONFLICT(person_id, asked_day, question_id) DO UPDATE SET answer = excluded.answer, at = excluded.at`)
      .run(ctx.personId, ctx.today, day, t, other.id, JSON.stringify(activityAnswer(t, act)), now.toISOString());
  }
}

/** "Ask me after all": today's "Skip today" is taken back, so the questions come again. False if there wasn't one. */
export function unskipToday(ctx: DailyContext): boolean {
  const rows = answersSince(ctx.personId, ctx.today).filter((r) => r.asked_day === ctx.today && isSkip(r));
  const del = getDb().prepare('DELETE FROM wellbeing_answers WHERE person_id = ? AND asked_day = ? AND question_id = ?');
  for (const r of rows) del.run(ctx.personId, ctx.today, r.question_id);
  return rows.length > 0;
}

// ── Filling in a day ─────────────────────────────────────────────

/**
 * Today and the two days before can be filled in by hand: the same small questions, about that day. Past two days
 * it's guesswork (nutrition surveys ask about the last 24 hours), and a guess would make the ring look surer than it is.
 */
export const FILL_DAYS = 3;
/** The questions a day is filled in with: everything but the weekly stress question. */
const FILL_IDS = ['protein_breakfast', 'protein_lunch', 'protein_dinner', 'water', 'movement', 'strength', 'balance', 'veg', 'sleep', 'fibre', 'sugary', 'alcohol', 'energy'];

export interface FillItem extends QuestionView { answer: Answer | null; answerText: string }
export interface FillDay { day: string; days: string[]; counts: { day: string; answered: number; of: number }[]; items: FillItem[] }

export const fillableDays = (ctx: DailyContext): string[] => Array.from({ length: FILL_DAYS }, (_, i) => addDays(ctx.today, -i));
/** A question about a day is stored as if asked when it would have been: "water yesterday" the day after. */
const askedDayFor = (q: QuestionDef, day: string) => (q.about === 'yesterday' ? addDays(day, 1) : day);

function fillQuestions(ctx: DailyContext): QuestionDef[] {
  const topics = topicsFor(ctx);
  return FILL_IDS.flatMap((id) => {
    const q = byId.get(id)!;
    return topics.has(q.topic) && !(q.adultsOnly && ctx.age < ADULT) ? [q] : [];
  }).sort((a, b) => (topics.get(b.topic) ?? 0) - (topics.get(a.topic) ?? 0));
}

function checkDay(ctx: DailyContext, day: unknown): string {
  if (typeof day !== 'string' || !fillableDays(ctx).includes(day)) throw new BodyError('Only today and the two days before can be filled in');
  return day;
}

/** One day to fill in: the questions that go with the goal, each with its answer so far. */
export function fillDayFor(ctx: DailyContext, dayIn: unknown, lang: Lang = 'en'): FillDay {
  const day = checkDay(ctx, dayIn);
  const rows = getDb().prepare('SELECT * FROM wellbeing_answers WHERE person_id = ? AND day = ?').all(ctx.personId, day) as AnswerRow[];
  const items = fillQuestions(ctx).map((q) => {
    const r = rows.find((x) => x.question_id === q.id);
    const a = r ? parse(r.answer) : null;
    const answer = a && !('skipped' in a) ? a : null;
    return {
      ...questionView(q, ctx, lang), text: say(`wellbeing.fill.${q.id}` as MessageId, lang), day,
      // A meal with its grams: "Eggs, Fish or seafood (a little) · about 20 g".
      answer, answerText: !answer ? '' : answerText(q, answer, lang)
        + (q.topic === 'protein' && 'foods' in answer ? ` · ${say('wellbeing.r.protein_short', lang, { g: proteinGrams(answer.foods, answer.sizes) })}` : ''),
    };
  });
  // How much of each day is filled in, for its tab: "6 of 11".
  const ids = new Set(items.map((i) => i.id));
  const filled = getDb().prepare('SELECT day, question_id, answer FROM wellbeing_answers WHERE person_id = ? AND day >= ?')
    .all(ctx.personId, addDays(ctx.today, -(FILL_DAYS - 1))) as { day: string; question_id: string; answer: string }[];
  const counts = fillableDays(ctx).map((d) => ({
    day: d, answered: filled.filter((r) => r.day === d && ids.has(r.question_id) && !('skipped' in (parse(r.answer) ?? { skipped: true }))).length, of: items.length,
  }));
  return { day, days: fillableDays(ctx), counts, items };
}

/** Fills in (or changes) one answer about a day; null clears it. Today's question, if it was this one, keeps how it came. */
export function fillAnswer(ctx: DailyContext, dayIn: unknown, questionId: unknown, input: unknown, now = new Date()): void {
  const day = checkDay(ctx, dayIn);
  const q = typeof questionId === 'string' ? fillQuestions(ctx).find((x) => x.id === questionId) : undefined;
  if (!q) throw new BodyError('There’s no such question to fill in');
  const db = getDb();
  const asked = askedDayFor(q, day);
  if (input === null) {
    // Cleared. A "Skip today" stays: it isn't an answer.
    const r = db.prepare('SELECT answer FROM wellbeing_answers WHERE person_id = ? AND asked_day = ? AND question_id = ?').get(ctx.personId, asked, q.id) as { answer: string } | undefined;
    if (r && !(parse(r.answer) && 'skipped' in parse(r.answer)!)) {
      db.prepare('DELETE FROM wellbeing_answers WHERE person_id = ? AND asked_day = ? AND question_id = ?').run(ctx.personId, asked, q.id);
    }
    return;
  }
  const answer = readAnswer(q, input);
  if ('skipped' in answer) throw new BodyError('That isn’t an answer to this question');
  db.prepare(`INSERT INTO wellbeing_answers (person_id, asked_day, day, topic, question_id, answer, via, at) VALUES (?, ?, ?, ?, ?, ?, 'fill', ?)
    ON CONFLICT(person_id, asked_day, question_id) DO UPDATE SET answer = excluded.answer, at = excluded.at`)
    .run(ctx.personId, asked, day, q.topic, q.id, JSON.stringify(answer), now.toISOString());
}

export const questionById = (id: string) => byId.get(id);
