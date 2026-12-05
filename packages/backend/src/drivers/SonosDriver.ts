import type { DeviceDriver, DiscoveredDevice, EnergyMetrics } from './DeviceDriver';
import { SonosError, describe, groupOf, isPlaying, leaderOf, pause, play, searchSpeakers, setVolume, transportState, type SpeakerInfo } from '../sonos/protocol';
import { noteRecent } from '../sonos/recent';
import { findChoice, libraryOf, parseSpotifyLink, playOn, type Playable } from '../sonos/music';
import { logger } from '../logger';

type Found = Omit<DiscoveredDevice, 'driverType'>;

export function speakerUuidOf(config?: Record<string, unknown>): string {
  return typeof config?.uuid === 'string' ? config.uuid : '';
}

/** Where play and pause go for this speaker: its group's leader. Without a saved id, the speaker itself. */
export async function leaderFor(ip: string, config?: Record<string, unknown>): Promise<string> {
  const uuid = speakerUuidOf(config);
  return uuid ? leaderOf(ip, uuid) : ip;
}

/** The group's leader's address and its id, which names the group's queue. */
export async function groupLeadOf(ip: string, config?: Record<string, unknown>): Promise<{ leaderIp: string; coordinator: string }> {
  let uuid = speakerUuidOf(config);
  if (!uuid) {
    const me = await describe(ip);
    if (!me) throw new SonosError(`No answer from the speaker at ${ip}`, 'UNREACHABLE');
    uuid = me.uuid;
  }
  let group = null;
  try {
    group = await groupOf(ip, uuid);
  } catch (err) {
    if (err instanceof SonosError && err.code === 'UNREACHABLE') throw err;
  }
  const leader = group?.members.find((m) => m.uuid === group.coordinator);
  return { leaderIp: leader?.ip ?? ip, coordinator: group?.coordinator ?? uuid };
}

/**
 * A saved choice of what to play (a schedule's or a scene's): a favorite or Sonos playlist, by id and
 * name, or RANDOM_PLAY: something different each time, from Sonos Favorites and playlists and, with
 * `from`, that person's Spotify saved albums and playlists.
 */
export interface PlayChoice { id: string; title: string; from?: number }

/** "Something random": the id of a choice that picks anew each time. */
export const RANDOM_PLAY = 'random';

/**
 * Music for a mood, picked anew each time: a Spotify playlist found by searching for it (a few
 * wordings, so it varies), or one of the person's own saved playlists and albums named for it.
 * Searching needs the Spotify of whoever saved the choice (`from`).
 */
