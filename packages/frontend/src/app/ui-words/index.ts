/**
 * Every word list for the screens (shared/ui-lang.ts), one file per part of the app, merged. The try-out imports
 * this (src/tryout/main.ts); HomeHub's own app loads it as a chunk of its own, only for someone whose Shopping page
 * is in another language (shared/app-ui-lang.ts), so it isn't made bigger by it. ui-words.spec.ts checks that each
 * t('…') in the code has all three languages here, with the same {names} as the English.
 */
import type { Words } from '../shared/ui-lang';
import { SHOP_MODE_WORDS } from './shop-mode';
import { SHOPPING_WORDS } from './shopping';
import { DONE_SHOPPING_WORDS } from './done-shopping';
import { TRYOUT_WORDS } from './tryout';
import { KITCHEN_WORDS } from './kitchen';
import { ONLINE_ORDER_WORDS } from './online-orders';
import { RETURN_WORDS } from './returns';

export const PARTS: Record<string, Words> = { 'shop-mode': SHOP_MODE_WORDS, shopping: SHOPPING_WORDS, 'done-shopping': DONE_SHOPPING_WORDS, tryout: TRYOUT_WORDS, kitchen: KITCHEN_WORDS, 'online-orders': ONLINE_ORDER_WORDS, returns: RETURN_WORDS };
export const WORDS: Words = Object.assign({}, ...Object.values(PARTS));
