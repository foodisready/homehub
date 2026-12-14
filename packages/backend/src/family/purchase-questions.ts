/**
 * The questions about what was bought (family/purchases.ts), apart so the shopping tool's description
 * (family/shopping.ts) can list them without loading purchases.ts first.
 */
export const PURCHASE_QS = ['bought', 'last', 'often', 'amount', 'cost', 'spent', 'trip', 'where', 'last_visit',
  'top_items', 'dearest', 'top_stores', 'biggest', 'tax', 'trend', 'good_price', 'dining'] as const;
export type PurchaseQ = typeof PURCHASE_QS[number];
