/**
 * "Show the lyrics", 睇吓歌詞, 看歌词, "lời bài hát": the lyrics of what's playing (lyrics/), in Chat, in the
 * language asked. Only read: nothing is played or changed. On a Sonos speaker, else the asker's own Spotify.
 */
import { chineseLang, VIETNAMESE_LETTERS } from '../language/lang';
import { say } from '../messages/say';
import { hasChinese } from './native-commands';
import { userIdOf } from './help';
import { lyricsOf, playingOnSonos, playingOnSpotify } from '../lyrics/now';
import type { Lang } from './confirm';
import type { ActionTaken } from './nlp.service';

const EN = /^(?:(?:can you |please )?(?:show|give|get|display|bring up|pull up|find)(?: me)? |what are |what's |whats )?(?:the )?(?:song(?:'s|s)? )?lyrics(?: (?:of|for|to) (?:this|the|that|what's playing)(?: song)?)?(?: please)?$/;
// Short, about 歌詞 or 歌词, and not a command to play (播…, 唱…, 放…), which music.ts reads.
const ZH_PLAY = /^(?:喺|在|去)?.{0,4}?(?:播放|播|唱|放)(?!緊|紧)/;
const VI = /^(?:(?:cho (?:tôi|em|con|mình) )?(?:xem|hiện|mở|tìm) )?(?:lời (?:bài )?hát|lời nhạc)(?: (?:bài này|của bài này|đang phát))?$/;

/** The language "show the lyrics" was asked in, or null when it isn't that. */
export function readLyricsQuestion(text: string, heard: Lang | null = null): Lang | null {
  const raw = text.trim().replace(/[\s.!?。！？～~]+$/u, '');
  if (!raw || raw.length > 40) return null;
  if (hasChinese(raw)) {
    const t = raw.replace(/\s+/g, '');
    return /歌詞|歌词/.test(t) && t.length <= 15 && !ZH_PLAY.test(t) ? chineseLang(t, heard) : null;
  }
  const lower = raw.toLowerCase().replace(/[’]/g, "'");
  if (VIETNAMESE_LETTERS.test(raw)) return VI.test(lower) ? 'vi' : null;
  return EN.test(lower) ? 'en' : null;
}

/** The lyrics as Chat shows them: a line each, timed ones without their times, no blank runs. */
function linesOf(l: { synced: { text: string }[] | null; plain: string | null }): string {
  const lines = l.synced ? l.synced.map((x) => x.text) : (l.plain ?? '').split(/\r?\n/);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function runLyricsQuestion(text: string, who: string): Promise<{ response: string; actions: ActionTaken[] } | null> {
  const lang = readLyricsQuestion(text);
  if (!lang) return null;
  const action = (result: Record<string, unknown>): ActionTaken[] => [{ tool: 'lyrics', args: {}, result }];
  try {
    const me = userIdOf(who);
    const song = await playingOnSonos().then((s) => (s?.playing ? s : null)).catch(() => null)
      ?? (me !== null ? await playingOnSpotify(me).catch(() => null) : null)
      ?? await playingOnSonos().catch(() => null);
    if (!song) return { response: say('lyrics.nothing_playing', lang), actions: action({ found: false }) };
    const { lyrics } = await lyricsOf(song);
    if (!lyrics) return { response: say('lyrics.not_found', lang, { title: song.title }), actions: action({ found: false, title: song.title }) };
    if (lyrics.instrumental && !lyrics.synced && !lyrics.plain) return { response: say('lyrics.instrumental', lang, { title: song.title }), actions: action({ found: true, title: song.title }) };
    const head = say('lyrics.header', lang, { title: song.title, artist: song.artist, where: song.where });
    return { response: `${head}\n\n${linesOf(lyrics)}\n\n${say('lyrics.source', lang)}`, actions: action({ success: true, title: song.title }) };
  } catch {
    return { response: say('lyrics.unreachable', lang), actions: action({ error: 'lyrics service unreachable' }) };
  }
}
