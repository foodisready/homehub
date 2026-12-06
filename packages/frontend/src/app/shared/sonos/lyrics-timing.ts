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

/** Text in the pieces that are sung, with how many syllables each: spaces and punctuation ride along. */
function sungPieces(text: string): { text: string; weight: number }[] {
  const pieces: { text: string; weight: number }[] = [];
  for (const m of text.matchAll(/\p{Script=Han}|[\p{L}\p{N}'’]+|[^\p{Script=Han}\p{L}\p{N}'’]+/gu)) {
    const t = m[0];
    const sung = HAN.test(t) ? 1 : /[\p{L}\p{N}]/u.test(t) ? syllables(t) : 0;
    if (!sung && pieces.length) pieces[pieces.length - 1].text += t;
    else pieces.push({ text: t, weight: sung });
  }
  return pieces;
}

/** Pieces spread over start to end by their syllables, no slower than `most` a syllable. */
function spread(pieces: { text: string; weight: number }[], start: number, end: number, most = Infinity): Unit[] {
  const total = pieces.reduce((n, p) => n + p.weight, 0);
  if (!total) return [{ text: pieces.map((p) => p.text).join(''), start, end }];
  const per = Math.min((end - start) / total, most);
  let t = start;
  return pieces.map((p) => { const u = { text: p.text, start: t, end: t + p.weight * per }; t = u.end; return u; });
}

/**
 * A line in pieces with their times: from the lyrics' own word timing when they have it (a word of several
 * Chinese characters shared out a character each), else estimated, a Chinese character a syllable, an English
 * word by its syllables, spread over the line's time but no slower than SYLLABLE_MAX_MS a syllable.
 */
export function unitsOf(line: Line, next: number | null): Unit[] {
  const end = next ?? line.at + LAST_MS;
  if (line.words?.length) {
    return line.words.flatMap((w, i) => {
      const wEnd = line.words![i + 1]?.at ?? Math.min(end, w.at + 1200);
      const pieces = sungPieces(w.text);
      return pieces.length > 1 && HAN.test(w.text) ? spread(pieces, w.at, wEnd) : [{ text: w.text, start: w.at, end: wEnd }];
    });
  }
  return spread(sungPieces(line.text), line.at, end, SYLLABLE_MAX_MS);
}

/** A piece of text as shown with how it's said over it: a Chinese character and its sound, or other text and none. */
export interface Piece { text: string; sound: string | null }

/**
 * Each part of a line (its karaoke units, or the whole line) as pieces with their sounds: `sounds` has one per
 * character of `line`, as HomeHub sends them. A Chinese character is a piece of its own; letters and
 * punctuation run together up to a space (so a long run can still wrap), with no sound.
 */
export function soundPieces(parts: string[], line: string, sounds: (string | null)[] | null): Piece[][] {
  const chars = [...line];
  let at = 0;
  return parts.map((part) => {
    const out: Piece[] = [];
    for (const c of part) {
      // Follow along the line; word timing may differ from the line's text a little, so look a few ahead.
      let k = at;
      while (k < chars.length && k < at + 4 && chars[k] !== c) k++;
      let sound: string | null = null;
      if (chars[k] === c) { sound = sounds?.[k] ?? null; at = k + 1; }
      const last = out[out.length - 1];
      if (HAN.test(c)) out.push({ text: c, sound });
      else if (last && !HAN.test(last.text) && !/\s$/.test(last.text)) last.text += c;
      else out.push({ text: c, sound: null });
    }
    return out;
  });
}
