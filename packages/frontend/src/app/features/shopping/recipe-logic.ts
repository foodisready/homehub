/**
 * The recipe card's plain logic (recipe-sheet.component.ts): its words in the language chosen, how a dish looks,
 * timers, and where to watch it made. Tested without Angular (recipe-logic.spec.ts).
 */
export type RecipeLang = 'en' | 'yue' | 'zh' | 'vi';
export interface Words { en: string; yue: string; zh: string; vi: string }

/** HomeHub's order: English, then Cantonese, Mandarin, Vietnamese; each named as it names itself. */
export const RECIPE_LANGS: { id: RecipeLang; name: string; tag: string }[] = [
  { id: 'en', name: 'English', tag: 'en' },
  { id: 'yue', name: '粵語', tag: 'zh-Hant-HK' },
  { id: 'zh', name: '普通话', tag: 'zh-Hans' },
  { id: 'vi', name: 'Tiếng Việt', tag: 'vi' },
];

/** The card's own words, in each language: an elder reading 粵語 sees 材料, not "Ingredients". */
const UI = {
  ingredients: { en: 'Ingredients', yue: '材料', zh: '材料', vi: 'Nguyên liệu' },
  steps: { en: 'How to make it', yue: '做法', zh: '做法', vi: 'Cách làm' },
  pantry: { en: 'From the pantry', yue: '屋企常備', zh: '家里常备', vi: 'Có sẵn trong bếp' },
  kitchen: { en: 'You have it', yue: '屋企有', zh: '家里有', vi: 'Đã có' },
  useSoon: { en: 'Use soon', yue: '要快啲用', zh: '要尽快用', vi: 'Dùng sớm' },
  list: { en: 'On the list', yue: '喺清單', zh: '在清单上', vi: 'Trong danh sách' },
  need: { en: 'To buy', yue: '要買', zh: '要买', vi: 'Cần mua' },
  optional: { en: 'optional', yue: '可有可無', zh: '可选', vi: 'tùy thích' },
  serves: { en: 'Serves {n}', yue: '{n}人份', zh: '{n}人份', vi: '{n} người ăn' },
  minutes: { en: '{n} min', yue: '{n}分鐘', zh: '{n}分钟', vi: '{n} phút' },
  hours: { en: '{h} hr {m} min', yue: '{h}個鐘{m}分', zh: '{h}小时{m}分', vi: '{h} giờ {m} phút' },
  hoursOnly: { en: '{h} hr', yue: '{h}個鐘', zh: '{h}小时', vi: '{h} giờ' },
  prepCook: { en: '{prep} prep · {cook} cooking', yue: '準備{prep} · 煮{cook}', zh: '准备{prep} · 烹饪{cook}', vi: 'Sơ chế {prep} · Nấu {cook}' },
  have: { en: 'You have {n} of {of}', yue: '{of}樣有{n}樣', zh: '{of}样有{n}样', vi: 'Có {n}/{of} món' },
  haveAll: { en: 'You have everything', yue: '材料齊晒', zh: '材料齐了', vi: 'Đủ nguyên liệu' },
  addMissing: { en: 'Add {n} to the list', yue: '加{n}樣去清單', zh: '把{n}样加到清单', vi: 'Thêm {n} món vào danh sách' },
  added: { en: 'Added to the list', yue: '已加去清單', zh: '已加到清单', vi: 'Đã thêm vào danh sách' },
  tip: { en: 'Tip', yue: '貼士', zh: '小贴士', vi: 'Mẹo' },
  start: { en: 'Start cooking', yue: '開始煮', zh: '开始做', vi: 'Bắt đầu nấu' },
  next: { en: 'Next', yue: '下一步', zh: '下一步', vi: 'Tiếp' },
  back: { en: 'Back', yue: '上一步', zh: '上一步', vi: 'Trước' },
  stepOf: { en: 'Step {n} of {of}', yue: '第{n}步，共{of}步', zh: '第{n}步，共{of}步', vi: 'Bước {n}/{of}' },
  stepN: { en: 'Step {n}', yue: '第{n}步', zh: '第{n}步', vi: 'Bước {n}' },
  timer: { en: 'Timer {t}', yue: '計時 {t}', zh: '计时 {t}', vi: 'Hẹn giờ {t}' },
  timeUp: { en: 'Time’s up', yue: '夠鐘喇', zh: '时间到', vi: 'Hết giờ' },
  madeIt: { en: 'We made it', yue: '煮咗喇', zh: '做好了', vi: 'Đã nấu xong' },
  madeToday: { en: 'Made today', yue: '今日煮咗', zh: '今天做了', vi: 'Hôm nay đã nấu' },
  enjoy: { en: 'Enjoy your meal!', yue: '慢慢食！', zh: '请慢用！', vi: 'Chúc ngon miệng!' },
  watch: { en: 'Watch how', yue: '睇片學', zh: '看视频', vi: 'Xem video' },
  wikibooks: { en: 'Another way: Wikibooks', yue: '另一個做法：Wikibooks', zh: '另一种做法：Wikibooks', vi: 'Cách khác: Wikibooks' },
  read: { en: 'Read aloud', yue: '讀出嚟', zh: '朗读', vi: 'Đọc to' },
  ingredientsPeek: { en: 'Ingredients', yue: '材料', zh: '材料', vi: 'Nguyên liệu' },
  close: { en: 'Close', yue: '關閉', zh: '关闭', vi: 'Đóng' },
  favourite: { en: 'Family favourite', yue: '屋企最愛', zh: '家人最爱', vi: 'Món cả nhà thích' },
  done: { en: 'Done', yue: '完成', zh: '完成', vi: 'Xong' },
  search: { en: 'Search: pho, 牛肉, gà…', yue: '搵：牛肉、pho、gà…', zh: '搜索：牛肉、pho、gà…', vi: 'Tìm: gà, pho, 牛肉…' },
  all: { en: 'All', yue: '全部', zh: '全部', vi: 'Tất cả' },
  chinese: { en: 'Chinese', yue: '中式', zh: '中式', vi: 'Món Hoa' },
  vietnamese: { en: 'Vietnamese', yue: '越南菜', zh: '越南菜', vi: 'Món Việt' },
  american: { en: 'American', yue: '西式', zh: '西式', vi: 'Món Âu Mỹ' },
  readyNow: { en: 'You have what it needs', yue: '材料齊', zh: '材料齐', vi: 'Đủ nguyên liệu' },
  noMatch: { en: 'No recipe has that.', yue: '冇食譜有呢樣。', zh: '没有食谱有这个。', vi: 'Không có món nào như vậy.' },
  recipes: { en: 'Recipes', yue: '食譜', zh: '食谱', vi: 'Công thức' },
} as const satisfies Record<string, Words>;

