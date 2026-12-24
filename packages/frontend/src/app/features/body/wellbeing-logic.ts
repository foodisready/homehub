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
  askPush?: boolean;
  askSpeaker?: { speaker: string; lang: VoiceLang } | null;
  speakerChoices?: SpeakerOption[];
  voiceLanguages?: VoiceLang[];
  hasAccount: boolean;
  today?: Today;
  week?: Ring;
}

export type VoiceLang = 'en' | 'yue' | 'zh' | 'vi';
/** A speaker to ask on: a HomeHub Voice asks and listens; Google and Sonos only say it. key: voice:, cast: or sonos:. */
export interface SpeakerOption { key: string; label: string; kind: 'voice' | 'cast' | 'sonos'; listens: boolean }
/** Each language in its own words, in the docs' order: English, Cantonese, Mandarin, Vietnamese. */
export const VOICE_LANG_NAME: Record<VoiceLang, string> = { en: 'English', yue: '廣東話', zh: '普通话', vi: 'Tiếng Việt' };

// ── One question a day, and the weekly ring (docs/WELLBEING_PLAN.md, part 2; backend body/daily.ts) ──

export type Topic = 'protein' | 'water' | 'movement' | 'strength' | 'balance' | 'veg' | 'sleep' | 'sugary' | 'fibre' | 'alcohol' | 'stress' | 'energy';
export type AnswerKind = 'foods' | 'count' | 'minutes' | 'yesno' | 'sleep' | 'amount' | 'scale';
export interface Choice { key: string; label: string; serving?: string; grams?: number }
/** `aim`: protein at a meal, the person's own aim for one meal in grams. */
/** `day`: the day the answer is about (yesterday for lunch and dinner on today's card). */
export interface Question {
  id: string; topic: Topic; kind: AnswerKind; text: string; choices: Choice[]; max?: number; hint?: string; aim?: [number, number]; day: string;
  /** Protein at a meal: what this person usually has at it ("Eggs, Oats or oatmeal", 15 g), to fill in with one tap. */
  usual?: UsualMeal[];
  /** Moving, strength or balance: asked as "What did you do yesterday?", answered with `{ activity }`. */
  activity?: ActivityQuestion;
}
/** `ask`: how long, for the timed ones ("Walk: how long?"); strength is just tapped. */
export interface ActivityQuestion { text: string; hint: string; choices: { key: string; label: string; ask?: string }[]; rest: string }
/** Things tapped, each with its minutes (null: not said yet; strength is always 0). */
export type ActivityPicks = Readonly<Record<string, number | null>>;

/** Minutes offered for each timed thing done. */
export const ACTIVITY_MINUTES = [10, 20, 30, 45, 60, 90] as const;

/** Taps one thing done on or off. */
export function toggleActivity(picks: ActivityPicks, q: ActivityQuestion, key: string): ActivityPicks {
  const next = { ...picks };
  if (key in next) delete next[key];
  else next[key] = q.choices.find((c) => c.key === key)?.ask ? null : 0;
  return next;
}

/** The thing done whose minutes are asked now: the first tapped without them, else none. */
export function activityAsking(picks: ActivityPicks, q: ActivityQuestion): { key: string; ask: string } | null {
  const c = q.choices.find((x) => x.ask && picks[x.key] === null);
  return c ? { key: c.key, ask: c.ask! } : null;
}

