import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth';
import { AwayError, awayView, endAway, saveAwaySettings, startAway } from '../home/away';
import { AlarmCommandError, alarmView, disarm } from '../alarmcom/alarmcom';
import { AlarmPinError } from '../alarmcom/alarm-pin';

/** Away mode, mounted at /api/away. Anyone signed in turns it on and off; admins choose what it does. */
export const awayRouter = Router();

const fail = (res: Response, err: unknown) => {
  if (err instanceof AwayError) return res.status(err.status).json({ error: err.message, code: 'AWAY', ...err.extra });
  if (err instanceof AlarmPinError) {
    return res.status(err.status).json({ error: err.message, code: 'ALARM_PIN', ...(err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}) });
  }
  if (err instanceof AlarmCommandError) return res.status(err.status).json({ error: err.message, code: 'ALARM_COMMAND', ...err.extra });
  throw err;
};

// GET /api/away
awayRouter.get('/', (_req: Request, res: Response) => { res.json(awayView()); });

// POST /api/away/start  { until?: ISO date-time, arm?: 'none' | 'away' | 'stay', bypass?: boolean } — also changes
// the day back while away. Arming, as on the Alarm card, is for people in the app: never the AI assistant server.
// 409 { code: 'ALARM_OPEN_SENSORS', open: [...] } when doors or windows are open: nothing started; send again with bypass.
awayRouter.post('/start', async (req: Request, res: Response) => {
  const arm = (req.body ?? {}).arm;
  if (arm !== undefined && arm !== 'none' && req.headers['x-homehub-client']) {
    return res.status(403).json({ error: 'Arming is done by people in the app.', code: 'FORBIDDEN' });
  }
  try { res.json(await startAway(req.body ?? {}, req.user?.name ?? null)); } catch (err) { fail(res, err); }
});

// POST /api/away/end  { pin? } — someone is home. With the alarm PIN, every part of the alarm armed (or arming)
// is disarmed first, as on the Alarm card (people in the app only). If the first can't be (a wrong PIN, Alarm.com
// unreachable), nothing ends. If a later one can't be, Away mode ends anyway (the first disarm says someone is
// home) and `disarmNote` names what's still armed.
awayRouter.post('/end', async (req: Request, res: Response) => {
  const pin = (req.body ?? {}).pin;
  try {
    let disarmNote: string | null = null;
    if (pin !== undefined) {
      if (req.headers['x-homehub-client']) return res.status(403).json({ error: 'Disarming is done by people in the app.', code: 'FORBIDDEN' });
      const armed = alarmView().partitions.filter((x) => x.state.startsWith('armed-') || x.pending?.startsWith('armed-'));
      for (const [i, p] of armed.entries()) {
        try {
          await disarm(String(pin), { partitionId: p.id, userName: req.user?.name ?? null });
        } catch (err) {
          if (i === 0) throw err;
          disarmNote = `${p.name} wasn’t disarmed: ${(err as Error)?.message ?? 'Alarm.com didn’t take it.'}`;
          break;
        }
      }
    }
    const view = await endAway('person');
    res.json(disarmNote ? { ...view, disarmNote } : view);
  } catch (err) { fail(res, err); }
});

// PUT /api/away/settings  { water?, cameras?, family?, lights?, warmUpMinutes?, thermostats?, pauseCameras? } — admin
awayRouter.put('/settings', requireAdmin, (req: Request, res: Response) => {
  try { saveAwaySettings(req.body); res.json(awayView()); } catch (err) { fail(res, err); }
});
