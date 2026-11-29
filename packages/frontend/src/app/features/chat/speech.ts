/**
 * Speaking and listening for the wall display's Ask HomeHub panel, with the browser's own speech:
 * answers read aloud (any address), and its own 🎤 (only on a secure https:// address, where browsers
 * allow a page the microphone; at the home http:// address the keyboard's 🎤 does the listening).
 */
import { replyLang, type ReplyLang } from './action-label';

export type MicLang = ReplyLang;

/** What the browser's speech calls each language. */
export const SPEECH_LANG: Record<MicLang, string> = { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN' };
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

/** Reads a reply aloud in its own language, stopping one still being read. */
export function sayAloud(text: string): void {
  if (typeof speechSynthesis === 'undefined' || !text.trim()) return;
  const lang = SPEECH_LANG[replyLang(text)];
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().replace('_', '-') === lang.toLowerCase());
  if (voice) u.voice = voice;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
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
