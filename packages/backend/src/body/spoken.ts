import type { VoiceLanguage } from '../system/voice-bridge';
import type { Answer, QuestionDef } from './daily';

/**
 * A spoken answer to the daily question (docs/WELLBEING_PLAN.md, part 2): "三杯", "ba ly", "six glasses", "半個鐘",
 * "một tiếng", "雞蛋同豆腐", "trứng", "eggs and chicken", "瞓得好", "冇", "not me". Read by rules, in English,
 * Cantonese, Mandarin and Vietnamese, as the speaker heard it (SenseVoice may write digits: "3杯").
 *
 * Only a short answer that is the answer counts: once the number, its unit and filler words are taken out, almost
 * nothing may be left, so "開兩盞燈" or "turn on the kitchen light" said while it waits is a command, not "2".
 * "Not me" (唔係我, 不是我, không phải tôi) says the question was for someone else.
 */

export type Spoken = { answer: Answer } | { notMe: true };

const NOT_ME = /^(?:(?:it'?s\s+)?not\s+me|wrong\s+person)$|唔係我|不是我|唔係佢|không phải (?:tôi|tui|em|con|mình|bà|ông)/i;

// ── Numbers ──────────────────────────────────────────────────────

const ZH_DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const EN_NUMBERS: Record<string, number> = {
  zero: 0, no: 0, none: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
/** With their accents: without them, bà (grandma) would be ba (three). */
const VI_NUMBERS: Record<string, number> = {
  'không': 0, 'một': 1, 'mốt': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'tư': 4, 'năm': 5, 'lăm': 5, 'sáu': 6, 'bảy': 7, 'tám': 8, 'chín': 9,
};
const VI_TEN = new Set(['mười', 'mươi']);

/** Vietnamese without its accents ("bốn" → "bon"), đ as d. */
const plainVi = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

/** 十二 → 12, 三 → 3, 二十 → 20, 廿五 → 25; null if it isn't one. */
function chineseNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  const t = s.replace(/^廿/, '二十');
  const m = /^([一二兩两三四五六七八九])?十([一二三四五六七八九])?$/.exec(t);
  if (m) return (m[1] ? ZH_DIGITS[m[1]] : 1) * 10 + (m[2] ? ZH_DIGITS[m[2]] : 0);
  return t.length === 1 && t in ZH_DIGITS ? ZH_DIGITS[t] : null;
}

/** "twenty five" / "45" → 45; "hai mươi lăm" → 25; the first number in a list of words, and how many words it took. */
function wordsNumber(words: string[], lang: 'en' | 'vi'): { n: number; at: number; len: number } | null {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^\d+$/.test(w)) return { n: Number(w), at: i, len: 1 };
    if (lang === 'en' && w in EN_NUMBERS && !['a', 'an', 'no'].includes(w)) {
      let n = EN_NUMBERS[w], len = 1;
      const next = words[i + 1]?.replace(/-/g, '');
      if (n >= 20 && next && next in EN_NUMBERS && EN_NUMBERS[next] < 10 && EN_NUMBERS[next] > 0) { n += EN_NUMBERS[next]; len = 2; }
      return { n, at: i, len };
    }
    if (lang === 'vi' && (w in VI_NUMBERS || VI_TEN.has(w))) {
      // mười, mười lăm, hai mươi, hai mươi lăm
      let n = VI_NUMBERS[w] ?? 10, len = 1;
      if (!VI_TEN.has(w) && VI_TEN.has(words[i + 1] ?? '')) { n *= 10; len = 2; }
      if (n >= 10) {
        const u = words[i + len] ?? '';
        if (VI_NUMBERS[u] > 0) { n += VI_NUMBERS[u]; len++; }
      }
      return { n, at: i, len };
    }
  }
  return null;
}

// ── Words that may be left over ──────────────────────────────────

/** Filler and the question's own words: what may be said around an answer ("I had about six glasses", "大概三杯啦"). */
const EN_FILLER = new Set(['i', 'had', 'have', 'drank', 'drink', 'ate', 'about', 'around', 'maybe', 'like', 'just', 'only', 'yesterday', 'today',
  'this', 'morning', 'last', 'night', 'of', 'water', 'glasses', 'glass', 'cups', 'cup', 'servings', 'serving', 'and', 'some', 'with', 'for', 'did',
  'minutes', 'minute', 'mins', 'min', 'hours', 'hour', 'half', 'walked', 'walking', 'it', 'was', 'um', 'uh', 'ok', 'okay', 'yeah', 'the', 'or',
  'so', 'a', 'an', 'out', 'more', 'than', 'plus', 'over', 'slept', 'sleep', 'pretty', 'really', 'very', 'quite', 'not', 'too', 'bad', 'well']);
