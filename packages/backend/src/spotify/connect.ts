/**
 * Spotify's own speakers ("Spotify Connect"): a Google speaker or display, an Echo, a phone, any device
 * the Spotify app can play on. HomeHub asks Spotify to play there, so it needs the person's Spotify
 * account to have Premium, and a device only shows while Spotify knows of it (a Google or Echo speaker
 * drops off a while after it was last used with Spotify).
 *
 * Sonos speakers are played by HomeHub itself (sonos/play.ts); this is for the others.
 */
import { call } from './spotify';

export interface ConnectDevice {
  id: string;
  name: string;
  /** Spotify's word for it: "Speaker" (an Echo), "CastVideo" and "CastAudio" (Google), "Smartphone"… */
  type: string;
  active: boolean;
  /** 0–100, or null when Spotify can't change its volume. */
  volume: number | null;
}

interface SpDevice { id: string | null; name: string; type: string; is_active: boolean; is_restricted: boolean; supports_volume?: boolean; volume_percent: number | null }

const RECONNECT = 'To play on Google and Echo speakers, Spotify needs you to connect it again: Settings → Spotify, Disconnect, then Connect.';
const GONE = 'That speaker isn’t available to Spotify right now. Play something on it once from the Spotify app, then ask again.';

/** The devices Spotify can play on now. A device Spotify won't take commands for isn't listed. */
export async function connectDevices(userId: number): Promise<ConnectDevice[]> {
  const r = await call<{ devices?: SpDevice[] }>(userId, '/me/player/devices', {}, RECONNECT);
  return (r?.devices ?? [])
    .filter((d): d is SpDevice & { id: string } => !!d.id && !d.is_restricted)
    .map((d) => ({ id: d.id, name: d.name, type: d.type, active: d.is_active, volume: d.supports_volume === false ? null : d.volume_percent ?? null }));
}

/** The song (or episode) Spotify is on: its name, who it's by, its cover, and a song's URI, for ♡. */
export interface ConnectItem { title: string; artist: string | null; art: string | null; uri?: string }

interface SpItem { duration_ms?: number; uri?: string; name?: string; artists?: { name?: string }[]; show?: { name?: string }; album?: { images?: { url?: string }[] }; images?: { url?: string }[] }

function itemOf(i: SpItem | null | undefined): ConnectItem | null {
  if (!i?.name) return null;
  const by = (i.artists ?? []).map((a) => a.name).filter((n): n is string => !!n).join(', ') || i.show?.name || null;
  const art = (i.album?.images ?? i.images ?? []).map((x) => x.url).find((u): u is string => !!u && u.startsWith('https://')) ?? null;
  return { title: i.name, artist: by, art, ...(i.uri?.startsWith('spotify:track:') ? { uri: i.uri } : {}) };
}

/** What Spotify is playing now, and where; null when nothing is. */
export async function connectNowPlaying(userId: number): Promise<{ device: ConnectDevice; playing: boolean; item: ConnectItem | null; leftMs?: number; positionMs?: number; durationMs?: number; album?: string } | null> {
  const p = await call<{ is_playing?: boolean; progress_ms?: number | null; device?: SpDevice; item?: SpItem | null } | undefined>(userId, '/me/player', {}, RECONNECT);
  if (!p?.device?.id || p.device.is_restricted) return null;
  const d = p.device;
  return {
    device: { id: d.id!, name: d.name, type: d.type, active: d.is_active, volume: d.supports_volume === false ? null : d.volume_percent ?? null },
    playing: !!p.is_playing,
    item: itemOf(p.item),
    // How long until this song ends, so the Music page can ask again then rather than up to 10 s later.
    ...(p.is_playing && typeof p.item?.duration_ms === 'number' && typeof p.progress_ms === 'number'
      ? { leftMs: Math.max(0, p.item.duration_ms - p.progress_ms) } : {}),
    // For the lyrics: the song's length and where in it Spotify is.
    ...(typeof p.item?.duration_ms === 'number' ? { durationMs: p.item.duration_ms } : {}),
    ...(typeof p.progress_ms === 'number' ? { positionMs: p.progress_ms } : {}),
    ...((p.item as { album?: { name?: string } } | null | undefined)?.album?.name ? { album: (p.item as { album: { name: string } }).album.name } : {}),
  };
}

