/**
 * Use soon: fresh food bought on a trip, to eat before it spoils (docs/SHOPPING_SMARTS_PLAN.md). "Tofu, bought
 * Monday: 1 day left."
 *
 * A trip's item counts when its product has a fridge life (keeps_days: from a receipt, or set by the household),
 * so frozen, dried and canned things, and anything not known from a receipt, don't. It's shown from two days
 * before it's due, until it's marked Used or Thrown out, and drops off by itself three days after. What was
 * thrown out is counted in Spending: a nudge, not a score.
 *
 * Asked by voice or in Chat ("what should we use up?", 雪櫃有咩要食咗佢？), and, only if the household turns it on,
 * said on the speakers once in the afternoon when something is due that day (the spoken reminders' queue).
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { emitShopping } from '../socket';
import { awayPausesFamily } from '../home/away-state';
import { isActiveServer } from '../system/role';
import { getVoiceSettings, type VoiceLanguage } from '../system/voice-bridge';
import { dayKey, localTime } from './checkin';
import { langOf } from './page';
import { getProduct } from './products';
import { nameIn } from './restock';
import { ShoppingError, type ShoppingAnswer } from './shopping';

export interface FreshItem {
  /** The trip item's id. */
  id: number;
  productId: number;
  name: string;
  /** The trip's day. */
  day: string;
  keepsDays: number;
  /** Days before it's due: 0 is today, below 0 past it. */
  daysLeft: number;
  priceCents: number | null;
  /** Meat or fish (tofu too): suggested for the freezer. Anything can be put in it. */
  freezable: boolean;
  /** Taken out of the freezer that day: fresh again for THAWED_KEEPS days. */
  thawed: string | null;
}

export const USE_SOON = { within: 2, dropAfter: 3 };
/** Days food keeps once it's out of the freezer. */
export const THAWED_KEEPS = 2;
/** Days in the freezer after which it's suggested to use it next. */
export const FREEZER_LONG = 90;
const DAY_MS = 86_400_000;
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);

/**
 * Fresh food not yet used or thrown out, soonest first: due within `within` days, and up to three days past. What's
 * in the freezer isn't, until it's taken out (then it has THAWED_KEEPS days).
 */
export function useSoon(today = dayKey(new Date()), within = USE_SOON.within): FreshItem[] {
  const oldest = dayKey(new Date(Date.parse(`${today}T12:00:00`) - 400 * DAY_MS));
  const rows = getDb().prepare(`SELECT i.id, i.product_id, i.price_cents, i.thawed_at, t.day, p.name_en, p.keeps_days, COALESCE(p.category, i.category) AS category FROM shopping_trip_items i
    JOIN shopping_trips t ON t.id = i.trip_id JOIN shopping_products p ON p.id = i.product_id
    WHERE p.keeps_days IS NOT NULL AND i.used_at IS NULL AND (i.frozen_at IS NULL OR i.thawed_at IS NOT NULL)
      AND (i.price_cents IS NULL OR i.price_cents > 0) AND t.day >= ? AND t.day <= ?
    ORDER BY t.day, i.id`).all(oldest, today) as { id: number; product_id: number; price_cents: number | null; thawed_at: string | null; day: string; name_en: string; keeps_days: number; category: string | null }[];
  return rows
    .map((r) => ({ id: r.id, productId: r.product_id, name: r.name_en, day: r.day, keepsDays: r.keeps_days, priceCents: r.price_cents,
      daysLeft: r.thawed_at ? Math.min(r.keeps_days, THAWED_KEEPS) - between(r.thawed_at, today) : r.keeps_days - between(r.day, today),
      freezable: r.category === 'meat', thawed: r.thawed_at }))
    .filter((f) => f.daysLeft <= within && f.daysLeft > -USE_SOON.dropAfter)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
}

/** What's in the freezer, one line a product: oldest first in `ids`, which is the one taken out first. */
export interface FreezerItem {
  productId: number;
  name: string;
  /** The trip items, the longest in first. */
  ids: number[];
  count: number;
  /** The day the first of them went in, and how many days ago. */
  since: string;
  days: number;
  /** In there FREEZER_LONG days or more: use it next. */
  long: boolean;
}

export function freezer(today = dayKey(new Date())): FreezerItem[] {
  const rows = getDb().prepare(`SELECT i.id, i.product_id, i.frozen_at, p.name_en FROM shopping_trip_items i JOIN shopping_products p ON p.id = i.product_id
    WHERE i.frozen_at IS NOT NULL AND i.thawed_at IS NULL AND i.used_at IS NULL ORDER BY i.frozen_at, i.id`)
    .all() as { id: number; product_id: number; frozen_at: string; name_en: string }[];
  const by = new Map<number, FreezerItem>();
  for (const r of rows) {
    const g = by.get(r.product_id);
    if (g) { g.ids.push(r.id); g.count++; continue; }
    const days = Math.max(0, between(r.frozen_at, today));
    by.set(r.product_id, { productId: r.product_id, name: r.name_en, ids: [r.id], count: 1, since: r.frozen_at, days, long: days >= FREEZER_LONG });
  }
  // Longest in first: it's the one to use next.
  return [...by.values()].sort((a, b) => a.since.localeCompare(b.since) || a.name.localeCompare(b.name));
}