/** The answer to send, once everything tapped has its minutes; null until then (and with nothing tapped). */
export function activityAnswer(picks: ActivityPicks): Record<string, number> | null {
  const keys = Object.keys(picks);
  if (!keys.length || keys.some((k) => picks[k] === null)) return null;
  return Object.fromEntries(keys.map((k) => [k, picks[k] as number]));
}
export interface UsualMeal { foods: string[]; sizes?: Partial<Record<string, Size>>; text: string; grams: number }
/** `value`: the answer itself ({ sleep: 'ok', hours: 6 }), to add hours to. */
export interface Answered { questionId: string; topic: Topic; text: string; answer: string; value: Record<string, unknown>; reply: string }
/** `day`: home's today; `water`: glasses drunk today so far (null when the goal doesn't ask about water). */
export interface Today { question: Question | null; answered: Answered[]; skipped: boolean; day: string; water: { n: number; max: number } | null; progress?: Progress[] }
/** One target, as far as today (or this week) has gone: the backend's body/daily.ts progressFor. */
export interface Progress { key: TargetKey; now: number | null; of: number | null; unit: Target['unit']; per: 'day' | 'week'; today?: boolean; sleep?: 'well' | 'ok' | 'badly' }
export interface RingRow {
  topic: Topic;
  marks: (boolean | null)[];
  met: number;
  asked: number;
  total?: { n: number; of: number | null; unit: 'min' | 'days' };
  average?: number;
  /** Protein: grams a meal counts from, the meals close to it, each meal's grams and their average. */
  aim?: number;
  near?: boolean[];
  meals?: { day: string; questionId: string; grams: number }[];
  averageGrams?: number;
}
export interface Ring { from: string; to: string; days: { day: string; answered: boolean | null }[]; rows: RingRow[] }

export const TOPIC_TITLE: Record<Topic, string> = {
  protein: 'Protein at a meal', water: 'Water', movement: 'Moving', strength: 'Strength', balance: 'Balance', veg: 'Fruit & veg',
  sleep: 'Slept well', sugary: 'No sugary drinks', fibre: 'Fibre', alcohol: 'No alcohol', stress: 'Stress', energy: 'Energy',
};

/** The body of an answer to send for a tap: { yes: true }, { n: 3 }, { minutes: 45 }, { sleep: 'well' }. */
export function answerFor(kind: AnswerKind, key: string): Record<string, unknown> {
  switch (kind) {
    case 'yesno': return { yes: key === 'yes' };
    case 'sleep': return { sleep: key };
    case 'minutes': return { minutes: Number(key) };
    default: return { n: Number(key) };
  }
}

/** Hours of sleep to tap, if known: 4 or less to 10 or more. */
export const SLEEP_HOURS: { h: number; label: string }[] = [4, 5, 6, 7, 8, 9, 10].map((h) => ({ h, label: h === 4 ? '≤4' : h === 10 ? '10+' : String(h) }));

/** A sleep answer with hours added, or taken off when it's the hours it already has. */
export function withHours(answer: Record<string, unknown>, h: number): Record<string, unknown> {
  const { hours, ...rest } = answer;
  return hours === h ? rest : { ...rest, hours: h };
}

/** A food's portion when it wasn't one serving, as the backend counts it (body/nutrition.ts SIZE_TIMES). */
export type Size = 'small' | 'large';
const SIZE_TIMES: Record<Size, number> = { small: 0.5, large: 1.5 };
export const SIZES: { key: Size | 'normal'; label: string }[] = [{ key: 'small', label: 'A little' }, { key: 'normal', label: 'Normal' }, { key: 'large', label: 'A lot' }];

/** A food's grams of protein at a size: meat 22 → 11, 22, 33. */
export function sizeGrams(grams: number, size: Size | 'normal'): number {
  return Math.round(grams * (size === 'normal' ? 1 : SIZE_TIMES[size]));
}

/** The answer for the foods picked: { foods }, with `sizes` for those that weren't one serving. */
export function foodsAnswer(picked: ReadonlySet<string>, sizes: Partial<Record<string, Size>>): Record<string, unknown> {
  const kept = Object.fromEntries(Object.entries(sizes).filter(([f]) => picked.has(f)));
  return Object.keys(kept).length ? { foods: [...picked], sizes: kept } : { foods: [...picked] };
}

