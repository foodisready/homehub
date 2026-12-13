/**
 * Tai chi's instructions as sound for the app's player (features/family/movement.component.ts), in HomeHub's own
 * voice: the one the house speakers use, with the Cantonese readings put right (voice bridge jyutping.py), which a
 * phone's own voice often lacks. Each step's words, and "breathe in" and "breathe out" said in time with the figure.
 *
 * Only a routine's own words are made, never text sent in. The voice bridge makes the speech and keeps it; HomeHub
 * fetches it and passes it on, as the bridge's address may not be reachable from a phone away from home. Made ahead
 * after a start (warmMovementSpeech), so the first person to follow along doesn't wait: a Cantonese step takes the
 * bridge 10 s or so on a Pi.
 */
import { say } from '../../messages/say';
import { logger } from '../../logger';
import { speechFor } from '../../sonos/clip';
import { isActiveServer } from '../../system/role';
import { getVoiceSettings, type VoiceLanguage } from '../../system/voice-bridge';
import { ROUTINES, routineById } from './routines';
import { moveWords } from './session';

const LANGS: VoiceLanguage[] = ['en', 'yue', 'zh', 'vi'];
/** A step: 'start', 'end', a move's id, a workout's 'rest', or a breath ('in', 'out'). */
export type SpeechStep = string;

/** The words for a step of a routine, as the speakers say them too (so the bridge keeps one copy), or null. */
export function wordsFor(routineId: string, step: SpeechStep, lang: VoiceLanguage): string | null {
  if (step === 'in') return say('movement.breathe_in', lang);
  if (step === 'out') return say('movement.breathe_out', lang);
  const r = routineById(routineId);
  if (!r) return null;
  if (step === 'start') return r.start[lang];
  if (step === 'end') return r.end[lang];
  if (step === 'rest') return r.rest?.words[lang] ?? null;
  const i = r.moves.findIndex((m) => m.id === step);
  return i < 0 ? null : moveWords(r, i, lang);
}

export class MovementSpeechError extends Error {}

const kept = new Map<string, { audio: Buffer; type: string; seconds: number }>();
const MOST_KEPT = 60;

/** The sound for a step: the audio, its type, and how long it plays. */
export async function speechOf(routineId: string, step: SpeechStep, lang: VoiceLanguage): Promise<{ audio: Buffer; type: string; seconds: number }> {
  const words = wordsFor(routineId, step, lang);
  if (!words) throw new MovementSpeechError('No such step');
  const key = `${lang}\n${words}`;
  const have = kept.get(key);
  if (have) return have;
  // Made for this computer (127.0.0.1), without the chime announcements start with.
  const made = await speechFor(words, lang, '127.0.0.1', null);
  const res = await fetch(made.url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new MovementSpeechError('The speech couldn’t be fetched from the voice bridge');
  const audio = Buffer.from(await res.arrayBuffer());
  const got = { audio, type: res.headers.get('content-type') ?? (made.url.endsWith('.flac') ? 'audio/flac' : 'audio/wav'), seconds: made.seconds };
  if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value as string);
  kept.set(key, got);
  return got;
}

/** Every step's words, for making ahead: each routine's steps and the two breaths, in each language voice is on in. */
export function allSteps(languages: readonly string[]): { routine: string; step: SpeechStep; lang: VoiceLanguage }[] {
  const out: { routine: string; step: SpeechStep; lang: VoiceLanguage }[] = [];
  for (const lang of LANGS.filter((l) => languages.includes(l))) {
    out.push({ routine: ROUTINES[0].id, step: 'in', lang }, { routine: ROUTINES[0].id, step: 'out', lang });
    for (const r of ROUTINES) for (const step of ['start', ...r.moves.map((m) => m.id), ...(r.rest ? ['rest'] : []), 'end']) out.push({ routine: r.id, step, lang });
  }
  return out;
}

let warming = false;

/**
 * Makes every step's speech ahead, one at a time, a while after HomeHub starts (the bridge first makes its own
 * replies ahead, and a speaker's command always goes first). Only the active server, with voice on.
 */
export function warmMovementSpeech(afterMs = 20 * 60_000): void {
  const t = setTimeout(async () => {
    if (warming || !isActiveServer()) return;
    const v = getVoiceSettings();
    if (!v.enabled) return;
    warming = true;
    let made = 0;
    try {
      for (const s of allSteps(v.languages)) {
        const words = wordsFor(s.routine, s.step, s.lang);
        if (!words) continue;
        try { await speechFor(words, s.lang, '127.0.0.1', null); made++; } catch { /* the bridge is busy or off: next time */ }
      }
      logger.info({ made }, 'Tai chi instructions made ahead');
    } finally { warming = false; }
  }, afterMs);
  t.unref?.();
}
