import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import { getDriver } from '../drivers/registry';
import { emitDeviceState } from '../socket';
import { getCachedState, noteState } from '../kasa/device.cache';
import { logger } from '../logger';
import { withActivity } from '../activity/activity';
import { requireAdmin } from '../middleware/auth';
import { RANDOM_PLAY, moodOf, configWithPlay, isPlayChoice, playChoiceOf, sceneVolumeOf } from '../drivers/SonosDriver';
import { armForScene, isSceneAlarm, sceneAlarmOf } from '../alarmcom/scene-alarm';
import { MAX_STAY_ON_MINUTES, notifyScheduler } from './schedules';
import { deleteScene, deletedScenes, restoreScene } from '../activity/deleted-scenes';
import { setSceneTimer, endKeptOff } from '../devices/power';
import { personalScenesOf } from '../nlp/personal-scenes';

export const scenesRouter = Router();

interface SceneRow     { id: number; name: string; icon: string | null; created_at: string; voice_may_pause?: number; nicknames?: string | null; alarm?: string | null }
interface ActionRow    { id: number; scene_id: number; device_id: number; state: number; play?: string | null; volume?: number | null; off_after?: number | null }
interface DeviceRow    { id: number; alias: string; ip: string; driver_type: string; driver_config: string | null }

function withActions(scene: SceneRow) {
  const db      = getDb();
  const actions = db.prepare(`
    SELECT sa.id, sa.scene_id, sa.device_id, sa.state, sa.play, sa.volume, sa.off_after, d.alias, d.driver_type
    FROM scene_actions sa JOIN devices d ON d.id = sa.device_id
    WHERE sa.scene_id = ?
  `).all(scene.id) as (ActionRow & { alias: string; driver_type: string })[];
  const { voice_may_pause, alarm, ...rest } = scene;
  return {
    ...rest,
    // Arms the alarm when run: 'stay' however it's run, 'away' only when tapped in the app. Null: leaves it.
    alarm: sceneAlarmOf(alarm),
    // Whether voice and Chat may pause this scene's cameras. Only an admin can change it.
    voiceMayPause: voice_may_pause === 1,
    actions: actions.map((a) => {
      const sonosOn = a.driver_type === 'sonos' && a.state === 1;
      const play = sonosOn ? playChoiceOf(a.play) : null;
      const volume = sonosOn ? sceneVolumeOf(a.volume) : null;
      const offAfter = a.state === 1 ? offAfterOf(a.off_after) : null;
      return { id: a.id, deviceId: a.device_id, alias: a.alias, state: a.state === 1, camera: a.driver_type === 'wyze', ...(play ? { play } : {}), ...(volume !== null ? { volume } : {}), ...(offAfter !== null ? { offAfter } : {}) };
    }),
  };
}

/**
 * A scene action's Sonos favorite, as JSON for its play column: only on a Play (on) action. Undefined
 * when it's not a valid choice. "Something random" also draws on the Spotify saved albums and
 * playlists of whoever saves the scene (`savedBy`), never a person the request names.
 */
function actionPlay(a: { state: boolean; play?: unknown }, savedBy?: number): string | null | undefined {
  if (a.play === undefined || a.play === null || !a.state) return null;
  if (!isPlayChoice(a.play)) return undefined;
  const random = a.play.id === RANDOM_PLAY || moodOf(a.play.id) !== null;
  return JSON.stringify({ id: a.play.id, title: a.play.title.trim(), ...(random && savedBy ? { from: savedBy } : {}) });
}
const PLAY_ERROR = 'A Sonos action’s play must be a favorite or Sonos playlist from the list ({ id, title }), or left out';
/** A Sonos Play action's volume: only on a Play (on) action. Undefined when it isn't 0–100. */
function actionVolume(a: { state: boolean; volume?: unknown }): number | null | undefined {
  if (a.volume === undefined || a.volume === null || !a.state) return null;
  return sceneVolumeOf(a.volume) ?? undefined;
}
const VOLUME_ERROR = 'A Sonos action’s volume must be a whole number from 0 to 100, or left out';
/** "Turn off after": minutes, 1 to a day, on an On action. */
const offAfterOf = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_STAY_ON_MINUTES ? v : null);
/** An action's "Turn off after" for its column: only on an On action. Undefined when it isn't valid. */
function actionOffAfter(a: { state: boolean; offAfter?: unknown }): number | null | undefined {
  if (a.offAfter === undefined || a.offAfter === null || !a.state) return null;
  return offAfterOf(a.offAfter) ?? undefined;
}
const OFF_AFTER_ERROR = 'An action’s offAfter must be whole minutes from 1 to 1440, or left out';
const ALARM_ERROR = '`alarm` must be "stay", "away" or null';

