import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import { isProtectedDevice, type PowerDevice } from '../devices/power';
import { logger } from '../logger';
import { getDriver } from '../drivers/registry';
import { isMotionShelly } from '../drivers/ShellyDriver';
import { followMotionSensor,
  MAX_RULE_LIGHTS, SensorLoginError, SensorResponseError, connectSensor, createMotionRule, handleMotion, motionStatus,
  ruleLights, ruleStatus, setRuleLights, type RuleWithDevice,
} from '../sensors/motion';
import { MAX_LUX, MAX_SUN_OFFSET_MINUTES, TURN_ON_WHEN, isTime, sunTimes, type TurnOnWhen } from '../sensors/motion-when';
import { getHomeSettings } from '../home/home-settings';
import { addedCameras as ringCameras } from '../ring/ring';

const MAX_MINUTES = 24 * 60;

// Devices have their own id, so the rule's comes last and wins.
const RULE_SELECT = `
  SELECT d.*, r.* FROM motion_rules r JOIN devices d ON d.id = r.device_id
`;

function toPublic(rule: RuleWithDevice) {
  const now = Date.now();
  const lights = ruleLights(rule.id).map((light) => ({ light, status: motionStatus(light, now) }));
  return {
    id:              rule.id,
    name:            rule.name,
    // The first light, for older apps.
    deviceId:        rule.device_id,
    deviceAlias:     rule.alias,
    lights:          lights.map(({ light, status }) => ({ deviceId: light.device_id, alias: light.alias, status })),
    offAfterMinutes: rule.off_after_minutes,
    turnOnWithMotion: rule.turn_on_with_motion === 1,
    sensorIp:        rule.sensor_ip,
    sensorUsername:  rule.sensor_username,
    hasSensorPassword: !!rule.sensor_password,
    // A Ring camera that also reports motion for this rule.
    ringCameraId:    rule.ring_camera_id ?? null,
    ringCameraName:  rule.ring_camera_id == null ? null : (ringCameras().find((c) => c.id === rule.ring_camera_id)?.name ?? null),
    occupied:        rule.occupied === 1,
    lastMotionAt:    rule.last_motion_at,
    // The rule's own status, from its lights': see ruleStatus.
    status:          ruleStatus(lights.map((l) => l.status)),
    turnOnWhen:      rule.turn_on_when,
    darkBelowLux:    rule.dark_below_lux,
    sunOffsetMinutes: rule.sun_offset_minutes,
    hoursFrom:       rule.hours_from,
    hoursTo:         rule.hours_to,
    lastLux:         rule.last_lux,
    lastLuxAt:       rule.last_lux_at,
    // Why the last motion didn't turn the light on, if it didn't.
    skipped:         rule.skipped_at ? { at: rule.skipped_at, reason: rule.skipped_reason } : null,
    // Today's dark window, so "between sunset and sunrise" shows its times.
    sunToday:        sunWindow(rule.sun_offset_minutes),
  };
}

function sunWindow(offset: number): { darkFrom: string; darkUntil: string; located: boolean } | null {
  const sun = sunTimes(new Date(), offset);
  return sun ? { darkFrom: sun.darkFrom.toISOString(), darkUntil: sun.darkUntil.toISOString(), located: getHomeSettings().located } : null;
}

/** Validates the "when" fields of a PATCH. Returns an error message, or null. */
function whenError(body: Record<string, unknown>, rule: RuleWithDevice): string | null {
  const { turnOnWhen, darkBelowLux, sunOffsetMinutes, hoursFrom, hoursTo } = body;
  if (turnOnWhen !== undefined && !TURN_ON_WHEN.includes(turnOnWhen as TurnOnWhen)) {
    return `turnOnWhen must be one of: ${TURN_ON_WHEN.join(', ')}`;
  }
  if (turnOnWhen === 'dark' && !rule.sensor_ip) return 'Connect the sensor first: its light reading tells HomeHub when the room is dark.';
  if (darkBelowLux !== undefined && !(Number.isInteger(darkBelowLux) && (darkBelowLux as number) >= 1 && (darkBelowLux as number) <= MAX_LUX)) {
    return `Use 1 to ${MAX_LUX} lux`;
  }
  if (sunOffsetMinutes !== undefined && !(Number.isInteger(sunOffsetMinutes) && (sunOffsetMinutes as number) >= 0 && (sunOffsetMinutes as number) <= MAX_SUN_OFFSET_MINUTES)) {
    return `Use 0 to ${MAX_SUN_OFFSET_MINUTES} minutes`;
  }
  if ((hoursFrom !== undefined && !isTime(hoursFrom)) || (hoursTo !== undefined && !isTime(hoursTo))) return 'Use times like 17:00';
  if ((hoursFrom ?? rule.hours_from) === (hoursTo ?? rule.hours_to)) return 'The start and end times must differ';
  return null;
}

const readRule = (id: unknown) =>
  getDb().prepare(`${RULE_SELECT} WHERE r.id = ?`).get(id) as RuleWithDevice | undefined;

/**
 * The lights a POST or PATCH asks for: `deviceIds`, or one `deviceId` from older apps.
 * Undefined when neither was sent; otherwise the ids, or an error to send.
 */
