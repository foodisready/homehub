/**
 * How each Chinese character in a song's lyrics is said, to sing along: Jyutping (粵拼) for Cantonese, pinyin
 * (拼音) for Mandarin. Worked out on this HomeHub (to-jyutping, pinyin-pro), from the words around each
 * character, so a character with two readings (行, 長, 樂) is usually, not always, read right.
 */
import { getJyutpingList } from 'to-jyutping';
import { pinyin } from 'pinyin-pro';
import { getVoiceSettings } from '../system/voice-bridge';
import { isSimplified } from '../language/traditional';
import type { Lyrics } from './lrclib';

export type SoundKind = 'jyutping' | 'pinyin';
export const SOUND_KINDS: readonly SoundKind[] = ['jyutping', 'pinyin'];

const HAN = /\p{Script=Han}/u;

/** Each character's sound, one per character of `text` (null for what isn't Chinese: spaces, letters, marks). */
export function soundsOf(text: string, kind: SoundKind): (string | null)[] {
  const chars = [...text];
  if (!chars.some((c) => HAN.test(c))) return chars.map(() => null);
  if (kind === 'jyutping') {
    const list = getJyutpingList(text);
    if (list.length === chars.length) return list.map(([c, s]) => (s && HAN.test(c) ? s : null));
  } else {
    const list = pinyin(text, { type: 'all' });
    if (list.length === chars.length) return list.map((x) => (x.isZh && x.pinyin ? x.pinyin : null));
  }
  // Not one to one (it shouldn't happen): a character at a time, without the words around it.
  return chars.map((c) => (HAN.test(c) ? soundsOf(c, kind)[0] : null));
}

/**
 * The sounds for lines as they're shown, worked out from `from` (the same lines in the script that reads best:
 * traditional for Jyutping, the original for pinyin) when each is the same length, else from what's shown.
 */
function linesOf(shown: string[], from: string[], kind: SoundKind): (string | null)[][] {
  return shown.map((t, i) => {
    const src = from[i];
    const s = src !== undefined && [...src].length === [...t].length ? soundsOf(src, kind) : soundsOf(t, kind);
    return [...t].map((c, k) => (HAN.test(c) ? s[k] : null));
  });
}

export interface Sounds {
  kind: SoundKind;
  /** For each timed line, a sound per character of its text. */
  synced: (string | null)[][] | null;
  /** For each line of the untimed words. */
  plain: (string | null)[][] | null;
}

const lyricLines = (l: Lyrics) => ({ synced: l.synced?.map((x) => x.text) ?? null, plain: l.plain?.split('\n') ?? null });

/** Whether there's anything to give sounds for: lyrics with Chinese in them. */
export function hasSounds(l: Lyrics | null): boolean {
  if (!l) return false;
  const { synced, plain } = lyricLines(l);
  return [...(synced ?? []), ...(plain ?? [])].some((t) => HAN.test(t));
}

/** Cantonese households get Jyutping first, Mandarin ones pinyin; else by how the song is written. */
export function defaultSoundKind(l: Lyrics): SoundKind {
  const langs = getVoiceSettings().languages;
  if (langs.includes('yue')) return 'jyutping';
  if (langs.includes('zh')) return 'pinyin';
  const { synced, plain } = lyricLines(l);
  return isSimplified([...(synced ?? []), ...(plain ?? [])].join('\n')) ? 'pinyin' : 'jyutping';
}

const kept = new WeakMap<Lyrics, Map<string, Sounds>>();

/**
 * The sounds for `shown` (the lyrics as they'll be shown) of `original` (as LRCLIB has them): Jyutping is
 * worked out from traditional characters (`traditional()`), pinyin from the original. Kept with the lyrics,
 * so asking again (every few seconds, as the Music page follows the song) is free.
 */
export function soundsFor(original: Lyrics, shown: Lyrics, kind: SoundKind, traditional: () => Lyrics): Sounds {
  const key = `${kind}:${shown === original ? 'original' : 'traditional'}`;
  const mine = kept.get(original) ?? new Map<string, Sounds>();
  kept.set(original, mine);
  const had = mine.get(key);
  if (had) return had;
  const s = lyricLines(shown);
  const f = lyricLines(kind === 'jyutping' ? (shown === original ? traditional() : shown) : original);
  const out: Sounds = {
    kind,
    synced: s.synced ? linesOf(s.synced, f.synced ?? [], kind) : null,
    plain: s.plain ? linesOf(s.plain, f.plain ?? [], kind) : null,
  };
  mine.set(key, out);
  return out;
}
