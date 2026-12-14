/**
 * On and off typed in Chat in Vietnamese, Cantonese or Mandarin, answered in the same language:
 *
 *   "bật đèn bếp"  →  "Đã bật đèn bếp."
 *   "熄廚房燈啦"   →  "熄咗廚房燈。"
 *   "把厨房灯打开" →  "已打开厨房灯。"
 *
 * By voice the bridge reads these itself and sends HomeHub an English command. Typed, they used to
 * reach the chat model, which on a Pi is small: it translated the name ("厨房灯"), found nothing by
 * it, and answered in Chinese. Typing is exact, so unlike speech nothing here guesses at sounds: a
 * verb, then a name the home knows (or the name, then the verb, as Mandarin also says it). Accents
 * left off ("bat den bep") and simplified characters (厨房灯 for 廚房燈) still find the name.
 * The switching itself is the English rules' (runPowerCommand), so protected devices, garage
 * doors (closed, never opened) and cameras behave exactly as when typed in English.
 */
import { say, type SaidMessage } from '../messages/say';
import { isGarageDoor, parseDuration, runPowerCommand, type ThermostatAsk } from './commands';
import { findDeviceByName, findDeviceGroup, knownNameWithin, listDeviceNames, listSceneNames, normalize } from './find-device';
import type { ActionTaken } from './nlp.service';
import { getDb } from '../db';

export type NativeLang = 'vi' | 'yue' | 'zh';

export interface NativeCommand {
  lang:  NativeLang;
  state: boolean;
  /** The name as typed. */
  name:  string;
  /** Vietnamese only: the verb as typed, with its accents ("mở" for a door, "bật" for a light). */
  verb?: string;
  /** "bật quạt 30 phút", 開風扇半個鐘: on for this long, then off. */
  minutes?: number;
}

type Handled = { response: string; actions: ActionTaken[] };

// ── Folding: what's compared when looking a name up ─────────────

import { fold } from './fold';
export { fold };

/**
 * The home's own spelling of a typed name, when only accents or simplified characters differ and
 * exactly one name fits. Otherwise the name as typed, for the rules to match or ask about.
 */
export function homeName(typed: string, names: string[] = [...listDeviceNames(), ...listSceneNames()]): string {
  const fitting = (wanted: Set<string>) => {
    const fits = new Map<string, string>();
    for (const n of names) if (wanted.has(fold(n)) && !fits.has(normalize(n))) fits.set(normalize(n), n);
    return fits;
  };
  const exact = fitting(new Set([fold(typed)]));
  if (exact.size) return exact.size === 1 ? [...exact.values()][0] : typed;
  // Said another way: "đèn phòng bếp" for "đèn bếp". The first way some name fits, if only one does.
  for (const way of viRoomWays(fold(typed))) {
    const other = fitting(new Set([way]));
    if (other.size) return other.size === 1 ? [...other.values()][0] : typed;
  }
  return typed;
}

/**
 * A Chinese name said with its room in front, 客廳油畫燈 or 主人房亞娘床頭燈: the nickname it ends with,
 * when the front part is that device's room as its own nicknames say it (客廳 from 客廳燈 or 客廳房燈).
 * Null when the name is already one, or not exactly one nickname fits.
 */
