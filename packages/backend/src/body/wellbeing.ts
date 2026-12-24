import { getDb } from '../db';
import { logger } from '../logger';
import { say } from '../messages/say';
import { sendPushToUsers } from '../push/push.service';
import { emitBody } from '../socket';
import { fillAnswer, fillDayFor, progressOn, type Progress, recordAnswer, unskipToday, type FillDay, ringFor, todayFor, pickQuestion, type DailyContext, type Ring, type Today, type Via } from './daily';
import { SPEAKER_KEY } from '../family/page-speakers';
import { askOnSpeaker, speakerKey, speakerOptions, type SpeakerOption } from './speaker-ask';
import { getVoiceSettings, type VoiceLanguage } from '../system/voice-bridge';
import { ageOn } from './composition';
import { BodyError, homeToday, isMorning, type PersonRow, type Who } from './body';
import {
  GOALS, GOAL_DEFS, OVERRIDE_MAX, goalsFor, targetsFor,
  type Goal, type Limits, type Overrides, type Target, type TargetKey,
} from './targets';

/**
 * Each person's well-being goal and what HomeHub knows to work their targets out (docs/WELLBEING_PLAN.md).
 *
 * Who sees what: a goal belongs to the person. Someone with a HomeHub account sees and changes their own; admins
 * see it only if they've shared it, and never change it. Someone without an account (a child, a grandparent who
 * only uses the speaker) is set up and looked after by admins.
 */

interface ProfileRow {
  person_id: number; protein_limited: number; fluids_limited: number; asked_limits: number;
  overrides: string | null; shared_with_admins: number; ask_push: number; pushed_day: string | null;
  ask_speaker: string | null; speaker_lang: string | null;
}
interface GoalRow { id: number; person_id: number; goal: Goal; started: string; ended: string | null }

export interface Wellbeing {
  personId: number;
  canEdit: boolean;
  age: number;
  /** The goals this person may pick (by age). */
  choices: Goal[];
  goal: { goal: Goal; started: string } | null;
  /** Earlier goals, newest first. */
  past: { goal: Goal; started: string; ended: string }[];
  targets: Target[];
  /** Only for whoever can change it. */
  limits?: Limits & { asked: boolean };
  overrides?: Overrides;
  sharedWithAdmins?: boolean;
  /** A push to their phone after a morning weigh-in, with today's question. */
  askPush?: boolean;
  /** The voice speaker that asks today's question after a morning weigh-in, and in which language. */
  askSpeaker?: { speaker: string; lang: VoiceLanguage } | null;
  /** For choosing it: the speakers there are now (voice:, cast: or sonos: keys), and voice control's languages. */
  speakerChoices?: SpeakerOption[];
  voiceLanguages?: VoiceLanguage[];
  /** Whether "share with admins" applies (the person has an account of their own). */
  hasAccount: boolean;
  /** Today's question and what's been answered (docs/WELLBEING_PLAN.md part 2): only for whoever can change the goal. */
  today?: Today;
  /** This week's ring, Monday to Sunday: the same. */
  week?: Ring;
}

/** Targets a doctor's limit or the person's own number can change: only for whoever can change the goal. */
const PRIVATE_TARGETS: TargetKey[] = ['protein', 'water'];

/** Recent weight for targets: the mornings of the last 14 days, else any weigh-in then, else the last in 90 days. */
const RECENT_DAYS = 14;
const STALE_DAYS = 90;

export function recentWeightKg(personId: number, now = Date.now()): number | null {
  const db = getDb();
  const since = new Date(now - RECENT_DAYS * 86_400_000).toISOString();
  const rows = db.prepare('SELECT at, weight_kg FROM weigh_ins WHERE person_id = ? AND at >= ? ORDER BY at').all(personId, since) as { at: string; weight_kg: number }[];
  const mornings = rows.filter((r) => isMorning(r.at));
  const pick = mornings.length ? mornings : rows;
  if (pick.length) return pick.reduce((s, r) => s + r.weight_kg, 0) / pick.length;
  const last = db.prepare('SELECT weight_kg FROM weigh_ins WHERE person_id = ? AND at >= ? ORDER BY at DESC LIMIT 1')
    .get(personId, new Date(now - STALE_DAYS * 86_400_000).toISOString()) as { weight_kg: number } | undefined;
  return last?.weight_kg ?? null;
}

