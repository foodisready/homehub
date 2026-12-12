/**
 * Tai chi times: "嫲嫲，打太極時間喇。要唔要開始八式太極拳？" at 8:30 on the master bedroom speaker, on the days chosen.
 * A yes ("好", "要", "có", "sure") and that speaker leads the routine there and then (session.ts); a no ("唔要", "不了",
 * "not today") and it's left for the day, with a kind word. No answer, and it asks once more ten minutes later, then
 * lets it be: it's an invitation, so nobody is told and nothing is counted against anyone.
 *
 * Said through the reminders' queue (family/reminders.ts announce) on that one speaker, as a question the bridge
 * listens to the answer of (kind 'movement' in /internal/voice/config's `asking`). Only the active server asks, and
 * not while Away mode pauses the family's reminders.
 */
import { getDb } from '../../db';
import { logger } from '../../logger';
import { say } from '../../messages/say';
import { awayPausesFamily } from '../../home/away-state';
import { isActiveServer } from '../../system/role';
import { getVoiceSettings, lastBridgeReport, type VoiceLanguage } from '../../system/voice-bridge';
import { dayKey, localTime } from '../checkin';
import { announce } from '../reminders';
import { routineById } from './routines';
import { sessionNow, startSession } from './session';

export interface MovementTime {
  id: number;
  /** Who it's for, as the speaker greets them ("嫲嫲"); null to just say it's time. */
  name: string | null;
  at: string;
  days: number[];
  routine: string;
  speaker: string;
  lang: VoiceLanguage;
  enabled: boolean;
  /**
   * How today's went: asked (and when), the answer, whether the routine started; null if not asked today. `note`: why
   * it wasn't asked: 'late' (HomeHub was off), 'away', 'voice' (voice control off), 'busy' (a routine was going),
   * 'speaker' (not connected).
   */
  today: { askedAt: string; answer: 'yes' | 'no' | null; started: boolean; note: MovementNote | null } | null;
}

export type MovementNote = 'late' | 'away' | 'voice' | 'busy' | 'speaker';

export class MovementTimeError extends Error {}

interface Row { id: number; name: string | null; at_time: string; days: string; routine: string; speaker: string; lang: string; enabled: number; last_day: string | null }
interface InviteRow { id: number; time_id: number; day: string; first_at: string; last_at: string; asks: number; answer: string | null; answered_at: string | null; started: number; note: string | null }

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const LANGS: VoiceLanguage[] = ['en', 'yue', 'zh', 'vi'];
/** A time missed by more than this (HomeHub was off) isn't asked late. */
const LATE_LIMIT_MS = 15 * 60_000;
export const ASK_AGAIN_MS = 10 * 60_000;
export const MOST_ASKS = 2;
const TICK_MS = 15_000;
const MOST_TIMES = 12;

function invite(timeId: number, day: string): InviteRow | undefined {
  return getDb().prepare('SELECT * FROM movement_invites WHERE time_id = ? AND day = ?').get(timeId, day) as InviteRow | undefined;
}

function toTime(r: Row, today = dayKey(new Date())): MovementTime {
  const i = invite(r.id, today);
  return {
    id: r.id, name: r.name, at: r.at_time, days: [...r.days].map(Number), routine: r.routine, speaker: r.speaker,
    lang: r.lang as VoiceLanguage, enabled: !!r.enabled,
    today: i ? { askedAt: i.first_at, answer: i.answer as 'yes' | 'no' | null, started: !!i.started, note: i.note as MovementNote | null } : null,
  };
}

export function listMovementTimes(): MovementTime[] {
  const today = dayKey(new Date());
  return (getDb().prepare('SELECT * FROM movement_times ORDER BY at_time, id').all() as Row[]).map((r) => toTime(r, today));
}

export function getMovementTime(id: number): MovementTime | null {
  const r = getDb().prepare('SELECT * FROM movement_times WHERE id = ?').get(id) as Row | undefined;
  return r ? toTime(r) : null;
}

