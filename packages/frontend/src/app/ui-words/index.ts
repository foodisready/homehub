/**
 * Every word list for the screens (shared/ui-lang.ts), one file per part of the app, merged. Only the try-out
 * imports this (src/tryout/main.ts), so HomeHub's own app isn't made bigger by it. ui-words.spec.ts checks that each
 * t('…') in the code has all three languages here, with the same {names} as the English.
 */
import type { Words } from '../shared/ui-lang';
import { SHOP_MODE_WORDS } from './shop-mode';
import { SHOPPING_WORDS } from './shopping';
import { DONE_SHOPPING_WORDS } from './done-shopping';
import { TRYOUT_WORDS } from './tryout';

export const PARTS: Record<string, Words> = { 'shop-mode': SHOP_MODE_WORDS, shopping: SHOPPING_WORDS, 'done-shopping': DONE_SHOPPING_WORDS, tryout: TRYOUT_WORDS };
export const WORDS: Words = Object.assign({}, ...Object.values(PARTS));
