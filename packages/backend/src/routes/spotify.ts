import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth';
import { logger } from '../logger';
import {
  SpotifyError, clientId, connection, disconnect, finishSignIn, addToPlaylist, isSaved, library, ownPlaylists, recent, redirectUriFor, saveToLibrary, search, setClientId, signInUrl,
} from '../spotify/spotify';
import { connectControl, connectNowPlaying, connectPlay, connectWake, type ConnectOp } from '../spotify/connect';
import { homeSpeakers } from '../nlp/music';

/** Spotify search and library for the Sonos picker, at /api/spotify (spotify/spotify.ts). */
export const spotifyRouter = Router();

const userOf = (req: Request) => Number(req.user!.sub);

function failed(res: Response, err: unknown): void {
  if (err instanceof SpotifyError) { res.status(err.status).json({ error: err.message, code: err.code }); return; }
  logger.warn({ reason: (err as Error).message }, 'Spotify request failed');
  res.status(502).json({ error: 'Spotify didn’t answer as expected. Try again.', code: 'FAILED' });
}

/** GET /api/spotify — is Spotify set up here, and is this person connected? Admins also get the Client ID. */
spotifyRouter.get('/', (req: Request, res: Response) => {
  res.json({ ...connection(userOf(req)), ...(req.user?.role === 'admin' ? { clientId: clientId() } : {}) });
});

/** PUT /api/spotify/client { clientId } — the household's Spotify app (admin). Empty removes it. */
spotifyRouter.put('/client', requireAdmin, (req: Request, res: Response) => {
  const id = (req.body ?? {}).clientId;
  if (typeof id !== 'string') return res.status(400).json({ error: 'clientId must be text', code: 'VALIDATION_ERROR' });
  try {
    setClientId(id);
    logger.info({ by: req.user?.sub, set: !!id.trim() }, 'Spotify Client ID changed');
    res.json({ ...connection(userOf(req)), clientId: clientId() });
  } catch (err) { failed(res, err); }
});

/** POST /api/spotify/sign-in { origin } — where to send this person to sign in to Spotify. */
spotifyRouter.post('/sign-in', (req: Request, res: Response) => {
  const origin = (req.body ?? {}).origin;
  const redirect = typeof origin === 'string' ? redirectUriFor(origin) : null;
  if (!redirect) {
    return res.status(400).json({ error: 'Spotify only signs in on an https address. Open HomeHub from its address starting with https:// (the Tailscale one), then connect.', code: 'NEEDS_HTTPS' });
  }
  try { res.json({ url: signInUrl(userOf(req), redirect) }); } catch (err) { failed(res, err); }
});

/** POST /api/spotify/callback { code, state } — finishes the sign-in Spotify sent back. */
spotifyRouter.post('/callback', async (req: Request, res: Response) => {
  const { code, state } = (req.body ?? {}) as { code?: unknown; state?: unknown };
  if (typeof code !== 'string' || typeof state !== 'string' || code.length > 2000 || state.length > 100) {
    return res.status(400).json({ error: 'That isn’t a Spotify sign-in.', code: 'VALIDATION_ERROR' });
  }
  try { res.json({ connected: true, name: await finishSignIn(userOf(req), code, state) }); } catch (err) { failed(res, err); }
});

/** DELETE /api/spotify — disconnects this person's Spotify from HomeHub. */
spotifyRouter.delete('/', (req: Request, res: Response) => {
  disconnect(userOf(req));
  logger.info({ userId: userOf(req) }, 'Spotify disconnected');
  res.json(connection(userOf(req)));
});

/** GET /api/spotify/search?q= — songs, albums and playlists. */
spotifyRouter.get('/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q || q.length > 200) return res.status(400).json({ error: 'Type what to search for.', code: 'VALIDATION_ERROR' });
  try { res.json(await search(userOf(req), q)); } catch (err) { failed(res, err); }
});