export type UiWord = keyof typeof UI;

/** A card word in `lang`, with {n}-style values filled in. */
export function ui(word: UiWord, lang: RecipeLang, values: Record<string, string | number> = {}): string {
  return UI[word][lang].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

/** "25 min", "1 hr 30 min", "2 hr", in the language. */
export function duration(min: number, lang: RecipeLang): string {
  if (min < 60) return ui('minutes', lang, { n: min });
  const h = Math.floor(min / 60), m = min % 60;
  return m ? ui('hours', lang, { h, m }) : ui('hoursOnly', lang, { h });
}

/** A timer's time left: "9:58", "1:02:00". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

export interface DishLook { emoji: string; from: string; to: string }

export type Cuisine = 'chinese' | 'vietnamese' | 'american';

/** A dish's picture, from what it is (soup, fish, noodles…), and its colours, from where it's from. */
export function dishLook(id: string, en: string, cuisine: Cuisine = 'chinese'): DishLook {
  const n = `${id} ${en}`.toLowerCase();
  const emoji =
    /dumpling|wonton/.test(n) ? '🥟'
    : /claypot|com-tam|broken rice/.test(n) ? '🍚'
    : /scallion-pancake|lo-bak|turnip/.test(n) ? '🫓'
    : /banh-mi/.test(n) ? '🥖'
    : /squid|muc-/.test(n) ? '🦑'
    : /clam/.test(n) ? '🦪'
    : /quesadilla|taco/.test(n) ? '🌮'
    : /sausage/.test(n) ? '🌭'
    : /french-toast/.test(n) ? '🍞'
    : /soup|canh|congee|chao|chè|mung/.test(n) ? '🍲'
    : /pho|noodle|chow|bun-|vermicelli|spaghetti|mac|scampi/.test(n) ? '🍜'
    : /fish|salmon|ca-kho|canh-chua/.test(n) ? '🐟'
    : /shrimp/.test(n) ? '🍤'
    : /chicken|wings|ga-/.test(n) ? '🍗'
    : /beef|bo-|burger|chili|stew/.test(n) ? '🥩'
    : /pork|ribs|thit|cha-|char-siu|meatloaf|suon/.test(n) ? '🍖'
    : /tofu/.test(n) ? '🧈'
    : /egg|omelette/.test(n) ? '🍳'
    : /pancake/.test(n) ? '🥞'
    : /salad|cucumber|papaya/.test(n) ? '🥗'
    : /rice/.test(n) ? '🍚'
    : /green|spinach|rau|cabbage|melon|eggplant|potato|taro|bean/.test(n) ? '🥬'
    : /cheese/.test(n) ? '🧀'
    : '🍽️';
  // Vietnamese dishes in fresh herb greens, American in warm blues, Chinese home cooking in red and gold.
  return cuisine === 'vietnamese' ? { emoji, from: '#14532d', to: '#65a30d' }
    : cuisine === 'american' ? { emoji, from: '#1e3a8a', to: '#c2410c' }
    : { emoji, from: '#7f1d1d', to: '#d97706' };
}

/** A video search for making the dish, in the language: "薑蔥雞 做法", "cách làm Phở bò". */
export function watchUrl(names: Words, lang: RecipeLang): string {
  const q = lang === 'en' ? `${names.en} recipe` : lang === 'yue' ? `${names.yue} 做法 廣東話` : lang === 'zh' ? `${names.zh} 做法` : `cách làm ${names.vi}`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export type HaveState = 'kitchen' | 'list' | 'pantry' | 'need';
export interface HaveLike { have: HaveState; optional?: boolean }

/** Of the things to buy for it (not the pantry, not the optional), how many are home, and how many needed. */
export function haveCount(items: readonly HaveLike[]): { have: number; of: number } {
  const counted = items.filter((i) => i.have !== 'pantry' && !i.optional);
  return { have: counted.filter((i) => i.have === 'kitchen').length, of: counted.length };
}

/** The language to start in: the one chosen before, else the person's phone's, else English. */
export function startLang(stored: string | null, browser: readonly string[]): RecipeLang {
  if (stored && RECIPE_LANGS.some((l) => l.id === stored)) return stored as RecipeLang;
  for (const b of browser) {
    const t = b.toLowerCase();
    if (/^(yue|zh-hk|zh-mo|zh-hant-hk)/.test(t)) return 'yue';
    if (/^zh/.test(t)) return 'zh';
    if (/^vi/.test(t)) return 'vi';
    if (/^en/.test(t)) return 'en';
  }
  return 'en';
}

/** The language last chosen on a recipe, else the phone's: the Recipes page and the card agree. */
export const RECIPE_LANG_KEY = 'hh.recipe.lang';
export function storedRecipeLang(): RecipeLang {
  let saved: string | null = null;
  try { saved = localStorage.getItem(RECIPE_LANG_KEY); } catch { /* private browsing */ }
  return startLang(saved, typeof navigator === 'undefined' ? [] : navigator.languages ?? []);
}

/** For searching: lower case, Vietnamese marks off ("gà" is "ga"), đ as d. Chinese as it is. */
export function searchKey(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}

export interface RecipeSummary {
  id: string; names: Words; cuisine: Cuisine; minutes: number;
  have: number; of: number; useSoon: boolean; words: string[];
}

/** Lower case, spaces tidied; with its Vietnamese marks, unlike searchKey. */
const exactKey = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
const HAN = /\p{Script=Han}/u;

/** Whether `text` has what was typed: Chinese anywhere in it; other words at the start of one of its words, each. */
function has(text: string, typed: string): boolean {
  if (HAN.test(typed)) return text.includes(typed.trim());
  // Typed with Vietnamese marks, they must match ("gà" isn't "ga"); typed without, any marks do.
  const marked = searchKey(typed) !== exactKey(typed).replace(/đ/g, 'd');
  const key = marked ? exactKey : searchKey;
  const words = key(text).split(/[\s,()（）、/-]+/);
  return key(typed).split(' ').every((q) => words.some((w) => w.startsWith(q)));
}

/** How well a recipe is what was typed: 2 by its name, 1 by an ingredient, 0 not at all. Nothing typed: 1. */
export function recipeScore(r: RecipeSummary, typed: string): number {
  if (!typed.trim()) return 1;
  if ([r.names.en, r.names.yue, r.names.zh, r.names.vi].some((n) => has(n, typed))) return 2;
  return r.words.some((w) => has(w, typed)) ? 1 : 0;
}

export const recipeMatches = (r: RecipeSummary, typed: string): boolean => recipeScore(r, typed) > 0;

/** Best first: something needing using soon, then the most of it home, then quickest. */
export function recipeOrder(a: RecipeSummary, b: RecipeSummary): number {
  const share = (r: RecipeSummary) => (r.of ? r.have / r.of : 0);
  return Number(b.useSoon) - Number(a.useSoon) || share(b) - share(a) || a.minutes - b.minutes;
}
