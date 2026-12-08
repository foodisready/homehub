import { getDb } from '../db';
import { logger } from '../logger';
import { applyPower, isProtectedDevice, type PowerDevice } from '../devices/power';
import { getCachedState } from '../kasa/device.cache';
import { withActivity } from '../activity/activity';
import { runScheduledScene } from '../nlp/commands';
import { serverRole } from '../system/role';
import { emitWave } from '../socket';
import { GESTURES, SseReader, gestureOf, type Gesture } from './sse';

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
}

export type GestureAction =
  | { kind: 'device'; deviceId: number; power: Power }
  | { kind: 'scene'; sceneId: number };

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
  const rows = getDb().prepare('SELECT gesture, device_id, scene_id, power FROM wave_gestures WHERE sensor_id = ?')
    .all(sensorId) as GestureRow[];
  const out: Partial<Record<Gesture, GestureAction>> = {};
  for (const r of rows) {
    if (!(GESTURES as readonly string[]).includes(r.gesture)) continue;
    if (r.device_id != null) out[r.gesture as Gesture] = { kind: 'device', deviceId: r.device_id, power: (POWERS as readonly string[]).includes(r.power ?? '') ? r.power as Power : 'toggle' };
    else if (r.scene_id != null) out[r.gesture as Gesture] = { kind: 'scene', sceneId: r.scene_id };
  }
  return out;
}

/** Sets what a gesture does, or nothing (null). The caller has checked the device or scene. */
export function setGestureAction(sensorId: number, gesture: Gesture, action: GestureAction | null): void {
  const db = getDb();
  if (!action) {
    db.prepare('DELETE FROM wave_gestures WHERE sensor_id = ? AND gesture = ?').run(sensorId, gesture);
    return;
  }
  db.prepare(`
    INSERT INTO wave_gestures (sensor_id, gesture, device_id, scene_id, power) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(sensor_id, gesture) DO UPDATE SET device_id = excluded.device_id, scene_id = excluded.scene_id, power = excluded.power
  `).run(
    sensorId, gesture,
    action.kind === 'device' ? action.deviceId : null,
    action.kind === 'scene' ? action.sceneId : null,
    action.kind === 'device' ? action.power : null,
  );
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
  try {
    if (action.kind === 'scene') {
      // As a schedule runs it: a wave never arms the alarm.
      const ran = await withActivity(ctx, () => runScheduledScene(action.sceneId));
      return ran ? 'done' : 'gone';
    }
    const device = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(action.deviceId) as PowerDevice | undefined;
    if (!device) return 'gone';
    if (isProtectedDevice(device)) return 'protected';
    const on = action.power === 'on' ? true : action.power === 'off' ? false : !(getCachedState(device.id)?.state ?? false);
    await withActivity(ctx, () => applyPower(device, on));
    return 'done';
  } catch (err) {
    logger.warn({ err, sensorId, gesture }, 'A wave gesture could not switch');
    return 'failed';
  }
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
