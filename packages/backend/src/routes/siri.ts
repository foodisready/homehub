/**
 * Siri: a Shortcut on someone's iPhone or iPad ("Hey Siri, HomeHub") sends what was said, and says
 * HomeHub's answer. It's answered as Chat answers it (processMessage): the same rules, questions,
 * "係咪要開…？" and timers, in the language it was said in.
 *
 *   POST /api/siri  { text }  Authorization: Bearer hhs_…   →  { say, asking, listen: 'yes' | 'no', heard }
 *   POST /api/siri/audio?lang=yue  (a recording)            →  the same, heard by the voice bridge
 *
 * asking: HomeHub asked a yes-or-no question ("Should I turn on Porch light?"), and the Shortcut listens
 * for the answer and sends it the same way. Mounted before sign-in: the Siri key is the sign-in.
 *
 * Keys are made and removed in Settings → Siri (/api/siri-keys, signed in).
 */
import { LANGS, packOf } from '../language/lang';
import express, { Router, Request, Response } from 'express';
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

type Owner = NonNullable<ReturnType<typeof keyOwner>>;

/** The Siri key's owner, or null with the answer already sent (a wrong key, or away from home on a home-only account). */
function signedIn(req: Request, res: Response): Owner | null {
  const header = req.headers.authorization ?? '';
  const owner = header.startsWith('Bearer ') ? keyOwner(header.slice(7).trim()) : null;
  if (!owner) {
    const address = addressOf(req);
    const now = Date.now();
    const { here, all } = wrongSoFar(address, now);
    if (here.length >= MAX_WRONG || all >= MAX_WRONG_ALL) {
      const say = 'Too many wrong Siri keys. Try again later.';
      res.status(429).json({ error: say, say, code: 'RATE_LIMITED' });
      return null;
    }
    noteWrong(address, here, now);
    logger.warn({ address }, 'Siri request with a wrong key');
    const say = 'HomeHub doesn’t know this Siri key. Make a new one in HomeHub, Settings, Siri.';
    res.status(401).json({ error: say, say, code: 'UNAUTHORIZED' });
    return null;
  }

  // "Home Wi-Fi only": Siri too, away from home.
  const where = whereOf(req);
  if (!mayUseFrom(owner.userId, where)) {
    const say = 'Your HomeHub account works only at home, on the home Wi-Fi.';
    res.status(403).json({ error: say, say, code: 'HOME_ONLY' });
    return null;
  }
  noteSeen(owner.userId, where);
  return owner;
}

/** What was said, answered as Chat answers it. */
async function answer(owner: Owner, raw: string, res: Response, via: 'dictation' | 'recording'): Promise<void> {
  // Dictation ends a sentence with a full stop: 開廚房燈。
  const text = raw.trim().replace(/[。．.!！]+$/u, '').trim().slice(0, 500);
  if (!text) {
    const say = 'I didn’t hear anything.';
    res.json({ say, asking: false, listen: 'no', heard: '' });
    return;
  }

  const who = `siri:${owner.userId}`;
  try {
    // A member's reach, whoever it is: switching and asking, not setting HomeHub up by voice.
    const result = await withActivity({ source: 'voice', userId: owner.userId, userName: owner.userName },
      () => processMessage(text, [], who, 'member'));
    logger.info({ user: owner.userName, key: owner.keyId, text, via }, 'Siri command');
    const asking = isPending(who);
    // listen: the same as asking, as words, for a Shortcut's "If … is yes" (a text match is the dependable one).
    res.json({ say: forSpeaking(result.response) || 'Done.', asking, listen: asking ? 'yes' : 'no', heard: text });
  } catch (err) {
    logger.error({ err }, 'Siri command failed');
    const say = 'HomeHub couldn’t answer that just now.';
    res.status(503).json({ error: say, say, code: 'NLP_ERROR' });
  }
}

siriRouter.post('/', async (req: Request, res: Response) => {
  const owner = signedIn(req, res);
  if (!owner) return;
  await answer(owner, typeof req.body?.text === 'string' ? req.body.text : '', res, 'dictation');
});

