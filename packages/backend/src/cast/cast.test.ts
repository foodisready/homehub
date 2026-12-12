/**
 * Google speakers for pages: the Cast messages, a page said on a fake speaker (volume raised to 30 and put back,
 * stopped after), one playing music left alone, and finding the speakers and their rooms. Against a temp DB.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-cast-test-'));

let cast: typeof import('./castv2');
let spk: typeof import('./speakers');

/** A fake Google speaker: answers as a Cast receiver would, and keeps what it was asked. */
class FakeSpeaker {
  server!: net.Server;
  port = 0;
  busy = false;
  volume = 0.1;
  failLoad = false;
  got: { namespace: string; payload: any }[] = [];

  async start(): Promise<void> {
    this.server = net.createServer((sock) => {
      let buf = Buffer.alloc(0);
      const send = (ns: string, payload: object) => sock.write(cast.encodeMessage('receiver-0', 'sender-homehub', ns, payload));
      const status = (requestId: number, apps: object[]) => send('urn:x-cast:com.google.cast.receiver', { type: 'RECEIVER_STATUS', requestId, status: { applications: apps, volume: { level: this.volume, muted: false } } });
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
          const m = cast.decodeMessage(buf.subarray(4, 4 + buf.readUInt32BE(0)));
          buf = buf.subarray(4 + buf.readUInt32BE(0));
          this.got.push({ namespace: m.namespace, payload: m.payload });
          const p = m.payload;
          if (p.type === 'GET_STATUS') status(p.requestId, this.busy ? [{ appId: 'CC32E753', displayName: 'Spotify', isIdleScreen: false }] : [{ appId: 'E8C28D3C', isIdleScreen: true }]);
          else if (p.type === 'SET_VOLUME') { this.volume = p.volume.level; status(p.requestId, []); }
          else if (p.type === 'LAUNCH') status(p.requestId, [{ appId: 'CC1AD845', transportId: 'web-1', sessionId: 's-1', isIdleScreen: false }]);
          else if (p.type === 'STOP') status(p.requestId, []);
          else if (p.type === 'LOAD') {
            if (this.failLoad) { send('urn:x-cast:com.google.cast.media', { type: 'LOAD_FAILED', requestId: p.requestId }); continue; }
            send('urn:x-cast:com.google.cast.media', { type: 'MEDIA_STATUS', requestId: p.requestId, status: [{ playerState: 'PLAYING' }] });
            setTimeout(() => send('urn:x-cast:com.google.cast.media', { type: 'MEDIA_STATUS', requestId: 0, status: [{ playerState: 'IDLE', idleReason: 'FINISHED' }] }), 30);
          }
        }
      });
    });
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', () => ok()));
    this.port = (this.server.address() as AddressInfo).port;
  }
}

const plain: import('./castv2').Connector = (host, port) => net.connect(port, host);

