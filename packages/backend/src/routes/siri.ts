/**
 * Siri: a Shortcut on someone's iPhone or iPad ("Hey Siri, HomeHub") sends what was said, and says
 * HomeHub's answer. It's answered as Chat answers it (processMessage): the same rules, questions,
 * "係咪要開…？" and timers, in the language it was said in.
 *
 *   POST /api/siri  { text }  Authorization: Bearer hhs_…   →  { say, asking, listen: 'yes' | 'no' }
 *
 * asking: HomeHub asked a yes-or-no question ("Should I turn on Porch light?"), and the Shortcut listens
 * for the answer and sends it the same way. Mounted before sign-in: the Siri key is the sign-in.
 *
 * Keys are made and removed in Settings → Siri (/api/siri-keys, signed in).
 */
import { Router, Request, Response } from 'express';
import { processMessage } from '../nlp/nlp.service';
import { isPending } from '../nlp/confirm';
import { withActivity } from '../activity/activity';
import { createKey, keyOwner, listKeys, removeKey, SiriKeyError } from '../siri/keys';
import { logger } from '../logger';

export const siriRouter = Router();
export const siriKeysRouter = Router();

// Wrong keys from one address: ten in a quarter of an hour, then it waits.
const WINDOW_MS = 15 * 60_000;
const MAX_WRONG = 10;
const wrong = new Map<string, number[]>();

const addressOf = (req: Request) =>
  String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';

/** For tests. */
export function forgetWrongKeys(): void { wrong.clear(); }

/** Siri's voice reads text as it is: no markdown marks, no blank lines. */
export function forSpeaking(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim();
}

siriRouter.post('/', async (req: Request, res: Response) => {
  const address = addressOf(req);
  const now = Date.now();
  const recent = (wrong.get(address) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_WRONG) {
    return res.status(429).json({ error: 'Too many wrong Siri keys. Try again later.', say: 'Too many wrong Siri keys. Try again later.', code: 'RATE_LIMITED' });
  }
  const header = req.headers.authorization ?? '';
  const owner = header.startsWith('Bearer ') ? keyOwner(header.slice(7).trim()) : null;
  if (!owner) {
    wrong.set(address, [...recent, now]);
    logger.warn({ address }, 'Siri request with a wrong key');
    const say = 'HomeHub doesn’t know this Siri key. Make a new one in HomeHub, Settings, Siri.';
    return res.status(401).json({ error: say, say, code: 'UNAUTHORIZED' });
  }

  // Dictation ends a sentence with a full stop: 開廚房燈。
  const raw = typeof req.body?.text === 'string' ? req.body.text : '';
  const text = raw.trim().replace(/[。．.!！]+$/u, '').trim().slice(0, 500);
  if (!text) {
    const say = 'I didn’t hear anything.';
    return res.json({ say, asking: false, listen: 'no' });
  }

  const who = `siri:${owner.userId}`;
  try {
    // A member's reach, whoever it is: switching and asking, not setting HomeHub up by voice.
    const result = await withActivity({ source: 'voice', userId: owner.userId, userName: owner.userName },
      () => processMessage(text, [], who, 'member'));
    logger.info({ user: owner.userName, key: owner.keyId, text }, 'Siri command');
    const asking = isPending(who);
    // listen: the same as asking, as words, for a Shortcut's "If … is yes" (a text match is the dependable one).
    res.json({ say: forSpeaking(result.response) || 'Done.', asking, listen: asking ? 'yes' : 'no' });
  } catch (err) {
    logger.error({ err }, 'Siri command failed');
    const say = 'HomeHub couldn’t answer that just now.';
    res.status(503).json({ error: say, say, code: 'NLP_ERROR' });
  }
});

// ── Settings → Siri (signed in) ─────────────────────────────────

const failed = (res: Response, err: unknown) => {
  if (err instanceof SiriKeyError) return res.status(err.status).json({ error: err.message, code: err.status === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR' });
  throw err;
};

/** GET /api/siri-keys — this person's keys (an admin sees everyone's). */
siriKeysRouter.get('/', (req: Request, res: Response) => {
  res.json(listKeys(req.user!.sub, req.user!.role === 'admin'));
});

/** POST /api/siri-keys { name } — a new key, shown this once. */
siriKeysRouter.post('/', (req: Request, res: Response) => {
  try {
    const made = createKey(req.user!.sub, req.body?.name);
    logger.info({ user: req.user!.name, key: made.saved.id }, 'Siri key made');
    res.status(201).json(made);
  } catch (err) { failed(res, err); }
});

/** DELETE /api/siri-keys/:id — stops that key at once. */
siriKeysRouter.delete('/:id', (req: Request, res: Response) => {
  try {
    removeKey(Number(req.params['id']), req.user!.sub, req.user!.role === 'admin');
    logger.info({ user: req.user!.name, key: Number(req.params['id']) }, 'Siri key removed');
    res.status(204).end();
  } catch (err) { failed(res, err); }
});
