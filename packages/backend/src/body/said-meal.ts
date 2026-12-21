import { getDb } from '../db';
import { chineseLang, hasChinese, type Lang } from '../language/lang';
import type { MessageId } from '../messages/catalog';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Proposal } from '../nlp/confirm';
import { getHomeSettings } from '../home/home-settings';
import { homeToday } from './body';
import { addDays, answerText, questionById } from './daily';
import { PROTEIN_FOODS, proteinGrams } from './nutrition';
import { foodsNamed } from './spoken';
import { mealToLog, personOfSpeaker } from './wellbeing';

/**
 * A whole meal said in Chat or to a speaker (docs/WELLBEING_PLAN.md, part 2): "For lunch I had rice with fish and
 * choy sum", 早餐食咗兩隻蛋同一碗粥, 我今天午饭吃了鸡肉和米饭, "tối nay tôi ăn phở bò". HomeHub says it back and asks
 * first ("Should I save lunch: Rice or noodles, Fish…?"), and saves it on a yes (nlp/confirm.ts), added to what's
 * logged at that meal. Which meal: from the words, else the time of day. Whose: in Chat the signed-in person's; on a
 * speaker, the person who picked it for their daily question.
 */

export type MealId = 'protein_breakfast' | 'protein_lunch' | 'protein_dinner';

/** Having eaten: "I had", "I ate", 食咗, 吃了, "tôi ăn", "ăn … rồi". */
const ATE_EN = /\b(?:i|we)(?: just| also)? (?:had|ate|have had|have eaten|['’]ve had|['’]ve eaten)\b|^(?:for )?(?:breakfast|lunch|dinner|supper)(?: was|:)/i;
const ATE_ZH = /食咗|食左|食過|吃了|吃过|吃過|食[^，,。]{0,12}?(?:早餐|午餐|晚餐|早飯|午飯|晚飯)|(?:早餐|午餐|晚餐|早飯|午飯|晚飯|午饭|晚饭|早饭)(?:食|吃|係|是)/;
const ATE_VI = /(?:^|\s)(?:đã |vừa |mới )?ăn(?:\s|$)/i;
/** Not having eaten it: a question, a wish, the shopping list, a recipe. */
const NOT_NOW = /\?|？|\b(?:list|buy|order|should|want|need|recipe|what|how|going to|will|remind)\b|購物|购物|清單|清单|買|买|食咩|食乜|吃什么|吃甚麼|想|應該|应该|會|会|點煮|怎么做|未(?:呀|啊|吖)?$|吗|嗎|你食|你吃|佢食|他吃|她吃|bạn ăn|chưa$|ăn gì|mua|danh sách|nên|muốn|sẽ/i;

const MEAL_WORDS: [MealId, RegExp][] = [
  ['protein_breakfast', /\bbreakfast\b|早餐|早飯|早饭|朝早|bữa sáng|ăn sáng|sáng nay/i],
  ['protein_lunch', /\blunch\b|午餐|午飯|午饭|晏晝|晏昼|中午|bữa trưa|ăn trưa|trưa nay/i],
  ['protein_dinner', /\b(?:dinner|supper)\b|晚餐|晚飯|晚饭|夜晚|今晚|bữa tối|ăn tối|tối nay|bữa chiều/i],
];
const YESTERDAY = /\byesterday\b|琴日|尋日|寻日|昨天|昨日|hôm qua/i;
/** Vegetables, each named one counted as a serving: the person can say yes, or no and log it on the Body page. */
const VEG = /菜心|芥蘭|芥兰|白菜|小白菜|生菜|西蘭花|西兰花|青菜|蔬菜|菠菜|通菜|豆苗|唐生菜|沙律|沙拉|rau (?:muống|cải|xanh)|cải (?:ngọt|thìa|bẹ)|bông cải|xà lách|\b(?:choy sum|bok choy|gai lan|greens|vegetables|veggies|broccoli|spinach|salad|kale)\b/gi;

/** Vegetables named, each counted as a serving (four at most). */
export const vegIn = (t: string): number => Math.min(4, new Set((t.match(VEG) ?? []).map((v) => v.toLowerCase())).size);

export interface SaidMeal { lang: Lang; meal: MealId; yesterday: boolean; foods: string[]; veg: number }

/** The meal it probably is now, home time: breakfast until 10:30, lunch until 3:30 pm, then dinner (as the app's Log a meal). */
export function mealAt(now = new Date()): MealId {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: getHomeSettings().timezone, hour: '2-digit', minute: '2-digit', hour12: false })
    .format(now).split(':').map(Number);
  const min = (h % 24) * 60 + m;
  return min < 10 * 60 + 30 ? 'protein_breakfast' : min < 15 * 60 + 30 ? 'protein_lunch' : 'protein_dinner';
}

export function readSaidMeal(text: string, now = new Date()): SaidMeal | null {
  const t = text.trim().replace(/[.!。！]+$/, '');
  if (!t || t.length > 120 || NOT_NOW.test(t)) return null;
  const chinese = hasChinese(t);
  const vi = !chinese && /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(t);
  if (!(chinese ? ATE_ZH : vi ? ATE_VI : ATE_EN).test(t)) return null;
  const foods = foodsNamed(t, PROTEIN_FOODS);
  if (!foods.length) return null;
  const meal = MEAL_WORDS.find(([, re]) => re.test(t))?.[0] ?? mealAt(now);
  const veg = vegIn(t);
  return { lang: chinese ? chineseLang(t) : vi ? 'vi' : 'en', meal, yesterday: YESTERDAY.test(t), foods, veg };
}

export type SaidMealAnswer = { response: string; lang: Lang; proposal?: Proposal };

/** Reads a meal said by `who` ('user:3' in Chat, 'voice' on a speaker with its name), and the question to ask before saving it. */
export function runSaidMeal(text: string, who: string, heard?: Lang | null, speakerName?: string | null, now = new Date()): SaidMealAnswer | null {
  const m = readSaidMeal(text, now);
  if (!m) return null;
  const lang = asHeard(m.lang, heard);
  const userId = /^user:(\d+)$/.exec(who)?.[1];
  const person = userId
    ? (getDb().prepare('SELECT id FROM body_people WHERE user_id = ?').get(Number(userId)) as { id: number } | undefined)?.id ?? null
    : speakerName ? personOfSpeaker(speakerName) : null;
  if (person === null) return { response: say(userId ? 'body.no_profile' : 'wellbeing.meal.who_unknown', lang), lang };
  const day = m.yesterday ? addDays(homeToday(now), -1) : homeToday(now);
  const can = mealToLog(person, day, m.meal);
  if (can === 'no_goal') return { response: say('wellbeing.meal.no_goal', lang), lang };
  if (can === 'not_asked') return { response: say('wellbeing.meal.not_asked', lang), lang };
  const q = questionById(m.meal)!;
  const params = {
    when: m.yesterday ? say('wellbeing.meal.yesterday', lang) : '',
    meal: say(`wellbeing.meal.${m.meal.replace('protein_', '')}` as MessageId, lang),
    foods: answerText(q, { foods: m.foods }, lang),
    g: proteinGrams(m.foods),
  };
  const proposal: Proposal = {
    deviceIds: [], aliases: [], state: true, minutes: null, door: false, lang, phrase: null, text,
    meal: { personId: person, day, questionId: m.meal, foods: m.foods, veg: m.veg, ask: m.veg ? say('wellbeing.meal.ask_veg', lang, { ...params, n: m.veg }) : say('wellbeing.meal.ask', lang, params), name: params.meal },
  };
  return { response: proposal.meal!.ask, lang, proposal };
}