// GET /api/scenes
scenesRouter.get('/', (_req, res) => {
  const db = getDb();
  const scenes = db.prepare('SELECT * FROM scenes ORDER BY name').all() as SceneRow[];
  // Someone's own version of a house scene ("Brenden good night"): the wall display leaves these out.
  const personal = new Set((db.prepare('SELECT personal_scenes FROM users WHERE personal_scenes IS NOT NULL').all() as { personal_scenes: string }[])
    .flatMap((u) => personalScenesOf(u.personal_scenes).map((p) => p.runSceneId)));
  res.json(scenes.map((s) => ({ ...withActions(s), personal: personal.has(s.id) })));
});

// POST /api/scenes
scenesRouter.post('/', requireAdmin, (req: Request, res: Response) => {
  const { name, icon, voiceMayPause, alarm } = req.body as {
    name: string;
    icon?: string;
    actions?: { deviceId: number; state: boolean; play?: unknown; volume?: unknown }[];
    voiceMayPause?: unknown;
    alarm?: unknown;
  };
  const actions = req.body?.actions ?? [];
  if (alarm !== undefined && alarm !== null && !isSceneAlarm(alarm)) return res.status(400).json({ error: ALARM_ERROR, code: 'VALIDATION_ERROR' });
  // A scene switches at least one device, or arms the alarm.
  if (!name?.trim() || !Array.isArray(actions) || (!actions.length && !isSceneAlarm(alarm))) {
    return res.status(400).json({ error: 'name and actions are required', code: 'VALIDATION_ERROR' });
  }
  if (actions.some((a) => actionPlay(a) === undefined)) return res.status(400).json({ error: PLAY_ERROR, code: 'VALIDATION_ERROR' });
  if (actions.some((a) => actionVolume(a) === undefined)) return res.status(400).json({ error: VOLUME_ERROR, code: 'VALIDATION_ERROR' });
  if (actions.some((a) => actionOffAfter(a) === undefined)) return res.status(400).json({ error: OFF_AFTER_ERROR, code: 'VALIDATION_ERROR' });
  if (voiceMayPause !== undefined && typeof voiceMayPause !== 'boolean') {
    return res.status(400).json({ error: '`voiceMayPause` must be true or false', code: 'VALIDATION_ERROR' });
  }

  const db = getDb();
  try {
    const result = db.prepare('INSERT INTO scenes (name, icon, voice_may_pause, alarm) VALUES (?, ?, ?, ?)')
      .run(name.trim(), icon ?? null, voiceMayPause ? 1 : 0, sceneAlarmOf(alarm));
    const sceneId = result.lastInsertRowid;
    const insert  = db.prepare('INSERT INTO scene_actions (scene_id, device_id, state, play, volume, off_after) VALUES (?, ?, ?, ?, ?, ?)');
    for (const a of actions) insert.run(sceneId, a.deviceId, a.state ? 1 : 0, actionPlay(a, req.user?.sub) ?? null, actionVolume(a) ?? null, actionOffAfter(a) ?? null);
    if (isSceneAlarm(alarm)) logger.info({ sceneId, alarm, by: req.user?.name }, 'Scene arms the alarm');
    const created = db.prepare('SELECT * FROM scenes WHERE id = ?').get(sceneId) as SceneRow;
    res.status(201).json(withActions(created));
  } catch (err: any) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Scene name already exists', code: 'CONFLICT' });
    }
    throw err;
  }
});

