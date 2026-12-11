import { getDb } from '../db';
import { logger } from '../logger';
import { applyPower, isProtectedDevice, type PowerDevice } from '../devices/power';
import { getCachedState } from '../kasa/device.cache';
import { withActivity } from '../activity/activity';
import { runScheduledScene } from '../nlp/commands';
import { serverRole } from '../system/role';
import { emitWave } from '../socket';
import { GESTURES, SseReader, gestureOf, type Gesture } from './sse';
import { findHardware, macAt } from '../cameras/picture-status';
import { hostAndPort } from '../devices/follow-move';

/**
 * Wave sensors: a small gesture sensor (an APDS-9960 on an ESP32, running ESPHome; the firmware is
 * homehub-wave.yaml in the business repo) that tells HomeHub when a hand swipes right, swipes left
 * or is held over it. Each gesture runs what it's set to on the Sensors page: switch a device on,
 * off or over, or run a scene.
 *
 * The sensor says each gesture on its web server's event stream (/events), which needs its
 * password, and HomeHub keeps that stream open, so a gesture arrives within a moment. It's a person's
 * own action, like a tap in the app, so it runs while automations are paused; but only on the active
 * HomeHub, or a backup listening to the same sensor would switch things twice.
 */

export interface WaveSensorRow {
  id:              number;
  name:            string;
  host:            string;
  password:        string | null;
  last_gesture:    string | null;
  last_gesture_at: string | null;
  /** Its hardware address, noted as it connects. */
  net_mac?:        string | null;
}

/**
 * What a gesture does: switches its lights and devices (all on, all off, or over together), and runs a scene,
 * either or both. Several devices and a scene at once since 2026-12-10 ("swipe left turns off all the
 * kitchen lights").
 */
export interface GestureAction { deviceIds: number[]; power: Power; sceneId: number | null }

/** At most this many devices for one gesture. */
export const MAX_GESTURE_DEVICES = 20;

export const POWERS = ['on', 'off', 'toggle'] as const;
export type Power = typeof POWERS[number];

interface GestureRow { gesture: string; device_id: number | null; scene_id: number | null; power: string | null }

export function waveSensors(): WaveSensorRow[] {
  return getDb().prepare('SELECT * FROM wave_sensors ORDER BY name, id').all() as WaveSensorRow[];
}

export function waveSensor(id: number): WaveSensorRow | undefined {
  return getDb().prepare('SELECT * FROM wave_sensors WHERE id = ?').get(id) as WaveSensorRow | undefined;
}

/** What each of the sensor's gestures does; a gesture set to nothing isn't in it. */
export function gestureActions(sensorId: number): Partial<Record<Gesture, GestureAction>> {
  const db = getDb();
  const rows = db.prepare('SELECT gesture, device_id, scene_id, power FROM wave_gestures WHERE sensor_id = ?').all(sensorId) as GestureRow[];
  const links = db.prepare(`SELECT l.gesture, l.device_id FROM wave_gesture_devices l JOIN devices d ON d.id = l.device_id
    WHERE l.sensor_id = ? ORDER BY d.alias COLLATE NOCASE`).all(sensorId) as { gesture: string; device_id: number }[];
  const out: Partial<Record<Gesture, GestureAction>> = {};
  for (const r of rows) {
    if (!(GESTURES as readonly string[]).includes(r.gesture)) continue;
    // device_id: the one device a gesture had before several (and in older backups).
    const deviceIds = [...new Set([...(r.device_id != null ? [r.device_id] : []), ...links.filter((l) => l.gesture === r.gesture).map((l) => l.device_id)])];
    if (!deviceIds.length && r.scene_id == null) continue;
    out[r.gesture as Gesture] = {
      deviceIds, sceneId: r.scene_id,
      power: (POWERS as readonly string[]).includes(r.power ?? '') ? r.power as Power : 'toggle',
    };
  }
  return out;
}

/** Sets what a gesture does, or nothing (null, or no devices and no scene). The caller has checked the devices and scene. */
export function setGestureAction(sensorId: number, gesture: Gesture, action: GestureAction | null): void {
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM wave_gesture_devices WHERE sensor_id = ? AND gesture = ?').run(sensorId, gesture);
    if (!action || (!action.deviceIds.length && action.sceneId == null)) {
      db.prepare('DELETE FROM wave_gestures WHERE sensor_id = ? AND gesture = ?').run(sensorId, gesture);
      return;
    }
    db.prepare(`
      INSERT INTO wave_gestures (sensor_id, gesture, device_id, scene_id, power) VALUES (?, ?, NULL, ?, ?)
      ON CONFLICT(sensor_id, gesture) DO UPDATE SET device_id = NULL, scene_id = excluded.scene_id, power = excluded.power
    `).run(sensorId, gesture, action.sceneId, action.power);
    const link = db.prepare('INSERT OR IGNORE INTO wave_gesture_devices (sensor_id, gesture, device_id) VALUES (?, ?, ?)');
    for (const id of action.deviceIds) link.run(sensorId, gesture, id);
  })();
}

