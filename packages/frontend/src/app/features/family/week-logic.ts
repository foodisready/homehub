/**
 * How the week went (GET /api/family/week, backend family/week.ts), put into words for the Family page.
 * Plain logic, tested by week-logic.spec.ts.
 */
export interface Morning { day: string; weekday: number; firstAt: string | null; what: string | null; homehubOff: boolean; offDay: boolean; late: boolean }
export interface PersonWeek {
  checkinId: number; name: string; by: string; mornings: Morning[]; usual: string | null; lateDays: string[]; noSign: string[];
  asked: { days: number; ok: number; notOk: number; noAnswer: number };
}
export interface ReminderWeek { id: number; text: string; asked: number; yes: number; no: number; noAnswer: number }
export interface MovementWeek { id: number; name: string | null; routine: string; routineName: string; asked: number; yes: number; done: number }
export interface NoteSettings { enabled: boolean; day: number; at: string }
export interface Week { from: string; to: string; people: PersonWeek[]; reminders: ReminderWeek[]; movement: MovementWeek[]; sos: number; note: NoteSettings }

/** As the backend: this many late mornings is worth a mention. */
export const LATE_DAYS = 3;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const clockOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return clock(new Date(2000, 0, 1, h, m)); };

/** One morning in the week's row: the time they were first seen, or why there isn't one. */
export function morningText(m: Morning): { text: string; tone: 'good' | 'late' | 'none' | 'off' } {
  if (m.homehubOff) return { text: 'HomeHub off', tone: 'off' };
  if (m.firstAt) return { text: clock(new Date(m.firstAt)), tone: m.late ? 'late' : 'good' };
  if (m.offDay) return { text: '—', tone: 'off' };
  return { text: 'No sign', tone: 'none' };
}

/** What the week says about someone, worst first: a run of late mornings, then mornings with no sign, then all's well. */
export function personLine(p: PersonWeek): { text: string; tone: 'good' | 'warn' | 'plain' } {
  const weekday = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00`).getDay()].slice(0, 3);
  if (p.asked.notOk) return { text: `${p.name} said they weren’t OK ${p.asked.notOk === 1 ? 'once' : `${p.asked.notOk} times`} this week.`, tone: 'warn' };
  if (p.lateDays.length >= LATE_DAYS) {
    return { text: `Up later than usual on ${p.lateDays.length} days (${p.lateDays.map(weekday).join(', ')}). It may be nothing, but maybe give ${p.name} a call.`, tone: 'warn' };
  }
  if (p.noSign.length) return { text: `No sign by ${clockOf(p.by)} on ${p.noSign.map(weekday).join(', ')}.`, tone: 'plain' };
  const seen = p.mornings.filter((m) => m.firstAt).length;
  if (!seen) return { text: 'Nothing seen this week.', tone: 'plain' };
  return { text: p.usual ? `Up as usual: by about ${clockOf(p.usual)}.` : `Up and about on ${seen} mornings. The usual time shows after a few weeks.`, tone: 'good' };
}

/** "Asked “are you OK?” on 3 days: OK each time." */
export function askedLine(p: PersonWeek): string | null {
  const a = p.asked;
  if (!a.days) return null;
  const parts = [a.ok && (a.ok === a.days ? (a.days === 1 ? 'OK' : 'OK each time') : `OK ${a.ok}`), a.notOk && `not OK ${a.notOk}`, a.noAnswer && `no answer ${a.noAnswer}`].filter(Boolean);
  return `Asked “are you OK?” on ${a.days} ${a.days === 1 ? 'day' : 'days'}: ${parts.join(', ')}.`;
}