export type ConnectOp = 'resume' | 'pause' | 'next' | 'previous' | 'restart' | 'volume';

/** Starts a song, album or playlist (its spotify: address) on the device. */
export async function connectPlay(userId: number, deviceId: string, uri: string): Promise<void> {
  const play = (body: unknown) => call(userId, '/me/player/play', { device_id: deviceId }, RECONNECT, { method: 'PUT', body, no: GONE, plain: true });
  if (!uri.startsWith('spotify:track:')) { await play({ context_uri: uri }); return; }
  // A song alone has nothing before or after it, so next and previous did nothing on a Google or Echo
  // speaker (2026-12-05). It plays from its album instead, starting at it; the song alone if that fails.
  const album = await albumOf(userId, uri).catch(() => null);
  if (album) {
    try { await play({ context_uri: album, offset: { uri } }); return; } catch { /* the song alone, below */ }
  }
  await play({ uris: [uri] });
}

/** A song's album, by its address: spotify:album:…, or null. */
async function albumOf(userId: number, track: string): Promise<string | null> {
  const id = /^spotify:track:([A-Za-z0-9]{22})$/.exec(track)?.[1];
  if (!id) return null;
  const t = await call<{ album?: { uri?: string } }>(userId, `/tracks/${id}`, {}, RECONNECT);
  const album = t?.album?.uri;
  return typeof album === 'string' && /^spotify:album:[A-Za-z0-9]{22}$/.test(album) ? album : null;
}

/** Pause, carry on, skip, start the song again, or set the volume (`level`, 0–100), on the device. */
export async function connectControl(userId: number, deviceId: string, op: ConnectOp, level?: number): Promise<void> {
  const q = { device_id: deviceId };
  const send = (method: 'PUT' | 'POST', no = GONE) => ({ method, no, plain: true });
  switch (op) {
    case 'resume': return call<void>(userId, '/me/player/play', q, RECONNECT, send('PUT'));
    case 'pause': return call<void>(userId, '/me/player/pause', q, RECONNECT, send('PUT'));
    case 'next': return call<void>(userId, '/me/player/next', q, RECONNECT, send('POST', 'What’s playing can’t skip.'));
    case 'previous': return call<void>(userId, '/me/player/previous', q, RECONNECT, send('POST', 'What’s playing can’t skip.'));
    case 'restart': return call<void>(userId, '/me/player/seek', { ...q, position_ms: 0 }, RECONNECT, send('PUT', 'What’s playing can’t start over.'));
    case 'volume': return call<void>(userId, '/me/player/volume', { ...q, volume_percent: Math.max(0, Math.min(100, Math.round(level ?? 0))) }, RECONNECT, send('PUT', 'Spotify can’t change that speaker’s volume.'));
  }
}

/** Jumps to `ms` into what's playing on the device (the lyrics' "play this line again"). */
export async function connectSeek(userId: number, deviceId: string, ms: number): Promise<void> {
  await call<void>(userId, '/me/player/seek', { device_id: deviceId, position_ms: Math.max(0, Math.round(ms)) }, RECONNECT, { method: 'PUT', no: 'What’s playing can’t jump to a line.', plain: true });
}

/**
 * Moves this account's Spotify to the device without playing anything: what's playing stays paused. It
 * refreshes Spotify's record of where the account is, which can stick on a phone and leave the Spotify
 * apps showing every speaker "Unavailable".
 */
export async function connectWake(userId: number, deviceId: string): Promise<void> {
  await call(userId, '/me/player', {}, RECONNECT, { method: 'PUT', body: { device_ids: [deviceId], play: false }, no: GONE, plain: true });
}
