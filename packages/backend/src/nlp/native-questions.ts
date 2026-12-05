/**
 * The time, the date and the weather, typed in Chat in Cantonese, Mandarin or Vietnamese:
 * "幾點", "今日天氣點", "聽日會唔會落雨", "现在几点", "Mấy giờ rồi?", "Thời tiết hôm nay thế nào?".
 *
 * Answered by HomeHub's own rules from the clock and Open-Meteo, in the language typed, the way the
 * voice bridge already answers them spoken (voice-bridge/homehub_voice/questions.py). Without this,
 * the chat model answered them, and a small one makes the weather up.
 */
import { chineseLang, detectLang } from '../language/lang';
import type { Weather } from '../home/weather';
import { answerClock, answerWeather, chanceText, clothing, conditionText, degrees, wearReply, type Wear, type WeatherAsked } from './questions';
import { fold, hasChinese, parseChinese, parseVietnamese } from './native-commands';
import { writtenDegrees } from './spoken';
import type { ActionTaken } from './nlp.service';
import { say } from '../messages/say';
import type { MessageId } from '../messages/catalog';

type Handled = { response: string; actions: ActionTaken[] };
export type QuestionLang = 'yue' | 'zh' | 'vi';
export type Asked = 'time' | 'date' | WeatherAsked;

// ── Which question ──────────────────────────────────────────────

const ZH_TIME = /幾點|几点|幾多點|几多点|咩時間|乜嘢時間|什麼時間|什么时间|甚麼時間/;
const ZH_DATE = /幾號|几号|星期幾|星期几|禮拜幾|礼拜几|幾月幾|几月几|咩日子|什麼日子|什么日子|日期/;
const ZH_WEATHER = /天氣|天气|幾度|几度|幾多度|几多度|多少度|溫度|温度|氣溫|气温|熱唔熱|凍唔凍|冷唔冷|熱不熱|热不热|冷不冷|幾熱|几热|幾凍|幾冷|几冷|落雪|下雪/;
const ZH_RAIN = /落雨|下雨|帶遮|帶傘|带伞/;
const ZH_TOMORROW = /聽日|听日|明天|明日/;
// "著咩衫", "我應該着啲咩", "使唔使著褸", "穿什么", "要不要穿外套". 褸 is a coat; 樓 (floor) is another character.
const ZH_WEAR = /[著着](?:啲|D|些)?(?:咩|乜|什麼|什么|啥)|[著着](?:幾多|几多|多啲|多D|褸)|[穿帶带]褸|外套|穿(?:咩|乜|什麼|什么|甚麼|啥|多少|幾件|几件|幾多|几多)|咩衫|乜嘢衫|衣服|羽絨|羽绒/;
// Written only in Mandarin, or in simplified characters, beyond those the commands know (language/lang.ts).

const VI_TIME = ['may gio'];
const VI_DATE = ['thu may', 'ngay may', 'ngay bao nhieu', 'mung may', 'hom nay la ngay'];
const VI_WEATHER = ['thoi tiet', 'nhiet do', 'bao nhieu do', 'may do', 'nong khong', 'lanh khong', 'troi nong', 'troi lanh'];
const VI_TOMORROW = ['ngay mai'];
const VI_WEAR = ['mac gi', 'mac ao', 'nen mac', 'mac the nao', 'mac sao', 'ao khoac', 'ao am'];

function kindOf(time: boolean, date: boolean, weather: boolean, rain: boolean, tomorrow: boolean, wear = false): Asked | null {
  if (wear) return tomorrow ? 'wear-tomorrow' : 'wear-today';
  // "聽日幾點落雨" asks about rain, not the clock: the weather first.
  if (rain && !weather) return tomorrow ? 'rain-tomorrow' : 'rain-today';
  if (weather || rain) return tomorrow ? 'tomorrow' : 'today';
  if (time) return 'time';
  if (date) return 'date';
  return null;
}

/** The question and its language, or null. A command ("開廳燈", "bật đèn") is never one. */
export function nativeQuestion(text: string): { lang: QuestionLang; asked: Asked } | null {
  if (hasChinese(text)) {
    // "着乜嘢衫" reads like 着 (switch on) a device: clothes come first.
    const wear = ZH_WEAR.test(text);
    if (!wear && parseChinese(text)) return null;
    const asked = kindOf(ZH_TIME.test(text), ZH_DATE.test(text), ZH_WEATHER.test(text), ZH_RAIN.test(text), ZH_TOMORROW.test(text), wear);
    return asked ? { lang: chineseLang(text), asked } : null;
  }
  if (parseVietnamese(text)) return null;
  const p = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const has = (phrases: string[]) => phrases.some((x) => p.includes(` ${x} `));
  // "mưa" (rain) only with its accent: "mua" is "buy".
  const rain = /(?:^|[^\p{L}])mưa(?:$|[^\p{L}])/u.test(text.toLowerCase());
  const asked = kindOf(has(VI_TIME), has(VI_DATE), has(VI_WEATHER), rain, has(VI_TOMORROW), has(VI_WEAR));
  return asked ? { lang: 'vi', asked } : null;
}


