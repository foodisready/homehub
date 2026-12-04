import SunCalc from 'suncalc';
import { getDb } from '../db';
import { logger } from '../logger';
import { getHomeSettings, solarLocation } from './home-settings';
import { temperatureUnit } from './weather';
import { automationsPaused } from '../automation/pause';
import { withActivity } from '../activity/activity';
import { applyPower, isProtectedDevice, type PowerDevice } from '../devices/power';
import { getCachedState } from '../kasa/device.cache';
import { sendPushToAll } from '../push/push.service';
import {
  ThermostatError, changeThermostat, getThermostat, lastKnown, rangesOf, resumeOwnSchedule, thermostatIds, type ThermostatView,
} from '../thermostat/thermostat';
import { latestDue, schedulePoints } from '../thermostat/schedule';
import { AWAY_SETTINGS_KEY, AWAY_STATE_KEY, awayActive } from './away-state';
import { AlarmCommandError, alarmView, arm as armAlarm, onArmChange } from '../alarmcom/alarmcom';

/**
 * Away mode: one switch for when everyone's out for a while.
 *
 * While it's on:
 * - thermostats go to their away temperatures (inside "Never beyond"), and their
 *   temperature schedules wait;
 * - any water flow counts as a leak (sensors/flow-store reads away-state);
 * - check-ins and spoken reminders wait (family/ reads away-state);
 * - chosen lamps go on around sunset and off in the late evening, at slightly different
 *   times each day, so the house looks lived in.
 * Starting it also resumes any paused cameras and, if the person starting it chooses, arms the
 * alarm (Away, or Stay for a pet at home). Ending it never disarms the alarm: that always takes a
 * person and the alarm PIN, so the notice that it ended says the alarm is still armed.
 *
 * A set time before the day and time you're back ("Back to normal"), thermostats go back to what
 * their schedule says now, or else to what they were set to before, so the house is warm (or cool)
 * when you arrive. Everyone with notifications on is told. Everything else keeps going (water, lamps,
 * cameras, check-ins waiting) until someone is home, so a late flight leaves the house watched.
 *
 * It ends when someone is home: the alarm disarmed (any code, keypad, app or HomeHub), "I'm back" on
 * Home, or "I'm home" said to Chat or the voice speaker. Then lamps go off and cameras it resumed are
 * paused again. A garage door or a door opening while it's on only asks "Is that you?": it could be
 * someone else. A few hours after the day back with nobody home, it asks once if you're still away.
 */

export class AwayError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) { super(message); }
}

/** Arming the alarm when Away mode starts: not at all, Away (motion too), or Stay (doors and windows: a pet at home). */
export type AwayArm = 'none' | 'away' | 'stay';
const ARMS: AwayArm[] = ['none', 'away', 'stay'];
/** The last choice, offered again next time. */
const ARM_CHOICE_KEY = 'away_arm_choice';

export interface AwaySettings {
  /** Per thermostat (device id), its away targets in °C. Missing: the edges of its allowed range. */
  thermostats: Record<string, { heat: number | null; cool: number | null }>;
  water: boolean;
  cameras: boolean;
  family: boolean;
  /** Lamps for lived-in lights. */
  lights: number[];
  /** How long before you're back it ends, to warm or cool the house. */
  warmUpMinutes: number;
  /**
   * Cameras paused when you're home, however they were turned on (a scene, the app). Others are paused
   * only if Away mode resumed them. Not when "I'm home" is only said: anyone near a speaker could.
   */
  pauseCameras: number[];
}

export const DEFAULT_SETTINGS: AwaySettings = { thermostats: {}, water: true, cameras: true, family: true, lights: [], warmUpMinutes: 60, pauseCameras: [] };
export const MAX_AWAY_DAYS = 90;
export const MAX_WARM_UP = 240;
const TICK_MS = 30_000;
const RESTORE_GIVE_UP_MS = 24 * 3600_000;

interface Targets {
  heat: number | null;
  cool: number | null;
  /** It was following its own schedule (a Honeywell thermostat), so ending Away mode lets it again. */
  ownSchedule?: boolean;
}

interface AwayState {
  since: string;
  /** When you're back, or null for until it's turned off. */
  until: string | null;
  by: string | null;
  /** Each thermostat's targets before Away changed them. */
  before: Record<string, Targets>;
  /** Thermostats already at their away temperatures. */
  applied: number[];
  /** What lived-in lights last asked of each lamp. */
  lights: Record<string, boolean>;
  /** 'warm': thermostats are back to normal for your return, and everything else waits for you. */
  phase?: 'warm';
  /** Cameras it resumed, paused again when you're home. */
  cameras?: number[];
  /** Garage doors and doors, last seen open (true) or closed, to notice one opening. */
  doors?: Record<string, boolean>;
  /** When it last asked "Is that you?". */
  askedAt?: string;
  /** It has asked if you're still away. */
  nudged?: boolean;
}

