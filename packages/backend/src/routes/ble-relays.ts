import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import { emitBody } from '../socket';
import { adoptRelay, API_KEY, forgetStatus, foundRelays, noteInstalled, relayRow, relayRows, relayView, RelaySetupError } from '../body/relays';

/** Bluetooth relays on the Sensors page (body/relays.ts): what the bathroom scale is read through. Admins only. */
export const bleRelaysRouter = Router();

const MAX_NAME = 60;
/** A name or address on the home network, with an optional port: no scheme or path (as for wave sensors). */
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::\d{1,5})?$/;
const bad = (res: Response, error: string) => res.status(400).json({ error, code: 'VALIDATION_ERROR' });

function fields(body: Record<string, unknown>, creating: boolean): { error: string } | { name?: string; host?: string; key?: string } {
  const out: { name?: string; host?: string; key?: string } = {};
  if (body.name !== undefined || creating) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > MAX_NAME) return { error: `A name of up to ${MAX_NAME} characters is required` };
    out.name = name;
  }
  if (body.host !== undefined || creating) {
    const host = typeof body.host === 'string' ? body.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') : '';
    if (!HOST.test(host)) return { error: 'Use the relay’s address, like 192.168.1.50 or homehub-ble-relay-1a2b3c.local' };
    out.host = host;
  }
  // Blank keeps the saved key (it's never sent back to the app).
  if (typeof body.key === 'string' && body.key.trim()) {
    const key = body.key.trim();
    if (!API_KEY.test(key)) return { error: 'The API key is 44 characters ending in =, from the relay’s secrets.yaml (api_key)' };
    out.key = key;
  } else if (body.key !== undefined && typeof body.key !== 'string') return { error: 'key must be text' };
  return out;
}

// GET /api/ble-relays
bleRelaysRouter.get('/', (_req: Request, res: Response) => { res.json(relayRows().map(relayView)); });

// GET /api/ble-relays/found — relays with HomeHub's firmware on the network, not added yet
bleRelaysRouter.get('/found', (_req: Request, res: Response) => { res.json(foundRelays()); });

// POST /api/ble-relays/installed — { device }: the install dialog finished with this board
bleRelaysRouter.post('/installed', (req: Request, res: Response) => {
  if (!noteInstalled(req.body?.device)) return bad(res, 'Not a HomeHub relay’s name');
  res.json({ ok: true });
});

// POST /api/ble-relays/adopt — { mac, name, mine? }: adds a found relay; HomeHub makes its key
bleRelaysRouter.post('/adopt', (req: Request, res: Response) => {
  try {
    res.status(201).json(relayView(adoptRelay(req.body?.mac, req.body?.name, req.body?.mine)));
  } catch (err) {
    if (!(err instanceof RelaySetupError)) throw err;
    res.status(err.code === 'NOT_FOUND' ? 404 : err.code === 'HAS_KEY' || err.code === 'NOT_INSTALLED_HERE' ? 409 : 400).json({ error: err.message, code: err.code });
  }
});

// POST /api/ble-relays — { name, host, key }: a relay with its own firmware and key
bleRelaysRouter.post('/', (req: Request, res: Response) => {
  const f = fields(req.body ?? {}, true);
  if ('error' in f) return bad(res, f.error);
  if (!f.key) return bad(res, 'The relay’s API key is required');
  const { lastInsertRowid } = getDb().prepare('INSERT INTO ble_relays (name, host, api_key) VALUES (?, ?, ?)').run(f.name, f.host, f.key);
  emitBody();
  res.status(201).json(relayView(relayRow(Number(lastInsertRowid))!));
});

// PATCH /api/ble-relays/:id — { name?, host?, key? }
bleRelaysRouter.patch('/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const relay = relayRow(id);
  if (!relay) return res.status(404).json({ error: 'Relay not found', code: 'NOT_FOUND' });
  const f = fields(req.body ?? {}, false);
  if ('error' in f) return bad(res, f.error);
  // A key typed in is the relay's own: nothing to give it.
  getDb().prepare('UPDATE ble_relays SET name = ?, host = ?, api_key = ?, key_set = CASE WHEN ? THEN 1 ELSE key_set END WHERE id = ?')
    .run(f.name ?? relay.name, f.host ?? relay.host, f.key ?? relay.api_key, f.key ? 1 : 0, id);
  if (f.host !== undefined || f.key !== undefined) forgetStatus(id);
  res.json(relayView(relayRow(id)!));
});

// DELETE /api/ble-relays/:id
bleRelaysRouter.delete('/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (getDb().prepare('DELETE FROM ble_relays WHERE id = ?').run(id).changes === 0) {
    return res.status(404).json({ error: 'Relay not found', code: 'NOT_FOUND' });
  }
  forgetStatus(id);
  emitBody();
  res.status(204).end();
});
