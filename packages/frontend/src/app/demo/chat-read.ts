/**
 * HomeHub Shopping's Ask (2026-12-27): reading a question typed in English, Cantonese, Mandarin, Vietnamese or
 * Spanish, on the phone, with rules (no AI, nothing sent). It asks the same things HomeHub's Chat answers about
 * shopping (packages/backend/src/family/purchases.ts and prices.ts: what was spent, a thing's price, where it's
 * cheapest, a good price, when it was last bought, whether it's gone up), written again here for HomeHub Shopping's
 * own data, so HomeHub's Chat is untouched. What it can't read as a question about the trips goes to "how do I…?"
 * (chat-help.ts). Plain logic, no Angular: chat.spec.ts runs it with Node.
 *
 * Things and shops are found by the names in the visitor's own trips, in whatever language they typed them, so
 * "上次雞蛋幾錢？" finds 雞蛋 and "how much were eggs" finds "Large eggs".
 */
import type { Category } from '../features/shopping/shopping-logic';
import { splitChinese } from '../features/shopping/aisle-words';

export type PeriodKind = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'this_year' | 'last_year' | 'month' | 'ever';
/** Days from and to, both included (YYYY-MM-DD); from null: since the first trip. */
export interface Period { kind: PeriodKind; from: string | null; to: string; month?: number }

export type Ask =
  | { q: 'spent'; period: Period | null; store?: string; category?: Category; item?: string }
  | { q: 'dining'; period: Period | null }
  | { q: 'top_items'; period: Period | null }
  | { q: 'tax'; period: Period | null }
  | { q: 'price' | 'cheapest' | 'last' | 'trend'; item: string }
  | { q: 'good_price'; item: string; cents: number }
  /** A question about a thing's price or when it was bought, but not one in the trips: "said" is what was asked about, if it could be told. */
  | { q: 'unknown_item'; said: string | null }
  | { q: 'list' }
  | { q: 'on_list'; item: string }
  /** Things to add, as typed: asked first, added on a tap. */
  | { q: 'add'; names: string[] }
  | { q: 'kitchen' } | { q: 'freezer' } | { q: 'recipes' }
  /** Can still return (returns-logic.ts): what can, or when one thing can. */
  | { q: 'returns' } | { q: 'return_item'; item: string }
  | { q: 'hello' }
  | { q: 'thanks' }
  | { q: 'none' };

/** What the visitor's trips name, the things and the shops, as they were typed; and what's on the list. */
export interface Known { items: readonly string[]; stores: readonly string[]; listed?: readonly string[] }

/** No case, accents or tone marks, đ as d, one kind of apostrophe, single spaces: "Tháng này" → "thang nay". */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
}
export const HAN = /\p{Script=Han}/u;
/** Words of letters and numbers, a plural s dropped from longer English words ("eggs" → "egg", "tomatoes" → "tomato"). */
export const words = (s: string): string[] => (fold(s).match(/[\p{L}\p{N}']+/gu) ?? []).map((w) => w.replace(/'s$/, '')).map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(?:oes|ies|es|s)$/, (e) => (e === 'ies' ? 'y' : e === 'oes' ? 'o' : '')) : w));
const shopKey = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

// ── When ────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return dayOf(d); };
const lastOfMonth = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;

export function period(kind: PeriodKind, today: string, month?: number): Period {
  const [y, m] = today.split('-').map(Number);
  const monday = addDays(today, -((new Date(`${today}T12:00:00`).getDay() + 6) % 7));
  switch (kind) {
    case 'ever': return { kind, from: null, to: today };
    case 'today': return { kind, from: today, to: today };
    case 'yesterday': { const d = addDays(today, -1); return { kind, from: d, to: d }; }
    case 'this_week': return { kind, from: monday, to: today };
    case 'last_week': return { kind, from: addDays(monday, -7), to: addDays(monday, -1) };
    case 'this_month': return { kind, from: `${y}-${pad(m)}-01`, to: today };
    case 'last_month': { const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1]; return { kind, from: `${py}-${pad(pm)}-01`, to: lastOfMonth(py, pm) }; }
    case 'this_year': return { kind, from: `${y}-01-01`, to: today };
    case 'last_year': return { kind, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case 'month': {
      // "November" is the last one: this year's, unless it's still to come.
      const yr = month! <= m ? y : y - 1;
      const end = lastOfMonth(yr, month!);
      return { kind, from: `${yr}-${pad(month!)}-01`, to: end < today ? end : today, month };
    }
  }
}

