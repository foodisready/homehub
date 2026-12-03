// An answer written for Chat, rewritten to be read aloud by a speaker in its language. Speech voices
// read "40°F" as "40 F", so temperatures, percentages and numbers are written out in words, the way the
// voice bridge writes its own answers: 華氏四十度, 百分之三十, bốn mươi độ F.
import { spokenDegrees } from './questions';
import type { QuestionLang } from './native-questions';

const DIGITS = '零一二三四五六七八九';

/** A number as written to be read in Chinese: 二, 十二, 四十五, 一百零五, 零下三. */
export function chineseNumber(n: number): string {
  if (n < 0) return '零下' + chineseNumber(-n);
  if (n < 10) return DIGITS[n];
  if (n < 100) {
    const tens = Math.floor(n / 10), units = n % 10;
    return (tens === 1 ? '' : DIGITS[tens]) + '十' + (units ? DIGITS[units] : '');
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100), rest = n % 100;
    const tail = !rest ? '' : rest < 10 ? '零' + DIGITS[rest] : (rest < 20 ? '一' : '') + chineseNumber(rest);
    return DIGITS[hundreds] + '百' + tail;
  }
  return String(n);
}

const VI_UNITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

/** A number as said in Vietnamese: "mười lăm", "bốn mươi mốt", "âm hai". */
export function vietnameseNumber(n: number): string {
  if (n < 0) return 'âm ' + vietnameseNumber(-n);
  if (n < 10) return VI_UNITS[n];
  if (n < 20) return 'mười' + (n === 10 ? '' : n === 15 ? ' lăm' : ` ${VI_UNITS[n - 10]}`);
  if (n < 100) {
    const tens = Math.floor(n / 10), units = n % 10;
    return `${VI_UNITS[tens]} mươi${!units ? '' : units === 1 ? ' mốt' : units === 5 ? ' lăm' : ` ${VI_UNITS[units]}`}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100), rest = n % 100;
    return `${VI_UNITS[hundreds]} trăm${!rest ? '' : rest < 10 ? ` lẻ ${VI_UNITS[rest]}` : ` ${vietnameseNumber(rest)}`}`;
  }
  return String(n);
}

const TEMPERATURE = /(−|-)?(\d+)°([FC])/g;

/**
 * Temperatures written as Chinese and Vietnamese write them, and as the speaker says them: the scale
 * once, with the first ("華氏68度…74度", "68 độ F…74 độ"); below zero 零下 or âm. English keeps 68°F.
 */
export function writtenDegrees(text: string, lang: QuestionLang | 'en'): string {
  if (lang === 'en') return text;
  let first = true;
  return text.replace(TEMPERATURE, (_m, minus: string | undefined, n: string, unit: string) => {
    const once = first;
    first = false;
    if (lang === 'vi') return `${minus ? 'âm ' : ''}${n} độ${once ? ` ${unit}` : ''}`;
    const scale = !once ? '' : unit === 'F' ? (lang === 'yue' ? '華氏' : '华氏') : (lang === 'yue' ? '攝氏' : '摄氏');
    return `${scale}${minus ? '零下' : ''}${n}度`;
  });
}

// Rooms in English, as the Cantonese and Mandarin voices can say them ([pattern, Cantonese, Mandarin]).
const ROOMS_SAID: [RegExp, string, string][] = [
  [/\bmaster bedroom\b/gi, '主人房', '主卧'], [/\bliving room\b|\bfamily room\b|\blounge\b/gi, '客廳', '客厅'],
  [/\bdining room\b/gi, '飯廳', '饭厅'], [/\bbedroom\b/gi, '睡房', '卧室'], [/\bkitchen\b/gi, '廚房', '厨房'],
  [/\bpatio\b|\bbackyard\b|\bgarden\b|\bdeck\b/gi, '後院', '后院'], [/\boffice\b|\bstudy\b/gi, '書房', '书房'],
  [/\bgarage\b/gi, '車房', '车库'], [/\bbasement\b/gi, '地庫', '地下室'], [/\bbathroom\b/gi, '浴室', '浴室'],
];

/**
 * What a Cantonese or Mandarin voice can't say, said another way. It skips English words and some
 * characters, so "喺 Kitchen & Patio Sonos 播緊Beyond嘅「真的愛妳」。" came out as 喺…播緊…嘅「真的愛」, sounding
 * cut off (2026-12-03). Rooms are said in Chinese, a speaker as 喇叭 (音箱), 妳 as 你; a singer or title in
 * English letters, which it can't say at all, is left out or said as "the song you asked for".
 */
function sayableInChinese(text: string, yue: boolean): string {
  let t = text;
  for (const [re, y, z] of ROOMS_SAID) t = t.replace(re, yue ? y : z);
  return t
    // 廚房 & 後院 Sonos → 廚房同後院喇叭
    .replace(/([\u3400-\u9fff])\s*(?:&|\band\b)\s*(?=[\u3400-\u9fff])/g, `$1${yue ? '同' : '和'}`)
    // Sonos 喇叭 is 喇叭, not 喇叭喇叭.
    .replace(/\s*\b(?:sonos|speakers?)\b\s*(喇叭|音箱|音響|音响)?/gi, (_m, word: string | undefined) => word ?? (yue ? '喇叭' : '音箱'))
    // An English singer before 嘅 (的) and a title: Beyond嘅「真的愛妳」 → 「真的愛妳」.
    .replace(/[A-Za-z][A-Za-z0-9 .'’&-]*(?:嘅|的)(?=「)/g, '')
    // A title with no Chinese in it can't be said: the song asked for.
    .replace(/「[^「」\u3400-\u9fff]*」/g, yue ? '你要嘅歌' : '你要的歌')
    .replace(/妳/g, '你')
    .replace(/\s+(?=[\u3400-\u9fff「」，。])|(?<=[\u3400-\u9fff「」，。])\s+/g, '');
}

/** `text` as a speaker should read it in `lang`. The unit is said once, with the first temperature. */
export function spokenAnswer(text: string, lang: QuestionLang | 'en'): string {
  if (lang === 'en') return spokenDegrees(text);
  let first = true;
  const temps = (say: (n: number, unit: string, first: boolean) => string) => (_m: string, minus: string | undefined, n: string, unit: string) => {
    const out = say((minus ? -1 : 1) * Number(n), unit, first);
    first = false;
    return out;
  };

  if (lang === 'vi') {
    return text
      .replace(TEMPERATURE, temps((n, unit, once) => `${vietnameseNumber(n)} độ${once ? ` ${unit}` : ''}`))
      .replace(/(\d+)%/g, (_m, n: string) => `${vietnameseNumber(Number(n))} phần trăm`)
      .replace(/\d+/g, (n) => vietnameseNumber(Number(n)));
  }

  const yue = lang === 'yue';
  const fahrenheit = yue ? '華氏' : '华氏';
  return sayableInChinese(text, yue)
    // A city in English letters ("New York：") is beyond a Chinese voice, and slows it badly: left unsaid.
    .replace(/^[A-Za-z][A-Za-z .'-]*：/, '')
    .replace(TEMPERATURE, temps((n, unit, once) => `${once && unit === 'F' ? fahrenheit : ''}${chineseNumber(n)}度`))
    .replace(/(\d+)%/g, (_m, n: string) => `百分之${chineseNumber(Number(n))}`)
    // 2點 is 兩點 (两点); 8點05分 is 八點零五分.
    .replace(/(\d+)(點|点)/g, (_m, n: string, dian: string) => `${n === '2' ? (yue ? '兩' : '两') : chineseNumber(Number(n))}${dian}`)
    .replace(/(\d+)分/g, (_m, n: string) => `${n.length === 2 && n[0] === '0' ? '零' : ''}${chineseNumber(Number(n))}分`)
    .replace(/\d+/g, (n) => chineseNumber(Number(n)));
}

/**
 * One sentence said over and over, written once: speech recognition can write "Good night." twice or four
 * times ("Good night. Good night."). Only when every sentence is the same; anything else is left as it is.
 */
export function saidOnce(text: string): string {
  const parts = text.trim().split(/(?<=[.!?。！？])\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return text;
  const key = (p: string) => p.toLowerCase().replace(/[\s.!?,，。！？]+/g, '');
  return key(parts[0]) && parts.every((p) => key(p) === key(parts[0])) ? parts[0] : text;
}
