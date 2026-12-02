/**
 * What's open, at a glance: the garage doors HomeHub's openers control, and the alarm's doors and
 * windows. One view for Home's strip, the wall display, and "is everything closed?" by voice and in
 * Chat; and a notification when a garage door is left open after dark.
 *
 * "My wife always asks me if the garage is closed" (2026-12-02): the alarm card had it, but only with
 * Alarm.com signed in, in words that didn't say "garage", partway down the page.
 *
 * Nothing is claimed that isn't known: a garage opener that isn't answering, and an alarm sensor the
 * panel doesn't watch ("Not Monitored"), are counted apart, never as closed.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { checkNow, getCachedState } from '../kasa/device.cache';
import { alarmView, readNow } from '../alarmcom/alarmcom';

export type OpeningKind = 'garage' | 'door' | 'window';
/** `unwatched`: Alarm.com's "Not Monitored": it doesn't report open or closed (the panel still uses it), so whether it's open isn't known. */
export type OpeningState = 'open' | 'closed' | 'unknown' | 'unwatched';

export interface Opening {
  /** "garage:12", "alarm:93453079-3". */
  key: string;
  name: string;
  kind: OpeningKind;
  state: OpeningState;
  /** Since when it's been open, when it is and HomeHub knows. */
  openSince: string | null;
  /** A garage door's device, for closing it from Home. */
  deviceId?: number;
  /** An alarm sensor the panel is told to skip for now. */
  bypassed?: boolean;
}

export interface OpeningsView {
  items: Opening[];
  /**
   * The alarm, when it's connected to HomeHub: whether what it says is up to date. `live`: Alarm.com is
   * telling HomeHub about changes as they happen, so it's current even between reads.
   */
  alarm: { connection: string; updatedAt: string | null; live: boolean; armed: string | null } | null;
  /** When the garage openers were last read: the longest ago of them. Null with no openers. */
  garagesCheckedAt: string | null;
  garageAlert: GarageAlert;
}

// ── Reading ─────────────────────────────────────────────────────

const NOT_WATCHED = /not\s*monitored/i;

function garageRows(): { id: number; alias: string }[] {
  return getDb().prepare("SELECT id, alias FROM devices WHERE driver_type = 'meross' ORDER BY alias").all() as { id: number; alias: string }[];
}

function garageOpenings(): Opening[] {
  const rows = garageRows();
  const lastOpen = getDb().prepare("SELECT MAX(at) AS at FROM device_events WHERE device_id = ? AND kind = 'power' AND state = 1");
  return rows.map((d) => {
    const c = getCachedState(d.id);
    const state: OpeningState = !c || !c.online ? 'unknown' : c.state ? 'open' : 'closed';
    const at = state === 'open' ? (lastOpen.get(d.id) as { at: string | null } | undefined)?.at ?? null : null;
    return { key: `garage:${d.id}`, name: d.alias, kind: 'garage' as const, state, openSince: at, deviceId: d.id };
  });
}

function alarmOpenings(): { items: Opening[]; alarm: OpeningsView['alarm'] } {
  try {
    const v = alarmView();
    if (v.connection === 'signed-out' || v.connection === 'standby' || !v.sensors.length) return { items: [], alarm: null };
    const armed = v.partitions.find((p) => p.state !== 'disarmed' && p.state !== 'unknown')?.state ?? (v.partitions.length ? 'disarmed' : null);
    const items = v.sensors
      .filter((s) => s.kind === 'door' || s.kind === 'window')
      .map((s): Opening => ({
        key: `alarm:${s.id}`,
        name: s.name,
        kind: s.kind as 'door' | 'window',
        state: s.state === 'open' ? 'open' : s.state === 'closed' ? 'closed' : NOT_WATCHED.test(s.label ?? '') ? 'unwatched' : 'unknown',
        openSince: s.state === 'open' ? s.lastOpened ?? s.changedAt : null,
        ...(s.bypassed ? { bypassed: true } : {}),
      }));
    return { items, alarm: { connection: v.connection, updatedAt: v.updatedAt, live: v.live, armed } };
  } catch {
    return { items: [], alarm: null };
  }
}

