import { getDb } from '../db';
import { chineseLang, hasChinese, type Lang } from '../language/lang';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import { homeToday, latestFor, latestOf, personRowById, type PersonRow, type Reading } from './body';

/**
 * "How much do I weigh?", 我而家幾重？, 我现在多重？, "tôi nặng bao nhiêu?", "what's my body fat?": the asker's
 * latest weigh-in, its body fat, and how it moved in a week. Chat knows who's asking; a speaker doesn't, so
 * it answers only right after a weigh-in (the last 15 minutes), naming whose it was.
 */

const EN = /\b(?:how much do i weigh|how heavy am i|what(?:'s|’s| is| was| did) (?:i weigh|my (?:weight|body ?fat|bmi))|my (?:latest |last )?(?:weight|body ?fat|weigh-?in))\b/i;
const CHINESE = /我(?:而家|宜家|依家|今日|今天|现在|現在|最近)?(?:有)?(?:幾|几|多)(?:多)?重|我(?:嘅|的)?(?:體重|体重|體脂|体脂|脂肪)/;
const VI = /(?:^|\s)(?:tôi|mình|em|anh|chị) (?:nặng|cân nặng|được) (?:bao nhiêu|mấy)(?: (?:ký|kg|cân))?|cân nặng của (?:tôi|mình)|mỡ (?:cơ thể )?của (?:tôi|mình)/i;
/** Not about a person: "how much does the turkey weigh?" never matches EN; these stop the rest. */
const NOT_ME = /\b(?:turkey|package|parcel|box|suitcase|luggage|baby)\b|行李|包裹/i;

/** A voice question is answered from a weigh-in this recent. */
const VOICE_RECENT_MS = 15 * 60_000;

export function readBodyQuestion(text: string): { lang: Lang } | null {
  const t = text.trim();
  if (!t || t.length > 80 || NOT_ME.test(t)) return null;
  if (hasChinese(t)) return CHINESE.test(t) ? { lang: chineseLang(t) } : null;
  if (VI.test(t)) return { lang: 'vi' };
  if (EN.test(t)) return { lang: 'en' };
  return null;
}

const decimal = (n: number, lang: Lang) => (lang === 'vi' ? String(n).replace('.', ',') : String(n));
const toUnit = (kg: number, unit: 'lb' | 'kg') => Math.round((unit === 'lb' ? kg * 2.20462 : kg) * 10) / 10;
const weightWords = (kg: number, unit: 'lb' | 'kg', lang: Lang) =>
  say(unit === 'lb' ? 'body.weight.lb' : 'body.weight.kg', lang, { n: decimal(toUnit(kg, unit), lang) });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function whenWords(at: string, lang: Lang): string {
  const day = homeToday(new Date(at));
  const today = homeToday();
  if (day === today) return say('purchases.period.today', lang);
  if (day === homeToday(new Date(Date.now() - 86_400_000))) return say('purchases.period.yesterday', lang);
  const [, mo, d] = day.split('-').map(Number);
  return say('body.on_day', lang, { date: say('purchases.date', lang, { monthName: MONTHS[mo - 1], month: mo, day: d }) });
}

function describe(person: PersonRow, reading: Reading, before: Reading | null, lang: Lang, own: boolean): string {
  const weight = weightWords(reading.weightKg, person.unit, lang);
  const when = whenWords(reading.at, lang);
  const parts = [own ? say('body.weighed_you', lang, { weight, when }) : say('body.weighed_named', lang, { name: person.name, weight, when })];
  const fat = reading.metrics?.bodyFatPct;
  if (fat != null) parts.push(say('body.fat', lang, { pct: decimal(fat, lang) }));
  if (before) {
    const diff = toUnit(reading.weightKg, person.unit) - toUnit(before.weightKg, person.unit);
    const words = weightWords(Math.abs(diff) / (person.unit === 'lb' ? 2.20462 : 1), person.unit, lang);
    if (Math.abs(diff) < 0.25) parts.push(say('body.change_same', lang));
    else parts.push(say(diff < 0 ? 'body.change_less' : 'body.change_more', lang, { diff: words }));
  }
  return parts.join(lang === 'en' || lang === 'vi' ? ' ' : '');
}

/** who: 'user:<id>' from Chat, 'voice' from a speaker. heard: the language the speaker heard. */
export function runBodyQuestion(text: string, who: string, heard?: Lang | null): { response: string; lang: Lang } | null {
  const q = readBodyQuestion(text);
  if (!q) return null;
  const lang = asHeard(q.lang, heard);
  const userId = /^user:(\d+)$/.exec(who)?.[1];
  if (userId) {
    const has = getDb().prepare('SELECT 1 FROM body_people WHERE user_id = ?').get(Number(userId));
    if (!has) return { response: say('body.no_profile', lang), lang };
    const latest = latestFor(Number(userId));
    if (!latest) return { response: say('body.no_weigh_in', lang), lang };
    return { response: describe(latest.person, latest.reading, latest.before, lang, true), lang };
  }
  // A speaker: whoever just weighed in, if anyone did.
  const since = new Date(Date.now() - VOICE_RECENT_MS).toISOString();
  const recent = getDb().prepare('SELECT person_id FROM weigh_ins WHERE person_id IS NOT NULL AND at >= ? ORDER BY at DESC LIMIT 1')
    .get(since) as { person_id: number } | undefined;
  const person = recent ? personRowById(recent.person_id) : undefined;
  const latest = person ? latestOf(person) : null;
  if (!latest) return { response: say('body.who_unknown', lang), lang };
  return { response: describe(latest.person, latest.reading, latest.before, lang, false), lang };
}
