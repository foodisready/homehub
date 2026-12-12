/**
 * Which speakers pages and announcements are said on (family/page.ts), chosen in Settings → Voice control →
 * Speakers for pages: each Sonos, voice speaker and Google speaker on or off, and quiet hours on any, such as no
 * pages in Ethan's room after 10 PM. A page to a person still reaches their phone; the speakers left out are
 * said in the answer. Music, scenes and voice commands aren't touched: this is pages only.
 *
 * Kept as one setting (`page_speakers`), by a key for each speaker: `sonos:<device id>`, `voice:<name>` or
 * `cast:<Cast id>`. Google speakers turned off before this list existed (`cast_page_skip`) stay off.
 */
import { getDb } from '../db';
import { getHomeSettings } from '../home/home-settings';

export interface PageSpeakerPref {
  /** Pages are said on it (the default). */
  use: boolean;
  /** Quiet hours on the home's clock, "22:00" to "07:00"; both or neither. */
  quietFrom?: string;
  quietTo?: string;
}

const KEY = 'page_speakers';
const LEGACY_CAST_SKIP = 'cast_page_skip';
const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const SPEAKER_KEY = /^(?:sonos:\d{1,9}|cast:[A-Za-z0-9-]{1,64}|voice:[\p{L}\p{N} .,'’&()_-]{1,80})$/u;
const MOST_PREFS = 200;

function read(key: string): unknown {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}

/** Every speaker's choice, by key; a speaker not listed is used, with no quiet hours. */
export function pageSpeakerPrefs(): Record<string, PageSpeakerPref> {
  const out: Record<string, PageSpeakerPref> = {};
  const legacy = read(LEGACY_CAST_SKIP);
  if (Array.isArray(legacy)) for (const id of legacy) if (typeof id === 'string') out[`cast:${id}`] = { use: false };
  const v = read(KEY);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, p] of Object.entries(v as Record<string, unknown>)) {
      if (!SPEAKER_KEY.test(k) || !p || typeof p !== 'object') continue;
      const o = p as Record<string, unknown>;
      const quiet = typeof o['quietFrom'] === 'string' && typeof o['quietTo'] === 'string' && HHMM.test(o['quietFrom']) && HHMM.test(o['quietTo']) && o['quietFrom'] !== o['quietTo'];
      out[k] = { use: o['use'] !== false, ...(quiet ? { quietFrom: o['quietFrom'] as string, quietTo: o['quietTo'] as string } : {}) };
    }
  }
  return out;
}

export class PageSpeakerError extends Error {}

/** Saves one speaker's choice. Quiet hours: both times, "HH:MM", or null for none. */
export function setPageSpeakerPref(key: string, use: unknown, quietFrom: unknown, quietTo: unknown): PageSpeakerPref {
  if (!SPEAKER_KEY.test(key)) throw new PageSpeakerError('That isn’t a speaker.');
  if (typeof use !== 'boolean') throw new PageSpeakerError('Say whether pages are said on it: use true or false.');
  const none = (quietFrom === null || quietFrom === undefined || quietFrom === '') && (quietTo === null || quietTo === undefined || quietTo === '');
  if (!none && !(typeof quietFrom === 'string' && typeof quietTo === 'string' && HHMM.test(quietFrom) && HHMM.test(quietTo))) {
    throw new PageSpeakerError('Quiet hours: a start and an end, such as 22:00 and 07:00.');
  }
  if (!none && quietFrom === quietTo) throw new PageSpeakerError('Quiet hours start and end at different times.');
  const all = pageSpeakerPrefs();
  const pref: PageSpeakerPref = { use, ...(none ? {} : { quietFrom: quietFrom as string, quietTo: quietTo as string }) };
  all[key] = pref;
  // Only what differs from the default is kept, so the setting stays small.
  const kept = Object.fromEntries(Object.entries(all).filter(([, p]) => !p.use || p.quietFrom).slice(0, MOST_PREFS));
  const db = getDb();
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(kept));
  db.prepare('DELETE FROM settings WHERE key = ?').run(LEGACY_CAST_SKIP);
  return pref;
}

/** Minutes since midnight on the home's clock. */
function minuteOfDay(now: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return (Number(p['hour']) % 24) * 60 + Number(p['minute']);
}

/** Whether now is in these quiet hours, which may run past midnight (22:00 to 07:00). */
export function inQuietHours(p: PageSpeakerPref, now: Date, timeZone: string): boolean {
  if (!p.quietFrom || !p.quietTo) return false;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const [from, to, at] = [m(p.quietFrom), m(p.quietTo), minuteOfDay(now, timeZone)];
  return from < to ? at >= from && at < to : at >= from || at < to;
}

export type PageVerdict = 'yes' | 'off' | 'quiet';

/** Whether a page is said on this speaker now: yes, turned off, or in its quiet hours. */
export function pageVerdict(key: string, now = new Date(), prefs = pageSpeakerPrefs(), timeZone = homeZone()): PageVerdict {
  const p = prefs[key];
  if (!p) return 'yes';
  if (!p.use) return 'off';
  return inQuietHours(p, now, timeZone) ? 'quiet' : 'yes';
}

function homeZone(): string {
  try { return getHomeSettings().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return Intl.DateTimeFormat().resolvedOptions().timeZone; }
}