const personRow = (id: number) => getDb().prepare('SELECT * FROM body_people WHERE id = ?').get(id) as PersonRow | undefined;
const profileRow = (id: number) => getDb().prepare('SELECT * FROM wellbeing_profiles WHERE person_id = ?').get(id) as ProfileRow | undefined;

const isOwner = (p: PersonRow, who: Who) => p.user_id !== null && p.user_id === who.userId;
/** The person, or an admin for someone without an account. */
const canEditGoal = (p: PersonRow, who: Who) => isOwner(p, who) || (p.user_id === null && who.admin);
const canSeeGoal = (p: PersonRow, who: Who, prof: ProfileRow | undefined) =>
  canEditGoal(p, who) || (who.admin && !!prof?.shared_with_admins);

function overridesOf(prof: ProfileRow | undefined): Overrides {
  if (!prof?.overrides) return {};
  try { return JSON.parse(prof.overrides) as Overrides; } catch { return {}; }
}

export function wellbeingFor(personId: number, who: Who, today = homeToday()): Wellbeing {
  const p = personRow(personId);
  const prof = profileRow(personId);
  if (!p || !canSeeGoal(p, who, prof)) throw new BodyError('Person not found', 'NOT_FOUND');
  const db = getDb();
  const goals = db.prepare('SELECT * FROM wellbeing_goals WHERE person_id = ? ORDER BY started DESC, id DESC').all(personId) as GoalRow[];
  const current = goals.find((g) => g.ended === null) ?? null;
  const age = ageOn(p.birth_date, today);
  const limits = { protein: !!prof?.protein_limited, fluids: !!prof?.fluids_limited };
  const overrides = overridesOf(prof);
  const edit = canEditGoal(p, who);
  const valid = current && goalsFor(age).includes(current.goal) ? current.goal : null;
  const all = valid ? targetsFor({ goal: valid, age, heightCm: p.height_cm, weightKg: recentWeightKg(personId), limits, overrides }) : [];
  const ctx: DailyContext | null = edit && valid ? { personId, age, goal: valid, targets: all, today } : null;
  return {
    personId, canEdit: edit, age, choices: goalsFor(age), hasAccount: p.user_id !== null,
    goal: current ? { goal: current.goal, started: current.started } : null,
    past: goals.filter((g) => g.ended !== null).map((g) => ({ goal: g.goal, started: g.started, ended: g.ended as string })),
    // A shared goal never shows admins protein or water, the targets a doctor's limit or the person's own number
    // can change, so neither their numbers nor their absence gives those answers away.
    targets: all.filter((t) => edit || !PRIVATE_TARGETS.includes(t.key)),
    ...(edit ? {
      limits: { ...limits, asked: !!prof?.asked_limits },
      overrides,
      sharedWithAdmins: !!prof?.shared_with_admins,
      askPush: prof ? !!prof.ask_push : true,
      askSpeaker: prof?.ask_speaker && prof.speaker_lang ? { speaker: speakerKey(prof.ask_speaker), lang: prof.speaker_lang as VoiceLanguage } : null,
      speakerChoices: speakerOptions(),
      voiceLanguages: getVoiceSettings().enabled ? getVoiceSettings().languages : [],
    } : {}),
    // Answers are the person's own: never shown to an admin through a shared goal.
    ...(ctx ? { today: todayFor(ctx), week: ringFor(ctx) } : {}),
  };
}