const VI_FILLER = new Set(['toi', 'tui', 'em', 'con', 'minh', 'ba', 'ong', 'da', 'vang', 'khoang', 'chung', 'tam', 'co', 'uong', 'an', 'hom', 'qua',
  'nay', 'sang', 'toi', 'ly', 'coc', 'nuoc', 'phan', 'phut', 'tieng', 'gio', 'nua', 'roi', 'a', 'nhe', 'nha', 'thoi', 'va', 'voi', 'duoc', 'di', 'bo',
  'tap', 'hon', 'ngu', 'thi', 'cung', 'lam', 'qua', 'mot', 'chut', 'it', 'nhieu']);
/** Characters that may be left in Chinese once the answer is out: units, particles, "yesterday", "I", "about". */
const ZH_FILLER = /[我咗了過过喇啦呀啊吖呢囉咯噃嘅的就都有冇大概約约左右差唔多不多杯碗份個个次條条琴昨今日天晚朝早水飲饮喝食吃行路走運动運動做打太極极拳分鐘钟小時时鐘头頭半同和及仲重仔下吓兩啲些得瞓睡很好幾几吖嘢已經经]/g;

const leftOver = (lang: VoiceLanguage, rest: string): boolean => {
  if (lang === 'yue' || lang === 'zh') return rest.replace(ZH_FILLER, '').replace(/[\s,，。.!！?？、]/g, '').length <= 1;
  const words = rest.toLowerCase().split(/[\s,.!?]+/).filter(Boolean);
  const filler = lang === 'vi' ? VI_FILLER : EN_FILLER;
  return words.filter((w) => !filler.has(lang === 'vi' ? plainVi(w) : w)).length <= 1;
};

// ── Each kind of answer ──────────────────────────────────────────

const NONE_EN = /^(?:no|none|nope|nothing|zero|not really|no i didn'?t|i didn'?t|not at all|not any)$/i;
const NONE_ZH = /^(?:冇|冇呀|冇喎|冇啊|冇食|冇飲|冇做|冇行|没有|沒有|没|沒|没吃|没喝|没做|唔算有|冇乜|一杯都冇|一啲都冇)$/;
const NONE_VI = /^(?:khong|khong co|chua|khong a|khong uong|khong an|khong tap|khong co gi)$/;

function isNone(t: string, lang: VoiceLanguage): boolean {
  if (lang === 'yue' || lang === 'zh') return NONE_ZH.test(t.replace(/[\s,，。.!！?？]/g, ''));
  if (lang === 'vi') return NONE_VI.test(plainVi(t.toLowerCase()).replace(/[.,!?]/g, '').trim());
  return NONE_EN.test(t.replace(/[.,!?]/g, '').trim());
}

/** The number in an answer, if the rest is only units and filler. */
function numberIn(t: string, lang: VoiceLanguage): number | null {
  if (lang === 'yue' || lang === 'zh') {
    const m = /\d+|[廿零〇一二兩两三四五六七八九十]+/.exec(t);
    if (!m) return null;
    const n = chineseNumber(m[0]);
    return n !== null && leftOver(lang, t.slice(0, m.index) + t.slice(m.index + m[0].length)) ? n : null;
  }
  const words = t.toLowerCase().replace(/[.,!?]/g, ' ').split(/\s+/).filter(Boolean);
  const found = wordsNumber(words, lang === 'vi' ? 'vi' : 'en');
  if (!found) return null;
  const rest = [...words.slice(0, found.at), ...words.slice(found.at + found.len)].join(' ');
  return leftOver(lang, rest) ? found.n : null;
}

