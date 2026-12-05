/**
 * A language pack: everything HomeHub needs to know about a language, as data, so adding one is filling in
 * a file (docs/MESSAGE_CATALOG_PLAN.md, "Onboarding another language"). The message catalog holds what's
 * said; a pack holds how the language puts it together and how to recognise it.
 */

export interface LanguagePack {
  /** Its code, as the catalog and the voice bridge use it: en, yue, zh, vi. */
  readonly code: string;
  /** Its name in English, and in itself. */
  readonly name: string;
  readonly native: string;
  /**
   * `complete`: every catalog message has it, and the tests fail on a gap. `partial`: still being
   * translated; a missing message falls back to English, and the tests list what's left.
   */
  readonly status: 'complete' | 'partial';
  /** Written in Chinese characters, or in letters. */
  readonly script: 'han' | 'latin';

  /** Joining a list: "A, B and C" is `sep: ', '`, `and: ' and '`; 「A、B同C」 is `sep: '、'`, `and: '同'`. */
  readonly list: { readonly sep: string; readonly and: string };

  /**
   * A while, in words. Each unit has its forms by count (`one`, `other`; `{n}` is the number); the parts
   * are joined with `join`. "1 hour 30 minutes", 1個鐘30分鐘, 1 tiếng 30 phút.
   */
  readonly duration: {
    readonly hour: { readonly one: string; readonly other: string };
    readonly minute: { readonly one: string; readonly other: string };
    readonly join: string;
  };

  /**
   * How to recognise it in text written with letters (Chinese is told apart by language/lang.ts):
   * `only` letters no other language here uses count for a lot; `shared` letters (accents French or
   * Spanish use too) count for a little; `words` are common words of its own.
   */
  readonly detect?: {
    readonly only?: RegExp;
    readonly shared?: RegExp;
    readonly words?: readonly string[];
  };
}
