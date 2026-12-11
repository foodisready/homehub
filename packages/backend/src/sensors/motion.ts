import crypto from 'node:crypto';
import os from 'node:os';
import { getDb } from '../db';
import { applyPower, isProtectedDevice, onPowerOff, type PowerDevice } from '../devices/power';
import { getCachedState, powerBackAt } from '../kasa/device.cache';
import { logger } from '../logger';
import { withActivity } from '../activity/activity';
import { emitMotion } from '../socket';
import { automationsPaused } from '../automation/pause';
import { decideTurnOn, type WhenRule } from './motion-when';
import { inNetworks, localNetworks, macAt, type LocalNetwork } from '../cameras/picture-status';

const SWEEP_INTERVAL_MS = 15_000;
// A lost "clear" event must not keep a room occupied forever.
const OCCUPIED_LIMIT_MS = 2 * 60 * 60 * 1000;
const SHELLY_TIMEOUT_MS = 15_000;
const REARM_PAUSE_MS = 500;

export interface MotionRuleRow {
  id:                number;
  name:              string;
  token:             string;
  device_id:         number;
  off_after_minutes: number;
  occupied:          number;
  last_motion_at:    string | null;
  turn_on_with_motion: number;
  sensor_ip:         string | null;
  sensor_username:   string | null;
  sensor_password:   string | null;
  turn_on_when:      string;
  dark_below_lux:    number;
  sun_offset_minutes: number;
  hours_from:        string;
  hours_to:          string;
  last_lux:          number | null;
  last_lux_at:       string | null;
  skipped_at:        string | null;
  skipped_reason:    string | null;
  /** A Ring camera whose motion and doorbell presses count as motion, by Ring's id. */
  ring_camera_id:    number | null;
}

export type RuleWithDevice = MotionRuleRow & PowerDevice & {
  turned_on_at:    string | null;
  override_until:  string | null;
  /** 0 while someone keeps it off ("Keep off for"), 1 while kept on. */
  override_state:  number | null;
  timer_off_at:    string | null;
};

/** Most lights one rule can switch. */
export const MAX_RULE_LIGHTS = 20;

/**
 * One row per light of each rule: the rule's fields, with the light's device fields and its
 * device_id. Devices have their own id, so the rule's comes after and wins; the light's
 * device_id comes last, in place of the rule's first light.
 */
export const LIGHT_ROWS = `
  SELECT d.*, r.*, l.device_id AS device_id
    FROM motion_rules r
    JOIN motion_rule_lights l ON l.rule_id = r.id
    JOIN devices d ON d.id = l.device_id
`;

/** The rule's lights, first light first, then in the order they were added. */
export function ruleLights(ruleId: number): RuleWithDevice[] {
  return getDb().prepare(`${LIGHT_ROWS} WHERE r.id = ?
    ORDER BY l.device_id <> r.device_id, (SELECT id FROM motion_rule_devices x WHERE x.rule_id = r.id AND x.device_id = l.device_id)`)
    .all(ruleId) as RuleWithDevice[];
}

/** Sets the rule's lights. The first one is kept in motion_rules.device_id too. */
export function setRuleLights(ruleId: number, deviceIds: number[]): void {
  const db = getDb();
  db.transaction(() => {
    db.prepare('UPDATE motion_rules SET device_id = ? WHERE id = ?').run(deviceIds[0], ruleId);
    db.prepare(`DELETE FROM motion_rule_devices WHERE rule_id = ? AND device_id NOT IN (${deviceIds.map(() => '?').join(', ')})`)
      .run(ruleId, ...deviceIds);
    const add = db.prepare('INSERT OR IGNORE INTO motion_rule_devices (rule_id, device_id) VALUES (?, ?)');
    for (const id of deviceIds) add.run(ruleId, id);
  })();
}

/** SQLite's datetime('now') is UTC with no zone marker. */
const toMs = (time: string | null) =>
  time ? Date.parse(time.includes('T') ? time : `${time.replace(' ', 'T')}Z`) : 0;

