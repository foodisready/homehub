/**
 * Import a saved list (2026-12-20): a file from the shopping try-out's Save my list (app/demo/demo-home.ts
 * exportFile), read and checked before anything is added. The Shopping page then adds the items, puts what was in the
 * cart back in it with its prices, and saves the trips as typed trips, through the usual API.
 */
import type { CartUnit, Category } from './shopping-logic';
import { t } from '../../shared/ui-lang';

export interface ImportItem { name: string; ticked: boolean; quantity: number | null; priceCents: number | null; unit: CartUnit | null }
export interface ImportTrip {
  day: string; store: string | null; totalCents: number; taxCents: number | null; kind: 'groceries' | 'dining' | 'online'; tipCents: number | null;
  /** An order brought in from Amazon's file in the try-out: HomeHub leaves it out when it's already there. */
  orderRef?: string | null;
  items: { name: string; priceCents: number | null; quantity: number | null; category: Category | null; unit: string | null; ret?: 'returned' | 'kept' }[];
}
/**
 * The rest is HomeHub Shopping's own, for Open a saved copy there; HomeHub doesn't use it. kitchen: the Kitchen tab's
 * marks (demo-kitchen.ts). products: running low's Not yet and Don't suggest, by name. aisles: things moved to another
 * part of the store in Shop mode, by name. aisleOrder: the visitor's store's order of its parts. Each only when there's
 * something in it.
 */
export interface ImportPlan {
  items: ImportItem[]; trips: ImportTrip[];
  kitchen?: { key: string; done: 'used' | 'frozen' | 'wasted' | 'out'; at: string }[];
  products?: Record<string, { remind?: 'yes' | 'never'; snoozeUntil?: string }>;
  aisles?: Record<string, Category>;
  aisleOrder?: Category[];
  /** How long each shop gives for returns, by name (returns-logic.ts); 0: don't track. */
  returnDays?: Record<string, number>;
}

