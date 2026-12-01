import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import { logger } from '../logger';
import { allForSharing, cleanAppName, guessKind, kindOf, setAllShared, shareBlock, sharingOn, unnamed } from '../matter/bridge/shared';

// matter.js loads only when sharing is used.
const bridge = () => import('../matter/bridge/bridge');

/** Settings → Alexa, Google & Apple Home. Admin only, mounted at /api/matter-bridge. */
export const matterBridgeRouter = Router();

const nicknames = (raw: string | null): string[] => {
  try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; }
};

async function view() {
  const status = sharingOn()
    ? (await bridge()).bridgeStatus()
    : { enabled: false, running: false, error: null, pairing: null, apps: [], port: 0 };
  const devices = allForSharing().map((d) => {
    const block = shareBlock(d);
    return {
      id: d.id,
      alias: d.alias,
      shared: !block && d.matter_share === 1,
      kind: kindOf(d),
      guessedKind: guessKind(d.alias, nicknames(d.nicknames)),
      block,
      unnamed: unnamed(d.alias),
      appName: d.matter_name,
    };
  });
  return { ...status, devices };
}

const fail = (res: Response, err: unknown) => {
  logger.warn({ err: String((err as Error)?.message ?? err) }, 'Matter bridge request failed');
  res.status(503).json({ error: String((err as Error)?.message ?? err), code: 'BRIDGE_FAILED' });
};

// GET /api/matter-bridge — whether sharing is on, the code while an app can pair, connected apps, every device
matterBridgeRouter.get('/', async (_req: Request, res: Response) => {
  res.json(await view());
});

// PUT /api/matter-bridge { enabled } — turn sharing on or off
matterBridgeRouter.put('/', async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false', code: 'VALIDATION_ERROR' });
  try {
    await (await bridge()).setBridgeEnabled(req.body.enabled);
    logger.info({ by: req.user?.name, enabled: req.body.enabled }, 'Matter bridge turned ' + (req.body.enabled ? 'on' : 'off'));
    res.json(await view());
  } catch (err) { fail(res, err); }
});

// PUT /api/matter-bridge/devices/:id { shared?, kind?, name? } — share a device or not, show it as a light or a plug,
// and the name the other apps get (null for its own)
matterBridgeRouter.put('/devices/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const row = allForSharing().find((d) => d.id === id);
  if (!row) return res.status(404).json({ error: 'Device not found', code: 'DEVICE_NOT_FOUND' });
  const { shared, kind } = req.body ?? {};
  let name: string | null | undefined;
  try { name = cleanAppName(req.body?.name); } catch (err) {
    return res.status(400).json({ error: (err as Error).message, code: 'VALIDATION_ERROR' });
  }
  if (shared !== undefined && typeof shared !== 'boolean') return res.status(400).json({ error: 'shared must be true or false', code: 'VALIDATION_ERROR' });
  if (kind !== undefined && kind !== 'light' && kind !== 'plug' && kind !== null) return res.status(400).json({ error: "kind must be 'light' or 'plug'", code: 'VALIDATION_ERROR' });
  const block = shareBlock(row);
  if (shared === true && block) return res.status(409).json({ error: `${row.alias} can’t be shared`, code: 'NOT_SHAREABLE', block });
  const db = getDb();
  if (shared !== undefined) db.prepare('UPDATE devices SET matter_share = ? WHERE id = ?').run(shared ? 1 : 0, id);
  if (kind !== undefined) db.prepare('UPDATE devices SET matter_kind = ? WHERE id = ?').run(kind, id);
  if (name !== undefined) db.prepare('UPDATE devices SET matter_name = ? WHERE id = ?').run(name === row.alias ? null : name, id);
  try {
    if (sharingOn()) await (await bridge()).sync();
    res.json(await view());
  } catch (err) { fail(res, err); }
});

// PUT /api/matter-bridge/devices { shared } — share every light and plug that may be shared, or none
matterBridgeRouter.put('/devices', async (req: Request, res: Response) => {
  const shared = req.body?.shared;
  if (typeof shared !== 'boolean') return res.status(400).json({ error: 'shared must be true or false', code: 'VALIDATION_ERROR' });
  const changed = setAllShared(shared);
  logger.info({ by: req.user?.name, shared, changed }, shared ? 'Matter bridge: shared all' : 'Matter bridge: shared none');
  try {
    if (sharingOn()) await (await bridge()).sync();
    res.json(await view());
  } catch (err) { fail(res, err); }
});

// POST /api/matter-bridge/pairing — "Add another app": the code works again for 15 minutes
matterBridgeRouter.post('/pairing', async (_req: Request, res: Response) => {
  if (!sharingOn()) return res.status(409).json({ error: 'Turn on sharing first.', code: 'SHARING_OFF' });
  try {
    await (await bridge()).openPairing();
    res.json(await view());
  } catch (err) { fail(res, err); }
});

// DELETE /api/matter-bridge/apps/:index — disconnect one app
matterBridgeRouter.delete('/apps/:index', async (req: Request, res: Response) => {
  if (!sharingOn()) return res.status(409).json({ error: 'Turn on sharing first.', code: 'SHARING_OFF' });
  try {
    await (await bridge()).removeApp(Number(req.params.index));
    logger.info({ by: req.user?.name, app: req.params.index }, 'Matter bridge app removed');
    res.json(await view());
  } catch (err) { fail(res, err); }
});

// POST /api/matter-bridge/reset — forget every app and make a new code
matterBridgeRouter.post('/reset', async (req: Request, res: Response) => {
  try {
    await (await bridge()).resetBridge();
    logger.info({ by: req.user?.name }, 'Matter bridge reset');
    res.json(await view());
  } catch (err) { fail(res, err); }
});
