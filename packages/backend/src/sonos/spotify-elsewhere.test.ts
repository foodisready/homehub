/** A Sonos timer's pause that stops the same Spotify account on another speaker: that speaker plays again. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-spotify-elsewhere-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');

describe('Sonos timer and Spotify elsewhere', () => {
  const setup = () => {
    // Person 1 plays on the office display; person 2 on the kitchen Sonos (listed by its room); person 3 nothing.
    const state: Record<number, { device: { id: string; name: string }; playing: boolean } | null> = {
      1: { device: { id: 'office', name: 'Office display' }, playing: true },
      2: { device: { id: 'kitchen', name: 'Kitchen & Patio' }, playing: true },
      3: null,
    };
    const resumed: string[] = [];
    const reach = {
      users: () => [1, 2, 3],
      rooms: async () => new Set(['kitchen & patio', 'master bedroom']),
      now: async (u: number) => state[u],
      resume: async (u: number, id: string) => { resumed.push(`${u}:${id}`); },
    };
    return { state, resumed, reach };
  };

  it('notes Spotify playing on speakers that aren’t a Sonos', async () => {
    const m = await import('./spotify-elsewhere');
    const { reach } = setup();
    assert.deepEqual(await m.spotifyPlayingElsewhere(reach), [{ userId: 1, deviceId: 'office', name: 'Office display' }]);
    const { state } = setup();
    state[3] = { device: { id: 'group', name: 'Master Bedroom + 1' }, playing: true };
    assert.deepEqual((await m.spotifyPlayingElsewhere({ ...reach, now: async (u: number) => state[u] })).map((p) => p.name), ['Office display'], 'a Sonos group too');
  });

  it('plays again what the pause stopped, and nothing that kept playing, moved or was a Sonos', async () => {
    const m = await import('./spotify-elsewhere');
    const { state, resumed, reach } = setup();
    const before = await m.spotifyPlayingElsewhere(reach);
    let waited = 0;
    state[1] = { device: { id: 'office', name: 'Office display' }, playing: false };
    state[2] = { device: { id: 'kitchen', name: 'Kitchen & Patio' }, playing: false };
    assert.deepEqual(await m.playAgainWhatStopped(before, reach, async (ms) => { waited = ms; }), ['Office display']);
    assert.deepEqual(resumed, ['1:office'], 'the Sonos itself stays paused');
    assert.equal(waited, m.SETTLE_MS);

    resumed.length = 0;
    state[1] = { device: { id: 'office', name: 'Office display' }, playing: true };
    assert.deepEqual(await m.playAgainWhatStopped(before, reach, async () => {}), [], 'still playing');
    state[1] = { device: { id: 'phone', name: 'Phone' }, playing: false };
    assert.deepEqual(await m.playAgainWhatStopped(before, reach, async () => {}), [], 'moved to another speaker');
    assert.deepEqual(resumed, []);
  });

  it('asks nothing when no one has Spotify connected, or nothing was playing elsewhere', async () => {
    const m = await import('./spotify-elsewhere');
    const { reach } = setup();
    assert.deepEqual(await m.spotifyPlayingElsewhere({ ...reach, users: () => [] }), []);
    let waited = false;
    assert.deepEqual(await m.playAgainWhatStopped([], reach, async () => { waited = true; }), []);
    assert.equal(waited, false);
  });
});