/** How long after the day back, with nobody home, it asks once if you're still away. */
export const STILL_AWAY_AFTER_MS = 3 * 3600_000;
/** At most one "Is that you?" in this long. */
const ASK_EVERY_MS = 15 * 60_000;
/** Doors opening this soon after it starts are people leaving: not asked about. */
export const LEAVING_MS = 10 * 60_000;
/** A disarm this soon after it starts is the panel changing how it's armed (Stay to Away), not someone home. */
const ARMING_MS = 2 * 60_000;

/** Thermostats to put back after Away mode, retried while they're offline, and lamps to turn off. */
interface Restore { at: string; ids: number[]; before: Record<string, Targets>; lamps?: number[]; cameras?: number[] }
const RESTORE_KEY = 'away_restore';

// ── Storage ────────────────────────────────────────────────────────

function read<T>(key: string): T | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return null;
  try { return JSON.parse(row.value) as T; } catch { return null; }
}
function write(key: string, value: unknown | null): void {
  const db = getDb();
  if (value === null) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  else db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

const state = () => read<AwayState>(AWAY_STATE_KEY);

export function getAwaySettings(): AwaySettings {
  const saved = read<Partial<AwaySettings>>(AWAY_SETTINGS_KEY) ?? {};
  return { ...DEFAULT_SETTINGS, ...saved, thermostats: { ...(saved.thermostats ?? {}) }, lights: [...(saved.lights ?? [])], pauseCameras: [...(saved.pauseCameras ?? [])] };
}

// ── Devices ────────────────────────────────────────────────────────

interface DeviceRow extends PowerDevice { room: string | null }

function devices(ids?: number[]): DeviceRow[] {
  const rows = getDb().prepare('SELECT id, alias, ip, room, driver_type, driver_config, is_protected FROM devices ORDER BY alias').all() as DeviceRow[];
  return ids ? rows.filter((r) => ids.includes(r.id)) : rows;
}

const kindOf = (d: DeviceRow): string | undefined => {
  try { return d.driver_config ? JSON.parse(d.driver_config)?.kind : undefined; } catch { return undefined; }
};

/** A lamp Away mode may switch: not protected (doors, cameras, valves), not a thermostat. */
export function mayLight(d: DeviceRow): boolean {
  return kindOf(d) !== 'thermostat' && d.driver_type !== 'roomba' && !isProtectedDevice(d);
}

/** Speakers and TVs: "on" doesn't make a room look lived in from outside. */
const NOT_LAMPS = new Set(['sonos', 'lgtv']);

/**
 * Offered on the Away mode page as a lived-in light: not a speaker or TV, and named (one still called
 * by its address, such as 192.168.86.208, is hard to tell apart). One already chosen is always offered, so
 * it can be unchosen.
 */
export function offeredAsLamp(d: DeviceRow, chosen: number[]): boolean {
  if (!mayLight(d)) return false;
  if (chosen.includes(d.id)) return true;
  return !NOT_LAMPS.has(d.driver_type ?? '') && d.alias.trim() !== d.ip && !/^\d{1,3}(\.\d{1,3}){3}$/.test(d.alias.trim());
}

/** The away targets for a thermostat: saved, else the edges of its allowed range. */
export function awayTargets(id: number, settings = getAwaySettings()): Targets {
  const saved = settings.thermostats[String(id)];
  const { allowed } = rangesOf(id);
  return {
    heat: saved?.heat ?? allowed.low,
    cool: saved?.cool ?? allowed.high,
  };
}

function deg(c: number): string {
  return temperatureUnit() === 'F' ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c * 2) / 2}°C`;
}

// ── Settings ───────────────────────────────────────────────────────

export function saveAwaySettings(input: unknown): AwaySettings {
  const v = (input ?? {}) as Record<string, unknown>;
  const out = getAwaySettings();
  for (const key of ['water', 'cameras', 'family'] as const) {
    if (v[key] === undefined) continue;
    if (typeof v[key] !== 'boolean') throw new AwayError(`${key} must be true or false.`);
    out[key] = v[key] as boolean;
  }
  if (v.warmUpMinutes !== undefined) {
    const m = v.warmUpMinutes;
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 0 || m > MAX_WARM_UP) throw new AwayError(`The warm-up time must be 0 to ${MAX_WARM_UP} minutes.`);
    out.warmUpMinutes = m;
  }
  if (v.lights !== undefined) {
    if (!Array.isArray(v.lights) || !v.lights.every((x) => Number.isInteger(x))) throw new AwayError('lights must be a list of device ids.');
    const ids = [...new Set(v.lights as number[])];
    const found = devices(ids);
    for (const id of ids) {
      const d = found.find((x) => x.id === id);
      if (!d) throw new AwayError(`There’s no device ${id}.`);
      if (!mayLight(d)) throw new AwayError(`${d.alias} can’t be used for lived-in lights: it’s protected or a thermostat.`);
    }
    out.lights = ids;
  }
  if (v.pauseCameras !== undefined) {
    if (!Array.isArray(v.pauseCameras) || !v.pauseCameras.every((x) => Number.isInteger(x))) throw new AwayError('pauseCameras must be a list of device ids.');
    const ids = [...new Set(v.pauseCameras as number[])];
    const found = devices(ids);
    for (const id of ids) {
      const d = found.find((x) => x.id === id);
      if (!d) throw new AwayError(`There’s no device ${id}.`);
      if (d.driver_type !== 'wyze') throw new AwayError(`${d.alias} isn’t a camera HomeHub can pause.`);
    }
    out.pauseCameras = ids;
  }
  if (v.thermostats !== undefined) {
    if (typeof v.thermostats !== 'object' || v.thermostats === null || Array.isArray(v.thermostats)) throw new AwayError('thermostats must be an object.');
    const ids = new Set(thermostatIds());
    const next: AwaySettings['thermostats'] = {};
    for (const [key, raw] of Object.entries(v.thermostats as Record<string, unknown>)) {
      const id = Number(key);
      if (!ids.has(id)) throw new AwayError(`There’s no thermostat ${key}.`);
      const t = (raw ?? {}) as Record<string, unknown>;
      const { allowed } = rangesOf(id);
      const one = (k: 'heat' | 'cool'): number | null => {
        const x = t[k];
        if (x === undefined || x === null) return null;
        if (typeof x !== 'number' || !Number.isFinite(x)) throw new AwayError(`The away ${k === 'heat' ? 'heating' : 'cooling'} temperature must be a number.`);
        if (x < allowed.low - 0.01 || x > allowed.high + 0.01) {
          throw new AwayError(`Away temperatures must be inside the allowed ${deg(allowed.low)}–${deg(allowed.high)}.`);
        }
        return Math.round(x * 100) / 100;
      };
      const heat = one('heat'), cool = one('cool');
      if (heat !== null && cool !== null && cool - heat < 1.5) throw new AwayError('The away cooling temperature must be well above the heating one.');
      next[key] = { heat, cool };
    }
    out.thermostats = next;
  }
  write(AWAY_SETTINGS_KEY, out);
  return out;
}

// ── Lived-in lights ────────────────────────────────────────────────

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * One lamp's evening: on 0–45 minutes after sunset, off between 10:00 and 11:30 PM.
 * The same lamp and day always give the same times, so a restart doesn't reshuffle them.
 */
export function lightPlan(id: number, day: Date): { on: Date; off: Date } | null {
  const y = day.getFullYear(), m = day.getMonth(), d = day.getDate();
  const h = hash(`${y}-${m}-${d}|${id}`);
  const { lat, lon } = solarLocation();
  const sunset = SunCalc.getTimes(new Date(y, m, d, 12), lat, lon).sunset;
  const base = sunset && !Number.isNaN(sunset.getTime()) ? sunset : new Date(y, m, d, 18);
  const on = new Date(base.getTime() + (h % 46) * 60_000);
  const off = new Date(y, m, d, 22, (h >>> 8) % 91);
  return on < off ? { on, off } : null;
}

async function runLights(s: AwayState, settings: AwaySettings, now: Date): Promise<boolean> {
  let changed = false;
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const d of devices(settings.lights)) {
    if (!mayLight(d)) continue;
    const plan = lightPlan(d.id, day);
    const want = !!plan && now >= plan.on && now < plan.off;
    if (want === (s.lights[String(d.id)] ?? false)) continue;
    try {
      await withActivity({ source: 'away', detail: 'lived-in lights' }, () => applyPower(d, want));
      s.lights[String(d.id)] = want;
      changed = true;
      logger.info({ id: d.id, alias: d.alias, on: want }, 'Away mode: lived-in lights');
    } catch (err) {
      logger.warn({ id: d.id, err: String((err as Error)?.message ?? err) }, 'Away mode: a lamp didn’t switch');
    }
  }
  return changed;
}

// ── Thermostats ────────────────────────────────────────────────────

export interface AwayDeps {
  read: (id: number) => Promise<ThermostatView>;
  change: (id: number, change: { heat?: number; cool?: number }) => Promise<unknown>;
  /** Lets a thermostat follow its own schedule again; false if it has none. */
  resume?: (id: number) => Promise<boolean>;
  /** The alarm through Alarm.com. */
  alarm?: AlarmLink;
  /** Garage doors (openers HomeHub controls) and the alarm's doors, each open or not; null when not known. */
  doors?: () => { key: string; name: string; open: boolean | null }[];
  /** Tells everyone with notifications on; sendPushToAll unless a test swaps it. */
  push?: (title: string, body: string, data: Record<string, unknown>) => void;
}

export interface AlarmLink {
  /** Each part of the alarm with its state, or null when HomeHub isn't connected to Alarm.com. */
  partitions: () => { id: string; name: string; state: string; pending: string | null }[] | null;
  /** Arms one part; throws AlarmCommandError as the Alarm card's arming does. */
  arm: (mode: 'away' | 'stay', partitionId: string, bypass: boolean, userName: string | null) => Promise<void>;
}

const realAlarm: AlarmLink = {
  partitions: () => {
    const v = alarmView();
    return v.connection === 'ready' && v.partitions.length ? v.partitions : null;
  },
  arm: async (mode, partitionId, bypass, userName) => { await armAlarm(mode, { partitionId, bypass, userName }); },
};
/** The garage doors HomeHub opens (Meross, as the Alarm card lists them) and the alarm's door sensors. */
function realDoors(): { key: string; name: string; open: boolean | null }[] {
  const garages = getDb().prepare("SELECT id, alias FROM devices WHERE driver_type = 'meross'").all() as { id: number; alias: string }[];
  const out = garages.map((g) => {
    const c = getCachedState(g.id);
    return { key: `garage:${g.id}`, name: g.alias, open: c && c.online !== false ? !!c.state : null };
  });
  try {
    const v = alarmView();
    if (v.connection === 'ready') {
      for (const x of v.sensors) if (x.kind === 'door') out.push({ key: `alarm:${x.id}`, name: x.name, open: x.state === 'open' ? true : x.state === 'closed' ? false : null });
    }
  } catch { /* no alarm */ }
  return out;
}

const realDeps: AwayDeps = { read: getThermostat, change: (id, c) => changeThermostat(id, c, 'away'), resume: resumeOwnSchedule, alarm: realAlarm, doors: realDoors };
let deps: AwayDeps = realDeps;
/** For tests. */
export function setAwayDeps(d: AwayDeps | null): void { deps = d ?? realDeps; }

/**
 * Sends the targets a thermostat has, fitted to its own limits and to the gap it keeps
 * between heating and cooling. True once done or not possible, false while it's offline.
 */
async function setTargets(id: number, t: Targets, view: ThermostatView): Promise<boolean> {
  const fit = (x: number, limits: [number, number]) => Math.min(Math.max(x, limits[0]), limits[1]);
  const change: { heat?: number; cool?: number } = {};
  if (t.heat !== null && view.heatLimits) change.heat = fit(t.heat, view.heatLimits);
  if (t.cool !== null && view.coolLimits) change.cool = fit(t.cool, view.coolLimits);
  if (change.heat !== undefined && change.cool !== undefined && change.cool - change.heat < view.deadband) {
    change.cool = Math.round((change.heat + view.deadband) * 100) / 100;
  }
  if (!Object.keys(change).length) return true;
  try {
    await deps.change(id, change);
    return true;
  } catch (err) {
    if (err instanceof ThermostatError && err.status === 503) return false;
    logger.warn({ id, err: String((err as Error)?.message ?? err) }, 'Away mode: thermostat change refused');
    return true;
  }
}

async function applyThermostats(s: AwayState, settings: AwaySettings): Promise<boolean> {
  let changed = false;
  for (const id of thermostatIds()) {
    if (s.applied.includes(id)) continue;
    const view = await deps.read(id);
    if (!view.online) continue;
    s.before[String(id)] ??= { heat: view.heat, cool: view.cool, ...(view.hold === 'schedule' ? { ownSchedule: true } : {}) };
    if (await setTargets(id, awayTargets(id, settings), view)) {
      s.applied.push(id);
      changed = true;
      logger.info({ id, alias: view.alias, ...awayTargets(id, settings) }, 'Away mode: thermostat set');
    }
  }
  return changed;
}

/**
 * What a thermostat goes back to: what its schedule says now, else what it was before.
 * A target the schedule leaves alone (heating only, say) goes back to what it was.
 */
export function backTo(id: number, before: Targets | undefined, now: Date): Targets | null {
  const due = latestDue(schedulePoints(id), new Date(0), now);
  if (due) return { heat: due.point.heat ?? before?.heat ?? null, cool: due.point.cool ?? before?.cool ?? null };
  return before ?? null;
}

/** Back to following its own schedule: true once done, false while it's offline, null if it has none. */
async function resumeOwn(id: number): Promise<boolean | null> {
  if (!deps.resume) return null;
  try {
    return (await deps.resume(id)) ? true : null;
  } catch (err) {
    if (err instanceof ThermostatError && err.status === 503) return false;
    logger.warn({ id, err: String((err as Error)?.message ?? err) }, 'Away mode: thermostat couldn’t go back to its own schedule');
    return null;
  }
}

async function runRestore(now: Date): Promise<void> {
  const r = read<Restore>(RESTORE_KEY);
  if (!r) return;
  // Lamps lived-in lights left on go off, once.
  for (const d of devices(r.lamps ?? [])) {
    try { await withActivity({ source: 'away', detail: 'Away mode ended' }, () => applyPower(d, false)); } catch { /* left as is */ }
  }
  // Cameras it resumed, and those chosen to pause when home, still on: paused, once. Others stay as they are.
  for (const d of devices(r.cameras ?? []).filter((x) => x.driver_type === 'wyze' && getCachedState(x.id)?.state !== false)) {
    try {
      await withActivity({ source: 'away', detail: 'paused again: home' }, () => applyPower(d, false));
      logger.info({ id: d.id, alias: d.alias }, 'Away mode: camera paused again');
    } catch (err) {
      logger.warn({ id: d.id, err: String((err as Error)?.message ?? err) }, 'Away mode: a camera didn’t pause');
    }
  }
  const left: number[] = [];
  for (const id of r.ids) {
    if (!thermostatIds().includes(id)) continue;
    const before = r.before[String(id)];
    // No HomeHub schedule to go back to, and it was following its own: it follows that again.
    if (before?.ownSchedule && !latestDue(schedulePoints(id), new Date(0), now)) {
      const resumed = await resumeOwn(id);
      if (resumed === false) { left.push(id); continue; }
      if (resumed) { logger.info({ id }, 'Away mode: thermostat back on its own schedule'); continue; }
    }
    const target = backTo(id, before, now);
    if (!target) continue;
    const view = await deps.read(id);
    if (!view.online || !(await setTargets(id, target, view))) { left.push(id); continue; }
    // The schedule takes over from here, without making again what was just set.
    getDb().prepare('UPDATE thermostats SET schedule_checked_at = ? WHERE device_id = ?').run(now.toISOString(), id);
    logger.info({ id, alias: view.alias, ...target }, 'Away mode: thermostat back');
  }
  if (left.length && now.getTime() - Date.parse(r.at) < RESTORE_GIVE_UP_MS) write(RESTORE_KEY, { ...r, ids: left, lamps: [], cameras: [] });
  else write(RESTORE_KEY, null);
}

// ── Start and end ──────────────────────────────────────────────────

/** When it ends by itself: the warm-up time before you're back. */
export function endsAt(s: Pick<AwayState, 'until'>, settings = getAwaySettings()): Date | null {
  return s.until ? new Date(Date.parse(s.until) - settings.warmUpMinutes * 60_000) : null;
}

function parseUntil(until: unknown, now: Date, warmUpMinutes: number): string | null {
  if (until === undefined || until === null || until === '') return null;
  const t = typeof until === 'string' ? Date.parse(until) : NaN;
  if (Number.isNaN(t)) throw new AwayError('“Back on” must be a date and time.');
  if (t <= now.getTime() + 5 * 60_000) throw new AwayError('“Back on” must be later than now.');
  // Otherwise it would end, and say welcome back, as soon as it started.
  if (t - warmUpMinutes * 60_000 <= now.getTime() + 5 * 60_000) {
    throw new AwayError(`Back to normal is set to ${warmUpMinutes} minutes before you’re back, so the day back must be later than that from now.`);
  }
  if (t > now.getTime() + MAX_AWAY_DAYS * 86_400_000) throw new AwayError(`Away mode can be set for up to ${MAX_AWAY_DAYS} days.`);
  return new Date(t).toISOString();
}

/**
 * Starting, ending and the regular check run one at a time, so ending can't slip in
 * while a check is waiting on a thermostat and leave it at its away temperature.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/** Until when check-ins and reminders stay paused after Away mode: the day back. */
export const AWAY_FAMILY_UNTIL_KEY = 'away_family_until';

const ARMED: Record<'away' | 'stay', string> = { away: 'armed-away', stay: 'armed-stay' };

/** The alarm's mode when any part of it is armed, else null. Null too when HomeHub isn't connected. */
function alarmArmed(): 'away' | 'stay' | 'night' | null {
  let parts: ReturnType<AlarmLink['partitions']> = null;
  try { parts = deps.alarm?.partitions() ?? null; } catch { return null; }
  const p = parts?.find((x) => x.state.startsWith('armed-'));
  return p ? (p.state.slice('armed-'.length) as 'away' | 'stay' | 'night') : null;
}

/**
 * Arms every part of the alarm that isn't already armed (or arming) that way. Doors or windows open
 * stop it, unless `bypass`, with a 409 naming them, so the page can ask, as the Alarm card does, before
 * Away mode starts. Anything else (Alarm.com unreachable, say) doesn't stop Away mode: it starts, and
 * the answer says why the alarm wasn't armed.
 */
async function armForAway(mode: 'away' | 'stay', bypass: boolean, by: string | null): Promise<string | null> {
  const link = deps.alarm;
  const parts = link?.partitions() ?? null;
  if (!link || !parts) return 'HomeHub isn’t connected to Alarm.com, so the alarm wasn’t armed. Use the keypad or the Alarm.com app.';
  for (const p of parts) {
    if (p.state === ARMED[mode] || p.pending === ARMED[mode]) continue;
    try {
      await link.arm(mode, p.id, bypass, by);
    } catch (err) {
      if (err instanceof AlarmCommandError && err.extra.code === 'ALARM_OPEN_SENSORS') {
        throw new AwayError(err.message, 409, { open: err.extra.open, code: 'ALARM_OPEN_SENSORS' });
      }
      logger.warn({ partition: p.name, err: String((err as Error)?.message ?? err) }, 'Away mode: the alarm wasn’t armed');
      return `The alarm wasn’t armed: ${(err as Error)?.message ?? 'Alarm.com didn’t take it.'}`;
    }
  }
  logger.info({ mode, by }, 'Away mode: alarm armed');
  return null;
}

/** POST /api/away/start: `arm` arms the alarm as it starts (not when only the day back changes); `bypass` arms with doors or windows open. */
export function startAway(input: { until?: unknown; arm?: unknown; bypass?: unknown }, by: string | null, now = new Date()): Promise<AwayView> {
  return serial(async () => {
    const settings = getAwaySettings();
    const existing = state();
    // Warming up already: a later day back (a late flight) only has to be later than now.
    const until = parseUntil(input.until, now, existing?.phase === 'warm' ? 0 : settings.warmUpMinutes);
    if (input.arm !== undefined && !ARMS.includes(input.arm as AwayArm)) throw new AwayError('arm must be none, away or stay.');
    const armMode = (input.arm ?? 'none') as AwayArm;
    if (existing) {
      // Already away: only the day back changes. Warming up for a return that's now later (a late
      // flight): away temperatures again until the new time.
      const next: AwayState = { ...existing, until, nudged: false };
      if (existing.phase === 'warm') {
        const at = endsAt(next, settings);
        if (!at || at > now) {
          delete next.phase;
          next.applied = [];
          write(RESTORE_KEY, null);
          logger.info({ until }, 'Away mode: back to away temperatures for a later return');
        }
      }
      write(AWAY_STATE_KEY, next);
      logger.info({ until }, 'Away mode: day back changed');
      if (existing.phase === 'warm' && !next.phase) await check(now);
      return awayView();
    }
    // The alarm first: doors or windows open stop it here, before anything else changes.
    let armNote: string | null = null;
    if (input.arm !== undefined) write(ARM_CHOICE_KEY, armMode);
    if (armMode !== 'none') armNote = await armForAway(armMode, input.bypass === true, by);
    // A return still waiting (a thermostat that was offline, lamps left while paused) carries
    // over, so this time's end puts them back to what they were before the last time.
    const pending = read<Restore>(RESTORE_KEY);
    const s: AwayState = { since: now.toISOString(), until, by, before: {}, applied: [], lights: {}, cameras: [] };
    for (const id of pending?.ids ?? []) if (pending!.before[String(id)]) s.before[String(id)] = pending!.before[String(id)];
    for (const id of pending?.lamps ?? []) s.lights[String(id)] = true;
    // Cameras still waiting to be paused again (automations were paused) count as resumed by this time.
    for (const id of pending?.cameras ?? []) s.cameras!.push(id);
    write(RESTORE_KEY, null);
    write(AWAY_FAMILY_UNTIL_KEY, null);
    write(AWAY_STATE_KEY, s);
    logger.info({ until, by }, 'Away mode on');

    // Paused automations (a development copy, say) leave every device alone.
    if (settings.cameras && !automationsPaused()) {
      for (const d of devices().filter((x) => x.driver_type === 'wyze' && getCachedState(x.id)?.state === false)) {
        try {
          await withActivity({ source: 'away', detail: 'resumed for Away mode' }, () => applyPower(d, true));
          if (!s.cameras!.includes(d.id)) s.cameras!.push(d.id);
          logger.info({ id: d.id, alias: d.alias }, 'Away mode: camera resumed');
        } catch (err) {
          logger.warn({ id: d.id, err: String((err as Error)?.message ?? err) }, 'Away mode: a camera didn’t resume');
        }
      }
      write(AWAY_STATE_KEY, s);
    }
    await check(now);
    return { ...awayView(), ...(armNote ? { armNote } : {}) };
  });
}

/** Why it ended: someone is home. */
export type AwayEnd = 'person' | 'disarm' | 'voice';

/** `said`: for 'voice', where "I'm home" was said ("a voice speaker", "Chat"), for the notice. */
export function endAway(why: AwayEnd, now = new Date(), said?: string): Promise<AwayView> {
  return serial(() => end(why, now, said));
}

/** What each thermostat goes back to, as words: "Hall to 68°F, cooling 76°F". */
function backWords(ids: number[], before: Record<string, Targets>, now: Date): string[] {
  return ids.map((id) => {
    const t = backTo(id, before[String(id)], now);
    const name = getDb().prepare('SELECT alias FROM devices WHERE id = ?').get(id) as { alias: string } | undefined;
    return t && name ? `${name.alias} to ${[t.heat !== null ? deg(t.heat) : null, t.cool !== null ? `cooling ${deg(t.cool)}` : null].filter(Boolean).join(', ')}` : null;
  }).filter((x): x is string => !!x);
}

/** Thermostats in `ids` to put back, added to any return still waiting (one that was offline). */
function queueRestore(ids: number[], before: Record<string, Targets>, lamps: number[], now: Date, cameras: number[] = []): void {
  const pending = read<Restore>(RESTORE_KEY);
  write(RESTORE_KEY, {
    at: now.toISOString(),
    ids: [...new Set([...(pending?.ids ?? []), ...ids])],
    before: { ...(pending?.before ?? {}), ...before },
    lamps: [...new Set([...(pending?.lamps ?? []), ...lamps])],
    cameras: [...new Set([...(pending?.cameras ?? []), ...cameras])],
  });
}

/**
 * "Back to normal": the time before the day back. Thermostats go back for your return; Away mode
 * stays on, watching, until someone is home.
 */
async function warmUp(s: AwayState, now: Date): Promise<void> {
  const ids = s.applied;
  queueRestore(ids, s.before, [], now);
  s.phase = 'warm';
  s.applied = [];
  write(AWAY_STATE_KEY, s);
  logger.info('Away mode: back to normal temperatures for your return');
  const paused = automationsPaused();
  if (!paused) await runRestore(now);
  // Paused (a development copy, say): nothing changed, so nobody is told.
  if (paused) return;
  const back = backWords(ids, s.before, now);
  sendPushToAll('Warming up for your return',
    `${back.length ? `${back.join('; ')}. ` : ''}Away mode stays on, watching, until you’re home: disarm the alarm or tap I’m back in HomeHub.`,
    { url: '/dashboard' });
}

async function end(why: AwayEnd, now: Date, said?: string): Promise<AwayView> {
  const s = state();
  if (!s) return awayView();
  write(AWAY_STATE_KEY, null);
  const lamps = Object.keys(s.lights).filter((k) => s.lights[k]).map(Number);
  // The cameras it resumed, and, unless "I'm home" was only said, the ones chosen to pause when home.
  const chosen = why === 'voice' ? [] : getAwaySettings().pauseCameras;
  const cameras = [...new Set([...(s.cameras ?? []), ...chosen])];
  queueRestore(s.applied, s.before, lamps, now, cameras);
  logger.info({ why }, 'Away mode off: someone is home');

  // Paused automations leave devices alone; it's all put back once they resume.
  const paused = automationsPaused();
  if (!paused) await runRestore(now);
  if (why === 'disarm' && !paused) {
    const back = s.phase === 'warm' ? [] : backWords(s.applied, s.before, now);
    sendPushToAll('Away mode ended', `The alarm was disarmed, so HomeHub takes it someone is home. Welcome back.${back.length ? ` ${back.join('; ')}.` : ''}`, { url: '/dashboard' });
  }
  // Said, not signed in to the app or with a code: anyone near a speaker could. So everyone is told,
  // and can start it again if it wasn't one of them.
  if (why === 'voice' && !paused) {
    const cams = (s.cameras ?? []).length;
    sendPushToAll('Away mode ended', `Someone said “I’m home” to ${said ?? 'HomeHub'}.${cams ? ` ${cams === 1 ? 'A camera it turned on is' : `${cams} cameras it turned on are`} paused again.` : ''} If that wasn’t one of you, start Away mode again and check the cameras.`, { url: '/dashboard' });
  }
  return awayView();
}

/** A garage door or door opening while away: "Is that you?", at most every 15 minutes. True if what it saw changed. */
function watchDoors(s: AwayState, now: Date): boolean {
  let seen: ReturnType<NonNullable<AwayDeps['doors']>>;
  try { seen = deps.doors?.() ?? []; } catch { return false; }
  const was = s.doors ?? {};
  const next: Record<string, boolean> = { ...was };
  const opened: string[] = [];
  for (const d of seen) {
    if (d.open === null) continue;
    if (d.open && was[d.key] === false) opened.push(d.name);
    next[d.key] = d.open;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(was);
  s.doors = next;
  const leaving = now.getTime() - Date.parse(s.since) < LEAVING_MS;
  if (opened.length && !leaving && (!s.askedAt || now.getTime() - Date.parse(s.askedAt) >= ASK_EVERY_MS)) {
    s.askedAt = now.toISOString();
    logger.info({ opened }, 'Away mode: a door opened; asking if it’s someone home');
    // Urgent: a door opening in an empty house can't wait for an idle phone to wake (a normal push
    // didn't show when Garage Left opened, 2026-12-03). It stays on screen until it's seen.
    (deps.push ?? sendPushToAll)(`${opened.join(', ')} opened`,
      'Away mode is on. Is that you? If so, tap I’m back in HomeHub or disarm the alarm. If not, check the cameras.',
      { url: '/dashboard', urgent: true, tag: 'homehub-away-door' });
    return true;
  }
  return changed;
}

/** Hours after the day back and nobody home yet: asks once. */
function nudge(s: AwayState, now: Date): boolean {
  if (s.phase !== 'warm' || s.nudged || !s.until || now.getTime() < Date.parse(s.until) + STILL_AWAY_AFTER_MS) return false;
  s.nudged = true;
  sendPushToAll('Still away?', 'Away mode is still on, so HomeHub keeps watching. When you’re home, disarm the alarm or tap I’m back. If you’re back later, change the day back.', { url: '/dashboard' });
  return true;
}

// ── Running ────────────────────────────────────────────────────────

/** Ends Away mode when it's time, sets thermostats that were offline, and runs the lamps. Exported for tests. */
export function tick(now = new Date()): Promise<void> {
  return serial(() => check(now));
}

async function check(now: Date): Promise<void> {
  try {
    const s = state();
    const settings = getAwaySettings();
    if (s) {
      const endAt = endsAt(s, settings);
      if (s.phase !== 'warm' && endAt && now >= endAt) { await warmUp(s, now); return; }
      if (automationsPaused()) return;
      // Warming up: thermostats that were offline at the time are put back as they connect.
      const a = s.phase === 'warm' ? (await runRestore(now), false) : await applyThermostats(s, settings);
      const b = await runLights(s, settings, now);
      const c = watchDoors(s, now);
      const d = nudge(s, now);
      if (a || b || c || d) write(AWAY_STATE_KEY, s);
    } else if (!automationsPaused()) {
      await runRestore(now);
    }
  } catch (err) {
    logger.error({ err }, 'Away mode failed');
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
let unwatchAlarm: (() => void) | null = null;
export function startAwayMode(): void {
  timer = setInterval(() => { void tick(); }, TICK_MS);
  timer.unref?.();
  // The alarm disarmed, any way, by anyone with a code: someone is home.
  unwatchAlarm = onArmChange((c) => { void alarmChanged(c); });
}

/** An arm state change: disarmed from armed while away means someone is home. Exported for tests. */
export async function alarmChanged(c: { name: string; from: string | null; to: string }, now = new Date()): Promise<void> {
  if (c.to !== 'disarmed' || !c.from?.startsWith('armed-') || !awayActive()) return;
  const since = read<AwayState>(AWAY_STATE_KEY)?.since;
  if (since && now.getTime() - Date.parse(since) < ARMING_MS) {
    logger.info({ partition: c.name }, 'Away mode: disarmed just after it started, taken as the panel changing how it’s armed');
    return;
  }
  logger.info({ partition: c.name }, 'Away mode: the alarm was disarmed');
  await endAway('disarm', now);
}
export function stopAwayMode(): void { if (timer) clearInterval(timer); timer = undefined; unwatchAlarm?.(); unwatchAlarm = null; }

// ── The view ───────────────────────────────────────────────────────

export interface AwayView {
  active: boolean;
  /** 'warm': thermostats back to normal for your return; the rest waits for someone to be home. */
  phase: 'away' | 'warm' | null;
  since: string | null;
  until: string | null;
  /** When it ends by itself, the warm-up time before `until`. */
  endsAt: string | null;
  by: string | null;
  settings: AwaySettings;
  unit: 'F' | 'C';
  /** The home's time zone, for showing the day back. */
  timezone: string;
  /** heats and cools: what it can do, as last reported; both when not heard from yet. */
  thermostats: { id: number; alias: string; away: Targets; allowed: { low: number; high: number }; set: boolean; heats: boolean; cools: boolean }[];
  /** What this home has, so the page only offers what applies. */
  has: { water: boolean; cameras: boolean; family: boolean };
  /** Devices that may be lived-in lights. */
  lamps: { id: number; alias: string; room: string | null }[];
  /** Cameras HomeHub can pause, for "When you're home, pause". */
  cameras: { id: number; alias: string }[];
  /**
   * The alarm, when HomeHub is connected to Alarm.com (else null): how it's armed now, and the choice
   * last made when starting Away mode, offered again.
   */
  alarm: { armed: 'away' | 'stay' | 'night' | null; choice: AwayArm; canDisarm: boolean } | null;
  /** Only in the answer to starting: why the alarm wasn't armed as asked. */
  armNote?: string;
}

function alarmLinked(): boolean {
  try { return !!deps.alarm?.partitions(); } catch { return false; }
}

function alarmPinSet(): boolean {
  try { return alarmView().pinLength !== null; } catch { return false; }
}

function armChoice(): AwayArm {
  const c = read<AwayArm>(ARM_CHOICE_KEY);
  return c && ARMS.includes(c) ? c : 'none';
}

function capabilities(id: number): { heats: boolean; cools: boolean } {
  const v = lastKnown(id);
  if (!v || (v.heatLimits === null && v.coolLimits === null)) return { heats: true, cools: true };
  return { heats: v.heatLimits !== null, cools: v.coolLimits !== null };
}

const count = (sql: string): number => {
  try { return (getDb().prepare(sql).get() as { n: number }).n; } catch { return 0; }
};

export function awayView(): AwayView {
  const s = state();
  const settings = getAwaySettings();
  const names = new Map(devices().map((d) => [d.id, d]));
  return {
    active: !!s,
    phase: s ? s.phase ?? 'away' : null,
    since: s?.since ?? null,
    until: s?.until ?? null,
    endsAt: s ? endsAt(s, settings)?.toISOString() ?? null : null,
    by: s?.by ?? null,
    settings,
    unit: temperatureUnit(),
    timezone: getHomeSettings().timezone,
    thermostats: thermostatIds().map((id) => ({
      id, alias: names.get(id)?.alias ?? `Thermostat ${id}`,
      away: awayTargets(id, settings), allowed: rangesOf(id).allowed, set: !!s?.applied.includes(id),
      ...capabilities(id),
    })),
    cameras: devices().filter((d) => d.driver_type === 'wyze').map((d) => ({ id: d.id, alias: d.alias })),
    has: {
      water: count("SELECT COUNT(*) n FROM sensors WHERE type = 'flow'") > 0,
      cameras: count("SELECT COUNT(*) n FROM devices WHERE driver_type = 'wyze'") > 0,
      family: count('SELECT (SELECT COUNT(*) FROM checkins) + (SELECT COUNT(*) FROM reminders) n') > 0,
    },
    lamps: devices().filter((d) => offeredAsLamp(d, settings.lights)).map((d) => ({ id: d.id, alias: d.alias, room: d.room })),
    alarm: alarmLinked() ? { armed: alarmArmed(), choice: armChoice(), canDisarm: alarmPinSet() } : null,
  };
}