/** "About 35 g" for the foods picked so far, rounded to 5 as the backend does. */
export function gramsText(choices: Choice[], picked: ReadonlySet<string>, sizes: Partial<Record<string, Size>> = {}): string {
  const g = choices.filter((c) => picked.has(c.key)).reduce((s, c) => s + (c.grams ?? 0) * (SIZE_TIMES[sizes[c.key] as Size] ?? 1), 0);
  return g ? `about ${Math.round(g / 5) * 5} g` : '';
}

/** What Claude saw on the whole plate in a photo (backend body/meal-photo.ts). */
export interface MealReading {
  dish: string; seen: string; foods: { food: string; grams: number }[]; veg: number; fruit: number;
  /** Each in glasses of 8 oz; `sweet`: soda, juice, milk tea, sweetened coffee. */
  drinks: { drink: string; glasses: number; sweet: boolean }[];
  /** A meal described in words: read by Claude, or by HomeHub's own food words (one usual serving each). */
  by?: 'claude' | 'words';
}

/** "How much of it did you eat?": dishes are often shared. */
export const SHARES: { v: number; label: string }[] = [{ v: 1, label: 'All of it' }, { v: 0.75, label: 'Most' }, { v: 0.5, label: 'Half' }, { v: 0.25, label: 'A little' }];

/**
 * The foods and sizes from a photo, for the share eaten, added to those already picked: each food's grams against its
 * serving pick the size (under ¾ of a serving a little, from 1¼ a lot); under ¼ of a serving it's left out.
 */
export function fromPhoto(choices: Choice[], picked: ReadonlySet<string>, sizes: Partial<Record<string, Size>>, reading: MealReading, share: number):
  { picked: Set<string>; sizes: Partial<Record<string, Size>> } {
  const nextPicked = new Set(picked);
  const nextSizes = { ...sizes };
  for (const f of reading.foods) {
    const serving = choices.find((c) => c.key === f.food)?.grams;
    if (!serving) continue;
    const had = picked.has(f.food) ? serving * (SIZE_TIMES[sizes[f.food] as Size] ?? 1) : 0;
    const ratio = (had + f.grams * share) / serving;
    if (ratio < 0.25) continue;
    nextPicked.add(f.food);
    if (ratio < 0.75) nextSizes[f.food] = 'small';
    else if (ratio < 1.25) delete nextSizes[f.food];
    else nextSizes[f.food] = 'large';
  }
  return { picked: nextPicked, sizes: nextSizes };
}

/** Servings of fruit and veg in the share eaten, to the nearest whole one. */
export function photoPlants(reading: MealReading, share: number): number {
  return Math.round((reading.veg + reading.fruit) * share);
}

/** Glasses toward the day's water: whole ones, at least 1 for any drink. Not by the share eaten: a drink is one person's. */
export function photoWater(reading: MealReading): number {
  const g = (reading.drinks ?? []).reduce((s, d) => s + d.glasses, 0);
  return g ? Math.max(1, Math.round(g)) : 0;
}

/** Sweet drinks in the photo, toward "Any soda, juice or sweet coffee?". */
export const photoSweet = (reading: MealReading): number => (reading.drinks ?? []).filter((d) => d.sweet).length;

/**
 * One line of a meal photo's summary, to change or untick before Save: a protein food at a size (`grams`: one
 * serving's), or a count added to the day (`n`, up to `max`).
 */
export interface ReviewRow {
  key: string; label: string; on: boolean;
  food?: string; size?: Size | 'normal'; grams?: number;
  topic?: Topic; n?: number; max?: number; unit?: [string, string]; detail?: string;
}

/**
 * What a meal photo will save, for the share eaten: each protein food with its size, then fruit and veg and drinks,
 * for the counts that day asks about (`asks`).
 */