// PATCH /api/scenes/:id  { name?, icon?, actions?, voiceMayPause?, alarm? }
// Edits a scene in place: its id, and the nicknames HomeHub has learned for it, stay.
scenesRouter.patch('/:id', requireAdmin, (req: Request, res: Response) => {
  const { name, icon, actions, voiceMayPause, alarm } = req.body as {
    name?: unknown; icon?: unknown; actions?: unknown; voiceMayPause?: unknown; alarm?: unknown;
  };
  if (name === undefined && icon === undefined && actions === undefined && voiceMayPause === undefined && alarm === undefined) {
    return res.status(400).json({ error: 'Nothing to change', code: 'VALIDATION_ERROR' });
  }
  if (alarm !== undefined && alarm !== null && !isSceneAlarm(alarm)) {
    return res.status(400).json({ error: ALARM_ERROR, code: 'VALIDATION_ERROR' });
  }
  if (voiceMayPause !== undefined && typeof voiceMayPause !== 'boolean') {
    return res.status(400).json({ error: '`voiceMayPause` must be true or false', code: 'VALIDATION_ERROR' });
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return res.status(400).json({ error: 'A scene needs a name', code: 'VALIDATION_ERROR' });
  }
  if (icon !== undefined && icon !== null && (typeof icon !== 'string' || icon.length > 16)) {
    return res.status(400).json({ error: '`icon` must be a short text', code: 'VALIDATION_ERROR' });
  }
  const db = getDb();
  let list: { deviceId: number; state: boolean; play?: unknown; volume?: unknown; offAfter?: unknown }[] | undefined;
  if (actions !== undefined) {
    const ok = Array.isArray(actions) && actions.every((a) =>
      a && Number.isInteger(a.deviceId) && typeof a.state === 'boolean');
    if (!ok) return res.status(400).json({ error: 'A scene needs at least one device', code: 'VALIDATION_ERROR' });
    list = [...new Map((actions as { deviceId: number; state: boolean; play?: unknown; volume?: unknown; offAfter?: unknown }[]).map((a) => [a.deviceId, a])).values()];
    if (list.some((a) => actionPlay(a) === undefined)) return res.status(400).json({ error: PLAY_ERROR, code: 'VALIDATION_ERROR' });
    if (list.some((a) => actionVolume(a) === undefined)) return res.status(400).json({ error: VOLUME_ERROR, code: 'VALIDATION_ERROR' });
    if (list.some((a) => actionOffAfter(a) === undefined)) return res.status(400).json({ error: OFF_AFTER_ERROR, code: 'VALIDATION_ERROR' });
    const known = db.prepare('SELECT id FROM devices WHERE id = ?');
    if (list.some((a) => !known.get(a.deviceId))) {
      return res.status(400).json({ error: 'A device in this scene no longer exists', code: 'VALIDATION_ERROR' });
    }
  }

  const scene = db.prepare('SELECT * FROM scenes WHERE id = ?').get(req.params.id) as SceneRow | undefined;
  if (!scene) return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });
  // A scene switches at least one device, or arms the alarm.
  const arms = alarm !== undefined ? isSceneAlarm(alarm) : isSceneAlarm(scene.alarm);
  const deviceCount = list ? list.length
    : (db.prepare('SELECT COUNT(*) AS n FROM scene_actions WHERE scene_id = ?').get(scene.id) as { n: number }).n;
  if (!deviceCount && !arms) return res.status(400).json({ error: 'A scene needs at least one device', code: 'VALIDATION_ERROR' });

  try {
    db.transaction(() => {
      if (name !== undefined) db.prepare('UPDATE scenes SET name = ? WHERE id = ?').run((name as string).trim(), scene.id);
      if (icon !== undefined) db.prepare('UPDATE scenes SET icon = ? WHERE id = ?').run(icon, scene.id);
      if (list) {
        db.prepare('DELETE FROM scene_actions WHERE scene_id = ?').run(scene.id);
        const insert = db.prepare('INSERT INTO scene_actions (scene_id, device_id, state, play, volume, off_after) VALUES (?, ?, ?, ?, ?, ?)');
        for (const a of list) insert.run(scene.id, a.deviceId, a.state ? 1 : 0, actionPlay(a, req.user?.sub) ?? null, actionVolume(a) ?? null, actionOffAfter(a) ?? null);
      }
      if (voiceMayPause !== undefined) db.prepare('UPDATE scenes SET voice_may_pause = ? WHERE id = ?').run(voiceMayPause ? 1 : 0, scene.id);
      if (alarm !== undefined) db.prepare('UPDATE scenes SET alarm = ? WHERE id = ?').run(sceneAlarmOf(alarm), scene.id);
      // A scene that no longer pauses a camera has nothing for voice to pause. Clearing it means
      // adding a camera pause later asks again, instead of quietly allowing voice to pause it.
      const pauses = db.prepare(`SELECT 1 FROM scene_actions sa JOIN devices d ON d.id = sa.device_id
        WHERE sa.scene_id = ? AND sa.state = 0 AND d.driver_type = 'wyze'`).get(scene.id);
      if (!pauses) db.prepare('UPDATE scenes SET voice_may_pause = 0 WHERE id = ?').run(scene.id);
    })();
  } catch (err: any) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Another scene already has that name', code: 'CONFLICT' });
    }
    throw err;
  }

  const updated = db.prepare('SELECT * FROM scenes WHERE id = ?').get(scene.id) as SceneRow;
  if (voiceMayPause !== undefined && (updated.voice_may_pause === 1) !== (scene.voice_may_pause === 1)) {
    logger.info({ sceneId: scene.id, voiceMayPause: updated.voice_may_pause === 1, by: req.user?.name }, 'Scene voice pause changed');
  }
  if (alarm !== undefined && sceneAlarmOf(updated.alarm) !== sceneAlarmOf(scene.alarm)) {
    logger.info({ sceneId: scene.id, alarm: sceneAlarmOf(updated.alarm), by: req.user?.name }, 'Scene alarm changed');
  }
  if (name !== undefined || icon !== undefined || list) {
    logger.info({ sceneId: scene.id, name: updated.name, devices: list?.length, by: req.user?.name }, 'Scene edited');
  }
  res.json(withActions(updated));
});

