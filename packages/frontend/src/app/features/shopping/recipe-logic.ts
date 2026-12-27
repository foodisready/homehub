/**
 * The recipe card's plain logic (recipe-sheet.component.ts): its words in the language chosen, how a dish looks,
 * timers, and where to watch it made. Tested without Angular (recipe-logic.spec.ts).
 */

import { uiLang } from '../../shared/ui-lang';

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
  tapHave: { en: 'Tap what you already have at home.', yue: '屋企已經有嘅，撳一下。', zh: '家里已经有的，点一下。', vi: 'Bấm vào món nhà đã có sẵn.' },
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
  family: { en: 'Family', yue: '屋企', zh: '家传', vi: 'Nhà làm' },
  other: { en: 'Other', yue: '其他', zh: '其他', vi: 'Khác' },
  familyRecipe: { en: 'Family recipe', yue: '屋企食譜', zh: '家传食谱', vi: 'Món nhà làm' },
  addRecipe: { en: 'Add a family recipe', yue: '加屋企食譜', zh: '添加家传食谱', vi: 'Thêm món nhà làm' },
  editRecipe: { en: 'Change the recipe', yue: '改食譜', zh: '修改食谱', vi: 'Sửa công thức' },
  edit: { en: 'Edit', yue: '修改', zh: '修改', vi: 'Sửa' },
  writtenIn: { en: 'Written in', yue: '用咩語言寫', zh: '用什么语言写', vi: 'Viết bằng' },
  fromPhoto: { en: 'From a photo', yue: '影相', zh: '拍照', vi: 'Từ ảnh chụp' },
  fromPhotoSub: { en: 'A recipe card, a cookbook page or a message', yue: '食譜卡、食譜書或者訊息', zh: '食谱卡、菜谱书或消息', vi: 'Thẻ công thức, trang sách hoặc tin nhắn' },
  typeIt: { en: 'Type or paste it', yue: '打字或者貼上', zh: '输入或粘贴', vi: 'Gõ hoặc dán vào' },
  typeItSub: { en: 'Any way, in any language', yue: '點寫都得，咩語言都得', zh: '怎么写都行，任何语言', vi: 'Viết sao cũng được, tiếng nào cũng được' },
  fillIn: { en: 'Fill it in yourself', yue: '自己填', zh: '自己填写', vi: 'Tự điền' },
  fillInSub: { en: 'Name, ingredients, steps', yue: '餸名、材料、做法', zh: '菜名、材料、做法', vi: 'Tên món, nguyên liệu, cách làm' },
  needsClaude: { en: 'Needs Claude: Settings → AI', yue: '要用Claude：設定 → AI', zh: '需要Claude：设置 → AI', vi: 'Cần Claude: Cài đặt → AI' },
  addPhoto: { en: '📷 Take or choose a photo', yue: '📷 影相或者揀相', zh: '📷 拍照或选照片', vi: '📷 Chụp hoặc chọn ảnh' },
  addAnother: { en: '+ Another photo', yue: '+ 再加一張', zh: '+ 再加一张', vi: '+ Thêm ảnh' },
  readIt: { en: 'Read the recipe', yue: '讀食譜', zh: '读取食谱', vi: 'Đọc công thức' },
  reading: { en: 'Reading the recipe…', yue: '讀緊食譜…', zh: '正在读取食谱…', vi: 'Đang đọc công thức…' },
  pasteHere: { en: 'Type or paste the recipe here, any way you like', yue: '喺度打或者貼上食譜，點寫都得', zh: '在这里输入或粘贴食谱，怎么写都行', vi: 'Gõ hoặc dán công thức vào đây, viết sao cũng được' },
  dishName: { en: 'Name of the dish', yue: '餸名', zh: '菜名', vi: 'Tên món' },
  whose: { en: 'Whose recipe? (Grandma’s, Mom’s)', yue: '邊個嘅食譜？（婆婆、媽媽）', zh: '谁的食谱？（外婆、妈妈）', vi: 'Công thức của ai? (Bà, Mẹ)' },
  kind: { en: 'Kind', yue: '菜式', zh: '菜系', vi: 'Loại món' },
  prepLabel: { en: 'Prep, min', yue: '準備（分鐘）', zh: '准备（分钟）', vi: 'Sơ chế (phút)' },
  cookLabel: { en: 'Cooking, min', yue: '煮（分鐘）', zh: '烹饪（分钟）', vi: 'Nấu (phút)' },
  servesLabel: { en: 'Serves', yue: '幾多人食', zh: '几人份', vi: 'Số người ăn' },
  ingredientName: { en: 'Ingredient', yue: '材料', zh: '材料', vi: 'Nguyên liệu' },
  amount: { en: 'How much', yue: '份量', zh: '用量', vi: 'Lượng' },
  addIngredient: { en: '+ Ingredient', yue: '+ 材料', zh: '+ 材料', vi: '+ Nguyên liệu' },
  addStep: { en: '+ Step', yue: '+ 步驟', zh: '+ 步骤', vi: '+ Bước' },
  timerMin: { en: 'Timer, min', yue: '計時（分鐘）', zh: '计时（分钟）', vi: 'Hẹn giờ (phút)' },
  pantryShort: { en: 'Always home', yue: '屋企常備', zh: '家里常备', vi: 'Có sẵn' },
  tipLabel: { en: 'Tip (if any)', yue: '貼士（如果有）', zh: '小贴士（如果有）', vi: 'Mẹo (nếu có)' },
  original: { en: 'As first written', yue: '原本點寫', zh: '原文', vi: 'Bản gốc' },
  save: { en: 'Save', yue: '儲存', zh: '保存', vi: 'Lưu' },
  saving: { en: 'Saving, and writing it in the other languages…', yue: '儲存緊，同埋寫成其他語言…', zh: '正在保存，并翻译成其他语言…', vi: 'Đang lưu và viết sang các tiếng khác…' },
  savingPlain: { en: 'Saving…', yue: '儲存緊…', zh: '正在保存…', vi: 'Đang lưu…' },
  cancel: { en: 'Cancel', yue: '取消', zh: '取消', vi: 'Hủy' },
  delete: { en: 'Delete', yue: '刪除', zh: '删除', vi: 'Xóa' },
  deleteSure: { en: 'Delete this recipe? Nobody at home will see it any more.', yue: '真係要刪除呢個食譜？屋企人都會睇唔到。', zh: '确定删除这个食谱？家人都会看不到。', vi: 'Xóa công thức này? Cả nhà sẽ không thấy nữa.' },
  checkIt: { en: 'Check it, then save: Claude can misread a handwritten amount.', yue: '睇清楚先儲存：手寫嘅份量，Claude可能讀錯。', zh: '请检查后再保存：手写的用量Claude可能会读错。', vi: 'Kiểm tra rồi lưu: Claude có thể đọc nhầm lượng viết tay.' },
  privacy: { en: 'The photo or text goes to Claude to be read and isn’t kept there. The recipe stays on your HomeHub, for your home only.', yue: '相或者文字會交俾Claude讀，Claude唔會保留。食譜只會留喺你部HomeHub，只係屋企人睇到。', zh: '照片或文字会交给Claude读取，Claude不会保留。食谱只保存在你的HomeHub上，只有家人能看到。', vi: 'Ảnh hoặc chữ được gửi cho Claude đọc và không được giữ lại. Công thức chỉ lưu trên HomeHub của bạn, chỉ người trong nhà thấy.' },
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

