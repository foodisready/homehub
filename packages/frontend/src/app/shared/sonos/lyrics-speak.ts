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

/** The language tag to ask for when the phone hasn't listed its voices yet: it picks one itself. */
export const SPEAK_TAG: Record<SpeakLang, string> = { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN' };

/** What the browser's speech error means, for the person: why nothing was heard. */
export function speakErrorText(error: string, lang: SpeakLang): string {
  switch (error) {
    case 'not-allowed': return 'Your phone didn’t let the page speak. Tap Say it again.';
    case 'language-unavailable':
    case 'voice-unavailable': return `This device has no ${SPEAK_NAME[lang]} voice. You can add one in its settings (on Android: Settings → Text-to-speech; on an iPhone: Accessibility → Spoken Content → Voices).`;
    case 'audio-busy':
    case 'audio-hardware': return 'Your phone’s sound is busy with something else. Try again in a moment.';
    case 'network': return `Your phone’s ${SPEAK_NAME[lang]} voice needs the internet, and couldn’t reach it.`;
    case 'canceled':
    case 'interrupted': return '';
    default: return 'Your phone couldn’t say it. Check its volume, then try again.';
  }
}

/** Each language's name, as said in English, for "this phone has no … voice". */
export const SPEAK_NAME: Record<SpeakLang, string> = { en: 'English', yue: 'Cantonese', zh: 'Mandarin', vi: 'Vietnamese' };

/**
 * Says `text` in this phone's own voice, at once: call it inside the tap. Chrome on Android blocks speech started
 * later (after waiting for its voices to be listed) and says nothing, so with no voices listed yet it asks by
 * language and the phone picks one. A queue left stuck by an earlier line is cleared first. `done` is called when
 * it ends or fails, `note` with why nothing was heard (no voice, blocked, nothing started within 4 s).
 */
export function speakOnPhone(text: string, lang: SpeakLang, rate: number, done: () => void, note: (why: string) => void): void {
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  const voice = voices.length ? pickVoice(voices, lang) : null;
  if (voices.length && !voice) { note(speakErrorText('language-unavailable', lang)); done(); return; }
  if (synth.speaking || synth.pending) synth.cancel();
  synth.resume();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? SPEAK_TAG[lang];
  u.rate = rate;
  let started = false, over = false;
  const finish = (why: string) => { if (over) return; over = true; clearTimeout(quiet); done(); if (why) note(why); };
  const quiet = setTimeout(() => { if (!started) { synth.cancel(); finish(speakErrorText('', lang)); } }, 4000);
  u.onstart = () => { started = true; };
  u.onend = () => finish('');
  u.onerror = (e) => finish(speakErrorText(e.error, lang));
  synth.speak(u);
}
