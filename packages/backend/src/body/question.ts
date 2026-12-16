import { getDb } from '../db';
import { chineseLang, hasChinese, type Lang } from '../language/lang';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import { homeToday, latestFor, latestOf, personRowById, type PersonRow, type Reading, type Unit } from './body';
import type { Metrics } from './composition';
import type { PriceTable } from '../family/prices';

/**
 * "How much do I weigh?", 我而家幾重？, 我现在多重？, "tôi nặng bao nhiêu?", "what's my body fat?": the asker's
 * latest weigh-in, its body fat, and how it moved in a week. Chat knows who's asking; a speaker doesn't, so
 * it answers only right after a weigh-in (the last 15 minutes), naming whose it was.
 * "Show all my measurements", 我嘅身體數據: the same, with the 13 measures of the Body page as a table in Chat.
 * "Today's weight in kg" (or "in metrics", "in pounds", 用公斤): in that unit, not the person's own.
 */

const EN = /\b(?:how much do i weigh|how heavy am i|what(?:'s|’s| is| was| did) (?:i weigh|my (?:weight|body ?fat|bmi))|my (?:latest |last )?(?:weight|body ?fat|weigh-?in)|today(?:'s|’s) weight|(?:show|tell|give)(?: me)? (?:the |my )?(?:latest |last )?weight)\b/i;
const CHINESE = /我(?:而家|宜家|依家|今日|今天|现在|現在|最近)?(?:有)?(?:幾|几|多)(?:多)?重|我(?:嘅|的)?(?:體重|体重|體脂|体脂|脂肪)|今日(?:嘅|的)?體重|今天的?体重/;
const VI = /(?:^|\s)(?:tôi|mình|em|anh|chị) (?:nặng|cân nặng|được) (?:bao nhiêu|mấy)(?: (?:ký|kg|cân))?|cân nặng của (?:tôi|mình)|mỡ (?:cơ thể )?của (?:tôi|mình)/i;
/** All the measures, not just weight and body fat. */
const ALL_EN = /\b(?:(?:body )?measurements|body (?:composition|measures|stats|metrics|numbers)|all (?:my |the )?(?:body )?(?:measures|metrics|stats|numbers))\b/i;
const ALL_CHINESE = /身體(?:數據|成分|組成|指標)|身体(?:数据|成分|组成|指标)|(?:所有|全部)(?:嘅|的)?(?:指標|指标|數據|数据)|體組成|体组成/;
const ALL_VI = /chỉ số cơ thể|tất cả (?:các )?chỉ số|thành phần cơ thể/i;
/** Not about a person: "how much does the turkey weigh?" never matches EN; these stop the rest. */
const NOT_ME = /\b(?:turkey|package|parcel|box|suitcase|luggage|baby|energy|power|electricity|room|window|temperature|humidity|furniture)\b|行李|包裹|電量|电量|用電|用电/i;
/** A unit asked for: "in kg", "in metrics" (metric), "in pounds", 用公斤, "bao nhiêu ký". */
const IN_KG = /\b(?:in|as|to|into) (?:kgs?|kilos?|kilograms?|metrics?(?: units)?)\b|公斤|千克|kg|(?:bao nhiêu|mấy) (?:ký|kg)/i;
const IN_LB = /\b(?:in|as|to|into) (?:lbs?|pounds?|imperial)\b|(?:幾多|多少|用|以)磅|(?:bao nhiêu|mấy) pound/i;

/** How it's going, not just the number: "how am I doing with my body fat?", 我嘅體重有冇進步？. With Claude, it
 * answers these from every weigh-in (body/tool.ts), so the rules leave them. */
