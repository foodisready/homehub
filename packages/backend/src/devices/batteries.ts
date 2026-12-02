/**
 * Low batteries, from every device that says: the alarm's sensors (Alarm.com's low-battery flag, the
 * one the panel beeps for) and Ring's battery cameras (20% or less). Shown on Health and the alarm
 * card, asked about in Chat and by voice ("which batteries are low?"), and told once by notification
 * when one first goes low, again a week later if it still is.
 *
 * The panel beeped for "Basement Center Window" and the only way to see which sensor was *2 through
 * its menu (2026-12-02).
 */
import { getDb } from '../db';
import { logger } from '../logger';

export type BatteryKind = 'alarm-sensor' | 'ring-camera';

export interface LowBattery {
  /** Stable across reads: "alarm:<sensor id>", "ring:<camera id>". */
  key: string;
  name: string;
  kind: BatteryKind;
  /** Its charge, 0–100, when the device says; an alarm sensor only says low or not. */
  level: number | null;
}

/** What one source knows now; `known: false` while it can't be read, so its batteries aren't taken as replaced. */
interface Reading { kind: BatteryKind; known: boolean; low: LowBattery[] }

/** More than 3 sensors and over half of them low at once: not believed (see alarmReading). */
export const implausible = (low: number, of: number) => low > 3 && low > of / 2;

/** A Ring camera at or below this charge counts as low. */
export const RING_LOW = 20;

async function alarmReading(): Promise<Reading> {
  try {
    const { alarmView } = await import('../alarmcom/alarmcom');
    const v = alarmView();
    const known = v.connection === 'ready' && v.sensors.length > 0;
    const low = v.sensors.filter((s) => s.lowBattery);
    // Most of the sensors low at once is a misreading of Alarm.com, not a house of flat batteries: say
    // nothing rather than send a notification for every sensor.
    if (implausible(low.length, v.sensors.length)) {
      logger.warn({ low: low.length, of: v.sensors.length }, 'Alarm.com says most sensors have a low battery: not believed');
      return { kind: 'alarm-sensor', known: false, low: [] };
    }
    return {
      kind: 'alarm-sensor', known,
      low: low.map((s) => ({ key: `alarm:${s.id}`, name: s.name, kind: 'alarm-sensor' as const, level: null })),
    };
  } catch {
    return { kind: 'alarm-sensor', known: false, low: [] };
  }
}

async function ringReading(): Promise<Reading> {
  try {
    const { cameraStatuses } = await import('../ring/ring');
    const cams = cameraStatuses();
    const known = cams.some((c) => c.offline !== null);
    return {
      kind: 'ring-camera', known,
      low: cams.filter((c) => c.hasBattery && c.batteryLevel !== null && c.batteryLevel <= RING_LOW)
        .map((c) => ({ key: `ring:${c.id}`, name: c.label, kind: 'ring-camera' as const, level: c.batteryLevel })),
    };
  } catch {
    return { kind: 'ring-camera', known: false, low: [] };
  }
}

type Source = () => Promise<Reading>;
let sources: Source[] = [alarmReading, ringReading];
export function setBatterySourcesForTests(s: Source[] | null): void { sources = s ?? [alarmReading, ringReading]; }

/** Every low battery now, by name. */
export async function lowBatteries(): Promise<LowBattery[]> {
  const readings = await Promise.all(sources.map((s) => s()));
  return readings.flatMap((r) => r.low).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** For Health: the low ones, and whether any device that reports a battery could be read. */
export async function batteryStatus(): Promise<{ checked: boolean; low: LowBattery[] }> {
  const readings = await Promise.all(sources.map((s) => s()));
  return {
    checked: readings.some((r) => r.known),
    low: readings.flatMap((r) => r.low).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
  };
}

/** "Basement Center Window (alarm sensor)", "Front Door (Ring camera, 15%)". */
export function describe(b: LowBattery): string {
  return b.kind === 'ring-camera' ? `${b.name} (Ring camera, ${b.level}%)` : `${b.name} (alarm sensor)`;
}

// ── Telling people ──────────────────────────────────────────────

const KEY = 'battery_alerts';
/** Told again after this long, if it's still low. */
export const REMIND_MS = 7 * 24 * 3_600_000;
/** A battery that reads fine again for less than this and then low isn't told again: the flag can flicker. */
export const SETTLE_MS = 24 * 3_600_000;

/** Per battery: when it went low, when people were last told; `fineSince` once it reads fine again. */
interface Alert { name: string; since: string; told: string; fineSince?: string }
type Alerts = Record<string, Alert>;

function readAlerts(): Alerts {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
    const v = row ? JSON.parse(row.value) : {};
    return v && typeof v === 'object' ? v as Alerts : {};
  } catch { return {}; }
}