/** Everything that opens, garage doors first, then doors and windows by name. */
export function openingsView(): OpeningsView {
  const a = alarmOpenings();
  const order: Record<OpeningKind, number> = { garage: 0, door: 1, window: 2 };
  const items = [...garageOpenings(), ...a.items]
    .sort((x, y) => order[x.kind] - order[y.kind] || x.name.localeCompare(y.name, undefined, { numeric: true }));
  return { items, alarm: a.alarm, garagesCheckedAt: garagesCheckedAt(), garageAlert: garageAlert() };
}

function garagesCheckedAt(): string | null {
  const times = garageRows().map((d) => getCachedState(d.id)?.lastPolled.getTime() ?? 0);
  if (!times.length) return null;
  const oldest = Math.min(...times);
  return oldest ? new Date(oldest).toISOString() : null;
}

/** "Check now" asks again at most this often, so a tapping finger doesn't keep Alarm.com busy. */
export const CHECK_EVERY_MS = 30_000;
/** It answers by then even if Alarm.com is slow; a later answer still arrives over the socket. */
export const CHECK_WAIT_MS = 6_000;
let checkedAt = 0;

/**
 * Asks the garage openers and Alarm.com again now, instead of waiting for their next reading, then
 * answers with what's open. Once every CHECK_EVERY_MS; a tap sooner gets what HomeHub already has.
 */
export async function checkOpenings(now = Date.now(), wait = CHECK_WAIT_MS): Promise<OpeningsView> {
  if (now - checkedAt >= CHECK_EVERY_MS) {
    checkedAt = now;
    const garages = garageRows().map((d) => d.id);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([garages.length ? checkNow(garages, now) : Promise.resolve(), readNow(now)]),
      new Promise<void>((resolve) => { timer = setTimeout(resolve, wait); timer.unref?.(); }),
    ]);
    clearTimeout(timer);
  }
  return openingsView();
}

export function forgetChecksForTests(): void { checkedAt = 0; }

// ── A garage door left open ─────────────────────────────────────

export interface GarageAlert {
  on: boolean;
  /** Open this long before telling. */
  minutes: number;
  /** Only after dark (sunset to sunrise), or any time. */
  when: 'dark' | 'always';
}
export const GARAGE_ALERT_DEFAULT: GarageAlert = { on: true, minutes: 15, when: 'dark' };
const ALERT_KEY = 'garage_alert';
const STATE_KEY = 'garage_alert_state';
/** Told once at the chosen minutes, and once more this long after, if it's still open. */
export const AGAIN_MS = 45 * 60_000;

function readSetting<T>(key: string): T | null {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? JSON.parse(row.value) as T : null;
  } catch { return null; }
}
function writeSetting(key: string, value: unknown): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export function garageAlert(): GarageAlert {
  const s = readSetting<Partial<GarageAlert>>(ALERT_KEY) ?? {};
  return {
    on: typeof s.on === 'boolean' ? s.on : GARAGE_ALERT_DEFAULT.on,
    minutes: Number.isInteger(s.minutes) && s.minutes! >= 5 && s.minutes! <= 240 ? s.minutes! : GARAGE_ALERT_DEFAULT.minutes,
    when: s.when === 'always' || s.when === 'dark' ? s.when : GARAGE_ALERT_DEFAULT.when,
  };
}

export class GarageAlertError extends Error {}

export function saveGarageAlert(input: unknown): GarageAlert {
  const v = (input ?? {}) as Partial<GarageAlert>;
  if (v.on !== undefined && typeof v.on !== 'boolean') throw new GarageAlertError('on must be true or false');
  if (v.minutes !== undefined && (!Number.isInteger(v.minutes) || v.minutes < 5 || v.minutes > 240)) throw new GarageAlertError('minutes must be a whole number from 5 to 240');
  if (v.when !== undefined && v.when !== 'dark' && v.when !== 'always') throw new GarageAlertError('when must be "dark" or "always"');
  const next = { ...garageAlert(), ...v } as GarageAlert;
  writeSetting(ALERT_KEY, next);
  return next;
}

/** Per open garage door: since when, how many times people have been told (0, 1 or 2), and when last. */
type Told = Record<string, { since: string; told: number; toldAt?: string }>;

export interface GarageTell { deviceId: number; title: string; body: string }

