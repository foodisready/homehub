/**
 * Giving an AuraFlow sensor its own key (POST /api/sensors/:id/key, GET …/key), against a stand-in board that
 * answers /config as firmware 0.4.0-c does, or as older firmware does (no "sensorKey" in its answer).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import express from 'express';
import http from 'node:http';

const TMP_DB = path.join(os.tmpdir(), `homehub-sensor-key-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';

import { getDb } from '../db';
import { sensorsRouter } from './sensors';
import { authenticate } from '../middleware/auth';
import { issueTokens, type UserRow } from '../auth/auth.service';

let server: http.Server, board: http.Server;
let baseUrl: string, boardAddr: string;
let adminToken: string, memberToken: string;
let sensorId: number;

/** What the stand-in board does with POST /config. */
let boardKey: string | null = null;
let boardKnowsKeys = true;
const boardGot: { header: string | undefined; body: { sensorKey?: string } }[] = [];

const listen = (s: http.Server) => new Promise<string>((resolve) => s.listen(0, '127.0.0.1', () => {
  const a = s.address(); resolve(a && typeof a === 'object' ? `127.0.0.1:${a.port}` : '');
}));

before(async () => {
  const db = getDb();
  db.prepare('INSERT INTO users (name, password_hash, role) VALUES (?, ?, ?)').run('admin', 'x', 'admin');
  db.prepare('INSERT INTO users (name, password_hash, role) VALUES (?, ?, ?)').run('member', 'x', 'member');
  adminToken  = issueTokens(db.prepare('SELECT * FROM users WHERE name = ?').get('admin') as UserRow).accessToken;
  memberToken = issueTokens(db.prepare('SELECT * FROM users WHERE name = ?').get('member') as UserRow).accessToken;
  db.prepare("INSERT INTO sensors (sensor_id, type, alias) VALUES ('auraflow-mainline-01', 'flow', 'Main line')").run();
  sensorId = (db.prepare("SELECT id FROM sensors WHERE sensor_id = 'auraflow-mainline-01'").get() as { id: number }).id;

  const b = express();
  b.use(express.json());
  b.post('/config', (req, res) => {
    const header = req.headers['x-sensor-key'] as string | undefined;
    boardGot.push({ header, body: req.body });
    if (boardKey && header !== boardKey) return res.status(401).json({ error: 'sensor key required' });
    if (boardKnowsKeys && req.body.sensorKey) boardKey = req.body.sensorKey;
    res.json({ ok: true, message: 'Saved. Rebooting in 1.5s.', ...(boardKnowsKeys ? { sensorKey: !!boardKey } : {}) });
  });
  board = http.createServer(b);
  boardAddr = await listen(board);

  const app = express();
  app.use(express.json());
  app.use('/api', authenticate);
  app.use('/api/sensors', sensorsRouter);
  server = http.createServer(app);
  baseUrl = `http://${await listen(server)}`;
});

after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await new Promise<void>((r) => board.close(() => r()));
  try { getDb().close(); } catch {}
  for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(TMP_DB + ext); } catch {} }
});

beforeEach(() => {
  boardKey = null; boardKnowsKeys = true; boardGot.length = 0;
  getDb().prepare("UPDATE sensors SET device_key = NULL, last_seen_at = '2026-12-23 10:00:00', last_ip = ?, firmware_version = '0.4.0-c' WHERE id = ?").run(boardAddr, sensorId);
});

const call = (method: string, p: string, token = adminToken) =>
  fetch(`${baseUrl}/api/sensors/${sensorId}${p}`, { method, headers: { Authorization: `Bearer ${token}` } });
const stored = () => (getDb().prepare('SELECT device_key FROM sensors WHERE id = ?').get(sensorId) as { device_key: string | null }).device_key;

describe('A sensor\'s own key', () => {
  it('is sent to the board, and saved once the board keeps it', async () => {
    const r = await call('POST', '/key');
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { sent: true });
    assert.ok(stored() && stored()!.length >= 40);
    assert.equal(boardKey, stored());
    assert.equal(boardGot[0].header, undefined);   // the board had no key yet
  });

  it('a new key is sent with the old one, which the board asks for', async () => {
    await call('POST', '/key');
    const first = stored();
    const r = await call('POST', '/key');
    assert.equal(r.status, 200);
    assert.equal(boardGot[1].header, first);
    assert.notEqual(stored(), first);
    assert.equal(boardKey, stored());
  });

  it('is not saved when the board\'s firmware can\'t keep one', async () => {
    boardKnowsKeys = false;
    const r = await call('POST', '/key');
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { code: string }).code, 'FIRMWARE_TOO_OLD');
    assert.equal(stored(), null);
  });

  it('isn\'t sent at all to firmware known to be older', async () => {
    getDb().prepare("UPDATE sensors SET firmware_version = '0.3.0-c' WHERE id = ?").run(sensorId);
    const r = await call('POST', '/key');
    assert.equal(r.status, 409);
    assert.equal(boardGot.length, 0);
    assert.equal(stored(), null);
  });

  it('says so when the board has a key HomeHub doesn\'t know', async () => {
    boardKey = 'someone-elses';
    const r = await call('POST', '/key');
    assert.equal(r.status, 502);
    assert.equal(((await r.json()) as { code: string }).code, 'DEVICE_KEY_MISMATCH');
    assert.equal(stored(), null);
  });

  it('for a sensor never heard from, is made and shown, to type in when the board is set up', async () => {
    getDb().prepare('UPDATE sensors SET last_seen_at = NULL, last_ip = NULL WHERE id = ?').run(sensorId);
    const r = await call('POST', '/key');
    const j = await r.json() as { sent: boolean; key: string };
    assert.equal(r.status, 200);
    assert.equal(j.sent, false);
    assert.equal(j.key, stored());
    assert.equal(boardGot.length, 0);
  });

  it('is shown only to admins, and never in the sensor itself', async () => {
    assert.equal((await call('GET', '/key')).status, 404);
    await call('POST', '/key');
    const r = await call('GET', '/key');
    assert.equal(((await r.json()) as { key: string }).key, stored());
    assert.equal((await call('GET', '/key', memberToken)).status, 403);
    assert.equal((await call('POST', '/key', memberToken)).status, 403);
    const s = await (await call('GET', '')).json() as Record<string, unknown>;
    assert.equal(s.hasOwnKey, true);
    assert.ok(!JSON.stringify(s).includes(stored()!));
  });
});
