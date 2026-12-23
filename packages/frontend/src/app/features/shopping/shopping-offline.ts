/**
 * Shopping with no signal (2026-12-20): changes to the list are kept on the phone as a queue of what was done, shown
 * at once over the last list HomeHub sent, and sent in order when HomeHub can be reached again. Each change says
 * what the item should become (ticked, this price), not "toggle", so sending it late, or twice, gives the same list.
 * An item added with no signal has a stand-in id below zero until HomeHub gives it its own.
 */
import type { CartUnit, Category } from './shopping-logic';
import { t } from '../../shared/ui-lang';

/** held: set aside at a shop while going on to another ({ store, day }), or back in the cart (null). */
export interface ItemChange { ticked?: boolean; name?: string; quantity?: number; priceCents?: number | null; unit?: CartUnit; aisle?: Category; held?: { store: string; day: string } | null }

/** at: when it was done, so "in the cart at" is when it went in, not when it was sent. */
export type Op =
  | { kind: 'add'; id: number; name: string; low?: boolean; at: string }
  | { kind: 'patch'; id: number; change: ItemChange; at: string }
  | { kind: 'delete'; id: number; at: string };

/** The fields of a list item a queued change can touch. */
export interface OfflineItem {
  id: number; name: string; ticked: boolean; tickedAt?: string | null; tickedBy: string | null; addedBy: string | null; addedAt: string;
  reason?: string | null; cartQuantity?: number | null; cartPriceCents?: number | null; cartUnit?: CartUnit | null;
  held?: { store: string; day: string } | null;
}

const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** The queue with this change added: changes to one item merge (the later value wins), and an item added and then removed here is never sent. */
export function enqueue(ops: readonly Op[], op: Op): Op[] {
  if (op.kind === 'add') {
    return ops.some((o) => o.kind === 'add' && key(o.name) === key(op.name)) ? [...ops] : [...ops, op];
  }
  if (op.kind === 'delete') {
    if (op.id < 0) return ops.filter((o) => o.id !== op.id);
    return [...ops.filter((o) => !(o.id === op.id && o.kind === 'patch')), op];
  }
  let last = -1;
  ops.forEach((o, n) => { if (o.id === op.id) last = n; });
  const prev = last >= 0 ? ops[last] : null;
  if (prev?.kind === 'patch') {
    const out = [...ops];
    out[last] = { ...prev, change: { ...prev.change, ...op.change }, at: op.change.ticked !== undefined ? op.at : prev.at };
    return out;
  }
  return prev?.kind === 'delete' ? [...ops] : [...ops, op];
}

/** The list as it is on this phone: HomeHub's last list with the changes not sent yet. me: who's doing it, as the list shows names. */
export function applyOps<T extends OfflineItem>(items: readonly T[], ops: readonly Op[], me: string | null): T[] {
  let out = [...items];
  for (const op of ops) {
    if (op.kind === 'add') {
      if (out.some((i) => !i.ticked && key(i.name) === key(op.name))) continue;
      out.push({ id: op.id, name: op.name, ticked: false, tickedAt: null, tickedBy: null, addedBy: me, addedAt: op.at,
        reason: op.low ? 'running low' : null, cartQuantity: null, cartPriceCents: null, cartUnit: null } as unknown as T);
    } else if (op.kind === 'delete') {
      out = out.filter((i) => i.id !== op.id);
    } else {
      const c = op.change;
      out = out.map((i) => (i.id !== op.id ? i : {
        ...i,
        ...(c.name !== undefined ? { name: c.name } : {}),
        ...(c.ticked !== undefined ? { ticked: c.ticked, tickedAt: c.ticked ? op.at : null, tickedBy: c.ticked ? me : null, ...(c.ticked ? {} : { held: null }) } : {}),
        ...(c.held !== undefined ? { held: c.held } : {}),
        ...(c.quantity !== undefined ? { cartQuantity: c.quantity } : {}),
        ...(c.priceCents !== undefined ? { cartPriceCents: c.priceCents } : {}),
        ...(c.unit !== undefined ? { cartUnit: c.unit } : {}),
        ...(c.aisle !== undefined ? { aisle: c.aisle } : {}),
      }));
    }
  }
  return out;
}

/** After HomeHub added an item: the changes still queued for its stand-in id, moved to its own. */
export function renumber(ops: readonly Op[], from: number, to: number): Op[] {
  return ops.map((o) => (o.id === from ? { ...o, id: to } : o));
}

/** A stand-in id for an item added here, below every one in use. */
export function standInId(items: readonly { id: number }[], ops: readonly Op[]): number {
  return Math.min(0, ...items.map((i) => i.id), ...ops.map((o) => o.id)) - 1;
}

/** HomeHub couldn't be reached (no signal, or the box or its connection is down), as opposed to saying no. */
export function unreachable(status: number): boolean {
  return status === 0 || status === 502 || status === 503 || status === 504;
}

/** "3 changes not sent yet" in Shop mode's offline line. */
export function pendingText(n: number): string {
  return !n ? t('nothing to send') : n === 1 ? t('1 change to send') : t('{n} changes to send', { n });
}
