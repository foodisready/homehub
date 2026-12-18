import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { requireAdmin } from '../middleware/auth';
import { getDb } from '../db';
import { canMakePlan, checkSketch, readSketch, SketchError } from '../home/floor-sketch';
import { roomsOfDevices } from '../system/voice-bridge';

/**
 * The dashboard's map: a picture of each floor, and where each room is on it.
 * Everyone signed in can see them; admins change them. See docs/FLOOR_MAP.md.
 */

/** The phone shrinks a picture to a few hundred KB first; this leaves room for a PNG sketch. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_NAME = 40;
const MAX_PINS = 100;

interface FloorRow { id: number; name: string; position: number; mime: string; updated_at: string }
interface PinRow { floor_id: number; room: string; x: number; y: number }
interface SensorPinRow { floor_id: number; sensor_id: string; x: number; y: number }

/** What a picture is, from its first bytes rather than its name. */
export function imageType(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });

/** The picture in field `image`, or a 400 saying what's wrong with it. */
function takeImage(req: Request, res: Response, next: NextFunction): void {
  upload.single('image')(req, res, (err: unknown) => {
    if (err) {
      const big = (err as { code?: string }).code === 'LIMIT_FILE_SIZE';
      res.status(400).json({ error: big ? 'That picture is too large (4 MB at most).' : 'The picture could not be read.', code: 'BAD_IMAGE' });
      return;
    }
    const file = req.file;
    if (!file) { res.status(400).json({ error: 'Choose a picture.', code: 'BAD_IMAGE' }); return; }
    if (!imageType(file.buffer)) {
      res.status(400).json({ error: 'Use a JPEG, PNG or WebP picture.', code: 'BAD_IMAGE' });
      return;
    }
    next();
  });
}

function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim().replace(/\s+/g, ' ');
  return name && name.length <= MAX_NAME ? name : null;
}

function floorsWithPins() {
  const db = getDb();
  const floors = db.prepare('SELECT id, name, position, mime, updated_at FROM floor_maps ORDER BY position, id').all() as FloorRow[];
  const pins = db.prepare('SELECT floor_id, room, x, y FROM floor_pins ORDER BY room').all() as PinRow[];
  const sensors = db.prepare('SELECT floor_id, sensor_id, x, y FROM floor_sensor_pins ORDER BY sensor_id').all() as SensorPinRow[];
  return floors.map((f) => ({
    id: f.id,
    name: f.name,
    updatedAt: f.updated_at,
    pins: pins.filter((p) => p.floor_id === f.id).map(({ room, x, y }) => ({ room, x, y })),
    /** The alarm's doors and windows placed on it, by Alarm.com sensor id. */
    sensors: sensors.filter((p) => p.floor_id === f.id).map(({ sensor_id, x, y }) => ({ sensorId: sensor_id, x, y })),
  }));
}

const floorId = (req: Request): number | null => {
  const id = Number(req.params['id']);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const exists = (id: number) => getDb().prepare('SELECT 1 FROM floor_maps WHERE id = ?').get(id) !== undefined;

export const floorsRouter = Router();

// GET /api/floors: the floors in order, with where each room is; pictures come separately.
floorsRouter.get('/', (_req: Request, res: Response) => {
  res.json(floorsWithPins());
});

// GET /api/floors/sketch: whether Make a clean plan can be offered (Claude is set up).
floorsRouter.get('/sketch', (_req: Request, res: Response) => { res.json({ available: canMakePlan() }); });

// POST /api/floors/sketch { photo: { data: base64, type } }: the floor in the picture, as rooms in boxes, to draw.
// Nothing is saved: the phone draws the plan, and saves it as the floor's picture only if it's used.
floorsRouter.post('/sketch', requireAdmin, async (req: Request, res: Response) => {
  try {
    const photo = checkSketch((req.body as { photo?: unknown })?.photo);
    res.json(await readSketch(photo, roomsOfDevices(), `user:${req.user?.sub ?? '?'}`));
  } catch (err) {
    if (!(err instanceof SketchError)) throw err;
    const status = err.reason === 'no_claude' ? 409 : err.reason === 'too_many' || err.reason === 'over_limit' ? 429 : err.reason === 'failed' ? 502 : 400;
    const message = {
      no_claude: 'Making a clean plan needs the HomeHub plan or your own Claude key: Settings → AI for Chat and voice.',
      over_limit: 'This month’s Claude limit is reached. Try again next month, or keep the picture as it is.',
      too_many: 'That’s a lot of plans this hour. Try again later.',
      not_plan: 'Claude couldn’t find rooms in this picture. A sketch with each room drawn and named works best.',
      bad_photo: err.message,
      failed: `The plan couldn’t be made: ${err.message} Try again.`,
    }[err.reason];
    res.status(status).json({ error: message, code: err.reason.toUpperCase() });
  }
});

// GET /api/floors/:id/image
floorsRouter.get('/:id/image', (req: Request, res: Response) => {
  const id = floorId(req);
  const row = id === null ? undefined : getDb().prepare('SELECT image, mime, updated_at FROM floor_maps WHERE id = ?').get(id) as
    { image: Buffer; mime: string; updated_at: string } | undefined;
  if (!row) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  const tag = `"${row.updated_at}"`;
  res.setHeader('ETag', tag);
  res.setHeader('Cache-Control', 'private, no-cache');
  if (req.headers['if-none-match'] === tag) return res.status(304).end();
  res.setHeader('Content-Type', row.mime);
  res.send(row.image);
});

// POST /api/floors  multipart: image, name
floorsRouter.post('/', requireAdmin, takeImage, (req: Request, res: Response) => {
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: `Give the floor a name (${MAX_NAME} characters at most).`, code: 'VALIDATION_ERROR' });
  const file = req.file!;
  const db = getDb();
  const next = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM floor_maps').get() as { p: number }).p;
  const id = Number(db.prepare('INSERT INTO floor_maps (name, position, image, mime) VALUES (?, ?, ?, ?)')
    .run(name, next, file.buffer, imageType(file.buffer)).lastInsertRowid);
  res.status(201).json(floorsWithPins().find((f) => f.id === id));
});

