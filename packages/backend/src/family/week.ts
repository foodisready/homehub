/**
 * How the week went at home, for the family: for each person with a daily check-in, when they were up each
 * morning (the first sign of them, as the check-in counts signs), their usual time from the three weeks before,
 * and whether they were up later than usual on several days, which can be the first sign something's changed.
 * With it, the reminders that ask back ("食咗藥未呀？") and how they were answered, the tai chi times and how many
 * were done, and any calls for help.
 *
 * Shown on the Family page (GET /api/family/week), and sent once a week to the phones and email the check-ins
 * tell, when turned on (Sunday 7 PM to start). Nothing new is recorded: it reads what HomeHub already keeps
 * (Activity, 90 days by default), so it only knows what the check-in can see.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { isActiveServer } from '../system/role';
import { sendPushToAll } from '../push/push.service';
import { emailConfigured, sendEmail } from '../notifications/providers/email';
import { say } from '../messages/say';
import { dayKey, listCheckins, localTime, runningShare, signsBetween, type Checkin } from './checkin';
import { routineById } from './movement/routines';

export const WEEK_DAYS = 7;
/** The weeks before, for each person's usual time. */
export const USUAL_DAYS = 21;
/** At least this many mornings with a sign before there's a usual time to compare with. */
const USUAL_MIN = 7;
/** Up this much later than usual (or no sign at all by the check time) counts as a late morning. */
export const LATE_BY_MIN = 60;
/** This many late mornings in the week is worth a mention. */
export const LATE_DAYS = 3;

export interface Morning {
  day: string;
  weekday: number;
  /** The first sign of them, between the check-in's start and its check time. */
  firstAt: string | null;
  what: string | null;
  /** HomeHub was off almost all morning: the day says nothing either way. */
  homehubOff: boolean;
  /** Not a day the check-in checks. */
  offDay: boolean;
  /** Later than usual by LATE_BY_MIN, or no sign by the check time. */
  late: boolean;
}

export interface PersonWeek {
  checkinId: number;
  name: string;
  by: string;
  mornings: Morning[];
  /** Their usual first sign, "HH:MM" (the middle one of the weeks before), or null when there's too little to go on. */
  usual: string | null;
  /** Mornings up later than usual, or with no sign by the check time. */
  lateDays: string[];
  /** The days with no sign by the check time. */
  noSign: string[];
  /** Asked at home "are you OK?" this week: how many days, and the answers. */
  asked: { days: number; ok: number; notOk: number; noAnswer: number };
}

export interface ReminderWeek { id: number; text: string; asked: number; yes: number; no: number; noAnswer: number }
export interface MovementWeek { id: number; name: string | null; routine: string; routineName: string; asked: number; yes: number; done: number }

export interface Week {
  from: string;
  to: string;
  people: PersonWeek[];
  reminders: ReminderWeek[];
  movement: MovementWeek[];
  sos: number;
}

const minutesOf = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
const dayBack = (now: Date, n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);

/** The first sign each morning, from the check-in's start to its check time. */
function morning(c: Checkin, d: Date): Omit<Morning, 'late'> {
  const day = dayKey(d);
  const from = localTime(day, c.from);
  const by = localTime(day, c.by);
  const first = signsBetween(c, from, by, 1)[0] ?? null;
  return { day, weekday: d.getDay(), firstAt: first?.at ?? null, what: first?.what ?? null, homehubOff: runningShare(from, by) < 0.05, offDay: !c.days.includes(d.getDay()) };
}

/**
 * The week up to now: the last seven days, ending today once today's check time has passed (else yesterday),
 * so a morning still going isn't counted as one with no sign.
 */