export const MOODS = {
  energetic: {
    title: 'Energetic',
    queries: ['morning energy', 'upbeat morning', 'feel good morning', 'happy upbeat hits', 'morning motivation'],
    words: /energ|upbeat|hype|pump|feel ?good|happy|power|motivat|wake ?up|morning|活力|動感|动感/i,
  },
  inspirational: {
    title: 'Inspirational',
    queries: ['uplifting songs', 'inspirational instrumental', 'inspiring music', 'motivational songs', 'positive vibes'],
    words: /inspir|uplift|motivat|positive|hope|epic|勵志|励志|正能量/i,
  },
  coffee: {
    title: 'Coffee & breakfast',
    queries: ['morning coffee jazz', 'coffee shop acoustic', 'breakfast music', 'soft morning acoustic', 'sunday morning coffee'],
    words: /coffee|breakfast|brunch|caf[eé]|sunday morning|acoustic morning|咖啡|早餐/i,
  },
  cooking: {
    title: 'Cooking',
    queries: ['cooking music', 'dinner jazz', 'cooking playlist', 'italian dinner music', 'dinner party'],
    words: /cook|kitchen|dinner|supper|煮飯|晚餐|做饭/i,
  },
  sleep: {
    title: 'Sleep',
    queries: ['sleep piano', 'deep sleep music', 'peaceful sleep', 'calm sleep ambient', 'sleep instrumental'],
    words: /sleep|slumber|lull|night ?time|bedtime|calm|relax|ambient|睡|眠|安眠|晚安/i,
  },
  // Sounds of nature, for sleeping to. Each playlist's name must be about that sound, and not music.
  ocean: {
    title: 'Ocean waves',
    queries: ['ocean waves sounds', 'ocean waves for sleep', 'sea waves sounds', 'beach waves sleep', 'calm ocean sounds'],
    words: /ocean|waves?\b|sea\b|seaside|beach|shore|海浪|海|浪/i,
  },
  rain: {
    title: 'Rain',
    queries: ['rain sounds', 'rain sounds for sleeping', 'gentle rain', 'heavy rain sounds', 'rain on window'],
    words: /\brain|rainfall|rainy|雨/i,
  },
  waterfall: {
    title: 'Waterfall & stream',
    queries: ['waterfall sounds', 'river stream sounds', 'flowing water sounds', 'babbling brook', 'waterfall sleep'],
    words: /waterfall|stream|river|brook|creek|flowing water|瀑布|溪|河/i,
  },
  thunderstorm: {
    title: 'Thunderstorm',
    queries: ['thunderstorm sounds', 'thunder and rain sounds', 'thunderstorm for sleep', 'distant thunder', 'rain and thunder'],
    words: /thunder|storm|雷/i,
  },
  forest: {
    title: 'Forest & birds',
    queries: ['forest sounds', 'birds singing nature sounds', 'forest birdsong', 'nature sounds forest', 'jungle night sounds'],
    words: /forest|bird|woods|woodland|jungle|nature sounds|森林|鳥|鸟/i,
  },
  fireplace: {
    title: 'Fireplace',
    queries: ['fireplace sounds', 'crackling fire', 'campfire sounds', 'fireplace for sleep', 'cozy fireplace'],
    words: /fireplace|crackling|campfire|fire sounds|壁爐|壁炉|火/i,
  },
} as const;
export type SoundMood = 'ocean' | 'rain' | 'waterfall' | 'thunderstorm' | 'forest' | 'fireplace';
/** The sounds of nature, which "Nature sounds" picks one of each time. */
export const SOUND_MOODS: readonly SoundMood[] = ['ocean', 'rain', 'waterfall', 'thunderstorm', 'forest', 'fireplace'];
/** A playlist that's music rather than the sound it's named for: "Rainy Day Jazz", "Ocean Eyes (hits)". */
const MUSIC = /jazz|lo-?fi|piano|guitar|song|hits|\bpop\b|rock|beats|hip ?hop|r&b|\bmix\b|cafe|coffee|reggae|edm|instrumental music/i;
/** "Nature sounds": one of the sounds, picked anew each time. */
export const NATURE = 'nature';
export type Mood = keyof typeof MOODS | typeof NATURE;
const MOOD_ID = new RegExp(`^mood:(${[...Object.keys(MOODS), NATURE].join('|')})$`);
export const moodOf = (id: string): Mood | null => (MOOD_ID.test(id) ? id.slice(5) as Mood : null);
/** Search results that aren't for a grown-up's morning or night: children's, crude or noise-only. */
const NOT_FOR_US = /baby|babies|kid|child|nursery|lullab|toddler|shit|fuck|bitch|white noise|brown noise|pink noise|fan noise|vacuum|hair ?dryer/i;

export function isPlayChoice(v: unknown): v is PlayChoice {
  const c = v as PlayChoice;
  return !!c && typeof c === 'object' && typeof c.id === 'string' && (c.id === RANDOM_PLAY || MOOD_ID.test(c.id) || /^(FV:2\/\d+|SQ:\d+)$/.test(c.id))
    && typeof c.title === 'string' && c.title.trim().length > 0 && c.title.length <= 200
    && (c.from === undefined || (Number.isInteger(c.from) && c.from > 0));
}

/** A saved choice from its stored JSON; null when there's none or it's unreadable. */
export function playChoiceOf(json: string | null | undefined): PlayChoice | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    const picks = v?.id === RANDOM_PLAY || moodOf(String(v?.id ?? '')) !== null;
    return isPlayChoice(v) ? { id: v.id, title: v.title, ...(picks && v.from ? { from: v.from } : {}) } : null;
  } catch { return null; }
}

