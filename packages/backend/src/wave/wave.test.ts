/**
 * Wave sensors against a real SQLite DB, fake devices and a stand-in sensor serving /events.
 *
 * Modules load dynamically in before(), after DB_PATH is set, so this file stays on its temp DB
 * even under a runner that hoists static imports.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type Database from 'better-sqlite3';
import { MAX_EVENT_BYTES, SseReader, SseTooLongError, gestureOf } from './sse';

const TMP_BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-wave-test-'));

describe('Reading the sensor’s event stream', () => {
  it('puts events together across chunks, whatever the line endings', () => {
    const r = new SseReader();
    assert.deepEqual(r.push('retry: 30000\nid: 1\nevent: pi'), []);
    assert.deepEqual(r.push('ng\ndata: {"a":1}\n'), []);
    assert.deepEqual(r.push('\nevent: state\r\ndata: x\r\ndata: y\r\n\r\n: comment\n\n'), [
      { event: 'ping', data: '{"a":1}' },
      { event: 'state', data: 'x\ny' },
    ]);
  });

  it('refuses an endless line or event instead of keeping it all', () => {
    assert.throws(() => new SseReader().push('x'.repeat(MAX_EVENT_BYTES + 1)), SseTooLongError);
    const r = new SseReader();
    const line = `data: ${'y'.repeat(1000)}\n`;
    assert.throws(() => { for (let i = 0; i < 100; i++) r.push(line); }, SseTooLongError);
    // Normal events, one after another, never add up.
    const ok = new SseReader();
    for (let i = 0; i < 200; i++) assert.equal(ok.push(`event: ping\ndata: ${'z'.repeat(1000)}\n\n`).length, 1);
  });

  it('finds the gestures, and only them', () => {
    const state = (d: object) => ({ event: 'state', data: JSON.stringify(d) });
    assert.equal(gestureOf(state({ id: 'event/Gesture', domain: 'event', event_type: 'swipe_left' })), 'swipe_left');
    assert.equal(gestureOf(state({ id: 'event-gesture', event_type: 'hold' })), 'hold');
    // The time-of-flight sensor's push (2027-01-02).
    assert.equal(gestureOf(state({ id: 'event/Gesture', domain: 'event', event_type: 'push' })), 'push');
    // The first event describes the entity: no gesture in it.
    assert.equal(gestureOf(state({ id: 'event/Gesture', domain: 'event', event_types: ['hold'] })), null);
    assert.equal(gestureOf(state({ id: 'event/Gesture', domain: 'event', event_type: 'wiggle' })), null);
    assert.equal(gestureOf(state({ id: 'sensor/Nearness', domain: 'sensor', value: 3 })), null);
    assert.equal(gestureOf({ event: 'log', data: 'Gesture: hold' }), null);
    assert.equal(gestureOf({ event: 'state', data: 'not json' }), null);
  });
});

describe('Wave sensors', () => {
  let db: Database.Database;
  let wave: typeof import('./wave');
  let cache: Map<number, { state: boolean; wattage: null; online: boolean; lastPolled: Date }>;
  let calls: { ip: string; state: boolean }[];
  let lightId: number;
  let sensorId: number;

  before(async () => {
    process.env.DB_PATH = path.join(TMP_BASE, 'db.sqlite');
    const { getDb } = await import('../db');
    wave = await import('./wave');
    const { getDriver } = await import('../drivers/registry');
    const { getAllCachedStates } = await import('../kasa/device.cache');
    db = getDb();
    cache = getAllCachedStates() as never;
    getDriver('kasa').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
    lightId = Number(db.prepare("INSERT INTO devices (alias, ip) VALUES ('Kitchen ceiling lights', '10.0.0.7')").run().lastInsertRowid);
    sensorId = Number(db.prepare("INSERT INTO wave_sensors (name, host, password) VALUES ('Kitchen', '127.0.0.1:9', 'pw')").run().lastInsertRowid);
  });

  beforeEach(() => {
    calls = [];
    cache.clear();
    db.prepare("DELETE FROM settings WHERE key = 'server_role'").run();
    db.prepare('DELETE FROM wave_gestures').run();
    db.prepare('DELETE FROM wave_gesture_devices').run();
    db.prepare('DELETE FROM device_events').run();
  });

  after(() => {
    wave.stopWaveSensors();
    fs.rmSync(TMP_BASE, { recursive: true, force: true });
  });

  it('switches the light each gesture is set to, and records it as the wave sensor', async () => {
    wave.setGestureAction(sensorId, 'swipe_right', { deviceIds: [lightId], power: 'on', sceneId: null });
    wave.setGestureAction(sensorId, 'swipe_left', { deviceIds: [lightId], power: 'off', sceneId: null });

    assert.equal(await wave.runGesture(sensorId, 'swipe_right'), 'done');
    assert.equal(await wave.runGesture(sensorId, 'swipe_left'), 'done');
    assert.deepEqual(calls, [{ ip: '10.0.0.7', state: true }, { ip: '10.0.0.7', state: false }]);

    const event = db.prepare('SELECT source, detail FROM device_events ORDER BY id LIMIT 1').get() as { source: string; detail: string } | undefined;
    assert.deepEqual({ ...event }, { source: 'wave', detail: 'Kitchen' });
    const row = wave.waveSensor(sensorId)!;
    assert.equal(row.last_gesture, 'swipe_left');
  });

  it('runs what push is set to, as the other gestures (2027-01-02)', async () => {
    wave.setGestureAction(sensorId, 'push', { deviceIds: [lightId], power: 'on', sceneId: null });
    assert.equal(await wave.runGesture(sensorId, 'push'), 'done');
    assert.deepEqual(calls, [{ ip: '10.0.0.7', state: true }]);
    assert.deepEqual(wave.gestureActions(sensorId).push?.deviceIds, [lightId]);
  });

  it('finds wave sensors on the home network that aren’t added yet (2027-01-02)', async () => {
    const find = await import('./find');
    find.forgetWavesForTests();
    const nets = [{ address: '192.168.86.10', netmask: '255.255.255.0' }] as never;
    // The sensor's own answer, as heard on 2027-01-02, beside another ESPHome board's.
    const answer = (name: string, ip: string, mac: string) => [
      { type: 'PTR', name: '_esphomelib._tcp.local', data: `${name}._esphomelib._tcp.local` },
      { type: 'SRV', name: `${name}._esphomelib._tcp.local`, data: { port: 6053, target: `${name}.local` } },
      { type: 'TXT', name: `${name}._esphomelib._tcp.local`, data: [Buffer.from('friendly_name=HomeHub Wave'), Buffer.from(`mac=${mac}`), Buffer.from('version=2026.11.1')] },
      { type: 'A', name: `${name}.local`, data: ip },
    ];
    const heard = find.wavesFrom([...answer('homehub-wave-2c2d64', '192.168.86.248', 'b81f3f2c2d64'), ...answer('homehub-ble-relay-2c2f48', '192.168.86.249', 'b81f3f2c2f48')]);
    assert.deepEqual(heard, [{ name: 'homehub-wave-2c2d64', address: '192.168.86.248', mac: 'B81F3F2C2D64' }]);

    // Off the home network: not kept. On it: kept until added.
    find.noteWaves([{ name: 'homehub-wave-aaaaaa', address: '10.9.9.9', mac: null }], nets);
    find.noteWaves(heard, nets);
    assert.deepEqual(find.foundWaves().map((w) => w.name), ['homehub-wave-2c2d64']);
    const added = Number(db.prepare("INSERT INTO wave_sensors (name, host, password) VALUES ('Hall', '192.168.86.248', 'pw')").run().lastInsertRowid);
    assert.deepEqual(find.foundWaves(), []);
    // Added under another address, but the same hardware: still not offered.
    db.prepare("UPDATE wave_sensors SET host = '192.168.86.40', net_mac = 'B81F3F2C2D64' WHERE id = ?").run(added);
    assert.deepEqual(find.foundWaves(), []);
    db.prepare('DELETE FROM wave_sensors WHERE id = ?').run(added);
    assert.equal(find.foundWaves().length, 1);
  });

  it('switches a light over: off when it is on, on when it is off', async () => {
    wave.setGestureAction(sensorId, 'hold', { deviceIds: [lightId], power: 'toggle', sceneId: null });
    cache.set(lightId, { state: true, wattage: null, online: true, lastPolled: new Date() });
    await wave.runGesture(sensorId, 'hold');
    cache.set(lightId, { state: false, wattage: null, online: true, lastPolled: new Date() });
    await wave.runGesture(sensorId, 'hold');
    assert.deepEqual(calls.map((c) => c.state), [false, true]);
  });

  it('does nothing for a gesture set to nothing, and nothing at all on a backup HomeHub', async () => {
    assert.equal(await wave.runGesture(sensorId, 'swipe_right'), 'nothing');
    wave.setGestureAction(sensorId, 'swipe_right', { deviceIds: [lightId], power: 'on', sceneId: null });
    db.prepare("INSERT INTO settings (key, value) VALUES ('server_role', 'backup')").run();
    assert.equal(await wave.runGesture(sensorId, 'swipe_right'), 'standby');
    assert.deepEqual(calls, []);
    // Still shown, so the person setting it up sees the sensor works.
    assert.equal(wave.waveSensor(sensorId)!.last_gesture, 'swipe_right');
  });

  it('switches several lights together, and runs a scene too (2026-12-10)', async () => {
    const lamp = Number(db.prepare("INSERT INTO devices (alias, ip) VALUES ('Island pendants', '10.0.0.9')").run().lastInsertRowid);
    wave.setGestureAction(sensorId, 'swipe_left', { deviceIds: [lightId, lamp], power: 'off', sceneId: null });
    assert.deepEqual(wave.gestureActions(sensorId).swipe_left, { deviceIds: [lamp, lightId], power: 'off', sceneId: null }, 'by name');
    assert.equal(await wave.runGesture(sensorId, 'swipe_left'), 'done');
    assert.deepEqual(calls.map((c) => c.ip).sort(), ['10.0.0.7', '10.0.0.9']);
    assert.ok(calls.every((c) => c.state === false));
    // "On or off": off when any is on, on when all are off.
    calls = [];
    wave.setGestureAction(sensorId, 'hold', { deviceIds: [lightId, lamp], power: 'toggle', sceneId: null });
    cache.set(lamp, { state: true, wattage: null, online: true, lastPolled: new Date() });
    await wave.runGesture(sensorId, 'hold');
    assert.ok(calls.length === 2 && calls.every((c) => c.state === false));
    calls = [];
    cache.clear();
    await wave.runGesture(sensorId, 'hold');
    assert.ok(calls.length === 2 && calls.every((c) => c.state === true));
    // A scene and devices together: the scene first, then the gesture's own devices, so they end as chosen.
    calls = [];
    const scene = Number(db.prepare("INSERT INTO scenes (name) VALUES ('Cooking')").run().lastInsertRowid);
    db.prepare('INSERT INTO scene_actions (scene_id, device_id, state) VALUES (?, ?, 1)').run(scene, lamp);
    wave.setGestureAction(sensorId, 'swipe_right', { deviceIds: [lightId], power: 'on', sceneId: scene });
    assert.equal(await wave.runGesture(sensorId, 'swipe_right'), 'done');
    assert.deepEqual(calls, [{ ip: '10.0.0.9', state: true }, { ip: '10.0.0.7', state: true }]);
    wave.setGestureAction(sensorId, 'swipe_right', { deviceIds: [], power: 'on', sceneId: scene });
    assert.deepEqual(wave.gestureActions(sensorId).swipe_right, { deviceIds: [], power: 'on', sceneId: scene }, 'a scene alone');
    db.prepare('DELETE FROM scenes WHERE id = ?').run(scene);
    // A device removed leaves the others.
    db.prepare('DELETE FROM devices WHERE id = ?').run(lamp);
    assert.deepEqual(wave.gestureActions(sensorId).hold?.deviceIds, [lightId]);
    // A gesture set before several (one device_id on the row) still works.
    db.prepare("INSERT OR REPLACE INTO wave_gestures (sensor_id, gesture, device_id, power) VALUES (?, 'swipe_right', ?, 'on')").run(sensorId, lightId);
    assert.deepEqual(wave.gestureActions(sensorId).swipe_right, { deviceIds: [lightId], power: 'on', sceneId: null });
    // Nothing chosen: nothing.
    wave.setGestureAction(sensorId, 'hold', { deviceIds: [], power: 'on', sceneId: null });
    assert.equal(wave.gestureActions(sensorId).hold, undefined);
  });

  it('forgets a gesture’s light when the light is removed', () => {
    const other = Number(db.prepare("INSERT INTO devices (alias, ip) VALUES ('Lamp', '10.0.0.8')").run().lastInsertRowid);
    wave.setGestureAction(sensorId, 'hold', { deviceIds: [other], power: 'toggle', sceneId: null });
    db.prepare('DELETE FROM devices WHERE id = ?').run(other);
    assert.equal(wave.gestureActions(sensorId).hold, undefined);
  });

  it('listens to the sensor with its password, and acts on each gesture it says', async () => {
    let auth: string | undefined;
    let stream: http.ServerResponse | undefined;
    const sensor = http.createServer((req, res) => {
      auth = req.headers.authorization;
      if (auth !== `Basic ${Buffer.from('homehub:pw').toString('base64')}`) { res.writeHead(401).end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('retry: 30000\nevent: ping\ndata: {}\n\n');
      res.write('event: state\ndata: {"id":"event/Gesture","domain":"event","event_types":["swipe_right","swipe_left","hold"]}\n\n');
      stream = res;
    });
    await new Promise<void>((r) => sensor.listen(0, '127.0.0.1', r));
    const port = (sensor.address() as AddressInfo).port;
    try {
      db.prepare('UPDATE wave_sensors SET host = ? WHERE id = ?').run(`127.0.0.1:${port}`, sensorId);
      wave.setGestureAction(sensorId, 'swipe_right', { deviceIds: [lightId], power: 'on', sceneId: null });
      wave.refreshWaveSensor(sensorId);

      for (let i = 0; i < 100 && wave.linkStatus(sensorId) !== 'connected'; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(wave.linkStatus(sensorId), 'connected');

      // Split mid-event, as a network can.
      stream!.write('event: state\ndata: {"id":"event/Gesture","domain":"ev');
      stream!.write('ent","event_type":"swipe_right"}\n\n');
      for (let i = 0; i < 100 && calls.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
      assert.deepEqual(calls, [{ ip: '10.0.0.7', state: true }]);
    } finally {
      wave.stopWaveSensors();
      stream?.end();
      await new Promise<void>((r) => sensor.close(() => r()));
    }
  });

  it('says when the sensor refuses the password', async () => {
    const sensor = http.createServer((_req, res) => { res.writeHead(401).end(); });
    await new Promise<void>((r) => sensor.listen(0, '127.0.0.1', r));
    const port = (sensor.address() as AddressInfo).port;
    try {
      db.prepare('UPDATE wave_sensors SET host = ? WHERE id = ?').run(`127.0.0.1:${port}`, sensorId);
      wave.refreshWaveSensor(sensorId);
      for (let i = 0; i < 100 && wave.linkStatus(sensorId) !== 'wrong-password'; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(wave.linkStatus(sensorId), 'wrong-password');
    } finally {
      wave.stopWaveSensors();
      await new Promise<void>((r) => sensor.close(() => r()));
    }
  });
});