const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const ES_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const VI_MONTH_WORDS: Record<string, number> = { gieng: 1, mot: 1, hai: 2, ba: 3, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10, 'muoi mot': 11, 'muoi hai': 12, chap: 12 };
const HAN_NUMBER: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

const PERIODS: [RegExp, PeriodKind][] = [
  [/\blast month\b|\bprevious month\b|上個月|上个月|上月|\bthang (?:truoc|roi)\b|\bmes pasado\b/, 'last_month'],
  [/\bthis month\b|今個月|今个月|呢個月|这个月|這個月|本月|\bthang nay\b|\beste mes\b/, 'this_month'],
  [/\blast week\b|上個禮拜|上個星期|上星期|上禮拜|上周|上週|上个星期|上个礼拜|\btuan (?:truoc|roi)\b|\bsemana pasada\b/, 'last_week'],
  [/\bthis week\b|今個禮拜|今個星期|呢個禮拜|呢個星期|这周|這週|本周|本週|这个星期|這個星期|这星期|\btuan nay\b|\besta semana\b/, 'this_week'],
  [/\blast year\b|舊年|旧年|去年|\bnam (?:ngoai|truoc|roi)\b|\b(?:el )?ano pasado\b/, 'last_year'],
  [/\bthis year\b|今年|\bnam nay\b|\beste ano\b/, 'this_year'],
  [/\byesterday\b|尋日|寻日|琴日|昨日|昨天|\bhom qua\b|\bayer\b/, 'yesterday'],
  [/\btoday\b|今日|今天|\bhom nay\b|\bhoy\b/, 'today'],
  [/\b(?:so far|ever|all time|in total|altogether|overall)\b|總共|总共|一共|到而家|到目前|到现在|\btu truoc (?:den )?gio\b|\btong cong\b|\ben total\b|\bhasta ahora\b/, 'ever'],
];