const UNITS = ['each', 'lb', 'oz', 'kg'];
const CATEGORIES = ['produce', 'meat', 'dairy', 'bakery', 'pantry', 'frozen', 'snacks', 'household', 'personal', 'other'];
const cents = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_000_000 ? (v as number) : null);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** What's in the file, checked; a sentence when it isn't a saved list. */
export function readImport(text: string): ImportPlan | string {
  let f: Record<string, unknown>;
  try { f = JSON.parse(text); } catch { return t('That file isn’t a saved shopping list.'); }
  if (!f || f['homehub'] !== 'shopping-list' || f['version'] !== 1) return t('That file isn’t a saved shopping list.');
  const items: ImportItem[] = [];
  for (const raw of Array.isArray(f['items']) ? (f['items'] as Record<string, unknown>[]).slice(0, 200) : []) {
    const name = str(raw?.['name'], 80);
    if (!name) continue;
    const q = Number(raw['cartQuantity']);
    items.push({
      name, ticked: raw['ticked'] === true,
      quantity: raw['cartQuantity'] != null && Number.isFinite(q) && q >= 0.1 && q <= 99 ? q : null,
      // A deal's one price may be to a hundredth of a cent (3 for $2: 66.67).
      priceCents: typeof raw['cartPriceCents'] === 'number' && raw['cartPriceCents'] >= 0 && raw['cartPriceCents'] <= 100_000 ? Math.round(raw['cartPriceCents'] * 100) / 100 : null,
      unit: UNITS.includes(raw['cartUnit'] as string) ? (raw['cartUnit'] as CartUnit) : null,
    });
  }
  const trips: ImportTrip[] = [];
  for (const raw of Array.isArray(f['trips']) ? (f['trips'] as Record<string, unknown>[]).slice(0, 5000) : []) {
    const day = typeof raw?.['day'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw['day']) ? raw['day'] : null;
    const total = cents(raw?.['totalCents']);
    if (!day || total === null) continue;
    const orderRef = str(raw['orderRef'], 60);
    // An online order only with its order number, so bringing it in twice adds it once.
    const kind = raw['kind'] === 'dining' ? 'dining' : raw['kind'] === 'online' && orderRef ? 'online' : 'groceries';
    trips.push({
      day, store: str(raw['store'], 60), totalCents: total, taxCents: cents(raw['taxCents']), kind, tipCents: kind === 'dining' ? cents(raw['tipCents']) : null, ...(orderRef ? { orderRef } : {}),
      items: kind === 'dining' ? [] : (Array.isArray(raw['items']) ? (raw['items'] as Record<string, unknown>[]) : []).slice(0, 200).flatMap((i) => {
        const name = str(i?.['name'], 80);
        if (!name) return [];
        const q = Number(i['quantity']);
        return [{ name, priceCents: cents(i['priceCents']), quantity: i['quantity'] != null && Number.isFinite(q) && q > 0 && q < 10_000 ? q : null,
          category: CATEGORIES.includes(i['category'] as string) ? (i['category'] as Category) : null, unit: typeof i['unit'] === 'string' ? i['unit'].slice(0, 8) : null,
          ...(i['ret'] === 'returned' || i['ret'] === 'kept' ? { ret: i['ret'] as 'returned' | 'kept' } : {}) }];
      }),
    });
  }
  if (!items.length && !trips.length) return t('There’s nothing in that file to bring in.');
  const kitchen = (Array.isArray(f['kitchen']) ? (f['kitchen'] as Record<string, unknown>[]).slice(0, 2000) : []).flatMap((m) => {
    const key = str(m?.['key'], 200), done = m?.['done'], at = m?.['at'];
    return key && key.includes('|') && (done === 'used' || done === 'frozen' || done === 'wasted' || done === 'out') && typeof at === 'string' && DAY.test(at)
      ? [{ key, done: done as 'used' | 'frozen' | 'wasted' | 'out', at }] : [];
  });
  const products: NonNullable<ImportPlan['products']> = {};
  for (const [k, v] of isObject(f['products']) ? Object.entries(f['products']).slice(0, 2000) : []) {
    const key = str(k, 80);
    if (!key || !isObject(v)) continue;
    const remind = v['remind'] === 'yes' || v['remind'] === 'never' ? v['remind'] : undefined;
    const snoozeUntil = typeof v['snoozeUntil'] === 'string' && DAY.test(v['snoozeUntil']) ? v['snoozeUntil'] : undefined;
    if (remind || snoozeUntil) products[key] = { ...(remind ? { remind } : {}), ...(snoozeUntil ? { snoozeUntil } : {}) };
  }
  const aisles: NonNullable<ImportPlan['aisles']> = {};
  for (const [k, v] of isObject(f['aisles']) ? Object.entries(f['aisles']).slice(0, 2000) : []) {
    const key = str(k, 80);
    if (key && CATEGORIES.includes(v as string)) aisles[key] = v as Category;
  }
  // The store's order only whole: each part once.
  const order = f['aisleOrder'];
  const aisleOrder = Array.isArray(order) && order.length === CATEGORIES.length && CATEGORIES.every((c) => order.includes(c)) ? order as Category[] : null;
  const returnDays: Record<string, number> = {};
  for (const [k, v] of isObject(f['returnDays']) ? Object.entries(f['returnDays']).slice(0, 500) : []) {
    const key = str(k, 60);
    if (key && (v === 0 || v === 14 || v === 30 || v === 90)) returnDays[key] = v;
  }
  return {
    items, trips, ...(Object.keys(returnDays).length ? { returnDays } : {}), ...(kitchen.length ? { kitchen } : {}), ...(Object.keys(products).length ? { products } : {}),
    ...(Object.keys(aisles).length ? { aisles } : {}), ...(aisleOrder ? { aisleOrder } : {}),
  };
}

/** The change to an item that puts it in the cart as it was saved; null when it was only on the list. */
export function cartChange(i: ImportItem): Record<string, unknown> | null {
  const c: Record<string, unknown> = {};
  if (i.ticked) c['ticked'] = true;
  if (i.quantity !== null) c['quantity'] = i.quantity;
  if (i.priceCents !== null) c['priceCents'] = i.priceCents;
  if (i.unit !== null) c['unit'] = i.unit;
  return Object.keys(c).length ? c : null;
}

/** "11 items and 2 trips" */
export function importText(p: ImportPlan): string {
  const items = p.items.length === 1 ? t('1 item') : t('{n} items', { n: p.items.length });
  const trips = p.trips.length === 1 ? t('1 trip') : t('{n} trips', { n: p.trips.length });
  if (p.items.length && p.trips.length) return t('{items} and {trips}', { items, trips });
  return p.items.length ? items : p.trips.length ? trips : '';
}
