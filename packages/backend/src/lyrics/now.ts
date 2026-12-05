/**
 * The song playing, for its lyrics: on a Sonos group (by one of its speakers, or the first playing), or on
 * the asker's own Spotify on a Google or Echo speaker. Never someone else's Spotify: what they're listening
 * to is theirs.
 */
import { soundSystem } from '../sonos/system';
import { connectNowPlaying } from '../spotify/connect';
import { connection } from '../spotify/spotify';
import { findLyrics, type Lyrics } from './lrclib';

export interface Playing {
  where: string;
  title: string;
  artist: string | null;
  album: string | null;
  durationS: number | null;
  /** Where in the song it was when asked, and whether it's moving on. */
  positionMs: number | null;
  playing: boolean;
}

/** What a Sonos group plays: the one with `deviceId` in it, else the first playing, else the first with a song. */
export async function playingOnSonos(deviceId?: number): Promise<Playing | null> {
  const { groups } = await soundSystem();
  const g = deviceId !== undefined
    ? groups.find((x) => x.deviceId === deviceId || x.rooms.some((r) => r.deviceId === deviceId))
    : groups.find((x) => x.playing && x.nowPlaying.title) ?? groups.find((x) => x.nowPlaying.title);
  if (!g?.nowPlaying.title) return null;
  const n = g.nowPlaying;
  return {
    where: g.rooms.map((r) => r.name).join(', '), title: n.title!, artist: n.artist, album: n.album, durationS: n.durationS ?? null,
    positionMs: n.positionS !== undefined ? n.positionS * 1000 : null, playing: g.playing,
  };
}

/** What this person's own Spotify plays, if anything. */
export async function playingOnSpotify(userId: number): Promise<Playing | null> {
  if (!connection(userId).connected) return null;
  const now = await connectNowPlaying(userId);
  if (!now?.item?.title) return null;
  return {
    where: now.device.name, title: now.item.title, artist: now.item.artist, album: now.album ?? null,
    durationS: now.durationMs ? now.durationMs / 1000 : null, positionMs: now.positionMs ?? null, playing: now.playing,
  };
}

/** The lyrics of what's playing; `lyrics` is null when LRCLIB doesn't have them. */
export async function lyricsOf(song: Playing): Promise<{ song: Playing; lyrics: Lyrics | null }> {
  return { song, lyrics: await findLyrics({ title: song.title, artist: song.artist, album: song.album, durationS: song.durationS }) };
}
