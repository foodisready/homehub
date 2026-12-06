/**
 * Simplified Chinese to Hong Kong traditional (OpenCC's s2hk, in traditional-table.ts): for lyrics LRCLIB has
 * in simplified characters, shown as a Cantonese family reads them. The longest known phrase first (头发 is
 * 頭髮, 以后 is 以後), else character by character; anything else stays as it is.
 */
import { S2T_CHARS, S2T_PHRASES } from './traditional-table';
import { simplified } from './lang';

let chars: Map<string, string> | null = null;
let phrases: Map<string, string> | null = null;
let longest = 0;

function tables(): void {
  if (chars) return;
  chars = new Map();
  const list = [...S2T_CHARS];
  for (let i = 0; i + 1 < list.length; i += 2) chars.set(list[i], list[i + 1]);
  phrases = new Map(Object.entries(S2T_PHRASES));
  for (const k of phrases.keys()) longest = Math.max(longest, [...k].length);
}

export function toTraditional(text: string): string {
  tables();
  const s = [...text];
  let out = '';
  for (let i = 0; i < s.length;) {
    let hit = '';
    for (let n = Math.min(longest, s.length - i); n >= 2 && !hit; n--) {
      const t = phrases!.get(s.slice(i, i + n).join(''));
      if (t) { hit = t; i += n; }
    }
    if (hit) { out += hit; continue; }
    out += chars!.get(s[i]) ?? s[i];
    i++;
  }
  return out;
}

/** Whether a text is written in simplified characters (some character only simplified Chinese uses). */
export const isSimplified = (text: string): boolean => simplified(text);
