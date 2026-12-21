/**
 * Which part of the store a list item is in, for Shop mode on the Shopping page (2026-12-19): the product's own
 * category when a receipt has taught it (family/products.ts), otherwise a guess from the words in its name, in any
 * of the four languages. Anything not guessed is 'other', shown last.
 */
import { findProduct, type Unit } from './products';
import { priceSummary } from './prices';
import type { Category } from './shopping';
import { guessAisle } from './aisle-words';

export { guessAisle };

/** The order a store is usually walked: fresh food first, the middle aisles, then the rest. */
export const AISLE_ORDER: readonly Category[] = ['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];

/**
 * What it cost last time, as Shop mode says it: `cents` for a pound ('lb', weighed), for one ('each', bought several),
 * or for the receipt's line ('line': one, or a pack or bunch, as it rang up); `lineCents` the whole line, for what's
 * left to spend.
 */
export interface LastPrice {
  cents: number; per: 'lb' | 'each' | 'line'; lineCents: number; store: string | null; day: string;
  /** How the receipt weighed or counted it ('oz', 'kg'…), so the cart starts in the same unit; null when it didn't. */
  unit: Unit | null;
}

/** Each list item's aisle and what it last cost, for Shop mode. */
export function shopInfo(name: string): { aisle: Category; lastCents: number | null; last: LastPrice | null } {
  const p = findProduct(name);
  const s = p ? priceSummary(p.id) : null;
  const l = s?.last;
  const per = !l ? null : s!.basis === 'lb' ? 'lb' : l.unit === 'each' && l.quantity && Number.isInteger(l.quantity) && l.quantity > 1 ? 'each' : 'line';
  return {
    aisle: p?.category ?? guessAisle(name) ?? 'other',
    lastCents: l ? l.priceCents : null,
    last: l && per ? { cents: l.value, per, lineCents: l.priceCents, store: l.store, day: l.day, unit: l.unit } : null,
  };
}
