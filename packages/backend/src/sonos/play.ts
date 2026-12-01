/**
 * Starting music on a speaker's group, shared by the Music page's remote (routes/sonos.ts) and by Chat
 * and voice ("play Good Riddance in the kitchen", nlp/music.ts).
 */
import { groupLeadOf } from '../drivers/SonosDriver';
import { SonosError } from './protocol';
import { playOn, spotifyAccountOf, spotifyPlayable, type SpotifyLink } from './music';

/** Plays a Spotify link on the speaker's group, with the Spotify account Sonos already has. */
export async function playSpotifyOn(ip: string, config: Record<string, unknown> | undefined, link: SpotifyLink): Promise<void> {
  const { leaderIp, coordinator } = await groupLeadOf(ip, config);
  const account = await spotifyAccountOf(leaderIp) ?? (leaderIp !== ip ? await spotifyAccountOf(ip) : null);
  if (!account) {
    throw new SonosError('HomeHub can’t find the Spotify account on your Sonos yet. Play any Spotify song on a Sonos once, from the Sonos or Spotify app, then try again.', 'NO_SPOTIFY');
  }
  try {
    await playOn(leaderIp, coordinator, spotifyPlayable(link, account));
  } catch (err) {
    if (err instanceof SonosError && err.code === 'FAILED') {
      throw new SonosError(`Sonos couldn’t play that Spotify ${link.kind}${err.upnpCode ? ` (code ${err.upnpCode})` : ''}. Check it plays in the Spotify app, and that Spotify is still set up in the Sonos app.`, 'FAILED', err.upnpCode);
    }
    throw err;
  }
}