// DELETE /api/scenes/:id: kept for 30 days to bring back (activity/deleted-scenes.ts), with its schedules and gestures.
scenesRouter.delete('/:id', requireAdmin, (req: Request, res: Response) => {
  const deleted = deleteScene(Number(req.params.id), req.user?.name ?? null);
  if (!deleted) return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });
  logger.info({ sceneId: deleted.sceneId, name: deleted.name, userId: req.user?.sub }, 'Scene deleted');
  // Its schedules went with it.
  if (deleted.schedules) notifyScheduler();
  res.json(deleted);
});

// GET /api/scenes/deleted: scenes deleted in the last 30 days, newest first, for Activity.
scenesRouter.get('/deleted', (_req: Request, res: Response) => {
  res.json(deletedScenes());
});

// POST /api/scenes/deleted/:id/restore: brings a deleted scene back as it was.
scenesRouter.post('/deleted/:id/restore', requireAdmin, (req: Request, res: Response) => {
  const r = restoreScene(Number(req.params.id));
  if (!r.ok && r.reason === 'not-found') return res.status(404).json({ error: 'That deleted scene is no longer kept', code: 'NOT_FOUND' });
  if (!r.ok) return res.status(409).json({ error: `There’s already a scene called “${r.name}”. Rename that one first.`, code: 'CONFLICT' });
  logger.info({ sceneId: r.sceneId, name: r.name, missingDevices: r.missingDevices, userId: req.user?.sub }, 'Scene brought back');
  notifyScheduler();
  const scene = getDb().prepare('SELECT * FROM scenes WHERE id = ?').get(r.sceneId) as SceneRow;
  res.json({ ...withActions(scene), missingDevices: r.missingDevices });
});

// POST /api/scenes/:id/run
scenesRouter.post('/:id/run', async (req: Request, res: Response) => {
  const db     = getDb();
  const scene  = db.prepare('SELECT * FROM scenes WHERE id = ?').get(req.params.id) as SceneRow | undefined;
  if (!scene) return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });

  const actions = db.prepare(`
    SELECT sa.state, sa.play, sa.volume, sa.off_after, d.id, d.ip, d.alias, d.driver_type, d.driver_config
    FROM scene_actions sa JOIN devices d ON d.id = sa.device_id
    WHERE sa.scene_id = ?
  `).all(scene.id) as (ActionRow & DeviceRow & { alias: string })[];

  // Tapped in the app by a person: never the AI assistant server, which may not arm the alarm.
  const assistant = !!req.headers['x-homehub-client'];
  const tapped = !assistant && !!req.user;
  const armIt = () => armForScene(scene.name, sceneAlarmOf(scene.alarm), { tapped, userName: req.user?.name ?? null });
  const arming = assistant ? withActivity({ source: 'assistant' }, armIt) : armIt();
  const results = await Promise.allSettled(
    actions.map(async (a) => {
      // A Sonos Play action may start its chosen favorite.
      const sonosOn = a.driver_type === 'sonos' && a.state === 1;
      const configJson = configWithPlay(a.driver_config, sonosOn ? playChoiceOf(a.play) : null, sonosOn ? sceneVolumeOf(a.volume) : null);
      const config = configJson ? JSON.parse(configJson) : undefined;
      await getDriver(a.driver_type ?? 'kasa').setPower(a.ip, a.state === 1, config);
      withActivity({ source: 'scene', detail: scene.name }, () => noteState(a.id, a.state === 1));
      // Turned on: a "kept off" (turn off the kitchen lights for 30 minutes) is over.
      if (a.state === 1) endKeptOff(a.id);
      const offAfter = a.state === 1 ? offAfterOf(a.off_after) : null;
      if (offAfter) setSceneTimer(a, offAfter, scene.name);
      emitDeviceState(a.id, a.alias, a.state === 1, getCachedState(a.id)?.wattage ?? null);
      return { alias: a.alias, state: a.state === 1 };
    })
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<any>).value);
  const failed    = results.filter((r) => r.status === 'rejected').length;

  const alarmResult = await arming;
  logger.info({ scene: scene.name, succeeded: succeeded.length, failed, alarm: alarmResult?.armed }, 'Scene run');
  res.json({ scene: scene.name, actions: succeeded, failed, ...(alarmResult ? { alarm: alarmResult } : {}) });
});