export function personWeek(c: Checkin, now = new Date()): PersonWeek {
  const endsToday = now.getTime() >= localTime(dayKey(now), c.by);
  const last = endsToday ? 0 : 1;
  const before: number[] = [];
  for (let i = last + WEEK_DAYS + USUAL_DAYS - 1; i >= last + WEEK_DAYS; i--) {
    const m = morning(c, dayBack(now, i));
    if (m.firstAt && !m.offDay) before.push(minutesOf(m.firstAt));
  }
  const usualMin = before.length >= USUAL_MIN ? median(before) : null;
  const mornings: Morning[] = [];
  for (let i = last + WEEK_DAYS - 1; i >= last; i--) {
    const m = morning(c, dayBack(now, i));
    const counts = !m.homehubOff && !m.offDay;
    const late = counts && (!m.firstAt || (usualMin !== null && minutesOf(m.firstAt) >= usualMin + LATE_BY_MIN));
    mornings.push({ ...m, late });
  }
  const days = mornings.map((m) => m.day);
  const asks = getDb().prepare(`SELECT answer, answered_at FROM checkin_asks WHERE checkin_id = ? AND day >= ? AND day <= ?`)
    .all(c.id, days[0], days.at(-1)) as { answer: string | null }[];
  return {
    checkinId: c.id,
    name: c.name,
    by: c.by,
    mornings,
    usual: usualMin === null ? null : hhmm(usualMin),
    lateDays: mornings.filter((m) => m.late).map((m) => m.day),
    noSign: mornings.filter((m) => !m.firstAt && !m.homehubOff && !m.offDay).map((m) => m.day),
    asked: {
      days: asks.length,
      ok: asks.filter((a) => a.answer === 'yes').length,
      notOk: asks.filter((a) => a.answer === 'no').length,
      noAnswer: asks.filter((a) => !a.answer).length,
    },
  };
}

/** How the week went: everyone with a check-in that's on, the reminders that ask back, the tai chi times, calls for help. */
export function weekSummary(now = new Date()): Week {
  const to = dayKey(now);
  const from = dayKey(dayBack(now, WEEK_DAYS - 1));
  const db = getDb();
  const people = listCheckins().filter((c) => c.enabled).map((c) => personWeek(c, now));
  const reminders = (db.prepare(`
    SELECT r.id, r.text, COUNT(a.id) asked, SUM(a.answer = 'yes') yes, SUM(a.answer = 'no') no, SUM(a.answer IS NULL) none
    FROM reminders r JOIN reminder_asks a ON a.reminder_id = r.id
    WHERE a.day >= ? AND a.day <= ? GROUP BY r.id ORDER BY r.at_time
  `).all(from, to) as { id: number; text: string; asked: number; yes: number | null; no: number | null; none: number | null }[])
    .map((r) => ({ id: r.id, text: r.text, asked: r.asked, yes: r.yes ?? 0, no: r.no ?? 0, noAnswer: r.none ?? 0 }));
  const movement = (db.prepare(`
    SELECT t.id, t.name, t.routine, SUM(i.asks > 0) asked, SUM(i.answer = 'yes') yes, SUM(i.started) done
    FROM movement_times t JOIN movement_invites i ON i.time_id = t.id
    WHERE i.day >= ? AND i.day <= ? GROUP BY t.id ORDER BY t.at_time
  `).all(from, to) as { id: number; name: string | null; routine: string; asked: number | null; yes: number | null; done: number | null }[])
    .map((t) => ({ id: t.id, name: t.name, routine: t.routine, routineName: routineById(t.routine)?.name.en ?? t.routine, asked: t.asked ?? 0, yes: t.yes ?? 0, done: t.done ?? 0 }));
  const sos = (db.prepare('SELECT COUNT(*) n FROM sos_alerts WHERE started_at >= ?').get(new Date(localTime(from, '00:00')).toISOString()) as { n: number }).n;
  return { from, to, people, reminders, movement, sos };
}

// ── The note, once a week ───────────────────────────────────────

const clockOf = (hm: string) => new Date(2000, 0, 1, ...hm.split(':').map(Number) as [number, number]).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const weekdayOf = (day: string) => new Date(localTime(day, '12:00')).toLocaleDateString([], { weekday: 'short' });