describe('Google speakers for pages', () => {
  const fake = new FakeSpeaker();
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    (await import('../db')).getDb();
    cast = await import('./castv2');
    spk = await import('./speakers');
    await fake.start();
  });
  after(() => { fake.server.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => { fake.got = []; fake.busy = false; fake.volume = 0.1; fake.failLoad = false; spk.forgetCastForTests(); });

  it('writes and reads a Cast message', () => {
    const b = cast.encodeMessage('a', 'b', 'urn:x', { type: 'PING', 'σ': '粵語' });
    assert.equal(b.readUInt32BE(0), b.length - 4);
    assert.deepEqual(cast.decodeMessage(b.subarray(4)), { source: 'a', destination: 'b', namespace: 'urn:x', payload: { type: 'PING', 'σ': '粵語' } });
  });

  it('says a page: louder if quiet, the clip played to its end, then stopped and the volume put back', async () => {
    const r = await cast.sayOnCast('127.0.0.1', fake.port, 'http://hub/speech/1.wav', 2, 'HomeHub', { connect: plain, stepMs: 1000 });
    assert.equal(r, 'said');
    const types = fake.got.filter((g) => g.payload.type !== 'CONNECT').map((g) => g.payload.type);
    assert.deepEqual(types, ['GET_STATUS', 'SET_VOLUME', 'LAUNCH', 'LOAD', 'STOP', 'SET_VOLUME']);
    const load = fake.got.find((g) => g.payload.type === 'LOAD')!.payload;
    assert.equal(load.media.contentId, 'http://hub/speech/1.wav');
    assert.equal(load.media.contentType, 'audio/wav');
    assert.equal(fake.got.filter((g) => g.payload.type === 'SET_VOLUME')[0].payload.volume.level, 0.3);
    assert.equal(fake.volume, 0.1, 'put back');
  });

  it('leaves a speaker playing music alone, and says so', async () => {
    fake.busy = true;
    assert.equal(await cast.castBusy('127.0.0.1', fake.port, { connect: plain }), true);
    assert.equal(await cast.sayOnCast('127.0.0.1', fake.port, 'http://hub/x.wav', 2, 'HomeHub', { connect: plain, stepMs: 1000 }), 'busy');
    assert.ok(!fake.got.some((g) => g.payload.type === 'LAUNCH'), 'nothing launched');
    fake.busy = false;
    assert.equal(await cast.castBusy('127.0.0.1', fake.port, { connect: plain }), false);
    assert.equal(await cast.castBusy('127.0.0.1', 1, { connect: plain, ms: 300 }), null, 'not answering');
  });

  it('a speaker sending a message too big to be Cast is cut off', async () => {
    const big = net.createServer((sock) => { const len = Buffer.alloc(4); len.writeUInt32BE(10_000_000); sock.write(len); });
    await new Promise<void>((ok) => big.listen(0, '127.0.0.1', () => ok()));
    const port = (big.address() as AddressInfo).port;
    assert.equal(await cast.castBusy('127.0.0.1', port, { connect: plain, ms: 2000 }), null);
    big.close();
  });

  it('a clip the speaker can’t play is a failure, and it’s still stopped', async () => {
    fake.failLoad = true;
    await assert.rejects(cast.sayOnCast('127.0.0.1', fake.port, 'http://hub/x.wav', 2, 'HomeHub', { connect: plain, stepMs: 1000 }), /couldn’t play/);
    assert.ok(fake.got.some((g) => g.payload.type === 'STOP'));
  });

  it('finds speakers on the network, not TVs or groups, and pages a room by its name', () => {
    const rec = (name: string, fn: string, md: string, ip: string, id: string) => [
      { name: `${id}._googlecast._tcp.local`, type: 'TXT', data: [Buffer.from(`id=${id}`), Buffer.from(`fn=${fn}`), Buffer.from(`md=${md}`)] },
      { name: `${id}._googlecast._tcp.local`, type: 'SRV', data: { port: 8009, target: `${id}.local` } },
      { name: `${id}.local`, type: 'A', data: ip },
    ];
    const home = [{ address: '192.168.86.10', netmask: '255.255.255.0' }] as never;
    spk.noteCast(spk.castFrom([
      ...rec('x', 'Ethan', 'Google Home Mini', '10.9.9.9', 'xxx'),
      ...rec('a', 'Ethan’s Room speaker', 'Google Home Mini', '192.168.86.51', 'aaa'),
      ...rec('b', 'Office Display', 'Google Nest Hub', '192.168.86.27', 'bbb'),
      ...rec('c', 'Living Room TV', 'Chromecast', '192.168.86.70', 'ccc'),
      ...rec('d', 'Downstairs', 'Google Cast Group', '192.168.86.51', 'ddd'),
    ]), home);
    // Not on the home network, or not on Cast's port: not taken, whatever it calls itself.
    spk.noteCast([{ id: 'yyy', name: 'Kitchen', model: 'Google Home Mini', host: '192.168.86.99', port: 80, seen: Date.now() }], home);
    assert.deepEqual(spk.castSpeakers().map((s) => s.name), ['Ethan’s Room speaker', 'Office Display']);
    assert.deepEqual(spk.castForPage().map((s) => s.host), ['192.168.86.51', '192.168.86.27']);
    assert.deepEqual(spk.castForPage("Ethan's room").map((s) => s.name), ['Ethan’s Room speaker']);
    assert.deepEqual(spk.castForPage('the office').map((s) => s.name), ['Office Display']);
    assert.deepEqual(spk.castForPage('Ethan').map((s) => s.name), [], 'a person, not his room');
    assert.deepEqual(spk.castForPage('kitchen'), []);
    spk.setCastSkipped('bbb', true);
    assert.deepEqual(spk.castForPage().map((s) => s.name), ['Ethan’s Room speaker'], 'left out in Settings');
    assert.equal(spk.castSpeakers().find((s) => s.id === 'bbb')?.usedForPages, false);
    spk.setCastSkipped('bbb', false);
  });

  it('knows the speakers found before straight after a restart', () => {
    const home = [{ address: '192.168.86.10', netmask: '255.255.255.0' }] as never;
    spk.noteCast([{ id: 'mmm', name: 'Master Bedroom', model: 'Google Home', host: '192.168.86.35', port: 8009, seen: Date.now() }], home);
    spk.forgetCastForTests();
    assert.deepEqual(spk.castSpeakers(), []);
    spk.loadKnown(home);
    assert.deepEqual(spk.castSpeakers().map((s) => s.name), ['Master Bedroom']);
    spk.loadKnown([{ address: '10.0.0.1', netmask: '255.255.255.0' }] as never);
  });
});
