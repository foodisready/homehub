/**
 * Lyrics for a song, from LRCLIB (lrclib.net): a free, open lyrics database, no account or key, with lyrics
 * timed to the music for many songs. Looked up only when someone asks to see them; only the song's title,
 * artist, album and length are sent. Kept in memory for a while, never stored (docs: USER_GUIDE "Lyrics").
 *
 * Found by an exact match and by its title together: the artist often doesn't match across scripts (Spotify's
 * "Hacken Lee" is LRCLIB's 李克勤), so the song's length picks the right recording, and timed lyrics win.
 * When the artist does match, their own recordings come first, and among those, words of their own over words
 * copied from another singer's version: LRCLIB has 譚詠麟 and 關淑怡's Cantonese 明天你是否依然愛我 under both
 * its Cantonese words and 童安格's Mandarin ones, at the same length (2026-12-10).
 */
import { logger } from '../logger';
import { toTraditional } from '../language/traditional';

/** A word (or a character) with when it's sung, when LRCLIB has word timing ("enhanced" lyrics). */
export interface LyricWord { at: number; text: string }
export interface LyricLine { at: number; text: string; words?: LyricWord[] }
export interface Lyrics {
  title: string;
  artist: string;
  /** Timed lines, when LRCLIB has them (at: milliseconds into the song). */
  synced: LyricLine[] | null;
  /** The words, when there are no timed lines. */
  plain: string | null;
  instrumental: boolean;
  source: 'LRCLIB';
}
export interface SongAsked { title: string; artist?: string | null; album?: string | null; durationS?: number | null }

interface Found { id: number; trackName: string; artistName: string; albumName?: string | null; duration?: number | null; instrumental?: boolean; plainLyrics?: string | null; syncedLyrics?: string | null }

const BASE = process.env.LRCLIB_URL ?? 'https://lrclib.net';
// LRCLIB asks apps to say who they are; no personal details.
const AGENT = 'HomeHub (https://github.com/foodisready/homehub)';
const TIMEOUT_MS = 6_000;
const KEEP_MS = 24 * 3600_000, KEEP_MISS_MS = 3600_000, MAX_KEPT = 200;
/** How far a recording's length may be from the one playing (live versions and covers differ more). */
const CLOSE_S = 4;

const kept = new Map<string, { at: number; lyrics: Lyrics | null }>();

const ms = (m: string, s: string, f?: string) => (Number(m) * 60 + Number(s)) * 1000 + (f ? Number(f.padEnd(3, '0').slice(0, 3)) : 0);

/**
 * "[01:23.45] words" lines; null when there are none. Word timing ("[00:12.00]<00:12.00>春<00:12.40>風…")
 * comes with each line's words, when it's there.
 */
export function parseLrc(lrc: string | null | undefined): LyricLine[] | null {
  if (!lrc) return null;
  const out: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const times = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!times.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    const words: LyricWord[] = [];
    for (const w of body.matchAll(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g)) if (w[4]) words.push({ at: ms(w[1], w[2], w[3]), text: w[4] });
    const text = body.replace(/<[^>]*>/g, '').trim();
    for (const t of times) out.push({ at: ms(t[1], t[2], t[3]), text, ...(words.length ? { words } : {}) });
  }
  out.sort((a, b) => a.at - b.at);
  return out.length ? out : null;
}

function asLyrics(f: Found): Lyrics {
  return {
    title: f.trackName, artist: f.artistName, synced: parseLrc(f.syncedLyrics),
    plain: f.plainLyrics?.trim() || null, instrumental: !!f.instrumental, source: 'LRCLIB',
  };
}

