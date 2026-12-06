/**
 * Saying a line of lyrics with this phone's own voice (the browser's speech synthesis): nothing leaves the
 * device and nothing plays in the house. Which language a line is said in, and which of the phone's voices
 * says it. Plain logic, tested by lyrics-speak.spec.ts.
 */
export type SpeakLang = 'en' | 'yue' | 'zh' | 'vi';

const HAN = /\p{Script=Han}/u;
/** Letters only Vietnamese uses among HomeHub's languages. */
const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

/**
 * How to say `line`: Chinese as the sounds shown over it (粵拼 → Cantonese, 拼音 → Mandarin), else as the
 * household speaks (Cantonese first); other lines by their letters.
 */
export function speakLangOf(line: string, sounds: 'jyutping' | 'pinyin' | null, household: readonly string[]): SpeakLang {
  if (HAN.test(line)) {
    if (sounds) return sounds === 'jyutping' ? 'yue' : 'zh';
    return household.includes('yue') || !household.includes('zh') ? 'yue' : 'zh';
  }
  return VIETNAMESE.test(line) ? 'vi' : 'en';
}

export interface VoiceLike { lang: string; name: string; localService?: boolean; default?: boolean }

/** Ways each language's voices are named (BCP 47 tags vary: zh-HK, yue-HK, zh_HK_#Hant, cmn-CN…). */
const MATCH: Record<SpeakLang, ((v: VoiceLike) => boolean)[]> = {
  yue: [(v) => /^(yue|zh[-_]HK)/i.test(v.lang), (v) => /cantonese|粵|粤/i.test(v.name)],
  zh: [(v) => /^(zh[-_](CN|Hans)|cmn)/i.test(v.lang), (v) => /^zh[-_](TW|Hant)/i.test(v.lang), (v) => /^zh$/i.test(v.lang)],
  vi: [(v) => /^vi/i.test(v.lang)],
  en: [(v) => /^en[-_]US/i.test(v.lang), (v) => /^en/i.test(v.lang)],
};

/** The phone's best voice for the language (one on the device first), or null when it has none. */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: SpeakLang): V | null {
  for (const test of MATCH[lang]) {
    const found = voices.filter(test);
    if (found.length) return found.find((v) => v.localService && v.default) ?? found.find((v) => v.localService) ?? found[0];
  }
  return null;
}

/** Each language's name, as said in English, for "this phone has no … voice". */
export const SPEAK_NAME: Record<SpeakLang, string> = { en: 'English', yue: 'Cantonese', zh: 'Mandarin', vi: 'Vietnamese' };