function chosenLights(body: { deviceId?: unknown; deviceIds?: unknown }):
  undefined | { ids: number[] } | { status: number; error: string; code: string } {
  const raw = body.deviceIds !== undefined ? body.deviceIds : body.deviceId !== undefined ? [body.deviceId] : undefined;
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every((id) => Number.isInteger(id))) {
    return { status: 400, error: 'Choose at least one light', code: 'VALIDATION_ERROR' };
  }
  const ids = [...new Set(raw as number[])];
  if (ids.length > MAX_RULE_LIGHTS) return { status: 400, error: `Choose up to ${MAX_RULE_LIGHTS} lights`, code: 'VALIDATION_ERROR' };
  for (const id of ids) {
    const device = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(id) as PowerDevice | undefined;
    if (!device) return { status: 404, error: 'Device not found', code: 'DEVICE_NOT_FOUND' };
    if (isProtectedDevice(device)) return { status: 400, error: `${device.alias} is protected`, code: 'DEVICE_PROTECTED' };
  }
  return { ids };
}

const validMinutes = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_MINUTES;

/** Sensors can't log in, so the token in the URL proves who's calling. */
export const motionEventsRouter = Router();

motionEventsRouter.get('/:token/:event', async (req: Request, res: Response) => {
  const { token, event } = req.params;
  if (event !== 'on' && event !== 'off') return res.status(404).end();
  if (!getDb().prepare('SELECT 1 FROM motion_rules WHERE token = ?').get(String(token))) return res.status(404).end();
  // Called from a new address: the router gave the sensor one (sensors/motion.ts).
  try { followMotionSensor(String(token), req.socket.remoteAddress); } catch (err) { logger.warn({ err }, 'Couldn’t follow a motion sensor to a new address'); }
  // Records the event at once. Answering before the light is switched lets the
  // sensor, which may be asked for its light reading next, finish its request first.
  const work = handleMotion(String(token), event === 'on');
  res.status(204).end();
  await work.catch((err) => logger.warn({ err }, 'Motion event failed'));
});

export const motionRouter = Router();

// GET /api/motion
motionRouter.get('/', (_req: Request, res: Response) => {
  const rules = getDb().prepare(`${RULE_SELECT} ORDER BY r.name`).all() as RuleWithDevice[];
  res.json(rules.map(toPublic));
});

// POST /api/motion
motionRouter.post('/', (req: Request, res: Response) => {
  const { name, offAfterMinutes, turnOnWithMotion } = req.body as {
    name?: unknown; offAfterMinutes?: unknown; turnOnWithMotion?: unknown;
  };
  if (typeof name !== 'string' || !name.trim() || !validMinutes(offAfterMinutes)) {
    return res.status(400).json({ error: 'A name and 1 to 1440 minutes are required', code: 'VALIDATION_ERROR' });
  }

  const lights = chosenLights(req.body) ?? { status: 400, error: 'Choose at least one light', code: 'VALIDATION_ERROR' };
  if (!('ids' in lights)) return res.status(lights.status).json({ error: lights.error, code: lights.code });

  try {
    const rule = createMotionRule(name.trim(), lights.ids, offAfterMinutes, turnOnWithMotion === true);
    res.status(201).json(toPublic(readRule(rule.id)!));
  } catch (err: any) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That name is already used', code: 'CONFLICT' });
    }
    throw err;
  }
});

