import { getDb } from '../db';
import { kindOf, voicePolicy } from './kinds';
import { getDriver } from '../drivers/registry';
import { getAllCachedStates, noteState } from '../kasa/device.cache';
import { emitDeviceOverride, emitDeviceState } from '../socket';
import { logger } from '../logger';
import { withActivity } from '../activity/activity';
import { automationsPaused } from '../automation/pause';

export interface PowerDevice {
  id:            number;
  alias:         string;
  ip:            string;
  driver_type:   string;
  driver_config: string | null;
  is_protected?: number;
}

const SWEEP_INTERVAL_MS = 15_000;

const toIso = (sqlite: string | null) => (sqlite ? sqlite.replace(' ', 'T') + 'Z' : null);

const powerOffListeners: ((deviceId: number) => void)[] = [];

/** Runs after HomeHub turns a device off. Motion sensors use this to stop waiting. */
export function onPowerOff(listener: (deviceId: number) => void): void {
  powerOffListeners.push(listener);
}

export function notifyPowerOff(deviceId: number): void {
  powerOffListeners.forEach((listener) => listener(deviceId));
}

async function sendPower(device: PowerDevice, state: boolean): Promise<void> {
  const config = device.driver_config ? JSON.parse(device.driver_config) : undefined;
  const started = Date.now();
  try {
    await getDriver(device.driver_type ?? 'kasa').setPower(device.ip, state, config);
  } catch (err) {
    // Say why, so "couldn't reach" in Chat or from a speaker can be explained afterwards.
    logger.warn({ deviceId: device.id, alias: device.alias, ip: device.ip, driver: device.driver_type ?? 'kasa', state,
      ms: Date.now() - started, reason: err instanceof Error ? err.message : String(err) }, 'Could not switch device');
    throw err;
  }
  noteState(device.id, state);

  const db = getDb();
  if (state) {
    db.prepare("UPDATE devices SET turned_on_at = datetime('now') WHERE id = ?").run(device.id);
  } else {
    db.prepare('UPDATE devices SET turned_on_at = NULL WHERE id = ?').run(device.id);
  }

  const cached = getAllCachedStates().get(device.id);
  if (cached) cached.state = state;
  emitDeviceState(device.id, device.alias, state, cached?.wattage ?? null);
  if (!state) notifyPowerOff(device.id);
}

/** Block schedules for a period. A device kept on also turns off when it ends. */
export function setOverride(deviceId: number, state: boolean, minutes: number): void {
  const offset = `${minutes} minutes`;
  const db = getDb();
  db.prepare(`
    UPDATE devices
       SET override_state = ?,
           override_until = datetime('now', ?),
           timer_off_at   = CASE WHEN ? = 1 THEN datetime('now', ?) ELSE NULL END,
           timer_label    = NULL
     WHERE id = ?
  `).run(state ? 1 : 0, offset, state ? 1 : 0, offset, deviceId);

  const row = db.prepare('SELECT override_until FROM devices WHERE id = ?')
    .get(deviceId) as { override_until: string | null } | undefined;
  emitDeviceOverride(deviceId, state, toIso(row?.override_until ?? null));
}

export function clearOverride(deviceId: number): void {
  getDb().prepare(
    'UPDATE devices SET override_state = NULL, override_until = NULL, timer_off_at = NULL WHERE id = ?'
  ).run(deviceId);
  emitDeviceOverride(deviceId, null, null);
}

/**
 * A Turn ON schedule's "Turn off after": a timer like one set by hand, but
 * without holding off other schedules, and named after the schedule. Switching
 * the device by hand cancels it, as it does any timer.
 */
export function setScheduleTimer(deviceId: number, minutes: number, label: string): void {
  getDb().prepare("UPDATE devices SET timer_off_at = datetime('now', ?), timer_label = ? WHERE id = ?")
    .run(`${minutes} minutes`, label, deviceId);
}

/**
 * A scene's "Turn off after" on a device it turned on: a schedule-style timer named after the scene.
 * Never a thermostat (it would stop the heating), a camera (pausing one is protected) or a garage door.
 */
export function setSceneTimer(device: { id: number; driver_type?: string | null; driver_config?: string | null }, minutes: number, sceneName: string): void {
  if (isThermostatRow(device) || device.driver_type === 'wyze' || device.driver_type === 'meross') return;
  setScheduleTimer(device.id, minutes, sceneName);
}

/**
 * Switching a device by hand replaces its timer, so it can't fire later. Turning it on (`turnedOn`) also
 * ends a "kept off" ("turn off the kitchen lights for 30 minutes", Keep off for), so motion and schedules
 * look after it again from now. Turning it off again leaves a "kept off" as it is.
 */
export function cancelPowerTimer(deviceId: number, turnedOn = false): void {
  const row = getDb().prepare('SELECT timer_off_at, override_state FROM devices WHERE id = ?')
    .get(deviceId) as { timer_off_at: string | null; override_state: number | null } | undefined;
  if (row?.timer_off_at || (turnedOn && row?.override_state === 0)) clearOverride(deviceId);
}

/** A "kept off" ended by turning the device on another way, such as a scene: timers are left as they are. */
export function endKeptOff(deviceId: number): void {
  const row = getDb().prepare('SELECT override_state FROM devices WHERE id = ?').get(deviceId) as { override_state: number | null } | undefined;
  if (row?.override_state === 0) clearOverride(deviceId);
}

