/**
 * "What's the temperature in the kitchen?", "how warm is it upstairs?", "主人房幾度？", "nhiệt độ trong bếp?":
 * the temperature inside, from the thermostats, by room. Said without a room but with "inside" or "in the
 * house", every thermostat. Asked before the weather, which "what's the temperature" alone still gets.
 *
 * A thermostat is found by its name and its room ("M. Bedroom Thermostat" in Master bedroom), with the
 * words people use for them: "master bedroom", "the bedroom"; "2nd floor", "upstairs", 樓上, trên lầu.
 */
import { degrees } from './questions';
import { writtenDegrees } from './spoken';
import { cleanUp } from './commands';
import { fold, hasChinese } from './native-commands';
import { questionLang, type QuestionLang } from './native-questions';
import type { ActionTaken } from './nlp.service';
import type { ThermostatView } from '../thermostat/thermostat';
import { getDb } from '../db';

export type IndoorLang = QuestionLang | 'en';

export interface Place { id: number; alias: string; room: string | null }

interface Heard { lang: IndoorLang; ids: number[]; all: boolean }

// A place, as said in English, and in Cantonese, Mandarin and Vietnamese (accents folded). The first
// of each is the one an answer uses.
interface Word { en: string[]; yue: string[]; zh: string[]; vi: string[] }
const WORDS: Word[] = [
  { en: ['kitchen'], yue: ['廚房'], zh: ['厨房'], vi: ['bep', 'nha bep'] },
  { en: ['master bedroom', 'main bedroom', 'master room', 'master'], yue: ['主人房'], zh: ['主卧', '主卧室', '主人房'], vi: ['phong ngu lon', 'phong ngu chinh', 'phong chinh'] },
  { en: ['bedroom'], yue: ['睡房'], zh: ['卧室'], vi: ['phong ngu'] },
  { en: ['upstairs', '2nd floor', 'second floor', 'upper floor', 'top floor'], yue: ['樓上', '二樓'], zh: ['楼上', '二楼'], vi: ['tren lau', 'lau tren', 'tang hai', 'lau hai', 'tang tren'] },
  { en: ['downstairs', '1st floor', 'first floor', 'main floor', 'ground floor'], yue: ['樓下', '地下'], zh: ['楼下', '一楼'], vi: ['duoi lau', 'tang duoi', 'tang mot', 'tang tret'] },
  { en: ['living room', 'lounge', 'family room'], yue: ['客廳'], zh: ['客厅'], vi: ['phong khach'] },
  { en: ['dining room'], yue: ['飯廳'], zh: ['餐厅'], vi: ['phong an'] },
  { en: ['hallway', 'hall'], yue: ['走廊'], zh: ['走廊'], vi: ['hanh lang'] },
  { en: ['basement'], yue: ['地庫'], zh: ['地下室'], vi: ['tang ham'] },
  { en: ['office', 'study'], yue: ['書房'], zh: ['书房'], vi: ['phong lam viec'] },
  { en: ['guest room', 'guest bedroom'], yue: ['客房'], zh: ['客房'], vi: ['phong khach ngu'] },
];

const lower = (s: string) => s.toLowerCase().replace(/[’]/g, "'");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A place's words said as words: "hall" in "hallway temperature" isn't the hall. */
const says = (said: string, words: string[]) => words.some((w) => new RegExp(`\\b${escape(w)}\\b`).test(said));
/** "M. Bedroom Thermostat" → "master bedroom"; "2nd Floor Thermostat" → "2nd floor". */
const placeName = (s: string) => lower(s).replace(/\bthermostats?\b/g, '').replace(/\bm\.\s*/g, 'master ').replace(/\s+/g, ' ').trim();

/** The words a thermostat answers to: its name and room, and the words for those places. */
function wordsFor(p: Place): { en: string[]; word: Word | null; words: Word[] } {
  const names = [placeName(p.alias), ...(p.room ? [placeName(p.room)] : [])].filter(Boolean);
  const words = WORDS.filter((w) => names.some((n) => says(n, w.en)));
  // The most specific first: "master bedroom" before "bedroom".
  words.sort((a, b) => b.en[0].length - a.en[0].length);
  return { en: [...new Set([...names, ...words.flatMap((w) => w.en)])], word: words[0] ?? null, words };
}

const EN_TEMP = /\b(?:temperature|temp|degrees|thermostats?|how\s+(?:hot|cold|warm|chilly|cool)|(?:hot|cold|warm|chilly)\s+(?:is\s+it|in)|is\s+it\s+(?:hot|cold|warm|chilly))\b/;
const EN_START = /^(?:what|whats|how|hows|is|tell|give|check|the|current|temperature|temp)\b/;
const EN_INSIDE = /\b(?:inside|indoors?|in\s+(?:the|my|our)\s+(?:house|home)|in\s+here|at\s+home|in\s+the\s+rooms|each\s+room|every\s+room|all\s+(?:the\s+)?rooms)\b/;
const EN_NOT = /\b(?:set(?!\s+(?:to|at)$)|turn|switch|change|raise|lower|increase|decrease|make|put|bump|heat\s+(?:it|the)|cool\s+(?:it|the)|outside|outdoors?|weather|forecast|tomorrow|tonight)\b/;