/** POST /api/spotify/save { uri } — a song, album or playlist into this person's Spotify library. */
spotifyRouter.post('/save', async (req: Request, res: Response) => {
  const uri = typeof req.body?.uri === 'string' ? req.body.uri.trim() : '';
  if (!uri) return res.status(400).json({ error: '`uri` is required', code: 'VALIDATION_ERROR' });
  try { res.json(await saveToLibrary(userOf(req), uri)); } catch (err) { failed(res, err); }
});

/** GET /api/spotify/saved?uri= — { saved } whether it's in this person's library (a song: Liked songs). */
spotifyRouter.get('/saved', async (req: Request, res: Response) => {
  const uri = typeof req.query.uri === 'string' ? req.query.uri.trim() : '';
  if (!uri) return res.status(400).json({ error: '`uri` is required', code: 'VALIDATION_ERROR' });
  try { res.json({ saved: await isSaved(userOf(req), uri) }); } catch (err) { failed(res, err); }
});

/** GET /api/spotify/own-playlists — the playlists this person can add a song to. */
spotifyRouter.get('/own-playlists', async (req: Request, res: Response) => {
  try { res.json(await ownPlaylists(userOf(req))); } catch (err) { failed(res, err); }
});

/** POST /api/spotify/playlist-add { playlist, uri } — a song onto the end of one of their playlists. */
spotifyRouter.post('/playlist-add', async (req: Request, res: Response) => {
  const playlist = typeof req.body?.playlist === 'string' ? req.body.playlist.trim() : '';
  const uri = typeof req.body?.uri === 'string' ? req.body.uri.trim() : '';
  if (!playlist || !uri) return res.status(400).json({ error: '`playlist` and `uri` are required', code: 'VALIDATION_ERROR' });
  try { res.json(await addToPlaylist(userOf(req), playlist, uri)); } catch (err) { failed(res, err); }
});

/** GET /api/spotify/library/:what?offset= — recent (played lately), playlists, liked (songs) or albums, 50 at a time. */
spotifyRouter.get('/library/:what', async (req: Request, res: Response) => {
  const what = req.params.what;
  if (what === 'recent') {
    try { return res.json(await recent(userOf(req))); } catch (err) { return failed(res, err); }
  }
  if (what !== 'playlists' && what !== 'liked' && what !== 'albums') return res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  const raw = typeof req.query.offset === 'string' ? req.query.offset : '0';
  const offset = /^\d{1,6}$/.test(raw) ? Number(raw) : 0;
  try { res.json(await library(userOf(req), what, offset)); } catch (err) { failed(res, err); }
});

// ── Google and Echo speakers, through Spotify (spotify/connect.ts) ──

const PLAYABLE = /^spotify:(?:track|album|playlist|artist):[A-Za-z0-9]{1,64}$/;
const OPS: readonly ConnectOp[] = ['resume', 'pause', 'next', 'previous', 'volume'];

/**
 * What HomeHub last started on a speaker, for each person, until Spotify says it's playing there. Spotify can
 * be slow to, or not do it at all: music started on the Office Display played, while Spotify kept saying the
 * account was on the Alexa group, paused, for minutes (2026-12-10). Meanwhile the page says it's waiting, and
 * ↻ moves nothing, which would stop the music Spotify has lost track of.
 */
const started = new Map<number, { deviceId: string; at: number }>();
export const STARTED_HOLD_MS = 5 * 60_000;
/** For tests. */
export function forgetStarted(): void { started.clear(); }

function startedFor(userId: number, now: { deviceId: string } | null): { deviceId: string; at: number } | null {
  const s = started.get(userId);
  if (!s) return null;
  if (Date.now() - s.at > STARTED_HOLD_MS || now?.deviceId === s.deviceId) { started.delete(userId); return null; }
  return s;
}

/** The speakers and what's playing, with what HomeHub started that Spotify hasn't said yet (`started`). */
async function speakersFor(userId: number) {
  const l = await homeSpeakers(userId);
  const s = startedFor(userId, l.now);
  return s ? { ...l, started: { deviceId: s.deviceId, at: new Date(s.at).toISOString() } } : l;
}

