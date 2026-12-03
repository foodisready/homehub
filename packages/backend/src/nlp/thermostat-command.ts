/**
 * Setting a thermostat by Chat or voice: "set the kitchen to 69", "set kitchen temperature to 69° f",
 * "make it warmer upstairs", "turn the heat down by 2 degrees"; 廚房調到69度, 主人房暖啲, 樓上調低兩度;
 * 把厨房温度调到21度, 卧室冷一点; "chỉnh nhiệt độ bếp 69 độ", "tăng nhiệt độ phòng ngủ".
 *
 * It was asked for in English and Cantonese and missed (2026-12-02): HomeHub could read a thermostat
 * and turn one off, but not set its temperature. A thermostat is found as the temperature questions
 * find one (indoor.ts): by its name and room, and the words for them ("upstairs" for 2nd Floor).
 *
 * Safety, as for anything Chat and voice change:
 * - only inside the thermostat's "Never beyond" range (changeThermostat refuses beyond it); a change
 *   by steps stops at its edge instead;
 * - never off: turning a thermostat off asks first, and is the power command's (commands.ts);
 * - a protected thermostat only from its card.
 * A thermostat that's off is turned on, in the mode it was last in, as its switch on the card does.
 * The change holds until the next scheduled one, as a change on the card does.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { isProtectedDevice } from '../devices/power';
import { cleanUp } from './commands';
import { fold, hasChinese, MANDARIN } from './native-commands';
import { questionLang } from './native-questions';
import { CANTONESE, deg, nameIn, placesSaid, thermostatPlaces, type Place } from './indoor';
import type { ActionTaken } from './nlp.service';
import type { Lang } from './confirm';
import type { ThermostatView } from '../thermostat/thermostat';

export type TempAsk =
  | { kind: 'set'; value: number; unit: 'F' | 'C' | null; side: 'heat' | 'cool' | null }
  | { kind: 'step'; up: boolean; by: number | null; unit: 'F' | 'C' | null };

export interface TempCommand {
  lang: Lang;
  ask: TempAsk;
  /** The thermostats named; empty when none was ("set the thermostat to 69"), which needs the only one. */
  ids: number[];
  /** A place was said but no thermostat is there ("the garage temperature"): its words. */
  nowhere?: string;
  /** "The house", 屋企, "trong nhà": every thermostat. */
  all?: boolean;
}

// ── Numbers ─────────────────────────────────────────────────────

