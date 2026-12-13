import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth';
import { noteSettings, saveNoteSettings, sendNote, weekSummary, WeekNoteError } from '../family/week';
import { getDb } from '../db';
import { getHomeSettings } from '../home/home-settings';
import { getVoiceSettings, lastBridgeReport } from '../system/voice-bridge';
import {
  ASK_LANGUAGES, askLanguage, askText, audience, CheckinError, deleteCheckin, getCheckin, listCheckins, preview, readSettings, saveCheckin, sendTest,
} from '../family/checkin';
import {
  acknowledge, addButton, cancel, deleteButton, getSosSettings, listButtons, openAlert, personName, raise, recentAlerts,
  saveSosSettings, SosError, testSos, buttonPressed,
} from '../family/sos';
import { readTwilioConfig, twilioReady } from '../notifications/providers/sms';
import { homeAddresses } from '../discovery/local-name';
import {
  announce, announcementStatus, answerAsk, deleteReminder, getReminder, listReminders, ReminderError, saveReminder, voiceFor, type ReminderLanguage,
} from '../family/reminders';

import { ROUTINES, routineById, routineSeconds } from '../family/movement/routines';
import { sessionNow, startSession, stopSession } from '../family/movement/session';
import { MovementSpeechError, speechOf } from '../family/movement/speech';
import { deleteMovementTime, listMovementTimes, MovementTimeError, saveMovementTime } from '../family/movement/times';

/** Daily check-ins and spoken reminders, mounted at /api/family. Check-ins are an admin's to set. */
export const familyRouter = Router();

const id = (req: Request) => Number(req.params['id']);
const bad = (res: Response, err: unknown) => {
  if (err instanceof CheckinError || err instanceof ReminderError || err instanceof SosError || err instanceof MovementTimeError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
  throw err;
};

function speakers() {
  const r = lastBridgeReport();
  const fresh = !!r && Date.now() - r.at < 5 * 60_000;
  return (fresh ? r!.speakers : []).map((s) => ({ name: s.name, connected: s.connected, announce: s.announce }));
}

// GET /api/family — everything the Family page shows
familyRouter.get('/', (req: Request, res: Response) => {
  const db = getDb();
  res.json({
    checkins: listCheckins(),
    reminders: listReminders(),
    audience: audience(),
    voice: { ...getVoiceSettings(), speakers: speakers() },
    users: (db.prepare('SELECT name FROM users ORDER BY name').all() as { name: string }[]).map((u) => u.name),
    motionRules: (db.prepare('SELECT id, name, ring_camera_id FROM motion_rules ORDER BY name').all() as { id: number; name: string; ring_camera_id: number | null }[])
      .map((r) => ({ id: r.id, name: r.name, ring: r.ring_camera_id !== null })),
    hasFlowSensor: !!db.prepare("SELECT 1 FROM sensors WHERE type = 'flow' LIMIT 1").get(),
    timezone: getHomeSettings().timezone,
    sos: sosView(req.user?.role === 'admin'),
  });
});

// GET /api/family/week — how the week went: each person's mornings, reminders answered, tai chi done (family/week.ts)
familyRouter.get('/week', (_req: Request, res: Response) => {
  res.json({ ...weekSummary(), note: noteSettings() });
});

// PUT /api/family/week/note — the weekly note: { enabled?, day? (0 = Sunday), at? "HH:MM" }
familyRouter.put('/week/note', requireAdmin, (req: Request, res: Response) => {
  try { res.json(saveNoteSettings(req.body)); } catch (err) {
    if (err instanceof WeekNoteError) { res.status(400).json({ error: err.message }); return; }
    throw err;
  }
});

// POST /api/family/week/note/send — sends it now, to the phones and email the check-ins tell
familyRouter.post('/week/note/send', requireAdmin, async (_req: Request, res: Response) => {
  res.json({ sent: await sendNote() });
});

/** The SOS part of the Family page. Button addresses are only for admins: they work without a login. */
function sosView(admin: boolean) {
  const twilio = readTwilioConfig();
  const hub = homeAddresses()[0]?.address ?? null;
  const port = process.env.PORT || 3000;
  return {
    open: openAlert(),
    recent: recentAlerts(5),
    who: personName(),
    settings: getSosSettings(),
    texts: twilioReady(twilio) ? twilio.recipients.length : 0,
    buttons: admin ? listButtons().map((b) => ({
      id: b.id, name: b.name, lastUsedAt: b.lastUsedAt,
      help: hub ? `http://${hub}:${port}/sos/${b.token}/help` : null,
      cancel: hub ? `http://${hub}:${port}/sos/${b.token}/cancel` : null,
    })) : [],
  };
}

// ── SOS ─────────────────────────────────────────────────────────

const userName = (req: Request) => req.user?.name ?? 'Someone';

// POST /api/family/sos: a call for help from the app, by whoever is signed in.
familyRouter.post('/sos', (req: Request, res: Response) => {
  const r = raise({ via: 'app', place: userName(req) });
  res.status(r.state === 'raised' ? 201 : 200).json({ state: r.state, alert: r.alert });
});

familyRouter.post('/sos/:id/ack', (req: Request, res: Response) => {
  try { res.json(acknowledge(id(req), userName(req))); } catch (err) { bad(res, err); }
});

familyRouter.post('/sos/:id/cancel', async (req: Request, res: Response) => {
  try { res.json(await cancel(id(req), userName(req))); } catch (err) { bad(res, err); }
});

familyRouter.put('/sos/settings', requireAdmin, (req: Request, res: Response) => {
  try { res.json(saveSosSettings(req.body)); } catch (err) { bad(res, err); }
});

familyRouter.post('/sos/test', requireAdmin, async (req: Request, res: Response) => {
  res.json(await testSos(userName(req)));
});

familyRouter.post('/sos/buttons', requireAdmin, (req: Request, res: Response) => {
  try { addButton((req.body ?? {}).name); res.status(201).json(sosView(true).buttons); } catch (err) { bad(res, err); }
});

familyRouter.delete('/sos/buttons/:id', requireAdmin, (req: Request, res: Response) => {
  if (!deleteButton(id(req))) return res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  res.status(204).end();
});

/** Buttons can't log in, so the token in the address proves which button it is. Mounted at /sos. */
export const sosButtonRouter = Router();

sosButtonRouter.get('/:token/:what', async (req: Request, res: Response) => {
  const what = req.params['what'];
  if (what !== 'help' && what !== 'cancel') return res.status(404).end();
  const ok = await buttonPressed(String(req.params['token']), what);
  res.status(ok ? 204 : 404).end();
});

// ── Check-ins ───────────────────────────────────────────────────

// POST /api/family/checkins/preview  { from, by, devices, motion, appUsers, voice, water, days?, name?, askLang? }
// What these settings would have done on each of the last 14 days, and the question the speakers
// would ask at home in askLang (null if voice control or that language is off).
familyRouter.post('/checkins/preview', requireAdmin, (req: Request, res: Response) => {
  try {
    const s = readSettings(req.body ?? {});
    const days = Array.isArray(req.body?.days) ? (req.body.days as unknown[]).filter((d): d is number => Number.isInteger(d)) : undefined;
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 60) : 'Mom';
    const askLang = ASK_LANGUAGES.includes(req.body?.askLang) ? req.body.askLang as ReminderLanguage : 'auto';
    const lang = askLanguage(name, askLang);
    res.json({ days: preview(s, days), question: lang ? { lang, text: askText(name, lang) } : null });
  } catch (err) { bad(res, err); }
});