/** A time as it would be saved, checked; throws MovementTimeError for what's wrong. */
export function readMovementTime(input: unknown, existing: MovementTime | null = null): Omit<MovementTime, 'id' | 'today'> {
  if (!input || typeof input !== 'object') throw new MovementTimeError('Expected an object');
  const b = input as Record<string, unknown>;
  const rawName = 'name' in b ? b['name'] : existing?.name ?? null;
  const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : null;
  if (name && name.length > 40) throw new MovementTimeError('The name is up to 40 characters');
  const at = b['at'] ?? existing?.at;
  if (typeof at !== 'string' || !HHMM.test(at)) throw new MovementTimeError('at must be a time, HH:MM');
  const days = b['days'] ?? existing?.days ?? [0, 1, 2, 3, 4, 5, 6];
  if (!Array.isArray(days) || !days.length || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    throw new MovementTimeError('days must be a list of weekdays, 0 (Sunday) to 6');
  }
  const routine = b['routine'] ?? existing?.routine;
  if (typeof routine !== 'string' || !routineById(routine)) throw new MovementTimeError('Which routine?');
  const speaker = b['speaker'] ?? existing?.speaker;
  if (typeof speaker !== 'string' || !speaker.trim()) throw new MovementTimeError('Which speaker asks?');
  const lang = b['lang'] ?? existing?.lang;
  if (!LANGS.includes(lang as VoiceLanguage)) throw new MovementTimeError(`lang must be one of ${LANGS.join(', ')}`);
  if (!getVoiceSettings().languages.includes(lang as VoiceLanguage)) {
    throw new MovementTimeError('That language isn’t on in Settings → Voice control, so the speaker can’t ask in it yet');
  }
  const enabled = 'enabled' in b ? b['enabled'] === true : existing?.enabled ?? true;
  return { name, at, days: [...new Set(days as number[])].sort(), routine, speaker: speaker.trim(), lang: lang as VoiceLanguage, enabled };
}