export function reviewRows(choices: Choice[], filled: { picked: ReadonlySet<string>; sizes: Partial<Record<string, Size>> }, reading: MealReading,
  share: number, asks: ReadonlySet<Topic>): ReviewRow[] {
  const foods: ReviewRow[] = choices.filter((c) => filled.picked.has(c.key))
    .map((c) => ({ key: c.key, label: c.label, on: true, food: c.key, size: filled.sizes[c.key] ?? 'normal', grams: c.grams }));
  const plants = photoPlants(reading, share);
  const water = photoWater(reading);
  const sweet = photoSweet(reading);
  const named = (sweetOnly: boolean) => (reading.drinks ?? []).filter((d) => !sweetOnly || d.sweet).map((d) => d.drink).join(', ');
  return [
    ...foods,
    ...(plants && asks.has('veg') ? [{ key: 'veg', label: 'Fruit and veg', on: true, topic: 'veg' as const, n: plants, max: 8, unit: ['serving', 'servings'] as [string, string] }] : []),
    ...(water && asks.has('water') ? [{ key: 'water', label: 'Water', on: true, topic: 'water' as const, n: water, max: 12, unit: ['glass', 'glasses'] as [string, string], detail: named(false) }] : []),
    ...(sweet && asks.has('sugary') ? [{ key: 'sugary', label: 'Sweet drinks', on: true, topic: 'sugary' as const, n: sweet, max: 2, detail: named(true) }] : []),
  ];
}

/** A summary line's amount: "a little · about 6 g", "2 servings", "1 glass (Coffee)". */
export function rowAmount(r: ReviewRow): string {
  if (r.food) {
    const words = r.size === 'small' ? 'a little · ' : r.size === 'large' ? 'a lot · ' : '';
    return r.grams ? `${words}about ${sizeGrams(r.grams, r.size ?? 'normal')} g` : words.replace(/ · $/, '');
  }
  const unit = r.unit ? ` ${r.n === 1 ? r.unit[0] : r.unit[1]}` : '';
  return `${r.n}${unit}${r.detail ? ` (${r.detail})` : ''}`;
}

/** The meal's foods and sizes from the summary's ticked lines. */
export function reviewFoods(rows: ReviewRow[]): { picked: Set<string>; sizes: Partial<Record<string, Size>> } {
  const on = rows.filter((r) => r.food && r.on);
  return {
    picked: new Set(on.map((r) => r.food!)),
    sizes: Object.fromEntries(on.filter((r) => r.size && r.size !== 'normal').map((r) => [r.food!, r.size as Size])),
  };
}

/** What adding n to a day's count gives, up to its most: water 12, fruit and veg 8, sweet drinks 2 (2+). */
export function addedTo(item: { kind: AnswerKind; max?: number; answer: Record<string, unknown> | null }, n: number): number {
  const had = typeof item.answer?.['n'] === 'number' ? item.answer['n'] as number : 0;
  return Math.min(item.kind === 'amount' ? 2 : item.max ?? 8, had + n);
}

/** A ring row's words: "112 of 150 min", "2 of 2 days ✓", "3 of 4", "3.5 of 5". */
export function ringText(r: RingRow): string {
  if (r.total) {
    const unit = r.total.unit === 'min' ? ' min' : r.total.of === 1 ? ' day' : ' days';
    if (r.total.of == null) return `${r.total.n}${unit}`;
    return `${r.total.n} of ${r.total.of}${unit}${r.total.n >= r.total.of ? ' ✓' : ''}`;
  }
  if (r.average != null) return `${r.average} of 5`;
  if (r.marks.every((m) => m === null)) return `${r.asked} ${r.asked === 1 ? 'answer' : 'answers'}`;
  return `${r.met} of ${r.asked}`;
}

const MEAL_NAME: Record<string, string> = { protein_breakfast: 'breakfast', protein_lunch: 'lunch', protein_dinner: 'dinner' };

