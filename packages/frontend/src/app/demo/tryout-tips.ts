/**
 * HomeHub Shopping's tips (2026-12-28): one at a time, about something the visitor hasn't used or found yet, when it
 * would help them, never at random. Each is shown on up to three days it's seen, then put away, as it is by Got it or
 * by using what it's about; a new one starts at most once a day. Plain logic (tested by tryout-tips.spec.ts); the card
 * is tryout-tip.component.ts, and what's been used is told through SHOPPING_USED (features/shopping/shopping-used.ts).
 */
import type { UsedFeature } from '../features/shopping/shopping-used';

export type TipId = 'kitchen' | 'prices' | 'scan' | 'aside' | 'recipes' | 'dining' | 'budget' | 'ask' | 'send' | 'lang' | 'share';

/** What the phone knows of how it's been used. */
export interface TipFacts {
  /** Grocery trips of their own (not the sample's). */
  ownTrips: number;
  /** Of those, trips with a price for at least one thing. */
  pricedTrips: number;
  /** Two of them on the same day: at more than one shop. */
  sameDay: boolean;
  /** One of them in the last two weeks has fresh food (the Kitchen tab has it). */
  freshRecent: boolean;
  /** Meals out kept (a restaurant's bill, 2026-12-28). */
  meals: number;
  /** Things on the list now. */
  listed: number;
  /** Days it's been opened (up to three). */
  visitDays: number;
  /** How many times each part has been used. */
  used: Partial<Record<UsedFeature, number>>;
}

/** What's kept on the phone: tips put away, the one showing and the days it's been seen, the day the last one began. */
export interface TipMemo { done: TipId[]; current?: { id: TipId; days: string[] } | null; lastStart?: string | null; off?: boolean }

interface Tip { id: TipId; feature?: UsedFeature; when: (f: TipFacts) => boolean }

/** In the order they're offered: the first that fits, not put away and not used. */
export const TIPS: readonly Tip[] = [
  { id: 'kitchen', feature: 'kitchen', when: (f) => f.freshRecent },
  { id: 'prices', when: (f) => f.pricedTrips >= 1 },
  { id: 'scan', feature: 'scan', when: (f) => f.ownTrips >= 1 && (f.used.shop ?? 0) >= 1 },
  { id: 'aside', feature: 'aside', when: (f) => f.sameDay || f.ownTrips >= 3 },
  { id: 'recipes', feature: 'recipes', when: (f) => f.ownTrips >= 1 },
  { id: 'dining', when: (f) => f.ownTrips >= 2 && f.meals === 0 },
  { id: 'budget', feature: 'budget', when: (f) => (f.used.shop ?? 0) >= 2 },
  { id: 'ask', feature: 'ask', when: (f) => f.ownTrips >= 2 },
  { id: 'send', feature: 'send', when: (f) => f.listed >= 3 && f.visitDays >= 2 },
  { id: 'lang', feature: 'lang', when: (f) => f.ownTrips >= 3 },
  { id: 'share', feature: 'share', when: (f) => f.ownTrips >= 4 },
];

/** Days a tip is shown before it's put away unanswered. */
export const TIP_DAYS = 3;

const fits = (tip: Tip, f: TipFacts, memo: TipMemo) => !memo.done.includes(tip.id) && !(tip.feature && f.used[tip.feature]) && tip.when(f);

/** The tip to show today, if any, and what to keep for next time. */
export function pickTip(f: TipFacts, memo: TipMemo, today: string): { tip: TipId | null; memo: TipMemo } {
  if (memo.off) return { tip: null, memo };
  let m: TipMemo = { ...memo, done: [...memo.done] };
  const cur = m.current ? TIPS.find((x) => x.id === m.current!.id) : undefined;
  if (cur && m.current) {
    const seenToday = m.current.days.includes(today);
    if (fits(cur, f, m) && (seenToday || m.current.days.length < TIP_DAYS)) {
      if (!seenToday) m.current = { id: cur.id, days: [...m.current.days, today] };
      return { tip: cur.id, memo: m };
    }
    m = { ...m, done: [...m.done, cur.id], current: null };
  } else if (m.current) {
    m = { ...m, current: null };
  }
  if (m.lastStart === today) return { tip: null, memo: m };
  const next = TIPS.find((x) => fits(x, f, m));
  if (!next) return { tip: null, memo: m };
  return { tip: next.id, memo: { ...m, current: { id: next.id, days: [today] }, lastStart: today } };
}

/** Got it, or its button used: put away; the next comes another day. */
export function putAway(memo: TipMemo, id: TipId): TipMemo {
  return { ...memo, done: memo.done.includes(id) ? memo.done : [...memo.done, id], current: memo.current?.id === id ? null : memo.current };
}

/** The facts from the trips and the list kept on the phone; guess: the aisle a thing's name is in (aisle-words.ts). */
export function tipFacts(
  trips: readonly { day: string; kind: string; sample?: boolean; items: readonly { name: string; priceCents: number | null; category: string | null }[] }[],
  listed: number, visitDays: number, used: TipFacts['used'], today: string, guess: (name: string) => string | null = () => null,
): TipFacts {
  const own = trips.filter((x) => !x.sample && x.kind === 'groceries');
  const days = own.map((x) => x.day);
  const since = Date.parse(`${today}T12:00:00`) - 14 * 86_400_000;
  const freshRecent = own.some((x) => Date.parse(`${x.day}T12:00:00`) >= since
    && x.items.some((it) => FRESH.has(it.category ?? guess(it.name) ?? '')));
  return {
    ownTrips: own.length,
    pricedTrips: own.filter((x) => x.items.some((it) => (it.priceCents ?? 0) > 0)).length,
    sameDay: new Set(days).size < days.length,
    meals: trips.filter((x) => !x.sample && x.kind === 'dining').length,
    freshRecent, listed, visitDays, used,
  };
}
/** What the Kitchen tab keeps (demo-kitchen.ts). */
const FRESH: ReadonlySet<string> = new Set(['produce', 'meat', 'dairy', 'bakery']);