export function createMotionRule(
  name: string,
  deviceIds: number | number[],
  offAfterMinutes: number,
  turnOnWithMotion = false,
): MotionRuleRow {
  const ids = Array.isArray(deviceIds) ? deviceIds : [deviceIds];
  const token = crypto.randomBytes(16).toString('hex');
  const db = getDb();
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare(
      'INSERT INTO motion_rules (name, token, device_id, off_after_minutes, turn_on_with_motion) VALUES (?, ?, ?, ?, ?)',
    ).run(name, token, ids[0], offAfterMinutes, turnOnWithMotion ? 1 : 0);
    setRuleLights(Number(lastInsertRowid), ids);
    return lastInsertRowid;
  })();
  return db.prepare('SELECT * FROM motion_rules WHERE id = ?').get(id) as MotionRuleRow;
}

/** Both events mean someone was there just now. Returns false for an unknown token. */
export function recordMotion(token: string, occupied: boolean, now = new Date()): boolean {
  const result = getDb().prepare(
    'UPDATE motion_rules SET occupied = ?, last_motion_at = ? WHERE token = ?',
  ).run(occupied ? 1 : 0, now.toISOString(), token);
  if (result.changes > 0) {
    const rule = getDb().prepare('SELECT id, device_id FROM motion_rules WHERE token = ?').get(token) as { id: number; device_id: number } | undefined;
    if (rule) {
      emitMotion(rule.device_id, occupied);
      if (occupied) noteMotionSeen(rule.id, now);
    }
  }
  return result.changes > 0;
}

/** Keeps that someone moved, for a daily check-in: at most once every few minutes per sensor. */
const MOTION_SEEN_EVERY_MS = 5 * 60_000;
function noteMotionSeen(ruleId: number, now: Date): void {
  const db = getDb();
  const last = db.prepare('SELECT at FROM motion_seen WHERE rule_id = ? ORDER BY id DESC LIMIT 1').get(ruleId) as { at: string } | undefined;
  if (last && now.getTime() - Date.parse(last.at) < MOTION_SEEN_EVERY_MS) return;
  db.prepare('INSERT INTO motion_seen (rule_id, at) VALUES (?, ?)').run(ruleId, now.toISOString());
}

/** Records a sensor event and, if the rule asks for it, turns its lights on. */
/**
 * The sensor calls HomeHub itself (its action URL, with the rule's token): when it calls from a new address on
 * HomeHub's own network, the router gave it one, and its light reading and its on/off are asked there from now
 * on. The token alone isn't trusted for that, since the sensor's password goes wherever sensor_ip points: the
 * hardware address of the sensor is noted when it calls from its own address, and a new address is followed only
 * when the call comes from that same hardware. Only a call straight from the home network counts, not one through
 * the app's web server or from away. Returns the new address, or null.
 */
export function followMotionSensor(token: string, from: string | undefined, nets: LocalNetwork[] = localNetworks(),
  macOf: (ip: string) => string | null = (ip) => { try { return macAt(ip); } catch { return null; } }): string | null {
  const ip = (from ?? '').replace(/^::ffff:/, '');
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || inNetworks(ip, nets) !== true) return null;
  const db = getDb();
  const rule = db.prepare('SELECT id, name, sensor_ip, sensor_mac FROM motion_rules WHERE token = ?').get(token) as
    { id: number; name: string; sensor_ip: string | null; sensor_mac: string | null } | undefined;
  if (!rule?.sensor_ip) return null;
  const mac = macOf(ip);
  if (rule.sensor_ip === ip) {
    if (mac && !rule.sensor_mac) db.prepare('UPDATE motion_rules SET sensor_mac = ? WHERE id = ?').run(mac, rule.id);
    return null;
  }
  if (!rule.sensor_mac || !mac || mac !== rule.sensor_mac) return null;
  if (!db.prepare('UPDATE motion_rules SET sensor_ip = ? WHERE id = ? AND sensor_ip = ?').run(ip, rule.id, rule.sensor_ip).changes) return null;
  logger.info({ rule: rule.id, from: rule.sensor_ip, to: ip }, `${rule.name}'s motion sensor got a new address from the router; HomeHub follows it there`);
  return ip;
}

