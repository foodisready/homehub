/**
 * GET /api/lyrics/now?device=<Sonos speaker id>  or  ?spotify=1
 * The lyrics of what's playing there (lyrics/lrclib.ts), with where in the song it is, so the Music page can
 * follow along. `at` is when that was, for counting on from (a playing Sonos to the moment, though it only
 * says whole seconds). `script=original|traditional` picks how lyrics in simplified characters are shown;
 * `sounds=jyutping|pinyin|off` how each Chinese character is said, over it (lyrics/sounds.ts).
 * 404 when nothing is playing there.
 *
 * POST /api/lyrics/explain  { device? | spotify?, script?, title, index, lang, sounds? }
 * Line `index` of what's playing there explained by Claude in `lang` (lyrics/explain.ts): the line is taken
 * from its lyrics here, so only song lines reach Claude. 409 when there's no Claude to ask or the song changed,
 * 429 past a person's hourly cap.
 *
 * POST /api/lyrics/replay  { title, index, lang }
 * Plays timed line `index` again, on this person's own Spotify when it's playing on a phone: never a speaker
 * in the house. 409 when it isn't on a phone or the song changed.
 */
import { Router, type Request, type Response } from 'express';
import { lyricsOf, playingOnSonos, playingOnSpotify, replayFrom } from '../lyrics/now';
import { connectNowPlaying, connectSeek } from '../spotify/connect';
import { SOUND_KINDS, type SoundKind } from '../lyrics/sounds';
import { ExplainError, explainLine } from '../lyrics/explain';
import { explainKey } from '../nlp/ai-choice';
import { getVoiceSettings } from '../system/voice-bridge';
import { LANGS, type Lang } from '../language/lang';
import { say } from '../messages/say';
import { logger } from '../logger';

export const lyricsRouter = Router();

lyricsRouter.get('/now', async (req: Request, res: Response) => {
  try {
    const device = req.query['device'] !== undefined ? Number(req.query['device']) : undefined;
    if (device !== undefined && !Number.isInteger(device)) return res.status(400).json({ error: 'device must be a speaker’s id', code: 'VALIDATION_ERROR' });
    const song = req.query['spotify'] ? await playingOnSpotify(Number(req.user!.sub)) : await playingOnSonos(device);
    if (!song) return res.status(404).json({ error: 'Nothing is playing there.', code: 'NOT_FOUND' });
    const asked = req.query['script'] === 'original' || req.query['script'] === 'traditional' ? req.query['script'] : undefined;
    const s = String(req.query['sounds'] ?? '');
    const sounds = s === 'off' ? 'off' : (SOUND_KINDS as readonly string[]).includes(s) ? s as SoundKind : undefined;
    const found = await lyricsOf(song, asked, sounds);
    // now: HomeHub's clock as it answers, so the app counts from `at` whatever its own clock says.
    // explain: a line can be explained (there's a Claude key); languages: the household's, to explain in.
    // replay: a line can be played again on the person's own phone (POST /replay).
    res.json({ ...found, explain: !!explainKey(), replay: !!song.onPhone && !!found.lyrics?.synced, languages: getVoiceSettings().languages, at: song.at, now: Date.now() });
  } catch (err) {
    logger.warn({ err }, 'Lyrics not looked up');
    res.status(503).json({ error: 'The lyrics service didn’t answer. Try again in a moment.', code: 'LYRICS_UNREACHABLE' });
  }
});

/** Where to look for what's playing, as GET /now takes it. */
async function playingFor(req: Request, where: Record<string, unknown>) {
  if (where['spotify']) return playingOnSpotify(Number(req.user!.sub));
  const device = where['device'] !== undefined && where['device'] !== null ? Number(where['device']) : undefined;
  if (device !== undefined && !Number.isInteger(device)) return null;
  return playingOnSonos(device);
}

/** The nearest line with words before (-1) or after (1) line i. */
function beside(lines: string[], i: number, dir: 1 | -1): string | null {
  for (let k = i + dir; k >= 0 && k < lines.length; k += dir) if (lines[k].trim()) return lines[k].trim();
  return null;
}

