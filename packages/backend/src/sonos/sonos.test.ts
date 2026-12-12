/**
 * Sonos speakers: reading what they are and what's playing, play and pause going to a group's
 * leader, and the remote, against a pretend speaker on a local port and a temp DB.
 *
 * Modules load dynamically in before(), after DB_PATH is set, so this file stays on its temp DB.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-sonos-test-'));
const KITCHEN = 'RINCON_KITCHEN01400';
const LIVING = 'RINCON_LIVING01400';

let db: Database.Database;
let protocol: typeof import('./protocol');
let driverMod: typeof import('../drivers/SonosDriver');
let routes: typeof import('../routes/sonos');
let music: typeof import('./music');

const enc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const DIDL = (inner: string) => enc(`<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/"><item>${inner}</item></DIDL-Lite>`);

const META_NS = 'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"';
/** A Sonos Favorite, as the speaker lists it: its address, and the metadata to play it with (escaped inside). */
const favorite = (id: string, title: string, res: string, type: string, innerClass: string, extra = '') =>
  `<item id="${id}" parentID="FV:2" restricted="false"><dc:title>${enc(title)}</dc:title><upnp:class>object.itemobject.item.sonos-favorite</upnp:class>`
  + `<res protocolInfo="x:*:*:*">${enc(res)}</res>${extra}<r:type>${type}</r:type><r:description>Service</r:description>`
  + `<r:resMD>${enc(`<DIDL-Lite ${META_NS}><item id="X" parentID="" restricted="true"><dc:title>${enc(title)}</dc:title><upnp:class>${innerClass}</upnp:class><desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON3079_X_#Svc3079-0-Token</desc></item></DIDL-Lite>`)}</r:resMD></item>`;
const FAVORITES = [
  favorite('FV:2/3', 'Morning Song', 'x-sonos-http:abc.mp3?sid=151&flags=32&sn=2', 'instantPlay', 'object.item.audioItem.musicTrack',
    '<upnp:albumArtURI>http://lh6.ggpht.com/art.jpg</upnp:albumArtURI>'),
  favorite('FV:2/5', 'My Stations', '', 'shortcut', 'object.container'),
  favorite('FV:2/2', 'Q100 & Friends', 'x-sonosapi-stream:s21507?sid=333&flags=8224&sn=4', 'instantPlay', 'object.item.audioItem.audioBroadcast'),
  favorite('FV:2/6', 'Snow Song', 'x-sonos-spotify:spotify%3atrack%3a4uLU6hMCjMI75M1A2tKUQC?sid=12&flags=8224&sn=7', 'instantPlay', 'object.item.audioItem.musicTrack',
    '<upnp:albumArtURI>https://i.scdn.co/image/ab67</upnp:albumArtURI>'),
];
const PLAYLIST = '<container id="SQ:0" parentID="SQ:" restricted="true"><dc:title>Dinner</dc:title><res protocolInfo="file:*:audio/mpegurl:*">file:///jffs/settings/savedqueues.rsq#0</res><upnp:class>object.container.playlistContainer</upnp:class><upnp:albumArtURI>/getaa?s=1&amp;u=x</upnp:albumArtURI></container>';

/**
 * Two speakers behind one port, told apart by the address asked for: "127.0.0.1" is the Kitchen
 * and "localhost" the Living room. They can be grouped, the Living room leading.
 */
class FakeSonos {
  server!: http.Server;
  port = 0;
  grouped = false;
  state: Record<string, string> = { '127.0.0.1': 'PAUSED_PLAYBACK', localhost: 'PAUSED_PLAYBACK' };
  queued = true;
  radio = false;
  volume: Record<string, number> = { '127.0.0.1': 30, localhost: 20 };
  sent: { host: string; action: string; body: string }[] = [];
  favorites = FAVORITES;
  queueLength = 5;
  /** Songs in the queue, for reading it. */
  queueSongs = 120;
  playMode = 'NORMAL';
  /** Where the queue is: song `at` of `of`; Next past the last, or Previous before the first, is refused. */
  at = 73;
  of = 120;
  /** What GetPositionInfo says the current track's address is. */
  trackUri = 'x-file-cifs://nas/music/blue.flac';

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      const host = (req.headers.host ?? '').split(':')[0];
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => this.answer(host, req.url ?? '', String(req.headers.soapaction ?? ''), body, res));
    });
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', () => ok()));
    this.port = (this.server.address() as AddressInfo).port;
  }

  private answer(host: string, url: string, soapAction: string, body: string, res: http.ServerResponse) {
    if (url.startsWith('/getaa')) { res.setHeader('content-type', url.includes('notimage') ? 'text/html' : 'image/jpeg'); res.end(url.includes('notimage') ? '<html>' : 'JPEGDATA'); return; }
    if (url === '/xml/device_description.xml') {
      const kitchen = host === '127.0.0.1';
      res.end(`<root><device><manufacturer>Sonos, Inc.</manufacturer><modelName>Sonos ${kitchen ? 'Connect:Amp' : 'One'}</modelName><MACAddress>b8:e9:37:a4:35:ee</MACAddress><UDN>uuid:${kitchen ? KITCHEN : LIVING}</UDN><roomName>${kitchen ? 'Kitchen' : 'Living room'}</roomName></device></root>`);
      return;
    }
    const action = /#(\w+)"?$/.exec(soapAction)?.[1] ?? '';
    this.sent.push({ host, action, body });
    const ok = (inner = '') => res.end(`<s:Envelope><s:Body><u:${action}Response>${inner}</u:${action}Response></s:Body></s:Envelope>`);
    const fault = (code: number) => { res.statusCode = 500; res.end(`<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>${code}</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>`); };
    const leader = this.grouped ? 'localhost' : host;
    switch (action) {
      case 'GetZoneGroupState': {
        const member = (uuid: string, h: string, room: string, extra = '') => `<ZoneGroupMember UUID="${uuid}" Location="http://${h}:${this.port}/xml/device_description.xml" ZoneName="${room}"${extra}/>`;
        const hiddenPair = member('RINCON_PAIR01400', '127.0.0.9', 'Living room', ' Invisible="1"');
        const groups = this.grouped
          ? `<ZoneGroup Coordinator="${LIVING}" ID="g1">${member(LIVING, 'localhost', 'Living room')}${member(KITCHEN, '127.0.0.1', 'Kitchen')}${hiddenPair}</ZoneGroup>`
          : `<ZoneGroup Coordinator="${KITCHEN}" ID="g1">${member(KITCHEN, '127.0.0.1', 'Kitchen')}</ZoneGroup><ZoneGroup Coordinator="${LIVING}" ID="g2">${member(LIVING, 'localhost', 'Living room')}${hiddenPair}</ZoneGroup>`;
        ok(`<ZoneGroupState>${enc(`<ZoneGroupState><ZoneGroups>${groups}</ZoneGroups></ZoneGroupState>`)}</ZoneGroupState>`);
        return;
      }
      case 'GetTransportInfo': ok(`<CurrentTransportState>${this.state[leader]}</CurrentTransportState>`); return;
      case 'Play':
        if (!this.queued) { fault(701); return; }
        this.state[host] = 'PLAYING'; ok(); return;
      case 'Pause':
        if (this.radio) { fault(701); return; }
        this.state[host] = 'PAUSED_PLAYBACK'; ok(); return;
      case 'Stop': this.state[host] = 'STOPPED'; ok(); return;
      case 'Next': case 'Previous':
        if (this.radio || (action === 'Next' ? this.at >= this.of : this.at <= 1)) { fault(711); return; }
        this.at += action === 'Next' ? 1 : -1; ok(); return;
      case 'GetPositionInfo':
        ok(this.radio
          ? `<TrackMetaData>${DIDL('<dc:title>x-sonosapi-stream:s1234</dc:title><r:streamContent>Nina Simone - Feeling Good</r:streamContent>')}</TrackMetaData>`
          : `<Track>${this.at}</Track><TrackURI>${enc(this.trackUri)}</TrackURI><TrackMetaData>${DIDL('<dc:title>Blue in Green</dc:title><dc:creator>Miles Davis</dc:creator><upnp:album>Kind of Blue</upnp:album><upnp:albumArtURI>/getaa?s=1&amp;u=blue</upnp:albumArtURI>')}</TrackMetaData>`);
        return;
      case 'GetMediaInfo':
        ok(this.radio
          ? `<CurrentURI>x-sonosapi-stream:s999?sid=254&amp;flags=8224&amp;sn=0</CurrentURI><CurrentURIMetaData>${DIDL('<dc:title>Jazz FM</dc:title><upnp:class>object.item.audioItem.audioBroadcast</upnp:class>')}</CurrentURIMetaData>`
          : `<NrTracks>${this.of}</NrTracks><CurrentURI>x-rincon-queue:${KITCHEN}#0</CurrentURI><CurrentURIMetaData>${DIDL('<dc:title>Jazz FM</dc:title>')}</CurrentURIMetaData>`);
        return;
      case 'Browse': {
        const objectId = /<ObjectID>([^<]*)/.exec(body)?.[1] ?? '';
        if (objectId === 'Q:0') {
          const start = Number(/<StartingIndex>(\d+)/.exec(body)?.[1] ?? 0);
          const count = Number(/<RequestedCount>(\d+)/.exec(body)?.[1] ?? 100);
          const n = Math.max(0, Math.min(count, this.queueSongs - start));
          const items = Array.from({ length: n }, (_, i) => `<item id="Q:0/${start + i + 1}" parentID="Q:0"><dc:title>Song ${start + i + 1}</dc:title><dc:creator>Band ${start + i + 1}</dc:creator><upnp:albumArtURI>/getaa?s=1&amp;u=song${start + i + 1}</upnp:albumArtURI></item>`);
          ok(`<Result>${enc(`<DIDL-Lite>${items.join('')}</DIDL-Lite>`)}</Result><NumberReturned>${n}</NumberReturned><TotalMatches>${this.queueSongs}</TotalMatches>`);
          return;
        }
        const entries = objectId === 'FV:2' ? this.favorites : objectId === 'SQ:' ? [PLAYLIST] : [];
        const didl = `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">${entries.join('')}</DIDL-Lite>`;
        ok(`<Result>${enc(didl)}</Result><NumberReturned>${entries.length}</NumberReturned><TotalMatches>${entries.length}</TotalMatches><UpdateID>1</UpdateID>`);
        return;
      }
      case 'AddURIToQueue': {
        if (/spotify%3aalbum%3aBADBADBADBADBADBADBADB|dead\.mp3/.test(body)) { fault(800); return; }
        const first = this.queueLength + 1;
        this.queueLength += 12;
        ok(`<FirstTrackNumberEnqueued>${first}</FirstTrackNumberEnqueued><NumTracksAdded>12</NumTracksAdded><NewQueueLength>${this.queueLength}</NewQueueLength>`); return;
      }
      case 'RemoveTrackRangeFromQueue': this.queueLength -= Number(/<NumberOfTracks>(\d+)/.exec(body)?.[1]); ok('<NewUpdateID>2</NewUpdateID>'); return;
      case 'SetAVTransportURI':
        if (/<CurrentURI>x-rincon:/.test(body)) { if (host === '127.0.0.1' && body.includes(LIVING)) this.grouped = true; ok(); return; }
        this.queued = true; ok(); return;
      case 'BecomeCoordinatorOfStandaloneGroup': this.grouped = false; ok(); return;
      // As the real ones do: the old leader leaves the group still playing its own copy.
      case 'DelegateGroupCoordinationTo': this.grouped = false; this.state.localhost = 'PLAYING'; this.state['127.0.0.1'] = 'PLAYING'; ok(); return;
      case 'GetTransportSettings': ok(`<PlayMode>${this.playMode}</PlayMode>`); return;
      case 'SetPlayMode': this.playMode = /<NewPlayMode>(\w+)/.exec(body)?.[1] ?? 'NORMAL'; ok(); return;
      case 'GetGroupVolume': ok('<CurrentVolume>25</CurrentVolume>'); return;
      case 'GetVolume': ok(`<CurrentVolume>${this.volume[host]}</CurrentVolume>`); return;
      case 'GetMute': ok('<CurrentMute>0</CurrentMute>'); return;
      case 'SetRelativeVolume': this.volume[host] += Number(/<Adjustment>(-?\d+)/.exec(body)?.[1]); ok(); return;
      case 'SetVolume': this.volume[host] = Number(/<DesiredVolume>(\d+)/.exec(body)?.[1]); ok(); return;
      default: ok();
    }
  }
}

const sonos = new FakeSonos();

