import { getDb } from '../db';
import { logger } from '../logger';
import type { MessageId } from '../messages/catalog';
import { say } from '../messages/say';
import { isActiveServer } from '../system/role';
import { getVoiceSettings, type VoiceLanguage } from '../system/voice-bridge';
import { announce } from '../family/reminders';
import { emitBody } from '../socket';
import { recordAnswer, replyFor, ringFor, questionById, type DailyContext, type QuestionDef } from './daily';
import { readSpoken } from './spoken';

/**
 * Today's question on a voice speaker (docs/WELLBEING_PLAN.md, part 2, rules agreed 2026-12-16):
 * - only when HomeHub knows who's there: a fresh morning weigh-in matched to that one person;
 * - on the speaker the person chose, in their language, with their name first: 「阿嫲，琴日飲咗幾多杯水？」;
 * - never anything private aloud (no weight, goal or target): the reply is "Thanks, noted.";
 * - "not me" (唔係我, không phải tôi) drops it; asked again once 5 minutes later if unanswered, then not that day.
 * The bridge lists it in `asking` (kind 'wellbeing'), listens straight after, and sends what it heard to
 * POST /internal/voice/wellbeing/:id, which reads it (body/spoken.ts).
 */

export const ASK_AGAIN_MS = 5 * 60_000;
export const MAX_ASKS = 2;
/** An answer is taken this long after the last ask. */
const OPEN_MS = ASK_AGAIN_MS + 60_000;
const TICK_MS = 30_000;

interface AskRow { id: number; person_id: number; day: string; question_id: string; lang: string; speaker: string; first_at: string; last_at: string; asks: number; answered_at: string | null; closed_at: string | null }

export interface SpeakerChoice { speaker: string; lang: VoiceLanguage }

/** "阿嫲，琴日飲咗幾多杯水？", "Bà ơi, hôm qua uống mấy ly nước?", "Alex, how many glasses of water yesterday?" */
export function namedQuestion(name: string, q: QuestionDef, lang: VoiceLanguage): string {
  return say('wellbeing.ask.named', lang, { name, question: say(`wellbeing.q.${q.id}` as MessageId, lang) });
}

/** The speaker and language a person chose, if voice control is on and has that language. */
export function speakerFor(personId: number): SpeakerChoice | null {
  const r = getDb().prepare('SELECT ask_speaker, speaker_lang FROM wellbeing_profiles WHERE person_id = ?').get(personId) as
    { ask_speaker: string | null; speaker_lang: string | null } | undefined;
  if (!r?.ask_speaker || !r.speaker_lang) return null;
  const voice = getVoiceSettings();
  const lang = r.speaker_lang as VoiceLanguage;
  return voice.enabled && voice.languages.includes(lang) ? { speaker: r.ask_speaker, lang } : null;
}

