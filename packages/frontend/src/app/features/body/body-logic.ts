/**
 * The Body page's plain logic: units, wording, changes over time, healthy ranges and chart scaling.
 * No Angular, so Node tests it directly (body-logic.spec.ts). The shapes are GET /api/body's (docs/API_SPEC.md).
 */

export type Unit = 'lb' | 'kg';
export type Sex = 'male' | 'female';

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

export interface Reading {
  id: number;
  at: string;
  weightKg: number;
  resistance: number | null;
  guessed: boolean;
  personId: number | null;
  metrics: Metrics | null;
}

export type Range = [number, number];
export interface Ranges {
  bmi: Range; bodyFatPct: Range; waterPct: Range; visceralFat: Range;
  skeletalMusclePct: Range; proteinPct: Range; subcutaneousFatPct: Range;
  /** BMI 18.5–25 at their height; adults only. */
  weightKg?: Range;
}

export interface Person {
  id: number;
  name: string;
  userId: number | null;
  sex: Sex;
  birthDate: string;
  heightCm: number;
  athlete: boolean;
  unit: Unit;
  canEdit: boolean;
  age: number;
  latest: Reading | null;
  ranges: Ranges;
}

export interface BodyState {
  unit: Unit;
  people: Person[];
  unclaimed: Reading[];
  canAddAnyone: boolean;
  me: { userId: number; personId: number | null };
  relays: number;
}

export const KG_PER_LB = 0.45359237;
const DAY_MS = 86_400_000;

/** Kilograms in the unit, rounded to one decimal. */
export function inUnit(kg: number, unit: Unit): number {
  const v = unit === 'lb' ? kg / KG_PER_LB : kg;
  return Math.round(v * 10) / 10;
}

/** "145.2 lb", "65.9 kg". */
export function weightText(kg: number, unit: Unit): string {
  return `${inUnit(kg, unit).toFixed(1)} ${unit}`;
}

/** A change in weight, without judging it: "1.2 lb less", "0.4 kg more", "No change". */
export function changeText(deltaKg: number, unit: Unit): string {
  const v = inUnit(Math.abs(deltaKg), unit);
  if (v < 0.1) return 'No change';
  return `${v.toFixed(1)} ${unit} ${deltaKg < 0 ? 'less' : 'more'}`;
}

/** A change in a percentage or index: "0.8 points less". */
export function pointsText(delta: number, unit = 'points'): string {
  const v = Math.round(Math.abs(delta) * 10) / 10;
  if (v < 0.1) return 'No change';
  return `${v.toFixed(1)} ${unit} ${delta < 0 ? 'less' : 'more'}`;
}

/** Height for the form: feet and inches (inches rounded to the nearest one), or whole centimetres. */
export function feetInches(cm: number): { ft: number; inch: number } {
  let inches = Math.round(cm / 2.54);
  const ft = Math.floor(inches / 12);
  inches -= ft * 12;
  return { ft, inch: inches };
}

export const cmFromFeetInches = (ft: number, inch: number): number => Math.round((ft * 12 + inch) * 2.54 * 10) / 10;

/** "5 ft 6 in", "168 cm". */
export function heightText(cm: number, unit: Unit): string {
  if (unit === 'kg') return `${Math.round(cm)} cm`;
  const { ft, inch } = feetInches(cm);
  return `${ft} ft ${inch} in`;
}