// ── A recording instead of dictation ─────────────────────────────
//
//   POST /api/siri/audio?lang=yue   Authorization: Bearer hhs_…   body: the recording (Shortcuts' Record Audio)
//
// Siri on iPadOS 27 hears a Shortcut's Dictate Text in Siri's own language when "Hey Siri" starts it, so a
// Cantonese command arrived as English-sounding words. A recording is heard by HomeHub's voice bridge
// instead, with its own Cantonese, Mandarin and Vietnamese models, as the voice speakers are.

// The languages a recording can be heard in, by name, from their packs (language/packs).
const RECORDING_LANGS: Record<string, string> = Object.fromEntries(LANGS.map((l) => [l, packOf(l).name]));
const MAX_RECORDING = 5 * 1024 * 1024;   // as nginx allows for /api
const HEAR_TIMEOUT_MS = 45_000;

/** Where the voice bridge hears recordings: on this computer (recordings.py). */
const bridgeUrl = () => (process.env.VOICE_RECORDING_URL ?? 'http://127.0.0.1:39501').replace(/\/+$/, '');

class HearingError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** The words in a recording, heard by the voice bridge set to `lang`. */
async function hearRecording(recording: Buffer, lang: string): Promise<string> {
  let r: globalThis.Response;
  try {
    r = await fetch(`${bridgeUrl()}/recording?lang=${encodeURIComponent(lang)}`, {
      method: 'POST',
      headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '', 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(recording),
      signal: AbortSignal.timeout(HEAR_TIMEOUT_MS),
    });
  } catch (err) {
    if ((err as Error)?.name === 'TimeoutError') {
      throw new HearingError(504, 'TOO_SLOW', 'HomeHub took too long to listen to that. Try again.');
    }
    // Nothing listening: voice control is off, still starting, or the bridge runs on another computer.
    throw new HearingError(503, 'VOICE_OFF', 'HomeHub can’t listen to recordings until voice control is on and ready, in Settings, Voice control.');
  }
  const body = await r.json().catch(() => ({})) as { text?: string; code?: string };
  if (r.ok) return typeof body.text === 'string' ? body.text : '';
  if (body.code === 'LANGUAGE_OFF') {
    throw new HearingError(409, 'LANGUAGE_OFF', `Turn on ${RECORDING_LANGS[lang]} in HomeHub, Settings, Voice control, first.`);
  }
  if (body.code === 'BAD_RECORDING') throw new HearingError(400, 'BAD_RECORDING', 'HomeHub couldn’t play that recording.');
  if (body.code === 'BUSY') throw new HearingError(503, 'BUSY', 'HomeHub is listening to another recording. Try again in a moment.');
  if (r.status === 401) logger.error('The voice bridge refused HomeHub’s internal key');
  throw new HearingError(503, 'HEARING_FAILED', 'HomeHub couldn’t listen to that just now.');
}

siriRouter.post('/audio', express.raw({ type: () => true, limit: MAX_RECORDING }), async (req: Request, res: Response) => {
  const owner = signedIn(req, res);
  if (!owner) return;
  const lang = String(req.query['lang'] ?? 'en');
  if (!Object.hasOwn(RECORDING_LANGS, lang)) {
    const say = 'The Shortcut asks for a language HomeHub doesn’t know.';
    return res.status(400).json({ error: say, say, code: 'VALIDATION_ERROR' });
  }
  const recording = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!recording.length) {
    const say = 'I didn’t hear anything.';
    return res.json({ say, asking: false, listen: 'no', heard: '' });
  }
  let text: string;
  try {
    text = await hearRecording(recording, lang);
  } catch (err) {
    if (!(err instanceof HearingError)) throw err;
    logger.warn({ user: owner.userName, lang, code: err.code }, 'Siri recording not heard');
    return res.status(err.status).json({ error: err.message, say: err.message, code: err.code });
  }
  await answer(owner, text, res, 'recording');
});

// A body that can't be read (too big, or not what its type says) is answered with words for Siri to say,
// not the app's bare 500: the Shortcut speaks `say`.
siriRouter.use((err: { status?: number; type?: string }, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err?.type === 'entity.too.large') {
    const say = 'That recording is too long for HomeHub.';
    return res.status(413).json({ error: say, say, code: 'TOO_LARGE' });
  }
  if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
    const say = 'HomeHub couldn’t read what the Shortcut sent.';
    return res.status(400).json({ error: say, say, code: 'VALIDATION_ERROR' });
  }
  next(err);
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
