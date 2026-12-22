import { setUiLang, uiLang, UI_LANGS, type UiLang } from './ui-lang';
import { isWallHome } from '../core/wall-home';

/**
 * HomeHub's own app in the language a person chose for their Shopping page (Settings → Preferences, or People for
 * someone else): set at each sign-in from what HomeHub sends (auth.service.ts), and kept with the signed-in person
 * on the phone, so Shop mode in a store with no signal is in it too. The words (ui-words/) are a chunk of their own,
 * loaded only for a language other than English. A wall display always stays in English, whoever unlocks it.
 */
let ready: Promise<void> = Promise.resolve();

export function useUiLang(given: string | null | undefined): Promise<void> {
  const want: UiLang = !isWallHome() && UI_LANGS.some((l) => l.id === given) ? given as UiLang : 'en';
  if (want === uiLang()) return ready;
  if (want === 'en') { setUiLang('en', {}); return (ready = Promise.resolve()); }
  return (ready = import('../ui-words').then(({ WORDS }) => setUiLang(want, WORDS), () => undefined));
}

/** Waited for before the Shopping page opens, so it starts in its language. */
export const uiLangReady = (): Promise<void> => ready;
