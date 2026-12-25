/**
 * Deleting a scene keeps it for 30 days, and it can be brought back as it was. Against a temp DB; modules load
 * in before(), after DB_PATH is set.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import express from 'express';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-deleted-scenes-test-'));
let db: Database.Database;
let trash: typeof import('./deleted-scenes');
let app: http.Server;
let base = '';
let ip = 0;

const call = async (method: string, url: string, role = 'admin') => {
  const r = await fetch(base + url, { method, headers: { 'x-test-role': role } });
  return { status: r.status, body: (r.status === 204 ? null : await r.json()) as any };
};

function addScene(name: string): { sceneId: number; lamp: number; heater: number } {
  const dev = (alias: string) => Number(db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES (?, ?, 'kasa')").run(alias, `10.0.${++ip}.9`).lastInsertRowid);
  const lamp = dev(`${name} lamp`), heater = dev(`${name} heater`);
  const sceneId = Number(db.prepare("INSERT INTO scenes (name, icon, nicknames) VALUES (?, '🌙', 'bedtime')").run(name).lastInsertRowid);
  db.prepare('INSERT INTO scene_actions (scene_id, device_id, state, off_after) VALUES (?, ?, 1, 30)').run(sceneId, lamp);
  db.prepare('INSERT INTO scene_actions (scene_id, device_id, state) VALUES (?, ?, 0)').run(sceneId, heater);
  db.prepare("INSERT INTO schedules (scene_id, label, trigger_type, cron_expression, state) VALUES (?, 'Nightly', 'cron', '0 22 * * *', 1)").run(sceneId);
  return { sceneId, lamp, heater };
}

describe('Deleted scenes', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.SCHEDULER_URL = 'http://127.0.0.1:9';
    db = (await import('../db')).getDb();
    trash = await import('./deleted-scenes');
    const { scenesRouter } = await import('../routes/scenes');
    const server = express();
    server.use(express.json());
    server.use((req, _res, next) => { req.user = { sub: 1, name: 'Alice', role: req.headers['x-test-role'] } as never; next(); });
    server.use('/api/scenes', scenesRouter);
    app = server.listen(0, '127.0.0.1');
    await new Promise((ok) => app.once('listening', ok));
    base = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
  });
  after(() => { app.close(); db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('a deleted scene, with its schedule and gesture, comes back as it was', async () => {
    const { sceneId } = addScene('Goodnight');
    const sensor = Number(db.prepare("INSERT INTO wave_sensors (name, host) VALUES ('Hall', '10.0.0.5')").run().lastInsertRowid);
    db.prepare("INSERT INTO wave_gestures (sensor_id, gesture, scene_id) VALUES (?, 'swipe_left', ?)").run(sensor, sceneId);
    const { personal: _p, ...before } = (await call('GET', '/api/scenes')).body.find((s: { id: number }) => s.id === sceneId);

    const del = await call('DELETE', `/api/scenes/${sceneId}`);
    assert.equal(del.status, 200);
    assert.deepEqual([del.body.name, del.body.sceneId, del.body.devices, del.body.schedules, del.body.by, del.body.icon], ['Goodnight', sceneId, 2, 1, 'Alice', '🌙']);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE scene_id = ?').get(sceneId) as { n: number }).n, 0);
    assert.deepEqual((await call('GET', '/api/scenes/deleted', 'member')).body.map((d: { name: string }) => d.name), ['Goodnight']);

    assert.equal((await call('POST', `/api/scenes/deleted/${del.body.id}/restore`, 'member')).status, 403);
    const back = await call('POST', `/api/scenes/deleted/${del.body.id}/restore`);
    assert.equal(back.status, 200);
    assert.equal(back.body.missingDevices, 0);
    const { missingDevices: _m, ...restored } = back.body;
    assert.deepEqual(restored, before);
    assert.deepEqual(db.prepare('SELECT label, cron_expression FROM schedules WHERE scene_id = ?').all(sceneId).map((r) => ({ ...(r as object) })), [{ label: 'Nightly', cron_expression: '0 22 * * *' }]);
    assert.deepEqual(db.prepare('SELECT gesture FROM wave_gestures WHERE scene_id = ?').all(sceneId).map((r) => ({ ...(r as object) })), [{ gesture: 'swipe_left' }]);
    assert.deepEqual((await call('GET', '/api/scenes/deleted')).body, []);
    assert.equal((await call('POST', `/api/scenes/deleted/${del.body.id}/restore`)).status, 404);
  });

  it('leaves out devices removed since, and won’t take a name used again', async () => {
    const { sceneId, heater } = addScene('Movie');
    const del = (await call('DELETE', `/api/scenes/${sceneId}`)).body;
    db.prepare('DELETE FROM devices WHERE id = ?').run(heater);
    db.prepare("INSERT INTO scenes (name) VALUES ('Movie')").run();
    const taken = await call('POST', `/api/scenes/deleted/${del.id}/restore`);
    assert.equal(taken.status, 409);
    assert.match(taken.body.error, /already a scene called “Movie”/);
    db.prepare("DELETE FROM scenes WHERE name = 'Movie'").run();
    const back = await call('POST', `/api/scenes/deleted/${del.id}/restore`);
    assert.equal(back.status, 200);
    assert.equal(back.body.missingDevices, 1);
    assert.deepEqual(back.body.actions.map((a: { alias: string }) => a.alias), ['Movie lamp']);
  });

  it('keeps them 30 days', async () => {
    const { sceneId } = addScene('Old');
    const now = Date.now();
    trash.deleteScene(sceneId, null, now - 31 * 86_400_000);
    assert.equal(trash.deletedScenes(now).some((d) => d.name === 'Old'), false);
    assert.equal((await call('DELETE', '/api/scenes/99999')).status, 404);
  });
});
