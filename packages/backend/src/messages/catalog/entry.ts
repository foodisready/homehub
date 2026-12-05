/**
 * The shape of a catalog entry (messages/catalog/index.ts). Each area of HomeHub has its own file of entries.
 *
 * `moment`: the English comes from the reply chosen in Settings → Replies (nlp/replies.ts).
 * `safety`: about the house's safety (garage doors, cameras, the alarm): never to be reworded in Settings.
 */
export interface Entry {
  readonly en: string;
  readonly yue: string;
  readonly zh: string;
  readonly vi: string;
  readonly params?: readonly string[];
  readonly moment?: 'on' | 'off' | 'timer' | 'scene';
  readonly safety?: boolean;
  /** What it's for, when the id doesn't say. */
  readonly note?: string;
}
