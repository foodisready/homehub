import { InjectionToken } from '@angular/core';

/**
 * What HomeHub Shopping's visitor has used (2026-12-28), so its tips (demo/tryout-tips.ts) only suggest what they
 * haven't found yet. Told by the Shopping page and Shop mode; kept on the phone. Not provided in HomeHub itself.
 */
export type UsedFeature = 'shop' | 'kitchen' | 'recipes' | 'spending' | 'send' | 'budget' | 'aside' | 'scan' | 'ask' | 'lang' | 'share' | 'save';

export interface ShoppingUsed { used(what: UsedFeature): void }

export const SHOPPING_USED = new InjectionToken<ShoppingUsed>('what HomeHub Shopping’s visitor has used');
