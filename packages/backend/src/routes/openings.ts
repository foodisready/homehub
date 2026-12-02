import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth';
import { GarageAlertError, openingsView, saveGarageAlert } from '../home/openings';

/** What's open: garage doors and the alarm's doors and windows (home/openings.ts). */
export const openingsRouter = Router();

// GET /api/openings — every garage door, door and window, open or not, and the garage alert's settings
openingsRouter.get('/', (_req: Request, res: Response) => {
  res.json(openingsView());
});

// PUT /api/openings/garage-alert  { on?, minutes?, when? } — admin
openingsRouter.put('/garage-alert', requireAdmin, (req: Request, res: Response) => {
  try {
    res.json(saveGarageAlert(req.body));
  } catch (err) {
    if (err instanceof GarageAlertError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
    throw err;
  }
});