export type FreshDone = 'used' | 'wasted' | 'frozen' | 'thawed';
const DONE: readonly FreshDone[] = ['used', 'wasted', 'frozen', 'thawed'];

/**
 * Used, Thrown out, In the freezer (from the day it was bought, or `day`), Taken out of the freezer, or none of
 * them again (Undo; for what came out of the freezer, Undo is 'frozen' again).
 */
export function markFresh(id: number, done: FreshDone | null, today = dayKey(new Date()), day?: string): void {
  if (done !== null && !DONE.includes(done)) throw new ShoppingError('done is used, wasted, frozen, thawed or null.');
  if (day !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today)) throw new ShoppingError('day is a date, not after today.');
  const db = getDb();
  const row = db.prepare(`SELECT i.frozen_at, t.day FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.id = ? AND i.product_id IS NOT NULL`).get(id) as { frozen_at: string | null; day: string } | undefined;
  if (!row) throw new ShoppingError('That item isn’t known.');
  const set = (usedAt: string | null, wasted: number | null, frozenAt: string | null, thawedAt: string | null) =>
    db.prepare('UPDATE shopping_trip_items SET used_at = ?, wasted = ?, frozen_at = ?, thawed_at = ? WHERE id = ?').run(usedAt, wasted, frozenAt, thawedAt, id);
  if (done === null) set(null, null, null, null);
  // What came out of the freezer keeps the day it went in, so its story stays whole.
  else if (done === 'used') set(today, null, row.frozen_at, null);
  else if (done === 'wasted') set(today, 1, row.frozen_at, null);
  else if (done === 'frozen') set(null, null, day ?? row.frozen_at ?? row.day, null);
  else {
    if (!row.frozen_at) throw new ShoppingError('That isn’t in the freezer.');
    set(null, null, row.frozen_at, today);
  }
  emitShopping();
}

/** Several into the freezer at once ("Put all the meat in the freezer", or a receipt's), each from the day it was bought. */
export function freezeAll(ids: number[]): number {
  const db = getDb();
  let n = 0;
  db.transaction(() => {
    const one = db.prepare(`UPDATE shopping_trip_items SET frozen_at = COALESCE(frozen_at, (SELECT day FROM shopping_trips WHERE id = trip_id)),
      thawed_at = NULL, used_at = NULL, wasted = NULL WHERE id = ? AND product_id IS NOT NULL`);
    for (const id of new Set(ids)) n += one.run(id).changes;
  })();
  if (n) emitShopping();
  return n;
}

