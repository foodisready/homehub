/**
 * A routine said step by step on a voice speaker (family/movement/routines.ts): "開始打太極" to the kitchen speaker,
 * and it says each move's name and what to do, waits while it's done, then the next, to the end. "停太極" stops it.
 *
 * Said through the reminders' queue (family/reminders.ts announce), on the speaker it was asked on only, at an
 * announcement's pace. One session at a time. Asked in Chat, it isn't said anywhere: Chat says where to follow it
 * on the screen instead (the Family page), as nobody may be near a speaker.
 */
import { say } from '../../messages/say';
import { logger } from '../../logger';
import { langOf } from '../page';
import { announce, announcementStatus } from '../reminders';
import type { VoiceLanguage } from '../../system/voice-bridge';
import { routineById, routineSeconds, ROUTINES, type Routine } from './routines';

export type MovementAsk = { op: 'start'; routine: string; lang: VoiceLanguage } | { op: 'stop'; lang: VoiceLanguage };

const TAI_CHI_EN = /(?:tai\s*chi|taichi|tai\s*ji)/;
const WORKOUT_EN = /(?:bodyweight\s+)?work\s*out/;
const STANDING_EN = /standing\s+stretch(?:es|ing)?(?:\s+and\s+balance)?|balance(?:\s+exercises?)?|stretch(?:es|ing)?\s+and\s+balance/;
const STANDING_ZH = /(?:企住|站立|站着|站著)(?:伸展|拉筋)(?:同平衡|和平衡|与平衡|與平衡)?|平衡(?:運動|运动|練習|练习)/;
const WORKOUT_ZH = /(?:徒手)?健身/;
const SEATED_EN = /(?:seated|chair|sitting)\s+(?:tai\s*chi|taichi|stretch(?:es|ing)?|exercises?)|stretch(?:es|ing)/;
const TAI_CHI_ZH = /(?:太極|太极)(?:拳)?/;
const SEATED_ZH = /(?:坐式|坐住|坐着|坐著)?(?:伸展|拉筋|太極伸展|太极伸展)|坐式(?:太極|太极)/;

/** Starting or stopping a routine, said in any of the home's languages, or null. */
export function readMovementCommand(text: string): MovementAsk | null {
  const t = text.trim().replace(/[.!?。！？]+$/u, '');
  if (!t || t.length > 60) return null;
  const lang = langOf(t) as VoiceLanguage;
  if (lang === 'en') {
    const s = t.toLowerCase().replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+|can you\s+|could you\s+)?/, '');
    if (/^(?:stop|end|finish|quit)\s+(?:the\s+)?(?:tai\s*chi|taichi|stretch(?:es|ing)?|exercises?|routine|work\s*out)$/.test(s)) return { op: 'stop', lang };
    const m = /^(?:let'?s\s+)?(?:start|begin|do|play|lead(?:\s+me\s+through)?)\s+(?:the\s+|some\s+|a\s+|my\s+)?(.+?)(?:\s+(?:now|together|with me))?$/.exec(s);
    if (!m) return null;
    if (new RegExp(`^(?:${STANDING_EN.source})$`).test(m[1])) return { op: 'start', routine: 'stand-stretch', lang };
    if (SEATED_EN.test(m[1]) && m[1].replace(SEATED_EN, '').trim() === '') return { op: 'start', routine: 'seated-stretch', lang };
    if (new RegExp(`^${TAI_CHI_EN.source}$`).test(m[1])) return { op: 'start', routine: 'tai-chi-8', lang };
    if (new RegExp(`^${WORKOUT_EN.source}$`).test(m[1])) return { op: 'start', routine: 'workout', lang };
    return null;
  }
  if (lang === 'yue' || lang === 'zh') {
    const s = t.replace(/^(?:唔該|唔该|請|请|幫我|帮我)/, '').replace(/(?:啦|吧|喇|呀|啊|囉|咯)+$/, '');
    if (/^(?:停|停止|唔做|不做|結束|结束|收)(?:咗|了)?(?:打)?(?:太極|太极|伸展|拉筋|運動|运动|健身)/.test(s)) return { op: 'stop', lang };
    const m = /^(?:開始|开始|一齊|一起|我哋|我们|帶我|带我|陪我)?(?:一齊|一起)?(?:打|做|練|练)?(?:吓|下|一下)?(.+)$/.exec(s);
    if (!m) return null;
    if (new RegExp(`^(?:${STANDING_ZH.source})$`).test(m[1])) return { op: 'start', routine: 'stand-stretch', lang };
    if (new RegExp(`^(?:${SEATED_ZH.source})$`).test(m[1])) return { op: 'start', routine: 'seated-stretch', lang };
    // 打太極, 開始打太極, 一齊打太極拳: a verb or 開始 is needed, so "太極" alone (a question about it) isn't.
    if (new RegExp(`^${TAI_CHI_ZH.source}$`).test(m[1]) && m[1] !== s) return { op: 'start', routine: 'tai-chi-8', lang };
    // 開始健身, 一齊做健身: as with 太極, not 健身 alone.
    if (new RegExp(`^${WORKOUT_ZH.source}$`).test(m[1]) && m[1] !== s) return { op: 'start', routine: 'workout', lang };
    return null;
  }
  const s = t.toLowerCase();
  if (/^(?:dừng|ngừng|thôi)\s+tập/.test(s)) return { op: 'stop', lang };
  if (/^(?:bắt đầu\s+|cùng\s+)?tập\s+(?:giãn cơ\s+(?:khi\s+)?đứng|thăng bằng)(?:\s+(?:nào|thôi|đi))?$/.test(s)) return { op: 'start', routine: 'stand-stretch', lang };
  if (/^(?:bắt đầu\s+|cùng\s+)?tập\s+(?:giãn cơ|thái cực(?:\s+quyền)?\s+ngồi)(?:\s+(?:nào|thôi|đi))?$/.test(s)) return { op: 'start', routine: 'seated-stretch', lang };
  if (/^(?:bắt đầu\s+|cùng\s+)?tập\s+thái cực(?:\s+quyền)?(?:\s+(?:nào|thôi|đi))?$/.test(s)) return { op: 'start', routine: 'tai-chi-8', lang };
  if (/^(?:bắt đầu\s+|cùng\s+)?tập\s+(?:thể hình|không dụng cụ|workout)(?:\s+(?:nào|thôi|đi))?$/.test(s)) return { op: 'start', routine: 'workout', lang };
  return null;
}

