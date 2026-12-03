/**
 * Whether what the AI wants to say or play comes from what the person said. The AI's page tool once
 * announced "Please come over, someone is calling for you." on every speaker for "Call Chi Hong", Siri's
 * English for a Cantonese 開廚房燈 (2026-12-02): it made the message up. Said aloud in the house, or played,
 * only what was said.
 */
import { fold, hasChinese } from './native-commands';

const chars = (s: string) => [...fold(s).toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c));
const words = (s: string) => fold(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);

/**
 * Most of `part` is in `said`: for Chinese, its characters; else its words. A little rewording ("come
 * down" from "to come down") passes; a message that wasn't said doesn't.
 */
export function fromWhatWasSaid(part: string, said: string, enough = 0.6): boolean {
  if (!part.trim()) return false;
  if (hasChinese(part)) {
    const have = new Set(chars(said));
    const c = chars(part);
    return c.length > 0 && c.filter((x) => have.has(x)).length / c.length >= enough;
  }
  const have = new Set(words(said));
  const w = words(part);
  return w.length > 0 && w.filter((x) => have.has(x)).length / w.length >= enough;
}