async function get<T>(path: string, query: Record<string, string>): Promise<T | null> {
  const url = `${BASE}${path}?${new URLSearchParams(query)}`;
  const res = await fetch(url, { headers: { 'user-agent': AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB answered ${res.status}`);
  return await res.json() as T;
}

/** Each name in an artist line ("譚詠麟 & 關淑怡", "譚詠麟.關淑怡", "A, B feat. C"), in one script, for matching. */
export function artistNames(artist: string | null | undefined): Set<string> {
  const out = new Set<string>();
  // A dot between Chinese names joins two singers (譚詠麟.關淑怡); in "Dr. Dre" it's part of the name.
  const line = toTraditional(artist ?? '').toLowerCase().replace(/(?<=\p{Script=Han})\s*[.·．・]\s*(?=\p{Script=Han})/gu, '&');
  for (const n of line.split(/\s*(?:[&,，、;；\/＆+]|\bfeat\.|\bfeat\b|\bft\.|\band\b|\bwith\b)\s*/)) {
    const name = n.replace(/\s+/g, '');
    if (name) out.add(name);
  }
  return out;
}
const sameArtist = (a: Set<string>, b: Set<string>) => [...a].some((n) => b.has(n));

/** Two-character pieces of the words, in one script, letters and characters only: to tell copied words apart. */
function pieces(f: Found): Set<string> {
  const text = toTraditional((f.syncedLyrics || f.plainLyrics || '').replace(/\[[^\]]*\]|<[^>]*>/g, '')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const out = new Set<string>();
  for (let i = 0; i + 1 < text.length; i++) out.add(text.slice(i, i + 2));
  return out;
}
/** Mostly the same words: most of the shorter one's pieces are in the other. */
export function sameWords(a: Found, b: Found): boolean {
  const pa = pieces(a), pb = pieces(b);
  const [small, big] = pa.size <= pb.size ? [pa, pb] : [pb, pa];
  if (small.size < 8) return false;
  let shared = 0;
  for (const x of small) if (big.has(x)) shared++;
  return shared / small.size >= 0.5;
}

/**
 * The best of what was found: the length closest to the one playing, timed lyrics first. When some are by the
 * artist playing (or on the album playing), only theirs; and when theirs disagree, the words no other artist has, over words that are
 * another singer's version copied in.
 */
export function pick(found: Found[], song: SongAsked): Found | null {
  const usable = found.filter((f) => f.syncedLyrics || f.plainLyrics || f.instrumental);
  const d = song.durationS ?? null;
  let near = d ? usable.filter((f) => typeof f.duration === 'number' && Math.abs(f.duration - d) <= CLOSE_S) : usable;
  if (!near.length) return null;
  // The singer, by name, or by the album playing when their name is in another script ("Alan Tam").
  const playing = artistNames(song.artist);
  const album = (a: string | null | undefined) => toTraditional(a ?? '').toLowerCase().replace(/\s+/g, '');
  if (song.album) {
    const playingAlbum = album(song.album);
    for (const f of usable) {
      const names = artistNames(f.artistName);
      if (album(f.albumName) === playingAlbum) for (const n of names) playing.add(n);
      // Or a Chinese name in the album's own title: Spotify's "Alan Tam" plays 「刻骨銘心 譚詠麟流行傳世自選集」.
      for (const n of names) if (/^\p{Script=Han}{2,}$/u.test(n) && playingAlbum.includes(n)) playing.add(n);
    }
  }
  const theirs = near.filter((f) => sameArtist(artistNames(f.artistName), playing));
  if (theirs.length) {
    near = theirs;
    const others = usable.filter((f) => !sameArtist(artistNames(f.artistName), playing) && !f.instrumental);
    const own = theirs.filter((f) => !others.some((o) => sameWords(f, o)));
    if (own.length && own.length < theirs.length) near = own;
  }
  const off = (f: Found) => (d && typeof f.duration === 'number' ? Math.abs(f.duration - d) : 0);
  return [...near].sort((a, b) => Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics) || off(a) - off(b))[0];
}

/** The song's lyrics, or null when LRCLIB doesn't have them. Throws when LRCLIB can't be reached. */
export async function findLyrics(song: SongAsked): Promise<Lyrics | null> {
  const title = song.title.trim();
  if (!title) return null;
  const key = [title, song.artist ?? '', song.durationS ? Math.round(song.durationS) : ''].join('|').toLowerCase();
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < (hit.lyrics ? KEEP_MS : KEEP_MISS_MS)) return hit.lyrics;

  // Exactly this recording, when LRCLIB knows it by these names, and everything under its title, together:
  // the exact match can be another singer's words copied in, which only the others show.
  const exact = song.artist && song.durationS
    ? get<Found>('/api/get', {
      track_name: title, artist_name: song.artist.split(/,\s*/)[0], ...(song.album ? { album_name: song.album } : {}), duration: String(Math.round(song.durationS)),
    }).catch(() => null)
    : Promise.resolve(null);
  const [one, many] = await Promise.all([exact, get<Found[]>('/api/search', { track_name: title })]);
  const all = [...(many ?? [])];
  if (one && !all.some((f) => f.id === one.id)) all.unshift(one);
  const found = pick(all, song);

  const lyrics = found ? asLyrics(found) : null;
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: Date.now(), lyrics });
  logger.info({ title, found: !!lyrics, synced: !!lyrics?.synced }, 'Lyrics looked up');
  return lyrics;
}

/** For tests. */
export function forgetLyrics(): void { kept.clear(); }