const ZH_TEMP = /幾度|几度|幾多度|几多度|多少度|溫度|温度|幾熱|几热|幾凍|幾冷|几冷|熱唔熱|凍唔凍|冷唔冷|热不热|冷不冷|熱不熱/;
const ZH_INSIDE = /屋企|屋入面|屋內|屋里|屋裡|室內|室内|家裡|家里|家中|入面|裡面|里面|每間房|每个房间|各房間|各个房间/;
const ZH_NOT = /室外|出面|外面|戶外|户外|天氣|天气|聽日|明天|明日|調|调|設|设|較|校|開|开|熄|關|关/;

const VI_TEMP = /\b(?:nhiet do|bao nhieu do|may do|nong khong|lanh khong|co nong|co lanh)\b/;
const VI_INSIDE = /\b(?:trong nha|o nha|cac phong|moi phong|trong phong)\b/;
const VI_NOT = /\b(?:ngoai troi|ben ngoai|thoi tiet|ngay mai|chinh|dat|bat|tat|tang|giam)\b/;

// Words only Cantonese uses: speech recognition writes Cantonese in simplified characters too (而家屋企几多度),
// so 几 or 内 alone doesn't make it Mandarin.
export const CANTONESE = /而家|宜家|屋企|幾多|几多|嘅|係|系咪|唔|冇|咩|呀|啲|喺|入面|樓上|楼上|主人房|睡房|廚房/;

/**
 * Which thermostats a message asks the temperature of, or null when it isn't asking that. `heardAs`:
 * the language the speaker heard it in, which decides between Cantonese and Mandarin.
 */
export function readIndoorQuestion(text: string, places: Place[], heardAs?: string | null): Heard | null {
  if (!places.length || !text.trim()) return null;
  const known = places.map((p) => ({ p, ...wordsFor(p) }));

  if (hasChinese(text)) {
    const t = fold(text);
    if (!ZH_TEMP.test(text) || ZH_NOT.test(text)) return null;
    const lang = heardAs === 'yue' || heardAs === 'zh' ? heardAs : CANTONESE.test(text) || questionLang(text) !== 'zh' ? 'yue' : 'zh';
    const ids = known.filter((k) => k.word && [...k.word.yue, ...k.word.zh].some((w) => t.includes(fold(w)))).map((k) => k.p.id);
    // 主人房 is also a 房: only the bedroom asked about.
    if (ids.length) return { lang, ids: narrow(ids, known, (w) => [...w.yue, ...w.zh].some((x) => t.includes(fold(x)))), all: false };
    return ZH_INSIDE.test(text) ? { lang, ids: places.map((p) => p.id), all: true } : null;
  }

  const v = fold(text).toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (VI_TEMP.test(v)) {
    if (VI_NOT.test(v)) return null;
    const ids = known.filter((k) => k.word && says(v, k.word.vi)).map((k) => k.p.id);
    if (ids.length) return { lang: 'vi', ids: narrow(ids, known, (w) => says(v, w.vi)), all: false };
    return VI_INSIDE.test(v) ? { lang: 'vi', ids: places.map((p) => p.id), all: true } : null;
  }

  const said = lower(cleanUp(text)).replace(/\?+$/, '').trim();
  if (!EN_TEMP.test(said) || EN_NOT.test(said)) return null;
  // "Kitchen temperature?", "master bedroom thermostat": a place first is a question too.
  const ids = known.filter((k) => says(said, k.en)).map((k) => k.p.id);
  if (!EN_START.test(said.replace(/'/g, '')) && !(ids.length && /^(?:the\s+)?[a-z0-9' .]+\s+(?:temperature|temp|thermostat)$/.test(said))) return null;
  if (ids.length) return { lang: 'en', ids: narrow(ids, known, (w) => says(said, w.en)), all: false };
  return EN_INSIDE.test(said) ? { lang: 'en', ids: places.map((p) => p.id), all: true } : null;
}

/**
 * The thermostats a place in a command names ("the kitchen", 主人房, "phòng ngủ", "upstairs"), and what's
 * left of the words once the places are taken out, so a caller can tell "kitchen" from "kitchen lights".
 * `said`: in English lower case, in Chinese as written, in Vietnamese folded (no accents) and lower case.
 */
