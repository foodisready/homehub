/**
 * "What time is it?", "what's the date?" and "what's the weather?", answered by
 * HomeHub's own rules: the clock needs no model, and the weather comes from
 * Open-Meteo (see home/weather.ts). Each answer also carries its numbers in
 * `actions`, so the voice bridge can say them in Vietnamese or Cantonese.
 */
import { getHomeSettings } from '../home/home-settings';
import { describeWeather, getWeather, WeatherError, type DayForecast, type Place, type Weather } from '../home/weather';
import { cleanUp } from './commands';
import { say } from '../messages/say';
import type { MessageId } from '../messages/catalog';
import type { Lang } from '../language/lang';
import type { ActionTaken } from './nlp.service';

type Handled = { response: string; actions: ActionTaken[] };

const NOW = String.raw`(?:\s+(?:now|right\s+now|at\s+the\s+moment|here))?`;
// "What time is it?", "what's the time?", "do you know what time it is?", "time?"
const TIME = new RegExp(String.raw`^(?:(?:so|ok|okay|hey)\s+)?(?:what\s+time\s+is\s+it|what(?:'?s|\s+is)\s+the\s+(?:current\s+)?time|(?:do\s+you\s+know|tell\s+me|say)\s+what\s+time\s+it\s+is|tell\s+me\s+the\s+time|(?:the\s+|current\s+)?time)${NOW}$`);
// "What's the date?", "what's today's date?", "what day is it?", "what day of the week is it?"
const DATE = new RegExp(String.raw`^(?:what(?:'?s|\s+is)\s+(?:the\s+date|today'?s\s+date|the\s+date\s+today)|what\s+(?:day|date)(?:\s+of\s+the\s+(?:week|month))?\s+is\s+(?:it|today)(?:\s+today)?|today'?s\s+date|(?:the\s+)?date)$`);

const WEATHER_WORDS = /\b(?:weather|forecast|temperature|temp|degrees|how\s+(?:hot|cold|warm|chilly)|(?:hot|cold|warm|chilly|nice)\s+(?:outside|out)|rain(?:ing|y)?|snow(?:ing|y)?|umbrella)\b/;
const QUESTION_START = /^(?:what|whats|how|hows|is|isnt|will|would|does|do|should|tell|give|any|the|weather|forecast|temperature|today|tomorrow|tonight|current|outside|it)\b/;
// Commands, and questions about devices, aren't weather questions.
const NOT_WEATHER = /\b(?:turn|switch|schedule|set|timer|lights?|lamps?|plugs?|sensor|camera)\b/;
const PRECIPITATION = /\b(?:rain(?:ing|y)?|snow(?:ing|y)?|umbrella|wet)\b/;
const OVERVIEW = /\b(?:weather|forecast|temperature|temp|degrees|hot|cold|warm|chilly)\b/;

const NOW_RAINING = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
const NOW_SNOWING = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;

/** The clock in the home's time zone. */
export function homeClock(at = new Date(), timezone = getHomeSettings().timezone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', weekday: 'short',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(String(parts.weekday));
  return {
    hour: Number(parts.hour) % 24, minute: Number(parts.minute),
    weekday, day: Number(parts.day), month: Number(parts.month), year: Number(parts.year), timezone,
  };
}