export type GestureOutcome = 'done' | 'nothing' | 'standby' | 'protected' | 'gone' | 'failed';

/** A gesture from the sensor: remembers it, shows it in the app, and runs what it's set to. */
export async function runGesture(sensorId: number, gesture: Gesture, now = new Date()): Promise<GestureOutcome> {
  const sensor = waveSensor(sensorId);
  if (!sensor) return 'gone';
  getDb().prepare('UPDATE wave_sensors SET last_gesture = ?, last_gesture_at = ? WHERE id = ?')
    .run(gesture, now.toISOString(), sensorId);
  emitWave(sensorId, gesture, now.toISOString());

  if (serverRole() !== 'active') return 'standby';
  const action = gestureActions(sensorId)[gesture];
  if (!action) return 'nothing';

  const ctx = { source: 'wave' as const, detail: sensor.name };
  let done = false, failed = false;
  // The scene first, then the devices chosen for the gesture itself, so they end as chosen.
  if (action.sceneId != null) {
    try {
      // As a schedule runs it: a wave never arms the alarm.
      if (await withActivity(ctx, () => runScheduledScene(action.sceneId!))) done = true;
    } catch (err) {
      failed = true;
      logger.warn({ err, sensorId, gesture }, 'A wave gesture could not run its scene');
    }
  }
  const devices = action.deviceIds
    .map((id) => getDb().prepare('SELECT * FROM devices WHERE id = ?').get(id) as PowerDevice | undefined)
    .filter((d): d is PowerDevice => !!d);
  const usable = devices.filter((d) => !isProtectedDevice(d));
  if (usable.length) {
    // "On or off" for several: off when any is on, as a room's switch does; on when all are off.
    const on = action.power === 'on' ? true : action.power === 'off' ? false : !usable.some((d) => getCachedState(d.id)?.state ?? false);
    const results = await Promise.allSettled(usable.map((d) => withActivity(ctx, () => applyPower(d, on))));
    for (const r of results) {
      if (r.status === 'fulfilled') done = true;
      else { failed = true; logger.warn({ err: r.reason, sensorId, gesture }, 'A wave gesture could not switch'); }
    }
  }
  if (done) return 'done';
  if (failed) return 'failed';
  if (devices.length && !usable.length && action.sceneId == null) return 'protected';
  return 'gone';
}

// ── Listening to each sensor ────────────────────────────────────

/** The sensor's web server pings every 10 s: this long with nothing (two missed pings and a bit) means the link is gone. */
const IDLE_MS = 25_000;
const FIRST_RETRY_MS = 2_000;
const MOST_RETRY_MS = 60_000;

export type LinkStatus = 'connecting' | 'connected' | 'unreachable' | 'wrong-password';

interface Link {
  id:      number;
  status:  LinkStatus;
  stopped: boolean;
  abort?:  AbortController;
  wake?:   () => void;
}

const links = new Map<number, Link>();

export function linkStatus(sensorId: number): LinkStatus {
  return links.get(sensorId)?.status ?? 'connecting';
}


// ── A new address from the router ───────────────────────────────

/** Where to look and how to ask, given apart in tests. */
export interface WaveReach {
  macAt: (ip: string) => string | null;
  addressOf: (mac: string) => Promise<string | null>;
  answers: (host: string) => Promise<boolean>;
}
const WAVE_REAL: WaveReach = {
  macAt: (ip) => { try { return macAt(ip); } catch { return null; } },
  addressOf: async (mac) => { try { return await findHardware(mac); } catch { return null; } },
  // Its web server answers (a password page counts): it's there.
  answers: async (host) => {
    try { const r = await fetch(`http://${host}/`, { signal: AbortSignal.timeout(3000) }); await r.body?.cancel().catch(() => {}); return true; } catch { return false; }
  },
};
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
export const WAVE_LOOK_EVERY_MS = 10 * 60_000;
const waveLookedAt = new Map<number, number>();

/** Notes the hardware answering at the sensor's address, as it connects. */
export function noteWaveMac(sensorId: number, reach: WaveReach = WAVE_REAL): void {
  const s = waveSensor(sensorId);
  if (!s) return;
  const { host } = hostAndPort(s.host);
  if (!IPV4.test(host)) return;
  const mac = reach.macAt(host);
  if (mac) getDb().prepare('UPDATE wave_sensors SET net_mac = ? WHERE id = ? AND net_mac IS NOT ?').run(mac, sensorId, mac);
}