/** "15 minutes", "1 hour", "1 hour 20 minutes". */
export function duration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} hour${h === 1 ? '' : 's'}${r ? ` ${r} minute${r === 1 ? '' : 's'}` : ''}`;
}

/**
 * Who to tell about which garage door, now: open at least the chosen minutes (and after dark, when
 * chosen), told once then, and once more at an hour. A door that closes is forgotten, so the next
 * time it's left open is told again. Pure but for `now` and `dark`.
 */
export function garageToTell(doors: Opening[], told: Told, alert: GarageAlert, now: number, dark: boolean): { tell: GarageTell[]; next: Told } {
  const next: Told = {};
  const tell: GarageTell[] = [];
  for (const d of doors) {
    // Not answering for a moment: what's been told is kept, or each blip would tell again (review).
    if (d.kind === 'garage' && d.state === 'unknown' && told[d.key]) { next[d.key] = { ...told[d.key] }; continue; }
    if (d.kind !== 'garage' || d.state !== 'open' || d.deviceId === undefined) continue;
    // Opened while HomeHub didn't see it: from when it was first seen open.
    const since = d.openSince ?? told[d.key]?.since ?? new Date(now).toISOString();
    const same = told[d.key]?.since === since;
    next[d.key] = same ? { ...told[d.key] } : { since, told: 0 };
    if (!alert.on || (alert.when === 'dark' && !dark)) continue;
    const open = now - Date.parse(since);
    const at = new Date(now).toISOString();
    // Said plainly: "open 2 hours, and it's dark out" for one left open since the afternoon.
    const why = alert.when === 'dark' ? ', and it’s dark out' : '';
    const was = next[d.key].told;
    if (was === 0 && open >= alert.minutes * 60_000) {
      next[d.key] = { since, told: 1, toldAt: at };
      tell.push({ deviceId: d.deviceId, title: `🚗 ${d.name} is open`, body: `It’s been open ${duration(open)}${why}. Close it from Home, or say “close the garage”.` });
    } else if (was === 1 && now - Date.parse(next[d.key].toldAt ?? since) >= AGAIN_MS) {
      next[d.key] = { since, told: 2, toldAt: at };
      tell.push({ deviceId: d.deviceId, title: `🚗 ${d.name} is still open`, body: `It’s been open ${duration(open)}. Close it from Home, or say “close the garage”.` });
    }
  }
  return { tell, next };
}

/** Between sunset and sunrise at home; 8 PM to 6 AM where the sun's times can't be worked out. */
async function isDark(now: Date): Promise<boolean> {
  try {
    const { sunTimes } = await import('../sensors/motion-when');
    const t = sunTimes(now, 0);
    if (t) return now >= t.darkFrom || now < t.darkUntil;
  } catch { /* the hours below */ }
  const h = now.getHours();
  return h >= 20 || h < 6;
}

type Send = (title: string, body: string, data: Record<string, unknown>) => void;
const pushAll: Send = (title, body, data) => { void import('../push/push.service').then(({ sendPushToAll }) => sendPushToAll(title, body, data)); };
let send: Send = pushAll;
export function setGarageSendForTests(s: Send | null): void { send = s ?? pushAll; }

/** One look at the garage doors: tells what's been left open. Only the active HomeHub tells anyone. */
export async function checkGarageDoors(now = new Date()): Promise<GarageTell[]> {
  const { isActiveServer } = await import('../system/role');
  if (!isActiveServer()) return [];
  const doors = garageOpenings();
  if (!doors.length) return [];
  const before = readSetting<Told>(STATE_KEY) ?? {};
  const { tell, next } = garageToTell(doors, before, garageAlert(), now.getTime(), await isDark(now));
  if (JSON.stringify(next) !== JSON.stringify(before)) writeSetting(STATE_KEY, next);
  for (const t of tell) {
    logger.info({ deviceId: t.deviceId }, 'Garage door left open: told');
    send(t.title, t.body, { kind: 'garage_open', deviceId: t.deviceId });
  }
  return tell;
}

let timer: NodeJS.Timeout | null = null;
export function startGarageWatch(): void {
  if (timer) return;
  timer = setInterval(() => { checkGarageDoors().catch((err) => logger.warn({ err: String(err) }, 'Garage check failed')); }, 60_000);
  timer.unref?.();
}