/** The note's words, one line each, in the family's language (the Family page's: English for now). */
export function noteLines(w: Week, lang: 'en' | 'yue' | 'zh' | 'vi' = 'en'): string[] {
  const lines: string[] = [];
  for (const p of w.people) {
    const seen = p.mornings.filter((m) => m.firstAt).length;
    const counted = p.mornings.filter((m) => !m.homehubOff && !m.offDay).length;
    if (p.usual) lines.push(say('week.mornings', lang, { name: p.name, usual: clockOf(p.usual), seen, days: counted }));
    else lines.push(say('week.mornings.new', lang, { name: p.name, seen, days: counted }));
    if (p.lateDays.length >= LATE_DAYS) lines.push(say('week.later', lang, { name: p.name, n: p.lateDays.length, days: p.lateDays.map(weekdayOf) }));
    else if (p.noSign.length) lines.push(say('week.no_sign', lang, { name: p.name, n: p.noSign.length, by: clockOf(p.by) }));
    if (p.asked.notOk) lines.push(say('week.not_ok', lang, { name: p.name, n: p.asked.notOk }));
  }
  for (const t of w.movement) lines.push(say('week.tai_chi', lang, { name: t.name ?? '', routine: t.routineName, done: t.done, asked: t.asked }));
  for (const r of w.reminders) lines.push(say('week.reminder', lang, { text: r.text.slice(0, 60), yes: r.yes, asked: r.asked }));
  if (w.sos) lines.push(say('week.sos', lang, { n: w.sos }));
  return lines;
}

export interface NoteSettings { enabled: boolean; day: number; at: string }
const DEFAULT: NoteSettings = { enabled: false, day: 0, at: '19:00' };

export function noteSettings(): NoteSettings {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'family_week_note'").get() as { value: string } | undefined;
  try { return { ...DEFAULT, ...(row ? JSON.parse(row.value) : {}) }; } catch { return DEFAULT; }
}

export class WeekNoteError extends Error {}

export function saveNoteSettings(input: unknown): NoteSettings {
  const b = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const s = { ...noteSettings() };
  if (b.enabled !== undefined) { if (typeof b.enabled !== 'boolean') throw new WeekNoteError('enabled must be true or false'); s.enabled = b.enabled; }
  if (b.day !== undefined) { if (!Number.isInteger(b.day) || (b.day as number) < 0 || (b.day as number) > 6) throw new WeekNoteError('day must be 0 (Sunday) to 6'); s.day = b.day as number; }
  if (b.at !== undefined) { if (typeof b.at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.at)) throw new WeekNoteError('at must be a time, HH:MM'); s.at = b.at; }
  getDb().prepare("INSERT INTO settings (key, value) VALUES ('family_week_note', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(s));
  return s;
}

let tell = async (title: string, body: string): Promise<void> => {
  sendPushToAll(title, body, { url: '/family#week', tag: 'homehub-week' });
  if (emailConfigured()) await sendEmail({ subject: title, text: `${body}\n\n— HomeHub` }).catch((err) => logger.warn({ err }, 'Weekly note email failed'));
};
export function setWeekTellForTests(fn: typeof tell): void { tell = fn; }

/** Sends the note now. False when there's nothing to say: no check-ins, reminders or tai chi times this week. */
export async function sendNote(now = new Date()): Promise<boolean> {
  const w = weekSummary(now);
  const lines = noteLines(w);
  if (!lines.length) return false;
  await tell(say('week.title', 'en', { names: w.people.map((p) => p.name) }), lines.join('\n'));
  return true;
}

/** Sends the note when its day and time come round: once a week, and not late by more than three hours. */
export async function checkNote(now = new Date()): Promise<boolean> {
  const s = noteSettings();
  if (!s.enabled || now.getDay() !== s.day) return false;
  const today = dayKey(now);
  const at = localTime(today, s.at);
  if (now.getTime() < at || now.getTime() > at + 3 * 3_600_000) return false;
  const sent = getDb().prepare("SELECT value FROM settings WHERE key = 'family_week_note_sent'").get() as { value: string } | undefined;
  if (sent?.value === today) return false;
  getDb().prepare("INSERT INTO settings (key, value) VALUES ('family_week_note_sent', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(today);
  return sendNote(now);
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startWeekNote(): void {
  if (timer) return;
  timer = setInterval(() => {
    if (!isActiveServer()) return;
    checkNote().catch((err) => logger.warn({ err }, 'Weekly note failed'));
  }, 60_000);
  timer.unref?.();
}