// Only lines of what's playing, taken from its lyrics here: never text sent to be passed on to Claude.
lyricsRouter.post('/explain', async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const lang = (LANGS as readonly unknown[]).includes(b['lang']) ? b['lang'] as Lang : null;
  const index = typeof b['index'] === 'number' && Number.isInteger(b['index']) && b['index'] >= 0 ? b['index'] : null;
  if (!lang || index === null || typeof b['title'] !== 'string') return res.status(400).json({ error: 'title, index and lang (en, yue, zh or vi) are needed', code: 'VALIDATION_ERROR' });
  const sounds = (SOUND_KINDS as readonly unknown[]).includes(b['sounds']) ? b['sounds'] as SoundKind : null;
  const script = b['script'] === 'original' || b['script'] === 'traditional' ? b['script'] : undefined;
  try {
    const song = await playingFor(req, b);
    const { lyrics } = song ? await lyricsOf(song, script, 'off') : { lyrics: null };
    const lines = lyrics?.synced ? lyrics.synced.map((l) => l.text) : lyrics?.plain?.split('\n') ?? [];
    const line = lines[index]?.trim();
    if (!lyrics || lyrics.title !== b['title'] || !line) return res.status(409).json({ error: say('lyrics.explain.song_changed', lang), code: 'SONG_CHANGED' });
    const explained = await explainLine({ title: lyrics.title, artist: lyrics.artist || null, line, before: beside(lines, index, -1), after: beside(lines, index, 1), lang, sounds }, `user:${req.user!.sub}`);
    res.json({ line, lang, ...explained });
  } catch (err) {
    const reason = err instanceof ExplainError ? err.reason : 'failed';
    if (reason === 'failed') logger.warn({ err: (err as Error).message }, 'Lyrics line not explained');
    const id = ({ no_claude: 'lyrics.explain.no_claude', over_limit: 'lyrics.explain.over_limit', too_many: 'lyrics.explain.too_many', failed: 'lyrics.explain.failed' } as const)[reason];
    res.status(reason === 'failed' ? 503 : reason === 'too_many' ? 429 : 409).json({ error: say(id, lang), code: reason.toUpperCase() });
  }
});

// Only on the person's own Spotify, and only when that's a phone: a line played again never surprises a room.
lyricsRouter.post('/replay', async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const lang = (LANGS as readonly unknown[]).includes(b['lang']) ? b['lang'] as Lang : 'en';
  const index = typeof b['index'] === 'number' && Number.isInteger(b['index']) && b['index'] >= 0 ? b['index'] : null;
  if (index === null || typeof b['title'] !== 'string') return res.status(400).json({ error: 'title and index are needed', code: 'VALIDATION_ERROR' });
  const script = b['script'] === 'original' || b['script'] === 'traditional' ? b['script'] : undefined;
  const userId = Number(req.user!.sub);
  try {
    const song = await playingOnSpotify(userId);
    if (!song?.onPhone) return res.status(409).json({ error: say('lyrics.replay.not_phone', lang), code: 'NOT_ON_PHONE' });
    const { lyrics } = await lyricsOf(song, script, 'off');
    const from = lyrics && lyrics.title === b['title'] ? replayFrom(lyrics, index) : null;
    if (from === null) return res.status(409).json({ error: say('lyrics.explain.song_changed', lang), code: 'SONG_CHANGED' });
    // Asked again just before the jump, so it lands on the phone it was checked on.
    const now = await connectNowPlaying(userId);
    if (!now || now.device.type !== 'Smartphone' || now.item?.title !== song.title) return res.status(409).json({ error: say('lyrics.replay.not_phone', lang), code: 'NOT_ON_PHONE' });
    await connectSeek(userId, now.device.id, from);
    res.json({ positionMs: from });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Lyrics line not played again');
    res.status(503).json({ error: say('lyrics.replay.failed', lang), code: 'FAILED' });
  }
});