/** A time said anywhere in the question, and the words that said it (taken out before looking for a thing). */
export function readPeriod(text: string, today: string): { p: Period | null; said: string } {
  const f = fold(text);
  for (const [re, kind] of PERIODS) { const m = re.exec(f); if (m) return { p: period(kind, today), said: m[0] }; }
  // "in November", "11月", "十一月", "tháng 11", "en noviembre" ("may" only after in or on: "may I…" isn't May).
  const en = /\b(?:in |on |during |for |since )?(january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b|\b(?:in|on|during|for) (may)\b/.exec(f);
  if (en) { const w = en[1] ?? en[2]; return { p: period('month', today, EN_MONTHS.findIndex((n) => n.startsWith(w.slice(0, 3))) + 1), said: en[0] }; }
  const es = new RegExp(String.raw`\b(?:en |de )?(${ES_MONTHS.join('|')}|setiembre)\b`).exec(f);
  if (es) return { p: period('month', today, es[1] === 'setiembre' ? 9 : ES_MONTHS.indexOf(es[1]) + 1), said: es[0] };
  const han = /(十[一二]|[一二三四五六七八九十]|1[0-2]|[1-9])月份?/.exec(f);
  if (han) { const n = /\d/.test(han[1]) ? Number(han[1]) : HAN_NUMBER[han[1]]; return { p: period('month', today, n), said: han[0] }; }
  const vi = /\bthang (1[0-2]|[1-9]|muoi mot|muoi hai|gieng|mot|hai|ba|tu|nam|sau|bay|tam|chin|muoi|chap)\b/.exec(f);
  if (vi) return { p: period('month', today, /\d/.test(vi[1]) ? Number(vi[1]) : VI_MONTH_WORDS[vi[1]]), said: vi[0] };
  return { p: null, said: '' };
}

// ── Things, shops and kinds ─────────────────────────────────────

/** Words that are never a thing's name, so what's left after them can be ("how much were the eggs" → eggs). */
const STOP = new Set(['how', 'much', 'many', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'i', 'we', 'my', 'our', 'the', 'a', 'an', 'some', 'of', 'for', 'at', 'in', 'on', 'to', 'it', 'they', 'them',
  'price', 'cost', 'what', 'when', 'where', 'which', 'last', 'time', 'buy', 'bought', 'get', 'got', 'cheap', 'cheapest', 'cheaper', 'good', 'deal', 'pay', 'paid', 'usually', 'usual', 'store', 'shop', 'there', 'that', 'this',
  'gone', 'go', 'up', 'down', 'more', 'expensive', 'per', 'lb', 'pound', 'each', 'one', 'about', 'and', 'or', 'with', 'from', 'have', 'has', 'had', 'should', 'can', 'could', 'you', 'me', 'tell', 'please', 'now', 'then', 'ago',
  'cuanto', 'cuanta', 'cuantos', 'cuantas', 'cuesta', 'cuestan', 'costo', 'costaron', 'costaba', 'vale', 'valen', 'precio', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'en', 'que', 'donde', 'cuando', 'compre', 'compramos', 'mas', 'barato', 'barata', 'baratos', 'baratas', 'es', 'son', 'fue', 'ultima', 'vez', 'por', 'buen', 'caro', 'subido',
  'bao', 'nhieu', 'tien', 'gia', 'lan', 'truoc', 'cuoi', 'mua', 'o', 'dau', 're', 'nhat', 'hon', 'khi', 'nao', 'luc', 'gio', 'co', 'khong', 'la', 'cua', 'toi', 'minh', 'chung', 'ban', 'cai', 'mot', 'tot', 'dat', 'tang', 'cho']);

interface Found { name: string; at: number; length: number }

/** The thing in the question, by a name in the trips: the whole name, else a name whose last word was asked for ("eggs" → "Large eggs"). */
export function findItem(text: string, known: readonly string[]): string | null {
  const f = fold(text), tw = words(text);
  const hits: Found[] = [];
  for (const name of known) {
    const n = fold(name);
    if (!n) continue;
    if (HAN.test(n)) { const at = f.indexOf(n); if (at >= 0) hits.push({ name, at, length: n.length }); continue; }
    const nw = words(name);
    if (!nw.length) continue;
    for (let i = 0; i + nw.length <= tw.length; i++) if (nw.every((w, k) => tw[i + k] === w)) { hits.push({ name, at: i, length: n.length }); break; }
  }
  if (hits.length) return hits.sort((a, b) => b.length - a.length)[0].name;
  // "eggs" for "Large eggs": the last word of a name, not a word every question has.
  const asked = tw.filter((w) => w.length >= 3 && !STOP.has(w));
  for (const w of asked) {
    const by = known.filter((name) => { const nw = words(name); return !HAN.test(name) && nw.length > 1 && nw[nw.length - 1] === w; });
    if (by.length) return by[0];
  }
  return null;
}

/** A shop in the trips that the question names ("h mart", "costco"); loose, also by its first word ("costco" for "Costco Wholesale"). */
export function findStore(text: string, known: readonly string[], loose = true): string | null {
  const key = shopKey(text), tw = words(text);
  let best: string | null = null, bestLen = 0;
  for (const s of known) {
    const k = shopKey(s);
    const first = words(s)[0] ?? '';
    const hit = (k.length >= 2 && key.includes(k)) || (loose && first.length >= 4 && !STOP.has(first) && tw.includes(first));
    if (hit && k.length > bestLen) { best = s; bestLen = k.length; }
  }
  return best;
}

const KINDS: [RegExp, Category][] = [
  [/\b(?:produce|fruits?|vegetables?|veggies|veg)\b|蔬菜|蔬果|生果|水果|青菜|\b(?:rau|trai cay|hoa qua|rau cu)\b|\b(?:frutas?|verduras?|vegetales)\b/, 'produce'],
  [/\b(?:meat|meats|fish|seafood)\b|肉|魚|鱼|海鮮|海鲜|\b(?:thit|ca|hai san)\b|\b(?:carnes?|pescados?|mariscos)\b/, 'meat'],
  [/\b(?:dairy)\b|奶類|奶类|奶製品|奶制品|乳製品|乳制品|\bdo sua\b|\b(?:lacteos)\b/, 'dairy'],
  [/\b(?:bakery|baked goods)\b|麵包|面包|糕點|糕点|\b(?:banh mi|tiem banh)\b|\b(?:panaderia|pan)\b/, 'bakery'],
  [/\b(?:pantry|dry goods)\b|乾貨|干货|調味|调味|\b(?:do kho|gia vi)\b|\b(?:despensa|abarrotes)\b/, 'pantry'],
  [/\b(?:frozen)\b|急凍|急冻|冷凍|冷冻|\b(?:dong lanh)\b|\b(?:congelados?)\b/, 'frozen'],
  [/\b(?:snacks?|drinks|candy|sweets)\b|零食|糖果|飲品|饮料|\b(?:do an vat|banh keo|nuoc uong)\b|\b(?:botanas|bebidas|dulces)\b/, 'snacks'],
  [/\b(?:household|cleaning)\b|日用品|家居|清潔|清洁|\b(?:do gia dung|ve sinh nha)\b|\b(?:limpieza|hogar)\b/, 'household'],
  [/\b(?:personal care|toiletries)\b|個人護理|个人护理|\b(?:cham soc ca nhan)\b|\b(?:cuidado personal)\b/, 'personal'],
];

// ── What's asked ────────────────────────────────────────────────

const SPEND = /\b(?:spend|spent|spending|expenses?)\b|grocery bill|使(?:咗|左|了)|使幾多|使咗幾|洗(?:咗|左)|花(?:咗|左|了)|花多少|花費|花费|開支|开支|開銷|开销|消費|消费|支出|\b(?:tieu|xai|chi tieu|chi phi|het bao nhieu)\b|\b(?:gaste|gastado|gastamos|gasto|gastos|gastar|gastando)\b/;
const DINING = /\beat(?:ing)? out\b|\brestaurants?\b|\bdining\b|\btake ?out\b|\bmeals? out\b|出街食|出去食|外出食|外出吃|出去吃|外面吃|外面食|食飯|下館子|下馆子|餐廳|餐厅|飲茶|饮茶|外食|\ban (?:ngoai|tiem|hang)\b|\bnha hang\b|\bquan an\b|\bcomer fuera\b|\brestaurantes?\b|\bcomidas? fuera\b/;
const MOST = /\b(?:spend|spent) (?:the )?most\b|\bmost (?:money )?on\b|\bbiggest (?:spend|expense)s?\b|(?:使|花)(?:錢|钱)?最多|最多(?:錢|钱)|\b(?:tieu|xai|chi) (?:nhieu nhat|nhieu tien nhat)\b|\bnhieu (?:tien )?nhat\b|\b(?:gasto|gaste|gastamos) mas\b|\ben que (?:gasto|gastamos|gaste)\b/;
const PRICE = /\bhow much\b|\bprices?\b|\bcosts?\b|\bcosted\b|幾錢|幾多錢|几多钱|價錢|价钱|價格|价格|多少钱|多少錢|几块|幾蚊|乜價|\bbao nhieu\b|\bgia\b|\bcuanto\b|\bprecios?\b|\bcuestan?\b|\bcostaba\b|\bcosto\b|\bvalen?\b/;
const CHEAP = /\bcheap(?:est|er)?\b|\bbest price\b|\blowest price\b|\bwhere (?:should|do|can|did) (?:i|we) (?:buy|get)\b|\bwhich (?:store|shop)\b|邊度.*平|邊間.*平|邊度買|最平|哪里.*便宜|哪儿.*便宜|哪家.*便宜|最便宜|在哪(?:里|儿)?买|哪里买|\bre nhat\b|\bre hon\b|\b(?:o dau|cho nao) re\b|\bmua o dau\b|\bmas barat[oa]s?\b|\bdonde .*barat|\bdonde (?:lo |la |los |las )?compr|\bmejor precio\b/;
const GOOD = /\bgood\b|\bdeal\b|\bfair\b|\bworth\b|\bcheap\b|\bexpensive\b|\bpricey\b|平唔平|抵唔抵|抵|貴唔貴|贵不贵|便宜吗|便宜嗎|贵吗|貴嗎|划算|\b(?:re|dat|hoi|mac)\b|\b(?:buen|bueno|barato|caro)\b|\bvale la pena\b/;
const LAST = /\bwhen did (?:i|we) (?:last )?(?:buy|get)\b|\blast (?:time )?(?:i|we) (?:bought|got)\b|\blast bought\b|\bwhen was the last\b|幾時.*買|几时.*买|上次.*幾時|上一次.*幾時|幾耐冇買|什么时候.*买|什麼時候.*買|上次.*什么时候|最后一次买|多久没买|\bmua .*(?:khi nao|luc nao|bao gio|hom nao)\b|\b(?:khi nao|bao gio|hom nao) .*mua\b|\blan cuoi .*mua\b|\bcuando (?:compre|compramos)\b|\bultima vez que (?:compre|compramos)\b/;
const TREND = /\b(?:gone|going|go|went|goes) (?:up|down)\b|\bmore expensive\b|\bpricier\b|\bprice (?:rise|increase|hike)\b|\bgetting (?:dearer|cheaper)\b|貴咗|贵了|貴了|起價|加價|涨价|漲價|平咗|便宜了|降价|\btang gia\b|\b(?:dat|mac) hon\b|\blen gia\b|\bgiam gia\b|\b(?:ha|han) (?:subido|bajado)\b|\bmas caro\b|\bsubio\b/;
const THANKS = /^(?:thanks?(?: you)?(?: so much)?|thx|ty|cheers|great|ok(?:ay)?|cool|nice|多謝|多谢|唔該|谢谢|謝謝|cam on|cam on ban|gracias|muchas gracias|vale|perfecto)\b[!.\s]*$/;
const TAX = /\btax(?:es)?\b|稅|税|\bthue\b|\bimpuestos?\b/;
// The list, the kitchen and dinner.
const LIST = /\bwhat(?:'s| is) on (?:my|the|our) (?:shopping )?list\b|\b(?:show|read)(?: me)? (?:my|the|our) (?:shopping )?list\b|\bwhat do (?:i|we) (?:need|have to buy|still need)\b|^(?:my |the )?(?:shopping )?list\??$|清單(?:有|上面有|入面有)(?:咩|乜|啲咩|乜嘢)|要買(?:咩|乜|啲咩)|清单(?:上|里)?有(?:什么|啥|哪些)|要买(?:什么|啥|哪些)|\bdanh sach (?:co )?(?:gi|nhung gi)\b|\bcan mua (?:gi|nhung gi)\b|\bque (?:hay|tengo) en (?:la|mi) lista\b|\bque (?:necesito|tengo que) comprar\b|^(?:mi )?lista\??$/;
const ON_LIST = /\bon (?:my|the|our) (?:shopping )?list\b|\bin (?:my|the) list\b|清單(?:有冇|有無|入面有冇)|有冇.*清單|喺唔喺清單|清单(?:上|里)?有没有|有没有.*清单|在不在清单|在清单(?:上|里)?吗|\btrong danh sach\b|\besta en (?:la|mi) lista\b/;
const WHAT = /\bwhat\b|\bwhich\b|咩|乜|什么|什麼|啥|哪些|\bgi\b|\bque\b|\bcuales?\b|有冇|有没有/;
/** Keeping meals out, not what they came to: "how do I…" (not "how much"), keep track, add, scan. */
const DINING_HOW = /\bhow (?:do|can|to|should|would)\b|\b(?:track|log|record|add|enter|scan)\b|點樣記|点样记|怎麼記|怎么记|點記|记录|記錄|\btheo doi\b|\bghi (?:lai|chep)\b|\blam sao (?:ghi|luu|them)\b|\bcomo (?:anoto|registro|agrego|guardo|llevo)\b|\bregistrar\b|\banotar\b|\bagregar\b/;
const RETURN = /\breturn(?:s|ed|ing)?\b|\breturnable\b|\bsend (?:it )?back\b|\btake (?:it )?back\b|退貨|退货|退返|退番|退翻|可以退|退得|退咗|退掉|退款|\btra (?:lai )?hang\b|\bdoi tra\b|\btra lai duoc\b|\bdevolv\w*|\bdevolucion\w*/;
const HOW = /\bhow\b|點樣|点样|怎么|怎麼|怎樣|怎样|\blam sao\b|\bcach\b|\bcomo\b/;
const FREEZER_WORD = /\bfreezer\b|冰格|冷凍|冷冻|急凍|急冻|\bngan da\b|\btu dong\b|\bcongelador\b/;
const KITCHEN_WORD = /\bkitchen\b|\bfridge\b|\bat home\b|雪櫃|冰箱|廚房|厨房|屋企|家里|家裡|\btu lanh\b|\bbep\b|\bo nha\b|\bnevera\b|\brefri\w*|\bcocina\b|\ben casa\b/;
const USE_UP = /\bwhat (?:do|have) (?:i|we) (?:got|have)\b|\buse (?:up|first)\b|\bgoing (?:off|bad)\b/;
const RECIPES = /\bwhat (?:can|could|should|shall) (?:i|we) (?:make|cook|have for dinner)\b|\b(?:dinner|meal|recipe) ideas?\b|\bwhat(?:'s| is) for dinner\b|\bwhat to (?:cook|make)\b|(?:煮|整)(?:咩|乜|啲咩)|食(?:咩|乜)好|今晚食(?:咩|乜)|(?:做|煮)(?:什么|啥)|(?:吃|食)(?:什么|啥)|\bnau (?:mon )?gi\b|\ban gi\b|\bque (?:puedo|podemos) (?:cocinar|hacer|preparar)\b|\bque (?:cocino|hago de (?:cena|comer))\b/;

/** "add milk and eggs", "加牛奶落清單", "把鸡蛋加到清单", "thêm sữa", "agrega leche": the things, as typed. */
const ADDS: RegExp[] = [
  /^(?:please\s+)?(?:can you\s+)?(?:add|put)\s+(.+?)(?:\s+(?:to|on|onto|in|into)\s+(?:the\s+|my\s+|our\s+)?(?:shopping\s+)?list)?(?:\s+please)?$/i,
  /^(?:請|请|幫我|帮我)?(?:把|將|将)(.+?)(?:加|放)(?:落|入|到|进|進)(?:購物|购物)?(?:清單|清单)$/u,
  /^(?:請|请|幫我|帮我)?(?:加入|添加|加)(.+?)(?:(?:落|入|到|进|進|去)(?:購物|购物)?(?:清單|清单))?$/u,
  /^(?:thêm|them)\s+(.+?)(?:\s+(?:vào|vao)\s+(?:danh sách|danh sach).*)?$/i,
  /^(?:por favor\s+)?(?:agrega|añade|anade|agregar|añadir|anadir|apunta)\s+(.+?)(?:\s+a\s+(?:la|mi)\s+lista.*)?$/i,
];
const SPLIT = /\s*(?:,|，|、|;|；|和|同埋|同|及|&|\+)\s*|\s+(?:and|y|và|va)\s+/iu;
function readAdd(text: string): string[] | null {
  const t = text.trim().replace(/[?？!！.。]+$/u, '');
  for (const re of ADDS) {
    const m = re.exec(t);
    if (!m) continue;
    const said = m[1].trim();
    // "add a trip", "加價": not things for the list.
    if (!said || /^(?:to\b|it\b|them\b)|^(?:a |an )?(?:trip|receipt|budget|price)s?\b|home ?screen/i.test(said) || /^(?:價|价|埋|油)$/u.test(said)) return null;
    const parts = said.split(SPLIT).flatMap((x) => splitChinese(x) ?? [x])
      .map((x) => x.replace(/^(?:some|a|an|the|more|unos|unas|un|una|mas|más)\s+/i, '').trim()).filter((x) => x.length > 0 && x.length <= 60);
    return parts.length ? [...new Set(parts)].slice(0, 12) : null;
  }
  return null;
}

const HELLO = /^(?:hi|hello|hey|help|hola|ayuda|xin chao|chao|你好|您好|哈囉|哈啰|what can you do|what can i ask|ban lam duoc gi|co the hoi gi)[!?.\s]*$/;

/** An amount in the question: "$3.99", "3.99", "4 dollars", "3蚊9" isn't read. Cents, or null. */
export function readAmount(text: string): number | null {
  const f = fold(text).replace(/,(?=\d{3}\b)/g, '');
  const m = /\$\s*(\d+(?:[.,]\d{1,2})?)|(\d+[.,]\d{2})\b|(\d+(?:\.\d{1,2})?)\s*(?:dollars?|bucks|蚊|元|块|塊|đô|do la|dolares?)\b/.exec(f)
    ?? /(\d+(?:\.\d{1,2})?)\s*(?:蚊|元|块|塊)/.exec(f);
  if (!m) return null;
  const n = Number((m[1] ?? m[2] ?? m[3]).replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n * 100) : null;
}

/** What was asked about, when it isn't a thing in the trips: the words left after the question's own ("how much is saffron" → "saffron"). */
export function leftOver(text: string, periodSaid = ''): string | null {
  const f = fold(text).replace(periodSaid, ' ');
  if (HAN.test(f)) {
    const rest = f.replace(/上次|上一次|最近|嘅|的|係|是|幾多錢|幾錢|多少钱|多少錢|價錢|价钱|價格|价格|邊度|哪里|哪儿|最平|最便宜|便宜|買|买|幾時|什么时候|貴咗|贵了|平唔平|抵唔抵|我哋|我们|我|你|啲|嗎|吗|呢|呀|啊|㗎|[?？!！。，,\s]/g, '');
    return rest.length >= 1 && rest.length <= 12 ? rest : null;
  }
  const rest = (f.match(/[\p{L}\p{N}']+/gu) ?? []).filter((w) => !STOP.has(w) && !/^\d/.test(w));
  const s = rest.join(' ');
  return s.length >= 2 && s.length <= 40 ? s : null;
}

/**
 * The question, read: what it asks, about which thing, shop, kind and time. "none" when it isn't a question about
 * the trips (then chat-help.ts looks for a "how do I…?"); questions about prices are read first, then spending.
 */
export function readAsk(text: string, known: Known, today: string): Ask {
  const f = fold(text);
  if (!f) return { q: 'none' };
  if (HELLO.test(f)) return { q: 'hello' };
  if (THANKS.test(f)) return { q: 'thanks' };
  // "How do I keep track of eating out?", "add a restaurant receipt": how to, not what was spent (chat-help.ts).
  if (DINING.test(f) && DINING_HOW.test(f)) return { q: 'none' };
  // What can still go back, or when one thing can (before adding: "take back" isn't "add").
  if (RETURN.test(f)) { const item = findItem(text, known.items); return item ? { q: 'return_item', item } : { q: 'returns' }; }
  const adding = readAdd(text);
  if (adding) return { q: 'add', names: adding };
  const onList = findItem(text, [...(known.listed ?? []), ...known.items]);
  if (onList && ON_LIST.test(f)) return { q: 'on_list', item: onList };
  if (LIST.test(f)) return { q: 'list' };
  if (RECIPES.test(f)) return { q: 'recipes' };
  if (!HOW.test(f) && WHAT.test(f) && FREEZER_WORD.test(f)) return { q: 'freezer' };
  if (!HOW.test(f) && ((WHAT.test(f) && KITCHEN_WORD.test(f)) || USE_UP.test(f))) return { q: 'kitchen' };
  const { p, said } = readPeriod(text, today);
  const item = findItem(text, known.items);
  const cents = readAmount(text);
  const priceLike = PRICE.test(f) || CHEAP.test(f) || LAST.test(f) || TREND.test(f);

  if (item && cents !== null && (GOOD.test(f) || PRICE.test(f) || /\?|？$/.test(text.trim()))) return { q: 'good_price', item, cents };
  if (item && TREND.test(f)) return { q: 'trend', item };
  if (item && LAST.test(f)) return { q: 'last', item };
  if (item && CHEAP.test(f)) return { q: 'cheapest', item };
  if (DINING.test(f) && (SPEND.test(f) || PRICE.test(f) || p || /\?|？$/.test(text.trim()))) return { q: 'dining', period: p };
  if (MOST.test(f)) return { q: 'top_items', period: p };
  if (TAX.test(f) && (SPEND.test(f) || PRICE.test(f) || p || /\bpaid\b|\bpay\b|俾咗|付了|\btra\b|\bpague\b/.test(f))) return { q: 'tax', period: p };
  if (SPEND.test(f)) {
    // A shop by its whole name, else the thing, else a shop by its first word ("whole milk" isn't Whole Foods).
    const store = findStore(text, known.stores, false) ?? (item ? null : findStore(text, known.stores));
    if (store) return { q: 'spent', period: p, store };
    if (item) return { q: 'spent', period: p, item };
    const kind = KINDS.find(([re]) => re.test(f));
    return kind ? { q: 'spent', period: p, category: kind[1] } : { q: 'spent', period: p };
  }
  if (item && PRICE.test(f)) return { q: 'price', item };
  // "How much at Costco this month?": a shop and a time with how much is spending.
  if (PRICE.test(f) && p) { const store = findStore(text, known.stores); if (store || !item) return store ? { q: 'spent', period: p, store } : { q: 'spent', period: p }; }
  if (priceLike && !item && !/\b(?:app|homehub|this)\b|呢個|这个|ung dung|\bla app\b|\besta app\b/.test(f)) return { q: 'unknown_item', said: leftOver(text, said) };
  // Just a thing's name: what it cost and where.
  if (item && fold(item).length >= f.replace(/[?？!.。\s]/g, '').length - 3) return { q: 'price', item };
  return { q: 'none' };
}
