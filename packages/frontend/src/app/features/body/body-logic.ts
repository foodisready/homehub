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
export interface Ranges { bmi: Range; bodyFatPct: Range; waterPct: Range; visceralFat: Range }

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

/**
 * The reading about `days` before the latest one, to say how things have moved: the closest one to that day,
 * at least half that long before. Null when the history doesn't go back far enough.
 */
export function readingAgo(readings: readonly Reading[], days: number): Reading | null {
  if (readings.length < 2) return null;
  const latest = readings[readings.length - 1];
  const t = Date.parse(latest.at);
  const target = t - days * DAY_MS;
  let best: Reading | null = null;
  for (const r of readings) {
    const rt = Date.parse(r.at);
    if (t - rt < days * DAY_MS * 0.5) continue;
    if (!best || Math.abs(rt - target) < Math.abs(Date.parse(best.at) - target)) best = r;
  }
  // Much further back than asked (a 7-day change from a reading 3 months old) says little.
  if (best && t - Date.parse(best.at) > days * DAY_MS * 2.5) return null;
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

/** One week of weigh-ins (Monday to Sunday), newest first, with its averages for the collapsed row. */
export interface WeekGroup {
  /** The Monday, as yyyy-mm-dd: stays the same as weigh-ins come and go, for which weeks are open. */
  key: string;
  /** "This week", "Last week", "Dec 1 – 7", "Nov 24 – Dec 1", "Dec 29, 2025 – Jan 4, 2026". */
  label: string;
  readings: Reading[];
  days: { day: string; readings: Reading[] }[];
  avgKg: number;
  /** Averaged over the weigh-ins that have it (barefoot ones); null when none do. */
  avgFatPct: number | null;
}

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

/** Weigh-ins by week, newest week first: a few months of daily weigh-ins as a dozen rows, not ninety. */
export function byWeek(readings: readonly Reading[], now = new Date()): WeekGroup[] {
  const weeks = new Map<string, { monday: Date; readings: Reading[] }>();
  for (const r of [...readings].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const monday = mondayOf(new Date(r.at));
    const key = isoDay(monday);
    const w = weeks.get(key);
    if (w) w.readings.push(r);
    else weeks.set(key, { monday, readings: [r] });
  }
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return [...weeks.entries()].map(([key, w]) => {
    const fats = w.readings.map((r) => r.metrics?.bodyFatPct).filter((x): x is number => x != null);
    return {
      key, label: weekLabel(w.monday, now), readings: w.readings, days: byDay(w.readings, now),
      avgKg: mean(w.readings.map((r) => r.weightKg)), avgFatPct: fats.length ? mean(fats) : null,
    };
  });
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
