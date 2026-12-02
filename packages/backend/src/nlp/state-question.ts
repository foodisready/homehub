/**
 * "Is the garage closed?", 車房門閂咗未？, 车库门关了吗？, "Cửa ga-ra đóng chưa?", 廚房燈開咗未？,
 * "Đèn bếp bật chưa?": what a device is doing, answered from HomeHub's own device states, in the
 * language asked, by voice and in Chat. Only read: nothing is switched. A garage door found open is
 * offered to be closed ("Should I close Garage Left?"), which a yes then does, as for any proposal
 * (confirm.ts); opening one is never offered.
 *
 * English on and off ("is the kitchen light on?") is status.ts's; this is English open and closed,
 * and every question in Cantonese, Mandarin and Vietnamese. Without it, a question was read as a
 * command (厨房灯开了吗 turned the light on), or not understood by voice.
 */
import { getDb } from '../db';
import { getCachedState } from '../kasa/device.cache';
import { cleanUp, isCamera, isGarageDoor } from './commands';
import { askText, nameIn, type Lang, type Proposal } from './confirm';
import { findDeviceByName, findDeviceGroup } from './find-device';
import { asksWhether, fold, hasChinese, MANDARIN, viRoomWays } from './native-commands';
import type { ActionTaken } from './nlp.service';
import { readOpeningsQuestion, sayOpenings } from './openings-question';
import { openingsView, type Opening } from '../home/openings';

type Row = { id: number; alias: string; room: string | null; nicknames: string | null; driver_type: string | null };
type Now = 'on' | 'off' | 'offline';

export interface StateAnswer {
  response: string;
  actions:  ActionTaken[];
  said:     { lang: Lang };
  /** Open garage doors to offer to close: the response then ends with the question. */
  offer?:   Proposal;
}

// ── Which question, in which language ───────────────────────────

const EN_DOOR_WORDS = String.raw`(open|opened|closed|shut|up|down|open\s+or\s+closed|closed\s+or\s+open)`;
// "Is the garage door closed?", "are the garage doors shut?", "is the garage open or closed right now?"
const EN_IS = new RegExp(String.raw`^(?:(?:hey|ok|okay|so)\s+)?(?:is|are)\s+(?:the\s+|my\s+|our\s+)?(.+?)\s+(?:still\s+|currently\s+|all\s+the\s+way\s+)?${EN_DOOR_WORDS}(?:\s+(?:now|right\s+now|yet|at\s+the\s+moment))?$`);
// "Did I close the garage?", "did we leave the garage door open?", "have you closed the garage?"
const EN_DID = /^(?:(?:hey|ok|okay|so)\s+)?(?:did|have|has)\s+(?:i|we|you|someone|somebody|anyone|anybody)\s+(?:close|closed|shut|leave|left)\s+(?:the\s+|my\s+|our\s+)?(.+?)(?:\s+open)?$/;

// Cantonese words: speech recognition writes them in simplified characters too (系咪).
const YUE_WORDS = /[咗冇係系緊嘅唔佢哋喺]|未$/;
const ZH_WORDS = /[吗嗎没沒了着]|是不是|是否|还是|還是/;

const GARAGE = { zh: /車房|车房|車庫|车库|閘|闸|garage/i, vi: /\b(?:ga ra|gara|nha xe|garage)\b/ };

function languageOf(text: string, heard: Lang | null): Lang {
  if (hasChinese(text)) {
    const t = text.replace(/[\s.!?,;:。！？，、～~]+/g, '').replace(/[呀啊啦喇呢吖喎嘛先]+$/, '');
    if (YUE_WORDS.test(t)) return 'yue';
    if (ZH_WORDS.test(t) || MANDARIN.test(t)) return 'zh';
    return heard === 'zh' ? 'zh' : 'yue';
  }
  return 'vi';
}

// ── Which devices ───────────────────────────────────────────────

const allRows = () => getDb().prepare('SELECT id, alias, room, nicknames, driver_type FROM devices').all() as Row[];