export async function handleMotion(token: string, occupied: boolean, now = new Date()): Promise<boolean> {
  if (!recordMotion(token, occupied, now)) return false;
  if (!occupied) return true;

  const db = getDb();
  const rule = db.prepare(`
    SELECT r.id, r.turn_on_with_motion, r.name, r.turn_on_when, r.dark_below_lux, r.sun_offset_minutes,
           r.hours_from, r.hours_to, r.sensor_ip, r.sensor_username, r.sensor_password
    FROM motion_rules r WHERE r.token = ?
  `).get(token) as MotionRuleRow & WhenRule;
  if (!rule.turn_on_with_motion || automationsPaused()) return true;

  // Lights someone chose to keep off, and protected ones, are left alone. So is a light on a
  // timer while it's on, so its timer still turns it off. One on a timer but off, switched
  // off at the wall before HomeHub noticed, is turned on: the room is dark.
  const lights = ruleLights(rule.id).filter((light) =>
    !isProtectedDevice({ ...light, id: light.device_id })
    && !(light.override_state === 0 && toMs(light.override_until) > now.getTime())
    && !(light.timer_off_at && getCachedState(light.device_id)?.state !== false));
  // A light on but drawing no power has been cut past its switch, usually by the wall switch: turning
  // it "on" again changes nothing, and saying so would claim a light that's still dark.
  const powered = lights.filter((light) => !hasNoPower(light.device_id));
  if (powered.length < lights.length) {
    logger.info({ rule: rule.name, devices: lights.filter((l) => hasNoPower(l.device_id)).map((l) => l.alias) }, 'Motion, light has no power: the wall switch may be off');
  }
  lights.splice(0, lights.length, ...powered);
  if (lights.length === 0) return true;

  // Daylight, by the sensor's light reading, the sun or the clock, as the rule chose. But not the light
  // reading just after this rule's own timer turned its lights off: the sensor still reports the lights'
  // own light for a while (577 lux two seconds after the kitchen went dark, 2026-12-02), and someone
  // moving then wants them back.
  const timedOut = rule.turn_on_when === 'dark' ? lightsTimedOutAt(lights.map((l) => l.device_id)) : null;
  const decision = timedOut !== null && now.getTime() - timedOut < LUX_AFTER_LIGHTS_MS && now.getTime() >= timedOut
    ? { on: true as const }
    : await decideTurnOn(rule, now);
  // With the lights already on, a reading is mostly their own light: it isn't kept as the room's
  // light level, and "left off" isn't said of lights that are on.
  const lit = lights.every((light) => getCachedState(light.device_id)?.state === true);
  if (!lit) {
    if (decision.lux !== undefined) {
      db.prepare('UPDATE motion_rules SET last_lux = ?, last_lux_at = ? WHERE token = ?').run(decision.lux, now.toISOString(), token);
    }
    db.prepare('UPDATE motion_rules SET skipped_at = ?, skipped_reason = ? WHERE token = ?')
      .run(decision.on ? null : now.toISOString(), decision.on ? null : decision.reason, token);
  }
  if (!decision.on) {
    if (!lit) logger.info({ rule: rule.name, reason: decision.reason }, 'Motion, light left off');
    return true;
  }

  // Don't rely on the cached state: it can be a minute old, so a light just
  // switched off at the wall would look on. Turning on a lit light is harmless.
  // One light that can't be reached doesn't stop the others.
  await Promise.all(lights.map(async (light) => {
    try {
      await withActivity({ source: 'motion', detail: rule.name }, () => applyPower({ ...light, id: light.device_id }, true));
      logger.info({ rule: rule.name, device: light.alias }, 'Motion, light turned on');
    } catch (err) {
      logger.warn({ err, rule: rule.name, device: light.alias }, 'Could not turn on light after motion');
    }
  }));
  return true;
}

/** How long after its lights went off by its own timer a sensor's light reading isn't trusted. */
export const LUX_AFTER_LIGHTS_MS = 5 * 60_000;

/** When motion's own timer last turned one of these lights off, in ms; null if it hasn't. */
function lightsTimedOutAt(deviceIds: number[]): number | null {
  if (!deviceIds.length) return null;
  const row = getDb().prepare(
    `SELECT MAX(at) AS at FROM device_events WHERE kind = 'power' AND state = 0 AND source = 'motion' AND device_id IN (${deviceIds.map(() => '?').join(',')})`,
  ).get(...deviceIds) as { at: string | null } | undefined;
  return row?.at ? Date.parse(row.at) : null;
}

/** On, but drawing no power: cut past its switch, such as by the wall switch. */
const hasNoPower = (deviceId: number) => { const c = getCachedState(deviceId); return !!(c?.online && c.state && c.noPower); };