/** Minutes: "45", "半個鐘", "一個鐘", "一個半鐘", "half an hour", "an hour and a half", "nửa tiếng", "một tiếng rưỡi". */
function minutesIn(t: string, lang: VoiceLanguage): number | null {
  const s = t.toLowerCase();
  if (lang === 'yue' || lang === 'zh') {
    const c = s.replace(/[\s,，。.!！?？]/g, '');
    if (/^(?:大概|差唔多|約|约)?半(?:個|个)?(?:鐘|钟|小時|小时|鐘頭|钟头)/.test(c)) return 30;
    const h = /(\d+|[一二兩两三四五六七八九十]+)(?:個|个)?(半)?(?:鐘|钟|小時|小时|鐘頭|钟头)(半)?/.exec(c);
    if (h) {
      const n = chineseNumber(h[1]);
      const rest = c.slice(0, h.index) + c.slice(h.index + h[0].length);
      if (n !== null && n <= 10 && leftOver(lang, rest)) return n * 60 + (h[2] || h[3] ? 30 : 0);
    }
  } else if (lang === 'vi') {
    if (/nửa (?:tiếng|giờ)/.test(s)) return 30;
    const h = /(?:^|\s)(\d+|một|hai|ba) (?:tiếng|giờ)( rưỡi)?(?:\s|$)/.exec(s);
    if (h) return (/^\d+$/.test(h[1]) ? Number(h[1]) : VI_NUMBERS[h[1]]) * 60 + (h[2] ? 30 : 0);
  } else {
    if (/\bhalf an hour\b/.test(s)) return 30;
    const h = /\b(an|one|two|three|\d+)(?: and a half)? hours?( and a half)?\b/.exec(s);
    if (h) return (h[1] === 'an' ? 1 : /^\d+$/.test(h[1]) ? Number(h[1]) : EN_NUMBERS[h[1]]) * 60 + (/and a half/.test(h[0]) ? 30 : 0);
  }
  return numberIn(t, lang);
}

const YES = { yue: /^(?:有|有呀|有啊|有做|有練|有练|係|係呀|做咗|練咗|有喇)$/, zh: /^(?:有|有的|是|是的|做了|练了|有啊|对)$/ };
const NO = { yue: /^(?:冇|冇呀|冇做|冇練|未|未呀|冇喎)$/, zh: /^(?:没有|沒有|没|没做|没练|还没|不是)$/ };
const YES_VI = /^(?:co|co a|vang|da|da co|co tap|co lam|roi|co roi|u)$/;
const NO_VI = /^(?:khong|khong a|chua|khong co|khong tap|da khong)$/;
const YES_EN = /^(?:yes|yeah|yep|yup|i did|yes i did|sure|i have|done)$/;
const NO_EN = /^(?:no|nope|i didn'?t|no i didn'?t|not really|nah)$/;

function yesNo(t: string, lang: VoiceLanguage): boolean | null {
  if (lang === 'yue' || lang === 'zh') {
    const c = t.replace(/[\s,，。.!！?？]/g, '');
    return YES[lang].test(c) ? true : NO[lang].test(c) ? false : null;
  }
  if (lang === 'vi') { const p = plainVi(t.toLowerCase()).replace(/[.,!?]/g, '').trim(); return YES_VI.test(p) ? true : NO_VI.test(p) ? false : null; }
  const p = t.toLowerCase().replace(/[.,!?]/g, '').trim();
  return YES_EN.test(p) ? true : NO_EN.test(p) ? false : null;
}

function sleepIn(t: string, lang: VoiceLanguage): 'well' | 'ok' | 'badly' | null {
  if (lang === 'yue' || lang === 'zh') {
    const c = t.replace(/[\s,，。.!！?？]/g, '');
    // Room for the hours too: 麻麻地，大概六個半鐘.
    if (c.length > 12) return null;
    if (/唔好|不好|差|瞓唔着|瞓唔著|睡不着|睡不好|失眠|唔夠|不够/.test(c)) return 'badly';
    if (/麻麻|一般|還可以|还可以|普通|OK|ok|幾好|几好|都得|還行|还行/.test(c)) return 'ok';
    if (/好|甜|夠|够/.test(c)) return 'well';
    return null;
  }
  const s = (lang === 'vi' ? plainVi(t.toLowerCase()) : t.toLowerCase()).replace(/[.,!?]/g, '').trim();
  if (s.split(/\s+/).length > 9) return null;
  if (lang === 'vi') {
    if (/khong ngon|te|mat ngu|khong ngu duoc|kho ngu|kem/.test(s)) return 'badly';
    if (/tam|binh thuong|cung duoc|tam duoc/.test(s)) return 'ok';
    return /ngon|tot|ngu ngon|ngu tot/.test(s) ? 'well' : null;
  }
  if (/\b(?:bad|badly|poorly|terrible|awful|not (?:well|good|great)|didn'?t sleep|couldn'?t sleep)\b/.test(s)) return 'badly';
  if (/\b(?:ok|okay|so so|so-so|alright|all right|fine|not bad)\b/.test(s)) return 'ok';
  return /\b(?:well|good|great|fine|really well|very well)\b/.test(s) ? 'well' : null;
}