function namesOf(r: Row): string[] {
  let list: unknown = [];
  try { list = JSON.parse(r.nicknames ?? '[]'); } catch { /* none */ }
  return [r.alias, ...(Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string' && !!n.trim()) : [])];
}

const squash = (s: string) => s.replace(/\s+/g, '');
const words = (s: string) => ` ${fold(s).replace(/[^a-z0-9㐀-鿿 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

/**
 * The devices a question names, by the longest name or nickname in it, and that name as written:
 * 客廳油畫燈開咗未 is 油畫燈's, not 客廳燈's. Failing that, a garage word means the garage doors.
 */
function devicesIn(text: string, lang: Lang): { rows: Row[]; name: string | null } {
  const rows = allRows().filter((r) => !isCamera(r));
  const chinese = lang === 'yue' || lang === 'zh';
  const said = chinese ? squash(fold(text)) : words(text);
  let best = 0;
  let found: { row: Row; name: string }[] = [];
  for (const r of rows) {
    for (const n of namesOf(r)) {
      const ways = chinese ? (hasChinese(n) ? [squash(fold(n))] : []) : [fold(n), ...viRoomWays(fold(n))].map((w) => words(w).trim());
      for (const w of ways) {
        if (!w || !(chinese ? said.includes(w) : said.includes(` ${w} `))) continue;
        if (w.length > best) { best = w.length; found = []; }
        if (w.length === best && !found.some((f) => f.row.id === r.id)) found.push({ row: r, name: n });
      }
    }
  }
  if (found.length) return { rows: found.map((f) => f.row), name: found[0].name };
  const garage = chinese ? GARAGE.zh.test(text) : GARAGE.vi.test(said);
  return { rows: garage ? rows.filter(isGarageDoor) : [], name: null };
}

/** The English question's name, as the rules read names: a device, a nickname or a room. */
function englishDevices(name: string): Row[] {
  const group = findDeviceGroup(name) as unknown as Row[];
  const one = group.length ? null : findDeviceByName(name);
  const rows: Row[] = group.length ? group : one && 'device' in one ? [one.device as unknown as Row] : [];
  const doors = rows.filter(isGarageDoor);
  if (doors.length) return doors;
  return /\bgarage\b/.test(name) ? allRows().filter(isGarageDoor) : [];
}

// ── Saying it ───────────────────────────────────────────────────

const nowOf = (r: Row): Now => {
  const c = getCachedState(r.id);
  return !c || !c.online ? 'offline' : c.state ? 'on' : 'off';
};

/** Simplified characters for Mandarin, for the characters home names use (fold's table, the other way). */
const T2S: Record<string, string> = Object.fromEntries(
  [...'开開关關灯燈厅廳门門厨廚书書边邊头頭楼樓区區细細写寫办辦闭閉灭滅闩閂个個后後车車库庫阳陽卧臥风風电電视視机機热熱气氣饭飯园園帘簾间間儿兒画畫龙龍盏盞'.matchAll(/(.)(.)/g)]
    .map(([, s, t]) => [t, s]),
);
const simplified = (s: string) => s.replace(/./gu, (c) => T2S[c] ?? c);

function listOf(names: string[], lang: Lang): string {
  const all = [...new Set(names)];
  if (all.length < 2) return all.join('');
  const and = { en: ' and ', vi: ' và ', yue: '同', zh: '和' }[lang];
  const sep = lang === 'en' || lang === 'vi' ? ', ' : '、';
  return all.slice(0, -1).join(sep) + and + all[all.length - 1];
}

const capital = (s: string) => s.charAt(0).toLocaleUpperCase('vi') + s.slice(1);

/** What `names` are doing, one state, said in `lang`. */
function stateText(names: string, now: Now, door: boolean, lang: Lang, many: boolean, all = false): string {
  switch (lang) {
    case 'yue': {
      const verb = now === 'offline' ? '' : door ? (now === 'on' ? '開咗' : '閂咗') : (now === 'on' ? '開咗' : '熄咗');
      if (now === 'offline') return `連唔到${names}，唔知${many ? '佢哋' : '佢'}${door ? '開定閂' : '開定熄'}。`;
      return `${names}${all ? '全部' : ''}${verb}。`;
    }
    case 'zh': {
      const verb = now === 'on' ? '开着' : '关着';
      if (now === 'offline') return `连不上${names}，不知道开着还是关着。`;
      return `${names}${all ? '都' : ''}${verb}。`;
    }
    case 'vi': {
      if (now === 'offline') return `Không kết nối được ${names}, nên tôi không biết ${door ? 'đang mở hay đóng' : 'đang bật hay tắt'}.`;
      const verb = door ? (now === 'on' ? 'đang mở' : 'đã đóng') : (now === 'on' ? 'đang bật' : 'đang tắt');
      return `${capital(all ? `tất cả ${names}` : names)} ${verb}.`;
    }
    default: {
      if (now === 'offline') return `${names} ${many ? "aren't" : "isn't"} answering, so I can't tell whether ${many ? "they're" : "it's"} ${door ? 'open or closed' : 'on or off'}.`;
      const word = door ? (now === 'on' ? 'open' : 'closed') : now;
      return `${all && many ? 'All of ' : ''}${names} ${many ? 'are' : 'is'} ${word}.`;
    }
  }
}