/**
 * A device's driver config with what to play added, for a Turn ON that should start a favorite
 * (a scene's or schedule's) instead of carrying on with what was playing.
 */
export function configWithPlay(configJson: string | null, play: PlayChoice | null, volume: number | null = null): string | null {
  if (!play && volume === null) return configJson;
  let config: Record<string, unknown> = {};
  try { config = configJson ? JSON.parse(configJson) : {}; } catch { /* a bad config plays anyway */ }
  return JSON.stringify({ ...config, ...(play ? { play } : {}), ...(volume !== null ? { volume } : {}) });
}

/** A scene's volume for its speaker: a whole number from 0 to 100, or null to leave it. */
export function sceneVolumeOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
}

/** Starts a favorite or Sonos playlist on the speaker's group. Answers with what it started. */
export async function playChoice(ip: string, config: Record<string, unknown> | undefined, wanted: { id: string; title?: string | null }): Promise<Playable> {
  const found = findChoice(await libraryOf(ip), wanted);
  if (!found) {
    throw new SonosError(`“${wanted.title ?? wanted.id}” isn’t in Sonos Favorites or playlists any more. Choose another one.`, 'GONE');
  }
  const { leaderIp, coordinator } = await groupLeadOf(ip, config);
  await playOn(leaderIp, coordinator, found);
  // Kept by name, as ids change when favorites are re-made.
  noteRecent({ key: `${found.kind}:${found.title}`, kind: found.kind, title: found.title, note: found.note, art: found.art, payload: { id: found.id, title: found.title } });
  return found;
}

/** A person's Spotify saved albums and playlists, kept an hour: reading them all takes several calls. */
const savedCache = new Map<number, { at: number; uris: { uri: string; title: string }[] }>();
const SAVED_KEEP_MS = 60 * 60_000;
/** At most this many pages of 50 of each, so a huge library is still read quickly. */
const SAVED_PAGES = 6;

async function spotifySaved(userId: number): Promise<{ uri: string; title: string }[]> {
  const kept = savedCache.get(userId);
  if (kept && Date.now() - kept.at < SAVED_KEEP_MS) return kept.uris;
  const spotify = await import('../spotify/spotify');
  if (!spotify.connection(userId).connected) return [];
  const uris: { uri: string; title: string }[] = [];
  for (const what of ['albums', 'playlists'] as const) {
    for (let page = 0, total = Infinity; page < SAVED_PAGES && page * 50 < total; page++) {
      const r = await spotify.library(userId, what, page * 50);
      total = r.total;
      uris.push(...r.items.map((i) => ({ uri: i.uri, title: i.title })));
      if (!r.items.length) break;
    }
  }
  savedCache.set(userId, { at: Date.now(), uris });
  return uris;
}

/** The sound "Nature sounds" played last, so the next night is a different one. */
let lastSound: SoundMood | null = null;
function pickSound(): SoundMood {
  const choices = SOUND_MOODS.filter((m) => m !== lastSound);
  lastSound = choices[Math.floor(Math.random() * choices.length)];
  return lastSound;
}

/** The last random pick, so the same thing isn't played twice running. */
let lastRandom: string | null = null;
/** The same for each mood. */
const lastMood = new Map<Mood, string>();

/** Playlists found for each mood, kept half a day: several searches each. */
const moodCache = new Map<Mood, { at: number; found: { uri: string; title: string }[] }>();
const MOOD_KEEP_MS = 12 * 60 * 60_000;

/** Whether a playlist's name fits a mood: for a sound, it must name that sound and not be music. */
function fits(mood: keyof typeof MOODS, title: string): boolean {
  if (NOT_FOR_US.test(title)) return false;
  return !(SOUND_MOODS as readonly string[]).includes(mood) || (MOODS[mood].words.test(title) && !MUSIC.test(title));
}