/** Hours of sleep said with a sleep answer: "七個鐘", "六個半鐘", "bảy tiếng", "about seven hours", "8 and a half hours". */
function sleepHoursIn(t: string, lang: VoiceLanguage): number | null {
  const s = t.toLowerCase();
  let n: number | null = null;
  let half = false;
  if (lang === 'yue' || lang === 'zh') {
    const h = /(\d+|[一二兩两三四五六七八九十]+)(?:個|个)?(半)?(?:鐘|钟|小時|小时|鐘頭|钟头)(半)?/.exec(s.replace(/[\s,，。.!！?？]/g, ''));
    if (h) { n = chineseNumber(h[1]); half = !!(h[2] || h[3]); }
  } else if (lang === 'vi') {
    const h = /(?:^|\s)(\d+|mười|một|hai|ba|bốn|năm|sáu|bảy|tám|chín) (?:tiếng|giờ)( rưỡi)?(?:\s|$|[.,!?])/.exec(s);
    if (h) { n = /^\d+$/.test(h[1]) ? Number(h[1]) : h[1] === 'mười' ? 10 : VI_NUMBERS[h[1]] ?? null; half = !!h[2]; }
  } else {
    const h = /\b(\d+|[a-z]+)( and a half)? hours?( and a half)?\b/.exec(s);
    if (h) { n = /^\d+$/.test(h[1]) ? Number(h[1]) : EN_NUMBERS[h[1]] ?? null; half = !!(h[2] || h[3]); }
  }
  if (n === null) return null;
  const hours = n + (half ? 0.5 : 0);
  return hours >= 1 && hours <= 14 ? hours : null;
}

/** Each food's words, longest first where one holds another (豆腐 before 豆, protein shake before shake). */
const FOOD_WORDS: [string, RegExp][] = [
  ['tofu', /豆腐|đậu (?:hũ|phụ)|dau (?:hu|phu)|\btofu\b/i],
  ['milk', /牛奶|豆漿|豆浆|鮮奶|sữa đậu nành|sua dau nanh|\b(?:soy )?milk\b|(?:^|\s)sữa(?!\s*(?:chua|protein))(?:\s|$)/i],
  ['yogurt', /乳酪|酸奶|優格|sữa chua|sua chua|\byog(?:h)?urt\b/i],
  ['shake', /蛋白粉|奶昔|sữa protein|\bprotein (?:shake|powder)\b|\bshake\b/i],
  ['egg', /雞蛋|鸡蛋|蛋|trứng|trung\b|\beggs?\b/i],
  ['fish', /魚肉|鱼肉|魚|鱼|海鮮|海鲜|蝦|虾|蟹|(?:^|\s)cá(?:\s|$)|tôm|hải sản|\b(?:fish|seafood|shrimp|prawns?|salmon|tuna)\b/i],
  ['chicken', /雞肉|鸡肉|雞|鸡|(?:^|\s)gà(?:\s|$)|\bchicken\b/i],
  ['cha_lua', /扎肉|chả lụa|giò lụa|cha lua|gio lua/i],
  ['meat', /叉燒|叉烧|燒鵝|烧鹅|燒肉|烧肉|臘腸|腊肠|香腸|香肠|豬|猪|牛肉|牛腩|牛|腩|肉|thịt|heo|(?:^|\s)bò(?:\s|$)|鴨|鸭|vịt|\b(?:pork|beef|meat|steak|lamb|duck)\b/i],
  ['cheese', /芝士|奶酪|起司|phô mai|pho mai|\bcheese\b/i],
  ['nuts', /果仁|坚果|堅果|花生|杏仁|核桃|(?:các loại )?hạt|đậu phộng|\b(?:nuts?|peanuts?|almonds?|seeds?|walnuts?)\b/i],
  ['oats', /燕麥|燕麦|麥皮|麦片|yến mạch|yen mach|\boats?(?:meal)?\b|\bporridge\b/i],
  ['rice', /白飯|白饭|米飯|米饭|炒飯|炒饭|飯|饭|粥|河粉|米粉|米線|米线|瀨粉|麵|麪|面条|面條|拉面|意粉|cơm|phở|bún|hủ tiếu|(?<!bánh )mì\b|\b(?:rice|noodles?|congee|pasta|spaghetti|ramen|udon|pho)\b/i],
  ['berries', /莓|藍莓|蓝莓|士多啤梨|dâu|việt quất|\b(?:berries|blueberries|strawberries|raspberries)\b/i],
  ['grains', /全麥|全麦|糙米|全穀|全谷|紅米|gạo lứt|ngũ cốc|\b(?:whole ?grains?|brown rice|whole wheat|wholemeal)\b/i],
  ['beans', /豆|đậu|\b(?:beans?|lentils?|chickpeas?)\b/i],
];

