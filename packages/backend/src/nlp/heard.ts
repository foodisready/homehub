import type { Lang } from './confirm';

/**
 * The language to answer a voice command in: Cantonese or Mandarin as the voice speaker heard it, over
 * a guess from the characters. The characters can't tell the two apart: 唱真的愛你 has 的 and no
 * Cantonese word, so it was guessed as Mandarin, and "Which speaker?" was asked, and listened for, in
 * Mandarin to someone speaking Cantonese (2026-12-03). English and Vietnamese are told apart from the
 * words reliably, so only Cantonese and Mandarin are swapped. With nothing heard (Chat), the guess stands.
 */
export function asHeard(guess: Lang, heard?: Lang | null): Lang {
  const chinese = (l?: Lang | null) => l === 'yue' || l === 'zh';
  return heard && chinese(heard) && chinese(guess) ? heard : guess;
}
