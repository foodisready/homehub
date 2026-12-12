/**
 * Saying something on a Sonos speaker (a page, family/page.ts): what its group is playing is noted, the
 * words play, and then it's put back as it was: the same queue, song and place in it, or the same station,
 * at the same volume, playing or paused as before. The way the Sonos app's own "announcement" apps do it.
 *
 * The words are made into speech by the voice bridge on this computer (POST 127.0.0.1:39501/speech),
 * which serves them on the network for the speaker to fetch.
 */
import { groupLeadOf } from '../drivers/SonosDriver';
import { logger } from '../logger';
import { announcementChime } from '../system/voice-bridge';
import { SonosError, escapeXml, isPlaying, pause, play, setVolume, soap, tagOf, transportState, volumeOf } from './protocol';

/** Quiet speakers are turned up to this for the words, then put back. */
export const PAGE_MIN_VOLUME = 30;
/** The longest the words are waited on before the music goes back regardless. */
let maxClipMs = 60_000;
let pollMs = 500;
let settleMs = 1_000;
/** For tests. */
export function setClipTimingForTests(poll: number, settle: number, max: number): void { pollMs = poll; settleMs = settle; maxClipMs = max; }

const bridgeUrl = () => (process.env.VOICE_RECORDING_URL ?? 'http://127.0.0.1:39501').replace(/\/+$/, '');

export class SpeechError extends Error {}

/** How long the voice bridge is given to make the words into speech. */
const SPEECH_WAIT_MS = 60_000;

/** The words as speech the speaker at `host` can play: its URL and length. */
/** `chime`: the one before the words, as chosen in Settings by default; null for none (tai chi's instructions in the app). */
export async function speechFor(text: string, lang: string, host: string, chime: ReturnType<typeof announcementChime> | null = announcementChime()): Promise<{ url: string; seconds: number }> {
  let r: Response;
  try {
    r = await fetch(`${bridgeUrl()}/speech`, {
      method: 'POST',
      headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '', 'Content-Type': 'application/json' },
      // The chime chosen in Settings, before the words, as on the voice speakers.
      body: JSON.stringify({ text, lang, host, ...(chime ? { chime } : {}) }),
      // A Cantonese page, said at a person's pace, takes the bridge 15 s or more to make on a Pi; 30 s wasn't
      // always enough when several speakers asked at once (2026-12-12).
      signal: AbortSignal.timeout(SPEECH_WAIT_MS),
    });
  } catch (err) {
    if ((err as Error)?.name === 'TimeoutError') throw new SpeechError('making the words into speech took too long');
    throw new SpeechError('voice control isn’t running, so HomeHub can’t speak on the Sonos speakers');
  }
  const body = await r.json().catch(() => ({})) as { url?: unknown; seconds?: unknown };
  if (!r.ok || typeof body.url !== 'string' || !/^https?:\/\//.test(body.url)) {
    throw new SpeechError(r.status === 404 ? 'the voice bridge is too old to speak on Sonos: update HomeHub' : 'the words couldn’t be made into speech');
  }
  return { url: body.url, seconds: typeof body.seconds === 'number' && body.seconds > 0 ? body.seconds : 0 };
}

const CLIP_META = (title: string) => '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
  + `<item id="homehub-page" parentID="-1" restricted="true"><dc:title>${escapeXml(title)}</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class></item></DIDL-Lite>`;

interface Snapshot { uri: string; meta: string; track: number | null; time: string | null; playing: boolean; volume: number }

async function snapshot(leaderIp: string, ip: string): Promise<Snapshot> {
  const [state, media, position, vol] = await Promise.all([
    transportState(leaderIp),
    soap(leaderIp, 'AVTransport', 'GetMediaInfo', { InstanceID: 0 }),
    soap(leaderIp, 'AVTransport', 'GetPositionInfo', { InstanceID: 0 }),
    volumeOf(ip),
  ]);
  const uri = tagOf(media, 'CurrentURI') ?? '';
  const track = Number(tagOf(position, 'Track'));
  const time = tagOf(position, 'RelTime');
  return {
    uri, meta: tagOf(media, 'CurrentURIMetaData') ?? '',
    track: uri.startsWith('x-rincon-queue:') && track > 0 ? track : null,
    time: uri.startsWith('x-rincon-queue:') && time && /^\d+:\d\d:\d\d$/.test(time) ? time : null,
    playing: isPlaying(state), volume: vol.volume,
  };
}

async function restore(leaderIp: string, ip: string, was: Snapshot): Promise<void> {
  await setVolume(ip, was.volume).catch(() => undefined);
  if (!was.uri) { await pause(leaderIp).catch(() => undefined); return; }
  await soap(leaderIp, 'AVTransport', 'SetAVTransportURI', { InstanceID: 0, CurrentURI: was.uri, CurrentURIMetaData: was.meta });
  if (was.track !== null) {
    await soap(leaderIp, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'TRACK_NR', Target: was.track }).catch(() => undefined);
    if (was.time && was.time !== '0:00:00') await soap(leaderIp, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'REL_TIME', Target: was.time }).catch(() => undefined);
  }
  if (was.playing) await play(leaderIp);
}

// One at a time on each group, so a second page doesn't note the first one's words as "what was playing".
const busy = new Map<string, Promise<unknown>>();

/**
 * Plays the speech at `url` on the speaker's group, then puts back what was playing. Resolves once the
 * music is back. A speaker in a group says it in all of the group's rooms.
 */
export async function playClip(ip: string, config: Record<string, unknown> | undefined, url: string, seconds: number, title = 'HomeHub'): Promise<void> {
  const { leaderIp } = await groupLeadOf(ip, config);
  const before = busy.get(leaderIp) ?? Promise.resolve();
  const run = before.catch(() => undefined).then(async () => {
    const was = await snapshot(leaderIp, ip);
    try {
      await soap(leaderIp, 'AVTransport', 'SetAVTransportURI', { InstanceID: 0, CurrentURI: url, CurrentURIMetaData: CLIP_META(title) });
      if (was.volume < PAGE_MIN_VOLUME) await setVolume(ip, PAGE_MIN_VOLUME);
      await play(leaderIp);
      // Its length, then until the speaker says it's done (a slow start, or no length known).
      const started = Date.now();
      await new Promise((r) => setTimeout(r, Math.min(maxClipMs, seconds * 1000 + settleMs)));
      while (Date.now() - started < maxClipMs && isPlaying(await transportState(leaderIp).catch(() => 'STOPPED'))) {
        await new Promise((r) => setTimeout(r, pollMs));
      }
    } finally {
      try {
        await restore(leaderIp, ip, was);
      } catch (err) {
        logger.warn({ ip, reason: (err as Error).message }, 'Sonos: what was playing before a page couldn’t be put back');
        if (!(err instanceof SonosError)) throw err;
      }
    }
  });
  busy.set(leaderIp, run);
  try { await run; } finally { if (busy.get(leaderIp) === run) busy.delete(leaderIp); }
}