/** The language a question was typed in, for its answer: Cantonese, Mandarin, Vietnamese or English. */
export function questionLang(text: string): QuestionLang | 'en' {
  // One rule everywhere (language/lang.ts): a Cantonese word beats simplified characters, so 而家几点钟,
  // which speech recognition writes in simplified characters, is answered in Cantonese (2026-12-05).
  return detectLang(text);
}

// ── Saying it ───────────────────────────────────────────────────

const WEEKDAYS = ['date.weekday.sun', 'date.weekday.mon', 'date.weekday.tue', 'date.weekday.wed', 'date.weekday.thu', 'date.weekday.fri', 'date.weekday.sat'] as const;
const raining = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

/** The part of the day beside the clock: each language divides the day its own way. */
function periodOf(lang: QuestionLang, hour: number): Extract<MessageId, `time.period.${string}`> {
  if (lang === 'vi') {
    return hour === 0 || hour >= 22 ? 'time.period.night' : hour < 11 ? 'time.period.morning' : hour < 13 ? 'time.period.noon'
      : hour < 18 ? 'time.period.afternoon' : 'time.period.evening';
  }
  return hour < 6 ? 'time.period.early' : hour < 12 ? 'time.period.morning' : hour < 13 ? 'time.period.noon'
    : hour < 18 ? 'time.period.afternoon' : 'time.period.evening';
}

export function clockText(lang: QuestionLang, hour: number, minute: number): string {
  const h = hour % 12 || 12;
  const period = say(periodOf(lang, hour), lang);
  if (!minute) return say('time.clock.on_the_hour', lang, { hour: h, period });
  if (minute === 30) return say('time.clock.half', lang, { hour: h, minute, period });
  return say('time.clock.minutes', lang, { hour: h, minute, mm: String(minute).padStart(2, '0'), period });
}

export function dateText(lang: QuestionLang, c: { weekday: number; day: number; month: number }): string {
  return say('date.today', lang, { weekday: say(WEEKDAYS[c.weekday], lang), month: c.month, day: c.day });
}

/** What to wear, in the language asked. */
export function wearText(lang: QuestionLang, wear: Wear, unit: 'F' | 'C'): string {
  return wearReply(wear, unit, lang);
}

/** The weather in the language asked, with the home's unit written as that language does: 華氏35度, 35 độ F. */
export function weatherText(lang: QuestionLang, w: Weather, asked: WeatherAsked): string {
  return writtenDegrees(weatherWords(lang, w, asked), lang);
}

function weatherWords(lang: QuestionLang, w: Weather, asked: WeatherAsked): string {
  const deg = (n: number) => degrees(n, w.unit);
  if (asked === 'wear-today' || asked === 'wear-tomorrow') return wearText(lang, clothing(w, asked === 'wear-today' ? 'today' : 'tomorrow'), w.unit);
  if (asked === 'rain-today' && raining(w.now.code)) return say('weather.raining_now', lang);
  if (asked === 'rain-today' || asked === 'rain-tomorrow') return chanceText(asked === 'rain-today' ? w.today : w.tomorrow, false, asked === 'rain-tomorrow', lang);

  const day = asked === 'tomorrow' ? w.tomorrow : w.today;
  // The chance of rain is said from 30%.
  const rain = day.rain >= 30 ? day.rain : 0;
  return asked === 'tomorrow'
    ? say('weather.tomorrow', lang, { cond: conditionText(day.code, lang), high: deg(day.high), low: deg(day.low), rain })
    // How warm it feels is said only in English.
    : say('weather.today', lang, { now: deg(w.now.temperature), feels: '', cond: conditionText(w.now.code, lang), high: deg(day.high), low: deg(day.low), rain });
}

/** A message in each of the question languages, said when asked for. */
const inEach = (id: MessageId): Record<QuestionLang, string> => ({
  get yue() { return say(id, 'yue'); },
  get zh() { return say(id, 'zh'); },
  get vi() { return say(id, 'vi'); },
});

export const NOT_LOCATED = inEach('weather.not_located');
export const UNREACHABLE = inEach('weather.unreachable');

/** The answer in the language typed, or null when the text isn't one of these questions. */
export async function answerNativeQuestion(text: string, opts: { now?: Date; fetchImpl?: typeof fetch } = {}): Promise<Handled | null> {
  const q = nativeQuestion(text);
  if (!q) return null;
  if (q.asked === 'time' || q.asked === 'date') {
    const done = answerClock(q.asked, opts.now ?? new Date());
    const c = done.actions[0].result as { hour: number; minute: number; weekday: number; day: number; month: number };
    return { ...done, response: q.asked === 'time' ? clockText(q.lang, c.hour, c.minute) : dateText(q.lang, c) };
  }
  const done = await answerWeather(q.asked, false, opts.fetchImpl);
  const r = done.actions[0].result as Weather & { error?: string; code?: string };
  const response = r.error ? (r.code === 'NOT_LOCATED' ? NOT_LOCATED : UNREACHABLE)[q.lang] : weatherText(q.lang, r, q.asked);
  return { ...done, response };
}
