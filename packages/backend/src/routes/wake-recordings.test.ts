/**
 * Wake word recordings in Settings → Voice control: passed through to the voice bridge, which records and
 * keeps them. Admins only; what an old or stopped bridge looks like. The bridge is stood in for.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';

const TMP_DB = path.join(os.tmpdir(), `homehub-wake-rec-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.INTERNAL_API_KEY = 'internal-test-key';

import { getDb } from '../db';
import { nlpRouter } from './nlp';

let server: http.Server;
let base = '';
let bridge: http.Server;
let role: 'admin' | 'member' = 'admin';
const sent: { method: string; path: string; key: string; body: string }[] = [];
let answer: { status: number; type: string; body: string | Buffer } = { status: 200, type: 'application/json', body: '{}' };

before(async () => {
  getDb();
  const app = express();
  app.use(express.json());
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => { req.user = { sub: 1, name: 'alice', role }; next(); });
  app.use('/api/nlp', nlpRouter);
  await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  bridge = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      sent.push({ method: req.method ?? '', path: req.url ?? '', key: String(req.headers['x-internal-key'] ?? ''), body: Buffer.concat(parts).toString() });
      res.writeHead(answer.status, { 'content-type': answer.type });
      res.end(answer.body);
    });
  });
  await new Promise<void>((ok) => bridge.listen(0, '127.0.0.1', () => ok()));
  process.env.VOICE_RECORDING_URL = `http://127.0.0.1:${(bridge.address() as { port: number }).port}`;
});

after(async () => {
  delete process.env.VOICE_RECORDING_URL;
  await new Promise<void>((ok) => bridge.close(() => ok()));
  await new Promise<void>((ok) => server.close(() => ok()));
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

beforeEach(() => { sent.length = 0; role = 'admin'; answer = { status: 200, type: 'application/json', body: '{}' }; });

const call = (method: string, p: string, body?: unknown) =>
  fetch(`${base}/api/nlp/voice${p}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

describe('wake word recordings', () => {
  it('lists what the bridge keeps, with the internal key', async () => {
    answer.body = JSON.stringify({ count: 2, wakeWords: { 老友記: { Mum: 2 } }, session: null, recent: [], speakers: ['Kitchen'] });
    const r = await call('GET', '/wake-recordings');
    assert.equal(r.status, 200);
    assert.deepEqual(((await r.json()) as { wakeWords: unknown }).wakeWords, { 老友記: { Mum: 2 } });
    assert.deepEqual(sent[0], { method: 'GET', path: '/wake-recordings', key: 'internal-test-key', body: '' });
  });

  it('starts one with only the fields it knows, and passes on why it can’t', async () => {
    answer.body = JSON.stringify({ session: { state: 'starting', want: 25 } });
    const r = await call('POST', '/wake-recordings/start', { speaker: 'Kitchen', wake: '老友記', who: 'Mum', count: 25, extra: 'x' });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(sent[0].body), { speaker: 'Kitchen', wake: '老友記', who: 'Mum', count: 25 });

    answer = { status: 409, type: 'application/json', body: JSON.stringify({ error: 'Kitchen is already recording. Stop it first.', code: 'CANT_RECORD' }) };
    const busy = await call('POST', '/wake-recordings/start', { wake: '老友記' });
    assert.equal(busy.status, 409);
    assert.match(((await busy.json()) as { error: string }).error, /already recording/);

    const none = await call('POST', '/wake-recordings/start', { wake: ' ' });
    assert.equal(none.status, 400, 'no wake word: never sent');
  });

  it('is for admins only', async () => {
    role = 'member';
    for (const [m, p] of [['GET', '/wake-recordings'], ['POST', '/wake-recordings/start'], ['DELETE', '/wake-recordings'], ['GET', '/wake-recordings.zip']] as const) {
      assert.equal((await call(m, p, m === 'POST' ? { wake: '老友記' } : undefined)).status, 403, `${m} ${p}`);
    }
    assert.equal(sent.length, 0);
  });

  it('plays, deletes and downloads clips, and says when one is gone', async () => {
    answer = { status: 200, type: 'audio/wav', body: Buffer.from('RIFFxxxx') };
    const clip = await call('GET', '/wake-recordings/clip?file=' + encodeURIComponent('老友記/mum-1.wav'));
    assert.equal(clip.status, 200);
    assert.equal(clip.headers.get('content-type'), 'audio/wav');
    assert.equal(sent[0].path, '/wake-recordings/clip?file=' + encodeURIComponent('老友記/mum-1.wav'));

    answer = { status: 404, type: 'application/json', body: JSON.stringify({ error: 'No such clip', code: 'NOT_FOUND' }) };
    assert.equal((await call('DELETE', '/wake-recordings/clip?file=x.wav')).status, 404);
    assert.equal((await call('DELETE', '/wake-recordings/clip')).status, 400);

    answer = { status: 200, type: 'application/zip', body: Buffer.from('PK..') };
    const zip = await call('GET', '/wake-recordings.zip');
    assert.match(zip.headers.get('content-disposition') ?? '', /wake-recordings-\d{4}-\d\d-\d\d\.zip/);
  });

  it('says the bridge is too old, or not running', async () => {
    answer = { status: 404, type: 'application/json', body: JSON.stringify({ error: 'Not found', code: 'NOT_FOUND' }) };
    const old = await call('GET', '/wake-recordings');
    assert.equal(old.status, 502);
    assert.match(((await old.json()) as { error: string }).error, /too old/);

    const was = process.env.VOICE_RECORDING_URL;
    process.env.VOICE_RECORDING_URL = 'http://127.0.0.1:9';
    try {
      const down = await call('POST', '/wake-recordings/stop');
      assert.equal(down.status, 503);
      assert.equal(((await down.json()) as { code: string }).code, 'BRIDGE_DOWN');
    } finally {
      process.env.VOICE_RECORDING_URL = was;
    }
  });
});