export function roomThenName(typed: string, rows: { nicknames: string | null }[] = getDb().prepare('SELECT nicknames FROM devices').all() as { nicknames: string | null }[]): string | null {
  const wanted = fold(typed);
  if (!/\p{Script=Han}/u.test(wanted)) return null;
  const lists = rows.map((r) => { try { const a = JSON.parse(r.nicknames ?? '[]'); return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } });
  if (lists.some((l) => l.some((n) => fold(n) === wanted))) return null;
  const found = new Map<string, string>();
  for (const list of lists) {
    const folded = new Set(list.map((n) => fold(n)));
    for (const n of list) {
      const f = fold(n);
      if (f.length < 2 || !wanted.endsWith(f)) continue;
      const room = wanted.slice(0, -f.length);
      if (!room || room.length > 4) continue;
      if (['燈', '房燈'].some((end) => folded.has(room + end))) found.set(f, n);
    }
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

/**
 * The same Vietnamese name with "phòng" (room) or "nhà" (house) before a word left out, swapped, or put
 * in, in that order: "phòng bếp", "nhà bếp" and "bếp" are all the kitchen. Folded text in and out.
 */
export function viRoomWays(folded: string): string[] {
  const words = folded.split(' ');
  const left: string[] = [], swapped: string[] = [], added: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    if (words[i] !== 'phong' && words[i] !== 'nha') continue;
    const before = words.slice(0, i), after = words.slice(i + 1);
    left.push([...before, ...after].join(' '));
    swapped.push([...before, words[i] === 'phong' ? 'nha' : 'phong', ...after].join(' '));
  }
  if (!left.length && words.length >= 2) {
    for (const w of ['nha', 'phong']) added.push([words[0], w, ...words.slice(1)].join(' '));
  }
  return [...new Set([...left, ...swapped, ...added])].filter((w) => w !== folded);
}

// ── Vietnamese ─────────────────────────────────────────────────

const VI_VERBS: Record<string, boolean> = { 'bật': true, 'mở': true, 'tắt': false, 'đóng': false };
// Typed without accents. "bat" and "tat" can't be anything else at the start of a home command.
const VI_PLAIN_VERBS: Record<string, string> = { bat: 'bật', mo: 'mở', tat: 'tắt', dong: 'đóng' };
// Before the verb ("làm ơn bật …"), between it and the name ("bật giúp đèn"), and after the name
// ("bật đèn bếp đi nhé"). Compared without accents. "hết" (all) stays, so "tắt hết đèn" names no
// device and goes to the chat model rather than being asked about as one light.
const VI_BEFORE = ['lam on', 'hay', 'xin', 'giup toi', 'giup minh', 'ban oi', 'homehub oi'];
const VI_BETWEEN = ['giup toi', 'giup minh', 'cho toi', 'cho minh', 'giup', 'gium', 'dum', 'cai'];
const VI_AFTER = ['di', 'nhe', 'nha', 'gium', 'dum', 'giup', 'voi', 'a', 'len', 'luon', 'giup toi', 'gium toi', 'cho toi', 'cho minh', 'di nhe', 'di nha'];

const plainWords = (words: string[]) => words.map((w) => fold(w));

/** Takes the longest phrase from `phrases` off the front (or back) of `words`, as often as one fits. */
function strip(words: string[], phrases: string[], from: 'start' | 'end'): string[] {
  const lists = phrases.map((p) => p.split(' ')).sort((a, b) => b.length - a.length);
  let out = words;
  for (let again = true; again && out.length;) {
    again = false;
    const plain = plainWords(out);
    for (const p of lists) {
      if (p.length >= out.length) continue;   // never the whole name
      const part = from === 'start' ? plain.slice(0, p.length) : plain.slice(-p.length);
      if (part.join(' ') === p.join(' ')) {
        out = from === 'start' ? out.slice(p.length) : out.slice(0, -p.length);
        again = true;
        break;
      }
    }
  }
  return out;
}

// ── Durations ──────────────────────────────────────────────────

const VI_DIGIT: Record<string, number> = { 'một': 1, 'mốt': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'tư': 4, 'năm': 5, 'lăm': 5, 'sáu': 6, 'bảy': 7, 'tám': 8, 'chín': 9 };

/** "10", "mười", "mười lăm", "hai mươi", "hai mươi lăm" → the number. Words keep their accents: "ba" is three, "bà" grandma. */
export function viNumber(words: string[]): number | null {
  if (words.length === 1 && /^\d+$/.test(words[0])) return +words[0];
  const [a, b, c] = words;
  if (a === 'mười') return words.length === 1 ? 10 : words.length === 2 && b in VI_DIGIT ? 10 + VI_DIGIT[b] : null;
  if (b === 'mươi' && a in VI_DIGIT) return words.length === 2 ? VI_DIGIT[a] * 10 : words.length === 3 && c in VI_DIGIT ? VI_DIGIT[a] * 10 + VI_DIGIT[c] : null;
  return words.length === 1 && a in VI_DIGIT && a !== 'lăm' && a !== 'mốt' ? VI_DIGIT[a] : null;
}

/**
 * A duration at the end: "… 30 phút", "… trong hai mươi phút", "… một tiếng", "… nửa tiếng". `later` when
 * it's when to do it rather than for how long ("10 phút nữa", "sau 10 phút"): that's the chat model's.
 */
function viDuration(words: string[]): { rest: string[]; minutes: number } | { later: true } | null {
  const w = words.map((x) => x.normalize('NFC'));
  let end = w.length;
  const after = w[end - 1] === 'nữa';
  if (after) end--;
  const unit = w[end - 1];
  const per = unit === 'phút' ? 1 : unit === 'tiếng' ? 60 : 0;
  if (!per) return null;
  let start = end - 1, minutes: number | null = null;
  if (per === 60 && w[start - 1] === 'nửa') { start--; minutes = 30; }
  else {
    for (let n = 3; n >= 1 && minutes === null; n--) {
      if (start - n < 1) continue;
      const m = viNumber(w.slice(start - n, start));
      if (m !== null) { minutes = m * per; start -= n; }
    }
  }
  if (minutes === null) return null;
  if (after || w[start - 1] === 'sau') return { later: true };
  if (w[start - 1] === 'trong') start--;
  return { rest: words.slice(0, start), minutes };
}

export function parseVietnamese(text: string): NativeCommand | null {
  if (asksWhether(text)) return null;
  let words = text.toLowerCase().replace(/[.!?,;:。！？，]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  words = strip(words, VI_BEFORE, 'start');
  if (words.length < 2) return null;
  const first = words[0].normalize('NFC');
  const verb = first in VI_VERBS ? first : VI_PLAIN_VERBS[first];
  if (!verb) return null;
  let rest = strip(words.slice(1), VI_BETWEEN, 'start');
  rest = strip(rest, VI_AFTER, 'end');
  let minutes: number | undefined;
  const d = viDuration(rest);
  if (d && 'later' in d) return null;
  if (d) { rest = strip(d.rest, VI_AFTER, 'end'); minutes = d.minutes; }
  if (!rest.length) return null;
  const state = VI_VERBS[verb];
  return { lang: 'vi', state, name: rest.join(' '), verb: first in VI_VERBS ? first : undefined, ...(minutes ? { minutes } : {}) };
}

// ── Cantonese and Mandarin ─────────────────────────────────────

// Longest first, so 打開 isn't read as 打 + 開… 着 (zoek) is Cantonese for switching a light on,
// as the voice bridge already reads it.
const ZH_ON = ['打開', '打开', '開返', '开返', '開着', '開', '开', '着返', '著返', '着', '著'];
const ZH_OFF = ['關閉', '关闭', '關掉', '关掉', '關埋', '关埋', '熄滅', '熄灭', '熄埋', '熄', '關', '关', '閂埋', '闩埋', '閂', '闩'];
// Mandarin's verb last: 把客厅灯打开, 厨房灯关了.
const ZH_ON_LAST = ['打開', '打开', '開', '开'];
const ZH_OFF_LAST = ['關掉', '关掉', '關閉', '关闭', '關上', '关上', '熄滅', '熄灭', '關', '关', '熄'];
const ZH_BEFORE = /^(?:(?:唔該|唔该|請|请|麻煩|麻烦|幫我|帮我|幫手|帮手|你|可唔可以|可不可以|可以|能不能|同我|給我|给我)\s*)+/;
const ZH_AFTER = /(?:\s*(?:啦|喇|吧|呀|啊|吖|了|一下|下|先|喎|嘞|唔該|唔该|謝謝|谢谢|得唔得|好嗎|好吗|好唔好|嗎|吗))+$/;
const ZH_BA = /^(?:把|將|将)/;
const ZH_CHANGED_MIND = /^(?:[開开][熄閂闩]|[熄閂闩][開开])(?![開开熄閂闩關关])/;
// Characters only written in simplified Chinese, or in Mandarin: then the reply is Mandarin (language/lang.ts).
import { MANDARIN, chineseLang, hasChinese } from '../language/lang';
export { MANDARIN, hasChinese };

const CN_DIGIT: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 十 → 10, 十五 → 15, 二十 → 20, 三十五 → 35, 2 → 2. */
export function cnNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return +s;
  if (s.includes('十')) {
    const [tens, ones] = s.split('十');
    if (tens.length > 1 || ones.length > 1 || (tens && !(tens in CN_DIGIT)) || (ones && !(ones in CN_DIGIT))) return null;
    return (tens ? CN_DIGIT[tens] : 1) * 10 + (ones ? CN_DIGIT[ones] : 0);
  }
  return s.length === 1 && s in CN_DIGIT ? CN_DIGIT[s] : null;
}

const ZH_HOUR = '(?:個鐘頭?|个钟头?|鐘頭?|钟头?|小時|小时)';
// 十分鐘, 30分钟, 一個鐘, 個半鐘, 半個鐘, 一個半鐘, 两小时; then perhaps 之後 / 后, which makes it "later".
const ZH_DURATION = new RegExp(
  `(?:([0-9]+|[一二兩两三四五六七八九十]+)(分鐘|分钟)|([0-9]+|[一二兩两三四五六七八九十]+)?(個半|个半)?${ZH_HOUR}(半)?|半${ZH_HOUR})(之後|之后|以後|以后|後|后)?$`);

/** A duration at the end of a Cantonese or Mandarin command, in minutes; `later` for 十分鐘後. */
function zhDuration(t: string): { rest: string; minutes: number } | { later: true } | null {
  const m = t.match(ZH_DURATION);
  if (!m || m.index === 0) return null;
  let minutes: number | null;
  if (m[2]) minutes = cnNumber(m[1]);
  else if (m[0].startsWith('半')) minutes = 30;
  else {
    const hours = m[3] ? cnNumber(m[3]) : m[4] ? 1 : null;
    minutes = hours === null ? null : hours * 60 + (m[4] || m[5] ? 30 : 0);
  }
  if (!minutes) return null;
  if (m[6]) return { later: true };
  return { rest: t.slice(0, m.index), minutes };
}

/**
 * How long, said at the end of a short answer, in any of the home's languages: "yes, for two hours",
 * 係啦五十分鐘, "có, ba mươi phút". Null with no length of time, or with one that says when rather than
 * for how long (十分鐘後, "10 phút nữa").
 */
export function durationAtEnd(text: string): number | null {
  if (hasChinese(text)) {
    const t = text.replace(/[\s.!?,;:。！？，、～~]+/g, '').replace(/(?:啦|喇|呀|啊|吖|囉|咧|吧|了|嘅)+$/, '');
    // zhDuration wants something before the time: the answer word, or a stand-in for none.
    const d = zhDuration(`答${t}`);
    return d && !('later' in d) ? d.minutes : null;
  }
  const words = text.toLowerCase().normalize('NFC').split(/[\s,.!?;:]+/).filter(Boolean);
  if (/[\u00C0-\u1EF9]/.test(text) || /(?:^|\s)(?:phút|tiếng)(?:\s|$)/.test(words.join(' '))) {
    const d = viDuration(['', ...words.filter((w) => !['ạ', 'nhé', 'nha', 'đi'].includes(w))]);
    return d && !('later' in d) ? d.minutes : null;
  }
  for (let i = 0; i < words.length; i++) {
    const minutes = parseDuration(words.slice(i).join(' ').replace(/^for\s+/, ''));
    if (minutes) return minutes;
  }
  return null;
}

const takeFirst = (text: string, verbs: string[]) => verbs.find((v) => text.startsWith(v));
const takeLast = (text: string, verbs: string[]) => verbs.find((v) => text.endsWith(v));

// ── Questions about a device, which are never commands ──────────

// 廚房燈開咗未？ 車房門閂咗冇？ 有冇熄廚房燈？ 车库门关了吗？ 厨房灯是不是开着？ 車房門開定閂？
const ZH_ASKING = /(?:吗|嗎|未|冇|没有|沒有|没|沒|咩)$|有冇|有没有|有沒有|係咪|系咪|係唔係|系唔系|是不是|是否|[開开][定還还]|定[熄閂闩關关]|还是[关熄]|還是[關熄]/;
// But asking for it is a request: 開燈好嗎, 可以开厨房灯吗, 幫我閂車房門得唔得, 係咪要開廚房燈.
const ZH_REQUEST = /好吗|好嗎|行吗|行嗎|可以|能不能|能否|得唔得|好唔好|好不好|幫|帮|請|请|唔該|唔该|麻煩|麻烦|要/;
// "Đèn bếp bật chưa?", "Cửa ga-ra có đóng không?", "Cửa ga-ra mở hay đóng?" (folded, without accents).
const VI_VERB = '(?:bat|tat|mo|dong|sang)';
const VI_ASKING = new RegExp(String.raw`(?:^|\s)(?:chua|khong)$|\b${VI_VERB} hay ${VI_VERB}\b`);
// "Có thể bật đèn được không?", "giúp tôi tắt đèn nhé", "hãy bật đèn": asking for it, not about it.
// nhé and nha only at the end: folded, nhà (house, in cửa nhà xe) is nha too.
const VI_REQUEST = /\b(?:co the|giup|gium|dum|lam on|duoc khong)\b|\s(?:nhe|nha)$|^hay /;

/**
 * Whether the text asks what a device is doing rather than to switch it: 車房門閂咗未？, 厨房灯开了吗？,
 * "đèn bếp bật chưa?". The verb is in it, so read as a command it would switch: 厨房灯开了吗 turned the
 * light on, and 车库门关了吗 closed the garage (2026-11-29). state-question.ts answers these.
 */
export function asksWhether(text: string): boolean {
  if (hasChinese(text)) {
    const t = text.replace(/[\s.!?,;:。！？，、～~]+/g, '').replace(/[呀啊啦喇呢吖喎嘛先]+$/, '');
    return ZH_ASKING.test(t) && !ZH_REQUEST.test(t);
  }
  const f = fold(text).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return VI_ASKING.test(f) && !VI_REQUEST.test(f);
}

export function parseChinese(text: string): NativeCommand | null {
  if (!hasChinese(text) || asksWhether(text)) return null;
  // A Cantonese word beats simplified characters: 开咗Kayvon灯 is Cantonese (language/lang.ts).
  const lang: NativeLang = chineseLang(text);
  let t = text.replace(/[\s.!?,;:。！？，、～~]+/g, '').replace(ZH_BEFORE, '').replace(ZH_AFTER, '');
  if (!t) return null;
  let minutes: number | undefined;
  const d = zhDuration(t);
  if (d && 'later' in d) return null;
  if (d) { t = d.rest.replace(ZH_AFTER, ''); minutes = d.minutes; }
  // On for a while, or off and kept off a while (熄廚房燈半個鐘: motion doesn't turn it back on meanwhile).
  const timed = (c: NativeCommand | null): NativeCommand | null => (!c || !minutes ? c : { ...c, minutes });

  // 開熄客廳燈: started to say one and said the other, so the last word counts (2026-12-14). Not 開關 (a switch:
  // 熄開關 is "turn off the switch") nor 開開熄熄 (on and off, over and over).
  if (ZH_CHANGED_MIND.test(t)) t = t.slice(1);
  const on = takeFirst(t, ZH_ON), off = takeFirst(t, ZH_OFF);
  const first = [on, off].filter(Boolean).sort((a, b) => b!.length - a!.length)[0];
  if (first) {
    // 開下廚房燈, 熄咗個燈: the 下 or 咗 after the verb isn't part of the name.
    const name = t.slice(first.length).replace(/^(?:下|咗|埋|返|個|个|一下)/, '');
    return name ? timed({ lang, state: first === on, name }) : null;
  }

  t = t.replace(ZH_BA, '');
  const onLast = takeLast(t, ZH_ON_LAST), offLast = takeLast(t, ZH_OFF_LAST);
  const last = [onLast, offLast].filter(Boolean).sort((a, b) => b!.length - a!.length)[0];
  if (!last) return null;
  const name = t.slice(0, -last.length);
  return name ? timed({ lang, state: last === onLast, name }) : null;
}

export const parseNativeCommand = (text: string): NativeCommand | null =>
  parseChinese(text) ?? parseVietnamese(text);

// ── Replies, in the language typed ─────────────────────────────

const succeeded = (a: ActionTaken) => (a.result as { success?: boolean } | undefined)?.success === true;
const aliasOf = (a: ActionTaken) => String(a.args.alias);
const listOf = (names: string[], lang: NativeLang) => names.join(lang === 'vi' ? ', ' : '、');

/**
 * The English rules' answer, said in the command's language, by which message it was (messages/catalog/),
 * with the name as it was said (廚房燈) and the Vietnamese verb as said (mở, bật). Anything that isn't a
 * catalog message, or has no translation yet, stays as it was.
 */
export function inLanguage(result: Handled & { message?: SaidMessage }, command: NativeCommand): Handled {
  const lang = command.lang;
  const { response, actions, message } = result;
  // The Vietnamese verb: as said, or bật and tắt.
  const verb = (on: boolean) => (lang === 'vi' ? command.verb ?? (on ? 'bật' : 'tắt') : '');
  const done = (name: string) => say(command.state ? 'power.on' : 'power.off', lang, { device: name, verb: verb(command.state) });
  if (actions.length) {
    const ok = actions.filter(succeeded), failed = actions.filter((a) => !succeeded(a));
    if (!failed.length) {
      if (message?.id === 'door.closing') return { response: say('door.closing', lang, { devices: command.name }), actions };
      // A run of protected devices left alone, or a scene's alarm, is explained only in English.
      if (/protected|\barm(ing)? the alarm\b|^The alarm is\b| The alarm is\b/.test(response)) return result;
      if (command.minutes) {
        const id = command.state ? 'power.timer' : 'power.kept_off';
        return { response: say(id, lang, { device: command.name, minutes: command.minutes, several: false, verb: verb(command.state) }), actions };
      }
      return { response: done(command.name), actions };
    }
    const parts = [
      ok.length ? done(listOf(ok.map(aliasOf), lang)) : '',
      say('power.unreached', lang, { devices: failed.map(aliasOf) }),
    ];
    return { response: parts.filter(Boolean).join(lang === 'vi' ? ' ' : ''), actions };
  }
  switch (message?.id) {
    case 'door.open.refused':
    case 'door.open.tap':
    case 'camera.pause.refused':
      return { response: say(message.id, lang), actions };
    case 'power.which':
      return { response: say('power.which', lang, { names: message.params?.names ?? [] }), actions };
    case 'power.protected':
      return { response: say('power.protected', lang, { device: message.params?.device ?? '' }), actions };
  }
  return result;
}

/** Whether a name means garage doors: by their own name or nickname, or a room's. */
function isGarageDoorName(name: string): boolean {
  if (findDeviceGroup(name).some((d) => isGarageDoor(d as { driver_type?: string | null }))) return true;
  const match = findDeviceByName(name);
  return 'device' in match && isGarageDoor(match.device as { driver_type?: string | null });
}

/**
 * Runs a Vietnamese, Cantonese or Mandarin on or off command, and answers in that language.
 * Null if it isn't one, or names nothing in the home: then the chat model has it, as before.
 */
export async function runNativeCommand(text: string): Promise<(Handled & { ask?: ThermostatAsk; lang?: NativeCommand['lang'] }) | null> {
  const command = parseNativeCommand(text);
  if (!command) return null;
  let name = homeName(command.name);
  // 客廳油畫燈: the room, then the nickname 油畫燈.
  if (command.lang !== 'vi') name = roomThenName(name) ?? name;
  // "mở đèn bếp sầu riêng": the home's name in it, with a word misheard after, which isn't said back.
  name = knownNameWithin(name) ?? name;
  // Vietnamese typed without accents is answered with them; Chinese keeps the characters typed.
  if (command.lang === 'vi') command.name = name;
  // "mở cửa ga-ra", "閂車房門": a garage door is closed (and never opened); anything else switched.
  const door = isGarageDoorName(name);
  const timer = command.minutes && !door ? ` for ${command.minutes} minutes` : '';
  const result = await runPowerCommand(door ? `${command.state ? 'open' : 'close'} ${name}` : `turn ${command.state ? 'on' : 'off'} ${name}${timer}`);
  if (result?.ask) return { ...result, lang: command.lang };   // the caller asks, in this language
  return result ? inLanguage(result, command) : null;
}