function writeAlerts(a: Alerts): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(a));
}

export interface Told { title: string; body: string; key: string; again: boolean }

/** What to say about one battery. */
export function message(b: LowBattery, again: boolean): { title: string; body: string } {
  const still = again ? 'still ' : '';
  if (b.kind === 'ring-camera') {
    return { title: `🔋 ${b.name}: battery ${still}low`, body: `The Ring camera's battery is ${still}at ${b.level}%. Charge it soon, or it stops recording.` };
  }
  return {
    title: `🔋 ${b.name}: battery ${still}low`,
    body: `The alarm sensor's battery is ${still}low. Replace it soon: the panel keeps beeping until you do, and a dead sensor can't protect that ${/window/i.test(b.name) ? 'window' : /door/i.test(b.name) ? 'door' : 'area'}.`,
  };
}

/**
 * Compares the low batteries now with what people were told, and says what to tell: a battery newly low,
 * or still low a week after the last time. One that reads fine again is forgotten once it has for a day.
 * Pure but for the time: `now`.
 */
export function whatToTell(readings: Reading[], alerts: Alerts, now: number): { tell: Told[]; next: Alerts } {
  const next: Alerts = { ...alerts };
  const tell: Told[] = [];
  const at = new Date(now).toISOString();
  for (const r of readings) {
    const lowKeys = new Set(r.low.map((b) => b.key));
    for (const b of r.low) {
      const a = next[b.key];
      if (!a) {
        next[b.key] = { name: b.name, since: at, told: at };
        tell.push({ ...message(b, false), key: b.key, again: false });
      } else if (a.fineSince) {
        // Low again within the day: the same battery, already told about.
        next[b.key] = { name: b.name, since: a.since, told: a.told };
      } else if (now - Date.parse(a.told) >= REMIND_MS) {
        next[b.key] = { ...a, name: b.name, told: at };
        tell.push({ ...message(b, true), key: b.key, again: true });
      }
    }
    // Fine again, but only by a source that could be read: an unreachable alarm hasn't replaced anything.
    if (!r.known) continue;
    for (const [key, a] of Object.entries(next)) {
      if (!key.startsWith(r.kind === 'alarm-sensor' ? 'alarm:' : 'ring:') || lowKeys.has(key)) continue;
      if (!a.fineSince) next[key] = { ...a, fineSince: at };
      else if (now - Date.parse(a.fineSince) >= SETTLE_MS) delete next[key];
    }
  }
  return { tell, next };
}

type Send = (title: string, body: string, data: Record<string, unknown>) => void;
let send: Send = (title, body, data) => { void import('../push/push.service').then(({ sendPushToAll }) => sendPushToAll(title, body, data)); };
export function setBatterySendForTests(s: Send | null): void {
  send = s ?? ((title, body, data) => { void import('../push/push.service').then(({ sendPushToAll }) => sendPushToAll(title, body, data)); });
}

/** One look: tells what's newly low, or still low a week on. Only the active HomeHub tells anyone. */
export async function checkBatteries(now = Date.now()): Promise<Told[]> {
  const { isActiveServer } = await import('../system/role');
  if (!isActiveServer()) return [];
  const readings = await Promise.all(sources.map((s) => s()));
  const before = readAlerts();
  const { tell, next } = whatToTell(readings, before, now);
  if (JSON.stringify(next) !== JSON.stringify(before)) writeAlerts(next);
  for (const t of tell) {
    logger.info({ key: t.key, again: t.again }, 'Low battery told');
    send(t.title, t.body, { kind: 'battery_low', key: t.key });
  }
  return tell;
}

let timer: NodeJS.Timeout | null = null;

/** Looks every 15 minutes, the first a few minutes after starting, once Alarm.com and Ring have answered. */
export function startBatteryWatch(): void {
  if (timer) return;
  const look = () => { checkBatteries().catch((err) => logger.warn({ err: String(err) }, 'Battery check failed')); };
  setTimeout(look, 3 * 60_000).unref?.();
  timer = setInterval(look, 15 * 60_000);
  timer.unref?.();
}
