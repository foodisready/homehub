/**
 * Which language a piece of text is in: English, Cantonese, Mandarin or Vietnamese. One place for the
 * letters and characters that tell them apart, which used to be copied, slightly differently, into
 * each module that answers (docs/MESSAGE_CATALOG_PLAN.md, "One language module").
 *
 * The pieces are exported on their own as well as `detectLang`, because a few readers deliberately
 * weigh them differently (a Cantonese word beats simplified characters in some, not yet in others);
 * those move onto `detectLang` one at a time, each checked with the answer replay.
 */

export type Lang = 'en' | 'yue' | 'zh' | 'vi';
export const LANGS: readonly Lang[] = ['en', 'yue', 'zh', 'vi'];

/** Any Chinese character (CJK, extension A included). */
export const CHINESE = /[㐀-鿿]/;
export const hasChinese = (text: string): boolean => CHINESE.test(text);

/**
 * Letters only Vietnamese uses: ă â đ ê ô ơ ư, and vowels with a dot below or a hook above. "Café" or
 * "mañana" don't count.
 */
export const VIETNAMESE_ONLY = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i;

/** Those, and the grave, acute and tilde vowels Vietnamese also writes (có, mã, là), which French and Spanish share. */
export const VIETNAMESE_LETTERS = /[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;

/** Whether `text` has Vietnamese letters: any of them, or with `strict`, only those no other language uses. */
export const hasVietnamese = (text: string, strict = false): boolean => (strict ? VIETNAMESE_ONLY : VIETNAMESE_LETTERS).test(text);

/** Characters only written in simplified Chinese, or only in Mandarin, as commands use them. */
export const MANDARIN = /[开关灯厅门帮请这吧么们厨书边头楼区细写办闭灭闩个后车库卧风电视机热气饭园帘间儿把]/;

/** More of the same that questions use ("几点", "什么", "今天"), beyond the commands' characters. */
export const MANDARIN_QUESTION = /[几现吗说钟温号礼听带伞]|今天|明天|下雨|什么|甚麼/;

/**
 * Words only Cantonese uses. Speech recognition writes Cantonese in simplified characters too
 * (而家几点钟), so one of these is the stronger sign. Not 系, which Mandarin writes in 系统.
 */
export const CANTONESE = /[咗冇係嘅唔佢哋喺啲嚟咩乜冧]|而家|宜家|依家|點樣|幾時/;

/**
 * Cantonese or Mandarin, for Chinese text. A Cantonese word wins (而家几点钟 is Cantonese, written in
 * simplified characters), then simplified or Mandarin-only characters; otherwise the language the
 * speaker heard, or Cantonese, which most of this home speaks.
 */
export function chineseLang(text: string, heard?: string | null): 'yue' | 'zh' {
  if (CANTONESE.test(text)) return 'yue';
  if (MANDARIN.test(text) || MANDARIN_QUESTION.test(text)) return 'zh';
  return heard === 'zh' ? 'zh' : 'yue';
}

/**
 * The language of `text`. `heard`: what the speaker's recogniser labelled it, a tie-breaker for Chinese
 * with nothing to tell Cantonese from Mandarin. `strict`: count only Vietnamese-only letters.
 */
export function detectLang(text: string, opts: { heard?: string | null; strict?: boolean } = {}): Lang {
  if (hasChinese(text)) return chineseLang(text, opts.heard);
  return hasVietnamese(text, opts.strict) ? 'vi' : 'en';
}
