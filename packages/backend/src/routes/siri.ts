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
import { mayUseFrom, noteSeen, whereOf } from '../auth/home-only';

export const siriRouter = Router();
export const siriKeysRouter = Router();

// Wrong keys: ten from one address in a quarter of an hour, or 100 from everywhere, then wrong ones wait.
// A right key is always answered, so this can't lock out the household's phones. Keys are 32 random
// characters, so this is against noise more than guessing.
const WINDOW_MS = 15 * 60_000;
const MAX_WRONG = 10;
const MAX_WRONG_ALL = 100;
const MAX_ADDRESSES = 1000;
const wrong = new Map<string, number[]>();

/**
 * Where a request came from: the connection, and the address HomeHub's own nginx added, which is the
 * last in X-Forwarded-For (it appends). The first can be anything a caller writes.
 */
const addressOf = (req: Request) => {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((a) => a.trim()).filter(Boolean);
  return `${req.socket.remoteAddress ?? 'unknown'}|${forwarded.at(-1) ?? ''}`;
};

/** The wrong keys within the window: from `address`, and from everywhere. Forgets the older ones. */
function wrongSoFar(address: string, now: number): { here: number[]; all: number } {
  let all = 0;
  for (const [a, times] of wrong) {
    const kept = times.filter((t) => now - t < WINDOW_MS);
    if (kept.length) { wrong.set(a, kept); all += kept.length; } else wrong.delete(a);
  }
  return { here: wrong.get(address) ?? [], all };
}

function noteWrong(address: string, here: number[], now: number): void {
  if (!wrong.has(address) && wrong.size >= MAX_ADDRESSES) wrong.delete(wrong.keys().next().value!);
  wrong.set(address, [...here, now].slice(-MAX_WRONG));
}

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
  const header = req.headers.authorization ?? '';
  const owner = header.startsWith('Bearer ') ? keyOwner(header.slice(7).trim()) : null;
  if (!owner) {
    const address = addressOf(req);
    const now = Date.now();
    const { here, all } = wrongSoFar(address, now);
    if (here.length >= MAX_WRONG || all >= MAX_WRONG_ALL) {
      const say = 'Too many wrong Siri keys. Try again later.';
      return res.status(429).json({ error: say, say, code: 'RATE_LIMITED' });
    }
    noteWrong(address, here, now);
    logger.warn({ address }, 'Siri request with a wrong key');
    const say = 'HomeHub doesn’t know this Siri key. Make a new one in HomeHub, Settings, Siri.';
    return res.status(401).json({ error: say, say, code: 'UNAUTHORIZED' });
  }

  // "Home Wi-Fi only": Siri too, away from home.
  const where = whereOf(req);
  if (!mayUseFrom(owner.userId, where)) {
    const say = 'Your HomeHub account works only at home, on the home Wi-Fi.';
    return res.status(403).json({ error: say, say, code: 'HOME_ONLY' });
  }
  noteSeen(owner.userId, where);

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