/** What today's question is worked out from, for whoever may answer it; null with no goal. */
function dailyContext(personId: number, who: Who | null, today: string): DailyContext | null {
  const p = personRow(personId);
  if (!p) return null;
  if (who && !canEditGoal(p, who)) return null;
  const prof = profileRow(personId);
  const current = getDb().prepare('SELECT goal FROM wellbeing_goals WHERE person_id = ? AND ended IS NULL').get(personId) as { goal: Goal } | undefined;
  const age = ageOn(p.birth_date, today);
  if (!current || !goalsFor(age).includes(current.goal)) return null;
  const limits = { protein: !!prof?.protein_limited, fluids: !!prof?.fluids_limited };
  const targets = targetsFor({ goal: current.goal, age, heightCm: p.height_cm, weightKg: recentWeightKg(personId), limits, overrides: overridesOf(prof) });
  return { personId, age, goal: current.goal, targets, today };
}

/** Answers today's question (or "Skip today"), and gives the well-being back with the next one. */
export function answerWellbeing(personId: number, questionId: unknown, answer: unknown, via: Via, who: Who, today = homeToday()): Wellbeing {
  const p = personRow(personId);
  if (!p || !canSeeGoal(p, who, profileRow(personId))) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEditGoal(p, who)) throw new BodyError('Only they can answer their own questions', 'FORBIDDEN');
  const ctx = dailyContext(personId, who, today);
  if (!ctx) throw new BodyError('Pick a goal first', 'CONFLICT');
  recordAnswer(ctx, questionId, answer, via);
  emitBody();
  return wellbeingFor(personId, who, today);
}

/** Whoever may answer this person's questions, with what they're worked out from; throws otherwise. */
function answerContext(personId: number, who: Who, today: string): DailyContext {
  const p = personRow(personId);
  if (!p || !canSeeGoal(p, who, profileRow(personId))) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEditGoal(p, who)) throw new BodyError('Only they can answer their own questions', 'FORBIDDEN');
  const ctx = dailyContext(personId, who, today);
  if (!ctx) throw new BodyError('Pick a goal first', 'CONFLICT');
  return ctx;
}

/** The Today card for a day up to today (the weigh-in picked on the date bar): only for whoever may answer. */
export function progressDay(personId: number, day: unknown, who: Who, today = homeToday()): { day: string; progress: Progress[] } {
  const ctx = answerContext(personId, who, today);
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new BodyError('day must be YYYY-MM-DD');
  if (day > today) throw new BodyError('day can’t be after today');
  return { day, progress: progressOn(ctx, day) };
}

/** A day to fill in by hand: today or one of the two before. */
export function fillDay(personId: number, day: unknown, who: Who, today = homeToday()): FillDay {
  return fillDayFor(answerContext(personId, who, today), day);
}

/** Throws unless `who` may answer this person's questions (themselves, with a goal): before reading a meal photo. */
export function checkCanAnswer(personId: number, who: Who, today = homeToday()): void { answerContext(personId, who, today); }

/** Fills in one answer about a day (null clears it); gives the day and the well-being back. */
export function fillDayAnswer(personId: number, day: unknown, questionId: unknown, answer: unknown, who: Who, today = homeToday()): { day: FillDay; wellbeing: Wellbeing } {
  const ctx = answerContext(personId, who, today);
  fillAnswer(ctx, day, questionId, answer);
  emitBody();
  return { day: fillDayFor(ctx, day), wellbeing: wellbeingFor(personId, who, today) };
}

/** "Ask me after all": takes back today's "Skip today", so today's question shows again. */
export function unskipWellbeing(personId: number, who: Who, today = homeToday()): Wellbeing {
  const p = personRow(personId);
  if (!p || !canSeeGoal(p, who, profileRow(personId))) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEditGoal(p, who)) throw new BodyError('Only they can answer their own questions', 'FORBIDDEN');
  const ctx = dailyContext(personId, who, today);
  if (!ctx) throw new BodyError('Pick a goal first', 'CONFLICT');
  if (unskipToday(ctx)) emitBody();
  return wellbeingFor(personId, who, today);
}