/** Each protein meal this week, newest first: "Thu dinner", 25 g, and whether it reached the aim or came close. */
export function mealLines(r: RingRow): { label: string; grams: number; met: boolean; near: boolean }[] {
  return (r.meals ?? []).map((m, i) => ({
    label: `${new Date(`${m.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${MEAL_NAME[m.questionId] ?? 'meal'}`,
    grams: m.grams, met: r.marks[i] === true, near: !!r.near?.[i],
  })).reverse();
}

/** Under the protein count: "about 15 g a meal". */
export function averageText(r: RingRow): string {
  return r.averageGrams != null && r.meals?.length ? `about ${r.averageGrams} g a meal` : '';
}

/** A day to fill in by hand (GET /api/body/people/:id/wellbeing/days/:day). */
export interface FillItem extends Question { answer: Record<string, unknown> | null; answerText: string }
export interface FillDay { day: string; days: string[]; counts?: { day: string; answered: number; of: number }[]; items: FillItem[] }

/** Fill in a day's rows under headings, in this order; each keeps the goal's own order within it. */
const FILL_GROUPS: { title: string; topics: Topic[] }[] = [
  { title: 'Meals', topics: ['protein', 'veg', 'fibre'] },
  { title: 'Drinks', topics: ['water', 'sugary', 'alcohol'] },
  { title: 'Moving', topics: ['movement', 'strength', 'balance'] },
  { title: 'Sleep and energy', topics: ['sleep', 'energy', 'stress'] },
];
export function fillGroups<T extends { topic: Topic }>(items: T[]): { title: string; items: T[] }[] {
  return FILL_GROUPS.map((g) => ({ title: g.title, items: items.filter((i) => g.topics.includes(i.topic)) })).filter((g) => g.items.length);
}

/** The running total beside the meal's aim: "about 25 g · your aim 30–35 g", or the aim alone before anything's picked. */
export function mealText(grams: string, aim?: [number, number]): string {
  const a = aim ? (aim[0] === aim[1] ? `${aim[0]} g` : `${aim[0]}–${aim[1]} g`) : '';
  if (!grams) return a ? `Your aim for a meal: ${a}` : '';
  return a ? `${grams} · your aim ${a}` : grams;
}

/** The days that can be filled in, from this week's ring: today and the two before that are in it. */
export function fillableInWeek(r: Ring): string[] {
  const today = [...r.days].reverse().find((d) => d.answered !== null)?.day;
  if (!today) return [];
  const back = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  return [today, back(1), back(2)].filter((d) => d >= r.from);
}

/** "Today", "Yesterday", or the weekday: "Monday". `days` is today first. */
export function fillDayName(day: string, days: string[]): string {
  const i = days.indexOf(day);
  if (i === 0) return 'Today';
  if (i === 1) return 'Yesterday';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' });
}

/** The key of the choice an answer was: { n: 3 } → '3', { yes: true } → 'yes', { sleep: 'ok' } → 'ok'. */
export function choiceOf(answer: Record<string, unknown> | null): string | null {
  if (!answer) return null;
  if ('yes' in answer) return answer['yes'] ? 'yes' : 'no';
  if ('sleep' in answer) return String(answer['sleep']);
  if ('minutes' in answer) return String(answer['minutes']);
  if ('n' in answer) return String(answer['n']);
  return null;
}

/** Monday to Sunday as letters. */
export const WEEK_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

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
      return 'Five servings of fruit and vegetables a day. A serving is a fist-sized piece of fruit, 1 cup of salad or leafy greens, or ½ cup of cooked vegetables.';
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

/** The meals Log a meal offers, in order. */
export const MEALS: { id: string; label: string }[] = [
  { id: 'protein_breakfast', label: 'Breakfast' }, { id: 'protein_lunch', label: 'Lunch' }, { id: 'protein_dinner', label: 'Dinner' },
];

/** The meal it probably is at this time of day: breakfast until 10:30, lunch until 3:30 pm, then dinner. */
export function mealNow(d: Date): string {
  const m = d.getHours() * 60 + d.getMinutes();
  return m < 10 * 60 + 30 ? 'protein_breakfast' : m < 15 * 60 + 30 ? 'protein_lunch' : 'protein_dinner';
}

/** Water today against the day's target: "of 8–10 glasses", "of 8+ glasses", or "glasses" with none. */
export function waterOf(n: number, t?: Pick<Target, 'lo' | 'hi'> | null): string {
  const unit = n === 1 && !t?.lo ? 'glass' : 'glasses';
  if (!t?.lo) return unit;
  return `of ${t.hi && t.hi !== t.lo ? `${t.lo}–${t.hi}` : `${t.lo}+`} glasses`;
}

/** A usual meal added to the foods picked so far: its foods, at its sizes. */
export function withUsual(picked: ReadonlySet<string>, sizes: Partial<Record<string, Size>>, u: Pick<UsualMeal, 'foods' | 'sizes'>):
  { picked: Set<string>; sizes: Partial<Record<string, Size>> } {
  const next = { ...sizes };
  for (const f of u.foods) { if (u.sizes?.[f]) next[f] = u.sizes[f]; else if (!picked.has(f)) delete next[f]; }
  return { picked: new Set([...picked, ...u.foods]), sizes: next };
}

// ── The Today card (2026-12-21) ──────────────────────────────────

export const TARGET_ICON: Record<TargetKey, string> = {
  protein: '🍳', water: '💧', movement: '🚶', strength: '💪', balance: '🧘', veg: '🥦', sleep: '😴',
};
const SLEPT: Record<'well' | 'ok' | 'badly', string> = { well: 'Slept well', ok: 'Slept OK', badly: 'Slept badly' };

/** A row of the Today card: what it says, how full its bar is (0–1, null for none), and whether it's reached. */
export interface ProgressRow { key: TargetKey; icon: string; title: string; text: string; when: string; part: number | null; done: boolean }

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * The rows, for today or (past) for an earlier day picked on the date bar, said as "that day", "that week" and
 * "the night before" (2026-12-24).
 */
export function progressRows(items: readonly Progress[], past = false): ProgressRow[] {
  return items.map((p) => {
    const week = p.per === 'week';
    let text: string, part: number | null = null;
    if (p.key === 'sleep' && p.now === null && p.sleep) {
      text = SLEPT[p.sleep];
      part = p.sleep === 'well' ? 1 : p.sleep === 'ok' ? 0.6 : 0.3;
    } else if (p.of === null) {
      text = p.now === null ? 'Not yet' : `${num(p.now)} ${unitWord(p.unit, p.now)}`;
    } else {
      text = `${num(p.now ?? 0)} of ${num(p.of)} ${unitWord(p.unit, p.of)}`;
      part = Math.min(1, (p.now ?? 0) / p.of);
    }
    const when = past
      ? (p.key === 'sleep' ? 'the night before' : week ? (p.today ? 'that week · ✓ that day' : 'that week') : 'that day')
      : (p.key === 'sleep' ? 'last night' : week ? (p.today ? 'this week · ✓ today' : 'this week') : 'today');
    return { key: p.key, icon: TARGET_ICON[p.key], title: TARGET_TITLE[p.key], text, when, part, done: part !== null && part >= 1 };
  });
}

/** A date as YYYY-MM-DD on this phone's calendar. */
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The card's heading: "Today", "Yesterday", or the day picked ("Sun, Dec 20"). */
export function progressHeading(day: string | null, now = new Date()): string {
  if (!day || day === localDay(now)) return 'Today';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (day === localDay(y)) return 'Yesterday';
  const [yr, m, d] = day.split('-').map(Number);
  const date = new Date(yr, m - 1, d);
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(yr !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** The line at the top of the card: "3 of 5 reached". */
export function progressSummary(rows: readonly ProgressRow[]): string {
  const counted = rows.filter((r) => r.part !== null);
  return counted.length ? `${counted.filter((r) => r.done).length} of ${counted.length} reached` : '';
}
