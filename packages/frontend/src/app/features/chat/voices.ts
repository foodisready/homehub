/**
 * Which of a device's voices reads each language (speech.ts). Plain logic, tested by voices.spec.ts.
 */
type Lang = 'en' | 'yue' | 'zh' | 'vi';

/** What the browser's speech calls each language. */
export const SPEECH_LANG: Record<Lang, string> = { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN' };

interface VoiceLike { lang: string }

/**
 * This device's voice for a language, by its tag: "zh-HK" or "yue…" for Cantonese, any other Chinese one
 * for Mandarin, and the language's own for English and Vietnamese ("en-GB" reads English too).
 */
export function voiceFor<V extends VoiceLike>(voices: readonly V[], lang: Lang): V | undefined {
  const tag = (v: V) => v.lang.toLowerCase().replace(/_/g, '-');
  const want = SPEECH_LANG[lang].toLowerCase();
  const exact = voices.find((v) => tag(v) === want);
  if (exact) return exact;
  if (lang === 'yue') return voices.find((v) => tag(v).startsWith('yue') || tag(v) === 'zh-hk' || tag(v) === 'zh-mo');
  if (lang === 'zh') return voices.find((v) => /^(?:zh|cmn)(?:-|$)/.test(tag(v)) && !/^zh-(?:hk|mo)$/.test(tag(v)));
  return voices.find((v) => tag(v).split('-')[0] === want.split('-')[0]);
}