/** The time or date at home, or with `timezone`, in a city asked about. */
export function answerClock(asked: 'time' | 'date', at: Date, timezone = getHomeSettings().timezone): Handled {
  const clock = homeClock(at, timezone);
  const response = asked === 'time'
    ? say('time.now', 'en', { time: at.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' }) })
    : say('date.now', 'en', { date: at.toLocaleDateString('en-US', { timeZone: timezone, weekday: 'long', month: 'long', day: 'numeric' }) });
  return { response, actions: [{ tool: 'get_time', args: { asked }, result: { asked, ...clock } }] };
}

export type WeatherAsked = 'today' | 'tomorrow' | 'rain-today' | 'rain-tomorrow' | 'wear-today' | 'wear-tomorrow';

// "What should I wear?", "do I need a jacket?", "how should I dress tomorrow?"
const WEAR = new RegExp(String.raw`\b(?:what\s+(?:should|do|shall|can|could|would)\s+(?:i|we|you)\s+wear|what\s+(?:to|i\s+should|we\s+should)\s+wear|how\s+(?:should|do)\s+(?:i|we)\s+dress|dress\s+(?:for|warm(?:ly)?)\b|(?:do|should|will|would)\s+(?:i|we)\s+(?:need|want|wear|bring|take)\s+(?:a\s+|an\s+|my\s+|some\s+)?(?:jacket|coat|sweater|jumper|hoodie|gloves|hat|scarf|boots|layers|shorts|sweatshirt|parka)|(?:jacket|coat|sweater|shorts)\s+weather)\b`);

/** Which weather question this is, or null when it isn't one. */
export function weatherQuestion(text: string): WeatherAsked | null {
  const said = cleanUp(text).replace(/[’]/g, "'").replace(/\?+$/, '').trim();
  if (WEAR.test(said.replace(/'/g, ''))) return /\btomorrow\b/.test(said) ? 'wear-tomorrow' : 'wear-today';
  if (!WEATHER_WORDS.test(said) || !QUESTION_START.test(said.replace(/'/g, '')) || NOT_WEATHER.test(said)) return null;
  const tomorrow = /\btomorrow\b/.test(said);
  const rain = PRECIPITATION.test(said) && !OVERVIEW.test(said);
  return rain ? (tomorrow ? 'rain-tomorrow' : 'rain-today') : (tomorrow ? 'tomorrow' : 'today');
}

/** Will it rain (or snow) today or tomorrow, by the chance, in `lang`. */
export function chanceText(day: DayForecast, snow: boolean, tomorrow: boolean, lang: Lang = 'en'): string {
  const when = say(tomorrow ? 'date.day.tomorrow' : 'date.day.today', lang);
  // Below 10%, no number: "isn't likely: a 0% chance" is clumsy to hear.
  const level = day.rain >= 60 ? 'likely' : day.rain >= 30 ? 'maybe' : day.rain < 10 ? 'none' : 'unlikely';
  return say(`weather.${snow ? 'snow' : 'rain'}.${level}`, lang, { when, n: day.rain });
}

const CONDITION: Record<string, Extract<MessageId, `weather.cond.${string}`>> = {
  'clear': 'weather.cond.clear', 'mostly clear': 'weather.cond.mostly_clear', 'partly cloudy': 'weather.cond.partly_cloudy',
  'cloudy': 'weather.cond.cloudy', 'foggy': 'weather.cond.foggy', 'drizzly': 'weather.cond.drizzly', 'light rain': 'weather.cond.light_rain',
  'rain': 'weather.cond.rain', 'heavy rain': 'weather.cond.heavy_rain', 'freezing rain': 'weather.cond.freezing_rain',
  'light snow': 'weather.cond.light_snow', 'snow': 'weather.cond.snow', 'thunderstorms': 'weather.cond.thunderstorms', 'mixed': 'weather.cond.mixed',
};

/** The weather for an Open-Meteo code, in words: "partly cloudy", 間中有雲. */
export const conditionText = (code: number, lang: Lang = 'en') => say(CONDITION[describeWeather(code)] ?? 'weather.cond.mixed', lang);

/** 35°F, −2°C: as written in Chat. */
export const degrees = (n: number, unit: 'F' | 'C') => `${n < 0 ? '−' : ''}${Math.abs(n)}°${unit}`;

/** For a speaker: "35°F" read aloud as "35 degrees", as before the unit was written. */
export const spokenDegrees = (text: string) => text.replace(/(−?)(\d+)°[FC]/g, (_m, minus: string, n: string) => `${minus ? 'minus ' : ''}${n} degrees`);

export type Warmth = 'heavy' | 'warm' | 'jacket' | 'light' | 'tshirt' | 'hot';

/** What to wear, worked out from the forecast: the voice bridge says it in Cantonese, Mandarin or Vietnamese. */
export interface Wear {
  when: 'today' | 'tomorrow';
  /** The temperature dressed for, in the home's unit: feels-like now for today, the cool part of the day for tomorrow. */
  feels: number;
  high: number;
  low: number;
  warmth: Warmth;
  /** The warmer temperature later on, when it climbs enough that layers help; else null. */
  warmsTo: number | null;
  /** Take an umbrella: the chance of rain (100 while it's raining now), or null. */
  umbrella: number | null;
  raining: boolean;
  /** Snow is expected: boots. */
  snow: boolean;
}

const toF = (n: number, unit: 'F' | 'C') => (unit === 'C' ? n * 9 / 5 + 32 : n);
const SNOW_CODE = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;

/** The clothes for a temperature in °F (feels-like): a coat below 40, a jacket below 55, a T-shirt from 65. */
export function warmthFor(f: number): Warmth {
  if (f <= 25) return 'heavy';
  if (f < 40) return 'warm';
  if (f < 55) return 'jacket';
  if (f < 65) return 'light';
  if (f < 80) return 'tshirt';
  return 'hot';
}

/**
 * What to wear today or tomorrow. The thresholds are in °F and the home's unit is converted, so °C homes
 * get the same advice. Tomorrow is dressed for the cool part of the day, a third of the way from the low to
 * the high, since people dress in the morning; a climb of 15 °F (8 °C) or more adds layers.
 */
export function clothing(w: Weather, when: 'today' | 'tomorrow'): Wear {
  const day = when === 'today' ? w.today : w.tomorrow;
  const swing = w.unit === 'C' ? 8 : 15;
  const feels = when === 'today' ? w.now.feelsLike : Math.round(day.low + (day.high - day.low) / 3);
  const from = when === 'today' ? w.now.temperature : day.low;
  const raining = when === 'today' && NOW_RAINING(w.now.code) && !NOW_SNOWING(w.now.code);
  const snow = SNOW_CODE(day.code) || (when === 'today' && NOW_SNOWING(w.now.code));
  return {
    when, feels, high: day.high, low: day.low,
    warmth: warmthFor(toF(feels, w.unit)),
    warmsTo: day.high - from >= swing ? day.high : null,
    umbrella: raining ? 100 : !snow && day.rain >= 40 ? day.rain : null,
    raining,
    snow,
  };
}

/** What to wear, in `lang`: the day, the clothes, then layers, an umbrella and boots when needed. */
export function wearReply(wear: Wear, unit: 'F' | 'C', lang: Lang = 'en'): string {
  const deg = (n: number) => degrees(n, unit);
  const today = wear.when === 'today';
  const head = today
    ? say('wear.head.today', lang, { feels: deg(wear.feels), high: deg(wear.high) })
    : say('wear.head.tomorrow', lang, { low: deg(wear.low), high: deg(wear.high) });
  const layers = wear.warmsTo === null ? '' : say(today ? 'wear.layers.later' : 'wear.layers.afternoon', lang, { to: deg(wear.warmsTo) });
  const umbrella = wear.umbrella === null ? ''
    : wear.raining ? say('wear.umbrella.raining', lang) : say('wear.umbrella.chance', lang, { n: wear.umbrella });
  const boots = wear.snow ? say('wear.boots', lang) : '';
  return say('wear.answer', lang, { head, advice: say(`wear.${wear.warmth}`, lang), more: layers + umbrella + boots });
}

export function weatherReply(w: Weather, asked: WeatherAsked, snow = false): string {
  if (asked === 'wear-today' || asked === 'wear-tomorrow') return wearReply(clothing(w, asked === 'wear-today' ? 'today' : 'tomorrow'), w.unit);
  if (asked === 'rain-today') {
    if (!snow && NOW_RAINING(w.now.code)) return say('weather.raining_now', 'en');
    if (snow && NOW_SNOWING(w.now.code)) return say('weather.snowing_now', 'en');
    return chanceText(w.today, snow, false);
  }
  if (asked === 'rain-tomorrow') return chanceText(w.tomorrow, snow, true);
  const deg = (n: number) => degrees(n, w.unit);
  // The chance of rain is said from 30%.
  if (asked === 'tomorrow') {
    const t = w.tomorrow;
    return say('weather.tomorrow', 'en', { cond: conditionText(t.code), high: deg(t.high), low: deg(t.low), rain: t.rain >= 30 ? t.rain : 0 });
  }
  const t = w.today;
  const feels = Math.abs(w.now.feelsLike - w.now.temperature) >= 5 ? deg(w.now.feelsLike) : '';
  return say('weather.today', 'en', {
    now: deg(w.now.temperature), feels, cond: conditionText(w.now.code), high: deg(t.high), low: deg(t.low), rain: t.rain >= 30 ? t.rain : 0,
  });
}

const wearOf = (w: Weather, asked: WeatherAsked) =>
  asked === 'wear-today' || asked === 'wear-tomorrow' ? { wear: clothing(w, asked === 'wear-today' ? 'today' : 'tomorrow') } : {};

export async function answerWeather(asked: WeatherAsked, snow: boolean, fetchImpl?: typeof fetch, place?: Place): Promise<Handled> {
  try {
    const w = await getWeather({ fetchImpl, ...(place ? { place } : {}) });
    return {
      response: weatherReply(w, asked, snow),
      actions: [{ tool: 'get_weather', args: { asked }, result: { asked, snow, ...w, ...wearOf(w, asked) } }],
    };
  } catch (err) {
    const code = err instanceof WeatherError ? err.code : 'UNREACHABLE';
    const message = err instanceof WeatherError ? err.message : say('weather.unreachable', 'en');
    return { response: say(code === 'NOT_LOCATED' ? 'weather.not_located' : 'weather.unreachable', 'en'), actions: [{ tool: 'get_weather', args: { asked }, result: { asked, error: message, code } }] };
  }
}

/** Which English question this is (the time, the date or the weather), or null. */
export function englishQuestion(text: string): 'time' | 'date' | WeatherAsked | null {
  const said = cleanUp(text).replace(/[’]/g, "'").replace(/\?+$/, '').trim();
  if (TIME.test(said)) return 'time';
  if (DATE.test(said)) return 'date';
  return weatherQuestion(said);
}

/** The answer, or null when the text isn't a question about the time, the date or the weather. */
export async function answerQuestion(text: string, opts: { now?: Date; fetchImpl?: typeof fetch } = {}): Promise<Handled | null> {
  const said = cleanUp(text).replace(/[’]/g, "'").replace(/\?+$/, '').trim();
  if (TIME.test(said)) return answerClock('time', opts.now ?? new Date());
  if (DATE.test(said)) return answerClock('date', opts.now ?? new Date());
  const asked = weatherQuestion(said);
  if (asked) return answerWeather(asked, /\bsnow/.test(said), opts.fetchImpl);
  return null;
}
