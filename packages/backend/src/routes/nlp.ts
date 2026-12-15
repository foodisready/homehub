import { Router, Request, Response } from 'express';
import { tagWords, withTagWords } from '../nlp/tag-words';
import { collectingOffers, type ChatOffer } from '../nlp/offers';
import { wordOffers } from '../nlp/offer-words';
import { chatModelDown, processMessage, processMessageStream, READ_TOOLS, runReadTool, type ActionTaken, type ChatMessage } from '../nlp/nlp.service';
import { getCommandStats } from '../nlp/command-log';
import { chatNames } from '../nlp/chat-names';
import { dismissMiss, listMisses, teach, TeachError, type MissSource } from '../nlp/teach';
import { FeedbackError, listFeedback, saveFeedback } from '../nlp/feedback';
import { requireAdmin } from '../middleware/auth';
import { BUILT_IN, MAX_CUSTOM, MAX_LENGTH, MOMENTS, ReplyError, getReplyChoices, saveReplyChoices } from '../nlp/replies';
import { logger } from '../logger';
import { activityMiddleware } from '../activity/activity';
import { CHIMES, FALSE_WAKE_DAYS, SpeakerChoiceError, VOICE_LANGUAGES, getFalseWakeDays, setFalseWakeDays, WAKE_WORD_LIMITS, bridgeForSettings, chooseForSpeaker, getChime, getVoiceSettings, setChime, setVoiceSettings, setWakeWordLimit, wakeWordLimit } from '../system/voice-bridge';
import { BRIDGE_LATE_MS } from '../system/health';
import { castSpeakers } from '../cast/speakers';
import { PageSpeakerError, pageSpeakerPrefs, setPageSpeakerPref } from '../family/page-speakers';
import { speakerRows } from '../nlp/music';
import { connectedVoiceSpeakers } from '../system/voice-bridge';

export const nlpRouter = Router();

// Changes made from Chat are recorded as such in Activity.
nlpRouter.use(activityMiddleware('chat'));

// GET /api/nlp/stats  (how often the rules answered, and what they missed)
nlpRouter.get('/stats', (_req: Request, res: Response) => {
  res.json(getCommandStats());
});

// GET /api/nlp/voice — Settings → Voice control: on or off, and languages. Admin only.
nlpRouter.get('/voice', requireAdmin, (_req: Request, res: Response) => {
  res.json({
    ...getVoiceSettings(),
    languagesOffered: VOICE_LANGUAGES,
    // The sound before a page, a spoken reminder or a check-in.
    chime: getChime(),
    chimesOffered: [...CHIMES, 'none'],
    // The most wake words a speaker may have on at once, and the range it can be set in.
    maxWakeWords: wakeWordLimit(),
    wakeWordLimits: WAKE_WORD_LIMITS,
    // How long wakes that came to nothing are kept for retraining the wake words (0: off), and the choices.
    falseWakeDays: getFalseWakeDays(),
    falseWakeDaysOffered: FALSE_WAKE_DAYS,
    // What the bridge said last, so Settings can say whether it's there and what it's doing.
    bridge: bridgeForSettings(Date.now(), BRIDGE_LATE_MS),
  });
});

// PUT /api/nlp/voice { enabled, languages } — the bridge restarts to apply it, within a minute.
nlpRouter.put('/voice', requireAdmin, (req: Request, res: Response) => {
  try {
    const saved = setVoiceSettings(req.body);
    logger.info({ ...saved, by: req.user?.name }, 'Voice settings changed');
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message, code: 'VALIDATION_ERROR' });
  }
});

// GET /api/nlp/voice/page-speakers: every speaker pages can be said on (Sonos, voice speakers, Google speakers found on
// the network), each with whether pages use it and its quiet hours (family/page-speakers.ts).
nlpRouter.get('/voice/page-speakers', requireAdmin, (_req: Request, res: Response) => {
  const prefs = pageSpeakerPrefs();
  const row = (key: string, kind: string, name: string, model: string | null) => ({ key, kind, name, model, use: prefs[key]?.use !== false, quietFrom: prefs[key]?.quietFrom ?? null, quietTo: prefs[key]?.quietTo ?? null });
  res.json({ speakers: [
    ...speakerRows().map((s) => row(`sonos:${s.id}`, 'sonos', s.alias, null)),
    ...connectedVoiceSpeakers().map((n) => row(`voice:${n}`, 'voice', n, null)),
    ...castSpeakers().map((c) => row(`cast:${c.id}`, 'google', c.name, c.model)),
  ] });
});