/** How recent a weigh-in is still worth asking after (one the relay sends late isn't). */
const ASK_RECENT_MS = 30 * 60_000;

/** What a speaker's question is worked out from, for the bridge's answer and the timer (no account check). */
export const speakerContext = (personId: number): DailyContext | null => dailyContext(personId, null, homeToday());

/**
 * Glasses of water drunk now, added to today's count (up to its most), as +1 a glass does: for "I drank a glass of
 * water" in Chat or on a speaker (body/drank.ts). The new total, or why it can't: no goal, or one that doesn't count water.
 */
export function addWaterToday(personId: number, glasses: number): { total: number } | 'no_goal' | 'not_asked' {
  const ctx = speakerContext(personId);
  if (!ctx) return 'no_goal';
  const water = fillDayFor(ctx, ctx.today).items.find((i) => i.topic === 'water');
  if (!water) return 'not_asked';
  const had = water.answer && 'n' in water.answer ? water.answer.n : 0;
  const total = Math.min(water.max ?? 12, had + glasses);
  fillAnswer(ctx, ctx.today, water.id, { n: total });
  emitBody();
  return { total };
}

/**
 * Whether a meal can be logged for this person on this day (a goal that asks about it; today or the two before), and
 * what's logged at it already: for asking before saving a meal said in Chat or on a speaker.
 */
export function mealToLog(personId: number, day: string, questionId: string): { had: string[] } | 'no_goal' | 'not_asked' {
  const ctx = speakerContext(personId);
  if (!ctx) return 'no_goal';
  const item = fillDayFor(ctx, day).items.find((i) => i.id === questionId);
  if (!item) return 'not_asked';
  return { had: item.answer && 'foods' in item.answer ? item.answer.foods : [] };
}

/** Saves a meal said and confirmed: its foods added to what's logged, and fruit and veg added to the day's count. */
export function logMeal(personId: number, day: string, questionId: string, foods: string[], veg: number): boolean {
  const ctx = speakerContext(personId);
  if (!ctx) return false;
  const items = fillDayFor(ctx, day).items;
  const meal = items.find((i) => i.id === questionId);
  if (!meal) return false;
  const had = meal.answer && 'foods' in meal.answer ? meal.answer : { foods: [] as string[] };
  const all = [...new Set([...had.foods, ...foods])].slice(0, 8);
  fillAnswer(ctx, day, questionId, { foods: all, ...('sizes' in had && had.sizes ? { sizes: had.sizes } : {}) });
  const plants = items.find((i) => i.topic === 'veg');
  if (veg && plants) fillAnswer(ctx, day, plants.id, { n: Math.min(plants.max ?? 8, (plants.answer && 'n' in plants.answer ? plants.answer.n : 0) + veg) });
  emitBody();
  return true;
}

/** The person whose speaker this is (the one that asks their daily question), if exactly one chose it. */
export function personOfSpeaker(speakerName: string): number | null {
  const rows = getDb().prepare('SELECT person_id, ask_speaker FROM wellbeing_profiles WHERE ask_speaker IS NOT NULL').all() as { person_id: number; ask_speaker: string }[];
  const mine = rows.filter((r) => speakerKey(r.ask_speaker) === `voice:${speakerName}`);
  return mine.length === 1 ? mine[0].person_id : null;
}
export const personName = (personId: number): string | null => personRow(personId)?.name ?? null;

/**
 * After a fresh morning weigh-in matched to one person with a goal and a question waiting, once a day:
 * - on their speaker, if they chose one (body/speaker-ask.ts): their name first, in their language;
 * - otherwise by push to their own phone, if they have an account and haven't turned it off.
 * Never with the weight, the goal or a target in it: others may hear a speaker or see a lock screen.
 * 'speaker', 'push', or null when it didn't ask.
 */
