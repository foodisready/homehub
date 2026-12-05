/**
 * Which language a piece of text is in: English, Cantonese, Mandarin or Vietnamese. One place for the
 * letters and characters that tell them apart, which used to be copied, slightly differently, into
 * each module that answers (docs/MESSAGE_CATALOG_PLAN.md, "One language module").
 *
 * The pieces are exported on their own as well as `detectLang`, because a few readers deliberately
 * weigh them differently (a Cantonese word beats simplified characters in some, not yet in others);
 * those move onto `detectLang` one at a time, each checked with the answer replay.
 */

import { PACKS } from './packs';
import { SIMPLIFIED_ONLY } from './simplified';
import type { LanguagePack } from './pack';

/** A language HomeHub speaks: one with a pack (language/packs). */
export type Lang = keyof typeof PACKS;
export const LANGS = Object.keys(PACKS) as Lang[];
export const packOf = (lang: Lang): LanguagePack => PACKS[lang];

/** Any Chinese character (CJK, extension A included). */
export const CHINESE = /[㐀-鿿]/;
export const hasChinese = (text: string): boolean => CHINESE.test(text);

/**
 * Letters only Vietnamese uses: ă â đ ê ô ơ ư, and vowels with a dot below or a hook above. "Café" or
 * "mañana" don't count.
 */
export const VIETNAMESE_ONLY = PACKS.vi.detect.only;

/** Those, and the grave, acute and tilde vowels Vietnamese also writes (có, mã, là), which French and Spanish share. */
export const VIETNAMESE_LETTERS = new RegExp(`${PACKS.vi.detect.only.source}|${PACKS.vi.detect.shared.source}`, 'i');

/** Whether `text` has Vietnamese letters: any of them, or with `strict`, only those no other language uses. */
export const hasVietnamese = (text: string, strict = false): boolean => (strict ? VIETNAMESE_ONLY : VIETNAMESE_LETTERS).test(text);

/**
 * Characters only written in simplified Chinese, or only in Mandarin, gathered from the readers that each had
 * their own list (commands, the thermostat, music, the intercom, the vacuum).
 */
export const MANDARIN = /[开关灯厅门帮请这吧么们厨书边头楼区细写办闭灭闩个后车库卧风电视机热气饭园帘间儿把调设温凉冻点让给将为说对复马来继续乐声换转听过扫尘]/;

/** More of the same that questions use ("几点", "什么", "今天"), beyond the commands' characters. */
export const MANDARIN_QUESTION = /[几现吗说钟温号礼听带伞]|今天|明天|下雨|什么|甚麼/;

/**
 * Words only Mandarin uses, in either script: 吗, 没, 么, 们, 这, 说, 啥, 哪, 什么, 是不是, 还是, and the particle 吧.
 * Not 的, 了, 着 or 话, which Cantonese writes too (着 is its "switch on").
 */
export const MANDARIN_WORDS = /[吗嗎没沒么们這这说說啥吧哪]|什么|什麼|是不是|是否|还是|還是/;

/**
 * Words only Cantonese uses. Speech recognition writes Cantonese in simplified characters too
 * (而家几点钟), so one of these is the strongest sign: 咗, 冇, 係, 嘅, 唔, 緊, 晒, 閂, 返, 而家, 屋企, 幾多, a question
 * ending in 未… Not a lone 系, which Mandarin writes in 系统; not 啦 or 話, which Mandarin writes too.
 */
export const CANTONESE = /[咗冇係嘅唔佢哋喺啲嚟咩乜冧吓吖喇緊晒曬閂返]|而家|宜家|依家|點樣|幾時|講|屋企|幾多|几多|入面|系咪|細聲|大聲|點叫|点叫|未[?？。！!]*$/;

/**
 * Cantonese or Mandarin, for Chinese text: the one rule every reader uses (it replaced twelve slightly
 * different ones, 2026-12-05).
 *   1. A Cantonese word wins (而家几点钟 is Cantonese, though written in simplified characters).
 *   2. Then what the speaker's recogniser labelled it, when it says (`heard`).
 *   3. Then simplified or Mandarin-only characters and words.
 *   4. Otherwise Cantonese, which most of this home speaks.
 */
export function chineseLang(text: string, heard?: string | null): 'yue' | 'zh' {
  if (CANTONESE.test(text)) return 'yue';
  if (heard === 'yue' || heard === 'zh') return heard;
  if (MANDARIN.test(text) || MANDARIN_QUESTION.test(text) || MANDARIN_WORDS.test(text) || simplified(text)) return 'zh';
  return 'yue';
}

/** Whether any character is written only in simplified Chinese (language/simplified.ts). */
export function simplified(text: string): boolean {
  return [...text].some((c) => SIMPLIFIED_ONLY.has(c));
}

/**
 * How strongly `text` reads as each language written in letters, from their packs' markers: a letter
 * only that language writes counts 3, a shared one (an accent Spanish writes too) 1, each of its own
 * words 2. `strict` ignores shared letters.
 */
export function latinScores(text: string, among: readonly Lang[] = LANGS, strict = false): Partial<Record<Lang, number>> {
  return scoreAgainst(text, among.map((code) => PACKS[code] as LanguagePack), strict) as Partial<Record<Lang, number>>;
}

/** The same, against any packs, by their codes: a new language can be tried before it's switched on. */
export function scoreAgainst(text: string, packs: readonly LanguagePack[], strict = false): Record<string, number> {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const out: Record<string, number> = {};
  for (const pack of packs) {
    const code = pack.code;
    const d = pack.script === 'latin' ? pack.detect : undefined;
    if (!d) continue;
    let score = 0;
    if (d.only?.test(text)) score += 3;
    if (!strict && d.shared?.test(text)) score += 1;
    for (const w of d.words ?? []) if (lower.includes(` ${w} `)) score += 2;
    if (score) out[code] = score;
  }
  return out;
}

/**
 * The language of `text`, chosen among those a household has on (`among`, every language by default).
 * Chinese: Cantonese or Mandarin (chineseLang). Letters: the language whose markers score highest, or
 * English. `heard`: what the speaker's recogniser labelled it, a tie-breaker. `strict`: count only letters
 * no other language writes.
 */
export function detectLang(text: string, opts: { heard?: string | null; strict?: boolean; among?: readonly Lang[] } = {}): Lang {
  const among = opts.among ?? LANGS;
  if (hasChinese(text)) {
    const chinese = chineseLang(text, opts.heard);
    if (among.includes(chinese)) return chinese;
    const other = chinese === 'yue' ? 'zh' : 'yue';
    return among.includes(other) ? other : 'en';
  }
  const scores = latinScores(text, among, opts.strict);
  let best: Lang = 'en', top = 0;
  for (const [code, score] of Object.entries(scores) as [Lang, number][]) {
    if (score > top || (score === top && code === opts.heard)) { best = code; top = score; }
  }
  return best;
}