familyRouter.post('/checkins', requireAdmin, (req: Request, res: Response) => {
  try { res.status(201).json(saveCheckin(req.body)); } catch (err) { bad(res, err); }
});

familyRouter.put('/checkins/:id', requireAdmin, (req: Request, res: Response) => {
  try { res.json(saveCheckin(req.body, id(req))); } catch (err) { bad(res, err); }
});

familyRouter.delete('/checkins/:id', requireAdmin, (req: Request, res: Response) => {
  if (!deleteCheckin(id(req))) return res.status(404).json({ error: 'No such check-in', code: 'NOT_FOUND' });
  res.status(204).end();
});

// POST /api/family/checkins/:id/test — sends a test alert, so the family knows they'd get one
familyRouter.post('/checkins/:id/test', requireAdmin, async (req: Request, res: Response) => {
  const c = getCheckin(id(req));
  if (!c) return res.status(404).json({ error: 'No such check-in', code: 'NOT_FOUND' });
  res.json(await sendTest(c));
});

// ── Reminders: anyone in the family can set them ────────────────

familyRouter.post('/reminders', (req: Request, res: Response) => {
  try { res.status(201).json(saveReminder(req.body)); } catch (err) { bad(res, err); }
});

familyRouter.put('/reminders/:id', (req: Request, res: Response) => {
  try { res.json(saveReminder(req.body, id(req))); } catch (err) { bad(res, err); }
});

// POST /api/family/reminders/asks/:id/done: someone in the family says it's done.
familyRouter.post('/reminders/asks/:id/done', (req: Request, res: Response) => {
  if (!answerAsk(id(req), 'yes', req.user?.name ?? 'Someone')) return res.status(404).json({ error: 'Already done, or not asking', code: 'NOT_FOUND' });
  res.json({ ok: true });
});

familyRouter.delete('/reminders/:id', (req: Request, res: Response) => {
  if (!deleteReminder(id(req))) return res.status(404).json({ error: 'No such reminder', code: 'NOT_FOUND' });
  res.status(204).end();
});

