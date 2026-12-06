/**
 * Karaoke timing for a line of lyrics (the Music page's lyrics, lyrics.component.ts): when each character or
 * word is sung. No Angular, so Node tests it directly (lyrics-timing.spec.ts).
 */
export interface Word { at: number; text: string }
export interface Line { at: number; text: string; words?: Word[] }

/** A piece of a line that's sung: a Chinese character, an English word; with when it starts and ends. */
export interface Unit { text: string; start: number; end: number }

/** At most this long per syllable when estimating, so a long pause before the next line doesn't stretch it. */
const SYLLABLE_MAX_MS = 520;
/** The last line, or a word's end when timed by the word: how long it's sung at most. */
const LAST_MS = 4_000;

const HAN = /\p{Script=Han}/u;

/** English syllables, roughly: groups of vowels. At least one. */
const syllables = (w: string) => Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) ?? []).length);

/**
 * A line in pieces with their times: from the lyrics' own word timing when they have it, else estimated, a
 * Chinese character a syllable, an English word by its syllables, spread over the line's time but no slower
 * than SYLLABLE_MAX_MS a syllable. Spaces and punctuation ride along with the piece before them.
 */
export function unitsOf(line: Line, next: number | null): Unit[] {
  const end = next ?? line.at + LAST_MS;
  if (line.words?.length) {
    return line.words.map((w, i) => ({ text: w.text, start: w.at, end: line.words![i + 1]?.at ?? Math.min(end, w.at + 1200) }));
  }
  const pieces: { text: string; weight: number }[] = [];
  for (const m of line.text.matchAll(/\p{Script=Han}|[\p{L}\p{N}'’]+|[^\p{Script=Han}\p{L}\p{N}'’]+/gu)) {
    const t = m[0];
    const sung = HAN.test(t) ? 1 : /[\p{L}\p{N}]/u.test(t) ? syllables(t) : 0;
    if (!sung && pieces.length) pieces[pieces.length - 1].text += t;
    else pieces.push({ text: t, weight: sung });
  }
  const total = pieces.reduce((n, p) => n + p.weight, 0);
  if (!total) return [{ text: line.text, start: line.at, end }];
  const per = Math.min((end - line.at) / total, SYLLABLE_MAX_MS);
  let t = line.at;
  return pieces.map((p) => { const u = { text: p.text, start: t, end: t + p.weight * per }; t = u.end; return u; });
}

