/**
 * A Sonos timer's pause mustn't stop Spotify on another speaker. When a Sonos plays Spotify, a pause it's sent
 * can reach whatever that Spotify account is playing on now: a scene's "turn off after 60 minutes" on the
 * kitchen Sonos stopped the office display, playing the same account, at the second the timer ended
 * (2026-12-10). HomeHub can't tell which Spotify account a Sonos plays, so it looks: what each person's
 * Spotify was playing elsewhere just before the pause, and plays again what stopped with it.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { describe } from './protocol';

export interface PlayingElsewhere { userId: number; deviceId: string; name: string }

type Now = { device: { id: string; name: string }; playing: boolean } | null;
/** Where it looks and what it does, given apart in tests. */
export interface Reach {
  users: () => number[];
  rooms: () => Promise<Set<string>>;
  now: (userId: number) => Promise<Now>;
  resume: (userId: number, deviceId: string) => Promise<void>;
}

/** How long a pause takes to reach Spotify's other speaker, before looking again. */
export const SETTLE_MS = 4_000;

/** The Sonos rooms' names: Spotify lists a Sonos by its room name, and those are left alone. */
async function sonosRooms(): Promise<Set<string>> {
  const rows = getDb().prepare("SELECT ip FROM devices WHERE driver_type = 'sonos'").all() as { ip: string }[];
  const rooms = await Promise.all(rows.map((r) => describe(r.ip).then((s) => s?.room ?? null).catch(() => null)));
  return new Set(rooms.filter((r): r is string => !!r).map((r) => r.toLowerCase()));
}

/** A Sonos as Spotify names it: its room, or a group led by it ("Kitchen & Patio + 1"). Never played again. */
function isSonos(name: string, rooms: Set<string>): boolean {
  const n = name.toLowerCase().trim();
  return /\bsonos\b/.test(n) || [...rooms].some((r) => n === r || n.startsWith(`${r} +`) || n.startsWith(`${r},`));
}

const REAL: Reach = {
  users: () => (getDb().prepare('SELECT user_id FROM spotify_accounts').all() as { user_id: number }[]).map((u) => u.user_id),
  rooms: sonosRooms,
  now: async (userId) => (await import('../spotify/connect')).connectNowPlaying(userId),
  resume: async (userId, deviceId) => (await import('../spotify/connect')).connectControl(userId, deviceId, 'resume'),
};

/** What each person's Spotify is playing now on a speaker that isn't a Sonos. */
export async function spotifyPlayingElsewhere(reach: Reach = REAL): Promise<PlayingElsewhere[]> {
  const users = reach.users();
  if (!users.length) return [];
  const rooms = await reach.rooms();
  const out: PlayingElsewhere[] = [];
  for (const userId of users) {
    const now = await reach.now(userId).catch(() => null);
    if (now?.playing && !isSonos(now.device.name, rooms)) out.push({ userId, deviceId: now.device.id, name: now.device.name });
  }
  return out;
}

/** After the pause: whatever was playing before and has stopped since, on the same speaker, plays again. */
export async function playAgainWhatStopped(before: PlayingElsewhere[], reach: Reach = REAL,
  wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<string[]> {
  if (!before.length) return [];
  await wait(SETTLE_MS);
  const again: string[] = [];
  for (const b of before) {
    const now = await reach.now(b.userId).catch(() => null);
    // Moved to another speaker, or still playing: not stopped by the pause.
    if (!now || now.device.id !== b.deviceId || now.playing) continue;
    try {
      await reach.resume(b.userId, b.deviceId);
      again.push(b.name);
      logger.info({ userId: b.userId, speaker: b.name }, 'A Sonos timer’s pause stopped Spotify on another speaker; played it again');
    } catch (err) {
      logger.warn({ userId: b.userId, speaker: b.name, reason: (err as Error).message }, 'Couldn’t play Spotify again on the speaker a Sonos pause stopped');
    }
  }
  return again;
}