const CN_DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 69, 六十九, 七十, 二十一, 兩: a temperature said in Chinese. */
function chineseNumber(s: string): number | null {
  if (/^\d{1,3}(?:\.\d)?$/.test(s)) return Number(s);
  const m = /^([一二兩两三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
  if (m) return (m[1] ? CN_DIGIT[m[1]] : 1) * 10 + (m[2] ? CN_DIGIT[m[2]] : 0);
  return s.length === 1 && s in CN_DIGIT ? CN_DIGIT[s] : null;
}

const VI_DIGIT: Record<string, number> = { mot: 1, mo: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9 };

/** "69", "sau muoi chin", "hai muoi mot", "muoi lam" (accents already folded away), "hai". */
function viNumber(s: string): number | null {
  if (/^\d{1,3}(?:\.\d)?$/.test(s)) return Number(s);
  const w = s.split(' ');
  if (w[0] === 'muoi') return w.length === 1 ? 10 : w.length === 2 && w[1] in VI_DIGIT ? 10 + VI_DIGIT[w[1]] : null;
  if (w[1] === 'muoi' && w[0] in VI_DIGIT) return w.length === 2 ? VI_DIGIT[w[0]] * 10 : w.length === 3 && w[2] in VI_DIGIT ? VI_DIGIT[w[0]] * 10 + VI_DIGIT[w[2]] : null;
  return w.length === 1 && w[0] in VI_DIGIT ? VI_DIGIT[w[0]] : null;
}

const unitOf = (u: string | undefined): 'F' | 'C' | null =>
  !u ? null : /^(?:f|fahrenheit|華氏|华氏)$/i.test(u) ? 'F' : /^(?:c|celsius|centigrade|攝氏|摄氏)$/i.test(u) ? 'C' : null;

/** A temperature a home would be set to, in its unit: so "set the kitchen to 30" isn't taken for one in °F. */
const plausible = (n: number, unit: 'F' | 'C') => unit === 'F' ? n >= 45 && n <= 95 : n >= 10 && n <= 32;

/**
 * The unit a number is in: as said, else the home's, unless it only makes sense in the other. 調到21度
 * in a home in °F is 21 °C (it's how many people say it), and 69 in a home in °C is 69 °F.
 */
const unitFor = (n: number, said: 'F' | 'C' | null, home: 'F' | 'C'): 'F' | 'C' => {
  if (said) return said;
  const other = home === 'F' ? 'C' : 'F';
  return !plausible(n, home) && plausible(n, other) ? other : home;
};

// ── English ─────────────────────────────────────────────────────

const EN_NUM = String.raw`(\d{1,3}(?:\.\d)?)\s*(?:°|º|degrees?|deg)?\s*(fahrenheit|celsius|centigrade|f|c)?`;
// The words that make it about temperature. "Heat" and "AC" say which target, in auto.
const EN_TEMP = /\b(?:temperature|temp|thermostats?|heat(?:ing|er)?|furnace|a\/?c|air\s+conditioning|air\s+conditioner|aircon)\b/;
const EN_FILLER = /\b(?:the|my|our|in|on|at|of|for|room's|it|its|whole|all|set|point|target|up|down)\b/g;
const EN_HOUSE = /\b(?:house|home|whole\s+house|everywhere|every\s+room|all\s+(?:the\s+)?rooms|all\s+(?:the\s+)?thermostats)\b/;

function sideOf(words: string): 'heat' | 'cool' | null {
  if (/\b(?:heat(?:ing|er)?|furnace)\b/.test(words)) return 'heat';
  if (/\b(?:a\/?c|air\s+conditioning|air\s+conditioner|aircon|cooling)\b/.test(words)) return 'cool';
  return null;
}

/** What's named and whether it's only places and temperature words: null when something else is in it ("kitchen lights"). */
function enWhere(what: string, places: Place[]): { ids: number[]; nowhere?: string; all?: boolean; temp: boolean } | null {
  const w = what.replace(/[’']s\b/g, '').trim();
  const temp = EN_TEMP.test(w);
  if (EN_HOUSE.test(w)) {
    const rest = w.replace(EN_HOUSE, ' ').replace(EN_TEMP, ' ').replace(EN_FILLER, ' ').trim();
    return rest ? null : { ids: places.map((p) => p.id), all: true, temp };
  }
  const { ids, rest } = placesSaid(w, places, 'en');
  const left = rest.replace(new RegExp(EN_TEMP.source, 'g'), ' ').replace(EN_FILLER, ' ').replace(/\s+/g, ' ').trim();
  if (ids.length) return left ? null : { ids, temp };
  // "The garage temperature": a place with no thermostat, said with "temperature" or "thermostat". Not
  // "heat" or "heater": "the heat lamp" and "the water heater" are something else, the chat model's.
  if (/\b(?:temperature|temp|thermostats?)\b/.test(w) && left && left.split(' ').length <= 3 && !/\d/.test(left)) return { ids: [], nowhere: left, temp };
  return left ? null : { ids: [], temp };
}

function readEnglish(text: string, places: Place[]): TempCommand | null {
  const s = cleanUp(text).replace(/[’]/g, "'").replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;

  // "Set the kitchen (temperature) to 69", "change the temperature in the kitchen to 69° f", "heat the kitchen to 70".
  m = new RegExp(String.raw`^(set|change|put|turn|adjust|make|heat|warm|cool)\s+(?:up\s+|down\s+)?(.+?)\s+(?:to|at)\s+${EN_NUM}$`).exec(s);
  // "Kitchen thermostat to 69", "kitchen temperature 69 degrees".
  m ??= new RegExp(String.raw`^()(.+?\b(?:temperature|temp|thermostat|heat))\s+(?:to\s+)?${EN_NUM}$`).exec(s);
  if (m) {
    const [, verb, what, n, u] = m;
    const where = enWhere(what, places);
    if (!where) return null;
    const unit = unitOf(u);
    const said = /\b(?:degrees?|deg)\b|°|º/.test(s) || !!unit;
    // "Set the kitchen to 69" with no temperature word: only a place, and a number a home is set to.
    if (!where.temp && !said && (!where.ids.length || verb === 'turn' || verb === 'put' || !plausible(Number(n), 'F') && !plausible(Number(n), 'C'))) return null;
    // "Set the oven temperature to 350": not a room's.
    if (where.nowhere && !plausible(Number(n), 'F') && !plausible(Number(n), 'C')) return null;
    const side = verb === 'heat' || verb === 'warm' ? 'heat' : verb === 'cool' ? 'cool' : sideOf(what);
    return { lang: 'en', ask: { kind: 'set', value: Number(n), unit, side }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  }

  const by = String.raw`(?:\s+(?:by|another)\s+(\d{1,2}|a|one|two|three|four|five)\s*(?:°|º|degrees?|deg)?\s*(fahrenheit|celsius|centigrade|f|c)?)?`;
  const step = (up: boolean, what: string, n?: string, u?: string, needTemp = true): TempCommand | null => {
    const where = enWhere(what, places);
    if (!where || (needTemp && !where.temp && !where.ids.length && !where.all)) return null;
    const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    const amount = n === undefined ? null : words[n] ?? Number(n);
    return { lang: 'en', ask: { kind: 'step', up, by: amount, unit: unitOf(u) }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  };

  // "Make it warmer", "make the kitchen cooler", "make it a bit warmer in the master bedroom".
  m = new RegExp(String.raw`^(?:make|get)\s+(?:it|the\s+(.+?))\s+(?:a\s+little\s+bit\s+|a\s+(?:bit|little)\s+|slightly\s+)?(warmer|hotter|cooler|colder)(?:\s+(?:in|on)\s+(?:the\s+)?(.+?)|\s+(upstairs|downstairs))?${by}$`).exec(s);
  if (m) {
    const [, what1, dir, where2, floor, n, u] = m;
    const what = [what1, where2, floor].filter(Boolean).join(' ');
    return step(/warmer|hotter/.test(dir), what, n, u, false);
  }
  // "Turn up the heat", "turn the kitchen thermostat down", "turn down the temperature upstairs by 2 degrees".
  m = new RegExp(String.raw`^(?:turn|bump|crank|nudge)\s+(up|down)\s+(?:the\s+)?(.+?)${by}$`).exec(s)
    ?? new RegExp(String.raw`^(?:turn|bump|crank|nudge)\s+(?:the\s+)?(.+?)\s+(up|down)${by}$`).exec(s);
  if (m) {
    const up = m[1] === 'up' || m[2] === 'up';
    const what = m[1] === 'up' || m[1] === 'down' ? m[2] : m[1];
    if (!EN_TEMP.test(what)) return null;
    return step(up, what.replace(/\s+(?:in|on)\s+/, ' '), m[3], m[4]);
  }
  // "Raise the temperature", "lower the kitchen thermostat by 2 degrees", "increase the heat upstairs".
  m = new RegExp(String.raw`^(raise|increase|lower|decrease|reduce)\s+(?:the\s+)?(.+?)${by}$`).exec(s);
  if (m && EN_TEMP.test(m[2])) return step(/raise|increase/.test(m[1]), m[2].replace(/\s+(?:in|on)\s+/, ' '), m[3], m[4]);
  return null;
}

// ── Cantonese and Mandarin ──────────────────────────────────────

const ZH_NUM = '(\\d{1,3}(?:\\.\\d)?|[零〇一二兩两三四五六七八九十]{1,4})';
const ZH_SCALE = '(華氏|华氏|攝氏|摄氏)';
// Words about temperature, and words that only join the others ("嘅", "個").
const ZH_TEMP = /溫度|温度|恆溫器|恒温器|溫控器|温控器|暖氣|暖气|冷氣|冷气|空調|空调|thermostat/gi;
const ZH_FILLER = /嘅|的|個|个|部|入面|裡面|里面|裡|里|度|啲|呢度|嗰度|將|将|把|幫我|帮我|唔該|唔该|請|请|麻煩你?|麻烦你?/g;
const ZH_HOUSE = /成間屋|成个屋|成個屋|全屋|屋企|屋入面|家裡|家里|全家|所有房|所有房間|所有房间|每間房|每个房间/;
const ZH_SET = '(?:調|调|較|校|設|设|設定|设定|set|轉|转|改|定|開|开|整)';
const ZH_TO = '(?:做|成|到|去|喺|在|為|为|返|番|至)';
const ZH_UP = /^(?:暖|熱|热|高|調高|调高|較高|校高|升高|升|加|加高|暖和)/;
const ZH_DOWN = /^(?:凍|冻|冷|涼|凉|低|調低|调低|較低|校低|降低|降|減|减|涼快|凉快)/;

function zhWhere(what: string, places: Place[]): { ids: number[]; all?: boolean; temp: boolean; nowhere?: string } | null {
  const temp = new RegExp(ZH_TEMP.source, 'i').test(what);
  const bare = what.replace(ZH_TEMP, '').replace(ZH_FILLER, '');
  if (ZH_HOUSE.test(bare) && !bare.replace(ZH_HOUSE, '').trim()) return { ids: places.map((p) => p.id), all: true, temp };
  const { ids, rest } = placesSaid(what, places, 'zh');
  const left = rest.replace(ZH_TEMP, '').replace(ZH_FILLER, '').replace(/\s+/g, '');
  if (ids.length) return left ? null : { ids, temp };
  if (temp && left && left.length <= 4 && !/\d/.test(left)) return { ids: [], nowhere: left, temp };
  return left ? null : { ids: [], temp };
}

function readChinese(text: string, places: Place[], heardAs?: string | null): TempCommand | null {
  let t = text.replace(/[\s.,!?。，！？、：:；;「」"'°º]/g, '').replace(/(?:啦|呀|吖|喇|囉|啊|吧|唔該|唔该|謝謝|谢谢|一下)+$/, '');
  // As the speaker heard it; else Cantonese words, else simplified characters (空调调到26度) or Mandarin words.
  const simplified = MANDARIN.test(t) || /[调设温凉冻点让给将为气热]/.test(t);
  const lang: Lang = heardAs === 'yue' || heardAs === 'zh' ? heardAs : CANTONESE.test(t) ? 'yue' : simplified || questionLang(t) === 'zh' ? 'zh' : 'yue';
  let m: RegExpExecArray | null;
  // Said in any order, read in one (2026-12-02): 調整 and 設定 are 調; 主人房較溫度68度 is 主人房溫度較68度;
  // 較高主人房溫度 is 主人房溫度較高. Only for reading: lang is from what was said.
  // 教 and 攪 sound like 較 (gaau) and keyboards pick them: 教主人房溫度到68度華氏 (2026-12-02).
  if (/溫度|温度|度/.test(t)) t = t.replace(/[教攪搅]/g, '較');
  t = t.replace(/調整|调整|調較|调校|調校|設定|设定/g, (w) => (/[设调]/.test(w) ? '调' : '調'))
    .replace(/^(.+?)(調|调|較|校|設|设|改)(溫度|温度)/, '$1$3$2')
    .replace(/^((?:調|调|較|校)(?:高|低))(.+?(?:溫度|温度))(.*)$/, '$2$1$3');

  // 廚房調到69度, 主人房溫度較到七十度, 把厨房温度设到21度, 樓上暖氣set去華氏70度, 廚房69度F.
  m = new RegExp(`^(.*?)${ZH_SET}${ZH_TO}?${ZH_SCALE}?${ZH_NUM}度${ZH_SCALE}?([FfCc])?$`).exec(t);
  if (m) {
    const [, what, scale1, n, scale2, letter] = m;
    const value = chineseNumber(n);
    const where = zhWhere(what, places);
    if (value === null || !where) return null;
    const side = /暖氣|暖气/.test(what) ? 'heat' : /冷氣|冷气|空調|空调/.test(what) ? 'cool' : null;
    return { lang, ask: { kind: 'set', value, unit: unitOf(scale1 ?? scale2 ?? letter?.toUpperCase()), side }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  }
  // 調整主人房溫度68度華氏, 设定厨房温度到21度: the verb first (missed in Chat, 2026-12-02, and taken for the
  // weather). And 主人房溫度68度 with no verb, only with a temperature word, so a room and a number alone isn't one.
  m = new RegExp(`^(?:(調整|调整|調較|调校|調校|設定|设定|調|调|設|设|較|校|改|set))?(.*?)${ZH_TO}?${ZH_SCALE}?${ZH_NUM}度${ZH_SCALE}?([FfCc])?$`).exec(t);
  if (m && (m[1] || new RegExp(ZH_TEMP.source, 'i').test(m[2]))) {
    const [, , what, scale1, n, scale2, letter] = m;
    const value = chineseNumber(n);
    const where = what ? zhWhere(what, places) : null;
    if (value !== null && where && (where.ids.length || where.all || where.temp)) {
      const side = /暖氣|暖气/.test(what) ? 'heat' : /冷氣|冷气|空調|空调/.test(what) ? 'cool' : null;
      return { lang, ask: { kind: 'set', value, unit: unitOf(scale1 ?? scale2 ?? letter?.toUpperCase()), side }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
    }
  }

  // 主人房暖啲, 廚房凍一啲, 卧室冷一点, 樓上溫度調高兩度, 把温度调低一点.
  m = /^(.*?)((?:調|调|較|校|再)?(?:暖和|暖|熱|热|高|升高|升|加高|凍|冻|冷|涼快|凉快|涼|凉|低|降低|降|減|减))(?:多|返|番)?(?:一|少少|少许|少許)?(?:啲|點|点|些)?(?:(\d{1,2}|[一二兩两三四五])度)?$/.exec(t);
  if (m) {
    const [, what, dir, n] = m;
    // 主人房冷 is how cold it is, not "make it colder": a step is said with 調 or 較, or 啲, 少少 or 度 after.
    if (!/^(?:調|调|較|校|再)/.test(dir) && !/(?:啲|點|点|些|度|少少|少许|少許)$/.test(t)) return null;
    // Only with a place or a temperature word: 調高 alone may be the volume, 暖 alone anything.
    const where = zhWhere(what, places);
    if (!where || (!where.temp && !where.ids.length && !where.all && !where.nowhere)) return null;
    // 調高 and 調低 need the temperature or a thermostat; 暖啲 and 凍啲 say it themselves.
    const verb = dir.replace(/^(?:調|调|較|校|再)/, '');
    const up = ZH_UP.test(verb) ? true : ZH_DOWN.test(verb) ? false : null;
    if (up === null) return null;
    const by = n ? chineseNumber(n) : null;
    return { lang, ask: { kind: 'step', up, by, unit: null }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  }
  return null;
}

// ── Vietnamese ──────────────────────────────────────────────────

const VI_NUM = '(\\d{1,3}(?:\\.\\d)?|(?:(?:mot|hai|ba|bon|nam|sau|bay|tam|chin)\\s+)?muoi(?:\\s+(?:mot|mo|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin))?|mot|hai|ba|bon|nam|sau|bay|tam|chin)';
// Not "den": without accents it's đèn (a light) as well as đến (to), and "tăng đèn bếp" changed the thermostat.
const VI_FILLER = /\b(?:nhiet do|may dieu nhiet|may suoi|may lanh|dieu hoa|o|trong|cua|tai|cho|phong cua|len|xuong|thanh|la|o muc|them|mot chut|chut|di|nhe|giup toi|lam on)\b/g;
const VI_HOUSE = /\b(?:ca nha|trong nha|tat ca cac phong|moi phong|toan bo nha)\b/;

function viWhere(what: string, places: Place[]): { ids: number[]; all?: boolean; temp: boolean; nowhere?: string } | null {
  const temp = /\b(?:nhiet do|may dieu nhiet|may suoi|may lanh|dieu hoa)\b/.test(what);
  if (VI_HOUSE.test(what) && !what.replace(VI_HOUSE, ' ').replace(VI_FILLER, ' ').trim()) return { ids: places.map((p) => p.id), all: true, temp };
  const { ids, rest } = placesSaid(what, places, 'vi');
  const left = rest.replace(VI_FILLER, ' ').replace(/\s+/g, ' ').trim();
  if (ids.length) return left ? null : { ids, temp };
  if (temp && left && left.split(' ').length <= 3) return { ids: [], nowhere: left, temp };
  return left ? null : { ids: [], temp };
}

function readVietnamese(text: string, places: Place[]): TempCommand | null {
  const v = fold(text).toLowerCase().replace(/[.!?,°º]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:lam on|hay|cho toi|giup toi)\s+/, '').replace(/\s+(?:di|nhe|giup toi)$|(?<!\b(?:trong|ca))\s+nha$/, '');
  let m: RegExpExecArray | null;
  // "Chỉnh nhiệt độ bếp 69 độ", "đặt nhiệt độ phòng ngủ lên 70 độ F", "để máy sưởi ở 68 độ".
  m = new RegExp(`^(?:chinh|dat|cai|de|dieu chinh|dua|set)\\s+(.+?)\\s+(?:(?:len|xuong|thanh|la|o muc|o|toi|den|ve)\\s+)?${VI_NUM}\\s+do(?:\\s+(f|c))?$`).exec(v);
  if (m) {
    const [, what, n, u] = m;
    const value = viNumber(n);
    const where = viWhere(what, places);
    if (value === null || !where || (!where.temp && !where.ids.length && !where.all)) return null;
    const side = /may suoi/.test(what) ? 'heat' : /may lanh|dieu hoa/.test(what) ? 'cool' : null;
    return { lang: 'vi', ask: { kind: 'set', value, unit: unitOf(u), side }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  }
  // "Tăng nhiệt độ phòng ngủ", "giảm nhiệt độ bếp 2 độ", "làm ấm phòng khách", "làm mát bếp hơn".
  m = new RegExp(`^(tang|giam|chinh len|chinh xuong|lam am|lam mat|lam lanh)\\s+(.+?)(?:\\s+(?:hon|them|mot chut|chut))*(?:\\s+(?:them\\s+)?${VI_NUM}\\s+do)?$`).exec(v);
  if (m) {
    const [, verb, what, n] = m;
    const where = viWhere(what, places);
    if (!where || (!where.temp && !where.ids.length && !where.all)) return null;
    // "Tăng"/"giảm" may be the volume or a light: only with nhiệt độ, máy sưởi or máy lạnh said.
    if (/^(?:tang|giam|chinh)/.test(verb) && !where.temp) return null;
    // Whole words: giảm, làm mát and làm lạnh have "am" in them, and read as up (2026-12-02).
    return { lang: 'vi', ask: { kind: 'step', up: /^(?:tang|chinh len|lam am)$/.test(verb), by: n ? viNumber(n) : null, unit: null }, ids: where.ids, ...(where.all ? { all: true } : {}), ...(where.nowhere ? { nowhere: where.nowhere } : {}) };
  }
  return null;
}

/** What a message asks of the thermostats' temperature, if it's that. `places`: the thermostats. */
export function readTemperatureCommand(text: string, places: Place[], heardAs?: string | null): TempCommand | null {
  if (!places.length || !text.trim() || text.length > 160) return null;
  if (hasChinese(text)) return readChinese(text, places, heardAs);
  if (questionLang(text) === 'vi' || /^(?:chinh|dat|tang|giam|lam am|lam mat)\b/.test(fold(text).toLowerCase())) {
    const vi = readVietnamese(text, places);
    if (vi || questionLang(text) === 'vi') return vi;
  }
  return readEnglish(text, places);
}

// ── Doing it ────────────────────────────────────────────────────

const toC = (n: number, unit: 'F' | 'C') => unit === 'F' ? Math.round(((n - 32) * 5 / 9) * 100) / 100 : n;
/** A step of "warmer" with no amount: 2 °F, or 1 °C. */
const STEP = { F: 2, C: 1 };

const SAY = {
  heat: (l: Lang, p: string, t: string) => ({ en: `${cap(p)} is set to heat to ${t}.`, yue: `${p}暖氣調咗去${t}。`, zh: `${p}暖气已调到${t}。`, vi: `Đã chỉnh sưởi ${p} đến ${t}.` }[l]),
  cool: (l: Lang, p: string, t: string) => ({ en: `${cap(p)} is set to cool to ${t}.`, yue: `${p}冷氣調咗去${t}。`, zh: `${p}冷气已调到${t}。`, vi: `Đã chỉnh làm mát ${p} đến ${t}.` }[l]),
  auto: (l: Lang, p: string, h: string, c: string) => ({ en: `${cap(p)} is set to keep it between ${h} and ${c}.`, yue: `${p}調咗保持喺${h}至${c}之間。`, zh: `${p}已调到保持在${h}到${c}之间。`, vi: `Đã chỉnh ${p} giữ trong khoảng ${h} đến ${c}.` }[l]),
  // Sent, but the thermostat hasn't said yet: Honeywell's cloud can take half a minute.
  heatSoon: (l: Lang, p: string, t: string) => ({ en: `${cap(p)} is being set to heat to ${t}.`, yue: `${p}暖氣調緊去${t}。`, zh: `${p}暖气正在调到${t}。`, vi: `Đang chỉnh sưởi ${p} đến ${t}.` }[l]),
  coolSoon: (l: Lang, p: string, t: string) => ({ en: `${cap(p)} is being set to cool to ${t}.`, yue: `${p}冷氣調緊去${t}。`, zh: `${p}冷气正在调到${t}。`, vi: `Đang chỉnh làm mát ${p} đến ${t}.` }[l]),
  autoSoon: (l: Lang, p: string, h: string, c: string) => ({ en: `${cap(p)} is being set to keep it between ${h} and ${c}.`, yue: `${p}調緊保持喺${h}至${c}之間。`, zh: `${p}正在调到保持在${h}到${c}之间。`, vi: `Đang chỉnh ${p} giữ trong khoảng ${h} đến ${c}.` }[l]),
  slow: (l: Lang) => ({ en: ' The thermostat is slow to answer, so it can take a minute.', yue: '恆溫器回應慢，可能要等一陣。', zh: '温控器反应慢，可能要等一会儿。', vi: ' Máy điều nhiệt phản hồi chậm, có thể mất một phút.' }[l]),
  turnedOn: (l: Lang) => ({ en: ' It was off, so I turned it on.', yue: '佢頭先熄咗，所以開返佢。', zh: '它之前关着，所以已经打开。', vi: ' Nó đang tắt nên tôi đã bật lên.' }[l]),
  atEdge: (l: Lang, p: string, t: string) => ({ en: `${cap(p)} is already at ${t}, as far as Chat and voice can set it. Change that in Settings → Devices, or use its card.`, yue: `${p}已經係${t}，Chat 同語音最多只可以調到咁。可以喺「設定 → 裝置」改，或者用佢張卡。`, zh: `${p}已经是${t}，聊天和语音最多只能调到这里。可以在“设置 → 设备”里改，或用它的卡片。`, vi: `${cap(p)} đã ở ${t}, mức xa nhất Chat và giọng nói được chỉnh. Đổi trong Cài đặt → Thiết bị, hoặc dùng thẻ của nó.` }[l]),
  outside: (l: Lang, p: string, lo: string, hi: string) => ({ en: `Chat and voice can set ${p} between ${lo} and ${hi}. Change that range in Settings → Devices, or use its card.`, yue: `Chat 同語音只可以將${p}調到${lo}至${hi}之間。可以喺「設定 → 裝置」改範圍，或者用佢張卡。`, zh: `聊天和语音只能把${p}调到${lo}到${hi}之间。可以在“设置 → 设备”里改范围，或用它的卡片。`, vi: `Chat và giọng nói chỉ chỉnh được ${p} trong khoảng ${lo} đến ${hi}. Đổi khoảng này trong Cài đặt → Thiết bị, hoặc dùng thẻ của nó.` }[l]),
  offline: (l: Lang, p: string) => ({ en: `${cap(p)} isn’t connected right now.`, yue: `${p}嘅恆溫器而家未連線。`, zh: `${p}的温控器现在没有连接。`, vi: `Máy điều nhiệt ${p} hiện không kết nối.` }[l]),
  cant: (l: Lang, p: string) => ({ en: `${cap(p)} can’t be set from here: use its card.`, yue: `${p}唔可以喺度調，請用佢張卡。`, zh: `${p}不能在这里调，请用它的卡片。`, vi: `Không chỉnh được ${p} từ đây: hãy dùng thẻ của nó.` }[l]),
  protectedOne: (l: Lang, name: string) => ({ en: `${name} is protected, so it can only be changed from its card.`, yue: `${name} 受保護，淨係可以喺佢張卡度改。`, zh: `${name} 受保护，只能在它的卡片上更改。`, vi: `${name} được bảo vệ, chỉ đổi được trên thẻ của nó.` }[l]),
  none: (l: Lang) => ({ en: 'There’s no thermostat in HomeHub.', yue: 'HomeHub 冇恆溫器。', zh: 'HomeHub 里没有温控器。', vi: 'HomeHub không có máy điều nhiệt nào.' }[l]),
  nowhere: (l: Lang, what: string, names: string[]) => ({ en: `There’s no thermostat for “${what}”. Thermostats: ${names.join(', ')}.`, yue: `「${what}」冇恆溫器。恆溫器有：${names.join('、')}。`, zh: `“${what}”没有温控器。温控器有：${names.join('、')}。`, vi: `Không có máy điều nhiệt cho “${what}”. Máy điều nhiệt: ${names.join(', ')}.` }[l]),
  which: (l: Lang, names: string[]) => ({ en: `Which thermostat? Say it with the room, such as “set the kitchen to 69”: ${names.join(', ')}.`, yue: `邊個恆溫器？講埋房間，例如「廚房調到69度」：${names.join('、')}。`, zh: `哪个温控器？说上房间，比如“厨房调到21度”：${names.join('、')}。`, vi: `Máy điều nhiệt nào? Nói kèm phòng, ví dụ “chỉnh nhiệt độ bếp 69 độ”: ${names.join(', ')}.` }[l]),
  whichAloud: (l: Lang) => ({ en: 'Which thermostat? Say it with the room, such as “set the kitchen to 69”.', yue: '邊個恆溫器？講埋房間，例如「廚房調到69度」。', zh: '哪个温控器？说上房间，比如“厨房调到21度”。', vi: 'Máy điều nhiệt nào? Nói kèm phòng, ví dụ “chỉnh nhiệt độ bếp 69 độ”.' }[l]),
  failed: (l: Lang, p: string, why: string) => ({ en: `Couldn’t set ${p}: ${why}`, yue: `調唔到${p}：${why}`, zh: `调不了${p}：${why}`, vi: `Không chỉnh được ${p}: ${why}` }[l]),
};
const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;

interface Deps {
  places: () => Place[];
  read: (id: number) => Promise<ThermostatView>;
  change: (id: number, change: { mode?: string; heat?: number; cool?: number }, source: 'chat' | 'voice') => Promise<ThermostatView>;
  resumeMode: (id: number, modes: ThermostatView['modes']) => ThermostatView['mode'];
  isProtected: (id: number) => boolean;
}

const thermostat = () => import('../thermostat/thermostat');
const realDeps: Deps = {
  places: thermostatPlaces,
  read: async (id) => (await thermostat()).getThermostat(id),
  change: async (id, c, source) => (await thermostat()).changeThermostat(id, c, source),
  resumeMode: (id, modes) => {
    const r = getDb().prepare('SELECT last_mode FROM thermostats WHERE device_id = ?').get(id) as { last_mode: string | null } | undefined;
    const last = r?.last_mode as ThermostatView['modes'][number] | null | undefined;
    if (last && modes.includes(last) && last !== 'off') return last;
    return modes.includes('heat') ? 'heat' : modes.includes('cool') ? 'cool' : modes.includes('auto') ? 'auto' : 'off';
  },
  isProtected: (id) => {
    const d = getDb().prepare('SELECT id, alias, is_protected, driver_type FROM devices WHERE id = ?').get(id) as { id: number; alias: string; is_protected: number; driver_type: string } | undefined;
    return !!d && isProtectedDevice(d);
  },
};
let deps = realDeps;
/** How long a change may take before it's answered as on its way. */
let slowMs = 6_000;
export function setThermostatSlowMsForTests(ms: number): void { slowMs = ms; }
export function setThermostatCommandDepsForTests(d: Partial<Deps> | null): void { deps = d ? { ...realDeps, ...d } : realDeps; }

export interface TempAnswer { response: string; actions: ActionTaken[]; lang: Lang }

const round1 = (x: number) => Math.round(x * 100) / 100;

/** One thermostat, changed as asked; what to say. */
async function setOne(id: number, ask: TempAsk, lang: Lang, source: 'chat' | 'voice'): Promise<{ say: string; action: ActionTaken }> {
  const v = await deps.read(id);
  const p = nameIn(lang, v);
  const act = (result: Record<string, unknown>, args: Record<string, unknown> = {}): ActionTaken => ({ tool: 'set_thermostat', args: { id, alias: v.alias, ...args }, result });
  if (deps.isProtected(id)) return { say: SAY.protectedOne(lang, v.alias), action: act({ error: 'protected' }) };
  if (!v.online) return { say: SAY.offline(lang, p), action: act({ error: 'offline' }) };

  let mode = v.mode;
  const turnOn = mode === 'off';
  if (turnOn) mode = deps.resumeMode(id, v.modes);
  if (mode !== 'heat' && mode !== 'cool' && mode !== 'auto') return { say: SAY.cant(lang, p), action: act({ error: `mode ${v.mode}` }) };
  const { low, high } = v.allowed;
  const unit = v.unit;
  const show = (c: number) => deg(c, unit);
  const change: { mode?: string; heat?: number; cool?: number } = turnOn ? { mode } : {};

  if (ask.kind === 'set') {
    const said = unitFor(ask.value, ask.unit, unit);
    const target = toC(ask.value, said);
    if (target < low - 0.3 || target > high + 0.3) return { say: SAY.outside(lang, p, show(low), show(high)), action: act({ error: 'outside the allowed range' }, { value: ask.value, unit: said }) };
    const c = round1(Math.min(high, Math.max(low, target)));
    // In auto, the target nearer the number moves: "heat" or "AC" said picks one.
    const side = mode === 'auto' ? (ask.side ?? (v.cool !== null && c >= v.cool ? 'cool' : 'heat')) : mode;
    change[side] = c;
    if (mode === 'auto' && v.heat !== null && v.cool !== null) {
      // The other target keeps its distance, and stays inside the range too: changeThermostat would push
      // it past the edge (set heat to 82 °F, and cooling went to 84.7).
      const db = v.deadband;
      let h = side === 'heat' ? c : v.heat, k = side === 'cool' ? c : v.cool;
      if (k - h < db) { if (side === 'heat') k = round1(h + db); else h = round1(k - db); }
      if (h < low - 0.01 || k > high + 0.01) {
        const [lo, hi] = side === 'heat' ? [low, high - db] : [low + db, high];
        return { say: SAY.outside(lang, p, show(lo), show(hi)), action: act({ error: 'outside the allowed range' }, { value: ask.value, unit: said }) };
      }
      change.heat = h; change.cool = k;
    }
  } else {
    const said = ask.unit ?? unit;
    const by = ask.by ?? STEP[said];
    const delta = (said === 'F' ? by * 5 / 9 : by) * (ask.up ? 1 : -1);
    // Toward the edge of the range, never past it, and never the other way (a target set beyond it on the card).
    const move = (x: number | null) => x === null ? null
      : round1(delta > 0 ? Math.max(x, Math.min(high, x + delta)) : Math.min(x, Math.max(low, x + delta)));
    if (mode === 'auto' && v.heat !== null && v.cool !== null) {
      // Both move by the same, so they stay apart; as far as the nearer edge lets them.
      const room = delta > 0 ? high - Math.max(v.heat, v.cool) : low - Math.min(v.heat, v.cool);
      const d = delta > 0 ? Math.max(0, Math.min(delta, room)) : Math.min(0, Math.max(delta, room));
      if (Math.abs(d) >= 0.01) { change.heat = round1(v.heat + d); change.cool = round1(v.cool + d); }
    } else if (mode === 'auto') {
      const h = move(v.heat), c = move(v.cool);
      if (h !== null && v.heat !== null && Math.abs(h - v.heat) >= 0.01) change.heat = h;
      if (c !== null && v.cool !== null && Math.abs(c - v.cool) >= 0.01) change.cool = c;
    } else {
      const now = mode === 'heat' ? v.heat : v.cool;
      const next = move(now);
      if (next !== null && now !== null && Math.abs(next - now) >= 0.01) change[mode] = next;
    }
    if (change.heat === undefined && change.cool === undefined) {
      const at = mode === 'cool' ? v.cool : v.heat;
      return { say: at === null ? SAY.cant(lang, p) : SAY.atEdge(lang, p, show(at)), action: act({ error: 'at the edge of the allowed range' }) };
    }
  }

  try {
    // Honeywell's cloud took 36 s to take "set the kitchen to 69", and the speaker, which waits 15 s, said it
    // couldn't reach HomeHub (2026-12-02). So a change still going after a few seconds is answered as on its
    // way, and finishes by itself; the card shows it when it lands.
    const sending = deps.change(id, change, source);
    const SLOW = Symbol('slow');
    let timer: NodeJS.Timeout | undefined;
    const first = await Promise.race([sending, new Promise<typeof SLOW>((ok) => { timer = setTimeout(() => ok(SLOW), slowMs); })]);
    clearTimeout(timer);
    if (first === SLOW) {
      sending.then(
        () => logger.info({ id, alias: v.alias, by: source, ...change }, 'Thermostat set by Chat or voice, slowly'),
        (err) => logger.warn({ id, alias: v.alias, reason: (err as Error).message }, 'Thermostat not set, after answering that it was being set'),
      );
      const h = change.heat ?? v.heat, c = change.cool ?? v.cool;
      const say = mode === 'auto' && h !== null && c !== null ? SAY.autoSoon(lang, p, show(h), show(c))
        : mode === 'cool' && c !== null ? SAY.coolSoon(lang, p, show(c)) : SAY.heatSoon(lang, p, show(h ?? 0));
      return { say: say + (turnOn ? SAY.turnedOn(lang) : '') + SAY.slow(lang), action: act({ success: true, pending: true, mode, heat: h, cool: c, unit }, { ...change }) };
    }
    const after = first;
    const h = after.heat ?? change.heat ?? v.heat, c = after.cool ?? change.cool ?? v.cool;
    const say = mode === 'auto' && h !== null && c !== null ? SAY.auto(lang, p, show(h), show(c))
      : mode === 'cool' && c !== null ? SAY.cool(lang, p, show(c)) : SAY.heat(lang, p, show(h ?? 0));
    logger.info({ id, alias: v.alias, by: source, ...change }, 'Thermostat set by Chat or voice');
    return { say: say + (turnOn ? SAY.turnedOn(lang) : ''), action: act({ success: true, mode, heat: h, cool: c, unit }, { ...change }) };
  } catch (err) {
    const why = (err as Error).message;
    logger.warn({ id, reason: why }, 'Thermostat not set');
    return { say: SAY.failed(lang, p, why), action: act({ error: why }) };
  }
}

/**
 * The command, done, or null when the message isn't one. `who` as in Chat ("user:3", "voice"); `heardAs`,
 * the language a speaker heard it in, which tells Cantonese from Mandarin. The
 * answer's temperatures are written "69°F": Chat writes them in its language (writtenDegrees), and a
 * speaker says them (spokenAnswer).
 */
export async function runThermostatCommand(text: string, who: string, heardAs?: string | null): Promise<TempAnswer | null> {
  const places = deps.places();
  const cmd = readTemperatureCommand(text, places, heardAs);
  if (!cmd) return null;
  const { lang } = cmd;
  const names = places.map((p) => p.alias);
  if (!places.length) return { response: SAY.none(lang), actions: [], lang };
  if (cmd.nowhere) return { response: SAY.nowhere(lang, cmd.nowhere, names), actions: [], lang };
  let ids = cmd.ids;
  if (!ids.length) {
    if (places.length !== 1) return { response: who === 'voice' && lang !== 'en' ? SAY.whichAloud(lang) : SAY.which(lang, names), actions: [], lang };
    ids = [places[0].id];
  }
  const source = who === 'voice' ? 'voice' : 'chat';
  const done = [];
  for (const id of ids) done.push(await setOne(id, cmd.ask, lang, source));
  return { response: done.map((d) => d.say).join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: done.map((d) => d.action), lang };
}

/** The thermostats a tool call names: by name, room or place word. An error to pass back when none fits. */
function toolTargets(args: Record<string, unknown>, places: Place[]): { ids: number[] } | { error: string } {
  if (!places.length) return { error: 'This home has no thermostats in HomeHub.' };
  const name = String(args.name ?? '').trim();
  const list = places.map((p) => `${p.alias} (${p.room ?? 'no room'})`).join(', ');
  if (!name) return places.length === 1 ? { ids: [places[0].id] } : { error: `Ask which thermostat. Thermostats: ${list}.` };
  const lower = name.toLowerCase();
  const exact = places.filter((p) => p.alias.toLowerCase() === lower || (p.room ?? '').toLowerCase() === lower);
  const ids = exact.length ? exact.map((p) => p.id)
    : hasChinese(name) ? placesSaid(name, places, 'zh').ids : placesSaid(lower.replace(/\bthermostats?\b/g, '').trim(), places, 'en').ids;
  return ids.length ? { ids } : { error: `No thermostat is called or in “${name}”. Thermostats: ${list}.` };
}

function toolAsk(args: Record<string, unknown>): Extract<TempAsk, { kind: 'set' }> | { error: string } {
  const value = Number(args.temperature);
  if (args.temperature === undefined || args.temperature === null || !Number.isFinite(value)) return { error: 'temperature must be a number.' };
  return { kind: 'set', value, unit: args.unit === 'F' || args.unit === 'C' ? args.unit : null, side: args.target === 'heat' || args.target === 'cool' ? args.target : null };
}

/** The thermostats set as asked, each said back. */
export async function setThermostats(ids: number[], ask: TempAsk, lang: Lang, source: 'chat' | 'voice'): Promise<TempAnswer & { ok: boolean }> {
  const done = [];
  for (const id of ids) done.push(await setOne(id, ask, lang, source));
  const ok = done.every((d) => (d.action.result as { success?: boolean }).success === true);
  return { response: done.map((d) => d.say).join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: done.map((d) => d.action), lang, ok };
}

/**
 * For the chat model on this HomeHub (the set_thermostat tool): sets it, inside the same limits as the
 * rules, as its set_power_state switches. Claude asks first instead (thermostatToolQuestion).
 */
export async function setThermostatByTool(args: Record<string, unknown>, who: string): Promise<Record<string, unknown>> {
  const targets = toolTargets(args, deps.places());
  if ('error' in targets) return targets;
  const ask = toolAsk(args);
  if ('error' in ask) return ask;
  const r = await setThermostats(targets.ids, ask, 'en', who === 'voice' ? 'voice' : 'chat');
  return r.ok ? { success: true, note: r.response } : { error: r.response };
}

/**
 * For Claude (the set_thermostat tool): what to ask, "Should I set Kitchen Thermostat to 69 degrees?",
 * or why it can't be done, checked before asking: a protected or offline thermostat, or a temperature
 * outside its allowed range. Nothing changes until the yes (confirm.ts).
 */
export async function thermostatToolQuestion(args: Record<string, unknown>, text: string, lang: Lang)
  : Promise<{ proposal: import('./confirm').Proposal } | { error: string }> {
  const targets = toolTargets(args, deps.places());
  if ('error' in targets) return targets;
  const ask = toolAsk(args);
  if ('error' in ask) return ask;
  const views = await Promise.all(targets.ids.map((id) => deps.read(id)));
  for (const v of views) {
    if (deps.isProtected(v.id)) return { error: SAY.protectedOne('en', v.alias) };
    if (!v.online) return { error: SAY.offline('en', v.alias) };
    const target = toC(ask.value, unitFor(ask.value, ask.unit, v.unit));
    if (target < v.allowed.low - 0.3 || target > v.allowed.high + 0.3) return { error: SAY.outside('en', v.alias, deg(v.allowed.low, v.unit), deg(v.allowed.high, v.unit)) };
  }
  const aliases = views.map((v) => v.alias);
  return {
    proposal: {
      deviceIds: targets.ids, aliases, names: aliases, state: true, minutes: null, door: false, lang, phrase: null, text,
      temperature: { value: ask.value, unit: unitFor(ask.value, ask.unit, views[0].unit), side: ask.side },
    },
  };
}
