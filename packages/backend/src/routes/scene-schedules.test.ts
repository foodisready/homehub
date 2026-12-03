/**
 * Schedules that run a scene, against a temp DB that starts in the shape an older HomeHub left it
 * (schedules.device_id NOT NULL, no scene_id), so the upgrade is tested too. Modules load in
 * before(), after DB_PATH is set, so the real database is never touched.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-scene-schedules-'));
let server: http.Server;
let base = '';
let db: Database.Database;
let lampA = 0, lampB = 0, sceneId = 0, otherScene = 0;
const switched: string[] = [];

describe('Schedules that run a scene', () => {
  before(async () => {
    const file = path.join(TMP, 'db.sqlite');
    // The tables as an older HomeHub had them, with a schedule whose device is gone.
    const old = new Database(file);
    old.pragma('foreign_keys = OFF');
    old.exec(`
      CREATE TABLE devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT, alias TEXT NOT NULL UNIQUE, ip TEXT NOT NULL UNIQUE,
        model TEXT, has_emeter INTEGER NOT NULL DEFAULT 0, icon TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        trigger_type TEXT NOT NULL CHECK(trigger_type IN ('cron', 'solar', 'auto_off')),
        cron_expression TEXT, solar_event TEXT, solar_offset_minutes INTEGER NOT NULL DEFAULT 0,
        duration_minutes INTEGER, state INTEGER NOT NULL CHECK(state IN (0, 1)),
        enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        stay_on_minutes INTEGER, rooms TEXT, play TEXT);
      INSERT INTO devices (id, alias, ip) VALUES (1, 'Porch light', '127.0.0.31');
      INSERT INTO schedules (id, device_id, label, trigger_type, solar_event, state, stay_on_minutes, enabled)
        VALUES (5, 1, 'Porch at sunset', 'solar', 'sunset', 1, 180, 0);
      INSERT INTO schedules (id, device_id, label, trigger_type, cron_expression, state) VALUES (6, 99, 'Gone', 'cron', '0 9 * * *', 1);
    `);
    old.close();

    process.env.DB_PATH = file;
    process.env.SCHEDULER_URL = 'http://127.0.0.1:1';   // nothing to tell
    process.env.INTERNAL_API_KEY = 'test-internal-key';
    db = (await import('../db')).getDb();
    // Lamps note what was switched, instead of reaching for real ones.
    const kasa = (await import('../drivers/registry')).getDriver('kasa');
    kasa.setPower = async (ip: string) => { switched.push(ip); };
    kasa.getPower = async () => false;
    const lamp = (alias: string, ip: string) => Number(db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES (?, ?, 'kasa')").run(alias, ip).lastInsertRowid);
    lampA = lamp('Kitchen lamp', '127.0.0.32');
    lampB = lamp('Hall lamp', '127.0.0.33');
    sceneId = Number(db.prepare("INSERT INTO scenes (name, alarm) VALUES ('Kitchen good morning', 'stay')").run().lastInsertRowid);
    for (const d of [lampA, lampB]) db.prepare('INSERT INTO scene_actions (scene_id, device_id, state) VALUES (?, ?, 1)').run(sceneId, d);
    otherScene = Number(db.prepare("INSERT INTO scenes (name) VALUES ('Movie time')").run().lastInsertRowid);
    db.prepare('INSERT INTO scene_actions (scene_id, device_id, state) VALUES (?, ?, 0)').run(otherScene, lampB);

    const { schedulesRouter } = await import('./schedules');
    const { internalRouter } = await import('./internal');
    const app = express();
    app.use(express.json());
    app.use('/internal', internalRouter);
    app.use((req, _res, next) => { req.user = { userId: 1, username: 't', role: 'admin' } as never; next(); });
    app.use('/api/schedules', schedulesRouter);
    await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  after(async () => {
    await new Promise<void>((ok) => server.close(() => ok()));
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const send = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() as any };
  };
  const weekdays = (extra: Record<string, unknown> = {}) => ({ sceneId, label: 'Weekday mornings', triggerType: 'cron', cronExpression: '0 7 * * 1-5', ...extra });

  it('keeps every schedule through the upgrade, even one whose device is gone', () => {
    const rows = db.prepare('SELECT id, device_id, scene_id, label, stay_on_minutes, enabled FROM schedules ORDER BY id').all();
    assert.deepEqual(rows, [
      { id: 5, device_id: 1, scene_id: null, label: 'Porch at sunset', stay_on_minutes: 180, enabled: 0 },
      { id: 6, device_id: 99, scene_id: null, label: 'Gone', stay_on_minutes: null, enabled: 1 },
    ]);
    assert.equal((db.pragma('foreign_keys', { simple: true }) as number), 1, 'foreign keys back on');
    assert.throws(() => db.prepare("INSERT INTO schedules (label, trigger_type, cron_expression, state) VALUES ('Nothing', 'cron', '0 7 * * *', 1)").run(), /CHECK/);
    assert.throws(() => db.prepare("INSERT INTO schedules (device_id, scene_id, label, trigger_type, cron_expression, state) VALUES (1, ?, 'Both', 'cron', '0 7 * * *', 1)").run(sceneId), /CHECK/);
    assert.throws(() => db.prepare("INSERT INTO schedules (scene_id, label, trigger_type, duration_minutes, state) VALUES (?, 'Auto', 'auto_off', 5, 0)").run(sceneId), /CHECK/);
    db.prepare('DELETE FROM schedules WHERE id = 6').run();
  });

  it('saves a scene’s schedule at a clock or sun time, and lists it by the scene’s name', async () => {
    const r = await send('POST', '/api/schedules', weekdays({ stayOnMinutes: 30, play: { id: 'x', title: 'y' }, rooms: ['a'] }));
    assert.equal(r.status, 201);
    assert.equal(r.body.sceneId, sceneId);
    assert.equal(r.body.sceneName, 'Kitchen good morning');
    assert.equal(r.body.deviceId, null);
    assert.equal(r.body.stayOnMinutes, null, 'nothing to turn off after');
    assert.equal(r.body.rooms, null);
    assert.equal(r.body.state, true);

    const sun = await send('POST', '/api/schedules', { sceneId: otherScene, label: 'Dusk', triggerType: 'solar', solarEvent: 'sunset', solarOffsetMinutes: -15 });
    assert.equal(sun.status, 201);
    assert.equal(sun.body.solarOffsetMinutes, -15);

    const list = (await send('GET', '/api/schedules')).body as any[];
    assert.deepEqual(list.map((s) => s.sceneName ?? s.deviceAlias).sort(), ['Kitchen good morning', 'Movie time', 'Porch light']);
    const porch = list.find((s) => s.id === 5);
    assert.equal(porch.stayOnMinutes, 180, 'a device’s schedule is as it was');
    assert.equal(porch.sceneId, null);
  });

  it('refuses what a scene’s schedule can’t be', async () => {
    assert.equal((await send('POST', '/api/schedules', weekdays({ triggerType: 'auto_off', durationMinutes: 10 }))).status, 400);
    assert.equal((await send('POST', '/api/schedules', weekdays({ deviceId: 1 }))).status, 400, 'a device and a scene');
    assert.equal((await send('POST', '/api/schedules', weekdays({ cronExpression: '99 99 * * *' }))).body.code, 'INVALID_CRON');
    assert.equal((await send('POST', '/api/schedules', weekdays({ label: '  ' }))).status, 400);
    assert.equal((await send('POST', '/api/schedules', weekdays({ triggerType: 'solar', cronExpression: undefined, solarEvent: 'noon' }))).status, 400);
    assert.equal((await send('POST', '/api/schedules', weekdays({ sceneId: 9999 }))).status, 404);
  });

  it('turns a device’s schedule into a scene’s and back on edit', async () => {
    const toScene = await send('PUT', '/api/schedules/5', weekdays());
    assert.equal(toScene.status, 200);
    assert.equal(toScene.body.sceneId, sceneId);
    assert.equal(toScene.body.deviceId, null);
    assert.equal(toScene.body.stayOnMinutes, null, 'its device extras are cleared');
    assert.equal(toScene.body.enabled, false, 'still paused');
    const back = await send('PUT', '/api/schedules/5', { deviceId: 1, label: 'Porch at sunset', triggerType: 'solar', solarEvent: 'sunset', state: true, stayOnMinutes: 60 });
    assert.equal(back.status, 200);
    assert.equal(back.body.sceneId, null);
    assert.equal(back.body.deviceAlias, 'Porch light');
    assert.equal(back.body.stayOnMinutes, 60);
    assert.equal((await send('PUT', '/api/schedules/9999', weekdays())).status, 404);
  });

  describe('when it runs', () => {
    const key = { 'x-internal-key': 'test-internal-key' };
    const run = (id: number) => send('POST', `/internal/scenes/${id}/run`, { label: 'Weekday mornings' }, key);

    it('runs the scene, never arms the alarm, and leaves a held device alone', async () => {
      db.prepare("UPDATE devices SET override_state = 0, override_until = datetime('now', '+1 hour') WHERE id = ?").run(lampB);
      switched.length = 0;
      const r = await run(sceneId);
      assert.equal(r.status, 200);
      assert.deepEqual(switched, ['127.0.0.32'], 'the kitchen lamp only');
      assert.match(r.body.response, /Hall lamp is being held/);
      assert.match(r.body.response, /schedules never arm it/);
      const event = db.prepare('SELECT source, detail, via FROM device_events WHERE device_id = ? ORDER BY id DESC LIMIT 1').get(lampA);
      assert.deepEqual(event, { source: 'scene', detail: 'Kitchen good morning', via: 'schedule' });
      db.prepare('UPDATE devices SET override_state = NULL, override_until = NULL WHERE id = ?').run(lampB);
    });

    it('does nothing while automations are paused, or for a scene that’s gone', async () => {
      db.prepare("INSERT INTO settings (key, value) VALUES ('automations_paused', '1')").run();
      switched.length = 0;
      const r = await run(sceneId);
      assert.equal(r.body.skipped, true);
      assert.deepEqual(switched, []);
      db.prepare("DELETE FROM settings WHERE key = 'automations_paused'").run();
      assert.equal((await run(9999)).status, 404);
      assert.equal((await send('POST', `/internal/scenes/${sceneId}/run`, {}, {})).status, 401, 'only the scheduler');
    });

    it('goes when its scene is deleted', () => {
      const before = (db.prepare('SELECT COUNT(*) n FROM schedules WHERE scene_id = ?').get(otherScene) as { n: number }).n;
      assert.equal(before, 1);
      db.prepare('DELETE FROM scenes WHERE id = ?').run(otherScene);
      assert.equal((db.prepare('SELECT COUNT(*) n FROM schedules WHERE scene_id = ?').get(otherScene) as { n: number }).n, 0);
    });
  });
});
