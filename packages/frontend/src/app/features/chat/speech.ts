/**
 * Speaking and listening in Chat and the wall display's Ask HomeHub panel, with the browser's own speech:
 * answers read aloud (any address), and its own 🎤 (only on a secure https:// address, where browsers
 * allow a page the microphone; at the home http:// address the keyboard's 🎤 does the listening).
 */
import { replyLang, type ReplyLang } from './action-label';
import { SPEECH_LANG, voiceFor } from './voices';

export type MicLang = ReplyLang;

export { SPEECH_LANG } from './voices';
export const MIC_LABEL: Record<MicLang, string> = { en: 'EN', yue: '粵', zh: '普', vi: 'VI' };
export const MIC_ORDER: MicLang[] = ['en', 'yue', 'zh', 'vi'];

/** The browser's language as a starting choice for the 🎤. */
export function defaultMicLang(): MicLang {
  const l = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase();
  if (l.startsWith('zh-hk') || l.startsWith('yue') || l.startsWith('zh-mo')) return 'yue';
  if (l.startsWith('zh')) return 'zh';
  if (l.startsWith('vi')) return 'vi';
  return 'en';
}

/** Whether this browser can read aloud at all. */
export const canSpeak = (): boolean => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

/**
 * Whether this device can read `text` in its language: `lang`, the language HomeHub answered in, when it's
 * known; else guessed from the words. True while the browser hasn't listed its voices yet (some list them only
 * after a moment), so a tap still tries.
 */
export function hasVoiceFor(text: string, lang?: ReplyLang): boolean {
  if (!canSpeak()) return false;
  const voices = speechSynthesis.getVoices();
  return !voices.length || !!voiceFor(voices, lang ?? replyLang(text));
}

/**
 * Reads a reply aloud in its own language, stopping one still being read. `done` when it ends or is stopped.
 * `lang`: the language HomeHub answered in. Guessed from the words, a Cantonese answer naming several English
 * speakers ("通知緊廚房、Brenden's Speaker、Office Display…") was read as English (2026-12-12).
 */
export function sayAloud(text: string, done?: () => void, known?: ReplyLang): void {
  if (!canSpeak() || !text.trim()) { done?.(); return; }
  const lang = known ?? replyLang(text);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = SPEECH_LANG[lang];
  const voice = voiceFor(speechSynthesis.getVoices(), lang);
  if (voice) u.voice = voice;
  if (done) { u.onend = () => done(); u.onerror = () => done(); }
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/**
 * Lets an answer that comes later be read: iPhones and iPads read aloud only after the page has spoken
 * during a tap, so a silent word is said on the tap that sends or turns reading on.
 */
export function primeSpeech(): void {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if (canSpeak()) speechSynthesis.cancel();
}

type Recognizer = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};

function recognizerClass(): (new () => Recognizer) | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Whether this page can use its own 🎤: a browser with speech recognition, on a secure address. */
export const canListen = () => recognizerClass() !== null;

/**
 * Listens once in `lang`: `heard` gets the words so far as they come, `done` the last of them (empty
 * when nothing was heard) or why it couldn't listen. Returns a stop function.
 */
export function listenOnce(lang: MicLang, heard: (text: string) => void, done: (text: string, error?: string) => void): () => void {
  const Rec = recognizerClass();
  if (!Rec) { done('', 'not-allowed'); return () => undefined; }
  const rec = new Rec();
  rec.lang = SPEECH_LANG[lang];
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let text = '';
  let error: string | undefined;
  rec.onresult = (e) => {
    text = Array.from(e.results).map((r) => r[0]?.transcript ?? '').join('');
    heard(text);
  };
  rec.onerror = (e) => { error = e.error; };
  rec.onend = () => done(text.trim(), error === 'no-speech' || error === 'aborted' ? undefined : error);
  try { rec.start(); } catch { done('', 'busy'); }
  return () => { try { rec.stop(); } catch { /* already stopped */ } };
}