export type MotionStatus =
  | { kind: 'waiting' | 'off' | 'off_cooldown' | 'offline' | 'held' | 'occupied' | 'no_power' }
  | { kind: 'counting'; offAt: string };

/** What a rule is doing now, for both the turn-off sweep and the Sensors page. */
export function motionStatus(rule: RuleWithDevice, now: number): MotionStatus {
  // Until the sensor reports, no motion says nothing about the room.
  if (!rule.last_motion_at) return { kind: 'waiting' };

  const cached = getCachedState(rule.device_id);
  if (cached && !cached.online) return { kind: 'offline' };
  // Dark though it's on: nothing to count down. It starts again when the light gets its power back.
  if (hasNoPower(rule.device_id)) return { kind: 'no_power' };

  const lastMotion = toMs(rule.last_motion_at);
  const stillOccupied = rule.occupied === 1 && now - lastMotion < OCCUPIED_LIMIT_MS;

  // A light switched off clears turned_on_at straight away, and a poll catches the wall switch.
  // A device added moments ago has no cached state until its first poll.
  if ((cached && !cached.state) || !rule.turned_on_at) return { kind: stillOccupied ? 'off_cooldown' : 'off' };

  if (isProtectedDevice({ id: rule.device_id, alias: rule.alias, is_protected: rule.is_protected, driver_type: rule.driver_type })) {
    return { kind: 'held' };
  }

  // A keep-on timer is a deliberate choice, so it wins.
  if (rule.timer_off_at || toMs(rule.override_until) > now) return { kind: 'held' };
  if (stillOccupied) return { kind: 'occupied' };

  // Lights switched on in an empty room still get the full time, and so does one whose wall switch
  // was just put back.
  const start = Math.max(lastMotion, toMs(rule.turned_on_at), powerBackAt(rule.device_id));
  return { kind: 'counting', offAt: new Date(start + rule.off_after_minutes * 60_000).toISOString() };
}

/** Which status the rule shows when its lights differ: the one that says most about what happens next. */
const STATUS_ORDER: MotionStatus['kind'][] = ['waiting', 'occupied', 'counting', 'held', 'no_power', 'off_cooldown', 'off', 'offline'];

/** One status for a rule from each light's: a countdown shows the soonest turn-off. All offline only when every light is. */
export function ruleStatus(statuses: MotionStatus[]): MotionStatus {
  if (statuses.length === 0) return { kind: 'off' };
  const online = statuses.filter((s) => s.kind !== 'offline');
  if (online.length === 0) return { kind: 'offline' };
  const kind = STATUS_ORDER.find((k) => online.some((s) => s.kind === k))!;
  if (kind !== 'counting') return { kind } as MotionStatus;
  const offAt = online.flatMap((s) => (s.kind === 'counting' ? [s.offAt] : [])).sort()[0];
  return { kind: 'counting', offAt };
}

function shouldTurnOff(rule: RuleWithDevice, now: number): boolean {
  const status = motionStatus(rule, now);
  return status.kind === 'counting' && Date.parse(status.offAt) <= now;
}

let sweeping = false;

export async function sweepMotionRules(now = Date.now()): Promise<void> {
  if (sweeping || automationsPaused()) return;
  sweeping = true;
  try {
    // Each light on its own: one switched on by hand later gets its full time.
    const rules = getDb().prepare(LIGHT_ROWS).all() as RuleWithDevice[];

    await Promise.all(rules.filter((rule) => shouldTurnOff(rule, now)).map(async (rule) => {
      try {
        await withActivity({ source: 'motion', detail: rule.name }, () => applyPower({ ...rule, id: rule.device_id }, false));
        logger.info({ rule: rule.name, device: rule.alias }, 'No motion, light turned off');
      } catch (err) {
        logger.warn({ err, rule: rule.name }, 'Could not turn off light after no motion');
      }
    }));
  } finally {
    sweeping = false;
  }
}

