/**
 * A command the voice bridge read itself, in Cantonese, Mandarin or Vietnamese, sent to HomeHub as English
 * ("turn on 廚房燈"): HomeHub's answer, said in the language heard from the message catalog, with the name as
 * it was said (docs/MESSAGE_CATALOG_PLAN.md, stage 4). The bridge used to make these sentences itself from
 * HomeHub's English, by matching its text.
 *
 * Null when HomeHub has no words for it in that language (a run of protected devices, a scene's alarm): the
 * bridge then says its own, as before.
 */
import { say, type SaidMessage } from '../messages/say';
import { inLanguage, type NativeCommand } from './native-commands';
import type { ActionTaken } from './nlp.service';
import type { Lang } from './confirm';

/** How the bridge heard the command: the name as said, on, off or a scene, how long, and the Vietnamese verb. */
export interface SpokenCommand { name: string; action: 'on' | 'off' | 'scene'; minutes?: number; verb?: string }

/** The bridge's `spoken`, checked: null unless it's a command it read. */
export function readSpoken(v: unknown): SpokenCommand | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const name = typeof s['name'] === 'string' ? s['name'].trim().slice(0, 80) : '';
  const action = s['action'];
  if (!name || (action !== 'on' && action !== 'off' && action !== 'scene')) return null;
  const minutes = Number.isInteger(s['minutes']) && (s['minutes'] as number) > 0 && (s['minutes'] as number) <= 24 * 60 ? s['minutes'] as number : undefined;
  const verb = typeof s['verb'] === 'string' && s['verb'].trim() ? s['verb'].trim().slice(0, 12) : undefined;
  return { name, action, ...(minutes ? { minutes } : {}), ...(verb ? { verb } : {}) };
}

const succeeded = (a: ActionTaken) => (a.result as { success?: boolean } | undefined)?.success === true;

/** The rules' answer to the spoken command, in `lang`; null when HomeHub can't say it in it. */
export function sayAsHeard(result: { response: string; actions: ActionTaken[]; message?: SaidMessage }, spoken: SpokenCommand, lang: Lang): { response: string; actions: ActionTaken[] } | null {
  if (lang === 'en') return null;
  const { actions } = result;
  if (spoken.action === 'scene') {
    // Done in full: anything less (part run, held, protected, the alarm) is explained in English only.
    const done = actions.length > 0 && actions.every(succeeded) && !result.message && !/Ran part|being held|protected|alarm/i.test(result.response);
    return done ? { response: say('scene.done', lang, { scene: spoken.name }), actions } : null;
  }
  const command: NativeCommand = {
    lang: lang as NativeCommand['lang'], state: spoken.action === 'on', name: spoken.name,
    ...(spoken.minutes ? { minutes: spoken.minutes } : {}), ...(spoken.verb ? { verb: spoken.verb } : {}),
  };
  // Several devices with the name: aloud, a list of English names can't be read, so it asks for a new name.
  if (result.message?.id === 'power.which') return { response: say('power.which.aloud', lang, { name: spoken.name }), actions };
  const said = inLanguage(result, command);
  return said.response === result.response ? null : said;
}