const PROGRESS = /\b(?:how am i doing|how(?:'s|’s| is) my|doing|progress\w*|trend\w*|summar\w*|overview|compar\w*|since|over (?:the )?(?:last|past)|this (?:week|month|year)|last (?:week|month|year)|losing|gaining|lost|gained|improv\w*|better|worse|going|healthy|should i)\b|進展|进展|進步|进步|點樣|怎么样|怎樣|趨勢|趋势|比較|比较|總結|总结|健唔健康|健不健康|tiến bộ|xu hướng|thế nào|so với|tóm tắt|giảm|tăng/i;

/** A voice question is answered from a weigh-in this recent. */
const VOICE_RECENT_MS = 15 * 60_000;

export interface BodyQuestion { lang: Lang; all: boolean; unit: Unit | null }

export function readBodyQuestion(text: string): BodyQuestion | null {
  const t = text.trim();
  if (!t || t.length > 80 || NOT_ME.test(t)) return null;
  const unit: Unit | null = IN_KG.test(t) ? 'kg' : IN_LB.test(t) ? 'lb' : null;
  if (hasChinese(t)) {
    const all = ALL_CHINESE.test(t);
    return all || CHINESE.test(t) ? { lang: chineseLang(t), all, unit } : null;
  }
  if (ALL_VI.test(t)) return { lang: 'vi', all: true, unit };
  if (VI.test(t)) return { lang: 'vi', all: false, unit };
  if (ALL_EN.test(t)) return { lang: 'en', all: true, unit };
  if (EN.test(t)) return { lang: 'en', all: false, unit };
  return null;
}

const decimal = (n: number, lang: Lang) => (lang === 'vi' ? String(n).replace('.', ',') : String(n));
const toUnit = (kg: number, unit: Unit) => Math.round((unit === 'lb' ? kg * 2.20462 : kg) * 10) / 10;
const weightWords = (kg: number, unit: Unit, lang: Lang) =>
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

function describe(person: PersonRow, reading: Reading, before: Reading | null, lang: Lang, own: boolean, unit: Unit = person.unit): string {
  const weight = weightWords(reading.weightKg, unit, lang);
  const when = whenWords(reading.at, lang);
  const parts = [own ? say('body.weighed_you', lang, { weight, when }) : say('body.weighed_named', lang, { name: person.name, weight, when })];
  const fat = reading.metrics?.bodyFatPct;
  if (fat != null) parts.push(say('body.fat', lang, { pct: decimal(fat, lang) }));
  if (before) {
    const diff = toUnit(reading.weightKg, unit) - toUnit(before.weightKg, unit);
    const words = weightWords(Math.abs(diff) / (unit === 'lb' ? 2.20462 : 1), unit, lang);
    if (Math.abs(diff) < 0.25) parts.push(say('body.change_same', lang));
    else parts.push(say(diff < 0 ? 'body.change_less' : 'body.change_more', lang, { diff: words }));
  }
  return parts.join(lang === 'en' || lang === 'vi' ? ' ' : '');
}

/** The order the Body page lists them in (frontend body-logic.ts MEASURES). */
const MEASURES = ['weight', 'bmi', 'bodyFatPct', 'fatFreeKg', 'muscleKg', 'skeletalMusclePct', 'waterPct', 'proteinPct', 'boneKg',
  'bmr', 'metabolicAge', 'subcutaneousFatPct', 'visceralFat'] as const satisfies readonly ('weight' | keyof Metrics)[];

function valueWords(key: (typeof MEASURES)[number], r: Reading, unit: Unit, lang: Lang): string | null {
  if (key === 'weight') return weightWords(r.weightKg, unit, lang);
  const v = r.metrics?.[key];
  if (v == null) return null;
  switch (key) {
    case 'bmi': return decimal(Number(v.toFixed(1)), lang);
    case 'fatFreeKg': case 'muscleKg': case 'boneKg': return weightWords(v, unit, lang);
    case 'bmr': return say('body.kcal', lang, { n: Math.round(v).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US') });
    case 'metabolicAge': return say('body.years', lang, { n: Math.round(v) });
    case 'visceralFat': return String(Math.round(v));
    default: return `${decimal(Number(v.toFixed(1)), lang)}%`;
  }
}

/** Each measure's name in the catalog. */
const MEASURE_ID = {
  weight: 'body.measure.weight', bmi: 'body.measure.bmi', bodyFatPct: 'body.measure.body_fat', fatFreeKg: 'body.measure.fat_free',
  muscleKg: 'body.measure.muscle', skeletalMusclePct: 'body.measure.skeletal_muscle', waterPct: 'body.measure.water',
  proteinPct: 'body.measure.protein', boneKg: 'body.measure.bone', bmr: 'body.measure.bmr', metabolicAge: 'body.measure.metabolic_age',
  subcutaneousFatPct: 'body.measure.subcutaneous_fat', visceralFat: 'body.measure.visceral_fat',
} as const satisfies Record<(typeof MEASURES)[number], string>;

/** Every measure the weigh-in has (only weight and BMI with shoes on), as a table for Chat. */
function measuresTable(reading: Reading, unit: Unit, title: string, lang: Lang): PriceTable {
  const rows = MEASURES.flatMap((k) => { const v = valueWords(k, reading, unit, lang); return v ? [[say(MEASURE_ID[k], lang), v]] : []; });
  return { title, columns: [say('body.table.measure', lang), say('body.table.value', lang)], rows, note: say('body.table.note', lang) };
}

export interface BodyAnswer { response: string; lang: Lang; actions: { tool: string; args: Record<string, unknown>; result: unknown }[] }

function answer(latest: NonNullable<ReturnType<typeof latestOf>>, q: BodyQuestion, lang: Lang, own: boolean): BodyAnswer {
  const unit = q.unit ?? latest.person.unit;
  const response = describe(latest.person, latest.reading, latest.before, lang, own, unit);
  if (!q.all) return { response, lang, actions: [] };
  return { response, lang, actions: [{ tool: 'show_table', args: {}, result: measuresTable(latest.reading, unit, response, lang) }] };
}

/** who: 'user:<id>' from Chat, 'voice' from a speaker. heard: the language the speaker heard. ai: Claude is in
 * use, and takes questions about progress. */
export function runBodyQuestion(text: string, who: string, heard?: Lang | null, ai = false): BodyAnswer | null {
  const q = readBodyQuestion(text);
  if (!q || (ai && PROGRESS.test(text))) return null;
  const lang = asHeard(q.lang, heard);
  const userId = /^user:(\d+)$/.exec(who)?.[1];
  if (userId) {
    const has = getDb().prepare('SELECT 1 FROM body_people WHERE user_id = ?').get(Number(userId));
    if (!has) return { response: say('body.no_profile', lang), lang, actions: [] };
    const latest = latestFor(Number(userId));
    if (!latest) return { response: say('body.no_weigh_in', lang), lang, actions: [] };
    return answer(latest, q, lang, true);
  }
  // A speaker: whoever just weighed in, if anyone did.
  const since = new Date(Date.now() - VOICE_RECENT_MS).toISOString();
  const recent = getDb().prepare('SELECT person_id FROM weigh_ins WHERE person_id IS NOT NULL AND at >= ? ORDER BY at DESC LIMIT 1')
    .get(since) as { person_id: number } | undefined;
  const person = recent ? personRowById(recent.person_id) : undefined;
  const latest = person ? latestOf(person) : null;
  if (!latest) return { response: say('body.who_unknown', lang), lang, actions: [] };
  return answer(latest, q, lang, false);
}