export function placesSaid(said: string, places: Place[], lang: 'en' | 'zh' | 'vi'): { ids: number[]; rest: string } {
  const known = places.map((p) => ({ p, ...wordsFor(p) }));
  if (lang === 'zh') {
    const t = fold(said);
    const wordsOf = (k: typeof known[number]) => [...k.words.flatMap((w) => [...w.yue, ...w.zh]), ...k.en.filter((n) => hasChinese(n))].map(fold);
    const ids = known.filter((k) => wordsOf(k).some((w) => t.includes(w))).map((k) => k.p.id);
    const all = [...new Set(known.flatMap(wordsOf))].sort((a, b) => b.length - a.length);
    let rest = t;
    for (const w of all) rest = rest.split(w).join(' ');
    return { ids: ids.length ? narrow(ids, known, (w) => [...w.yue, ...w.zh].some((x) => t.includes(fold(x)))) : [], rest: rest.replace(/\s+/g, ' ').trim() };
  }
  const wordsOf = (k: typeof known[number]) => lang === 'vi' ? k.words.flatMap((w) => w.vi) : k.en;
  const ids = known.filter((k) => says(said, wordsOf(k))).map((k) => k.p.id);
  const all = [...new Set(known.flatMap(wordsOf))].sort((a, b) => b.length - a.length);
  let rest = said;
  for (const w of all) rest = rest.replace(new RegExp(`\\b${escape(w)}\\b`, 'g'), ' ');
  const top = ids.length ? narrow(ids, known, (w) => says(said, lang === 'vi' ? w.vi : w.en)) : [];
  return { ids: top, rest: rest.replace(/\s+/g, ' ').trim() };
}

/**
 * When a more specific place was said, only the thermostats it names: "master bedroom" matches a
 * bedroom thermostat and the master bedroom's, but means the master bedroom's.
 */
function narrow(ids: number[], known: { p: Place; word: Word | null }[], said: (w: Word) => boolean): number[] {
  const hits = known.filter((k) => ids.includes(k.p.id));
  const specific = hits.filter((k) => k.word && said(k.word));
  const best = Math.max(0, ...specific.map((k) => k.word!.en[0].length));
  const top = specific.filter((k) => k.word!.en[0].length === best).map((k) => k.p.id);
  return top.length ? top : ids;
}

// ── Saying it ───────────────────────────────────────────────────

export const deg = (c: number, unit: 'F' | 'C') => degrees(unit === 'F' ? Math.round(c * 9 / 5 + 32) : Math.round(c), unit);

/** The place's name in the language asked: 廚房, bếp; in English, the thermostat's own name less "Thermostat". */
export function nameIn(lang: IndoorLang, v: Place): string {
  const word = wordsFor(v).word;
  const VI: Record<string, string> = { bep: 'bếp', 'nha bep': 'nhà bếp', 'phong ngu lon': 'phòng ngủ lớn', 'phong ngu': 'phòng ngủ', 'tren lau': 'trên lầu',
    'duoi lau': 'dưới lầu', 'phong khach': 'phòng khách', 'phong an': 'phòng ăn', 'hanh lang': 'hành lang', 'tang ham': 'tầng hầm', 'phong lam viec': 'phòng làm việc', 'phong khach ngu': 'phòng khách ngủ' };
  if (lang === 'yue' && word) return word.yue[0];
  if (lang === 'zh' && word) return word.zh[0];
  if (lang === 'vi' && word) return VI[word.vi[0]] ?? word.vi[0];
  return placeName(v.alias) || placeName(v.room ?? '') || v.alias;
}

const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;

const SET: Record<IndoorLang, { heat: string; cool: string; auto: string; off: string; offline: string; unknown: string }> = {
  en: { heat: 'The heat is set to {h}.', cool: 'The air conditioning is set to {c}.', auto: 'It’s set to keep it between {h} and {c}.', off: 'The thermostat is off.', offline: ' (its last reading: the thermostat is offline)', unknown: 'The {p} thermostat isn’t reporting a temperature right now.' },
  yue: { heat: '暖氣設定咗{h}。', cool: '冷氣設定咗{c}。', auto: '設定咗保持喺{h}至{c}之間。', off: '恆溫器關咗。', offline: '（恆溫器離線，呢個係最後讀數）', unknown: '{p}嘅恆溫器而家冇報溫度。' },
  zh: { heat: '暖气设定在{h}。', cool: '冷气设定在{c}。', auto: '设定保持在{h}到{c}之间。', off: '温控器关着。', offline: '（温控器离线，这是最后的读数）', unknown: '{p}的温控器现在没有报告温度。' },
  vi: { heat: 'Máy sưởi đặt ở {h}.', cool: 'Máy lạnh đặt ở {c}.', auto: 'Đặt giữ trong khoảng {h} đến {c}.', off: 'Máy điều nhiệt đang tắt.', offline: ' (máy điều nhiệt mất kết nối, đây là lần đo cuối)', unknown: 'Máy điều nhiệt ở {p} bây giờ không báo nhiệt độ.' },
};

