/**
 * "Undo that" and short follow-ups to the last command, at the same speaker or in the same person's Chat, within
 * 2 minutes (activity/undo-journal.ts keeps what each command switched):
 *
 * - **Undo:** "undo that", "put it back", 唔係呀，返返轉頭, 不对，恢复, "không phải, trả lại": what the command
 *   switched goes back as it was. Not what something else has switched since, not a scene that arms the alarm,
 *   and never a garage door opened or a camera paused (assistantMaySwitch).
 * - **A while:** "for 20 minutes", 半個鐘, 二十分钟, "hai mươi phút": a timer on what it switched.
 * - **Another too:** "and the porch light too", 仲有門口燈, 还有门口灯, "cả đèn hiên nữa": the same on or off.
 * - **Instead:** "not that one, the porch light", 唔係呢個，門口燈, 不是这个，门口灯, "không phải cái đó, đèn
 *   hiên": undone, then the same on or off for the one named.
 *
 * With no command in the last 2 minutes, a follow-up is left to the rules as before; "undo" alone is answered.
 */
import { withActivity } from '../activity/activity';
import { forgetSwitched, lastSwitched, type Change, type Journal } from '../activity/undo-journal';
import { getDb } from '../db';
import { applyPower, assistantMaySwitch, type PowerDevice } from '../devices/power';
import { chineseLang, detectLang, type Lang } from '../language/lang';
import { say } from '../messages/say';
import type { ActionTaken } from './nlp.service';
import { isThermostat, parseDuration, parsePowerCommand, runGroupCommand, runPowerCommand, sceneArmsAlarm } from './commands';
import { nameIn } from './confirm';
import { durationAtEnd, parseNativeCommand, runNativeCommand } from './native-commands';

export const FOLLOW_UP_WINDOW_MS = 2 * 60_000;

export type FollowUp =
  | { kind: 'undo' }
  | { kind: 'timer'; minutes: number }
  | { kind: 'also'; name: string }
  | { kind: 'instead'; name: string };

const HAN = /[㐀-鿿]/;
const trimEnd = (t: string) => t.replace(/[\s.!?,;:。！？，、…~～]+$/u, '').replace(/^[\s.!?,;:。！？，、…~～]+/u, '');

// ── Reading ─────────────────────────────────────────────────────