async function moodPlaylists(mood: keyof typeof MOODS, userId: number): Promise<{ uri: string; title: string }[]> {
  const kept = moodCache.get(mood);
  if (kept && Date.now() - kept.at < MOOD_KEEP_MS && kept.found.length) return kept.found;
  const spotify = await import('../spotify/spotify');
  const seen = new Set<string>();
  const found: { uri: string; title: string }[] = [];
  for (const q of MOODS[mood].queries) {
    try {
      const r = await spotify.search(userId, q);
      for (const p of r.playlists) {
        if (seen.has(p.uri) || !fits(mood, p.title)) continue;
        seen.add(p.uri);
        found.push({ uri: p.uri, title: p.title });
      }
    } catch (err) {
      logger.warn({ mood, q, reason: (err as Error)?.message }, 'Spotify search for a mood failed');
    }
  }
  if (found.length) moodCache.set(mood, { at: Date.now(), found });
  return found;
}

/**
 * Plays music for a mood on the speaker's group: one of the Spotify playlists found for it, or one of
 * the person's saved playlists and albums named for it, never the same as last time. Needs that
 * person's Spotify (`from`). A pick Sonos won't play gives way to another, once.
 */
export async function playMood(ip: string, config: Record<string, unknown> | undefined, wanted: Mood, from: number | null): Promise<{ title: string }> {
  // Nature sounds: one of the sounds, not the one played last time.
  const mood: keyof typeof MOODS = wanted === NATURE ? pickSound() : wanted;
  const what = wanted === NATURE ? 'Nature sounds'
    : (SOUND_MOODS as readonly string[]).includes(mood) ? `${MOODS[mood].title} sounds` : `${MOODS[mood].title} music`;
  const spotify = await import('../spotify/spotify');
  if (!from || !spotify.connection(from).connected) {
    throw new SonosError(`${what} are found on Spotify: link Spotify under Music, then save the scene again.`.replace(/ music are /, ' music is '), 'NO_SPOTIFY');
  }
  let saved: { uri: string; title: string }[] = [];
  try { saved = (await spotifySaved(from)).filter((i) => MOODS[mood].words.test(i.title) && fits(mood, i.title)); } catch { /* search alone */ }
  const pool = [...saved, ...await moodPlaylists(mood, from)].filter((p, i, all) => all.findIndex((x) => x.uri === p.uri) === i);
  const { playSpotifyOn } = await import('../sonos/play');
  for (let attempt = 0; attempt < 2; attempt++) {
    const fresh = pool.length > 1 ? pool.filter((p) => p.uri !== lastMood.get(mood)) : pool;
    if (!fresh.length) break;
    const pick = fresh[Math.floor(Math.random() * fresh.length)];
    lastMood.set(mood, pick.uri);
    const link = parseSpotifyLink(pick.uri);
    if (!link) continue;
    try {
      await playSpotifyOn(ip, config, link);
      return pick;
    } catch (err) {
      if (attempt === 1 || (err instanceof SonosError && err.code === 'NO_SPOTIFY')) throw err;
      logger.warn({ mood, title: pick.title, reason: (err as Error)?.message }, 'Sonos couldn’t play the mood pick; trying another');
      pool.splice(pool.indexOf(pick), 1);
    }
  }
  throw new SonosError(`HomeHub couldn’t find ${MOODS[mood].title.toLowerCase()} ${what.endsWith('music') ? 'music' : 'sounds'} on Spotify just now. Try again later.`, 'GONE');
}

/**
 * Plays something random: any of the Sonos Favorites and playlists, and with `from`, that person's
 * Spotify saved albums and playlists, never the same as last time. A Spotify pick that won't play
 * falls back to a Sonos one. Answers with what it started.
 */