function setting(lang: IndoorLang, v: ThermostatView): string {
  const s = SET[lang];
  const h = v.heat != null ? deg(v.heat, v.unit) : null;
  const c = v.cool != null ? deg(v.cool, v.unit) : null;
  if (v.mode === 'off') return s.off;
  if (v.mode === 'heat' && h) return s.heat.replace('{h}', h);
  if (v.mode === 'cool' && c) return s.cool.replace('{c}', c);
  if (v.mode === 'auto' && h && c) return s.auto.replace('{h}', h).replace('{c}', c);
  return '';
}

/** One thermostat: "It's 70°F in the kitchen. The heat is set to 68°F." */
function one(lang: IndoorLang, v: ThermostatView): string {
  const p = nameIn(lang, v);
  if (v.temperature == null) return SET[lang].unknown.replace('{p}', p);
  const t = deg(v.temperature, v.unit);
  const off = v.online ? '' : SET[lang].offline;
  const set = setting(lang, v);
  const where = /^(?:upstairs|downstairs)$/.test(p) ? p : /\bfloor$/.test(p) ? `on the ${p}` : `in the ${p}`;
  const now = lang === 'en' ? `It’s ${t} ${where}${off}.`
    : lang === 'yue' ? `${p}而家${t}${off}。`
    : lang === 'zh' ? `${p}现在${t}${off}。`
    : `${p[0].toUpperCase()}${p.slice(1)} bây giờ ${t}${off}.`;
  return set ? `${now} ${set}`.replace(/。 /g, '。') : now;
}

/** Several: "Inside now: kitchen 70°F, master bedroom 68°F and 2nd floor 69°F." */
function several(lang: IndoorLang, views: ThermostatView[]): string {
  const known = views.filter((v) => v.temperature != null);
  if (!known.length) return lang === 'en' ? 'The thermostats aren’t reporting temperatures right now.'
    : lang === 'yue' ? '恆溫器而家冇報溫度。' : lang === 'zh' ? '温控器现在没有报告温度。' : 'Các máy điều nhiệt bây giờ không báo nhiệt độ.';
  const parts = known.map((v, i) => `${lang === 'en' && i === 0 ? cap(nameIn(lang, v)) : nameIn(lang, v)}${lang === 'yue' || lang === 'zh' ? '' : ' '}${deg(v.temperature!, v.unit)}`);
  if (lang === 'yue') return `屋企而家：${parts.join('，')}。`;
  if (lang === 'zh') return `家里现在：${parts.join('，')}。`;
  if (lang === 'vi') return `Trong nhà bây giờ: ${parts.join(', ')}.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Inside now: ${list}.`;
}

export function indoorReply(lang: IndoorLang, views: ThermostatView[], all: boolean): string {
  return views.length === 1 && !all ? one(lang, views[0]) : several(lang, views);
}

export type IndoorAnswer = { response: string; actions: ActionTaken[]; said?: { lang: QuestionLang } };

/**
 * The answer, or null when the message isn't asking the temperature inside. `read` gives the
 * thermostats as they are now (listThermostats); loaded only when the words fit, so other
 * messages don't wait on it. heardAs: the language a speaker heard it in.
 */
export async function answerIndoorQuestion(
  text: string,
  places: () => Place[] = thermostatPlaces,
  read: () => Promise<ThermostatView[]> = async () => (await import('../thermostat/thermostat')).listThermostats(),
  heardAs?: string | null,
): Promise<IndoorAnswer | null> {
  const heard = readIndoorQuestion(text, places(), heardAs);
  if (!heard) return null;
  const views = (await read()).filter((v) => heard.ids.includes(v.id));
  if (!views.length) return null;
  const response = writtenDegrees(indoorReply(heard.lang, views, heard.all), heard.lang);
  const actions: ActionTaken[] = [{
    tool: 'get_indoor_temperature', args: { ids: heard.ids },
    result: views.map((v) => ({ id: v.id, alias: v.alias, room: v.room, temperature: v.temperature, heat: v.heat, cool: v.cool, mode: v.mode, unit: v.unit, online: v.online })),
  }];
  return { response, actions, ...(heard.lang !== 'en' ? { said: { lang: heard.lang } } : {}) };
}

export function thermostatPlaces(): Place[] {
  return (getDb().prepare("SELECT id, alias, room, driver_config FROM devices WHERE driver_type IN ('matter', 'honeywell')").all() as (Place & { driver_config: string | null })[])
    .filter((r) => { try { return JSON.parse(r.driver_config ?? '{}')?.kind === 'thermostat'; } catch { return false; } })
    .map(({ id, alias, room }) => ({ id, alias, room }));
}