// PUT /api/nlp/voice/page-speakers { key, use, quietFrom?, quietTo? } — whether pages are said on one speaker, and
// its quiet hours ("22:00" to "07:00", or null for none).
nlpRouter.put('/voice/page-speakers', requireAdmin, (req: Request, res: Response) => {
  const b = (req.body ?? {}) as { key?: unknown; use?: unknown; quietFrom?: unknown; quietTo?: unknown };
  try {
    const pref = setPageSpeakerPref(String(b.key ?? ''), b.use, b.quietFrom, b.quietTo);
    logger.info({ key: String(b.key).replace(/^voice:.*/, 'voice'), ...pref, by: req.user?.name }, 'Speaker for pages changed');
    res.json({ key: b.key, ...pref });
  } catch (err) {
    if (!(err instanceof PageSpeakerError)) throw err;
    res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
  }
});

// PUT /api/nlp/voice/chime { chime } — the sound before announcements; the next one has it. No restart.
nlpRouter.put('/voice/chime', requireAdmin, (req: Request, res: Response) => {
  try {
    const chime = setChime((req.body ?? {}).chime);
    logger.info({ chime, by: req.user?.name }, 'Announcement chime changed');
    res.json({ chime });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message, code: 'VALIDATION_ERROR' });
  }
});

// PUT /api/nlp/voice/false-wakes { days } — keep wakes that came to nothing for 7, 14 or 30 days, on this
// computer, to retrain the wake words; 0 turns it off and deletes them. The bridge has it within 10 seconds.
nlpRouter.put('/voice/false-wakes', requireAdmin, (req: Request, res: Response) => {
  try {
    const days = setFalseWakeDays((req.body ?? {}).days);
    logger.info({ days, by: req.user?.name }, 'Keeping false wakes changed');
    res.json({ days });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message, code: 'VALIDATION_ERROR' });
  }
});

const bridgeBase = () => (process.env.VOICE_RECORDING_URL ?? 'http://127.0.0.1:39501').replace(/\/+$/, '');
const bridgeKey = () => ({ 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '' });
const BRIDGE_DOWN = { error: 'Voice control isn’t running, so the false wakes can’t be reached.', code: 'BRIDGE_DOWN' };
const BRIDGE_OLD = { error: 'The voice bridge is too old to keep false wakes: update HomeHub.', code: 'BRIDGE_FAILED' };

// GET /api/nlp/voice/false-wakes — how many are kept: { days, count, wakeWords: { 老友: 8 }, oldest, newest }.
nlpRouter.get('/voice/false-wakes', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const r = await fetch(`${bridgeBase()}/false-wakes`, { headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return res.status(502).json(BRIDGE_OLD);
    return res.json(await r.json());
  } catch {
    return res.status(503).json(BRIDGE_DOWN);
  }
});

// GET /api/nlp/voice/false-wakes.zip — every clip kept, a folder per wake word, for the training notebook.
nlpRouter.get('/voice/false-wakes.zip', requireAdmin, async (req: Request, res: Response) => {
  try {
    const r = await fetch(`${bridgeBase()}/false-wakes.zip`, { headers: bridgeKey(), signal: AbortSignal.timeout(60_000) });
    if (!r.ok) return res.status(502).json(BRIDGE_OLD);
    logger.info({ by: req.user?.name }, 'False wakes downloaded');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="false-wakes-${new Date().toISOString().slice(0, 10)}.zip"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(503).json(BRIDGE_DOWN);
  }
});