// PUT /api/floors/:id  { name }
floorsRouter.put('/:id', requireAdmin, (req: Request, res: Response) => {
  const id = floorId(req);
  if (id === null || !exists(id)) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: `Give the floor a name (${MAX_NAME} characters at most).`, code: 'VALIDATION_ERROR' });
  getDb().prepare('UPDATE floor_maps SET name = ? WHERE id = ?').run(name, id);
  res.json(floorsWithPins().find((f) => f.id === id));
});

// PUT /api/floors/:id/image  multipart: image. The rooms stay where they were placed.
floorsRouter.put('/:id/image', requireAdmin, takeImage, (req: Request, res: Response) => {
  const id = floorId(req);
  if (id === null || !exists(id)) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  const file = req.file!;
  getDb().prepare("UPDATE floor_maps SET image = ?, mime = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
    .run(file.buffer, imageType(file.buffer), id);
  res.json(floorsWithPins().find((f) => f.id === id));
});

// PUT /api/floors/:id/pins  { pins: [{ room, x, y }] }: replaces where the floor's rooms are.
floorsRouter.put('/:id/pins', requireAdmin, (req: Request, res: Response) => {
  const id = floorId(req);
  if (id === null || !exists(id)) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  const pins = req.body?.pins;
  if (!Array.isArray(pins) || pins.length > MAX_PINS) {
    return res.status(400).json({ error: 'pins: a list of { room, x, y }', code: 'VALIDATION_ERROR' });
  }
  const seen = new Set<string>();
  const clean: { room: string; x: number; y: number }[] = [];
  for (const p of pins) {
    const room = typeof p?.room === 'string' ? p.room.trim() : '';
    const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
    if (!room || room.length > 100 || !ok(p.x) || !ok(p.y)) {
      return res.status(400).json({ error: 'Each pin needs a room and x and y from 0 to 1.', code: 'VALIDATION_ERROR' });
    }
    if (seen.has(room)) return res.status(400).json({ error: `${room} is placed twice.`, code: 'VALIDATION_ERROR' });
    seen.add(room);
    clean.push({ room, x: p.x, y: p.y });
  }
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM floor_pins WHERE floor_id = ?').run(id);
    const add = db.prepare('INSERT INTO floor_pins (floor_id, room, x, y) VALUES (?, ?, ?, ?)');
    for (const p of clean) add.run(id, p.room, p.x, p.y);
  })();
  res.json(floorsWithPins().find((f) => f.id === id));
});

// PUT /api/floors/:id/sensors  { sensors: [{ sensorId, x, y }] }: replaces where the alarm's doors and windows are on it.
// A sensor is on one floor at most: placing it here takes it off any other.
floorsRouter.put('/:id/sensors', requireAdmin, (req: Request, res: Response) => {
  const id = floorId(req);
  if (id === null || !exists(id)) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  const list = req.body?.sensors;
  if (!Array.isArray(list) || list.length > MAX_PINS) {
    return res.status(400).json({ error: 'sensors: a list of { sensorId, x, y }', code: 'VALIDATION_ERROR' });
  }
  const seen = new Set<string>();
  const clean: { sensorId: string; x: number; y: number }[] = [];
  const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  for (const p of list) {
    const sensorId = typeof p?.sensorId === 'string' ? p.sensorId.trim() : '';
    if (!sensorId || sensorId.length > 100 || !ok(p.x) || !ok(p.y)) {
      return res.status(400).json({ error: 'Each one needs a sensorId and x and y from 0 to 1.', code: 'VALIDATION_ERROR' });
    }
    if (seen.has(sensorId)) return res.status(400).json({ error: 'A sensor is placed twice.', code: 'VALIDATION_ERROR' });
    seen.add(sensorId);
    clean.push({ sensorId, x: p.x, y: p.y });
  }
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM floor_sensor_pins WHERE floor_id = ?').run(id);
    const off = db.prepare('DELETE FROM floor_sensor_pins WHERE sensor_id = ?');
    const add = db.prepare('INSERT INTO floor_sensor_pins (floor_id, sensor_id, x, y) VALUES (?, ?, ?, ?)');
    for (const p of clean) { off.run(p.sensorId); add.run(id, p.sensorId, p.x, p.y); }
  })();
  res.json(floorsWithPins().find((f) => f.id === id));
});

// DELETE /api/floors/:id
floorsRouter.delete('/:id', requireAdmin, (req: Request, res: Response) => {
  const id = floorId(req);
  if (id === null || !exists(id)) return res.status(404).json({ error: 'No such floor', code: 'NOT_FOUND' });
  getDb().prepare('DELETE FROM floor_maps WHERE id = ?').run(id);
  res.status(204).end();
});