const authHeaders = (username: string, password: string): Record<string, string> =>
  username ? { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` } : {};

async function setDetection(rule: MotionRuleRow, enabled: boolean): Promise<void> {
  const response = await fetch(`http://${rule.sensor_ip}/settings?motion_enable=${enabled}`, {
    headers: authHeaders(rule.sensor_username ?? '', rule.sensor_password ?? ''),
    signal: AbortSignal.timeout(SHELLY_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The sensor answered ${response.status}`);
}

const rearming = new Set<number>();

/**
 * A sensor ignores motion for its blind time, at least a minute, so a light
 * switched off in that time wouldn't come back on. Shelly doesn't document this,
 * but switching detection off and on ends the blind time, tested on an SHMOS-01.
 */
export async function rearmSensors(deviceId: number): Promise<void> {
  const rules = getDb().prepare(`
    SELECT * FROM motion_rules r WHERE occupied = 1 AND sensor_ip IS NOT NULL
       AND EXISTS (SELECT 1 FROM motion_rule_lights l WHERE l.rule_id = r.id AND l.device_id = ?)
  `).all(deviceId) as MotionRuleRow[];

  await Promise.all(rules.filter((rule) => !rearming.has(rule.id)).map(async (rule) => {
    rearming.add(rule.id);
    try {
      await setDetection(rule, false);
      await new Promise((resolve) => setTimeout(resolve, REARM_PAUSE_MS));
    } catch (err) {
      logger.warn({ rule: rule.name, reason: (err as Error).message }, 'Could not reset motion sensor');
    } finally {
      // Whatever happened above, the sensor must not be left unable to detect motion.
      try {
        await setDetection(rule, true);
      } catch (err) {
        logger.error({ rule: rule.name, reason: (err as Error).message }, 'Motion detection may be left off');
      }
      rearming.delete(rule.id);
    }
  }));
}

export function startMotionRules(): void {
  onPowerOff((deviceId) => {
    rearmSensors(deviceId).catch((err) => logger.warn({ err }, 'Could not reset motion sensors'));
  });
  setInterval(() => {
    sweepMotionRules().catch((err) => logger.error(err, 'Motion sweep failed'));
  }, SWEEP_INTERVAL_MS);
}

/** This machine's address on the sensor's network, which the sensor must be able to reach. */
function hubAddressFor(sensorIp: string): string | null {
  const network = sensorIp.split('.').slice(0, 3).join('.');
  for (const entries of Object.values(os.networkInterfaces())) {
    const match = entries?.find((e) => e.family === 'IPv4' && e.address.startsWith(`${network}.`));
    if (match) return match.address;
  }
  return null;
}

export class SensorLoginError extends Error {}

/** The sensor answered, but not as expected. The message is safe to show. */
export class SensorResponseError extends Error {}

const redact = (text: string, token: string) =>
  text.replaceAll(token, '[hidden]').replace(/\s+/g, ' ').slice(0, 300);

/** Tells a Gen 1 Shelly Motion to report to HomeHub. */
export async function connectSensor(
  rule: MotionRuleRow,
  sensorIp: string,
  username: string,
  password: string,
): Promise<void> {
  const hub = hubAddressFor(sensorIp);
  if (!hub) throw new SensorResponseError(`HomeHub isn't on the same network as ${sensorIp}.`);

  const base = `http://${hub}:${process.env.PORT || 3000}/motion/${rule.token}`;
  const headers = authHeaders(username, password);

  const request = async (path: string): Promise<string> => {
    const response = await fetch(`http://${sensorIp}${path}`, {
      headers,
      signal: AbortSignal.timeout(SHELLY_TIMEOUT_MS),
    });
    if (response.status === 401) throw new SensorLoginError('The sensor rejected that username or password.');
    const body = await response.text();
    if (!response.ok) {
      throw new SensorResponseError(`The sensor answered ${response.status}: ${redact(body, rule.token)}`);
    }
    return body;
  };

  // Its JSON may escape slashes, so compare without them.
  const readSaved = async () => (await request('/settings/actions')).replace(/\\\//g, '/');

  // Firmware differs in the format it accepts and answers 200 even when it
  // ignores a request, so only reading the settings back proves a save.
  const actions = [['motion_on', `${base}/on`], ['motion_off', `${base}/off`]];
  for (const [name, url] of actions) {
    let saved = '';
    for (const urls of [`urls[0][url]=${url}&urls[0][int]=0000-2359`, `urls[]=${url}`]) {
      await request(`/settings/actions?index=0&name=${name}&enabled=true&${urls}`);
      saved = await readSaved();
      if (saved.includes(url)) break;
    }
    if (!saved.includes(url)) {
      throw new SensorResponseError(`The sensor did not save ${name}: ${redact(saved, rule.token)}`);
    }
  }
}