export function saveMovementTime(input: unknown, id?: number): MovementTime {
  const existing = id ? getMovementTime(id) : null;
  if (id && !existing) throw new MovementTimeError('No such tai chi time');
  const t = readMovementTime(input, existing);
  const db = getDb();
  // A time already passed today waits for tomorrow, so saving at 8:35 doesn't ask an 8:30 one now.
  const today = dayKey(new Date());
  const passed = Date.now() >= localTime(today, t.at);
  const values = [t.name, t.at, t.days.join(''), t.routine, t.speaker, t.lang, t.enabled ? 1 : 0];
  if (existing) {
    const lastDay = existing.at !== t.at ? (passed ? today : null) : (getDb().prepare('SELECT last_day FROM movement_times WHERE id = ?').get(existing.id) as { last_day: string | null }).last_day;
    db.prepare('UPDATE movement_times SET name = ?, at_time = ?, days = ?, routine = ?, speaker = ?, lang = ?, enabled = ?, last_day = ? WHERE id = ?').run(...values, lastDay, existing.id);
    return getMovementTime(existing.id)!;
  }
  const n = (db.prepare('SELECT COUNT(*) AS n FROM movement_times').get() as { n: number }).n;
  if (n >= MOST_TIMES) throw new MovementTimeError(`Up to ${MOST_TIMES} tai chi times`);
  const r = db.prepare('INSERT INTO movement_times (name, at_time, days, routine, speaker, lang, enabled, last_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...values, passed ? today : null);
  return getMovementTime(Number(r.lastInsertRowid))!;
}

export function deleteMovementTime(id: number): boolean {
  return getDb().prepare('DELETE FROM movement_times WHERE id = ?').run(id).changes > 0;
}

/** The invitation, as the speaker says it: "嫲嫲，打太極時間喇。要唔要開始八式太極拳？" */
export function invitation(t: Pick<MovementTime, 'name' | 'routine' | 'lang'>): string {
  const routine = routineById(t.routine)!;
  return say('movement.invite', t.lang, { name: t.name ?? '', routine: routine.name[t.lang] });
}

/** Whether that speaker can say it now: connected, and one that says announcements. */
function speakerReady(name: string): boolean {
  const r = lastBridgeReport();
  if (!r || Date.now() - r.at > 5 * 60_000) return false;
  const s = r.speakers.find((x) => x.name === name);
  return !!s && s.connected && s.announce !== false;
}

function note(timeId: number, day: string, text: MovementNote, now: number): void {
  const at = new Date(now).toISOString();
  getDb().prepare(`INSERT INTO movement_invites (time_id, day, first_at, last_at, asks, note) VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(time_id, day) DO UPDATE SET note = excluded.note`).run(timeId, day, at, at, text);
}

/** Asks the ones that are due, and asks again those with no answer. Returns how many it asked. */
export function checkMovementTimes(now = Date.now()): number {
  if (!isActiveServer()) return 0;
  const db = getDb();
  const today = dayKey(new Date(now));
  const weekday = new Date(now).getDay();
  let n = 0;
  for (const r of db.prepare('SELECT * FROM movement_times WHERE enabled = 1').all() as Row[]) {
    if (r.last_day === today || ![...r.days].map(Number).includes(weekday)) continue;
    const at = localTime(today, r.at_time);
    if (now < at) continue;
    db.prepare('UPDATE movement_times SET last_day = ? WHERE id = ?').run(today, r.id);
    if (now - at > LATE_LIMIT_MS) { note(r.id, today, 'late', now); continue; }
    if (awayPausesFamily(at)) { note(r.id, today, 'away', now); continue; }
    if (!getVoiceSettings().enabled) { note(r.id, today, 'voice', now); continue; }
    if (sessionNow()) { note(r.id, today, 'busy', now); continue; }
    if (!speakerReady(r.speaker)) { note(r.id, today, 'speaker', now); continue; }
    const t = toTime(r, today);
    const iso = new Date(now).toISOString();
    db.prepare(`INSERT INTO movement_invites (time_id, day, first_at, last_at, asks) VALUES (?, ?, ?, ?, 1)
      ON CONFLICT(time_id, day) DO UPDATE SET first_at = excluded.first_at, last_at = excluded.last_at, asks = 1, note = NULL`).run(r.id, today, iso, iso);
    announce(invitation(t), t.lang, null, now, invite(r.id, today)!.id, 'movement', [t.speaker]);
    logger.info({ time: r.id, speaker: r.speaker }, 'Tai chi time: asked');
    n++;
  }
  // Once more after ten minutes with no answer; then it's left.
  const quiet = db.prepare(`SELECT i.*, t.name, t.routine, t.speaker, t.lang FROM movement_invites i JOIN movement_times t ON t.id = i.time_id
    WHERE i.answer IS NULL AND i.asks > 0 AND i.asks < ? AND i.last_at <= ? AND i.day = ?`)
    .all(MOST_ASKS, new Date(now - ASK_AGAIN_MS).toISOString(), today) as (InviteRow & Pick<Row, 'name' | 'routine' | 'speaker' | 'lang'>)[];
  for (const i of quiet) {
    if (sessionNow() || !getVoiceSettings().enabled || !speakerReady(i.speaker)) continue;
    db.prepare('UPDATE movement_invites SET asks = asks + 1, last_at = ? WHERE id = ?').run(new Date(now).toISOString(), i.id);
    announce(invitation({ name: i.name, routine: i.routine, lang: i.lang as VoiceLanguage }), i.lang as VoiceLanguage, null, now, i.id, 'movement', [i.speaker]);
    n++;
  }
  return n;
}

/** Invitations waiting for an answer, for the bridge: a yes or no heard now answers one. */
export function openMovementAsks(now = Date.now()): { id: number; lang: VoiceLanguage; kind: 'movement' }[] {
  const rows = getDb().prepare(`SELECT i.id, t.lang FROM movement_invites i JOIN movement_times t ON t.id = i.time_id
    WHERE i.answer IS NULL AND i.asks > 0 AND i.last_at >= ?`).all(new Date(now - ASK_AGAIN_MS - 60_000).toISOString()) as { id: number; lang: string }[];
  return rows.map((r) => ({ id: r.id, lang: r.lang as VoiceLanguage, kind: 'movement' }));
}

/**
 * An answer heard: yes starts the routine on the speaker that asked; no leaves it for today. False if it isn't
 * asking (answered already, or too long ago).
 */
export function answerMovementInvite(id: number, answer: 'yes' | 'no', now = Date.now()): boolean {
  const open = openMovementAsks(now).some((a) => a.id === id);
  if (!open) return false;
  const i = getDb().prepare(`SELECT i.id, t.routine, t.speaker, t.lang FROM movement_invites i JOIN movement_times t ON t.id = i.time_id WHERE i.id = ?`)
    .get(id) as { id: number; routine: string; speaker: string; lang: VoiceLanguage } | undefined;
  if (!i) return false;
  const started = answer === 'yes' && !!startSession(i.routine, i.lang, [i.speaker]);
  getDb().prepare('UPDATE movement_invites SET answer = ?, answered_at = ?, started = ? WHERE id = ?').run(answer, new Date(now).toISOString(), started ? 1 : 0, id);
  logger.info({ invite: id, answer, started }, 'Tai chi time: answered');
  return true;
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startMovementTimes(): void {
  timer = setInterval(() => { try { checkMovementTimes(); } catch (err) { logger.error({ err }, 'Tai chi times failed'); } }, TICK_MS);
  timer.unref?.();
}
export function stopMovementTimes(): void { if (timer) clearInterval(timer); timer = undefined; }