/** "7:42 am" */
export function clockText(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h < 12 ? 'am' : 'pm';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Morning, afternoon, evening or night, for "This morning". */
function partOfDay(d: Date): string {
  const h = d.getHours();
  return h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}

/** The day alone: "Today", "Yesterday", "Mon, Dec 3", "Dec 3, 2025" (another year). */
export function dayText(at: string | Date, now = new Date()): string {
  const d = new Date(at);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (d.getFullYear() !== now.getFullYear()) return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** When a weigh-in was: "This morning, 7:42 am", "Last night, 10:51 pm", "Yesterday evening, 8:10 pm", "Mon, Dec 3, 7:42 am". */
export function whenText(at: string, now = new Date()): string {
  const d = new Date(at);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  const part = partOfDay(d);
  if (days === 0) return `${part !== 'night' ? `This ${part}` : d.getHours() < 5 ? 'Last night' : 'Tonight'}, ${clockText(d)}`;
  if (days === 1) return `${part === 'night' ? 'Last night' : `Yesterday ${part}`}, ${clockText(d)}`;
  return `${dayText(d, now)}, ${clockText(d)}`;
}

/** For a sentence: "last night at 10:51 pm", "this morning at 7:42 am", "on Mon, Dec 3 at 7:42 am". */
export function whenInSentence(at: string, now = new Date()): string {
  const [day, time] = whenText(at, now).split(/, (?=\d{1,2}:\d\d [ap]m$)/);
  const d = /^(This|Last|Tonight|Yesterday)/.test(day) ? day.charAt(0).toLowerCase() + day.slice(1) : `on ${day}`;
  return `${d} at ${time}`;
}

/** A morning weigh-in (3 am to noon on this device's clock). Evenings run 1–3 lb heavier with the day's food and water. */
export function isMorning(at: string): boolean {
  const h = new Date(at).getHours();
  return h >= 3 && h < 12;
}

/** Which of a day's weigh-ins the chart and the averages follow, for someone who weighs in at both times. */
export type WeighTime = 'morning' | 'evening';

/** Weighs in mornings and evenings both (at least two of each), so the Body page offers Mornings | Evenings. */
export function weighsBothTimes(readings: readonly Reading[]): boolean {
  const m = readings.filter((r) => isMorning(r.at)).length;
  return m >= 2 && readings.length - m >= 2;
}

/**
 * What the chart draws: with mornings and evenings both, only the time asked for (mornings unless the person
 * switched), as a line through both zigzags 1–3 lb every day and hides the trend. All of them when there are
 * fewer than two of that time in the range.
 */
export function chartReadings(readings: Reading[], time: WeighTime = 'morning'): { readings: Reading[]; only: WeighTime | null } {
  const part = readings.filter((r) => isMorning(r.at) === (time === 'morning'));
  return part.length >= 2 && part.length < readings.length ? { readings: part, only: time } : { readings, only: null };
}

/** A day inside a month's rows, where the month is already said: "Sat 29". */
export function dayInMonthText(at: string): string {
  const d = new Date(at);
  return `${DAYS[d.getDay()]} ${d.getDate()}`;
}

/**
 * The reading about `days` before the latest one, to say how things have moved: the closest one to that day,
 * at least half that long before. Morning is compared with morning and evening with evening when there's one
 * near enough (within a quarter of the span, at least a day and a half), so a morning isn't set against
 * last week's evening. Null when the history doesn't go back far enough.
 */
export function readingAgo(readings: readonly Reading[], days: number): Reading | null {
  if (readings.length < 2) return null;
  const latest = readings[readings.length - 1];
  const t = Date.parse(latest.at);
  const target = t - days * DAY_MS;
  // Much further back than asked (a 7-day change from a reading 3 months old) says little.
  const candidates = readings.filter((r) => { const back = t - Date.parse(r.at); return back >= days * DAY_MS * 0.5 && back <= days * DAY_MS * 2.5; });
  const slack = Math.max(1.5, days * 0.25) * DAY_MS;
  const alike = candidates.filter((r) => isMorning(r.at) === isMorning(latest.at) && Math.abs(Date.parse(r.at) - target) <= slack);
  let best: Reading | null = null;
  for (const r of alike.length ? alike : candidates) {
    if (!best || Math.abs(Date.parse(r.at) - target) < Math.abs(Date.parse(best.at) - target)) best = r;
  }
  return best;
}

/** Where a value sits against its healthy band, for a slim bar: positions are percent of the bar's width. */
export function rangeBar(value: number, [lo, hi]: Range): { start: number; end: number; marker: number; where: 'below' | 'within' | 'above' } {
  const span = hi - lo;
  const min = lo - span * 0.6;
  const max = hi + span * 0.6;
  const pos = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
  return {
    start: pos(lo),
    end: pos(hi),
    marker: pos(value),
    where: value < lo ? 'below' : value > hi ? 'above' : 'within',
  };
}

export const RANGE_WORDS = { below: 'Below the usual range', within: 'In the usual range', above: 'Above the usual range' } as const;

/** The measures with a usual range, and which one (2026-12-24: weight, skeletal muscle, protein, fat under the skin too). */
const RANGE_OF: Partial<Record<MeasureKey, keyof Ranges>> = {
  weight: 'weightKg', bmi: 'bmi', bodyFatPct: 'bodyFatPct', skeletalMusclePct: 'skeletalMusclePct', waterPct: 'waterPct',
  proteinPct: 'proteinPct', subcutaneousFatPct: 'subcutaneousFatPct', visceralFat: 'visceralFat',
};

/** A measure's usual range for this person, or null when it has none (or, for weight, under 18). */
export function rangeOf(key: MeasureKey, ranges: Ranges): Range | null {
  const k = RANGE_OF[key];
  return (k && ranges[k]) || null;
}

/** A range as shown under its bar: "117–154 lb", "18.5–25", "49–59%". */
export function rangeLabel(key: MeasureKey, [lo, hi]: Range, unit: Unit): string {
  if (key === 'weight') return `${Math.round(inUnit(lo, unit))}–${Math.round(inUnit(hi, unit))} ${unit}`;
  return `${lo}–${hi}${key === 'bmi' || key === 'visceralFat' ? '' : '%'}`;
}

/**
 * For a measure with no usual range, what a good number is, in a sentence (2026-12-24): metabolic age against their
 * own age, bone mass as a share of their weight (usually 3–5%), and why muscle, fat-free weight and resting calories have
 * no range. Null for the measures with a range, or with no value.
 */
export function measureGuide(key: MeasureKey, r: Reading, p: Pick<Person, 'age' | 'sex' | 'unit'>): string | null {
  const v = key === 'weight' ? null : r.metrics?.[key];
  if (v == null) return null;
  switch (key) {
    case 'metabolicAge': {
      const d = Math.round(v - p.age);
      const yours = d === 0 ? 'Yours is the same.' : d < 0 ? `Yours is ${-d} ${-d === 1 ? 'year' : 'years'} younger.`
        : `Yours is ${d} ${d === 1 ? 'year' : 'years'} older; more muscle brings it down.`;
      return `Good is your own age (${p.age}) or younger. ${yours}`;
    }
    case 'boneKg': {
      const lo = inUnit(r.weightKg * 0.03, p.unit), hi = inUnit(r.weightKg * 0.05, p.unit);
      return `Usually 3–5% of your weight (${lo.toFixed(1)}–${hi.toFixed(1)} ${p.unit} for you); yours is ${(v / r.weightKg * 100).toFixed(1)}%. It barely changes: walking and strength work help keep it.`;
    }
    case 'muscleKg': case 'fatFreeKg':
      return 'No usual range: it depends on your height and frame. Good is holding steady or going up, above all while losing weight.';
    case 'bmr':
      return 'No good or bad number: it’s what your body needs at rest, more with more muscle. Metabolic age compares it with others your size.';
    default:
      return null;
  }
}

/** The chart's ranges, in days (0: everything). */
export const CHART_RANGES = [
  { key: '1M', days: 30 },
  { key: '3M', days: 91 },
  { key: '1Y', days: 365 },
  { key: 'All', days: 0 },
] as const;
export type ChartRange = (typeof CHART_RANGES)[number]['key'];

export interface ChartPoint { x: number; y: number; value: number; at: string }
export interface ChartAxis { min: number; max: number; ticks: number[] }

/** Round tick steps for an axis: a whole-number step for weights, as people read scales. */
function niceStep(span: number, wanted: number): number {
  const raw = span / wanted;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** A padded axis around some values, with 3 or 4 round ticks. */
export function axisFor(values: readonly number[], minSpan = 2): ChartAxis {
  if (!values.length) return { min: 0, max: 1, ticks: [] };
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const step = niceStep(hi - lo, 3);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = min; t <= max + step / 1e6; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { min, max, ticks };
}

/** Readings in a chart range, ending at `now`. */
export function inRange(readings: readonly Reading[], days: number, now = Date.now()): Reading[] {
  if (!days) return [...readings];
  const from = now - days * DAY_MS;
  return readings.filter((r) => Date.parse(r.at) >= from);
}

/**
 * Points for one line, scaled into a box `width` × `height` (y down). x by time across [from, to]; y by the
 * axis. Readings with no value (no body reading for body fat) are skipped.
 */
export function chartPoints(readings: readonly Reading[], value: (r: Reading) => number | null, axis: ChartAxis,
  from: number, to: number, width: number, height: number): ChartPoint[] {
  const span = Math.max(1, to - from);
  const out: ChartPoint[] = [];
  for (const r of readings) {
    const v = value(r);
    if (v == null) continue;
    const x = ((Date.parse(r.at) - from) / span) * width;
    const y = height - ((v - axis.min) / Math.max(1e-9, axis.max - axis.min)) * height;
    out.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, value: v, at: r.at });
  }
  return out;
}

/** An SVG path through points; several readings in a day are joined like any others. */
export const pathOf = (pts: readonly ChartPoint[]): string =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');

/** Weigh-ins newest first, grouped by day ("Today", "Yesterday", "Mon, Dec 3"). */
export function byDay(readings: readonly Reading[], now = new Date()): { day: string; readings: Reading[] }[] {
  const out: { day: string; readings: Reading[] }[] = [];
  for (const r of [...readings].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const day = dayText(r.at, now);
    const last = out[out.length - 1];
    if (last && last.day === day) last.readings.push(r);
    else out.push({ day, readings: [r] });
  }
  return out;
}

/**
 * The weigh-in list, folded: the last 8 weeks one row each, then the last 12 months one row each, then a row
 * per year (opening to its months). Each opens one level: a week to its weigh-ins by day, a month to a row per
 * day. Newest first.
 */
export interface HistoryGroup {
  kind: 'week' | 'month' | 'year';
  /** Stays the same as weigh-ins come and go, for which rows are open: w:2026-12-14, m:2026-10, y:2025. */
  key: string;
  /** "This week", "Last week", "Dec 1 – 7", "October", "Oct 1 – 18", "December 2025", "2025", "Jan – Mar 2026". */
  label: string;
  readings: Reading[];
  /** A week's or a month's weigh-ins by day, newest first; empty for a year. */
  days: { day: string; readings: Reading[] }[];
  /** A year's months; empty otherwise. */
  months: HistoryGroup[];
  avgKg: number;
  /** Over the weigh-ins that have it (barefoot ones); null when none do. */
  avgFatPct: number | null;
  /** Mornings and evenings both: the averages are of one time only (the mornings, steadier, unless switched). */
  averageOf: WeighTime | null;
}

export const HISTORY_WEEKS = 8;
const HISTORY_MONTHS = 12;
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const mondayOf = (d: Date): Date => { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m; };
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function weekLabel(monday: Date, now: Date): string {
  const weeks = Math.round((mondayOf(now).getTime() - monday.getTime()) / (7 * DAY_MS));
  if (weeks === 0) return 'This week';
  if (weeks === 1) return 'Last week';
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const yearOf = (d: Date) => (d.getFullYear() !== now.getFullYear() || monday.getFullYear() !== sunday.getFullYear() ? `, ${d.getFullYear()}` : '');
  if (monday.getFullYear() !== sunday.getFullYear()) {
    return `${MONTHS[monday.getMonth()]} ${monday.getDate()}${yearOf(monday)} – ${MONTHS[sunday.getMonth()]} ${sunday.getDate()}${yearOf(sunday)}`;
  }
  const end = sunday.getMonth() === monday.getMonth() ? `${sunday.getDate()}` : `${MONTHS[sunday.getMonth()]} ${sunday.getDate()}`;
  return `${MONTHS[monday.getMonth()]} ${monday.getDate()} – ${end}${yearOf(sunday)}`;
}

function groupOf(kind: HistoryGroup['kind'], key: string, label: string, readings: Reading[], now: Date, time: WeighTime, months: HistoryGroup[] = []): HistoryGroup {
  const part = readings.filter((r) => isMorning(r.at) === (time === 'morning'));
  const averageOf = part.length > 0 && part.length < readings.length ? time : null;
  const use = averageOf ? part : readings;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const fats = use.map((r) => r.metrics?.bodyFatPct).filter((x): x is number => x != null);
  return {
    kind, key, label, readings, days: kind === 'year' ? [] : byDay(readings, now), months,
    avgKg: mean(use.map((r) => r.weightKg)), avgFatPct: fats.length ? mean(fats) : null, averageOf,
  };
}

export function historyGroups(readings: readonly Reading[], now = new Date(), time: WeighTime = 'morning'): HistoryGroup[] {
  const weeksFrom = mondayOf(now);
  weeksFrom.setDate(weeksFrom.getDate() - (HISTORY_WEEKS - 1) * 7);
  const monthsFrom = new Date(now.getFullYear(), now.getMonth() - (HISTORY_MONTHS - 1), 1);
  // Months before the weeks start: the one the weeks cut into is only its first days ("Oct 1 – 18").
  const cutDay = new Date(weeksFrom.getFullYear(), weeksFrom.getMonth(), weeksFrom.getDate() - 1);
  const cut = weeksFrom.getDate() !== 1 ? { y: cutDay.getFullYear(), m: cutDay.getMonth(), last: cutDay.getDate() } : null;
  const monthLabel = (y: number, m: number, inYear: boolean) => {
    if (cut && cut.y === y && cut.m === m) return `${MONTHS[m]} 1 – ${cut.last}${y !== now.getFullYear() ? `, ${y}` : ''}`;
    return inYear || y === now.getFullYear() ? FULL_MONTHS[m] : `${FULL_MONTHS[m]} ${y}`;
  };

  const out: HistoryGroup[] = [];
  const sorted = [...readings].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  let i = 0;
  const take = (keyOf: (d: Date) => string | null) => {
    const k = keyOf(new Date(sorted[i].at));
    const rs: Reading[] = [];
    while (i < sorted.length && keyOf(new Date(sorted[i].at)) === k) rs.push(sorted[i++]);
    return rs;
  };
  while (i < sorted.length) {
    const d = new Date(sorted[i].at);
    if (d >= weeksFrom) {
      const monday = mondayOf(d);
      const rs = take((x) => (x >= weeksFrom ? isoDay(mondayOf(x)) : null));
      out.push(groupOf('week', `w:${isoDay(monday)}`, weekLabel(monday, now), rs, now, time));
    } else if (d >= monthsFrom) {
      const y = d.getFullYear(), m = d.getMonth();
      const rs = take((x) => (x >= monthsFrom && x < weeksFrom ? `${x.getFullYear()}-${x.getMonth()}` : null));
      out.push(groupOf('month', `m:${y}-${String(m + 1).padStart(2, '0')}`, monthLabel(y, m, false), rs, now, time));
    } else {
      const y = d.getFullYear();
      const rs = take((x) => (x < monthsFrom ? String(x.getFullYear()) : null));
      const months: HistoryGroup[] = [];
      for (let j = 0; j < rs.length;) {
        const m = new Date(rs[j].at).getMonth();
        const ms: Reading[] = [];
        while (j < rs.length && new Date(rs[j].at).getMonth() === m) ms.push(rs[j++]);
        months.push(groupOf('month', `y:${y}:m:${String(m + 1).padStart(2, '0')}`, monthLabel(y, m, true), ms, now, time));
      }
      // A year the last 12 months cut into is only its first months: "Jan – Mar 2026".
      const label = monthsFrom.getFullYear() === y && monthsFrom.getMonth() > 0
        ? (monthsFrom.getMonth() === 1 ? `Jan ${y}` : `Jan – ${MONTHS[monthsFrom.getMonth() - 1]} ${y}`)
        : String(y);
      out.push(groupOf('year', `y:${y}`, label, rs, now, time, months));
    }
  }
  return out;
}

/** How solid a measure is: what the scale measures, plain arithmetic, a worked-out estimate, or a rough one. */
export type Solidity = 'Measured' | 'Formula' | 'Estimate' | 'Rough';

export type MeasureKey = 'weight' | keyof Metrics;

export interface Measure {
  key: MeasureKey;
  label: string;
  solidity: Solidity;
  /** One line: what it is and where it comes from. */
  about: string;
}

/** The 13 measures, in the order the page lists them. */
export const MEASURES: Measure[] = [
  { key: 'weight', label: 'Weight', solidity: 'Measured', about: 'Weighed by the scale.' },
  { key: 'bmi', label: 'BMI', solidity: 'Formula', about: 'Weight divided by height squared. It can’t tell muscle from fat.' },
  { key: 'bodyFatPct', label: 'Body fat', solidity: 'Estimate', about: 'Worked out from a tiny current through your feet, with your weight, height, age and sex.' },
  { key: 'fatFreeKg', label: 'Fat-free weight', solidity: 'Estimate', about: 'Everything but fat: muscle, bone, water and organs. Your weight less your body fat.' },
  { key: 'muscleKg', label: 'Muscle mass', solidity: 'Estimate', about: 'All muscle, including the heart and gut, plus the water in it. Worked out from body fat.' },
  { key: 'skeletalMusclePct', label: 'Skeletal muscle', solidity: 'Estimate', about: 'The muscles you move with, as a share of your weight. Worked out from body fat.' },
  { key: 'waterPct', label: 'Body water', solidity: 'Estimate', about: 'Water as a share of your weight. Worked out from body fat; it moves with what you’ve drunk.' },
  { key: 'proteinPct', label: 'Protein', solidity: 'Estimate', about: 'Protein as a share of your weight. Worked out from body fat.' },
  { key: 'boneKg', label: 'Bone mass', solidity: 'Estimate', about: 'The mineral weight of your bones. Worked out from body fat; it barely changes.' },
  { key: 'bmr', label: 'Resting calories', solidity: 'Estimate', about: 'Calories your body burns a day at complete rest (BMR, basal metabolic rate).' },
  { key: 'metabolicAge', label: 'Metabolic age', solidity: 'Estimate', about: 'The age whose average resting calories match yours, for your weight and height.' },
  { key: 'subcutaneousFatPct', label: 'Fat under the skin', solidity: 'Rough', about: 'This scale can’t see where fat is. A rough share of your body fat, from your sex and age.' },
  { key: 'visceralFat', label: 'Visceral fat', solidity: 'Rough', about: 'Fat around the organs, on a 1–30 scale (1–12 is usual). This scale can’t measure it: a rough guess from body fat, BMI and age.' },
];

/** A measure's value for a reading, as shown: "18.9%", "52.1 lb", "1,520 kcal", "41 yrs", "7". */
export function measureText(key: MeasureKey, r: Reading, unit: Unit): string {
  if (key === 'weight') return weightText(r.weightKg, unit);
  const v = r.metrics?.[key];
  if (v == null) return '—';
  switch (key) {
    case 'bmi': return v.toFixed(1);
    case 'fatFreeKg': case 'muscleKg': case 'boneKg': return weightText(v, unit);
    case 'bmr': return `${Math.round(v).toLocaleString('en-US')} kcal`;
    case 'metabolicAge': return `${Math.round(v)} yrs`;
    case 'visceralFat': return String(Math.round(v));
    default: return `${v.toFixed(1)}%`;
  }
}

/** "1.2 lb less than a week ago", or "Same as a week ago". */
export function againstText(change: string, ago: string): string {
  return change === 'No change' ? `Same as ${ago}` : `${change} than ${ago}`;
}

/** A measure's number, for changes over time (kilograms for the masses). */
export function measureValue(key: MeasureKey, r: Reading): number | null {
  if (key === 'weight') return r.weightKg;
  return r.metrics?.[key] ?? null;
}

/** How a measure moved between two readings, in its own terms: "1.2 lb less", "0.8 points more". */
export function measureChange(key: MeasureKey, now: Reading, then: Reading, unit: Unit): string | null {
  const a = measureValue(key, now);
  const b = measureValue(key, then);
  if (a == null || b == null) return null;
  const d = a - b;
  switch (key) {
    case 'weight': case 'fatFreeKg': case 'muscleKg': case 'boneKg': return changeText(d, unit);
    case 'bmr': return Math.abs(d) < 1 ? 'No change' : `${Math.round(Math.abs(d))} kcal ${d < 0 ? 'less' : 'more'}`;
    case 'metabolicAge': return Math.abs(d) < 1 ? 'No change' : `${Math.round(Math.abs(d))} yrs ${d < 0 ? 'younger' : 'older'}`;
    case 'visceralFat': return Math.abs(d) < 1 ? 'No change' : `${Math.round(Math.abs(d))} ${d < 0 ? 'lower' : 'higher'}`;
    case 'bmi': return pointsText(d);
    default: return pointsText(d);
  }
}

/** How far a weight may be from someone's last before HomeHub asks "is it really yours?": as the server matches. */
const CLAIM_KG = 2;
const CLAIM_SHARE = 0.03;
const CLAIM_DAYS = 90;

/**
 * Before a weigh-in is given to someone: its gap from their last weigh-in when that's more than the scale would
 * ever match to them (2 kg or 3%), so a wrong tap gets a second look. Null when it's close, or there's nothing
 * recent to compare.
 */
export function claimGap(weightKg: number, person: Person, now = Date.now()): { deltaKg: number; last: Reading } | null {
  const last = person.latest;
  if (!last || now - Date.parse(last.at) > CLAIM_DAYS * DAY_MS) return null;
  const deltaKg = weightKg - last.weightKg;
  return Math.abs(deltaKg) > Math.max(CLAIM_KG, CLAIM_SHARE * last.weightKg) ? { deltaKg, last } : null;
}

// ── Comparing measures ───────────────────────────────────────────

/** What the measures are compared with: the weigh-in before, about a week before, or about a month before. */
export type CompareWith = 'last' | 'week' | 'month';
export const COMPARE_WITH: { key: CompareWith; label: string; words: string }[] = [
  { key: 'last', label: 'Last', words: 'the weigh-in before' },
  { key: 'week', label: 'Week', words: 'a week before' },
  { key: 'month', label: 'Month', words: 'a month before' },
];

/** The weigh-in to compare `shown` with, from the readings (oldest first); null when there's none. */
export function compareReading(readings: readonly Reading[], shownId: number, mode: CompareWith): Reading | null {
  const i = readings.findIndex((r) => r.id === shownId);
  if (i <= 0) return null;
  if (mode === 'last') return readings[i - 1];
  return readingAgo(readings.slice(0, i + 1), mode === 'week' ? 7 : 30);
}

/** Which way is the better way for a measure to move, whatever the goal (weight and the rest: neither). */
export const BETTER_WAY: Partial<Record<MeasureKey, 1 | -1>> = {
  bodyFatPct: -1, fatFreeKg: 1, muscleKg: 1, skeletalMusclePct: 1, proteinPct: 1, metabolicAge: -1, subcutaneousFatPct: -1, visceralFat: -1,
};

/**
 * A measure's change in a few characters, for a column beside it: "−0.6" (in the person's unit for the masses),
 * "+12" for calories, "same"; with whether it moved the better way (null: neither way is better, or no change).
 */
export function shortChange(key: MeasureKey, now: Reading, then: Reading, unit: Unit): { text: string; better: boolean | null } | null {
  const a = measureValue(key, now);
  const b = measureValue(key, then);
  if (a == null || b == null) return null;
  const mass = key === 'weight' || key === 'fatFreeKg' || key === 'muscleKg' || key === 'boneKg';
  const whole = key === 'bmr' || key === 'metabolicAge' || key === 'visceralFat';
  const d = mass && unit === 'lb' ? (a - b) / KG_PER_LB : a - b;
  const shown = whole ? Math.round(Math.abs(d)) : Math.round(Math.abs(d) * 10) / 10;
  if (shown === 0) return { text: 'same', better: null };
  const way = BETTER_WAY[key];
  return { text: `${d < 0 ? '−' : '+'}${whole ? shown.toLocaleString('en-US') : shown.toFixed(1)}`, better: way ? Math.sign(d) === way : null };
}

/**
 * A measure over the month up to the weigh-in shown, as SVG polyline points in a `width`×`height` box, and where
 * the shown one is; null with fewer than two to draw.
 */
export function sparkline(readings: readonly Reading[], key: MeasureKey, shownId: number, width = 300, height = 48):
  { points: string; x: number; y: number; from: string; to: string } | null {
  const shown = readings.find((r) => r.id === shownId);
  if (!shown) return null;
  const end = Date.parse(shown.at);
  const inMonth = readings.filter((r) => { const t = Date.parse(r.at); return t <= end && t >= end - 30 * DAY_MS && measureValue(key, r) != null; });
  if (inMonth.length < 2) return null;
  const vals = inMonth.map((r) => measureValue(key, r)!);
  const lo = Math.min(...vals);
  const span = Math.max(...vals) - lo || 1;
  const start = Date.parse(inMonth[0].at);
  const x = (r: Reading) => Math.round(((Date.parse(r.at) - start) / Math.max(1, end - start)) * width * 10) / 10;
  const y = (v: number) => Math.round((height - 4 - ((v - lo) / span) * (height - 8)) * 10) / 10;
  return {
    points: inMonth.map((r, i) => `${x(r)},${y(vals[i])}`).join(' '),
    x: x(shown), y: y(measureValue(key, shown)!),
    from: dayText(inMonth[0].at), to: dayText(shown.at),
  };
}