export async function playRandom(ip: string, config: Record<string, unknown> | undefined, from: number | null): Promise<{ title: string }> {
  const lib = await libraryOf(ip);
  type Pick = { key: string; title: string; sonos?: Playable; spotify?: string };
  const sonos: Pick[] = [...lib.favorites, ...lib.playlists].map((p) => ({ key: p.id, title: p.title, sonos: p }));
  let saved: Pick[] = [];
  if (from) {
    try {
      saved = (await spotifySaved(from)).map((i) => ({ key: i.uri, title: i.title, spotify: i.uri }));
    } catch (err) {
      logger.warn({ reason: (err as Error)?.message }, 'Couldn’t read the Spotify saved albums and playlists; choosing from Sonos only');
    }
  }
  const choose = (pool: Pick[]): Pick | null => {
    const fresh = pool.length > 1 ? pool.filter((p) => p.key !== lastRandom) : pool;
    return fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : null;
  };
  const pick = choose([...sonos, ...saved]);
  if (!pick) throw new SonosError('There’s nothing in Sonos Favorites or playlists to choose from yet.', 'NOTHING_TO_PLAY');
  lastRandom = pick.key;
  const link = pick.spotify ? parseSpotifyLink(pick.spotify) : null;
  if (link) {
    try {
      const { playSpotifyOn } = await import('../sonos/play');
      await playSpotifyOn(ip, config, link);
      return pick;
    } catch (err) {
      logger.warn({ title: pick.title, reason: (err as Error)?.message }, 'Sonos couldn’t play the random Spotify pick; choosing from Sonos instead');
      const instead = choose(sonos);
      if (!instead) throw err;
      lastRandom = instead.key;
      const { leaderIp, coordinator } = await groupLeadOf(ip, config);
      await playOn(leaderIp, coordinator, instead.sonos!);
      return instead;
    }
  }
  const { leaderIp, coordinator } = await groupLeadOf(ip, config);
  await playOn(leaderIp, coordinator, pick.sonos!);
  return pick;
}

/**
 * Sonos speakers (see sonos/protocol.ts). On is playing and off is paused: a Sonos is never
 * really off. In a group, play and pause act on the whole group, as in the Sonos app.
 * A Turn ON with a chosen favorite (config.play) starts that instead, and a scene's volume
 * (config.volume) is set on the speaker first.
 */
export class SonosDriver implements DeviceDriver {
  readonly type = 'sonos';
  readonly confirmAfterMs = 1_500;

  async setPower(ip: string, on: boolean, config?: Record<string, unknown>): Promise<void> {
    // A scene's volume for this speaker, set before it plays.
    const volume = on ? sceneVolumeOf(config?.volume) : null;
    if (volume !== null) await setVolume(ip, volume);
    const chosen = on && config && isPlayChoice(config.play) ? config.play : null;
    if (chosen) {
      const mood = moodOf(chosen.id);
      const started = chosen.id === RANDOM_PLAY ? await playRandom(ip, config, chosen.from ?? null)
        : mood ? await playMood(ip, config, mood, chosen.from ?? null)
        : await playChoice(ip, config, chosen);
      logger.info({ ip, favorite: started.title, random: chosen.id === RANDOM_PLAY }, 'Sonos started a favorite');
      return;
    }
    const leader = await leaderFor(ip, config);
    const playing = isPlaying(await transportState(leader));
    if (playing === on) return;
    if (!on) { await pause(leader); return; }
    try {
      await play(leader);
    } catch (err) {
      if (err instanceof SonosError && err.code === 'NOTHING_TO_PLAY') {
        throw new SonosError('There’s nothing to play on it yet. Choose a favorite in its remote, or start some music in the Sonos app.', 'NOTHING_TO_PLAY');
      }
      throw err;
    }
  }

  async getPower(ip: string, config?: Record<string, unknown>): Promise<boolean> {
    return isPlaying(await transportState(await leaderFor(ip, config)));
  }

  async getEnergy(): Promise<EnergyMetrics | null> {
    return null;
  }

  async probe(ip: string): Promise<Found | null> {
    const s = await describe(ip);
    return s ? this.toFound(s) : null;
  }

  async discover(): Promise<DiscoveredDevice[]> {
    const speakers = await searchSpeakers();
    logger.info({ count: speakers.length }, 'Sonos search complete');
    return speakers.map((s) => ({ ...this.toFound(s), driverType: this.type }));
  }

  private toFound(s: SpeakerInfo): Found {
    return { ip: s.ip, alias: `${s.room} Sonos`, model: s.model, hasEmeter: false, driverConfig: { uuid: s.uuid }, ...(s.mac ? { mac: s.mac } : {}) };
  }
}