export function askAfterWeighIn(weighInId: number, now = Date.now()): 'speaker' | 'push' | null {
  const w = getDb().prepare('SELECT person_id, at FROM weigh_ins WHERE id = ?').get(weighInId) as { person_id: number | null; at: string } | undefined;
  if (!w || w.person_id === null || !isMorning(w.at) || now - Date.parse(w.at) > ASK_RECENT_MS) return null;
  const personId = w.person_id;
  const p = personRow(personId);
  if (!p) return null;
  const today = homeToday(new Date(now));
  const ctx = dailyContext(personId, null, today);
  const q = ctx ? pickQuestion(ctx) : null;
  if (!ctx || !q) return null;
  // Already answered in the app today: nothing more unasked.
  if (getDb().prepare('SELECT 1 FROM wellbeing_answers WHERE person_id = ? AND asked_day = ? LIMIT 1').get(personId, today)) return null;
  // A HomeHub Voice listens for the answer: nothing more. A Google or Sonos speaker only says it: the phone too, to tap.
  const spoke = askOnSpeaker(ctx, p.name, q, now);
  if (spoke === 'listens') return 'speaker';
  const prof = profileRow(personId);
  if (spoke === 'aloud' && (p.user_id === null || (prof && (!prof.ask_push || prof.pushed_day === today)))) return 'speaker';
  if (p.user_id === null || (prof && (!prof.ask_push || prof.pushed_day === today))) return null;
  getDb().prepare('INSERT OR IGNORE INTO wellbeing_profiles (person_id) VALUES (?)').run(personId);
  getDb().prepare('UPDATE wellbeing_profiles SET pushed_day = ? WHERE person_id = ?').run(today, personId);
  sendPushToUsers([p.user_id], say('wellbeing.push.title', 'en'), say('wellbeing.push.body', 'en'), { url: `/body?person=${personId}&ask=1` });
  logger.info({ personId }, 'Well-being: asked today\'s question by push after a weigh-in');
  return 'push';
}

export interface WellbeingInput {
  /** A goal to start (ends the current one), or null to stop having one. */
  goal?: unknown;
  /** The doctor question: answering it (even "no" to both) marks it asked. */
  limits?: unknown;
  /** { protein: 120 } sets one; { protein: null } goes back to HomeHub's. */
  overrides?: unknown;
  sharedWithAdmins?: unknown;
  /** The push after a morning weigh-in, on or off. */
  askPush?: unknown;
  /** { speaker, lang } to be asked on a speaker, or null for not. */
  askSpeaker?: unknown;
}