/**
 * Switch a device now. On with `minutes` turns it back off after that long; off with `minutes` keeps it
 * off that long, so motion lights and schedules leave it alone ("turn off the kitchen lights for 30
 * minutes"), as Keep off for on its tile does.
 */
export async function applyPower(device: PowerDevice, state: boolean, minutes?: number): Promise<void> {
  await sendPower(device, state);
  // A thermostat takes no timer: its end would turn it off, stopping all heating and cooling.
  if (minutes && !isThermostatRow(device)) {
    setOverride(device.id, state, minutes);
  } else {
    cancelPowerTimer(device.id, state);
  }
}

/**
 * Chat, voice and MCP must not switch a protected device, so it's left to the
 * dashboard. Anything that looks like a water valve is protected without being
 * marked, because forgetting the setting shouldn't let a model cut the water.
 */
/**
 * Always protected: opening a garage door by mistake leaves the house open,
 * and pausing a camera by mistake stops it watching.
 */
// Which kinds are always protected, and what voice may still do with them (closing a garage door, resuming
// a camera), is the device kinds table's (devices/kinds.ts).

export function isProtectedDevice(
  device: Pick<PowerDevice, 'id' | 'alias' | 'is_protected'> & { driver_type?: string },
): boolean {
  if (device.is_protected === 1 || /\bvalve\b/i.test(device.alias)) return true;
  if (kindOf(device).protected) return true;

  const sensors = getDb().prepare('SELECT config FROM sensors WHERE config IS NOT NULL')
    .all() as { config: string }[];
  return sensors.some((sensor) => {
    try {
      return JSON.parse(sensor.config)?.shutoffDeviceId === device.id;
    } catch {
      return false;
    }
  });
}

/** Whether Chat, voice or an AI assistant may switch this device to this state. */
export function assistantMaySwitch(
  device: Pick<PowerDevice, 'id' | 'alias' | 'is_protected'> & { driver_type?: string },
  on: boolean,
): boolean {
  if (!isProtectedDevice(device)) return true;
  // Marked protected by hand: never by words, whatever its kind.
  if (device.is_protected === 1) return false;
  return voicePolicy(device, on) === 'allow';
}

const unreachable = new Set<number>();

/** A thermostat (Honeywell or Matter): driver_config.kind 'thermostat'. */
function isThermostatRow(device: { driver_config?: string | null }): boolean {
  try { return !!device.driver_config && JSON.parse(device.driver_config)?.kind === 'thermostat'; } catch { return false; }
}

async function expireTimer(device: PowerDevice & { timer_off_at: string; timer_label?: string | null; driver_config?: string | null }): Promise<void> {
  // Off stops all heating and cooling, so it's only ever done on purpose, asked first: a timer never does it.
  if (isThermostatRow(device)) {
    getDb().prepare('UPDATE devices SET override_state = NULL, override_until = NULL, timer_off_at = NULL WHERE id = ? AND timer_off_at = ?')
      .run(device.id, device.timer_off_at);
    emitDeviceOverride(device.id, null, null);
    logger.info({ deviceId: device.id, alias: device.alias }, 'Timer ended on a thermostat: left on, as a timer never turns one off');
    return;
  }
  // A Sonos playing Spotify: its pause can stop the same account on another speaker (sonos/spotify-elsewhere.ts).
  const sonos = device.driver_type === 'sonos';
  const elsewhere = sonos ? await import('../sonos/spotify-elsewhere') : null;
  const before = elsewhere ? await elsewhere.spotifyPlayingElsewhere().catch(() => []) : [];
  try {
    const cause = device.timer_label
      ? { source: 'schedule' as const, detail: device.timer_label }
      : { source: 'timer' as const };
    await withActivity(cause, () => sendPower(device, false));
    if (elsewhere && before.length) void elsewhere.playAgainWhatStopped(before).catch(() => {});
  } catch (err) {
    // The timer stays set, so the next sweep tries again.
    if (!unreachable.has(device.id)) {
      unreachable.add(device.id);
      logger.warn({ err, deviceId: device.id, alias: device.alias }, 'Could not turn off device at end of timer');
    }
    return;
  }

  unreachable.delete(device.id);
  const result = getDb().prepare(`
    UPDATE devices SET override_state = NULL, override_until = NULL, timer_off_at = NULL
     WHERE id = ? AND timer_off_at = ?
  `).run(device.id, device.timer_off_at);
  if (result.changes > 0) emitDeviceOverride(device.id, null, null);
  logger.info({ deviceId: device.id, alias: device.alias }, 'Timer ended, device turned off');
}

let sweeping = false;

/** Turn off devices whose timer has ended, and clear overrides that have lapsed. */
export async function sweepPowerTimers(): Promise<void> {
  if (sweeping) return;
  sweeping = true;
  try {
    const db = getDb();

    const lapsed = db.prepare(
      "SELECT id FROM devices WHERE timer_off_at IS NULL AND override_until <= datetime('now')"
    ).all() as { id: number }[];
    for (const { id } of lapsed) clearOverride(id);

    if (automationsPaused()) return;
    const due = db.prepare("SELECT * FROM devices WHERE timer_off_at <= datetime('now')")
      .all() as (PowerDevice & { timer_off_at: string; timer_label: string | null })[];
    await Promise.all(due.map(expireTimer));
  } finally {
    sweeping = false;
  }
}

/** Timers live in the database, so the first sweep also catches any that ended during downtime. */
export function startPowerTimers(): void {
  const sweep = () => sweepPowerTimers().catch((err) => logger.error(err, 'Timer sweep failed'));
  sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS);
}