/**
 * A sensor not answering at its address is looked for where its hardware answers now, as devices are
 * (devices/follow-move.ts), and its address updated when its web server answers there. The Kitchen island
 * sensor went quiet on 2026-12-10, and a sensor given a new address would otherwise never be heard again.
 * Returns the new address, or null.
 */
export async function followWaveSensor(sensorId: number, reach: WaveReach = WAVE_REAL, now = Date.now()): Promise<string | null> {
  const s = waveSensor(sensorId);
  if (!s?.net_mac) return null;
  const { host, port } = hostAndPort(s.host);
  if (!IPV4.test(host)) return null;
  if (now - (waveLookedAt.get(sensorId) ?? -Infinity) < WAVE_LOOK_EVERY_MS) return null;
  waveLookedAt.set(sensorId, now);
  const found = await reach.addressOf(s.net_mac);
  if (!found || found === host) return null;
  const at = port ? `${found}:${port}` : found;
  const db = getDb();
  if (db.prepare('SELECT 1 FROM wave_sensors WHERE (host = ? OR host = ?) AND id != ?').get(at, found, sensorId)) return null;
  if (!(await reach.answers(at))) return null;
  if (!db.prepare('UPDATE wave_sensors SET host = ? WHERE id = ? AND host = ?').run(at, sensorId, s.host).changes) return null;
  logger.info({ sensor: s.name, from: s.host, to: at }, `${s.name} got a new address from the router; HomeHub follows it there`);
  return at;
}

/** For tests. */
export function forgetWaveLooks(): void { waveLookedAt.clear(); }

async function listen(link: Link): Promise<void> {
  let wait = FIRST_RETRY_MS;
  while (!link.stopped) {
    const sensor = waveSensor(link.id);
    if (!sensor) return;
    const ac = new AbortController();
    link.abort = ac;
    let idle: NodeJS.Timeout | undefined;
    const alive = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), IDLE_MS); };
    try {
      alive();
      const auth = Buffer.from(`homehub:${sensor.password ?? ''}`).toString('base64');
      const res = await fetch(`http://${sensor.host}/events`, { headers: { Authorization: `Basic ${auth}` }, signal: ac.signal });
      if (res.status === 401) {
        link.status = 'wrong-password';
        await res.body?.cancel().catch(() => {});
        wait = MOST_RETRY_MS;
      } else if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      } else {
        link.status = 'connected';
        wait = FIRST_RETRY_MS;
        logger.info({ sensor: sensor.name }, 'Listening to wave sensor');
        noteWaveMac(link.id);
        const reader = new SseReader();
        const text = new TextDecoder();
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          alive();
          for (const e of reader.push(text.decode(chunk, { stream: true }))) {
            const gesture = gestureOf(e);
            if (gesture) void runGesture(link.id, gesture).catch((err) => logger.warn({ err }, 'Wave gesture failed'));
          }
        }
        link.status = 'unreachable';
      }
    } catch (err) {
      if (link.stopped) return;
      if (link.status === 'connected') logger.warn({ err, sensor: sensor.name }, 'Lost the wave sensor; trying again');
      link.status = 'unreachable';
      // Perhaps a new address from the router: look where its hardware answers now (the active HomeHub only).
      if (serverRole() === 'active') {
        const at = await followWaveSensor(link.id).catch(() => null);
        if (at) wait = FIRST_RETRY_MS;
      }
    } finally {
      clearTimeout(idle);
      // Closes the connection, whatever ended it (an event over the size limit, say).
      ac.abort();
    }
    if (link.stopped) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, wait);
      link.wake = () => { clearTimeout(t); resolve(); };
    });
    wait = Math.min(wait * 2, MOST_RETRY_MS);
  }
}

function stop(id: number): void {
  const link = links.get(id);
  if (!link) return;
  link.stopped = true;
  link.abort?.abort();
  link.wake?.();
  links.delete(id);
}

/** (Re)connects to one sensor after it's added or changed, or lets it go once it's removed. */
export function refreshWaveSensor(id: number): void {
  stop(id);
  if (!waveSensor(id)) return;
  const link: Link = { id, status: 'connecting', stopped: false };
  links.set(id, link);
  void listen(link);
}

/** At startup: listen to every wave sensor. */
export function startWaveSensors(): void {
  for (const s of waveSensors()) refreshWaveSensor(s.id);
}

/** For tests and shutdown. */
export function stopWaveSensors(): void {
  for (const id of [...links.keys()]) stop(id);
}