describe('Sonos speakers', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.SCHEDULER_URL = 'http://127.0.0.1:9';
    process.env.INTERNAL_API_KEY = 'test-internal-key';
    db = (await import('../db')).getDb();
    protocol = await import('./protocol');
    driverMod = await import('../drivers/SonosDriver');
    routes = await import('../routes/sonos');
    music = await import('./music');
    routes.setRouteWaitForTests(0);
    (await import('./system')).setHandOverWaitForTests(0);
    await sonos.start();
    protocol.setPortForTests(sonos.port);
  });

  after(() => {
    sonos.server.close();
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  beforeEach(() => {
    sonos.grouped = false; sonos.queued = true; sonos.radio = false; sonos.sent = [];
    sonos.favorites = FAVORITES; sonos.trackUri = 'x-file-cifs://nas/music/blue.flac'; sonos.queueLength = 5; sonos.playMode = 'NORMAL';
    sonos.at = 73; sonos.of = 120;
    sonos.state = { '127.0.0.1': 'PAUSED_PLAYBACK', localhost: 'PAUSED_PLAYBACK' };
  });

  it('reads what a speaker is, and is found as "<room> Sonos", ready to add with no login', async () => {
    assert.deepEqual(await protocol.describe('127.0.0.1'), { ip: '127.0.0.1', uuid: KITCHEN, room: 'Kitchen', model: 'Sonos Connect:Amp', mac: 'B8:E9:37:A4:35:EE' });
    const found = await new driverMod.SonosDriver().probe('127.0.0.1');
    assert.deepEqual(found, { ip: '127.0.0.1', alias: 'Kitchen Sonos', model: 'Sonos Connect:Amp', hasEmeter: false, driverConfig: { uuid: KITCHEN }, mac: 'B8:E9:37:A4:35:EE' });
  });

  it('a device that isn’t a Sonos, or nothing at all, isn’t one', async () => {
    const other = http.createServer((_q, r) => r.end('<root><device><manufacturer>Acme</manufacturer><UDN>uuid:x</UDN></device></root>'));
    await new Promise<void>((ok) => other.listen(0, '127.0.0.1', () => ok()));
    protocol.setPortForTests((other.address() as AddressInfo).port);
    try {
      assert.equal(await protocol.describe('127.0.0.1'), null);
    } finally {
      protocol.setPortForTests(sonos.port);
      other.close();
    }
  });

  it('reads groups, leaving out the hidden half of a pair', async () => {
    sonos.grouped = true;
    const group = await protocol.groupOf('127.0.0.1', KITCHEN);
    assert.deepEqual(group, { coordinator: LIVING, members: [
      { uuid: LIVING, ip: 'localhost', room: 'Living room' }, { uuid: KITCHEN, ip: '127.0.0.1', room: 'Kitchen' },
    ] });
  });

  it('on is playing: play and pause go to the group’s leader, so the whole group follows', async () => {
    const driver = new driverMod.SonosDriver();
    const kitchen = { uuid: KITCHEN };
    assert.equal(await driver.getPower('127.0.0.1', kitchen), false);
    await driver.setPower('127.0.0.1', true, kitchen);
    assert.deepEqual(sonos.sent.filter((s) => s.action === 'Play').map((s) => s.host), ['127.0.0.1']);
    assert.equal(await driver.getPower('127.0.0.1', kitchen), true);

    sonos.grouped = true;
    sonos.sent = [];
    await driver.setPower('127.0.0.1', true, kitchen);
    assert.deepEqual(sonos.sent.filter((s) => s.action === 'Play').map((s) => s.host), ['localhost'], 'the Living room leads the group');
    await driver.setPower('127.0.0.1', false, kitchen);
    assert.deepEqual(sonos.sent.filter((s) => s.action === 'Pause').map((s) => s.host), ['localhost']);
  });

  it('does nothing when it’s already as asked', async () => {
    await new driverMod.SonosDriver().setPower('127.0.0.1', false, { uuid: KITCHEN });
    assert.ok(!sonos.sent.some((s) => s.action === 'Pause' || s.action === 'Play'));
  });

  it('says to start something in the Sonos app when there’s nothing to play', async () => {
    sonos.queued = false;
    await assert.rejects(new driverMod.SonosDriver().setPower('127.0.0.1', true, { uuid: KITCHEN }),
      (err: Error & { code?: string }) => err.code === 'NOTHING_TO_PLAY' && /Sonos app/.test(err.message));
  });

  it('stops the radio, which can’t pause', async () => {
    sonos.radio = true;
    sonos.state['127.0.0.1'] = 'PLAYING';
    await new driverMod.SonosDriver().setPower('127.0.0.1', false, { uuid: KITCHEN });
    assert.deepEqual(sonos.sent.filter((s) => /Pause|Stop/.test(s.action)).map((s) => s.action), ['Pause', 'Stop']);
    assert.equal(sonos.state['127.0.0.1'], 'STOPPED');
  });

  it('says what’s playing: a song’s title and artist, or what a station is playing', async () => {
    assert.deepEqual(await protocol.nowPlaying('127.0.0.1'), { title: 'Blue in Green', artist: 'Miles Davis', album: 'Kind of Blue', art: '/getaa?s=1&u=blue' });
    sonos.radio = true;
    assert.deepEqual(await protocol.nowPlaying('127.0.0.1'), { title: 'Feeling Good', artist: 'Nina Simone', album: null, art: null });
    assert.deepEqual(protocol.parseNowPlaying(`<TrackMetaData>${DIDL('<r:streamContent>Talk show</r:streamContent>')}</TrackMetaData>`,
      `<CurrentURIMetaData>${DIDL('<dc:title>BBC Radio 4</dc:title>')}</CurrentURIMetaData>`), { title: 'Talk show', artist: 'BBC Radio 4', album: null, art: null });
    assert.deepEqual(protocol.parseNowPlaying('<TrackMetaData>NOT_IMPLEMENTED</TrackMetaData>'), { title: null, artist: null, album: null, art: null });
    // A Spotify song: its address, for the ♡. Not for a station.
    assert.equal(protocol.parseNowPlaying('<TrackURI>x-sonos-spotify:spotify%3atrack%3a5rVMDtR9mJrL08OTmMb7nn?sid=12&amp;flags=8232&amp;sn=1</TrackURI><TrackMetaData>NOT_IMPLEMENTED</TrackMetaData>').spotify,
      'spotify:track:5rVMDtR9mJrL08OTmMb7nn');
    assert.equal(protocol.parseNowPlaying('<TrackURI>x-sonosapi-radio:spotify%3aartistRadio%3aabc?sid=12</TrackURI>').spotify, undefined);
    for (const [raw, want] of [['http://lh6.ggpht.com/a.jpg', 'https://lh6.ggpht.com/a.jpg'], ['/getaa?s=1&u=x', '/getaa?s=1&u=x'], ['/etc/passwd', null], ['javascript:alert(1)', null], ['', null]] as const) {
      assert.equal(protocol.coverOf(raw), want, raw);
    }
  });

  describe('the remote', () => {
    let server: http.Server;
    let base = '';
    let id = 0;
    before(async () => {
      const express = (await import('express')).default;
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => { req.user = { sub: 1, name: 't', role: 'member' } as never; next(); });
      app.use('/api/sonos', routes.sonosRouter);
      await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      id = Number(db.prepare("INSERT INTO devices (alias, ip, driver_type, driver_config) VALUES ('Kitchen Sonos', '127.0.0.1', 'sonos', ?)").run(JSON.stringify({ uuid: KITCHEN })).lastInsertRowid);
    });
    after(() => new Promise<void>((ok) => server.close(() => ok())));
    const post = (body: unknown) => fetch(`${base}/api/sonos/${id}/remote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    it('shows what’s playing, the volume, and the rooms it’s grouped with', async () => {
      sonos.grouped = true;
      const r = await (await fetch(`${base}/api/sonos/${id}/remote`)).json();
      assert.deepEqual(r, { playing: false, nowPlaying: { title: 'Blue in Green', artist: 'Miles Davis', album: 'Kind of Blue', art: '/getaa?s=1&u=blue' }, volume: 30, muted: false, groupedWith: ['Living room'] });
    });

    it('steps this speaker’s volume by 2, plays, and skips on the group’s leader', async () => {
      sonos.volume['127.0.0.1'] = 30;
      assert.equal(((await (await post({ step: 'up' })).json()) as { volume: number }).volume, 32);
      sonos.grouped = true;
      const played = await (await post({ action: 'play' })).json() as { playing: boolean };
      assert.equal(played.playing, true);
      sonos.sent = [];
      assert.equal((await post({ action: 'next' })).status, 200);
      assert.deepEqual(sonos.sent.filter((s) => s.action === 'Next').map((s) => s.host), ['localhost']);
    });

    it('checks each button, and says when what’s playing can’t skip', async () => {
      for (const bad of [{ action: 'shuffle' }, { volume: 101 }, { step: 3 }, { mute: 'no' }, {}]) {
        assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
      }
      sonos.radio = true;
      const skip = await post({ action: 'next' });
      assert.equal(skip.status, 409);
      assert.match(((await skip.json()) as { error: string }).error, /can’t skip/);
    });
    it('lists what to play without the speaker’s addresses', async () => {
      const r = await (await fetch(`${base}/api/sonos/${id}/library`)).json() as { favorites: Record<string, unknown>[]; playlists: unknown[]; shortcuts: number };
      assert.deepEqual(r.favorites[0], { id: 'FV:2/3', title: 'Morning Song', note: 'Service', kind: 'favorite', art: 'https://lh6.ggpht.com/art.jpg' });
      assert.equal(r.favorites.length, 3);
      assert.equal(r.playlists.length, 1);
      assert.equal(r.shortcuts, 1);
    });

    it('starts a favorite and a Spotify link, and the switch shows playing', async () => {
      const chose = await post({ choose: { id: 'FV:2/2', title: 'Q100 & Friends' } });
      assert.equal(chose.status, 200);
      assert.equal(((await chose.json()) as { playing: boolean }).playing, true);
      sonos.sent = [];
      const spotify = await post({ spotify: 'https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC?si=x' });
      assert.equal(spotify.status, 200);
      assert.match(sonos.sent.find((x) => x.action === 'AddURIToQueue')!.body, /1004206cspotify%3aalbum%3a4uLU6hMCjMI75M1A2tKUQC/);
    });

    it('passes on a cover kept on the speaker, and nothing else', async () => {
      const ok = await fetch(`${base}/api/sonos/${id}/art?u=${encodeURIComponent('/getaa?s=1&u=blue')}`);
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get('content-type'), 'image/jpeg');
      assert.equal(await ok.text(), 'JPEGDATA');
      for (const bad of ['http://evil.example/x.jpg', '/xml/device_description.xml', '//evil.example/getaa', '']) {
        assert.equal((await fetch(`${base}/api/sonos/${id}/art?u=${encodeURIComponent(bad)}`)).status, 400, bad);
      }
      assert.equal((await fetch(`${base}/api/sonos/${id}/art?u=${encodeURIComponent('/getaa?notimage')}`)).status, 404, 'only pictures');
    });

    it('remembers what it started and stations seen, and plays them again', async () => {
      db.prepare('DELETE FROM sonos_recent').run();
      await post({ choose: { id: 'FV:2/3', title: 'Morning Song' } });
      await post({ spotify: 'https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC' });
      sonos.radio = true; sonos.state['127.0.0.1'] = 'PLAYING';
      await fetch(`${base}/api/sonos/system`);
      await new Promise((r) => setTimeout(r, 50));
      const recent = await (await fetch(`${base}/api/sonos/recent`)).json() as { key: string; kind: string; title: string }[];
      assert.deepEqual(recent.map((r) => [r.kind, r.title]).sort(), [['favorite', 'Morning Song'], ['spotify', 'Kind of Blue'], ['station', 'Jazz FM']]);
      sonos.sent = [];
      const station = recent.find((r) => r.kind === 'station')!;
      assert.equal((await post({ recent: station.key })).status, 200);
      assert.match(sonos.sent.find((x) => x.action === 'SetAVTransportURI')!.body, /x-sonosapi-stream:s999\?sid=254/, 'the address it was seen playing');
      sonos.sent = [];
      assert.equal((await post({ recent: recent.find((r) => r.kind === 'spotify')!.key })).status, 200);
      assert.match(sonos.sent.find((x) => x.action === 'AddURIToQueue')!.body, /1004206cspotify%3aalbum%3a4uLU6hMCjMI75M1A2tKUQC/);
      assert.equal((await post({ recent: 'nope' })).status, 404);
    });

    it('shows the queue from the page playing, other pages on asking, and plays a song from it', async () => {
      const page = await (await fetch(`${base}/api/sonos/${id}/queue`)).json() as { total: number; start: number; songs: { n: number; title: string; art: string }[]; current: number; shuffle: boolean; repeat: string };
      assert.deepEqual([page.total, page.start, page.songs.length, page.current, page.shuffle, page.repeat], [120, 51, 50, 73, false, 'off'], 'song 73 is on the second page');
      assert.deepEqual(page.songs[22], { n: 73, title: 'Song 73', artist: 'Band 73', album: null, art: '/getaa?s=1&u=song73' });
      const last = await (await fetch(`${base}/api/sonos/${id}/queue?start=100`)).json() as { start: number; songs: unknown[] };
      assert.deepEqual([last.start, last.songs.length], [101, 20]);
      sonos.sent = [];
      assert.equal((await post({ track: 5 })).status, 200);
      assert.deepEqual(sonos.sent.filter((x) => /Seek|^Play$|SetAVTransportURI/.test(x.action)).map((x) => x.action), ['Seek', 'Play'], 'already on its queue');
      assert.match(sonos.sent.find((x) => x.action === 'Seek')!.body, /<Unit>TRACK_NR<\/Unit><Target>5<\/Target>/);
      sonos.radio = true; sonos.sent = [];
      await post({ track: 2 });
      assert.deepEqual(sonos.sent.filter((x) => /Seek|^Play$|SetAVTransportURI/.test(x.action)).map((x) => x.action), ['SetAVTransportURI', 'Seek', 'Play'], 'from a station, back to the queue first');
      for (const bad of [{ track: 0 }, { track: 'two' }, { shuffle: 'yes' }, { repeat: 'twice' }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    });

    it('turns shuffle and repeat on and off, keeping the other as it was', async () => {
      await post({ shuffle: true });
      assert.equal(sonos.playMode, 'SHUFFLE_NOREPEAT');
      await post({ repeat: 'all' });
      assert.equal(sonos.playMode, 'SHUFFLE');
      await post({ shuffle: false });
      assert.equal(sonos.playMode, 'REPEAT_ALL');
      await post({ repeat: 'one' });
      assert.equal(sonos.playMode, 'REPEAT_ONE');
    });

    it('says why it can’t: a bad link, a favorite that’s gone, no Spotify on the Sonos, Sonos refusing', async () => {
      assert.equal((await post({ spotify: 'https://open.spotify.com/artist/4uLU6hMCjMI75M1A2tKUQC' })).status, 400);
      assert.equal((await post({ choose: { id: 'Q:0' } })).status, 400);
      const gone = await post({ choose: { id: 'FV:2/40', title: 'Old Song' } });
      assert.equal(gone.status, 409);
      assert.match(((await gone.json()) as { error: string }).error, /Old Song.*isn’t in Sonos Favorites/);
      const refused = await post({ spotify: 'spotify:album:BADBADBADBADBADBADBADB' });
      assert.equal(refused.status, 502);
      assert.match(((await refused.json()) as { error: string }).error, /couldn’t play that Spotify album \(code 800\)/);
      sonos.favorites = FAVORITES.slice(0, 3);
      const none = await post({ spotify: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' });
      assert.equal(none.status, 409);
      assert.match(((await none.json()) as { error: string }).error, /Play any Spotify song/);
    });
  });

  describe('what to play', () => {
    const queueOps = () => sonos.sent.filter((x) => /Queue|SetAVTransportURI|Seek|^Play$/.test(x.action));

    it('lists favorites and Sonos playlists, leaving out shortcuts, with their covers', async () => {
      const lib = await music.libraryOf('127.0.0.1');
      assert.deepEqual(lib.favorites.map((f) => [f.id, f.title, f.station, f.art]), [
        ['FV:2/3', 'Morning Song', false, 'https://lh6.ggpht.com/art.jpg'],
        ['FV:2/2', 'Q100 & Friends', true, null],
        ['FV:2/6', 'Snow Song', false, 'https://i.scdn.co/image/ab67'],
      ]);
      assert.equal(lib.shortcuts, 1);
      assert.deepEqual(lib.playlists.map((p) => [p.id, p.title, p.uri, p.art]), [['SQ:0', 'Dinner', 'file:///jffs/settings/savedqueues.rsq#0', '/getaa?s=1&u=x']], 'a cover on the speaker is kept, shown through HomeHub');
      assert.match(lib.favorites[1].meta, /<dc:title>Q100 &amp; Friends<\/dc:title>/, 'the metadata stays XML, as Sonos gave it');
    });

    it('finds a saved choice by id, or by its name when the id moved, and not a different one', () => {
      const lib = { favorites: [{ id: 'FV:2/9', title: 'Morning Song' }], playlists: [{ id: 'SQ:0', title: 'Dinner' }], shortcuts: 0 } as never;
      assert.equal(music.findChoice(lib, { id: 'FV:2/9', title: 'Morning Song' })?.id, 'FV:2/9');
      assert.equal(music.findChoice(lib, { id: 'FV:2/3', title: 'Morning Song' })?.id, 'FV:2/9', 're-made favorite');
      assert.equal(music.findChoice(lib, { id: 'FV:2/9', title: 'Evening Song' }), null, 'same id, different favorite now');
      assert.equal(music.findChoice(lib, { id: 'FV:2/1', title: 'Dinner' }), null, 'a playlist isn’t a favorite');
    });

    it('a station becomes the source; a song replaces the queue and plays from the top, on the group’s leader', async () => {
      const driver = new driverMod.SonosDriver();
      await driver.setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'FV:2/2', title: 'Q100 & Friends' } });
      assert.deepEqual(queueOps().map((x) => x.action), ['SetAVTransportURI', 'Play']);
      const set = queueOps()[0].body;
      assert.match(set, /<CurrentURI>x-sonosapi-stream:s21507\?sid=333&amp;flags=8224&amp;sn=4<\/CurrentURI>/);
      assert.match(set, /<CurrentURIMetaData>&lt;DIDL-Lite/, 'metadata sent escaped once');

      sonos.grouped = true; sonos.sent = [];
      sonos.state.localhost = 'PLAYING';
      await driver.setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'FV:2/3', title: 'Morning Song' } });
      assert.deepEqual(queueOps().map((x) => `${x.host} ${x.action}`), [
        'localhost AddURIToQueue', 'localhost RemoveTrackRangeFromQueue', 'localhost SetAVTransportURI', 'localhost Seek', 'localhost Play',
      ], 'started even though the group was already playing');
      assert.match(queueOps()[1].body, /<StartingIndex>1<\/StartingIndex><NumberOfTracks>5<\/NumberOfTracks>/, 'the 5 old tracks go, after the new ones are in');
      assert.equal(sonos.queueLength, 12);
      assert.match(queueOps()[2].body, new RegExp(`<CurrentURI>x-rincon-queue:${LIVING}#0</CurrentURI>`), 'the leader’s queue');
    });

    it('with shuffle on, replaces the queue in order and shuffles again once the new music plays', async () => {
      sonos.playMode = 'SHUFFLE_NOREPEAT';
      await music.playOn('127.0.0.1', KITCHEN, (await music.libraryOf('127.0.0.1')).playlists[0]);
      const steps = sonos.sent.filter((x) => /Queue|SetAVTransportURI|Seek|^Play$|SetPlayMode/.test(x.action));
      assert.deepEqual(steps.map((x) => x.action), ['SetPlayMode', 'AddURIToQueue', 'RemoveTrackRangeFromQueue', 'SetAVTransportURI', 'Seek', 'Play', 'SetPlayMode']);
      assert.match(steps[0].body, /<NewPlayMode>NORMAL<\/NewPlayMode>/, 'in order while the queue changes');
      assert.equal(sonos.playMode, 'SHUFFLE_NOREPEAT', 'shuffle as they had it');

      sonos.playMode = 'SHUFFLE'; sonos.sent = [];
      sonos.favorites = [...FAVORITES, favorite('FV:2/9', 'Closed Service Song', 'x-sonos-http:dead.mp3?sid=151&flags=32&sn=2', 'instantPlay', 'object.item.audioItem.musicTrack')];
      await assert.rejects(new driverMod.SonosDriver().setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'FV:2/9', title: 'Closed Service Song' } }));
      assert.equal(sonos.playMode, 'SHUFFLE', 'a refusal leaves shuffle on too');
    });

    it('plays a Sonos playlist through the queue', async () => {
      await music.playOn('127.0.0.1', KITCHEN, (await music.libraryOf('127.0.0.1')).playlists[0]);
      const add = queueOps().find((x) => x.action === 'AddURIToQueue')!.body;
      assert.match(add, /<EnqueuedURI>file:\/\/\/jffs\/settings\/savedqueues.rsq#0<\/EnqueuedURI>/);
      assert.match(add, /SQ:0.*playlistContainer/);
    });

    it('a favorite Sonos refuses leaves the queue and what’s playing alone', async () => {
      sonos.favorites = [...FAVORITES, favorite('FV:2/9', 'Closed Service Song', 'x-sonos-http:dead.mp3?sid=151&flags=32&sn=2', 'instantPlay', 'object.item.audioItem.musicTrack')];
      sonos.state['127.0.0.1'] = 'PLAYING';
      await assert.rejects(new driverMod.SonosDriver().setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'FV:2/9', title: 'Closed Service Song' } }),
        (err: Error & { upnpCode?: number }) => err.upnpCode === 800);
      assert.deepEqual(queueOps().map((x) => x.action), ['AddURIToQueue'], 'nothing removed, nothing restarted');
      assert.equal(sonos.queueLength, 5);
      assert.equal(sonos.state['127.0.0.1'], 'PLAYING');
    });

    it('a favorite that’s gone says so, and plays nothing', async () => {
      await assert.rejects(new driverMod.SonosDriver().setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'FV:2/40', title: 'Old Song' } }),
        (err: Error & { code?: string }) => err.code === 'GONE' && /Old Song/.test(err.message));
      assert.deepEqual(queueOps(), []);
    });

    it('a saved choice is checked; Turn OFF ignores it and pauses', async () => {
      assert.equal(driverMod.playChoiceOf('{"id":"FV:2/3","title":"Morning Song"}')?.title, 'Morning Song');
      for (const bad of ['', 'nope', '{"id":"Q:0","title":"x"}', '{"id":"FV:2/3"}', '{"id":"FV:2/3","title":"  "}']) assert.equal(driverMod.playChoiceOf(bad), null, bad);
      assert.equal(driverMod.configWithPlay('{"uuid":"U"}', null), '{"uuid":"U"}');
      assert.deepEqual(JSON.parse(driverMod.configWithPlay('{"uuid":"U"}', { id: 'SQ:0', title: 'Dinner' })!), { uuid: 'U', play: { id: 'SQ:0', title: 'Dinner' } });
      sonos.state['127.0.0.1'] = 'PLAYING';
      await new driverMod.SonosDriver().setPower('127.0.0.1', false, { uuid: KITCHEN, play: { id: 'FV:2/3', title: 'Morning Song' } });
      assert.deepEqual(sonos.sent.filter((x) => /Pause|Queue|Play$/.test(x.action)).map((x) => x.action), ['Pause']);
    });
  });

  describe('Spotify links', () => {
    it('reads the links Spotify’s Share gives, and nothing else', () => {
      const id = '4uLU6hMCjMI75M1A2tKUQC';
      for (const [text, kind] of [
        [`https://open.spotify.com/track/${id}?si=a1b2c3`, 'track'],
        [`open.spotify.com/album/${id}`, 'album'],
        [`https://open.spotify.com/intl-de/playlist/${id}`, 'playlist'],
        [`  spotify:playlist:${id} `, 'playlist'],
      ] as const) assert.deepEqual(music.parseSpotifyLink(text), { kind, id }, text);
      for (const bad of [`https://open.spotify.com/artist/${id}`, `https://evil.example/track/${id}`, `spotify:track:${id}x`, 'https://spotify.link/abc', `https://open.spotify.com/track/${id} and more`]) {
        assert.equal(music.parseSpotifyLink(bad), null, bad);
      }
    });

    it('learns the Spotify account from what’s playing first, then the favorites', async () => {
      assert.deepEqual(await music.spotifyAccountOf('127.0.0.1'), { sid: 12, sn: 7 }, 'from the favorite');
      sonos.trackUri = 'x-sonos-spotify:spotify%3atrack%3aAAAAAAAAAAAAAAAAAAAAAA?sid=12&flags=8224&sn=9';
      assert.deepEqual(await music.spotifyAccountOf('127.0.0.1'), { sid: 12, sn: 9 }, 'what’s playing is freshest');
      sonos.trackUri = ''; sonos.favorites = FAVORITES.slice(0, 3);
      assert.equal(await music.spotifyAccountOf('127.0.0.1'), null);
    });

    it('builds what the Sonos app sends: a song’s address with the account, an album as a container', () => {
      const account = { sid: 12, sn: 7 };
      const song = music.spotifyPlayable({ kind: 'track', id: '4uLU6hMCjMI75M1A2tKUQC' }, account);
      assert.equal(song.uri, 'x-sonos-spotify:spotify%3atrack%3a4uLU6hMCjMI75M1A2tKUQC?sid=12&flags=8224&sn=7');
      assert.match(song.meta, /SA_RINCON3079_X_#Svc3079-0-Token/);
      const album = music.spotifyPlayable({ kind: 'album', id: '4uLU6hMCjMI75M1A2tKUQC' }, account);
      assert.equal(album.uri, 'x-rincon-cpcontainer:1004206cspotify%3aalbum%3a4uLU6hMCjMI75M1A2tKUQC');
      assert.match(album.meta, /object\.container\.album\.musicAlbum/);
      assert.match(music.spotifyPlayable({ kind: 'playlist', id: '4uLU6hMCjMI75M1A2tKUQC' }, account).uri, /^x-rincon-cpcontainer:1006206cspotify%3aplaylist%3a/);
      assert.equal(song.station, false);
    });
  });
  describe('schedules and scenes', () => {
    let server: http.Server;
    let base = '';
    let speaker = 0;
    let plug = 0;
    before(async () => {
      const express = (await import('express')).default;
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => { req.user = { sub: 1, name: 'admin', role: 'admin' } as never; next(); });
      app.use('/api/schedules', (await import('../routes/schedules')).schedulesRouter);
      app.use('/api/scenes', (await import('../routes/scenes')).scenesRouter);
      app.use('/internal', (await import('../routes/internal')).internalRouter);
      await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      // The Kitchen speaker the remote's tests added (addresses are unique), or a new one.
      db.prepare("INSERT OR IGNORE INTO devices (alias, ip, driver_type, driver_config) VALUES ('Kitchen Sonos', '127.0.0.1', 'sonos', ?)").run(JSON.stringify({ uuid: KITCHEN }));
      speaker = (db.prepare("SELECT id FROM devices WHERE ip = '127.0.0.1'").get() as { id: number }).id;
      plug = Number(db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Lamp', '127.0.0.5', 'kasa')").run().lastInsertRowid);
    });
    after(() => new Promise<void>((ok) => server.close(() => ok())));
    const send = (method: string, url: string, body?: unknown) =>
      fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', 'x-internal-key': 'test-internal-key' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const morning = { id: 'FV:2/3', title: 'Morning Song' };

    it('a Play schedule keeps its favorite; other schedules don’t take one', async () => {
      const made = await (await send('POST', '/api/schedules', { deviceId: speaker, label: 'Wake up', triggerType: 'cron', cronExpression: '0 7 * * *', state: true, play: morning })).json() as { id: number; play: unknown };
      assert.deepEqual(made.play, morning);
      const pause = await (await send('POST', '/api/schedules', { deviceId: speaker, label: 'Quiet', triggerType: 'cron', cronExpression: '0 22 * * *', state: false, play: morning })).json() as { play: unknown };
      assert.equal(pause.play, null, 'a Pause schedule plays nothing');
      const lamp = await (await send('POST', '/api/schedules', { deviceId: plug, label: 'Lamp', triggerType: 'cron', cronExpression: '0 7 * * *', state: true, play: morning })).json() as { play: unknown };
      assert.equal(lamp.play, null);
      assert.equal((await send('POST', '/api/schedules', { deviceId: speaker, label: 'Bad', triggerType: 'cron', cronExpression: '0 7 * * *', state: true, play: { id: 'http://x' } })).status, 400);
      const edited = await (await send('PUT', `/api/schedules/${made.id}`, { deviceId: speaker, label: 'Wake up', triggerType: 'cron', cronExpression: '0 7 * * *', state: true })).json() as { play: unknown };
      assert.equal(edited.play, null, 'saving without one goes back to carrying on');
    });

    it('a schedule firing with its favorite starts it', async () => {
      const r = await send('POST', `/internal/devices/${speaker}/execute`, { state: true, label: 'Wake up', play: JSON.stringify(morning) });
      assert.equal(r.status, 200, await r.clone().text());
      assert.ok(sonos.sent.some((x) => x.action === 'AddURIToQueue' && /abc\.mp3/.test(x.body)));
    });

    it('a scene’s Play action keeps its favorite, and running the scene starts it', async () => {
      const made = await (await send('POST', '/api/scenes', { name: 'Morning', actions: [{ deviceId: speaker, state: true, play: { id: 'FV:2/2', title: 'Q100 & Friends' } }, { deviceId: plug, state: true }] })).json() as { id: number; actions: { play?: unknown }[] };
      assert.deepEqual(made.actions.map((a) => a.play ?? null), [{ id: 'FV:2/2', title: 'Q100 & Friends' }, null]);
      assert.equal((await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: true, play: 'Q100' }] })).status, 400);
      // Just the speaker, so the run doesn't wait on a lamp that isn't there.
      assert.equal((await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: true, play: { id: 'FV:2/2', title: 'Q100 & Friends' }, volume: 101 }] })).status, 400);
      const withVolume = await (await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: true, play: { id: 'FV:2/2', title: 'Q100 & Friends' }, volume: 35 }] })).json() as { actions: { volume?: number }[] };
      assert.equal(withVolume.actions[0].volume, 35);
      sonos.sent = [];
      await send('POST', `/api/scenes/${made.id}/run`);
      assert.match(sonos.sent.find((x) => x.action === 'SetAVTransportURI')?.body ?? '', /x-sonosapi-stream:s21507/);
      const order = sonos.sent.map((x) => x.action);
      assert.ok(order.indexOf('SetVolume') >= 0 && order.indexOf('SetVolume') < order.indexOf('Play'), 'the volume is set before it plays');
      assert.match(sonos.sent.find((x) => x.action === 'SetVolume')!.body, /<DesiredVolume>35<\/DesiredVolume>/);
    });

    it('“Turn off after” sets a timer named after the scene, by a tap or by voice, and is checked', async () => {
      const made = await (await send('POST', '/api/scenes', { name: 'Bedtime music', actions: [{ deviceId: speaker, state: true, offAfter: 45 }] })).json() as { id: number; actions: { offAfter?: number }[] };
      assert.equal(made.actions[0].offAfter, 45);
      assert.equal((await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: true, offAfter: 0 }] })).status, 400);
      assert.equal((await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: true, offAfter: 1441 }] })).status, 400);
      const timer = () => db.prepare("SELECT timer_label, CAST((julianday(timer_off_at) - julianday('now')) * 1440 AS INTEGER) AS mins FROM devices WHERE id = ?").get(speaker) as { timer_label: string | null; mins: number | null };
      db.prepare('UPDATE devices SET timer_off_at = NULL, timer_label = NULL WHERE id = ?').run(speaker);
      await send('POST', `/api/scenes/${made.id}/run`);
      assert.equal(timer().timer_label, 'Bedtime music');
      assert.ok(timer().mins! >= 43 && timer().mins! <= 45, String(timer().mins));
      db.prepare('UPDATE devices SET timer_off_at = NULL, timer_label = NULL WHERE id = ?').run(speaker);
      const { runPowerCommand } = await import('../nlp/commands');
      await runPowerCommand('bedtime music');
      assert.equal(timer().timer_label, 'Bedtime music', 'by voice or Chat too');
      // A Pause action keeps no timer.
      const paused = await (await send('PATCH', `/api/scenes/${made.id}`, { actions: [{ deviceId: speaker, state: false, offAfter: 30 }] })).json() as { actions: { offAfter?: number }[] };
      assert.equal(paused.actions[0].offAfter, undefined);
      db.prepare('UPDATE devices SET timer_off_at = NULL, timer_label = NULL WHERE id = ?').run(speaker);
    });

    it('“Something random” keeps who saved it (for their Spotify), never a person the request names', async () => {
      const made = await (await send('POST', '/api/scenes', { name: 'Good morning', actions: [{ deviceId: speaker, state: true, play: { id: 'random', title: 'Something random', from: 99 }, volume: 20 }] })).json() as { id: number; actions: { play?: unknown }[] };
      assert.deepEqual(made.actions[0].play, { id: 'random', title: 'Something random', from: 1 });
      const listed = async () => ((await (await send('GET', '/api/scenes')).json()) as { id: number; personal: boolean }[]).find((x) => x.id === made.id)!.personal;
      assert.equal(await listed(), false);
      const kid = db.prepare("INSERT INTO users (name, password_hash, role, personal_scenes) VALUES ('kid', 'x', 'member', ?)").run(JSON.stringify({ 999: made.id })).lastInsertRowid;
      assert.equal(await listed(), true, 'someone’s own scene, left off the wall display');
      db.prepare('DELETE FROM users WHERE id = ?').run(kid);
      const stored = (db.prepare('SELECT play FROM scene_actions WHERE scene_id = ?').get(made.id) as { play: string }).play;
      assert.deepEqual(JSON.parse(stored), { id: 'random', title: 'Something random', from: 1 });
    });

    it('“Something random” plays one of the favorites or playlists, never the same twice running', async () => {
      const driver = new driverMod.SonosDriver();
      sonos.sent = [];
      // No Spotify linked for user 1 here: Sonos Favorites and playlists only.
      await driver.setPower('127.0.0.1', true, { uuid: KITCHEN, play: { id: 'random', title: 'Something random', from: 1 } });
      assert.ok(sonos.sent.some((x) => x.action === 'Play'), 'started playing');
      const titles: string[] = [];
      for (let i = 0; i < 8; i++) titles.push((await driverMod.playRandom('127.0.0.1', { uuid: KITCHEN }, null)).title);
      const known = ['Morning Song', 'Q100 & Friends', 'Snow Song', 'Dinner'];
      assert.ok(titles.every((t) => known.includes(t)), titles.join());
      for (let i = 1; i < titles.length; i++) assert.notEqual(titles[i], titles[i - 1], 'not the same twice running');
      assert.equal(driverMod.playChoiceOf('{"id":"random","title":"Something random","from":1}')?.from, 1);
      assert.equal(driverMod.playChoiceOf('{"id":"random","title":"Something random","from":"me"}'), null);
    });
  });
  describe('the whole sound system', () => {
    let server: http.Server;
    let base = '';
    let kitchen = 0;
    let living = 0;
    before(async () => {
      const express = (await import('express')).default;
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => { req.user = { sub: 1, name: 't', role: 'member' } as never; next(); });
      app.use('/api/sonos', routes.sonosRouter);
      await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      db.prepare("INSERT OR IGNORE INTO devices (alias, ip, driver_type, driver_config) VALUES ('Kitchen Sonos', '127.0.0.1', 'sonos', ?)").run(JSON.stringify({ uuid: KITCHEN }));
      db.prepare("INSERT OR IGNORE INTO devices (alias, ip, driver_type, driver_config) VALUES ('Living room Sonos', 'localhost', 'sonos', ?)").run(JSON.stringify({ uuid: LIVING }));
      kitchen = (db.prepare("SELECT id FROM devices WHERE ip = '127.0.0.1'").get() as { id: number }).id;
      living = (db.prepare("SELECT id FROM devices WHERE ip = 'localhost'").get() as { id: number }).id;
    });
    after(() => new Promise<void>((ok) => server.close(() => ok())));
    const post = (id: number, url: string, body: unknown) => fetch(`${base}/api/sonos/${id}/${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const sent = (action: string) => sonos.sent.filter((x) => x.action === action).map((x) => x.host);

    it('shows each group, its rooms and volumes, playing first', async () => {
      sonos.state.localhost = 'PLAYING';
      const sys = await (await fetch(`${base}/api/sonos/system`)).json() as { groups: { deviceId: number; rooms: { name: string; volume: number }[]; playing: boolean; groupVolume: number | null }[] };
      assert.deepEqual(sys.groups.map((g) => [g.deviceId, g.rooms.map((r) => r.name), g.playing, g.groupVolume]), [
        [living, ['Living room Sonos'], true, null],
        [kitchen, ['Kitchen Sonos'], false, null],
      ]);
      sonos.grouped = true;
      const together = await (await fetch(`${base}/api/sonos/system`)).json() as { groups: { deviceId: number; rooms: { name: string }[]; groupVolume: number | null }[] };
      assert.deepEqual(together.groups.map((g) => [g.deviceId, g.rooms.map((r) => r.name), g.groupVolume]), [[living, ['Living room Sonos', 'Kitchen Sonos'], 25]], 'the leader first, the hidden pair half left out');
    });

    it('adds a room: it joins the group’s leader, and nothing else changes', async () => {
      const r = await post(kitchen, 'play-on', { rooms: [kitchen, living] });
      assert.equal(r.status, 200);
      assert.deepEqual(sonos.sent.filter((x) => /x-rincon:/.test(x.body)).map((x) => [x.host, x.body.includes(KITCHEN)]), [['localhost', true]], 'the Living room joins the Kitchen');
      assert.deepEqual([...sent('BecomeCoordinatorOfStandaloneGroup'), ...sent('DelegateGroupCoordinationTo')], []);
    });

    it('takes a room out: it leaves; taking the leader out hands the music to a room that stays', async () => {
      sonos.grouped = true;
      await post(kitchen, 'play-on', { rooms: [living] });
      assert.deepEqual(sent('BecomeCoordinatorOfStandaloneGroup'), ['127.0.0.1']);
      assert.deepEqual(sent('DelegateGroupCoordinationTo'), []);
      sonos.grouped = true; sonos.sent = [];
      await post(kitchen, 'play-on', { rooms: [kitchen] });
      assert.deepEqual(sent('DelegateGroupCoordinationTo'), ['localhost']);
      assert.match(sonos.sent.find((x) => x.action === 'DelegateGroupCoordinationTo')!.body, new RegExp(`<NewCoordinator>${KITCHEN}</NewCoordinator><RejoinGroup>0`));
      assert.deepEqual(sent('BecomeCoordinatorOfStandaloneGroup'), [], 'the old leader already left');
      assert.deepEqual(sent('Pause'), ['localhost'], 'and is paused, so the music stops there');
      assert.equal(sonos.state.localhost, 'PAUSED_PLAYBACK');
      assert.equal(sonos.state['127.0.0.1'], 'PLAYING', 'the room kept keeps playing');
    });

    it('everywhere adds every speaker; a bad list is refused', async () => {
      await post(kitchen, 'play-on', { everywhere: true });
      assert.deepEqual(sonos.sent.filter((x) => /x-rincon:/.test(x.body)).map((x) => x.host), ['localhost']);
      for (const bad of [{ rooms: [] }, { rooms: [99999] }, { rooms: 'all' }, {}]) assert.equal((await post(kitchen, 'play-on', bad)).status, 400, JSON.stringify(bad));
    });

    it('moves the whole group’s volume on its leader', async () => {
      sonos.grouped = true;
      assert.equal((await post(kitchen, 'group-volume', { step: 'up' })).status, 200);
      assert.deepEqual(sonos.sent.filter((x) => /GroupVolume/.test(x.action)).map((x) => `${x.host} ${x.action}`).filter((x) => !x.includes('Get')),
        ['localhost SnapshotGroupVolume', 'localhost SetRelativeGroupVolume']);
      assert.match(sonos.sent.find((x) => x.action === 'SetRelativeGroupVolume')!.body, /<Adjustment>2<\/Adjustment>/);
      assert.equal((await post(kitchen, 'group-volume', { step: 5 })).status, 400);
    });
  });

  describe('music by Chat and voice', () => {
    let nlp: typeof import('../nlp/music');
    let spotifyServer: http.Server;
    const searches: string[] = [];
    // Spotify's own speakers, and what HomeHub asked them to do.
    const spDevices = [
      { id: 'dev-office', name: 'Office Display', type: 'CastVideo', is_active: false, is_restricted: false, supports_volume: true, volume_percent: 40 },
      { id: 'dev-echo', name: 'theone’s Echo Show 5 2nd Gen', type: 'Speaker', is_active: false, is_restricted: false, supports_volume: true, volume_percent: 30 },
      { id: 'dev-phone', name: 'Pixel 8', type: 'Smartphone', is_active: false, is_restricted: false, supports_volume: false, volume_percent: null },
    ];
    let spPlaying: { device: typeof spDevices[number]; is_playing: boolean } | null = null;
    const spSent: string[] = [];
    const id22 = (c: string) => c.repeat(22);
    const track = (id: string, name: string, artist: string) => ({ uri: `spotify:track:${id22(id)}`, name, artists: [{ name: artist }], album: { uri: `spotify:album:${id22(id.toUpperCase())}`, name: `${name} album`, images: [] } });
    const page = <T>(items: T[]) => ({ items, total: items.length, next: null });

    before(async () => {
      nlp = await import('../nlp/music');
      spotifyServer = http.createServer((req, res) => {
        const u = new URL(req.url ?? '', 'http://x');
        res.setHeader('content-type', 'application/json');
        if (u.pathname === '/api/search') {
          const q = u.searchParams.get('q') ?? '';
          searches.push(q);
          if (/good riddance/i.test(q)) return res.end(JSON.stringify({ tracks: page([track('g', 'Good Riddance (Time of Your Life)', 'Green Day')]), albums: page([]), playlists: page([]) }));
          if (/陳奕迅/.test(q)) return res.end(JSON.stringify({ tracks: page([track('e', '十年', '陳奕迅')]), albums: page([]), playlists: page([{ uri: `spotify:playlist:${id22('p')}`, name: '陳奕迅 精選', owner: { display_name: 'Fan' }, images: [] }]) }));
          if (/sleep/i.test(q)) return res.end(JSON.stringify({ tracks: page([]), albums: page([]), playlists: page([
            { uri: `spotify:playlist:${id22('s')}`, name: 'Deep Sleep Piano', owner: { display_name: 'Calm' }, images: [] },
            { uri: `spotify:playlist:${id22('l')}`, name: 'Lullabies for Baby Sleep', owner: { display_name: 'Kids' }, images: [] },
          ]) }));
          // The sounds of nature: one playlist of the sound, named for it, and one of music named like it.
          const sound = ['thunder', 'ocean', 'rain', 'waterfall', 'forest', 'fire'].findIndex((w) => q.toLowerCase().includes(w));
          const named = ['Thunderstorm', 'Ocean', 'Rain', 'Waterfall', 'Forest', 'Fireplace'][sound];
          if (sound >= 0) return res.end(JSON.stringify({ tracks: page([]), albums: page([]), playlists: page([
            { uri: `spotify:playlist:${id22('wxyzuv'[sound])}`, name: `${named} sounds for Sleep`, owner: { display_name: 'Nature' }, images: [] },
            { uri: `spotify:playlist:${id22('WXYZUV'[sound])}`, name: `${named} Jazz Hits`, owner: { display_name: 'Music' }, images: [] },
          ]) }));
          if (/live in berlin/i.test(q)) return res.end(JSON.stringify({ tracks: page([]), albums: page([{ uri: `spotify:album:${id22('b')}`, name: 'Live in Berlin', artists: [{ name: 'Depeche Mode' }], images: [] }]), playlists: page([]) }));
          return res.end(JSON.stringify({ tracks: page([]), albums: page([]), playlists: page([]) }));
        }
        if (u.pathname === '/api/me/playlists') return res.end(JSON.stringify(page([{ uri: `spotify:playlist:${id22('c')}`, name: 'Sunday Chill', owner: { display_name: 'Jeff' }, images: [] }])));
        if (u.pathname === '/api/me/albums') return res.end(JSON.stringify(page([])));
        // A song's album: Good Riddance's only, so the others play alone, as before.
        if (u.pathname === `/api/tracks/${id22('g')}`) return res.end(JSON.stringify({ album: { uri: `spotify:album:${id22('G')}` } }));
        if (u.pathname === '/api/me/player/devices') return res.end(JSON.stringify({ devices: spDevices }));
        if (u.pathname === '/api/me/player' && req.method === 'GET') { if (!spPlaying) { res.statusCode = 204; return res.end(); } return res.end(JSON.stringify(spPlaying)); }
        if ((u.pathname.startsWith('/api/me/player/') || u.pathname === '/api/me/player') && (req.method === 'PUT' || req.method === 'POST')) {
          let body = '';
          req.on('data', (c) => { body += c; });
          req.on('end', () => { spSent.push(`${req.method} ${u.pathname.slice(4)}${u.search}${body ? ` ${body}` : ''}`); res.setHeader('content-type', 'text/plain'); res.end('etagLikeAnswer'); });
          return;
        }
        res.statusCode = 404; res.end('{}');
      });
      await new Promise<void>((ok) => spotifyServer.listen(0, '127.0.0.1', () => ok()));
      const sp = await import('../spotify/spotify');
      const port = (spotifyServer.address() as AddressInfo).port;
      sp.setSpotifyForTests(`http://127.0.0.1:${port}/accounts`, `http://127.0.0.1:${port}/api`);
      sp.setClientId('0123456789abcdef0123456789abcdef');
      db.prepare("DELETE FROM devices WHERE driver_type = 'sonos'").run();
      db.prepare("INSERT INTO devices (alias, ip, room, driver_type, driver_config, nicknames) VALUES ('Kitchen Sonos', '127.0.0.1', 'Kitchen', 'sonos', ?, ?)").run(JSON.stringify({ uuid: KITCHEN }), JSON.stringify(['廚房喇叭']));
      db.prepare("INSERT INTO devices (alias, ip, room, driver_type, driver_config) VALUES ('Living room Sonos', 'localhost', 'Living room', 'sonos', ?)").run(JSON.stringify({ uuid: LIVING }));
      const user = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Jeff', 'x', 'admin')").run().lastInsertRowid);
      db.prepare('INSERT INTO spotify_accounts (user_id, refresh_token, access_token, expires_at) VALUES (?, ?, ?, ?)').run(user, 'rt', 'at', Date.now() + 3_600_000);
      who = `user:${user}`;
    });
    let who = '';

    after(() => { spotifyServer.close(); });
    beforeEach(() => { searches.length = 0; });

    const played = (host: string) => sonos.sent.filter((x) => x.host === host && (x.action === 'AddURIToQueue' || x.action === 'SetAVTransportURI'));

    it('reads what to play, and the controls, in each language, and leaves everything else alone', () => {
      const cases: [string, Record<string, unknown> | null][] = [
        ['play Good Riddance by Green Day in the kitchen', { op: 'play', what: 'Good Riddance', by: 'Green Day', room: 'kitchen' }],
        ['Play the album Dookie', { op: 'play', what: 'Dookie', kind: 'album' }],
        ['play my Chill playlist', { op: 'play', what: 'Chill', kind: 'playlist' }],
        ['play some Jacky Cheung', { op: 'play', what: 'Jacky Cheung', kind: 'artist' }],
        ['play my Sunday Chill playlist on google home', { op: 'play', what: 'Sunday Chill', kind: 'playlist', room: 'google home' }],
        ['pause google home', { op: 'pause', room: 'google home' }], ['resume the echo', { op: 'resume', room: 'echo' }],
        ['skip the kitchen sonos', { op: 'next', room: 'kitchen' }], ['stop the dishwasher', null],
        ['play it again', { op: 'restart' }], ['restart the song in the kitchen', { op: 'restart', room: 'kitchen' }], ['從頭播呢首歌', { op: 'restart', lang: 'yue' }],
        ['从头播放', { op: 'restart', lang: 'zh' }], ['继续播放', { op: 'resume', lang: 'zh' }], ['phát lại bài này', { op: 'restart', lang: 'vi' }],
        ['phát lại bài trước', { op: 'previous' }], ['play Again by Lenny Kravitz', { op: 'play', what: 'Again', by: 'Lenny Kravitz' }],
        ['next song', { op: 'next' }], ['turn it down', { op: 'quieter' }], ['set the volume to 25 in the kitchen', { op: 'volume', level: 25, room: 'kitchen' }],
        ['pause the music', { op: 'pause' }], ['play music', { op: 'resume' }],
        ['喺廚房播陳奕迅嘅歌', { op: 'play', what: '陳奕迅', kind: 'artist', room: '廚房', lang: 'yue' }],
        ['播陳奕迅嘅十年', { op: 'play', what: '十年', by: '陳奕迅', lang: 'yue' }],
        ['播放周杰伦的专辑', { op: 'play', what: '周杰伦', kind: 'album', lang: 'zh' }],
        // Asked of the voice speaker: 唱 for play, heard as 枪, the singers straight after the song.
        ['唱沉默是金許冠傑張國榮喺廚房喇叭', { op: 'play', what: '沉默是金許冠傑張國榮', room: '廚房喇叭', lang: 'yue' }],
        ['枪沉默是金许冠杰张国荣喺厨房喇叭。', { op: 'play', what: '沉默是金许冠杰张国荣', room: '厨房喇叭', lang: 'yue' }],
        ['喺廚房唱首十年', { op: 'play', what: '十年', room: '廚房' }], ['唱片', null],
        // 的 inside a title isn't "by" (2026-12-03): 真的愛你 is one song, not 愛你 by 真.
        ['唱真的愛你beyond喺廚房', { op: 'play', what: '真的愛你beyond', by: undefined, room: '廚房' }],
        ['播陳奕迅的十年', { op: 'play', what: '十年', by: '陳奕迅' }],
        // The room first, with no 喺 (from Chat, 2026-12-02): a speaker word or a room with a speaker.
        ['廚房喇叭唱沉默是金許冠傑', { op: 'play', what: '沉默是金許冠傑', room: '廚房喇叭', lang: 'yue' }],
        // The room last, with no 喺, by its speaker word (2026-12-08).
        ['唱李克勤總有你鼓勵廚房喇叭', { op: 'play', what: '李克勤總有你鼓勵', room: '廚房喇叭', lang: 'yue' }],
        ['播沉默是金喺客廳音響', { op: 'play', what: '沉默是金', room: '客廳音響', lang: 'yue' }],
        ['廚房喇叭播沉默是金許冠傑張國榮', { op: 'play', what: '沉默是金許冠傑張國榮', room: '廚房喇叭' }],
        ['廚房播陳奕迅嘅歌', { op: 'play', what: '陳奕迅', kind: 'artist', room: '廚房' }],
        ['厨房音响播放十年', { op: 'play', what: '十年', room: '厨房音响', lang: 'zh' }],
        ['廚房喇叭暫停', { op: 'pause', room: '廚房喇叭' }],
        ['電視播新聞', null],
        // Missed by voice (2026-12-01): "on the music" was read as a room, and 開音樂 wasn't known.
        ['Turn on the music.', { op: 'resume', room: undefined }], ['turn on the music in the kitchen', { op: 'resume', room: 'kitchen' }],
        ['開音樂', { op: 'resume', lang: 'yue' }], ['打开音乐', { op: 'resume', lang: 'zh' }], ['turn on the kitchen lights', null],
        ['下一首', { op: 'next' }], ['大聲啲', { op: 'louder', lang: 'yue' }], ['细声点', { op: 'quieter', lang: 'zh' }],
        ['音量調到三十', { op: 'volume', level: 30 }], ['暫停音樂', { op: 'pause' }],
        ['phát bài Diễm Xưa', { op: 'play', what: 'Diễm Xưa', kind: 'track', lang: 'vi' }],
        ['phát nhạc Trịnh Công Sơn ở phòng khách', { op: 'play', what: 'Trịnh Công Sơn', kind: 'artist', room: 'phòng khách' }],
        ['bài tiếp theo', { op: 'next' }], ['âm lượng 20', { op: 'volume', level: 20 }],
        // Skipping and going back as people say it (2026-12-11): some were read as a song called "上一首".
        ...['next one', 'skip it', 'skip this one', 'go to the next song', 'next song please', '轉歌', '換歌', '切歌', '跳去下一首', '聽下一首',
          'qua bài', 'bài kế tiếp', 'chuyển bài khác', 'nghe bài tiếp'].map((t): [string, Record<string, unknown>] => [t, { op: 'next' }]),
        ...['go back to the previous song', 'rewind to the previous song', 'play the song before', 'previous one', 'go back one song',
          '翻上一首', '播返上一首', '播放上一首', '再聽上一首', '返轉頭上一首', 'lùi bài', 'bài lúc nãy', 'phát bài trước', 'trở lại bài trước']
          .map((t): [string, Record<string, unknown>] => [t, { op: 'previous' }]),
        ['qua bài', { op: 'next', lang: 'vi' }], ['play Beyoncé', { op: 'play', what: 'Beyoncé', lang: 'en' }], ['play Next by Ariana', { op: 'play', what: 'Next' }],
        ['turn on the kitchen lights', null], ['turn off the kitchen sonos', null], ['what is playing', null],
        ['開廚房燈', null], ['放水', null], ['bật đèn bếp', null],
        // Asking what can be done, not naming anything.
        ['can you play a playlist', null], ['can you play an album by voice?', null], ['can you play a song', null], ['play something', null],
        ['can you play the Dookie album', { op: 'play', what: 'Dookie', kind: 'album' }],
        ['can you play a playlist called Chill', { op: 'play', what: 'Chill', kind: 'playlist' }],
        // The room first, in any language (2026-12-03), read as if it came last.
        ['in the kitchen, play Good Riddance by Green Day', { op: 'play', what: 'Good Riddance', by: 'Green Day', room: 'kitchen' }],
        ['on the kitchen speaker play jazz', { op: 'play', what: 'jazz', room: 'kitchen' }],
        ['In the living room play Live in Berlin', { op: 'play', what: 'Live in Berlin', room: 'living room' }],
        ['kitchen play jazz', { op: 'play', what: 'jazz', room: 'kitchen' }],
        ['kitchen sonos: pause', { op: 'pause', room: 'kitchen' }], ['in the kitchen volume 30', { op: 'volume', level: 30, room: 'kitchen' }],
        ['in the kitchen turn it up', { op: 'louder', room: 'kitchen' }], ['in the kitchen next song', { op: 'next', room: 'kitchen' }],
        ['沉默是金喺廚房播', { op: 'play', what: '沉默是金', room: '廚房', lang: 'yue' }],
        ['十年在厨房播放', { op: 'play', what: '十年', room: '厨房', lang: 'zh' }],
        ['ở bếp phát nhạc Trịnh Công Sơn', { op: 'play', what: 'Trịnh Công Sơn', kind: 'artist', room: 'bếp', lang: 'vi' }],
        ['ở phòng khách, tạm dừng nhạc', { op: 'pause', room: 'phòng khách' }],
        // ...but not anything else that starts with a room, or words that only might be one.
        ['in the kitchen turn on the lights', null], ['in the kitchen turn off the lamp', null], ['kitchen lights on', null],
        ['hotel california play', null], ['garage play', null], ['in the kitchen', null], ['ở bếp tắt đèn', null], ['ở bếp bật đèn', null],
        ['喺廚房開燈', null], ['廚房熄燈', null],
      ];
      // 妳 in a title is 你 (Spotify's 真的愛妳, said 真的愛你): the original over the live version.
      assert.ok(nlp.fit('真的愛妳', '真的愛你beyond') > nlp.fit('真的愛你 - Live', '真的愛你beyond'), '真的愛妳 over the live version');
      for (const [text, want] of cases) {
        const got = nlp.readMusic(text) as Record<string, unknown> | null;
        if (!want) { assert.equal(got, null, text); continue; }
        for (const [k, v] of Object.entries(want)) assert.deepEqual(got?.[k], v, `${text}: ${k}`);
      }
    });

    it('says it’s the last song, or the first, when there’s none after or before (2026-12-11: 換歌, then 下一首 on 11 of 11)', async () => {
      sonos.state['127.0.0.1'] = 'PLAYING';
      sonos.at = 10; sonos.of = 11;
      assert.match((await nlp.runMusicCommand('換歌', who))?.response ?? '', /下一首/);
      assert.equal(sonos.at, 11);
      assert.equal((await nlp.runMusicCommand('下一首', who))?.response, '呢首已經係最後一首，冇下一首喇。');
      sonos.at = 1;
      assert.equal((await nlp.runMusicCommand('go back to the previous song', who))?.response, 'That’s the first song in the queue: there’s none before it.');
      sonos.radio = true;
      assert.equal((await nlp.runMusicCommand('next song', who))?.response, 'What’s playing can’t skip.', 'a radio station: no next song at all');
    });

    it('plays a Sonos Favorite by name, in the room said', async () => {
      const r = (await nlp.runMusicCommand('play Morning Song in the kitchen', who))!;
      assert.equal(r.response, 'Playing Morning Song on Kitchen Sonos.');
      assert.ok(played('127.0.0.1').length, 'started on the kitchen');
      assert.equal(played('localhost').length, 0);
      assert.deepEqual(r.actions[0].result, { success: true, alias: 'Kitchen Sonos', title: 'Morning Song' });
      assert.deepEqual(searches, [], 'no Spotify search needed');
    });

    it('the AI’s play_music tool plays the same way, however it was asked (2026-12-02)', async () => {
      sonos.sent = [];
      const r = await nlp.runMusicTool({ what: 'Morning Song', room: '廚房' }, who, 'en');
      assert.ok(!('error' in r));
      assert.equal(r.response, 'Playing Morning Song on Kitchen Sonos.');
      assert.ok(played('127.0.0.1').length, 'started on the kitchen');
      assert.deepEqual(await nlp.runMusicTool({ action: 'volume', level: 300 }, who, 'en'), { error: 'level must be 0 to 100' });
      assert.deepEqual(await nlp.runMusicTool({ action: 'shuffle' }, who, 'en'), { error: 'action must be one of play, pause, resume, next, previous, louder, quieter, volume' });
    });

    it('a room said plays there only: the rooms grouped with it leave and stop', async () => {
      // Grouped by All rooms: the Living room leads, the Kitchen follows.
      sonos.grouped = true; sonos.sent = [];
      await nlp.runMusicCommand('play Morning Song in the kitchen', who);
      assert.deepEqual(sonos.sent.filter((x) => x.action === 'DelegateGroupCoordinationTo').map((x) => x.host), ['localhost'], 'the Kitchen takes the group over');
      assert.ok(sonos.sent.some((x) => x.host === 'localhost' && x.action === 'Pause'), 'the Living room stops');
      assert.ok(played('127.0.0.1').length, 'and it plays in the Kitchen');
      sonos.grouped = true; sonos.sent = [];
      await nlp.runMusicCommand('play Morning Song in the living room', who);
      assert.deepEqual(sonos.sent.filter((x) => x.action === 'BecomeCoordinatorOfStandaloneGroup').map((x) => x.host), ['127.0.0.1'], 'the Kitchen leaves');
      assert.ok(played('localhost').length);
      // A protected speaker in the group isn't taken out.
      db.prepare("UPDATE devices SET is_protected = 1 WHERE ip = 'localhost'").run();
      try {
        sonos.grouped = true; sonos.sent = [];
        await nlp.runMusicCommand('play Morning Song in the kitchen', who);
        assert.deepEqual(sonos.sent.filter((x) => /BecomeCoordinator|DelegateGroup|^Pause$/.test(x.action)).map((x) => x.host), [], 'the protected Living room is left in the group');
        assert.ok(played('localhost').length, 'the group plays it, through its leader');
      } finally { db.prepare("UPDATE devices SET is_protected = 0 WHERE ip = 'localhost'").run(); }
      // No room said: the group plays it, as before.
      sonos.grouped = true; sonos.sent = []; sonos.state.localhost = 'PLAYING';
      await nlp.runMusicCommand('play Morning Song', who);
      assert.deepEqual(sonos.sent.filter((x) => /BecomeCoordinator|DelegateGroup/.test(x.action)), []);
      sonos.grouped = false; sonos.state.localhost = 'STOPPED';
    });

    it('"Which speaker?" is answered by the room alone, by voice or in Chat', async () => {
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      assert.equal(await nlp.runMusicRoomAnswer('kitchen', who), null, 'nothing asked: a room alone is nothing');
      const q = (await nlp.runMusicCommand('play Morning Song', who))!;
      assert.match(q.response, /^Which speaker\?/);
      assert.equal(q.listen, true);
      assert.equal(await nlp.runMusicRoomAnswer('turn on the kitchen light', who), null, 'a command with a room in it is still that command');
      assert.equal(await nlp.runMusicRoomAnswer('the bathroom', who), null, 'not a speaker');
      sonos.sent = [];
      assert.equal((await nlp.runMusicRoomAnswer('Kitchen.', who))!.response, 'Playing Morning Song on Kitchen Sonos.');
      assert.ok(played('127.0.0.1').length);
      assert.equal(await nlp.runMusicRoomAnswer('kitchen', who), null, 'answered once');

      // Asked aloud in Cantonese: no English names to read out, and 喺廚房 answers it.
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      const yue = (await nlp.runMusicCommand('播陳奕迅嘅歌', 'voice'))!;
      assert.equal(yue.response, '邊間房嘅喇叭？例如廚房。');
      // Typed in Chat in Cantonese, the speakers are named by their rooms in Cantonese (2026-12-05).
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      assert.equal((await nlp.runMusicCommand('播陳奕迅嘅歌', who))!.response, '邊個喇叭？講埋房間，例如「喺廚房播」：廚房、客廳。');
      await nlp.runMusicRoomAnswer('廚房', who);
      // In the app's Chat, a button for each room to tap, which answers it (offers.ts); a voice speaker gets none.
      const { collectingOffers } = await import('../nlp/offers');
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      const offered: unknown[] = [];
      await collectingOffers(offered as never, () => nlp.runMusicCommand('播陳奕迅嘅歌', who));
      assert.deepEqual(offered, [{ kind: 'choices', choices: ['廚房', '客廳'] }]);
      assert.equal((await nlp.runMusicRoomAnswer('廚房', who))!.response, '喺廚房播緊歌單「陳奕迅 精選」。', 'the tapped room answers it');
      // A speaker asked for that isn't one: said so, not taken as part of the song (唱總有你鼓勵李克勤喺文房喇叭, 2026-12-05).
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      assert.equal((await nlp.runMusicCommand('唱總有你鼓勵李克勤喺地庫喇叭', who))!.response, '「地庫喇叭」冇 Sonos 喇叭。');
      assert.equal((await nlp.runMusicRoomAnswer('喺廚房呀', 'voice'))!.response, '喺廚房播緊歌單「陳奕迅 精選」。');
      // As heard on the Pi (2026-12-02): "say" from the question, and the wake word misheard, around the room.
      for (const said of ['讲厨房。', '大佬厨房喇叭。']) {
        sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
        await nlp.runMusicCommand('播陳奕迅嘅歌', 'voice');
        assert.equal((await nlp.runMusicRoomAnswer(said, 'voice'))?.response, '喺廚房播緊歌單「陳奕迅 精選」。', said);
      }
      // 唱真的愛你beyond, heard by a speaker listening for Cantonese (2026-12-03): 的 made it read as
      // Mandarin, so it asked in Mandarin. Asked in the language the speaker heard; Chat still guesses.
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      assert.equal((await nlp.runMusicCommand('唱真的愛你beyond', 'voice', undefined, 'yue'))!.response, '邊間房嘅喇叭？例如廚房。');
      // Answered in Cantonese too (this test's Spotify doesn't have the song).
      assert.equal((await nlp.runMusicRoomAnswer('廚房', 'voice', 'yue'))!.response, '喺 Sonos 最愛同 Spotify 都搵唔到「真的愛你beyond」。');
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      // 的 is part of the title (真的愛你, by Beyond), and Cantonese is written with it too: with no language heard and no
      // Mandarin sign, Cantonese (language/lang.ts). Simplified characters are Mandarin.
      assert.equal((await nlp.runMusicCommand('唱真的愛你beyond', 'voice'))!.response, '邊間房嘅喇叭？例如廚房。', 'no language heard, no Mandarin sign: Cantonese');
      assert.equal((await nlp.runMusicCommand('播放真的爱你beyond', 'voice'))!.response, '哪个房间的音箱？比如厨房。', 'simplified characters: Mandarin');
      await nlp.runMusicRoomAnswer('厨房', 'voice');
      sonos.state['127.0.0.1'] = 'STOPPED'; sonos.state.localhost = 'STOPPED';
      await nlp.runMusicCommand('播陳奕迅嘅歌', 'voice');
      assert.equal(await nlp.runMusicRoomAnswer('開廚房燈', 'voice'), null, 'a command naming the room is still that command');
      assert.equal(await nlp.runMusicRoomAnswer('turn on the kitchen light', 'voice'), null);
      assert.ok(await nlp.runMusicRoomAnswer('the kitchen one', 'voice'));
      // Chat still lists the speakers, by their rooms in Cantonese; another music command in between drops the question.
      sonos.state['127.0.0.1'] = 'STOPPED';
      assert.match((await nlp.runMusicCommand('播陳奕迅嘅歌', who))!.response, /廚房、客廳/);
      await nlp.runMusicCommand('next song in the kitchen', who);
      assert.equal(await nlp.runMusicRoomAnswer('廚房', who), null);
      assert.equal(nlp.roomAlone('in the living room'), 'living room');
    });

    it('finds a song on Spotify, by its artist, and plays it through Sonos', async () => {
      const r = (await nlp.runMusicCommand('play Good Riddance by Green Day in the living room', who))!;
      assert.equal(r.response, 'Playing Good Riddance (Time of Your Life) by Green Day on Living room Sonos.');
      assert.deepEqual(searches, ['Good Riddance artist:Green Day']);
      assert.match(played('localhost').map((x) => x.body).join(''), /spotify%3atrack%3agggg/);
    });

    it('in Cantonese: an artist’s songs, in a room said in Chinese, answered in Cantonese', async () => {
      const r = (await nlp.runMusicCommand('喺廚房播陳奕迅嘅歌', who))!;
      assert.equal(r.response, '喺廚房播緊歌單「陳奕迅 精選」。');
      assert.match(played('127.0.0.1').map((x) => x.body).join(''), /spotify%3aplaylist%3apppp/);
    });

    it('plays the asker’s own playlist before searching', async () => {
      const r = (await nlp.runMusicCommand('play my Sunday Chill playlist in the kitchen', who))!;
      assert.equal(r.response, 'Playing the playlist Sunday Chill on Kitchen Sonos.');
      assert.deepEqual(searches, []);
    });

    it('"in Berlin" that isn’t a room is part of the title', async () => {
      const r = (await nlp.runMusicCommand('play Live in Berlin', who));
      // Two speakers and nothing playing: which one?
      assert.match(r!.response, /^Which speaker\?/);
      sonos.state['127.0.0.1'] = 'PLAYING';
      const r2 = (await nlp.runMusicCommand('play Live in Berlin', who))!;
      assert.equal(r2.response, 'Playing the album Live in Berlin by Depeche Mode on Kitchen Sonos.');
      assert.deepEqual(searches, ['Live in Berlin']);
    });

    it('someone without Spotify searches with the household’s; with no Spotify at all, says how', async () => {
      const r = (await nlp.runMusicCommand('play Good Riddance in the kitchen', 'voice'))!;
      assert.match(r.response, /^Playing Good Riddance/);
      const rows = db.prepare('SELECT * FROM spotify_accounts').all();
      db.prepare('DELETE FROM spotify_accounts').run();
      try {
        const none = (await nlp.runMusicCommand('播陳奕迅嘅十年 喺廚房', 'voice'))!;
        assert.match(none.response, /^「十年」唔喺 Sonos 最愛入面/);
      } finally {
        for (const a of rows as { user_id: number; refresh_token: string; access_token: string; expires_at: number }[]) {
          db.prepare('INSERT INTO spotify_accounts (user_id, refresh_token, access_token, expires_at) VALUES (?, ?, ?, ?)').run(a.user_id, a.refresh_token, a.access_token, a.expires_at);
        }
      }
    });

    it('next, louder, volume and pause go to the room said, or to what’s playing', async () => {
      assert.equal((await nlp.runMusicCommand('next song in the kitchen', who))!.response, 'Next song on Kitchen Sonos.');
      assert.ok(sonos.sent.some((x) => x.host === '127.0.0.1' && x.action === 'Next'));
      sonos.state.localhost = 'PLAYING';
      assert.equal((await nlp.runMusicCommand('大聲啲', who))!.response, '客廳大聲咗。');
      assert.match(sonos.sent.find((x) => x.action === 'SetRelativeGroupVolume')!.body, new RegExp(`<Adjustment>${nlp.SAID_STEP}</Adjustment>`));
      assert.equal((await nlp.runMusicCommand('âm lượng 20 ở phòng khách', who))!.response, 'Âm lượng phòng khách: 20.');
      assert.equal(sonos.volume.localhost, 20);
      assert.equal((await nlp.runMusicCommand('play it again in the kitchen', who))!.response, 'Starting the song again on Kitchen Sonos.');
      const seek = sonos.sent.filter((x) => x.host === '127.0.0.1' && x.action === 'Seek').at(-1)!;
      assert.match(seek.body, /<Unit>REL_TIME<\/Unit><Target>0:00:00<\/Target>/);
      sonos.state['127.0.0.1'] = 'PAUSED_PLAYBACK';
      assert.equal((await nlp.runMusicCommand('pause the music', who))!.response, 'Paused Living room Sonos.');
      assert.equal(sonos.state.localhost, 'PAUSED_PLAYBACK');
      assert.equal((await nlp.runMusicCommand('play music in the bathroom', who))!.response, 'There’s no Sonos speaker for “bathroom”.');
    });

    it('plays and controls a Google or Echo speaker through Spotify, when no Sonos is in the room said', async () => {
      spSent.length = 0;
      assert.equal((await nlp.runMusicCommand('play Good Riddance by Green Day on the office display', who))!.response,
        'Playing Good Riddance (Time of Your Life) by Green Day on Office Display.');
      // From its album, at the song, so next and previous have somewhere to go (2026-12-05).
      assert.deepEqual(spSent.at(-1), `PUT /me/player/play?device_id=dev-office {"context_uri":"spotify:album:${id22('G')}","offset":{"uri":"spotify:track:${id22('g')}"}}`);
      assert.equal((await nlp.runMusicCommand('play my Sunday Chill playlist on the echo', who))!.response, 'Playing the playlist Sunday Chill on theone’s Echo Show 5 2nd Gen.');
      assert.deepEqual(spSent.at(-1), `PUT /me/player/play?device_id=dev-echo {"context_uri":"spotify:playlist:${id22('c')}"}`);
      assert.equal((await nlp.runMusicCommand('喺書房播陳奕迅嘅歌', who))!.response, '喺書房播緊歌單「陳奕迅 精選」。');
      // Asked in Cantonese, an artist Spotify names only in English is left out, not mixed in (2026-12-05).
      assert.equal((await nlp.runMusicCommand('喺書房播Good Riddance', who))!.response, '喺書房播緊「Good Riddance (Time of Your Life)」。');
      assert.equal((await nlp.runMusicCommand('louder in the office', who))!.response, 'Louder on Office Display.');
      assert.equal(spSent.at(-1), `PUT /me/player/volume?device_id=dev-office&volume_percent=${40 + nlp.SAID_STEP}`);
      assert.match((await nlp.runMusicCommand('louder on the pixel', who))!.response, /can’t change that speaker’s volume/);
      for (const said of ['google home', 'the Google Nest Hub', 'google']) assert.equal(nlp.connectForRoom(said, spDevices.map((d) => ({ id: d.id, name: d.name, type: d.type, active: false, volume: null })))?.name, 'Office Display', said);
      assert.equal((await nlp.runMusicCommand('pause google home', who))!.response, 'Paused Office Display.');
      assert.equal((await nlp.runMusicCommand('play my Sunday Chill playlist on alexa', who))!.response, 'Playing the playlist Sunday Chill on theone’s Echo Show 5 2nd Gen.');
      // No room and no Sonos playing: what Spotify is playing, wherever it is.
      spPlaying = { device: spDevices[0], is_playing: true };
      try {
        assert.equal((await nlp.runMusicCommand('pause the music', who))!.response, 'Paused Office Display.');
        assert.equal(spSent.at(-1), 'PUT /me/player/pause?device_id=dev-office');
        assert.equal((await nlp.runMusicCommand('play it again', who))!.response, 'Starting the song again on Office Display.');
        assert.equal(spSent.at(-1), 'PUT /me/player/seek?device_id=dev-office&position_ms=0');
      } finally { spPlaying = null; }
      // Neither a Sonos nor a Spotify speaker: as before.
      assert.equal((await nlp.runMusicCommand('play music in the garage', who))!.response, 'There’s no Sonos speaker for “garage”.');
      assert.ok(!sonos.sent.some((x) => x.action === 'SetAVTransportURI' && /dev-/.test(x.body)), 'no Sonos was touched');
    });

    it('with someone else’s Spotify, only the home’s speakers, never their phone or what they’re playing; never a protected device', async () => {
      spSent.length = 0;
      // A voice speaker plays with the household’s Spotify: the Echo is fine, Jeff’s phone isn’t.
      assert.equal((await nlp.runMusicCommand('play Good Riddance on the echo', 'voice'))!.response, 'Playing Good Riddance (Time of Your Life) by Green Day on theone’s Echo Show 5 2nd Gen.');
      assert.equal((await nlp.runMusicCommand('pause the music on the pixel', 'voice'))!.response, 'There’s no Sonos speaker for “pixel”.');
      // No room, no Sonos playing, Jeff’s Spotify playing on the Office Display: not the voice speaker’s to pause.
      spPlaying = { device: spDevices[0], is_playing: true };
      try {
        const before = spSent.length;
        await nlp.runMusicCommand('pause the music', 'voice');
        assert.equal(spSent.slice(before).filter((x) => x.includes('/pause')).length, 0);
      } finally { spPlaying = null; }
      // A protected device Spotify also lists isn’t reached through it.
      db.prepare("INSERT INTO devices (alias, ip, room, driver_type, is_protected) VALUES ('Office Display', '10.9.9.9', 'Office', 'lgtv', 1)").run();
      try {
        const before = spSent.length;
        assert.doesNotMatch((await nlp.runMusicCommand('play Good Riddance on the office display', who))!.response, /Office Display/);
        assert.equal(spSent.length, before);
      } finally { db.prepare("DELETE FROM devices WHERE alias = 'Office Display'").run(); }
      // Named a little differently from Spotify's name, or by a nickname: still not reached.
      db.prepare("INSERT INTO devices (alias, ip, room, driver_type, is_protected, nicknames) VALUES ('Office Display TV', '10.9.9.8', 'Office', 'lgtv', 1, '[\"study screen\"]')").run();
      try {
        const before = spSent.length;
        await nlp.runMusicCommand('play Good Riddance on the office display', who);
        await nlp.runMusicCommand('louder on the office display', who);
        assert.equal(spSent.length, before, 'nothing sent to Spotify');
      } finally { db.prepare("DELETE FROM devices WHERE alias = 'Office Display TV'").run(); }
      // A protected Sonos named: refused, not looked for on Spotify.
      db.prepare("UPDATE devices SET is_protected = 1 WHERE alias = 'Living room Sonos'").run();
      try {
        assert.equal((await nlp.runMusicCommand('play Good Riddance in the living room', who))!.response, 'Living room Sonos is protected, so it can only be changed from its card.');
      } finally { db.prepare('UPDATE devices SET is_protected = 0').run(); }
    });

    it('the Music page: lists the home’s Google and Echo speakers, plays and controls them, and nothing else', async () => {
      const express = (await import('express')).default;
      const { spotifyRouter } = await import('../routes/spotify');
      const app = express();
      app.use(express.json());
      const me = Number(who.slice(5));
      app.use((req, _res, next) => { req.user = { sub: me, name: 'Jeff', role: 'admin' } as never; next(); });
      app.use('/api/spotify', spotifyRouter);
      const server = await new Promise<http.Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/spotify/speakers`;
      const post = (p: string, body: unknown) => fetch(`${base}/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      // Spotify also lists the Kitchen Sonos, by its room's name: the page plays that itself.
      spDevices.push({ id: 'dev-sonos', name: 'Kitchen', type: 'Speaker', is_active: false, is_restricted: false, supports_volume: true, volume_percent: 10 });
      spPlaying = { device: spDevices[1], is_playing: true, progress_ms: 170_000, item: { name: 'Basket Case', uri: 'spotify:track:bc', duration_ms: 181_000, artists: [{ name: 'Green Day' }], album: { images: [{ url: 'https://i.scdn.co/image/x' }] } } } as never;
      spSent.length = 0;
      try {
        const list = await (await fetch(base)).json() as { speakers: { id: string; name: string }[]; now: unknown };
        assert.deepEqual(list.speakers.map((d) => d.id), ['dev-office', 'dev-echo'], 'not the phone, not the Sonos');
        // leftMs: how long until the song ends, so the page asks again then (2026-12-05).
        assert.deepEqual(list.now, { deviceId: 'dev-echo', playing: true, item: { title: 'Basket Case', artist: 'Green Day', art: 'https://i.scdn.co/image/x', uri: 'spotify:track:bc' }, leftMs: 11_000 });
        const played = await post('dev-office/play', { uri: `spotify:playlist:${id22('c')}` });
        assert.equal(played.status, 200);
        assert.equal(spSent.at(-1), `PUT /me/player/play?device_id=dev-office {"context_uri":"spotify:playlist:${id22('c')}"}`);
        // Spotify still says the Echo (2026-12-10: the Office Display played while Spotify said the Alexa group):
        // the page hears what HomeHub started, and ↻ moves nothing meanwhile.
        assert.equal(((await played.json()) as { started?: { deviceId: string } }).started?.deviceId, 'dev-office');
        assert.equal(((await (await fetch(base)).json()) as { started?: { deviceId: string } }).started?.deviceId, 'dev-office');
        const echoWas = spPlaying;
        spPlaying = null;
        const held = await (await post('dev-office/wake', {})).json() as { woke: boolean; held?: boolean };
        assert.deepEqual([held.woke, held.held], [false, true]);
        assert.ok(!spSent.some((x) => x.startsWith('PUT /me/player ')), 'just started: not moved');
        // Once Spotify says it's playing there, that's what shows, and ↻ is as before.
        spPlaying = { ...(echoWas as object), device: spDevices[0] } as never;
        assert.equal(((await (await fetch(base)).json()) as { started?: unknown }).started, undefined);
        spPlaying = echoWas;
        assert.equal((await post('dev-echo/control', { op: 'pause' })).status, 200);
        assert.equal(spSent.at(-1), 'PUT /me/player/pause?device_id=dev-echo');
        assert.equal((await post('dev-echo/control', { op: 'volume', level: 35 })).status, 200);
        assert.equal(spSent.at(-1), 'PUT /me/player/volume?device_id=dev-echo&volume_percent=35');
        // ↻: while something plays, nothing is moved; with nothing playing, moved there without playing.
        let w = await (await post('dev-office/wake', {})).json() as { woke: boolean };
        assert.equal(w.woke, false);
        assert.ok(!spSent.some((x) => x.startsWith('PUT /me/player ')), 'music playing: not moved');
        spPlaying = null;
        w = await (await post('dev-office/wake', {})).json() as { woke: boolean };
        assert.equal(w.woke, true);
        assert.equal(spSent.at(-1), 'PUT /me/player {"device_ids":["dev-office"],"play":false}');
        assert.equal((await post('dev-phone/wake', {})).status, 404, 'only the home’s speakers');
        const sent = spSent.length;
        for (const [p, body, status] of [
          ['dev-phone/control', { op: 'pause' }, 404], ['dev-sonos/play', { uri: `spotify:track:${id22('g')}` }, 404],
          ['dev-office/play', { uri: 'https://evil.example/x' }, 400], ['dev-office/control', { op: 'restart' }, 400],
          ['dev-office/control', { op: 'volume', level: 101 }, 400], ['nope/control', { op: 'next' }, 404],
        ] as [string, unknown, number][]) assert.equal((await post(p, body)).status, status, p);
        // A protected device Spotify also lists: not shown, not played.
        db.prepare("INSERT INTO devices (alias, ip, room, driver_type, is_protected) VALUES ('Office Display', '10.9.9.9', 'Office', 'lgtv', 1)").run();
        try {
          const l2 = await (await fetch(base)).json() as { speakers: { id: string }[] };
          assert.deepEqual(l2.speakers.map((d) => d.id), ['dev-echo']);
          assert.equal((await post('dev-office/control', { op: 'next' })).status, 404);
        } finally { db.prepare("DELETE FROM devices WHERE alias = 'Office Display'").run(); }
        assert.equal(spSent.length, sent, 'nothing refused reached Spotify');
      } finally {
        spDevices.pop();
        spPlaying = null;
        await new Promise<void>((ok) => server.close(() => ok()));
      }
    });

    it('a protected speaker is left alone, and asked for by name is refused', async () => {
      db.prepare("UPDATE devices SET is_protected = 1 WHERE alias = 'Living room Sonos'").run();
      try {
        sonos.sent = [];
        assert.equal((await nlp.runMusicCommand('pause the music in the living room', who))!.response, 'Living room Sonos is protected, so it can only be changed from its card.');
        // With it out, the kitchen is the only speaker Chat may use.
        assert.equal((await nlp.runMusicCommand('next song', who))!.response, 'Next song on Kitchen Sonos.');
        assert.equal(sonos.sent.filter((x) => x.host === 'localhost' && /Pause|Next|Play/.test(x.action)).length, 0);
      } finally {
        db.prepare('UPDATE devices SET is_protected = 0').run();
      }
    });

    it('a page plays on the speaker, then the queue goes back to its song, volume and playing', async () => {
      const clip = await import('./clip');
      clip.setClipTimingForTests(5, 5, 50);
      // The speech is asked for with the chosen chime, and without one when it's off.
      {
        const bodies: Record<string, unknown>[] = [];
        const bridge = http.createServer((req, res) => {
          let b = '';
          req.on('data', (c) => { b += c; });
          req.on('end', () => { bodies.push(JSON.parse(b)); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ url: 'http://10.0.0.2:39500/x.wav', seconds: 1 })); });
        });
        await new Promise<void>((ok) => bridge.listen(0, '127.0.0.1', () => ok()));
        const was = process.env.VOICE_RECORDING_URL;
        process.env.VOICE_RECORDING_URL = `http://127.0.0.1:${(bridge.address() as AddressInfo).port}`;
        const vb = await import('../system/voice-bridge');
        try {
          await clip.speechFor('Dinner', 'en', '10.0.0.9');
          assert.equal(bodies.at(-1)?.chime, 'dingdong');
          vb.setChime('none');
          await clip.speechFor('Dinner', 'en', '10.0.0.9');
          assert.equal('chime' in (bodies.at(-1) ?? {}), false);
        } finally {
          vb.setChime('dingdong');
          if (was === undefined) delete process.env.VOICE_RECORDING_URL; else process.env.VOICE_RECORDING_URL = was;
          bridge.close();
        }
      }
      sonos.state.localhost = 'PLAYING';
      sonos.volume.localhost = 12;
      sonos.sent = [];
      await clip.playClip('localhost', { uuid: LIVING }, 'http://10.0.0.2:39500/page.wav', 0, 'Dinner is ready');
      const steps = sonos.sent.filter((x) => x.host === 'localhost' && /SetAVTransportURI|SetVolume|Play|Seek/.test(x.action))
        .map((x) => `${x.action} ${/<CurrentURI>([^<]*)/.exec(x.body)?.[1] ?? /<DesiredVolume>(\d+)/.exec(x.body)?.[1] ?? /<Target>([^<]*)/.exec(x.body)?.[1] ?? ''}`.trim());
      assert.deepEqual(steps, [
        'SetAVTransportURI http://10.0.0.2:39500/page.wav', `SetVolume ${clip.PAGE_MIN_VOLUME}`, 'Play',
        'SetVolume 12', `SetAVTransportURI x-rincon-queue:${KITCHEN}#0`, 'Seek 73', 'Play',
      ]);
      assert.equal(sonos.volume.localhost, 12);
    });

    it('a paused speaker says it and stays paused, back on its music', async () => {
      const clip = await import('./clip');
      sonos.state['127.0.0.1'] = 'PAUSED_PLAYBACK';
      sonos.sent = [];
      await clip.playClip('127.0.0.1', { uuid: KITCHEN }, 'http://10.0.0.2:39500/p2.wav', 0);
      const after = sonos.sent.filter((x) => x.host === '127.0.0.1').map((x) => x.action);
      assert.equal(after.filter((a) => a === 'Play').length, 1, 'played the words only');
      assert.ok(after.lastIndexOf('SetAVTransportURI') > after.indexOf('Play'), 'its music put back after');
    });

    it('through Chat, with a tag for what’s playing', async () => {
      const { processMessage } = await import('../nlp/nlp.service');
      const r = await processMessage('play Morning Song in the kitchen', [], who, 'admin');
      assert.equal(r.response, 'Playing Morning Song on Kitchen Sonos.');
      assert.equal(r.actions[0].tool, 'play_music');
    });

    it('plays music for a mood from Spotify, leaving out children’s playlists, and needs Spotify linked', async () => {
      const driver = await import('../drivers/SonosDriver');
      const user = Number(who.split(':')[1]);
      sonos.sent = [];
      const picked = await driver.playMood('127.0.0.1', { uuid: KITCHEN }, 'sleep', user);
      assert.equal(picked.title, 'Deep Sleep Piano');
      assert.ok(played('127.0.0.1').some((x) => x.body.includes(id22('s'))), 'played that playlist');
      assert.ok(searches.some((q) => /sleep/.test(q)));
      await assert.rejects(driver.playMood('127.0.0.1', { uuid: KITCHEN }, 'sleep', null), (err: Error & { code?: string }) => err.code === 'NO_SPOTIFY');
      assert.ok(driver.isPlayChoice({ id: 'mood:sleep', title: 'Sleep music' }));
      assert.ok(!driver.isPlayChoice({ id: 'mood:party', title: 'Party' }));
    });

    it('plays a sound of nature, never music named like it, and Nature sounds a different sound each time', async () => {
      const driver = await import('../drivers/SonosDriver');
      const user = Number(who.split(':')[1]);
      for (const id of ['mood:nature', 'mood:ocean', 'mood:rain', 'mood:waterfall', 'mood:thunderstorm', 'mood:forest', 'mood:fireplace']) {
        assert.ok(driver.isPlayChoice({ id, title: 'Sounds' }), id);
      }
      const rain = await driver.playMood('127.0.0.1', { uuid: KITCHEN }, 'rain', user);
      assert.match(rain.title, /rain/i);
      assert.doesNotMatch(rain.title, /jazz/i, 'music named for the rain is left out');
      const sounds: string[] = [];
      for (let i = 0; i < 6; i++) {
        const picked = await driver.playMood('127.0.0.1', { uuid: KITCHEN }, 'nature', user);
        assert.doesNotMatch(picked.title, /jazz/i);
        sounds.push(picked.title.split(' ')[0].toLowerCase());
      }
      for (let i = 1; i < sounds.length; i++) assert.notEqual(sounds[i], sounds[i - 1], `not the same sound twice running: ${sounds}`);
      await assert.rejects(driver.playMood('127.0.0.1', { uuid: KITCHEN }, 'nature', null),
        (err: Error & { code?: string }) => err.code === 'NO_SPOTIFY' && /Nature sounds are found on Spotify/.test(err.message));
    });
  });
});