// POST /api/family/reminders/say  { text, language } or { id } — say it on the speakers now, to hear it
familyRouter.post('/reminders/say', (req: Request, res: Response) => {
  const b = (req.body ?? {}) as { id?: unknown; text?: unknown; language?: unknown };
  const saved = typeof b.id === 'number' ? getReminder(b.id) : null;
  const text = saved?.text ?? (typeof b.text === 'string' ? b.text.trim().slice(0, 200) : '');
  const language = (saved?.language ?? (typeof b.language === 'string' ? b.language : 'auto')) as ReminderLanguage;
  if (!text) return res.status(400).json({ error: 'Nothing to say', code: 'VALIDATION_ERROR' });
  if (!getVoiceSettings().enabled) return res.status(409).json({ error: 'Voice control is off: turn it on in Settings → Voice control', code: 'VOICE_OFF' });
  const lang = voiceFor(text, language);
  if (!lang) return res.status(400).json({ error: 'That language isn’t on in Settings → Voice control', code: 'VALIDATION_ERROR' });
  res.status(202).json({ id: announce(text, lang, saved?.id ?? null), lang });
});

// GET /api/family/reminders/say/:id — whether the speakers said it yet
familyRouter.get('/reminders/say/:id', (req: Request, res: Response) => {
  const r = announcementStatus(String(req.params['id']));
  if (!r) return res.status(404).json({ error: 'Not known, or too long ago', code: 'NOT_FOUND' });
  res.json(r);
});

// ── Tai chi and seated stretches (family/movement) ──

// GET /api/family/movement — the routines, in every language, the speakers that can lead one, the one going, and the
// tai chi times, with how today's went
familyRouter.get('/movement', (_req: Request, res: Response) => {
  res.json({
    routines: ROUTINES.map((r) => ({ ...r, minutes: Math.round(routineSeconds(r) / 60) })),
    speakers: speakers().filter((s) => s.connected && s.announce !== false).map((s) => s.name),
    now: sessionNow(),
    times: listMovementTimes(),
    languages: getVoiceSettings().languages,
  });
});

// Tai chi times: anyone in the family can set them, as reminders.
familyRouter.post('/movement/times', (req: Request, res: Response) => {
  try { res.status(201).json(saveMovementTime(req.body)); } catch (err) { bad(res, err); }
});
familyRouter.put('/movement/times/:id', (req: Request, res: Response) => {
  try { res.json(saveMovementTime(req.body, id(req))); } catch (err) { bad(res, err); }
});
familyRouter.delete('/movement/times/:id', (req: Request, res: Response) => {
  if (!deleteMovementTime(id(req))) return res.status(404).json({ error: 'No such tai chi time', code: 'NOT_FOUND' });
  res.status(204).end();
});

// POST /api/family/movement/start { routine, lang, speaker } — a voice speaker says it step by step
familyRouter.post('/movement/start', (req: Request, res: Response) => {
  const { routine, lang, speaker } = (req.body ?? {}) as { routine?: unknown; lang?: unknown; speaker?: unknown };
  const named = speakers().find((s) => s.name === speaker);
  if (typeof routine !== 'string' || !routineById(routine)) return res.status(400).json({ error: 'Which routine?', code: 'VALIDATION_ERROR' });
  if (!named || !named.connected) return res.status(400).json({ error: 'That speaker isn’t connected.', code: 'VALIDATION_ERROR' });
  const l = (['en', 'yue', 'zh', 'vi'] as const).find((x) => x === lang) ?? 'en';
  startSession(routine, l, [named.name]);
  res.json({ now: sessionNow() });
});

// POST /api/family/movement/stop — stops the one going
familyRouter.post('/movement/stop', (_req: Request, res: Response) => {
  res.json({ stopped: stopSession() });
});

// GET /api/family/movement/speech/:routine/:step/:lang — a step's instructions as sound, in HomeHub's own voice, for
// the app's player: 'start', 'end', a move's id, or a breath ('in', 'out'). Only a routine's own words.
familyRouter.get('/movement/speech/:routine/:step/:lang', async (req: Request, res: Response) => {
  const lang = (['en', 'yue', 'zh', 'vi'] as const).find((x) => x === req.params['lang']);
  if (!lang) return res.status(400).json({ error: 'Which language?', code: 'VALIDATION_ERROR' });
  try {
    const s = await speechOf(String(req.params['routine']), String(req.params['step']), lang);
    res.set({ 'Content-Type': s.type, 'Cache-Control': 'private, max-age=86400', 'X-Seconds': String(s.seconds) }).send(s.audio);
  } catch (err) {
    if (err instanceof MovementSpeechError && err.message === 'No such step') return res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
    // Voice off, or the bridge busy: the app reads it with the phone's own voice instead.
    res.status(503).json({ error: 'HomeHub’s voice isn’t available right now', code: 'UNAVAILABLE' });
  }
});
