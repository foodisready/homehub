/**
 * "You can still return it" (2026-12-31, docs/RETURNS_PLAN.md): from the trips already kept, the things bought that
 * could still go back, with the last day. No Angular, so Node tests it; HomeHub Shopping (demo-home.ts) uses it now,
 * HomeHub's own receipts later.
 *
 * A line counts when it's Household, Personal care or Other at $15 or more, or any line of an online order. Food and
 * meals out never do. How long a shop gives is asked once per shop (by name), as 14, 30 or 90 days or Don't track (0);
 * Amazon starts at 30.
 */
import type { Category } from './shopping-logic';
import { dayName, money } from './shopping-logic';
import { t } from '../../shared/ui-lang';

export const RETURN_CHOICES = [14, 30, 90] as const;
export const RETURN_MIN_CENTS = 1500;
/** Shown on the List too when this many days or fewer are left. */
export const RETURN_URGENT_DAYS = 2;
const RETURN_CATEGORIES: readonly Category[] = ['household', 'personal', 'other'];
const DAY_MS = 86_400_000;

export interface ReturnTrip {
  id: number; day: string; store: string | null; kind: 'groceries' | 'dining' | 'online';
  items: { name: string; priceCents: number | null; category: Category | null; ret?: 'returned' | 'kept' }[];
}
export interface ReturnLine { tripId: number; index: number; name: string; store: string; day: string; priceCents: number; until: string; daysLeft: number }
export interface ReturnsView { items: ReturnLine[]; ask: string | null; windows: { store: string; days: number }[] }

/** A shop known by its name, whatever the case or spacing. */
export const storeKey = (store: string): string => store.trim().toLowerCase().replace(/\s+/g, ' ');

/** The days a shop gives without being asked: Amazon's 30. */
export const defaultDays = (store: string): number | null => (/\bamazon\b/i.test(store) ? 30 : null);

/** Whether a line could go back: not food, not a meal out, and worth the trip. */
export function countsForReturn(kind: ReturnTrip['kind'], category: Category | null, priceCents: number | null): boolean {
  if (kind === 'dining' || priceCents === null || priceCents <= 0) return false;
  if (kind === 'online') return true;
  return RETURN_CATEGORIES.includes(category ?? 'other') && priceCents >= RETURN_MIN_CENTS;
}

const addDays = (day: string, n: number): string => {
  const d = new Date(Date.parse(`${day}T12:00:00`) + n * DAY_MS);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const between = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);

/**
 * What can still go back, most urgent first; the shop to ask about (the newest trip with something that counts from a
 * shop not yet asked, while even 90 days hasn't passed); and the shops' answers, for changing them.
 */
export function returnsView(trips: readonly ReturnTrip[], days: Readonly<Record<string, number>>, today: string, guess: (name: string) => Category | null): ReturnsView {
  const items: ReturnLine[] = [];
  let ask: { store: string; day: string; id: number } | null = null;
  const known = new Map<string, string>();
  for (const trip of trips) {
    if (!trip.store) continue;
    const key = storeKey(trip.store);
    const counted = trip.items.map((i, index) => ({ i, index })).filter(({ i }) => countsForReturn(trip.kind, i.category ?? guess(i.name), i.priceCents));
    if (!counted.length) continue;
    known.set(key, known.get(key) ?? trip.store);
    const window = days[key] ?? defaultDays(trip.store);
    if (window === null || window === undefined) {
      if (between(trip.day, today) <= Math.max(...RETURN_CHOICES) && (!ask || trip.day > ask.day || (trip.day === ask.day && trip.id > ask.id))) ask = { store: trip.store, day: trip.day, id: trip.id };
      continue;
    }
    if (window <= 0) continue;
    const until = addDays(trip.day, window), daysLeft = between(today, until);
    if (daysLeft < 0) continue;
    for (const { i, index } of counted) {
      if (i.ret) continue;
      items.push({ tripId: trip.id, index, name: i.name, store: trip.store, day: trip.day, priceCents: i.priceCents as number, until, daysLeft });
    }
  }
  items.sort((a, b) => a.daysLeft - b.daysLeft || b.priceCents - a.priceCents || a.name.localeCompare(b.name));
  const windows = [...known].map(([key, store]) => ({ store, days: days[key] ?? defaultDays(store) ?? -1 }))
    .filter((w) => w.days >= 0).sort((a, b) => a.store.localeCompare(b.store));
  return { items, ask: ask?.store ?? null, windows };
}

/** "until Fri, Jan 29", "until tomorrow", "today is the last day". */
export function untilText(l: Pick<ReturnLine, 'until' | 'daysLeft'>): string {
  if (l.daysLeft <= 0) return t('today is the last day');
  if (l.daysLeft === 1) return t('until tomorrow');
  return t('until {day}', { day: dayName(l.until) });
}

/** "Lamp · Target · $34.99 · until tomorrow" for the List's reminder. */
export function returnSoonText(lines: readonly ReturnLine[]): string {
  const l = lines[0];
  const first = t('Return by {when}: {name}, {store} {price}', {
    when: l.daysLeft <= 0 ? t('today') : l.daysLeft === 1 ? t('tomorrow') : dayName(l.until), name: l.name, store: l.store, price: money(l.priceCents),
  });
  return lines.length > 1 ? `${first} ${lines.length === 2 ? t('and 1 more') : t('and {n} more', { n: lines.length - 1 })}` : first;
}

/** "14 days", or "Don't track" for 0. */
export const windowText = (n: number): string => (n <= 0 ? t('Don’t track') : t('{n} days', { n }));

const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const icsDay = (day: string) => day.replace(/-/g, '');

/** An all-day calendar entry on the last day, with an alert at 9 am the day before. */
export function returnIcs(l: ReturnLine, now = new Date()): string {
  const title = icsText(t('Last day to return {name} ({store})', { name: l.name, store: l.store }));
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HomeHub//Shopping//EN', 'BEGIN:VEVENT',
    `UID:return-${icsDay(l.day)}-${l.tripId}-${l.index}@homehub`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDay(l.until)}`, `DTEND;VALUE=DATE:${icsDay(addDays(l.until, 1))}`,
    `SUMMARY:${title}`, `DESCRIPTION:${icsText(`${money(l.priceCents)}, ${dayName(l.day)}`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:-PT15H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