// PATCH /api/motion/:id — changes only the fields sent
motionRouter.patch('/:id', (req: Request, res: Response) => {
  const { name, offAfterMinutes, turnOnWithMotion } = req.body as {
    name?: unknown; offAfterMinutes?: unknown; turnOnWithMotion?: unknown;
  };
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return res.status(400).json({ error: 'A name is required', code: 'VALIDATION_ERROR' });
  }
  if (offAfterMinutes !== undefined && !validMinutes(offAfterMinutes)) {
    return res.status(400).json({ error: 'Use 1 to 1440 minutes', code: 'VALIDATION_ERROR' });
  }
  if (turnOnWithMotion !== undefined && typeof turnOnWithMotion !== 'boolean') {
    return res.status(400).json({ error: 'turnOnWithMotion must be true or false', code: 'VALIDATION_ERROR' });
  }
  const { ringCameraId } = req.body as { ringCameraId?: unknown };
  if (ringCameraId !== undefined && ringCameraId !== null && !ringCameras().some((c) => c.id === ringCameraId)) {
    return res.status(400).json({ error: 'Add that Ring camera on the Cameras page first', code: 'VALIDATION_ERROR' });
  }

  const db = getDb();
  const lights = chosenLights(req.body);
  if (lights && !('ids' in lights)) return res.status(lights.status).json({ error: lights.error, code: lights.code });

  const rule = readRule(req.params.id);
  if (!rule) return res.status(404).json({ error: 'Rule not found', code: 'NOT_FOUND' });

  const body = req.body as Record<string, unknown>;
  const invalid = whenError(body, rule);
  if (invalid) return res.status(400).json({ error: invalid, code: 'VALIDATION_ERROR' });

  try {
    db.transaction(() => {
      db.prepare(`
        UPDATE motion_rules
           SET name = ?, off_after_minutes = ?, turn_on_with_motion = ?,
               turn_on_when = ?, dark_below_lux = ?, sun_offset_minutes = ?, hours_from = ?, hours_to = ?,
               ring_camera_id = ?
         WHERE id = ?
      `).run(
        name === undefined ? rule.name : (name as string).trim(),
        offAfterMinutes ?? rule.off_after_minutes,
        turnOnWithMotion === undefined ? rule.turn_on_with_motion : (turnOnWithMotion ? 1 : 0),
        body.turnOnWhen ?? rule.turn_on_when,
        body.darkBelowLux ?? rule.dark_below_lux,
        body.sunOffsetMinutes ?? rule.sun_offset_minutes,
        body.hoursFrom ?? rule.hours_from,
        body.hoursTo ?? rule.hours_to,
        ringCameraId === undefined ? rule.ring_camera_id : ringCameraId,
        rule.id,
      );
      if (lights) setRuleLights(rule.id, lights.ids);
    })();
  } catch (err: any) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That name is already used', code: 'CONFLICT' });
    }
    throw err;
  }
  // A rule has one sensor. A Ring camera replaces a Shelly Motion: forget its
  // login, and change the rule's token, which the Shelly's own settings still
  // call, so it no longer counts. Ring has no light reading, so "dark" becomes "sun".
  if (typeof ringCameraId === 'number' && rule.ring_camera_id !== ringCameraId) {
    db.prepare(`
      UPDATE motion_rules
         SET sensor_ip = NULL, sensor_mac = NULL, sensor_username = NULL, sensor_password = NULL, token = ?,
             turn_on_when = CASE turn_on_when WHEN 'dark' THEN 'sun' ELSE turn_on_when END
       WHERE id = ?
    `).run(crypto.randomBytes(16).toString('hex'), rule.id);
  }
  res.json(toPublic(readRule(rule.id)!));
});

// DELETE /api/motion/:id
motionRouter.delete('/:id', (req: Request, res: Response) => {
  const result = getDb().prepare('DELETE FROM motion_rules WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Rule not found', code: 'NOT_FOUND' });
  res.status(204).end();
});

// POST /api/motion/discover — Shelly Motion sensors on the network, and which rule each one serves.
// A sensor sleeps between motions, so one may only answer after its button is pressed.
motionRouter.post('/discover', async (_req: Request, res: Response) => {
  try {
    const found = (await getDriver('shelly').discover()).filter((d) => isMotionShelly(d.model));
    const rules = getDb().prepare('SELECT name, sensor_ip FROM motion_rules WHERE sensor_ip IS NOT NULL').all() as { name: string; sensor_ip: string }[];
    res.json(found.map((d) => ({
      ip: d.ip,
      name: d.alias && d.alias !== d.ip ? d.alias : 'Shelly Motion',
      model: d.model,
      needsLogin: d.needsLogin === true,
      usedBy: rules.find((r) => r.sensor_ip.trim() === d.ip)?.name ?? null,
    })));
  } catch (err) {
    logger.error(err, 'Motion sensor search failed');
    res.status(500).json({ error: 'The search didn’t finish. Try again.', code: 'DISCOVERY_FAILED' });
  }
});

// POST /api/motion/:id/connect — configures the sensor and saves its login.
// A blank password reuses the saved one, and the password is never returned.
motionRouter.post('/:id/connect', async (req: Request, res: Response) => {
  const { sensorIp, username = '', password: newPassword = '' } = req.body as {
    sensorIp?: unknown; username?: unknown; password?: unknown;
  };
  if (typeof sensorIp !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(sensorIp)
      || typeof username !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'A sensor IP address is required', code: 'VALIDATION_ERROR' });
  }

  const rule = readRule(req.params.id);
  if (!rule) return res.status(404).json({ error: 'Rule not found', code: 'NOT_FOUND' });

  const password = newPassword || (rule.sensor_password ?? '');
  // A rule has one sensor: a Shelly Motion replaces a Ring camera.
  const saveLogin = () => getDb().prepare(
    'UPDATE motion_rules SET sensor_ip = ?, sensor_mac = NULL, sensor_username = ?, sensor_password = ?, ring_camera_id = NULL WHERE id = ?',
  ).run(sensorIp, username, password, rule.id);

  try {
    await connectSensor(rule, sensorIp, username, password);
    saveLogin();
    res.json({ connected: true });
  } catch (err) {
    if (err instanceof SensorLoginError) {
      return res.status(422).json({ error: err.message, code: 'SENSOR_LOGIN_REJECTED' });
    }
    // The login wasn't refused, so keep it for the next try.
    saveLogin();
    logger.warn({ sensorIp, reason: (err as Error).message }, 'Could not connect motion sensor');
    if (err instanceof SensorResponseError) {
      return res.status(502).json({ error: err.message, code: 'SENSOR_REFUSED' });
    }
    res.status(502).json({
      error: "Couldn't reach the sensor. Press its button to wake it, then try again.",
      code: 'SENSOR_UNREACHABLE',
    });
  }
});