/** Joining words between foods: 同, 和, 仲有, "and", "với". */
const ZH_JOIN = /同埋|仲有|還有|还有|同|和|及|加|、|，|,|\s/g;

function foodsIn(t: string, offered: readonly string[], lang: VoiceLanguage): string[] | null {
  let rest = t;
  const found: string[] = [];
  // Brown rice is whole grains when that's asked about (fibre), rice otherwise.
  const words = offered.includes('grains') ? [...FOOD_WORDS].sort((a, b) => Number(b[0] === 'grains') - Number(a[0] === 'grains')) : FOOD_WORDS;
  for (const [key, re] of words) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    if (g.test(rest)) {
      rest = rest.replace(g, ' ');
      if (offered.includes(key)) found.push(key);
    }
  }
  if (!found.length) return null;
  const left = lang === 'yue' || lang === 'zh' ? rest.replace(ZH_JOIN, '') : rest.replace(/\b(?:and|with|plus|some|a|an|bit of|little|và|với|với lại|một ít|chút)\b/gi, ' ');
  return leftOver(lang, left) ? found : null;
}

/**
 * The foods named anywhere in a longer sentence ("for lunch I had rice with fish", 早餐食咗兩隻蛋同一碗粥), of those
 * `offered`, with no check on what else was said: for saying a whole meal (body/said-meal.ts), which checks that itself.
 */
export function foodsNamed(t: string, offered: readonly string[]): string[] {
  let rest = t;
  const found: string[] = [];
  for (const [key, re] of FOOD_WORDS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    if (g.test(rest)) {
      rest = rest.replace(g, ' ');
      if (offered.includes(key)) found.push(key);
    }
  }
  return found;
}

/** The answer in what was said, "not me", or null if it isn't an answer to this question. */
export function readSpoken(q: QuestionDef, text: string, lang: VoiceLanguage): Spoken | null {
  const t = text.trim().replace(/[。.!！]+$/, '');
  if (!t || t.length > 60) return null;
  if (NOT_ME.test(lang === 'vi' ? t.toLowerCase() : t)) return { notMe: true };
  switch (q.kind) {
    case 'foods': {
      if (isNone(t, lang)) return { answer: { none: true } };
      const foods = foodsIn(t, q.foods ?? [], lang);
      return foods ? { answer: { foods } } : null;
    }
    case 'count': {
      if (isNone(t, lang)) return { answer: { n: 0 } };
      const n = numberIn(t, lang);
      return n !== null && n <= 40 ? { answer: { n: Math.min(n, q.max ?? 12) } } : null;
    }
    case 'minutes': {
      if (isNone(t, lang)) return { answer: { minutes: 0 } };
      const n = minutesIn(t, lang);
      return n !== null && n <= 600 ? { answer: { minutes: n } } : null;
    }
    case 'yesno': { const y = yesNo(t, lang); return y === null ? null : { answer: { yes: y } }; }
    case 'sleep': {
      const s = sleepIn(t, lang);
      if (!s) return null;
      const hours = sleepHoursIn(t, lang);
      return { answer: hours === null ? { sleep: s } : { sleep: s, hours } };
    }
    case 'amount': {
      if (isNone(t, lang)) return { answer: { n: 0 } };
      const n = numberIn(t, lang);
      return n !== null && n <= 20 ? { answer: { n: Math.min(n, 2) } } : null;
    }
    case 'scale': { const n = numberIn(t, lang); return n !== null && n >= 1 && n <= 5 ? { answer: { n } } : null; }
  }
}