/** One of this person's home speakers by Spotify's id, as listed now; else answered 404 and null. */
async function speakerFor(req: Request, res: Response) {
  const { speakers } = await homeSpeakers(userOf(req));
  const d = speakers.find((s) => s.id === req.params.id);
  if (!d) res.status(404).json({ error: 'That speaker isn’t available to Spotify right now. Play something on it once from the Spotify app, then try again.', code: 'NOT_FOUND' });
  return d ?? null;
}

/** GET /api/spotify/speakers — this person's Google and Echo speakers in their Spotify, and what's playing on one. */
spotifyRouter.get('/speakers', async (req: Request, res: Response) => {
  try { res.json(await speakersFor(userOf(req))); } catch (err) { failed(res, err); }
});

/** POST /api/spotify/speakers/:id/play { uri } — a song, album, playlist or artist on that speaker. */
spotifyRouter.post('/speakers/:id/play', async (req: Request, res: Response) => {
  const uri = typeof req.body?.uri === 'string' ? req.body.uri.trim() : '';
  if (!PLAYABLE.test(uri)) return res.status(400).json({ error: 'Choose a song, album or playlist.', code: 'VALIDATION_ERROR' });
  try {
    const d = await speakerFor(req, res);
    if (!d) return;
    await connectPlay(userOf(req), d.id, uri);
    started.set(userOf(req), { deviceId: d.id, at: Date.now() });
    logger.info({ device: d.name, uri, by: req.user?.sub }, 'Music started on a Spotify speaker from the Music page');
    res.json(await speakersFor(userOf(req)));
  } catch (err) { failed(res, err); }
});

/** POST /api/spotify/speakers/:id/control { op, level? } — resume, pause, next, previous, or volume (level 0–100). */
spotifyRouter.post('/speakers/:id/control', async (req: Request, res: Response) => {
  const { op, level } = (req.body ?? {}) as { op?: unknown; level?: unknown };
  if (!OPS.includes(op as ConnectOp)) return res.status(400).json({ error: `op must be one of ${OPS.join(', ')}`, code: 'VALIDATION_ERROR' });
  if (op === 'volume' && !(typeof level === 'number' && Number.isInteger(level) && level >= 0 && level <= 100)) {
    return res.status(400).json({ error: 'level must be a whole number from 0 to 100', code: 'VALIDATION_ERROR' });
  }
  try {
    const d = await speakerFor(req, res);
    if (!d) return;
    if (op === 'volume' && d.volume === null) return res.status(409).json({ error: 'Spotify can’t change that speaker’s volume.', code: 'FAILED' });
    await connectControl(userOf(req), d.id, op as ConnectOp, op === 'volume' ? level as number : undefined);
    res.json(await speakersFor(userOf(req)));
  } catch (err) { failed(res, err); }
});

/**
 * POST /api/spotify/speakers/:id/wake — the Music card's ↻: when nothing is playing, moves this person's
 * Spotify to the speaker without playing, which unsticks Spotify's record of where they're playing. While
 * something plays, does nothing, so music is never moved or started; nor in the minutes after HomeHub started
 * music that Spotify hasn't said is playing (`held`). Answers as GET /speakers, with `woke`.
 */
spotifyRouter.post('/speakers/:id/wake', async (req: Request, res: Response) => {
  try {
    const d = await speakerFor(req, res);
    if (!d) return;
    const before = await speakersFor(userOf(req));
    const held = 'started' in before;
    const now = held ? null : await connectNowPlaying(userOf(req));
    const woke = !held && !now?.playing;
    if (woke) await connectWake(userOf(req), d.id);
    res.json({ ...(woke ? await speakersFor(userOf(req)) : before), woke, ...(held ? { held: true } : {}) });
  } catch (err) { failed(res, err); }
});
