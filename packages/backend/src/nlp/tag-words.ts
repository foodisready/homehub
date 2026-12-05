/**
 * What Chat's green tags under an answer need from HomeHub: the language the question was asked in, and each
 * switched device's name as that language calls it (已閂：左邊車房門, not 已閂：Garage Left). The language
 * is the question's, as HomeHub answers in it: the app used to guess it from the answer's letters, which
 * an answer full of English speaker names fooled ("通知緊HomeHub Voice、Kitchen & Patio Sonos…" tagged "Paged").
 */
import { getDb } from '../db';
import { detectLang, type Lang } from '../language/lang';
import { nameIn } from './confirm';
import type { ActionTaken } from './nlp.service';

export interface TagWords { lang: Lang; names: Record<string, string> }

/**
 * The tags' language (the question's, or `known` when HomeHub decided it, such as a voice speaker's
 * Cantonese or Mandarin) and, outside English, the
 * name to show for each switched device, by its alias: its nickname in that language, if it has one.
 */
export function tagWords(actions: readonly ActionTaken[], message: string, known?: Lang | null): TagWords {
  const lang = known ?? detectLang(message);
  const names: Record<string, string> = {};
  if (lang === 'en') return { lang, names };
  const row = getDb().prepare('SELECT alias, nicknames FROM devices WHERE alias = ? COLLATE NOCASE');
  for (const a of actions) {
    const alias = a.tool === 'set_power_state' ? (a.result as { alias?: unknown } | null)?.alias : undefined;
    if (typeof alias !== 'string' || names[alias]) continue;
    const found = row.get(alias) as { alias: string; nicknames: string | null } | undefined;
    if (found) { const shown = nameIn(found, lang, message); if (shown !== alias) names[alias] = shown; }
  }
  return { lang, names };
}

/** The tags' words put on the answer: `lang`, and each switched device's `shown` name. */
export function withTagWords<T extends { actions: ActionTaken[]; lang?: Lang }>(result: T, message: string): T & { lang: Lang } {
  const { lang, names } = tagWords(result.actions, message, result.lang);
  const actions = result.actions.map((a) => {
    const alias = (a.result as { alias?: unknown } | null)?.alias;
    return a.tool === 'set_power_state' && typeof alias === 'string' && names[alias]
      ? { ...a, result: { ...(a.result as object), shown: names[alias] } } : a;
  });
  return { ...result, actions, lang };
}