export function updateWellbeing(personId: number, input: WellbeingInput, who: Who, today = homeToday()): Wellbeing {
  const p = personRow(personId);
  const prof = profileRow(personId);
  if (!p || !canSeeGoal(p, who, prof)) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEditGoal(p, who)) throw new BodyError('Only they can change their own goal', 'FORBIDDEN');
  const db = getDb();

  let goal: Goal | null | undefined;
  if (input.goal !== undefined) {
    if (input.goal !== null && !GOALS.includes(input.goal as Goal)) throw new BodyError('Choose one of the goals');
    goal = input.goal as Goal | null;
    if (goal && !goalsFor(ageOn(p.birth_date, today)).includes(goal)) {
      throw new BodyError(GOAL_DEFS[goal].adultsOnly ? 'That goal is for adults' : 'Goals start at age 6');
    }
  }
  let limits: Limits | undefined;
  if (input.limits !== undefined) {
    const l = input.limits as Record<string, unknown> | null;
    if (!l || typeof l !== 'object' || typeof l.protein !== 'boolean' || typeof l.fluids !== 'boolean') {
      throw new BodyError('limits needs protein and fluids, each true or false');
    }
    limits = { protein: l.protein, fluids: l.fluids };
  }
  let overrides: Overrides | undefined;
  if (input.overrides !== undefined) {
    const o = input.overrides as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new BodyError('overrides must be an object');
    overrides = { ...overridesOf(prof) };
    for (const [k, v] of Object.entries(o)) {
      if (!(k in OVERRIDE_MAX)) throw new BodyError(`There's no ${k} target`);
      const key = k as TargetKey;
      if (v === null) { delete overrides[key]; continue; }
      const n = Number(v);
      if (typeof v !== 'number' || !Number.isFinite(n) || n <= 0 || n > OVERRIDE_MAX[key]) {
        throw new BodyError(`Enter a ${key} number from 1 to ${OVERRIDE_MAX[key]}`);
      }
      overrides[key] = Math.round(n * 10) / 10;
    }
  }
  let shared: boolean | undefined;
  if (input.sharedWithAdmins !== undefined) {
    if (typeof input.sharedWithAdmins !== 'boolean') throw new BodyError('sharedWithAdmins must be true or false');
    if (p.user_id === null) throw new BodyError('Admins already look after this goal');
    shared = input.sharedWithAdmins;
  }

  let askPush: boolean | undefined;
  if (input.askPush !== undefined) {
    if (typeof input.askPush !== 'boolean') throw new BodyError('askPush must be true or false');
    if (p.user_id === null) throw new BodyError('Only someone with an account gets pushes');
    askPush = input.askPush;
  }

  let askSpeaker: { speaker: string; lang: VoiceLanguage } | null | undefined;
  if (input.askSpeaker !== undefined) {
    const a = input.askSpeaker as Record<string, unknown> | null;
    if (a !== null) {
      const langs = getVoiceSettings().languages;
      if (!a || typeof a !== 'object' || typeof a.speaker !== 'string' || !SPEAKER_KEY.test(speakerKey(a.speaker.trim()))) {
        throw new BodyError('askSpeaker needs a speaker');
      }
      if (!langs.includes(a.lang as VoiceLanguage)) throw new BodyError('Choose one of voice control’s languages');
      askSpeaker = { speaker: speakerKey(a.speaker.trim()), lang: a.lang as VoiceLanguage };
    } else askSpeaker = null;
  }

  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO wellbeing_profiles (person_id) VALUES (?)').run(personId);
    if (limits) {
      db.prepare('UPDATE wellbeing_profiles SET protein_limited = ?, fluids_limited = ?, asked_limits = 1 WHERE person_id = ?')
        .run(limits.protein ? 1 : 0, limits.fluids ? 1 : 0, personId);
    }
    if (overrides) {
      db.prepare('UPDATE wellbeing_profiles SET overrides = ? WHERE person_id = ?')
        .run(Object.keys(overrides).length ? JSON.stringify(overrides) : null, personId);
    }
    if (askSpeaker !== undefined) {
      db.prepare('UPDATE wellbeing_profiles SET ask_speaker = ?, speaker_lang = ? WHERE person_id = ?')
        .run(askSpeaker?.speaker ?? null, askSpeaker?.lang ?? null, personId);
    }
    if (askPush !== undefined) db.prepare('UPDATE wellbeing_profiles SET ask_push = ? WHERE person_id = ?').run(askPush ? 1 : 0, personId);
    if (shared !== undefined) db.prepare('UPDATE wellbeing_profiles SET shared_with_admins = ? WHERE person_id = ?').run(shared ? 1 : 0, personId);
    if (goal !== undefined) {
      const current = db.prepare('SELECT * FROM wellbeing_goals WHERE person_id = ? AND ended IS NULL').get(personId) as GoalRow | undefined;
      if (current?.goal !== goal) {
        if (current) {
          // Picked and changed the same day: it was never really a goal, so it isn't kept as one.
          if (current.started === today) db.prepare('DELETE FROM wellbeing_goals WHERE id = ?').run(current.id);
          else db.prepare('UPDATE wellbeing_goals SET ended = ? WHERE id = ?').run(today, current.id);
        }
        if (goal) db.prepare('INSERT INTO wellbeing_goals (person_id, goal, started) VALUES (?, ?, ?)').run(personId, goal, today);
      }
    }
  })();
  emitBody();
  return wellbeingFor(personId, who, today);
}