// GET /api/nlp/voice/false-wakes/clip?file= — one clip as audio/wav, to hear it in Settings. `file` is as
// listed in `recent`; the bridge plays only clips it kept.
nlpRouter.get('/voice/false-wakes/clip', requireAdmin, async (req: Request, res: Response) => {
  const file = typeof req.query.file === 'string' ? req.query.file : '';
  if (!file || file.length > 200) return res.status(400).json({ error: 'file: as listed', code: 'VALIDATION_ERROR' });
  try {
    const r = await fetch(`${bridgeBase()}/false-wakes/clip?file=${encodeURIComponent(file)}`, { headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return res.status(404).json({ error: 'That clip is gone.', code: 'NOT_FOUND' });
    if (!r.ok) return res.status(502).json(BRIDGE_OLD);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(503).json(BRIDGE_DOWN);
  }
});

// DELETE /api/nlp/voice/false-wakes/clip?file= — deletes one, such as someone really calling the speaker.
nlpRouter.delete('/voice/false-wakes/clip', requireAdmin, async (req: Request, res: Response) => {
  const file = typeof req.query.file === 'string' ? req.query.file : '';
  if (!file || file.length > 200) return res.status(400).json({ error: 'file: as listed', code: 'VALIDATION_ERROR' });
  try {
    const r = await fetch(`${bridgeBase()}/false-wakes/delete?file=${encodeURIComponent(file)}`, { method: 'POST', headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return res.status(404).json({ error: 'That clip is gone.', code: 'NOT_FOUND' });
    if (!r.ok) return res.status(502).json(BRIDGE_OLD);
    return res.json({ deleted: 1 });
  } catch {
    return res.status(503).json(BRIDGE_DOWN);
  }
});

// DELETE /api/nlp/voice/false-wakes — deletes every clip kept; keeping carries on if it's on.
nlpRouter.delete('/voice/false-wakes', requireAdmin, async (req: Request, res: Response) => {
  try {
    const r = await fetch(`${bridgeBase()}/false-wakes/clear`, { method: 'POST', headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return res.status(502).json(BRIDGE_OLD);
    const body = await r.json() as { deleted?: number };
    logger.info({ deleted: body.deleted, by: req.user?.name }, 'False wakes deleted');
    return res.json(body);
  } catch {
    return res.status(503).json(BRIDGE_DOWN);
  }
});

// ── Wake word recordings: someone saying a wake word, recorded by a speaker itself, to retrain it ──
// The voice bridge does the recording and keeps the clips (wake_recordings.py); these pass Settings through.
const RECORDING_DOWN = { error: 'Voice control isn’t running, so the speakers can’t record.', code: 'BRIDGE_DOWN' };
const RECORDING_OLD = { error: 'The voice bridge is too old to record wake words: update HomeHub.', code: 'BRIDGE_FAILED' };
const clipFile = (q: unknown) => (typeof q === 'string' && q && q.length <= 200 ? q : null);

/** Passes the bridge's JSON answer on: as it is when it worked or says why it can't (409); a bridge without
 *  these (404) or failing is "too old". */
async function relayJson(res: Response, r: globalThis.Response): Promise<Response> {
  const body = await r.json().catch(() => null) as Record<string, unknown> | null;
  if (body && (r.ok || r.status === 409)) return res.status(r.status).json(body);
  return res.status(502).json(RECORDING_OLD);
}

// GET /api/nlp/voice/wake-recordings — { count, wakeWords: { 老友記: { Mum: 20 } }, counts, session, recent, speakers }.
nlpRouter.get('/voice/wake-recordings', requireAdmin, async (_req: Request, res: Response) => {
  try {
    return await relayJson(res, await fetch(`${bridgeBase()}/wake-recordings`, { headers: bridgeKey(), signal: AbortSignal.timeout(10_000) }));
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// POST /api/nlp/voice/wake-recordings/start { speaker?, wake, who?, count } — the speaker beeps and starts recording.
nlpRouter.post('/voice/wake-recordings/start', requireAdmin, async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const body = {
    speaker: typeof b.speaker === 'string' ? b.speaker.slice(0, 100) : '',
    wake: typeof b.wake === 'string' ? b.wake.slice(0, 40) : '',
    who: typeof b.who === 'string' ? b.who.slice(0, 60) : '',
    count: typeof b.count === 'number' ? b.count : 50,
  };
  if (!body.wake.trim()) return res.status(400).json({ error: 'Choose the wake word to record.', code: 'VALIDATION_ERROR' });
  try {
    const r = await fetch(`${bridgeBase()}/wake-recordings/start`, {
      method: 'POST', headers: { ...bridgeKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(80_000),
    });
    if (r.ok) logger.info({ wake: body.wake, speaker: body.speaker, count: body.count, by: req.user?.name }, 'Wake word recording started');
    return await relayJson(res, r);
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// POST /api/nlp/voice/wake-recordings/stop — stops after the clip it's listening for.
nlpRouter.post('/voice/wake-recordings/stop', requireAdmin, async (_req: Request, res: Response) => {
  try {
    return await relayJson(res, await fetch(`${bridgeBase()}/wake-recordings/stop`, { method: 'POST', headers: bridgeKey(), signal: AbortSignal.timeout(10_000) }));
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// GET /api/nlp/voice/wake-recordings.zip — every clip, a folder per wake word, for the training notebook.
nlpRouter.get('/voice/wake-recordings.zip', requireAdmin, async (req: Request, res: Response) => {
  try {
    const r = await fetch(`${bridgeBase()}/wake-recordings.zip`, { headers: bridgeKey(), signal: AbortSignal.timeout(60_000) });
    if (!r.ok) return res.status(502).json(RECORDING_OLD);
    logger.info({ by: req.user?.name }, 'Wake word recordings downloaded');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="wake-recordings-${new Date().toISOString().slice(0, 10)}.zip"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// GET /api/nlp/voice/wake-recordings/clip?file= — one clip as audio/wav, to hear it in Settings.
nlpRouter.get('/voice/wake-recordings/clip', requireAdmin, async (req: Request, res: Response) => {
  const file = clipFile(req.query.file);
  if (!file) return res.status(400).json({ error: 'file: as listed', code: 'VALIDATION_ERROR' });
  try {
    const r = await fetch(`${bridgeBase()}/wake-recordings/clip?file=${encodeURIComponent(file)}`, { headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return res.status(404).json({ error: 'That clip is gone.', code: 'NOT_FOUND' });
    if (!r.ok) return res.status(502).json(RECORDING_OLD);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// DELETE /api/nlp/voice/wake-recordings/clip?file= — deletes one, such as one cut off or talked over.
nlpRouter.delete('/voice/wake-recordings/clip', requireAdmin, async (req: Request, res: Response) => {
  const file = clipFile(req.query.file);
  if (!file) return res.status(400).json({ error: 'file: as listed', code: 'VALIDATION_ERROR' });
  try {
    const r = await fetch(`${bridgeBase()}/wake-recordings/delete?file=${encodeURIComponent(file)}`, { method: 'POST', headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return res.status(404).json({ error: 'That clip is gone.', code: 'NOT_FOUND' });
    if (!r.ok) return res.status(502).json(RECORDING_OLD);
    return res.json({ deleted: 1 });
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// DELETE /api/nlp/voice/wake-recordings — deletes every clip.
nlpRouter.delete('/voice/wake-recordings', requireAdmin, async (req: Request, res: Response) => {
  try {
    const r = await fetch(`${bridgeBase()}/wake-recordings/clear`, { method: 'POST', headers: bridgeKey(), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return res.status(502).json(RECORDING_OLD);
    const body = await r.json() as { deleted?: number };
    logger.info({ deleted: body.deleted, by: req.user?.name }, 'Wake word recordings deleted');
    return res.json(body);
  } catch {
    return res.status(503).json(RECORDING_DOWN);
  }
});

// GET /api/nlp/voice/chime/:name — the chime alone as a WAV, made by the voice bridge, to hear it in Settings.
nlpRouter.get('/voice/chime/:name', requireAdmin, async (req: Request, res: Response) => {
  const name = String(req.params.name);
  if (!(CHIMES as readonly string[]).includes(name)) return res.status(404).json({ error: 'No such chime', code: 'NOT_FOUND' });
  const base = (process.env.VOICE_RECORDING_URL ?? 'http://127.0.0.1:39501').replace(/\/+$/, '');
  try {
    const r = await fetch(`${base}/chime?name=${encodeURIComponent(name)}`, {
      headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '' }, signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      const why = r.status === 404 ? 'The voice bridge is too old to play chimes: update HomeHub.' : 'The voice bridge couldn’t make it.';
      return res.status(502).json({ error: why, code: 'BRIDGE_FAILED' });
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(503).json({ error: 'Voice control isn’t running, so the chime can’t be played. Turn it on above.', code: 'BRIDGE_DOWN' });
  }
});

// PUT /api/nlp/voice/speakers { name, wakeWords?, sensitivity?, announceVolume?, room? } — a speaker's wake words
// (the ones on), how sensitive they are, the volume reminders and pages are said at (null: its own), and the room
// it's in (null: not set), so "turn on the light" said to it means that room's lights.
// The voice bridge sets them on the speaker within about 10 seconds.
nlpRouter.put('/voice/speakers', requireAdmin, (req: Request, res: Response) => {
  try {
    const { name, ...choice } = (req.body ?? {}) as Record<string, unknown>;
    const saved = chooseForSpeaker(name, choice);
    logger.info({ speaker: name, ...saved, by: req.user?.name }, 'Speaker settings changed');
    res.json(saved);
  } catch (err) {
    if (!(err instanceof SpeakerChoiceError)) throw err;
    res.status(err.status).json({ error: err.message, code: err.status === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR' });
  }
});

// PUT /api/nlp/voice/wake-word-limit { max } — the most wake words a speaker may have on at once (1–5).
nlpRouter.put('/voice/wake-word-limit', requireAdmin, (req: Request, res: Response) => {
  try {
    const max = setWakeWordLimit((req.body ?? {}).max);
    logger.info({ max, by: req.user?.name }, 'Wake word limit changed');
    res.json({ max });
  } catch (err) {
    if (!(err instanceof SpeakerChoiceError)) throw err;
    res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
  }
});

// POST /api/nlp/feedback { said, answer, by?, meant? } — 👎 on a Chat answer. Anyone signed in.
nlpRouter.post('/feedback', (req: Request, res: Response) => {
  try {
    res.status(201).json(saveFeedback(req.body, req.user?.sub ?? null));
  } catch (err) {
    if (err instanceof FeedbackError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
    throw err;
  }
});

// GET /api/nlp/feedback — the answers marked wrong, newest first. Admin only.
nlpRouter.get('/feedback', requireAdmin, (_req: Request, res: Response) => {
  res.json(listFeedback());
});

// GET /api/nlp/misses — commands the rules didn't understand, to teach. Admin only.
nlpRouter.get('/misses', requireAdmin, (_req: Request, res: Response) => {
  res.json(listMisses());
});

const missRef = (body: Record<string, unknown>): { source: MissSource; id: number } | null =>
  (body.source === 'voice' || body.source === 'chat' || body.source === 'feedback') && Number.isInteger(body.id)
    ? { source: body.source, id: body.id as number }
    : null;

// POST /api/nlp/teach { source, id, phrase, deviceIds | sceneId }
nlpRouter.post('/teach', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ref = missRef(body);
  if (!ref) return res.status(400).json({ error: 'source and id are required', code: 'VALIDATION_ERROR' });
  try {
    res.json(teach({ ...ref, phrase: body.phrase, deviceIds: body.deviceIds, sceneId: body.sceneId }));
  } catch (err) {
    if (err instanceof TeachError) return res.status(400).json({ error: err.message, code: 'TEACH_ERROR' });
    logger.error({ err }, 'Teaching failed');
    res.status(500).json({ error: 'Could not save that', code: 'INTERNAL_ERROR' });
  }
});

// POST /api/nlp/misses/dismiss { source, id } — leave a miss out of the list
nlpRouter.post('/misses/dismiss', requireAdmin, (req: Request, res: Response) => {
  const ref = missRef((req.body ?? {}) as Record<string, unknown>);
  if (!ref) return res.status(400).json({ error: 'source and id are required', code: 'VALIDATION_ERROR' });
  try {
    dismissMiss(ref.source, ref.id);
    res.status(204).end();
  } catch (err) {
    if (err instanceof TeachError) return res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
    throw err;
  }
});

/** Whose "Did you mean…?" a yes answers: each signed-in person has their own. */
const who = (req: Request) => (req.user ? `user:${req.user.sub}` : 'chat');

// POST /api/nlp  (non-streaming, kept for compatibility)
// GET /api/nlp/tools — the tools that only read (temperatures, device states, water sensors, the weather,
// activity), as the chat model is given them. The MCP server offers these to AI apps.
nlpRouter.get('/tools', (_req: Request, res: Response) => {
  res.json(READ_TOOLS.map((t) => t.function));
});

// POST /api/nlp/tools/:name  { ...arguments } — runs one of them. 404 for any other name.
nlpRouter.post('/tools/:name', async (req: Request, res: Response) => {
  const args = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {};
  const result = await runReadTool(String(req.params['name']), args);
  if (result === null) return res.status(404).json({ error: 'No such read-only tool', code: 'NOT_FOUND' });
  res.json(result);
});

// GET /api/nlp/names — devices (nicknames, room, on now, what Chat may do), scenes and rooms, for Chat's
// suggestions while typing. Matched in the app, so nothing is sent as someone types.
nlpRouter.get('/names', (_req: Request, res: Response) => {
  res.json(chatNames());
});

nlpRouter.post('/', async (req: Request, res: Response) => {
  const { message, history = [] } = req.body as { message?: string; history?: ChatMessage[] };

  if (!message?.trim()) {
    return res.status(400).json({ error: 'message is required', code: 'VALIDATION_ERROR' });
  }

  try {
    // Buttons it offers under the answer, such as opening a garage door with a tap (nlp/offers.ts).
    const offers: ChatOffer[] = [];
    const answer = await collectingOffers(offers, () => processMessage(message.trim(), history, who(req), req.user?.role));
    // The tags under it in the answer's language, with devices named as that language calls them (tag-words.ts).
    const result = withTagWords(answer, message);
    res.json(offers.length ? { ...result, offers: wordOffers(offers, message) } : result);
  } catch (err: any) {
    logger.error(err, 'NLP processing failed');
    res.status(503).json({ error: chatModelDown(message), code: 'NLP_ERROR' });
  }
});

// POST /api/nlp/stream  (Server-Sent Events streaming)
nlpRouter.post('/stream', async (req: Request, res: Response) => {
  const { message, history = [] } = req.body as { message?: string; history?: ChatMessage[] };

  if (!message?.trim()) {
    return res.status(400).json({ error: 'message is required', code: 'VALIDATION_ERROR' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  // A slow model can think for minutes without a word. Proxies (nginx, Tailscale)
  // close a quiet connection after about a minute, so say something meanwhile.
  // Lines starting with ":" are comments that the browser ignores.
  const heartbeat = setInterval(() => res.write(': waiting\n\n'), 15_000);

  try {
    // Buttons it offers under the answer (nlp/offers.ts), sent just before it's done.
    const offers: ChatOffer[] = [];
    // What the tags under the answer need (tag-words.ts), sent just before it's done.
    const actions: ActionTaken[] = [];
    await collectingOffers(offers, async () => {
      for await (const event of processMessageStream(message.trim(), history, who(req), req.user?.role)) {
        if (event.type === 'action') actions.push(event.action);
        if (event.type === 'done') send({ type: 'tags', ...tagWords(actions, message, event.lang) });
        if (event.type === 'done' && offers.length) send({ type: 'offers', offers: wordOffers(offers, message) });
        send(event);
        if (event.type === 'done' || event.type === 'error') break;
      }
    });
  } catch (err: any) {
    logger.error(err, 'NLP stream failed');
    send({ type: 'error', message: chatModelDown(message) });
  } finally {
    clearInterval(heartbeat);
  }

  res.end();
});

// GET /api/nlp/replies — the built-in replies to choose from and the current choices. Admin only.
nlpRouter.get('/replies', requireAdmin, (_req: Request, res: Response) => {
  res.json({ moments: MOMENTS, builtIn: BUILT_IN, chosen: getReplyChoices(), maxCustom: MAX_CUSTOM, maxLength: MAX_LENGTH });
});

// PUT /api/nlp/replies { on: { builtIn: [ids], custom: [text] }, off: …, timer: …, scene: …, not_understood: … }
nlpRouter.put('/replies', requireAdmin, (req: Request, res: Response) => {
  try {
    res.json({ chosen: saveReplyChoices(req.body) });
  } catch (err) {
    if (err instanceof ReplyError) return res.status(400).json({ error: err.message, code: 'REPLY_ERROR' });
    logger.error({ err }, 'Saving replies failed');
    res.status(500).json({ error: 'Could not save the replies', code: 'INTERNAL_ERROR' });
  }
});