/** What was thrown out in a month (by the day it was marked): for Spending. */
export function thrownOut(month: string): { cents: number; items: number } {
  const r = getDb().prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN price_cents > 0 THEN price_cents ELSE 0 END), 0) AS c
    FROM shopping_trip_items WHERE wasted = 1 AND used_at >= ? AND used_at <= ?`).get(`${month}-01`, `${month}-31`) as { n: number; c: number };
  return { cents: r.c, items: r.n };
}

// ── Asked by voice and in Chat ──────────────────────────────────

/** "What should we use up?", 雪櫃有咩要食咗佢？, 冰箱里有什么要先吃？, "có gì cần ăn trước?": the language asked in, or null. */
export function readUseSoonAsk(text: string): Lang | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 80) return null;
  const lang = langOf(t);
  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+)?/i, '');
    return /^what\s+(?:should|do|must)\s+(?:we|i)\s+(?:use\s+up|eat\s+(?:up\s+)?first|need\s+to\s+(?:use(?:\s+up)?|eat)(?:\s+first)?)(?:\s+(?:soon|first|today))?$/i.test(s)
      || /^what\s+needs\s+(?:using\s+up|to\s+be\s+used(?:\s+up)?|eating|to\s+be\s+eaten)(?:\s+(?:soon|first|today))?$/i.test(s)
      || /^what(?:'s|’s|\s+is)\s+(?:going\s+off|about\s+to\s+go\s+(?:off|bad)|expiring)(?:\s+soon)?$/i.test(s)
      ? lang : null;
  }
  if (lang === 'vi') {
    const s = t.replace(/\s+(?:vậy|thế|nhỉ|hả|ạ|không)$/iu, '');
    return /^(?:có\s+)?(?:gì|món\s+gì|đồ\s+gì)\s+(?:cần|phải|nên)\s+(?:ăn|dùng)\s+(?:trước|sớm|hết)$/iu.test(s)
      || /^(?:cần|phải|nên)\s+(?:ăn|dùng)\s+(?:gì|món\s+gì)\s+(?:trước|sớm)$/iu.test(s)
      || /^(?:có\s+)?(?:gì|đồ\s+gì|món\s+gì)\s+sắp\s+(?:hư|hỏng|hết\s+hạn)$/iu.test(s)
      ? lang : null;
  }
  const s = t.replace(/\s+/gu, '');
  return /^(?:雪櫃|雪柜|冰箱)?(?:裡面|里面|入面|度|裡|里)?有(?:咩|乜嘢|乜|什麼|什么|啲咩)(?:嘢|東西|东西)?(?:要|需要|應該|应该)?(?:快啲|快點|快点|儘快|尽快|趕快|赶快|先)(?:食|吃|用)(?:咗佢|晒|完|掉|埋)?(?:呀|啊|呢)?$/u.test(s)
    || /^(?:雪櫃|雪柜|冰箱)(?:裡面|里面|入面|度|裡|里)?有(?:咩|乜嘢|什麼|什么)(?:嘢|東西|东西)?要(?:食|吃)(?:咗佢|晒|完|掉)(?:呀|啊|呢)?$/u.test(s)
    || /^有(?:咩|乜嘢|什麼|什么)(?:嘢|東西|东西)?(?:就快|快要|快)(?:壞|坏|過期|过期)(?:呀|啊|呢|了)?$/u.test(s)
    ? lang : null;
}

/** "Fish fillet today, and tofu by tomorrow", in the language asked. */
function spoken(items: FreshItem[], lang: Lang): string[] {
  return items.map((f) => {
    const p = getProduct(f.productId);
    const item = p ? nameIn(p, lang) : f.name;
    if (f.daysLeft < 0) return say('shopping.use.late', lang, { item });
    if (f.daysLeft === 0) return say('shopping.use.today', lang, { item });
    if (f.daysLeft === 1) return say('shopping.use.tomorrow', lang, { item });
    return say('shopping.use.days', lang, { item, days: f.daysLeft });
  });
}

/** What needs using up, said in `lang`; one of each thing, soonest first. */
export function runUseSoonAsk(lang: Lang, today = dayKey(new Date())): ShoppingAnswer {
  const seen = new Set<number>();
  const items = useSoon(today).filter((f) => !seen.has(f.productId) && seen.add(f.productId)).slice(0, 6);
  if (!items.length) return { response: say('shopping.use_none', lang), actions: [], lang };
  return { response: say('shopping.use_soon', lang, { items: spoken(items, lang) }), actions: [], lang };
}

/** heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. */
export function runUseSoonCommand(text: string, heard?: Lang | null): ShoppingAnswer | null {
  const lang = readUseSoonAsk(text);
  return lang ? runUseSoonAsk(asHeard(lang, heard)) : null;
}

// ── The afternoon reminder (off unless turned on) ───────────────

export interface UseSoonReminder { on: boolean; at: string; lang: VoiceLanguage | null; lastDay: string | null }
const KEY = 'use_soon_reminder';

export function getUseSoonReminder(): UseSoonReminder {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  let v: Partial<UseSoonReminder> = {};
  try { v = row ? JSON.parse(row.value) : {}; } catch { /* the default */ }
  return { on: v.on === true, at: typeof v.at === 'string' && /^\d{2}:\d{2}$/.test(v.at) ? v.at : '16:00', lang: (v.lang as VoiceLanguage) ?? null, lastDay: v.lastDay ?? null };
}

/** The household's choice: on or off, the time (HH:MM), and the language to say it in. */
export function setUseSoonReminder(input: unknown): UseSoonReminder {
  const b = (input ?? {}) as Record<string, unknown>;
  const now = getUseSoonReminder();
  const next = { ...now };
  if ('on' in b) { if (typeof b['on'] !== 'boolean') throw new ShoppingError('on is true or false.'); next.on = b['on']; }
  if ('at' in b) {
    const at = String(b['at']);
    const m = /^(\d{2}):(\d{2})$/.exec(at);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new ShoppingError('at is a time, such as 16:00.');
    next.at = at;
  }
  if ('lang' in b) {
    if (b['lang'] !== null && !['en', 'yue', 'zh', 'vi'].includes(String(b['lang']))) throw new ShoppingError('lang is en, yue, zh or vi.');
    next.lang = (b['lang'] as VoiceLanguage) ?? null;
  }
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(next));
  return next;
}

/**
 * Once a day at its time, when it's on and something is due today or past: said on the speakers in its language
 * (or the first voice language on). Not in Away mode, nor when voice is off; not made up for later if HomeHub
 * was off at the time.
 */
export function checkUseSoonReminder(announce: (text: string, lang: VoiceLanguage) => unknown, now = Date.now()): boolean {
  if (!isActiveServer()) return false;
  const r = getUseSoonReminder();
  const today = dayKey(new Date(now));
  if (!r.on || r.lastDay === today) return false;
  const at = localTime(today, r.at);
  if (now < at) return false;
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify({ ...r, lastDay: today }));
  if (now - at > 30 * 60_000 || awayPausesFamily(at)) return false;
  const voice = getVoiceSettings();
  if (!voice.enabled) return false;
  // The language chosen, else the first voice language on besides English (always on), else English.
  const lang = r.lang && voice.languages.includes(r.lang) ? r.lang : voice.languages.find((l) => l !== 'en') ?? voice.languages[0];
  if (!lang) return false;
  const due = useSoon(today, 0);
  if (!due.length) return false;
  const text = runUseSoonAsk(lang, today).response;
  announce(text, lang);
  logger.info({ items: due.length, lang }, 'Use-soon reminder said');
  return true;
}
