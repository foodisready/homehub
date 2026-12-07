/** GET /api/family and its parts. Times are the home's local "HH:MM"; days are weekdays, 0 = Sunday. */

export interface Checkin {
  id: number; name: string; enabled: boolean;
  from: string; by: string; days: number[];
  devices: number[] | null; motion: number[] | null; appUsers: string[] | null;
  voice: boolean; water: boolean; pausedUntil: string | null;
  /** Ask at home ("亞娘，你冇事吖嘛？") before telling the family, in this language. */
  askFirst: boolean; askLang: 'auto' | VoiceLanguage;
  lastDay: string | null; lastResult: 'ok' | 'asking' | 'alerted' | 'all-clear' | 'missed' | 'away' | null;
  lastSignAt: string | null; lastSign: string | null; alertedAt: string | null;
  /** The question asked at home on lastDay, if it asked. */
  lastAsk: { firstAt: string; asks: number; said: number; answer: 'yes' | 'no' | null; answeredAt: string | null; closed: boolean } | null;
  /** A quiet spell later in the day: 3, 4 or 6 hours with no sign between quietFrom and quietTo; null for off. */
  quietHours: number | null; quietFrom: string; quietTo: string;
  /** The spell now: asking at home, or the family told; when it began; when the family was last told of one. */
  quietState: 'asking' | 'alerted' | null; quietSpell: string | null; quietAlertedAt: string | null;
}

export type VoiceLanguage = 'en' | 'yue' | 'zh' | 'vi';

export interface Reminder {
  id: number; text: string; language: 'auto' | VoiceLanguage; at: string; days: number[]; enabled: boolean;
  lastDay: string | null; lastStatus: string | null; lastSaidAt: string | null;
  ask: boolean; answers: AskDay[];
  /** A one-time reminder's day, YYYY-MM-DD; null for one that repeats. */
  onDay: string | null;
}

/** A day's answer to a reminder that asks back. */
export interface AskDay { id: number; day: string; answer: 'yes' | 'no' | null; asks: number; answeredAt: string | null; answeredBy: string | null; toldAt: string | null }

export interface Family {
  checkins: Checkin[];
  reminders: Reminder[];
  audience: { phones: number; people: string[]; emails: number };
  voice: { enabled: boolean; languages: VoiceLanguage[]; speakers: { name: string; connected: boolean; announce: boolean | null }[] };
  users: string[];
  motionRules: { id: number; name: string; ring: boolean }[];
  hasFlowSensor: boolean;
  timezone: string;
  sos: SosView;
}

export interface SosAlert {
  id: number; startedAt: string; via: 'voice' | 'button' | 'app'; place: string | null; who: string;
  lang: VoiceLanguage | null; heard: string | null; rounds: number; lastRoundAt: string | null;
  told: { phones: number; emails: number; texts: number; calls: number } | null;
  ackedAt: string | null; ackedBy: string | null; cancelledAt: string | null; cancelledBy: string | null; endedAt: string | null;
}

export interface SosButton { id: number; name: string; lastUsedAt: string | null; help: string | null; cancel: string | null }

export interface SosView {
  open: SosAlert | null;
  recent: SosAlert[];
  who: string;
  settings: { who: string | null; calls: boolean };
  /** Numbers texted (and called, if calls are on); 0 without Twilio. */
  texts: number;
  /** Admins only. */
  buttons: SosButton[];
}

/** "by voice on Kitchen speaker", "with the Bedside button", "in the app (Mum)". */
export function howText(a: Pick<SosAlert, 'via' | 'place'>): string {
  if (a.via === 'voice') return a.place ? `by voice on ${a.place}` : 'by voice';
  if (a.via === 'button') return a.place ? `with the ${a.place} button` : 'with a button';
  return a.place ? `in the app (${a.place})` : 'in the app';
}

export interface Sign { at: string; what: string }
export interface PreviewDay { day: string; weekday: number; first: Sign | null; alert: boolean; homehubOff: boolean }

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const LANGUAGE_NAME: Record<VoiceLanguage, string> = { en: 'English', yue: 'Cantonese', zh: 'Mandarin', vi: 'Vietnamese' };

/** "HH:MM" as the person's clock shows it: 9:00 AM, or 09:00. */
export function clockText(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Minutes after midnight. */
export const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function daysText(days: number[]): string {
  const s = [...days].sort().join('');
  if (s === '0123456') return 'Every day';
  if (s === '12345') return 'Weekdays';
  if (s === '06') return 'Weekends';
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS[d]).join(', ');
}

/** A one-time reminder's day: "Today", "Tomorrow", "Tue, Nov 24", by the home's calendar. */
export function onceText(day: string, timezone?: string, now = Date.now()): string {
  const key = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: timezone });
  if (day === key(now)) return 'Today';
  if (day === key(now + 86_400_000)) return 'Tomorrow';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

/** A time from the server, in the home's time zone. */
export function timeIn(iso: string, timezone: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: timezone });
}

/** Today in the home's time zone, YYYY-MM-DD. */
export function todayIn(timezone: string): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: timezone });
}

export function errorText(e: unknown, fallback: string): string {
  const err = (e as { error?: { error?: string } })?.error?.error;
  return typeof err === 'string' && err ? err : fallback;
}
