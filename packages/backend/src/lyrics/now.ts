/**
 * The song playing, for its lyrics: on a Sonos group (by one of its speakers, or the first playing), or on
 * the asker's own Spotify on a Google or Echo speaker. Never someone else's Spotify: what they're listening
 * to is theirs.
 */
import { getDb } from '../db';
import { soundSystem } from '../sonos/system';
import { soap, tagOf } from '../sonos/protocol';
import { connectNowPlaying } from '../spotify/connect';
import { connection } from '../spotify/spotify';
import { getVoiceSettings } from '../system/voice-bridge';
import { hasChinese } from '../language/lang';
import { isSimplified, toTraditional } from '../language/traditional';
import { findLyrics, type LyricLine, type Lyrics } from './lrclib';
import { defaultSoundKind, hasSounds, soundsFor, type SoundKind, type Sounds } from './sounds';

export interface Playing {
  where: string;
  title: string;
  artist: string | null;
  album: string | null;
  durationS: number | null;
  /** Where in the song it was at `at` (ms since 1970), and whether it's moving on. */
  positionMs: number | null;
  at: number;
  playing: boolean;
  /** This person's Spotify is playing on a phone: a line can be played again there, on their own device. */
  onPhone?: boolean;
}

const relSeconds = (xml: string): number | null => {
  const m = /^(\d+):(\d{2}):(\d{2})/.exec(tagOf(xml, 'RelTime') ?? '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

/**
 * Where a playing Sonos is, to the moment: it only says whole seconds, so it's asked again quickly until the
 * second turns over, which is when it's exactly that many seconds in (to within a request's time). Up to
 * about 1.3 s; null when it doesn't turn over (paused, or a station).
 */
export async function preciseSonosPosition(ip: string): Promise<{ positionMs: number; at: number } | null> {
  const ask = async () => { const t0 = Date.now(); const xml = await soap(ip, 'AVTransport', 'GetPositionInfo', { InstanceID: 0 }); return { s: relSeconds(xml), t0, t1: Date.now() }; };
  const first = await ask();
  if (first.s === null) return null;
  const until = Date.now() + 1300;
  let before = first;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 60));
    const now = await ask();
    if (now.s === null) return null;
    if (now.s !== before.s) {
      // It turned over between the last two answers: say, halfway, less half a request for the way back.
      return { positionMs: now.s * 1000, at: Math.round((before.t1 + now.t1) / 2 - (now.t1 - now.t0) / 4) };
    }
    before = now;
  }
  return null;
}

/** What a Sonos group plays: the one with `deviceId` in it, else the first playing, else the first with a song. */
export async function playingOnSonos(deviceId?: number): Promise<Playing | null> {
  const { groups } = await soundSystem();
  const g = deviceId !== undefined
    ? groups.find((x) => x.deviceId === deviceId || x.rooms.some((r) => r.deviceId === deviceId))
    : groups.find((x) => x.playing && x.nowPlaying.title) ?? groups.find((x) => x.nowPlaying.title);
  if (!g?.nowPlaying.title) return null;
  const n = g.nowPlaying;
  const ip = g.playing && n.durationS ? (getDb().prepare('SELECT ip FROM devices WHERE id = ?').get(g.deviceId) as { ip: string } | undefined)?.ip : undefined;
  const precise = ip ? await preciseSonosPosition(ip).catch(() => null) : null;
  return {
    where: g.rooms.map((r) => r.name).join(', '), title: n.title!, artist: n.artist, album: n.album, durationS: n.durationS ?? null,
    positionMs: precise?.positionMs ?? (n.positionS !== undefined ? n.positionS * 1000 : null), at: precise?.at ?? Date.now(), playing: g.playing,
  };
}

/** What this person's own Spotify plays, if anything. */
export async function playingOnSpotify(userId: number): Promise<Playing | null> {
  if (!connection(userId).connected) return null;
  const now = await connectNowPlaying(userId);
  if (!now?.item?.title) return null;
  return {
    where: now.device.name, title: now.item.title, artist: now.item.artist, album: now.album ?? null,
    durationS: now.durationMs ? now.durationMs / 1000 : null, positionMs: now.positionMs ?? null, at: Date.now(), playing: now.playing,
    onPhone: now.device.type === 'Smartphone',
  };
}

export type Script = 'traditional' | 'original';

/**
 * Lyrics in simplified characters are shown in traditional when the song is named in traditional
 * (真的愛妳), or the household speaks Cantonese and not Mandarin. `convertible`: there's a choice to offer.
 */
export function scriptFor(song: Playing, lyrics: Lyrics | null, asked?: Script): { script: Script; convertible: boolean } {
  const text = lyrics ? [...(lyrics.synced ?? []).map((l) => l.text), lyrics.plain ?? ''].join('\n') : '';
  const convertible = isSimplified(text);
  if (!convertible) return { script: 'original', convertible };
  if (asked) return { script: asked, convertible };
  const titleTraditional = hasChinese(song.title) && !isSimplified(song.title);
  const langs = getVoiceSettings().languages;
  const cantonese = langs.includes('yue') && !langs.includes('zh');
  return { script: titleTraditional || cantonese ? 'traditional' : 'original', convertible };
}

function inTraditional(l: Lyrics): Lyrics {
  const line = (x: LyricLine): LyricLine => ({ ...x, text: toTraditional(x.text), ...(x.words ? { words: x.words.map((w) => ({ ...w, text: toTraditional(w.text) })) } : {}) });
  return { ...l, title: toTraditional(l.title), artist: toTraditional(l.artist), synced: l.synced?.map(line) ?? null, plain: l.plain ? toTraditional(l.plain) : null };
}

/**
 * The lyrics of what's playing, in the script to show; `lyrics` is null when LRCLIB doesn't have them.
 * `sounds`: how each Chinese character is said (lyrics/sounds.ts), as asked, else the household's way;
 * 'off' for none. `soundsOffered`: the lyrics have Chinese in them, so there's a choice to offer.
 */
export async function lyricsOf(song: Playing, asked?: Script, sounds?: SoundKind | 'off'): Promise<{
  song: Playing; lyrics: Lyrics | null; script: Script; convertible: boolean; sounds: Sounds | null; soundsOffered: boolean;
}> {
  const found = await findLyrics({ title: song.title, artist: song.artist, album: song.album, durationS: song.durationS });
  const { script, convertible } = scriptFor(song, found, asked);
  const lyrics = found && script === 'traditional' ? inTraditional(found) : found;
  const soundsOffered = hasSounds(found);
  const kind = sounds === 'off' || !found || !soundsOffered ? null : sounds ?? defaultSoundKind(found);
  return {
    song, lyrics, script, convertible, soundsOffered,
    sounds: kind && found && lyrics ? soundsFor(found, lyrics, kind, () => inTraditional(found)) : null,
  };
}

/** How much before a line's time to start it again, so its first word isn't clipped. */
export const REPLAY_LEAD_MS = 300;

/** Where to jump to play timed line `index` again; null when it isn't a timed line with words. */
export function replayFrom(lyrics: Lyrics | null, index: number): number | null {
  const line = lyrics?.synced?.[index];
  return line && line.text.trim() ? Math.max(0, line.at - REPLAY_LEAD_MS) : null;
}