const EN_NO = /^(?:(?:no|nope|oops|wait|sorry|wrong|that'?s wrong|that'?s not right|that'?s the wrong one)[,.!]?\s+)*/;
const EN_UNDO = /^(?:please\s+)?(?:undo(?: that| it| this| the last one)?|put (?:it|that|them|those|everything) back|(?:change|switch|turn|set) (?:it|that|them|those) back|revert(?: that| it)?)(?:\s+please)?$/;
const EN_ALSO = /^(?:and|also|plus)\s+(?:the\s+)?(.+?)(?:\s+(?:too|as well|also))?$|^(?:the\s+)?(.+?)\s+(?:too|as well)$/;
const EN_INSTEAD = /^(?:no[,.]?\s+)?(?:not (?:that|this)(?: one)?|wrong one|i meant|i said)[,.:]?\s+(?:i meant\s+)?(?:the\s+)?(.+)$/;
const EN_TIMER = /^(?:just\s+|only\s+)?(?:(?:make it|keep (?:it|them) (?:on|off)|leave (?:it|them) (?:on|off))\s+)?(?:for\s+)?(.+?)(?:\s+please)?$/;

const ZH_NO = /^(?:唔係呀|唔係啊|唔係|唔啱|錯咗|搞錯咗|不是的|不是|不对|不對|错了|錯了)[，,。.\s]*/u;
const ZH_UNDO = /^(?:返返轉頭|返轉頭|還原返|還原|还原|復原|复原|恢復返|恢復原狀|恢复原状|恢復|恢复|撤銷|撤销|變返轉頭|变回去|變返|改返轉頭|改返|改回去|取消(?:啱啱|頭先|剛才|刚才)(?:嗰個|嗰下|那个|的)?)(?:佢|吖|啦|喇|吧|呀|啊|嘅|佢啦)*$/u;
const ZH_ALSO = /^(?:仲有|還有|还有|同埋|加埋|再加上|再加|以及)(.+?)(?:都要|都係|也要|也是|添|呀|啦|吧)*$|^(.+?)(?:都要|也要)(?:呀|啦|吧)*$/u;
const ZH_INSTEAD = /^(?:唔係呢個|唔係嗰個|唔係呢盞|唔係嗰盞|不是这个|不是那个|不是這個|不是那個|我係話|我是说|我是說)[，,。.\s]*(.+)$/u;

const VI_NO = /^(?:(?:không phải|không đúng|sai rồi|nhầm rồi|lộn rồi)[,.\s]*)+/;
const VI_UNDO = /^(?:trả lại(?: như cũ)?|hoàn tác|đổi lại(?: như cũ)?|làm lại như cũ|để lại như cũ|quay lại như cũ)(?:\s+(?:đi|nhé|nha|giùm|giúp|giùm tôi|giúp tôi))*$/;
const VI_ALSO = /^(?:cả|và|với cả|thêm)\s+(.+?)(?:\s+nữa)?(?:\s+(?:nhé|nha|đi))*$|^(.+?)\s+nữa(?:\s+(?:nhé|nha|đi))*$/;
const VI_INSTEAD = /^(?:không phải cái (?:đó|này|kia)|không phải đèn (?:đó|này|kia)|ý tôi là|tôi nói là)[,.\s]+(.+)$/;

// A length of time in Chinese, and what may be said around it alone: 開返半個鐘, 熄十分鐘啦.
const ZH_TIME = /(?:[零一二兩两三四五六七八九十百\d]+|半)(?:個|个)?半?(?:分鐘|分钟|鐘頭|钟头|鐘|钟|小時|小时|字)|個半鐘|个半钟|半個鐘|半个钟|半小時|半小时/gu;
const ZH_AROUND_TIME = '開开熄閂关關返得要就啦喇呀吖先只再';
const onlyChars = (t: string, allowed: string) => [...t].every((c) => allowed.includes(c));
// Vietnamese words for a length of time, and those that may be said around it alone.
const VI_AROUND_TIME = new Set(['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười', 'mươi', 'lăm', 'rưỡi', 'nửa', 'tiếng', 'giờ', 'phút',
  'bật', 'tắt', 'thêm', 'trong', 'khoảng', 'chỉ', 'thôi', 'nhé', 'nha', 'đi', 'mốt', 'tư', 'bẩy', 'linh']);

/** What a short follow-up asks, or null for anything else. Names aren't looked up here. */
export function readFollowUp(said: string): FollowUp | null {
  const text = trimEnd(said.normalize('NFC')).replace(/\s+/g, ' ');
  if (!text || text.length > 60) return null;
  if (HAN.test(text)) {
    const t = text.replace(/\s+/g, '');
    if (ZH_UNDO.test(t.replace(ZH_NO, ''))) return { kind: 'undo' };
    const instead = t.match(ZH_INSTEAD);
    if (instead) return { kind: 'instead', name: trimEnd(instead[1]) };
    const also = parseNativeCommand(t) ? null : t.match(ZH_ALSO);
    if (also) { const name = trimEnd(also[1] ?? also[2]); if (name && name.length <= 12) return { kind: 'also', name }; }
    // 半個鐘, 二十分鐘, 開返半個鐘: a length of time and nothing else. 皇帝燈二十分鐘 is a command with its verb
    // lost, for that lamp, not a timer on the last one (2026-12-07 replay).
    if (t.length <= 8 && !parseNativeCommand(t) && onlyChars(t.replace(ZH_TIME, ''), ZH_AROUND_TIME)) {
      const minutes = durationAtEnd(t);
      if (minutes && minutes > 0) return { kind: 'timer', minutes };
    }
    return null;
  }
  const lower = text.toLowerCase();
  if (/[À-ỹ]/.test(text) || /\b(?:tra lai|hoan tac)\b/.test(lower)) {
    if (VI_UNDO.test(lower.replace(VI_NO, ''))) return { kind: 'undo' };
    const instead = lower.match(VI_INSTEAD);
    if (instead) return { kind: 'instead', name: trimEnd(instead[1]) };
    if (/(?:^|\s)(?:phút|tiếng|giờ)(?:\s|$)/.test(lower) && lower.split(' ').length <= 5 && !parseNativeCommand(lower)
      && lower.split(' ').every((w) => VI_AROUND_TIME.has(w))) {
      const minutes = durationAtEnd(lower);
      if (minutes && minutes > 0 && !/\bnữa\b/.test(lower)) return { kind: 'timer', minutes };
    }
    const also = parseNativeCommand(lower) ? null : lower.match(VI_ALSO);
    if (also) {
      const name = trimEnd(also[1] ?? also[2]);
      // "tắt đèn bếp 10 phút nữa" is a command for later, not "the kitchen light too".
      if (name && name.split(' ').length <= 5 && !/\d|(?:^|\s)(?:phút|tiếng|giờ|bật|tắt|mở|đóng)(?:\s|$)/.test(name)) return { kind: 'also', name };
    }
    return null;
  }
  if (EN_UNDO.test(lower.replace(EN_NO, ''))) return { kind: 'undo' };
  const instead = lower.match(EN_INSTEAD);
  if (instead) return { kind: 'instead', name: trimEnd(instead[1]) };
  const timer = lower.match(EN_TIMER);
  const minutes = timer ? parseDuration(timer[1].replace(/^an?\s+/, 'one ')) : null;
  if (minutes && minutes > 0) return { kind: 'timer', minutes };
  const also = parsePowerCommand(lower) ? null : lower.match(EN_ALSO);
  if (also) { const name = trimEnd(also[1] ?? also[2]); if (name && name.split(' ').length <= 5) return { kind: 'also', name }; }
  return null;
}

// ── Doing ───────────────────────────────────────────────────────

export interface FollowedUp { response: string; actions: ActionTaken[]; lang: Lang }

const deviceRow = (id: number) => getDb().prepare('SELECT * FROM devices WHERE id = ?').get(id) as (PowerDevice & { nicknames?: string | null }) | undefined;
const lastEventId = (id: number) => (getDb().prepare("SELECT id FROM device_events WHERE device_id = ? AND kind = 'power' ORDER BY id DESC LIMIT 1").get(id) as { id: number } | undefined)?.id;
/** Only the last switch of each device the command switched, and only if nothing has switched it since. */
const unchanged = (j: Journal): Change[] => {
  const last = new Map<number, Change>();
  for (const c of j.changes) last.set(c.deviceId, c);
  return [...last.values()];
};

function languageOf(text: string, lang: Lang | null): Lang {
  if (lang) return lang;
  return HAN.test(text) ? chineseLang(text) : detectLang(text);
}

/**
 * A follow-up to the last command of `key` ("voice:<speaker>", "chat:<user id>"), done; null when `said` isn't
 * one, or is one with nothing recent to follow (undo is still answered). `lang`: the language heard, if known.
 */
export async function runFollowUp(said: string, key: string | undefined, lang: Lang | null = null): Promise<FollowedUp | null> {
  if (!key) return null;
  const asked = readFollowUp(said);
  if (!asked) return null;
  const language = languageOf(said, lang);
  const journal = lastSwitched(key, FOLLOW_UP_WINDOW_MS);
  if (asked.kind === 'undo') {
    if (!journal) return { response: say('undo.nothing', language), actions: [], lang: language };
    return undo(journal, key, said, language);
  }
  // After a command here that wasn't understood, "for 20 minutes" or "the porch light too" may be about that one.
  if (!journal || journal.missedSince) return null;
  const changes = unchanged(journal);
  const states = new Set(changes.map((c) => c.after));
  if (states.size !== 1) return null;
  const state = changes[0].after;
  if (asked.kind === 'timer') return forAWhile(changes, state, asked.minutes, said, language);
  if (asked.kind === 'also') return also(asked.name, state, language);
  // Instead: put the last one back, then the same for the one named.
  const named = await also(asked.name, state, language);
  if (!named) return null;
  const back = await undo(journal, key, said, language);
  return { response: `${back.response} ${named.response}`.trim(), actions: [...back.actions, ...named.actions], lang: language };
}

async function undo(journal: Journal, key: string, said: string, lang: Lang): Promise<FollowedUp> {
  // A scene that armed the alarm isn't undone by voice or Chat: disarming is the app's, with the PIN.
  const armed = journal.changes.find((c) => c.source === 'scene' && c.detail && sceneIdArming(c.detail));
  if (armed) return { response: say('undo.alarm', lang, { scene: armed.detail! }), actions: [], lang };
  const put: string[] = [], left: string[] = [];
  const actions: ActionTaken[] = [];
  for (const c of unchanged(journal)) {
    const device = deviceRow(c.deviceId);
    if (!device) continue;
    const name = nameIn(device, lang, said);
    if (lastEventId(c.deviceId) !== c.eventId || isThermostat(device) || !assistantMaySwitch(device, c.before)) { left.push(name); continue; }
    const args = { alias: device.alias, state: c.before ? 'on' : 'off' };
    try {
      // Not kept as a command to undo in turn: "undo" twice doesn't switch it back again.
      await withActivity({ source: journal.changes[0].source === 'chat' ? 'chat' : 'voice', detail: 'undo', undo: '' }, () => applyPower(device, c.before));
      actions.push({ tool: 'set_power_state', args, result: { success: true, ...args } });
      put.push(name);
    } catch (err: any) {
      actions.push({ tool: 'set_power_state', args, result: { error: err.message } });
      left.push(name);
    }
  }
  forgetSwitched(key);
  const parts = [
    put.length ? say('undo.done', lang, { devices: put }) : '',
    left.length ? say('undo.changed', lang, { devices: left }) : '',
  ].filter(Boolean);
  return { response: parts.join(' ') || say('undo.nothing', lang), actions, lang };
}

function sceneIdArming(name: string): boolean {
  const row = getDb().prepare('SELECT id FROM scenes WHERE name = ? COLLATE NOCASE').get(name) as { id: number } | undefined;
  return !!row && sceneArmsAlarm(row.id);
}

async function forAWhile(changes: Change[], state: boolean, minutes: number, said: string, lang: Lang): Promise<FollowedUp | null> {
  const devices = changes
    .filter((c) => lastEventId(c.deviceId) === c.eventId)
    .map((c) => deviceRow(c.deviceId))
    .filter((d): d is NonNullable<typeof d> => !!d && !isThermostat(d));
  if (!devices.length) return null;
  const done = await runGroupCommand(devices, { state, minutes, name: '' } as Parameters<typeof runGroupCommand>[1]);
  if (lang === 'en' || done.actions.some((a) => !(a.result as { success?: boolean } | null)?.success)) return { ...done, lang };
  const names = devices.map((d) => nameIn(d, lang, said));
  const verb = lang === 'vi' ? (state ? 'bật' : 'tắt') : '';
  const response = say(state ? 'power.timer' : 'power.kept_off', lang, { device: names, minutes, several: names.length > 1, verb });
  return { response, actions: done.actions, lang };
}

const VERBS: Record<Lang, [on: string, off: string]> = { en: ['turn on ', 'turn off '], yue: ['開', '熄'], zh: ['打开', '关掉'], vi: ['bật ', 'tắt '] };

/** The same on or off for another device, as if said in full: "turn on the porch light", 開門口燈. */
async function also(name: string, state: boolean, lang: Lang): Promise<FollowedUp | null> {
  const text = `${VERBS[lang][state ? 0 : 1]}${name}`;
  const done = lang === 'en' ? await runPowerCommand(text) : await runNativeCommand(text);
  if (!done || done.ask || !done.actions.length) return null;
  return { response: done.response, actions: done.actions, lang };
}
