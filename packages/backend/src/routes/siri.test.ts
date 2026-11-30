/**
 * Siri: a Shortcut's words answered as Chat answers them, with a Siri key for the sign-in; and the keys
 * made, listed and removed in Settings. Against a temp DB, with the switches pretended.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';

const TMP_DB = path.join(os.tmpdir(), `homehub-siri-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';
// No chat model here: what the rules miss isn't sent anywhere.
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.INTERNAL_API_KEY = 'internal-test-key';

import { getDb } from '../db';
import { siriKeysRouter, siriRouter, forSpeaking, forgetWrongKeys } from './siri';
import { getDriver } from '../drivers/registry';

let server: http.Server;
let base = '';
let alice = 0, bob = 0;
const calls: { ip: string; state: boolean }[] = [];
// Who is signed in for /api/siri-keys, as the app's sign-in would set it.
let signedIn: { sub: number; name: string; role: 'admin' | 'member' } = { sub: 0, name: '', role: 'member' };

before(async () => {
  const db = getDb();
  alice = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('alice', 'x', 'admin')").run().lastInsertRowid);
  bob = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('bob', 'x', 'member')").run().lastInsertRowid);
  db.prepare("INSERT INTO devices (alias, ip, nicknames) VALUES ('Porch light', '10.8.0.1', '[\"門口燈\"]')").run();
  db.prepare("INSERT INTO devices (alias, ip, driver_type, driver_config) VALUES ('Upstairs Thermostat', 'honeywell:7', 'honeywell', '{\"kind\":\"thermostat\",\"deviceId\":7}')").run();
  getDriver('kasa').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
  getDriver('honeywell').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };

  const app = express();
  app.use(express.json());
  app.use('/api/siri', siriRouter);
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => { req.user = signedIn; next(); });
  app.use('/api/siri-keys', siriKeysRouter);
  await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

beforeEach(() => { calls.length = 0; forgetWrongKeys(); });

const as = (user: number, role: 'admin' | 'member' = 'member') => { signedIn = { sub: user, name: user === alice ? 'alice' : 'bob', role }; };
const keys = async (method: string, p = '', body?: unknown) => {
  const r = await fetch(`${base}/api/siri-keys${p}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: r.status === 204 ? null : await r.json() as any };
};
const siri = async (key: string, text: unknown) => {
  const r = await fetch(`${base}/api/siri`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ text }) });
  return { status: r.status, body: await r.json() as any };
};

describe('Siri keys', () => {
  it('makes a key shown once, keeps only its hash, and lists it without it', async () => {
    as(bob);
    const made = await keys('POST', '', { name: '  Bob’s   iPad ' });
    assert.equal(made.status, 201);
    assert.match(made.body.key, /^hhs_[A-Za-z0-9_-]{32}$/);
    assert.equal(made.body.saved.name, 'Bob’s iPad');
    assert.equal(made.body.saved.hint, made.body.key.slice(-4));
    const row = getDb().prepare('SELECT key_hash FROM voice_keys WHERE id = ?').get(made.body.saved.id) as { key_hash: string };
    assert.notEqual(row.key_hash, made.body.key);
    const list = (await keys('GET')).body;
    assert.equal(list.length, 1);
    assert.equal(JSON.stringify(list).includes(made.body.key), false);
    assert.equal((await keys('POST', '', { name: ' ' })).status, 400);
  });

  it('shows and removes only one’s own, except to an admin', async () => {
    as(alice, 'admin');
    const mine = (await keys('POST', '', { name: 'Alice’s iPhone' })).body.saved;
    as(bob);
    assert.deepEqual((await keys('GET')).body.map((k: { name: string }) => k.name), ['Bob’s iPad']);
    assert.equal((await keys('DELETE', `/${mine.id}`)).status, 404, 'not Bob’s');
    as(alice, 'admin');
    const all = (await keys('GET')).body as { name: string; owner: string }[];
    assert.deepEqual(all.map((k) => `${k.owner}: ${k.name}`).sort(), ['alice: Alice’s iPhone', 'bob: Bob’s iPad']);
    assert.equal((await keys('DELETE', `/${mine.id}`)).status, 204);
  });
});

describe('Siri commands', () => {
  it('switches as Chat does, in English and Cantonese, and says the answer plainly', async () => {
    as(bob);
    const { key } = (await keys('POST', '', { name: 'Bob’s iPhone' })).body;
    const on = await siri(key, 'Turn on porch light.');
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.deepEqual(calls, [{ ip: '10.8.0.1', state: true }]);
    assert.equal(on.body.asking, false);
    assert.match(on.body.say, /Porch light/);
    const off = await siri(key, '熄門口燈。');
    assert.deepEqual(calls.at(-1), { ip: '10.8.0.1', state: false });
    assert.match(off.body.say, /熄咗/);
    const used = getDb().prepare('SELECT last_used_at FROM voice_keys WHERE name = ?').get('Bob’s iPhone') as { last_used_at: string | null };
    assert.ok(used.last_used_at, 'when it was last used');
  });

  it('asks a yes or no, and the next words answer it', async () => {
    as(bob);
    const { key } = (await keys('POST', '', { name: 'Bob’s watch' })).body;
    const asked = await siri(key, 'turn off upstairs thermostat');
    assert.equal(asked.body.asking, true);
    assert.equal(asked.body.listen, 'yes');
    assert.match(asked.body.say, /\?$/);
    assert.deepEqual(calls, [], 'nothing switched before the yes');
    const yes = await siri(key, 'Yes.');
    assert.equal(yes.body.asking, false);
    assert.deepEqual(calls, [{ ip: 'honeywell:7', state: false }]);
  });

  it('refuses a wrong or removed key, and slows down after many', async () => {
    as(bob);
    const made = (await keys('POST', '', { name: 'Old phone' })).body;
    assert.equal((await siri(made.key, 'turn on porch light')).status, 200);
    await keys('DELETE', `/${made.saved.id}`);
    const gone = await siri(made.key, 'turn on porch light');
    assert.equal(gone.status, 401);
    assert.match(gone.body.say, /Siri key/);
    for (let i = 0; i < 9; i++) await siri('hhs_wrong', 'x');
    assert.equal((await siri('hhs_wrong', 'x')).status, 429);
    assert.equal(calls.length, 1);
    // A right key is still answered.
    const fine = (await keys('POST', '', { name: 'New phone' })).body.key;
    assert.equal((await siri(fine, 'turn on porch light')).status, 200);
    // A made-up X-Forwarded-For doesn't make a fresh address: nginx's own, the last, is what counts.
    const spoofed = await fetch(`${base}/api/siri`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer hhs_wrong', 'x-forwarded-for': '1.2.3.4' }, body: '{"text":"x"}' });
    assert.equal(spoofed.status, 401, 'counted under its own address');
    for (let i = 0; i < 9; i++) await fetch(`${base}/api/siri`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer hhs_wrong', 'x-forwarded-for': `9.9.9.${i}, 1.2.3.4` }, body: '{"text":"x"}' });
    const again = await fetch(`${base}/api/siri`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer hhs_wrong', 'x-forwarded-for': '7.7.7.7, 1.2.3.4' }, body: '{"text":"x"}' });
    assert.equal(again.status, 429, 'changing the first address doesn’t help');
  });

  it('reads markdown out as words', () => {
    assert.equal(forSpeaking('**Kitchen** is on.\n\n- Porch: off\n- `Hall`: on'), 'Kitchen is on. Porch: off Hall: on');
  });
});

describe('Siri recordings', () => {
  // The voice bridge, stood in for: what it was sent, and what it hears.
  let bridge: http.Server;
  const sent: { lang: string; key: string; bytes: number }[] = [];
  let hears: { status: number; body: unknown } = { status: 200, body: { text: '熄門口燈。', lang: 'yue' } };

  before(async () => {
    bridge = http.createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://x');
        sent.push({ lang: url.searchParams.get('lang') ?? '', key: String(req.headers['x-internal-key'] ?? ''), bytes: Buffer.concat(parts).length });
        res.writeHead(hears.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(hears.body));
      });
    });
    await new Promise<void>((ok) => bridge.listen(0, '127.0.0.1', () => ok()));
    process.env.VOICE_RECORDING_URL = `http://127.0.0.1:${(bridge.address() as { port: number }).port}`;
  });
  after(async () => {
    delete process.env.VOICE_RECORDING_URL;
    await new Promise<void>((ok) => bridge.close(() => ok()));
  });
  beforeEach(() => { sent.length = 0; hears = { status: 200, body: { text: '熄門口燈。', lang: 'yue' } }; });

  const recording = Buffer.alloc(4000, 7);   // its contents are the bridge's business
  const send = async (key: string, lang = 'yue', body: Buffer = recording) => {
    const r = await fetch(`${base}/api/siri/audio?lang=${lang}`, { method: 'POST', headers: { 'content-type': 'audio/x-m4a', authorization: `Bearer ${key}` }, body: new Uint8Array(body) });
    return { status: r.status, body: await r.json() as any };
  };
  const newKey = async (name: string) => { as(bob); return (await keys('POST', '', { name })).body.key as string; };

  it('has the voice bridge hear it in the language asked for, then answers as for dictation', async () => {
    const key = await newKey('Bob’s iPad (recording)');
    const r = await send(key);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(sent, [{ lang: 'yue', key: 'internal-test-key', bytes: 4000 }]);
    assert.deepEqual(calls, [{ ip: '10.8.0.1', state: false }]);
    assert.match(r.body.say, /熄咗/);
    assert.equal(r.body.heard, '熄門口燈', 'what HomeHub heard, for the Shortcut to show');
  });

  it('never sends the recording on for a wrong key', async () => {
    const r = await send('hhs_wrong');
    assert.equal(r.status, 401);
    assert.equal(sent.length, 0);
  });

  it('says what to do when the language or voice control is off, or the recording can’t be read', async () => {
    const key = await newKey('Bob’s iPad (errors)');
    hears = { status: 409, body: { code: 'LANGUAGE_OFF' } };
    const off = await send(key, 'vi');
    assert.equal(off.status, 409);
    assert.match(off.body.say, /Turn on Vietnamese/);
    hears = { status: 400, body: { code: 'BAD_RECORDING' } };
    assert.equal((await send(key)).body.code, 'BAD_RECORDING');
    assert.equal((await send(key, 'fr')).status, 400, 'a language HomeHub doesn’t know');
    assert.equal((await send(key, 'constructor')).status, 400, 'nor an object’s own words');
    hears = { status: 503, body: { code: 'BUSY' } };
    assert.match((await send(key)).body.say, /another recording/);
    const big = await send(key, 'yue', Buffer.alloc(6 * 1024 * 1024));
    assert.equal(big.status, 413);
    assert.match(big.body.say, /too long/);
    const silent = await send(key, 'yue', Buffer.alloc(0));
    assert.equal(silent.body.say, 'I didn’t hear anything.');
    hears = { status: 200, body: { text: '', lang: 'yue' } };
    assert.equal((await send(key)).body.say, 'I didn’t hear anything.');
    assert.deepEqual(calls, []);

    process.env.VOICE_RECORDING_URL = 'http://127.0.0.1:9';   // nothing listening: voice control is off
    const down = await send(key);
    process.env.VOICE_RECORDING_URL = `http://127.0.0.1:${(bridge.address() as { port: number }).port}`;
    assert.equal(down.status, 503);
    assert.match(down.body.say, /voice control is on/);
  });
});