function answer(rows: Row[], groupName: string | null, lang: Lang, text: string, mayOffer: boolean): StateAnswer {
  const doorsOnly = rows.every(isGarageDoor);
  const ids = new Set(rows.map((r) => r.id));
  // A shared nickname is said only for the devices it means: each by one of its own, where it has one.
  // Said apart, as each device's own: one shared among them too (客廳燈開咗，油畫燈熄咗).
  const counted = new Map<string, number>();
  for (const n of rows.flatMap((r) => [...new Set(namesOf(r).map((x) => fold(x)))])) counted.set(n, (counted.get(n) ?? 0) + 1);
  const others = new Set([
    ...allRows().filter((r) => !ids.has(r.id)).flatMap(namesOf).map((n) => fold(n)),
    ...[...counted].filter(([, k]) => k > 1).map(([n]) => n),
  ]);
  const say = (r: Row) => {
    const n = nameIn(r, lang, text, others);
    return lang === 'zh' ? simplified(n) : n;
  };
  const states = rows.map((r) => ({ r, now: nowOf(r) }));
  const order: Now[] = ['on', 'off', 'offline'];
  const sameState = new Set(states.map((s) => s.now)).size === 1;
  let response: string;
  if (rows.length > 1 && sameState && groupName) {
    const name = lang === 'zh' ? simplified(groupName) : groupName;
    response = stateText(name, states[0].now, doorsOnly, lang, true, true);
  } else {
    const parts = order
      .map((now) => ({ now, rs: states.filter((s) => s.now === now).map((s) => s.r) }))
      .filter((p) => p.rs.length)
      .map((p) => stateText(listOf(p.rs.map(say), lang), p.now, p.rs.every(isGarageDoor), lang, p.rs.length > 1));
    // 客廳燈開咗，油畫燈熄咗。 as one sentence in Chinese.
    response = lang === 'yue' || lang === 'zh'
      ? parts.map((p, i) => (i < parts.length - 1 ? p.replace(/。$/, '，') : p)).join('')
      : parts.join(' ');
  }
  const actions: ActionTaken[] = [{
    tool: 'list_devices', args: {},
    result: states.map(({ r, now }) => ({ id: r.id, alias: r.alias, state: now === 'on', online: now !== 'offline' })),
  }];

  const open = states.filter((s) => isGarageDoor(s.r) && s.now === 'on').map((s) => s.r);
  if (!mayOffer || !open.length) return { response, actions, said: { lang } };
  const offer: Proposal = {
    deviceIds: open.map((r) => r.id).sort((a, b) => a - b),
    aliases:   open.map((r) => r.alias),
    names:     open.map(say),
    state:     false,
    minutes:   null,
    door:      true,
    lang,
    phrase:    null,
    text,
  };
  const ask = askText(offer);
  return { response: `${response}${lang === 'yue' || lang === 'zh' ? '' : ' '}${ask}`, actions, said: { lang }, offer };
}

/** "Is everything closed?", answered; an open garage door offered to be closed, as for "is the garage closed?". */
function openingsAnswer(text: string, lang: Lang, mayOffer: boolean, aloud: boolean): StateAnswer | null {
  const v = openingsView();
  const rows = new Map(allRows().map((r) => [r.id, r]));
  const garageName = (o: Opening) => {
    const r = o.deviceId !== undefined ? rows.get(o.deviceId) : undefined;
    const n = r ? nameIn(r, lang, text) : o.name;
    return lang === 'zh' ? simplified(n) : n;
  };
  const said = sayOpenings(v, lang, Date.now(), aloud, garageName);
  if (!said) return null;
  const actions: ActionTaken[] = [{ tool: 'get_openings', args: {}, result: v.items.map((i) => ({ name: i.name, kind: i.kind, state: i.state })) }];
  const open = said.open.filter((o) => o.kind === 'garage' && o.deviceId !== undefined).map((o) => rows.get(o.deviceId!)).filter((r): r is Row => !!r);
  if (!mayOffer || !open.length) return { response: said.response, actions, said: { lang } };
  const offer: Proposal = {
    deviceIds: open.map((r) => r.id).sort((a, b) => a - b), aliases: open.map((r) => r.alias),
    names: open.map((r) => garageName({ key: '', name: r.alias, kind: 'garage', state: 'open', openSince: null, deviceId: r.id })),
    state: false, minutes: null, door: true, lang, phrase: null, text,
  };
  return { response: `${said.response}${lang === 'yue' || lang === 'zh' ? '' : ' '}${askText(offer)}`, actions, said: { lang }, offer };
}

/**
 * The answer to a question about what a device is doing, or null when the text isn't one or names
 * nothing HomeHub knows (then the next rules, or Claude, have it). heard: the language the speaker
 * heard, for Chinese that could be either. mayOffer: whoever asked can answer a yes or no.
 */
export function answerStateQuestion(text: string, heard: Lang | null = null, mayOffer = true, aloud = false): StateAnswer | null {
  const t = text.trim();
  if (!t) return null;
  // "Is everything closed?", 啲門窗閂晒未？: the garage doors and the alarm's doors and windows.
  const everything = readOpeningsQuestion(t, heard);
  if (everything) return openingsAnswer(t, everything, mayOffer, aloud);
  if (asksWhether(t)) {
    const lang = languageOf(t, heard);
    const { rows, name } = devicesIn(t, lang);
    return rows.length ? answer(rows, name, lang, t, mayOffer) : null;
  }
  if (hasChinese(t)) return null;
  const said = cleanUp(t);
  const m = EN_IS.exec(said) ?? EN_DID.exec(said);
  if (!m) return null;
  const rows = englishDevices(m[1]);
  return rows.length ? answer(rows, null, 'en', t, mayOffer) : null;
}
