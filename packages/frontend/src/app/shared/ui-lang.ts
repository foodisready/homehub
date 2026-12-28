/**
 * The words on screen in Cantonese, Mandarin or Vietnamese (2026-12-21), first for the shopping try-out. Text is
 * written in English in the code as t('Start shopping') or t('{n} of {total} in the cart', { n, total }), and the
 * English is the key to its other languages (ui-words/). Until setUiLang is called, as in HomeHub's own app, t gives
 * the English back, so the word lists are only in the build that sets them (src/tryout/main.ts).
 *
 * The language is chosen once, before the page starts; changing it reloads the page, so nothing on screen has to
 * follow it. Cantonese is written in traditional characters as it's spoken (咗, 嘅, 冇), Mandarin in simplified,
 * as HomeHub's message catalog does (packages/backend/src/messages/catalog).
 */
export type UiLang = 'en' | 'yue' | 'zh' | 'vi' | 'es';
export type OtherLang = Exclude<UiLang, 'en'>;
/** The languages HomeHub's own app offers (Settings → Preferences); Spanish is HomeHub Shopping's only, for now. */
export type HomeHubLang = Exclude<UiLang, 'es'>;
/**
 * Each English with its Cantonese, Mandarin and Vietnamese, and Spanish where HomeHub Shopping shows it (Spanish is
 * HomeHub Shopping's only for now, 2026-12-26; ui-words.spec.ts asks for it in every part the try-out shows).
 */
export type Words = Record<string, Record<'yue' | 'zh' | 'vi', string> & { es?: string }>;

/** In the order they're always listed: English, then Cantonese, Mandarin and Vietnamese. */
export const UI_LANGS: readonly { id: HomeHubLang; name: string; short: string; speech: string }[] = [
  { id: 'en', name: 'English', short: 'EN', speech: 'en-US' },
  { id: 'yue', name: '廣東話', short: '粵', speech: 'zh-HK' },
  { id: 'zh', name: '普通话', short: '普', speech: 'zh-CN' },
  { id: 'vi', name: 'Tiếng Việt', short: 'VI', speech: 'vi-VN' },
];
/** HomeHub Shopping's languages: HomeHub's, then Spanish (not in HomeHub's own app yet; docs/SPANISH_PLAN.md). */
export const SHOPPING_LANGS: readonly { id: UiLang; name: string; short: string; speech: string }[] = [
  ...UI_LANGS,
  { id: 'es', name: 'Español', short: 'ES', speech: 'es-US' },
];

let lang: UiLang = 'en';
let words: Words = {};

export function setUiLang(l: UiLang, w: Words): void { lang = l; words = w; }
export function uiLang(): UiLang { return lang; }
/** Words for a part loaded later, on its own (HomeHub Shopping's Ask, ui-words/chat.ts), added when it opens. */
export function addUiWords(w: Words): void { words = { ...words, ...w }; }

/**
 * The text in the language chosen, with {name} filled in; English when there's no word for it. When one English
 * means two things, a context after "|" tells them apart and isn't shown: t('Not yet|bought') is "Not yet".
 */
export function t(en: string, params?: Record<string, string | number>): string {
  const s = (lang === 'en' ? null : words[en]?.[lang]) ?? en.split('|')[0];
  return params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s;
}

/** Chinese runs words together: no space between a list's things, and its own comma. */
export function listJoin(parts: readonly string[]): string {
  if (lang === 'yue' || lang === 'zh') return parts.join('、');
  return parts.join(', ');
}

const KEY = 'homehub.ui.lang';
/** What was chosen before, else the phone's own language: Hong Kong, Macau or Cantonese → Cantonese, other Chinese → Mandarin; of `langs` (HomeHub's, or HomeHub Shopping's with Spanish). */
export function pickUiLang(saved: string | null, phone: readonly string[], langs: readonly { id: UiLang }[] = UI_LANGS): UiLang {
  if (saved && langs.some((l) => l.id === saved)) return saved as UiLang;
  for (const p of phone.map((x) => x.toLowerCase())) {
    if (p.startsWith('en')) return 'en';
    if (p.startsWith('yue') || p === 'zh-hk' || p === 'zh-mo' || p.startsWith('zh-hant-hk') || p.startsWith('zh-hant-mo')) return 'yue';
    if (p.startsWith('zh')) return 'zh';
    if (p.startsWith('vi')) return 'vi';
    if (p.startsWith('es') && langs.some((l) => l.id === 'es')) return 'es';
  }
  return 'en';
}
export function savedUiLang(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }
export function saveUiLang(l: UiLang): void { try { localStorage.setItem(KEY, l); } catch { /* this visit only */ } }
