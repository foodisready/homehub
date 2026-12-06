/**
 * GET /api/lyrics/now?device=<Sonos speaker id>  or  ?spotify=1
 * The lyrics of what's playing there (lyrics/lrclib.ts), with where in the song it is, so the Music page can
 * follow along. `at` is when that was, for counting on from (a playing Sonos to the moment, though it only
 * says whole seconds). `script=original|traditional` picks how lyrics in simplified characters are shown.
 * 404 when nothing is playing there.
 */
import { Router, type Request, type Response } from 'express';
import { lyricsOf, playingOnSonos, playingOnSpotify } from '../lyrics/now';
import { logger } from '../logger';

export const lyricsRouter = Router();

lyricsRouter.get('/now', async (req: Request, res: Response) => {
  try {
    const device = req.query['device'] !== undefined ? Number(req.query['device']) : undefined;
    if (device !== undefined && !Number.isInteger(device)) return res.status(400).json({ error: 'device must be a speaker’s id', code: 'VALIDATION_ERROR' });
    const song = req.query['spotify'] ? await playingOnSpotify(Number(req.user!.sub)) : await playingOnSonos(device);
    if (!song) return res.status(404).json({ error: 'Nothing is playing there.', code: 'NOT_FOUND' });
    const asked = req.query['script'] === 'original' || req.query['script'] === 'traditional' ? req.query['script'] : undefined;
    const { lyrics, script, convertible } = await lyricsOf(song, asked);
    // now: HomeHub's clock as it answers, so the app counts from `at` whatever its own clock says.
    res.json({ song, lyrics, script, convertible, at: song.at, now: Date.now() });
  } catch (err) {
    logger.warn({ err }, 'Lyrics not looked up');
    res.status(503).json({ error: 'The lyrics service didn’t answer. Try again in a moment.', code: 'LYRICS_UNREACHABLE' });
  }
});
