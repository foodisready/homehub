import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import { isProtectedDevice, type PowerDevice } from '../devices/power';
import { GESTURES, isGesture } from '../wave/sse';
import { lookForWaves } from '../wave/find';
import {
  MAX_GESTURE_DEVICES, POWERS, gestureActions, linkStatus, refreshWaveSensor, setGestureAction, waveSensor, waveSensors,
  type GestureAction, type Power, type WaveSensorRow,
} from '../wave/wave';

/** Wave sensors on the Sensors page (wave/wave.ts). Admins only. */
export const waveRouter = Router();

const MAX_NAME = 60;
/** A name or address on the home network, with an optional port: no scheme or path. */
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::\d{1,5})?$/;

function toPublic(s: WaveSensorRow) {
  return {
    id:            s.id,
    name:          s.name,
    host:          s.host,
    hasPassword:   !!s.password,
    status:        linkStatus(s.id),
    lastGesture:   s.last_gesture,
    lastGestureAt: s.last_gesture_at,
    gestures:      Object.fromEntries(GESTURES.map((g) => [g, gestureActions(s.id)[g] ?? null])),
  };
}

const bad = (res: Response, error: string) => res.status(400).json({ error, code: 'VALIDATION_ERROR' });

/** The name, address and password fields of a POST or PATCH, checked. */
function fields(body: Record<string, unknown>, creating: boolean): { error: string } | { name?: string; host?: string; password?: string } {
  const out: { name?: string; host?: string; password?: string } = {};
  if (body.name !== undefined || creating) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > MAX_NAME) return { error: `A name of up to ${MAX_NAME} characters is required` };
    out.name = name;
  }
  if (body.host !== undefined || creating) {
    const host = typeof body.host === 'string' ? body.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') : '';
    if (!HOST.test(host)) return { error: 'Use the sensor’s address, like 192.168.1.50 or homehub-wave-1a2b3c.local' };
    out.host = host;
  }
  // Blank keeps the saved password (it's never sent back to the app).
  if (typeof body.password === 'string' && body.password.trim()) out.password = body.password.trim();
  else if (body.password !== undefined && typeof body.password !== 'string') return { error: 'password must be text' };
  return out;
}

// GET /api/wave
waveRouter.get('/', (_req: Request, res: Response) => {
  res.json(waveSensors().map(toPublic));
});

// GET /api/wave/found — wave sensors on the home network not added yet: [{ name, address, mac }]
waveRouter.get('/found', async (_req: Request, res: Response) => {
  res.json(await lookForWaves());
});

// POST /api/wave — { name, host, password }
waveRouter.post('/', (req: Request, res: Response) => {
  const f = fields(req.body ?? {}, true);
  if ('error' in f) return bad(res, f.error);
  if (!f.password) return bad(res, 'The sensor’s password is required');
  const { lastInsertRowid } = getDb().prepare('INSERT INTO wave_sensors (name, host, password) VALUES (?, ?, ?)')
    .run(f.name, f.host, f.password);
  const id = Number(lastInsertRowid);
  refreshWaveSensor(id);
  res.status(201).json(toPublic(waveSensor(id)!));
});

// PATCH /api/wave/:id — { name?, host?, password? }
waveRouter.patch('/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const sensor = waveSensor(id);
  if (!sensor) return res.status(404).json({ error: 'Wave sensor not found', code: 'NOT_FOUND' });
  const f = fields(req.body ?? {}, false);
  if ('error' in f) return bad(res, f.error);
  getDb().prepare('UPDATE wave_sensors SET name = ?, host = ?, password = ? WHERE id = ?')
    .run(f.name ?? sensor.name, f.host ?? sensor.host, f.password ?? sensor.password, id);
  // A new address or password: connect again with it.
  if (f.host !== undefined || f.password !== undefined) refreshWaveSensor(id);
  res.json(toPublic(waveSensor(id)!));
});

// PUT /api/wave/:id/gestures/:gesture — { deviceIds, power, sceneId }: devices switched together and a scene
// run, either or both; neither, or {}, for nothing. { deviceId, power } and { sceneId } alone are still taken.
waveRouter.put('/:id/gestures/:gesture', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!waveSensor(id)) return res.status(404).json({ error: 'Wave sensor not found', code: 'NOT_FOUND' });
  const gesture = req.params.gesture;
  if (!isGesture(gesture)) return bad(res, `The gesture must be one of: ${GESTURES.join(', ')}`);
  const body = (req.body ?? {}) as { deviceIds?: unknown; deviceId?: unknown; sceneId?: unknown; power?: unknown };

  const ids = body.deviceIds !== undefined ? body.deviceIds : body.deviceId != null ? [body.deviceId] : [];
  if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x))) return bad(res, 'deviceIds must be a list of numbers');
  const deviceIds = [...new Set(ids as number[])];
  if (deviceIds.length > MAX_GESTURE_DEVICES) return bad(res, `A gesture can switch up to ${MAX_GESTURE_DEVICES} devices`);
  const power = body.power ?? 'toggle';
  if (deviceIds.length && !(POWERS as readonly unknown[]).includes(power)) return bad(res, `power must be one of: ${POWERS.join(', ')}`);
  for (const deviceId of deviceIds) {
    const device = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(deviceId) as PowerDevice | undefined;
    if (!device) return res.status(404).json({ error: 'Device not found', code: 'DEVICE_NOT_FOUND' });
    if (isProtectedDevice(device)) return res.status(400).json({ error: `${device.alias} is protected`, code: 'DEVICE_PROTECTED' });
  }
  let sceneId: number | null = null;
  if (body.sceneId != null) {
    if (!Number.isInteger(body.sceneId)) return bad(res, 'sceneId must be a number');
    if (!getDb().prepare('SELECT 1 FROM scenes WHERE id = ?').get(body.sceneId)) {
      return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });
    }
    sceneId = body.sceneId as number;
  }
  const action: GestureAction | null = deviceIds.length || sceneId != null ? { deviceIds, power: power as Power, sceneId } : null;
  setGestureAction(id, gesture, action);
  res.json(toPublic(waveSensor(id)!));
});

// DELETE /api/wave/:id
waveRouter.delete('/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const result = getDb().prepare('DELETE FROM wave_sensors WHERE id = ?').run(id);
  if (result.changes === 0) return res.status(404).json({ error: 'Wave sensor not found', code: 'NOT_FOUND' });
  refreshWaveSensor(id);
  res.status(204).end();
});