export type Cuisine = 'chinese' | 'vietnamese' | 'american' | 'other';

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
  // A family recipe from elsewhere: plum and rose.
  if (cuisine === 'other') return { emoji, from: '#4c1d95', to: '#db2777' };
  return cuisine === 'vietnamese' ? { emoji, from: '#14532d', to: '#65a30d' }
    : cuisine === 'american' ? { emoji, from: '#1e3a8a', to: '#c2410c' }
    : { emoji, from: '#7f1d1d', to: '#d97706' };
}

/** A video search for making the dish, in the language: "薑蔥雞 做法", "cách làm Phở bò". */
export function watchUrl(names: Words, lang: RecipeLang): string {
  const q = lang === 'en' ? `${names.en} recipe` : lang === 'yue' ? `${names.yue} 做法 廣東話` : lang === 'zh' ? `${names.zh} 做法` : `cách làm ${names.vi}`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export type HaveState = 'kitchen' | 'list' | 'pantry' | 'need' | 'plain';
export interface HaveLike { have: HaveState; optional?: boolean }

/** Of the things to buy for it (not the pantry, not the optional), how many are home, and how many needed. */
export function haveCount(items: readonly HaveLike[]): { have: number; of: number } {
  const counted = items.filter((i) => i.have !== 'pantry' && i.have !== 'plain' && !i.optional);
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
  // Never chosen on a recipe: the language of their Shopping page, else the phone's.
  if (!saved && uiLang() !== 'en') saved = uiLang();
  return startLang(saved, typeof navigator === 'undefined' ? [] : navigator.languages ?? []);
}

/** For searching: lower case, Vietnamese marks off ("gà" is "ga"), đ as d. Chinese as it is. */
export function searchKey(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}

export interface RecipeSummary {
  id: string; names: Words; cuisine: Cuisine; minutes: number;
  have: number; of: number; useSoon: boolean; words: string[];
  /** A family recipe: its label ("Grandma’s"), and who added it. */
  own: { label: string | null; addedBy: number | null } | null;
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

/** Best first: the family's own, then something needing using soon, then the most of it home, then quickest. */
export function recipeOrder(a: RecipeSummary, b: RecipeSummary): number {
  const share = (r: RecipeSummary) => (r.of ? r.have / r.of : 0);
  return Number(!!b.own) - Number(!!a.own) || Number(b.useSoon) - Number(a.useSoon) || share(b) - share(a) || a.minutes - b.minutes;
}
