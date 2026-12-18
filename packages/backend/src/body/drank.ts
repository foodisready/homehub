import { getDb } from '../db';
import { chineseLang, hasChinese, type Lang } from '../language/lang';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import { addWaterToday, personOfSpeaker } from './wellbeing';

/**
 * "I drank a glass of water", 飲咗一杯水, 喝了两杯水, "tôi uống một ly nước": glasses added to today's water as they're
 * drunk (docs/WELLBEING_PLAN.md, part 2), as +1 a glass on the Body page does. Tea, coffee, milk and soup count, as
 * the water question says; a bottle is 2 (16.9 oz). In Chat it's the signed-in person's; on a speaker, the person who
 * picked that speaker for their daily question, if one did.
 */

const NUMBER: Record<string, number> = {
  a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, '一': 1, '兩': 2, '两': 2, '二': 2, '三': 3, '四': 4,
  'một': 1, 'hai': 2, 'ba': 3, 'bốn': 4,
};
const DRINK_EN = '(?:water|tea|coffee|milk|soy ?milk|soup)';
/** "I drank / I've had / I just finished a glass of water", "two cups of tea", "log a glass of water". */
const EN = new RegExp(`^(?:i(?:'ve|’ve| have)? (?:just )?(?:drank|drunk|had|finished)|(?:log|count|add)) (a|an|one|another|two|three|four|\\d) (?:more )?(glass(?:es)?|cups?|mugs?|bottles?) of ${DRINK_EN}\\b`, 'i');
/** 飲咗一杯水, 我飲咗兩杯茶, 喝了一瓶水, 飲多咗杯水. */
const ZH = /^(?:我)?(?:啱啱|刚刚|剛剛|刚才|剛才|頭先)?(?:飲|喝)(?:多)?(?:咗|了|多咗)(一|兩|两|二|三|四|\d)?(杯|樽|瓶|碗)(?:水|茶|咖啡|奶|牛奶|豆漿|豆浆|湯|汤)/;
/** "Tôi uống một ly nước", "mình vừa uống hai cốc trà". */
const VI = /^(?:(?:tôi|mình|em|anh|chị|con) )?(?:vừa |đã |mới )*uống (một|hai|ba|bốn|\d) (ly|cốc|chai|tách) (?:nước|trà|cà phê|sữa)/i;
/** Not about drinking it now: a shopping list, a question, a hope. */
const NOT_NOW = /\b(?:list|buy|order|should|how many|want|need|remind)\b|購物|购物|清單|清单|買|买|幾多|多少|應該|应该|想|\?|？|danh sách|mua|bao nhiêu|nên/i;

export interface Drank { lang: Lang; glasses: number }

export function readDrank(text: string): Drank | null {
  const t = text.trim().replace(/[.!。！]+$/, '');
  if (!t || t.length > 60 || NOT_NOW.test(t)) return null;
  const glasses = (n: string | undefined, unit: string) => {
    const k = Math.min(4, NUMBER[(n ?? '一').toLowerCase()] ?? Number(n));
    return k > 0 ? k * (/^(?:bottle|樽|瓶|chai)/i.test(unit) ? 2 : 1) : 0;
  };
  if (hasChinese(t)) {
    const m = ZH.exec(t);
    return m && glasses(m[1], m[2]) ? { lang: chineseLang(t), glasses: glasses(m[1], m[2]) } : null;
  }
  const v = VI.exec(t);
  if (v) return glasses(v[1], v[2]) ? { lang: 'vi', glasses: glasses(v[1], v[2]) } : null;
  const e = EN.exec(t);
  return e && glasses(e[1], e[2]) ? { lang: 'en', glasses: glasses(e[1], e[2]) } : null;
}

export interface DrankAnswer { response: string; lang: Lang; actions: [] }

/** Adds it to today's water; who: 'user:3' in Chat, 'voice' on a speaker (with its name). */
export function runDrank(text: string, who: string, heard?: Lang | null, speakerName?: string | null): DrankAnswer | null {
  const d = readDrank(text);
  if (!d) return null;
  const lang = asHeard(d.lang, heard);
  const reply = (response: string): DrankAnswer => ({ response, lang, actions: [] });
  const userId = /^user:(\d+)$/.exec(who)?.[1];
  const person = userId
    ? (getDb().prepare('SELECT id FROM body_people WHERE user_id = ?').get(Number(userId)) as { id: number } | undefined)?.id ?? null
    : speakerName ? personOfSpeaker(speakerName) : null;
  if (person === null) return reply(say(userId ? 'body.no_profile' : 'wellbeing.water.who_unknown', lang));
  const r = addWaterToday(person, d.glasses);
  if (r === 'no_goal') return reply(say('wellbeing.water.no_goal', lang));
  if (r === 'not_asked') return reply(say('wellbeing.water.not_asked', lang));
  return reply(r.total === 1 ? say('wellbeing.water.added_one', lang) : say('wellbeing.water.added', lang, { total: r.total }));
}