interface Session { routine: Routine; lang: VoiceLanguage; speakers?: string[]; stopped: boolean; startedAt: number; step: number }
let current: Session | null = null;

/** How long to wait for a step to be said, before going on regardless. */
const SAID_WITHIN_MS = 3 * 60_000;
let pollMs = 1_000;
let secondsMs = 1_000;
/** For tests: run the steps quickly. */
export function setSessionTimingForTests(poll: number, second: number): void { pollMs = poll; secondsMs = second; }

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

async function said(id: string, s: Session): Promise<void> {
  const until = Date.now() + SAID_WITHIN_MS;
  while (!s.stopped && Date.now() < until) {
    const st = announcementStatus(id);
    if (!st || st.state !== 'waiting') return;
    await sleep(pollMs);
  }
}

/** A move's words: its number, name and what to do. */
export function moveWords(r: Routine, i: number, lang: VoiceLanguage): string {
  const m = r.moves[i];
  return `${say('movement.move', lang, { n: i + 1, name: m.name[lang] })}${m.cue[lang]}`;
}

/** The words for each step, in order: the start, each move (and a workout's rests between), the end. */
export function stepsOf(r: Routine, lang: VoiceLanguage): { text: string; seconds: number }[] {
  return [
    { text: r.start[lang], seconds: 0 },
    ...r.moves.flatMap((m, i) => [
      { text: moveWords(r, i, lang), seconds: m.seconds },
      ...(m.rest && r.rest ? [{ text: r.rest.words[lang], seconds: r.rest.seconds }] : []),
    ]),
    { text: r.end[lang], seconds: 0 },
  ];
}

async function run(s: Session): Promise<void> {
  for (const [i, step] of stepsOf(s.routine, s.lang).entries()) {
    if (s.stopped) return;
    s.step = i;
    await said(announce(step.text, s.lang, null, Date.now(), null, undefined, s.speakers), s);
    for (let left = step.seconds; left > 0 && !s.stopped; left--) await sleep(secondsMs);
  }
  if (current === s) current = null;
  logger.info({ routine: s.routine.id }, 'Movement routine finished');
}

/** Starts a routine on these voice speakers (all when left out), stopping one already going. */
export function startSession(routineId: string, lang: VoiceLanguage, speakers?: string[]): Routine | null {
  const routine = routineById(routineId);
  if (!routine) return null;
  if (current) current.stopped = true;
  const s: Session = { routine, lang, ...(speakers?.length ? { speakers } : {}), stopped: false, startedAt: Date.now(), step: 0 };
  current = s;
  logger.info({ routine: routine.id, speakers }, 'Movement routine started');
  void run(s).catch((err) => logger.warn({ err: (err as Error).message }, 'Movement routine stopped'));
  return routine;
}

/** Stops the routine going, if one is. */
export function stopSession(): boolean {
  if (!current) return false;
  current.stopped = true;
  current = null;
  return true;
}

export function sessionNow(): { routine: string; step: number; startedAt: number; speaker: string | null } | null {
  return current ? { routine: current.routine.id, step: current.step, startedAt: current.startedAt, speaker: current.speakers?.[0] ?? null } : null;
}

/**
 * Runs a start or stop said to a speaker (`speaker`: its name) or typed in Chat (no speaker): the answer, or null when
 * it isn't one.
 */
export function runMovementCommand(text: string, speaker?: string | null, heard?: VoiceLanguage | null): { response: string; lang: VoiceLanguage } | null {
  const ask = readMovementCommand(text);
  if (!ask) return null;
  // Cantonese or Mandarin as the speaker heard it: the characters alone can't tell.
  const lang = heard && (heard === 'yue' || heard === 'zh') && (ask.lang === 'yue' || ask.lang === 'zh') ? heard : ask.lang;
  if (ask.op === 'stop') return { response: say(stopSession() ? 'movement.stopped' : 'movement.none', lang), lang };
  const routine = routineById(ask.routine)!;
  if (!speaker) return { response: say('movement.on_screen', lang, { name: routine.name[lang] }), lang };
  startSession(routine.id, lang, [speaker]);
  return { response: say('movement.started', lang, { name: routine.name[lang], minutes: Math.round(routineSeconds(routine) / 60) }), lang };
}

export function stopSessionForTests(): void { stopSession(); }
export { ROUTINES };
