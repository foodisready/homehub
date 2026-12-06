/**
 * GET /api/lyrics/now?device=<Sonos speaker id>  or  ?spotify=1
 * The lyrics of what's playing there (lyrics/lrclib.ts), with where in the song it is, so the Music page can
 * follow along. `at` is when that was, for counting on from (a playing Sonos to the moment, though it only
 * says whole seconds). `script=original|traditional` picks how lyrics in simplified characters are shown;
 * `sounds=jyutping|pinyin|off` how each Chinese character is said, over it (lyrics/sounds.ts).
 * 404 when nothing is playing there.
 *
 * POST /api/lyrics/explain  { title, artist?, line, before?, after?, lang, sounds? }
 * One line explained by Claude in `lang` (lyrics/explain.ts). 409 when there's no Claude to ask.
 */
import { Router, type Request, type Response } from 'express';
import { lyricsOf, playingOnSonos, playingOnSpotify } from '../lyrics/now';
import { SOUND_KINDS, type SoundKind } from '../lyrics/sounds';
import { ExplainError, explainLine } from '../lyrics/explain';
import { claudeKey } from '../nlp/ai-choice';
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
    res.json({ ...found, explain: !!claudeKey(), languages: getVoiceSettings().languages, at: song.at, now: Date.now() });
  } catch (err) {
    logger.warn({ err }, 'Lyrics not looked up');
    res.status(503).json({ error: 'The lyrics service didn’t answer. Try again in a moment.', code: 'LYRICS_UNREACHABLE' });
  }
});

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);

lyricsRouter.post('/explain', async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const lang = (LANGS as readonly unknown[]).includes(b['lang']) ? b['lang'] as Lang : null;
  const title = text(b['title'], 300), line = text(b['line'], 400);
  if (!lang || !title || !line) return res.status(400).json({ error: 'title, line and lang (en, yue, zh or vi) are needed', code: 'VALIDATION_ERROR' });
  const sounds = (SOUND_KINDS as readonly unknown[]).includes(b['sounds']) ? b['sounds'] as SoundKind : null;
  try {
    const explained = await explainLine({ title, artist: text(b['artist'], 300), line, before: text(b['before'], 400), after: text(b['after'], 400), lang, sounds });
    res.json({ line, lang, ...explained });
  } catch (err) {
    const reason = err instanceof ExplainError ? err.reason : 'failed';
    if (reason === 'failed') logger.warn({ err: (err as Error).message }, 'Lyrics line not explained');
    const id = reason === 'no_claude' ? 'lyrics.explain.no_claude' : reason === 'over_limit' ? 'lyrics.explain.over_limit' : 'lyrics.explain.failed';
    res.status(reason === 'failed' ? 503 : 409).json({ error: say(id, lang), code: reason.toUpperCase() });
  }
});