/** Asks on the person's speaker. False if it didn't (asked there today already, or no speaker). */
export function askOnSpeaker(ctx: DailyContext, name: string, q: QuestionDef, now = Date.now()): boolean {
  const choice = speakerFor(ctx.personId);
  if (!choice) return false;
  const db = getDb();
  if (db.prepare('SELECT 1 FROM wellbeing_asks WHERE person_id = ? AND day = ?').get(ctx.personId, ctx.today)) return false;
  const at = new Date(now).toISOString();
  const id = Number(db.prepare('INSERT INTO wellbeing_asks (person_id, day, question_id, lang, speaker, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(ctx.personId, ctx.today, q.id, choice.lang, choice.speaker, at, at).lastInsertRowid);
  announce(namedQuestion(name, q, choice.lang), choice.lang, null, now, id, 'wellbeing', [choice.speaker]);
  logger.info({ personId: ctx.personId, question: q.id, speaker: choice.speaker }, 'Well-being: asked today\'s question on a speaker');
  return true;
}

const close = (id: number, now: number) => getDb().prepare('UPDATE wellbeing_asks SET closed_at = ? WHERE id = ?').run(new Date(now).toISOString(), id);

/** Questions waiting for a spoken answer, for the bridge's `asking`. */
export function openWellbeingAsks(now = Date.now()): { id: number; lang: VoiceLanguage; kind: 'wellbeing'; speaker: string }[] {
  const rows = getDb().prepare('SELECT id, lang, speaker FROM wellbeing_asks WHERE closed_at IS NULL AND answered_at IS NULL AND last_at >= ?')
    .all(new Date(now - OPEN_MS).toISOString()) as { id: number; lang: string; speaker: string }[];
  // The speaker that asked: only an answer heard on it is taken, so nobody in another room answers for them.
  return rows.map((r) => ({ id: r.id, lang: r.lang as VoiceLanguage, kind: 'wellbeing', speaker: r.speaker }));
}

/**
 * What was heard while it waited. The reply to say, in the question's language, or null when it isn't an answer
 * (so the bridge takes it as a command, or says nothing). 'gone' when it isn't asking any more. heardIn: the
 * language the bridge heard it in, when it says. heardOn: the speaker it was heard on, which must be the one that asked.
 * `contextFor` works the person's targets out (body/wellbeing.ts), with their name.
 */
export function answerSpoken(id: number, text: string, contextFor: (personId: number) => DailyContext | null, heardIn: VoiceLanguage | null = null,
  heardOn: string | null = null, now = Date.now()): string | null | 'gone' {
  const a = getDb().prepare('SELECT * FROM wellbeing_asks WHERE id = ?').get(id) as AskRow | undefined;
  if (!a || a.closed_at || a.answered_at || now - Date.parse(a.last_at) > OPEN_MS) return 'gone';
  // Heard on another speaker (or one that didn't say): not theirs to answer.
  if (heardOn !== a.speaker) return null;
  const q = questionById(a.question_id);
  const lang = a.lang as VoiceLanguage;
  if (!q) return 'gone';
  // Read in the language it was heard in (a Cantonese question can be answered "three"), said back in the question's.
  const heard = readSpoken(q, text, heardIn ?? lang);
  if (!heard) return null;
  if ('notMe' in heard) {
    close(id, now);
    logger.info({ ask: id }, 'Well-being: "not me" on the speaker');
    return say('wellbeing.r.not_me', lang);
  }
  const ctx = contextFor(a.person_id);
  if (!ctx) { close(id, now); return 'gone'; }
  recordAnswer(ctx, q.id, heard.answer, 'speaker', new Date(now), true);
  getDb().prepare('UPDATE wellbeing_asks SET answered_at = ?, closed_at = ? WHERE id = ?').run(new Date(now).toISOString(), new Date(now).toISOString(), id);
  emitBody();
  logger.info({ ask: id, question: q.id }, 'Well-being: answered on the speaker');
  return replyFor(q, heard.answer, ctx, ringFor(ctx), lang, true);
}

/** Asks once more after 5 minutes with no answer; then it's done for the day. */
export function askAgain(nameOf: (personId: number) => string | null, now = Date.now()): void {
  const rows = getDb().prepare('SELECT * FROM wellbeing_asks WHERE closed_at IS NULL AND answered_at IS NULL AND last_at <= ?')
    .all(new Date(now - ASK_AGAIN_MS).toISOString()) as AskRow[];
  for (const a of rows) {
    const q = questionById(a.question_id);
    const name = nameOf(a.person_id);
    const answered = getDb().prepare('SELECT 1 FROM wellbeing_answers WHERE person_id = ? AND asked_day = ? AND question_id = ?').get(a.person_id, a.day, a.question_id);
    if (!q || !name || answered || a.asks >= MAX_ASKS || now - Date.parse(a.first_at) > 30 * 60_000) { close(a.id, now); continue; }
    getDb().prepare('UPDATE wellbeing_asks SET asks = asks + 1, last_at = ? WHERE id = ?').run(new Date(now).toISOString(), a.id);
    announce(namedQuestion(name, q, a.lang as VoiceLanguage), a.lang as VoiceLanguage, null, now, a.id, 'wellbeing', [a.speaker]);
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startWellbeingAsks(nameOf: (personId: number) => string | null): void {
  timer = setInterval(() => {
    if (!isActiveServer()) return;
    try { askAgain(nameOf); } catch (err) { logger.warn({ err }, 'Well-being: asking again failed'); }
  }, TICK_MS);
  timer.unref?.();
}
export function stopWellbeingAsks(): void { if (timer) clearInterval(timer); timer = undefined; }
