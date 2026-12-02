/**
 * The read-only tools any AI gets (state-tools.ts), against a temp DB and set states. Modules load in
 * before(), after DB_PATH is set.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-state-tools-test-'));

let db: Database.Database;
let tools: typeof import('./state-tools');
let service: typeof import('./nlp.service');

type R = Record<string, any>;

describe('read-only tools', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    tools = await import('./state-tools');
    service = await import('./nlp.service');
    const cache = (await import('../kasa/device.cache')).getAllCachedStates();
    const add = (alias: string, state: boolean | 'offline', extra: { room?: string; driver?: string; config?: object; watts?: number } = {}) => {
      const id = Number(db.prepare('INSERT INTO devices (alias, ip, room, driver_type, driver_config) VALUES (?, ?, ?, ?, ?)')
        .run(alias, `10.0.0.${Math.random()}`, extra.room ?? null, extra.driver ?? 'kasa', extra.config ? JSON.stringify(extra.config) : null).lastInsertRowid);
      cache.set(id, { state: state === true, online: state !== 'offline', wattage: extra.watts ?? null, lastPolled: new Date() } as never);
      return id;
    };
    add('Kitchen lights', true, { room: 'Kitchen', watts: 12.34 });
    add('Kitchen fan', false, { room: 'Kitchen' });
    add('Garage Left', true, { driver: 'meross' });
    add('Front Door', false, { driver: 'wyze' });
    add('Porch light', 'offline');
    add('2nd Floor Thermostat', true, { room: 'Hallway', driver: 'honeywell', config: { kind: 'thermostat', deviceId: 1 } });
    add('Kitchen Thermostat', true, { room: 'Kitchen', driver: 'honeywell', config: { kind: 'thermostat', deviceId: 2 } });
  });

  after(() => {
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const run = async (name: string, args: R = {}) => await tools.runStateTool(name, args) as R;

  it('says what a device is doing, in words', async () => {
    assert.deepEqual((await run('get_device_state', { name: 'Garage Left' })).devices, [{ name: 'Garage Left', room: null, kind: 'garage door', state: 'open' }]);
    assert.equal((await run('get_device_state', { name: 'Front Door' })).devices[0].state, 'paused');
    assert.deepEqual((await run('get_device_state', { name: 'Porch light' })).devices, [{ name: 'Porch light', room: null, state: 'offline' }]);
  });

  it('gives every device in a room, a thermostat included', async () => {
    const r = await run('get_device_state', { name: 'kitchen' });
    const by = Object.fromEntries(r.devices.map((d: R) => [d.name, d]));
    assert.deepEqual(by['Kitchen lights'], { name: 'Kitchen lights', room: 'Kitchen', kind: 'switch', state: 'on', watts: 12.3 });
    assert.equal(by['Kitchen fan'].state, 'off');
    assert.equal(by['Kitchen Thermostat'].kind, 'thermostat');
  });

  it('says plainly when there is no such device', async () => {
    assert.ok((await run('get_device_state', { name: 'Hot tub' })).error);
    assert.ok((await run('get_device_state', {})).error);
  });

  it('finds the thermostat for a room by the words people use', async () => {
    const up = await run('get_thermostats', { room: 'upstairs' });
    assert.deepEqual(up.thermostats.map((t: R) => t.name), ['2nd Floor Thermostat']);
    // Not reachable in a test: offline, and it says so.
    assert.equal(up.thermostats[0].online, false);
    assert.deepEqual((await run('get_thermostats', { room: '廚房' })).thermostats.map((t: R) => t.name), ['Kitchen Thermostat']);
    assert.equal((await run('get_thermostats')).thermostats.length, 2);
    assert.match((await run('get_thermostats', { room: 'garage' })).error, /No thermostat is in garage/);
  });

  it('reads the water sensors', async () => {
    assert.deepEqual(await run('get_water_sensors'), { sensors: [], note: 'This home has no water sensors.' });
    const id = Number(db.prepare("INSERT INTO sensors (sensor_id, type, alias, last_seen_at) VALUES ('aura-1', 'flow', 'Main line', datetime('now'))").run().lastInsertRowid);
    db.prepare('INSERT INTO flow_readings (sensor_id, rate_m3h) VALUES (?, 0.6)').run(id);
    db.prepare('INSERT INTO flow_events (sensor_id, alert_level) VALUES (?, 1)').run(id);
    const s = (await run('get_water_sensors')).sensors[0];
    assert.equal(s.water_running, true);
    assert.equal(s.litres_per_minute, 10);
    assert.equal(s.leak_alert, true);
  });

  it('offers only tools that read, and runs no other through the read-only door', async () => {
    const names = service.READ_TOOLS.map((t) => t.function.name);
    assert.deepEqual(names.sort(), ['get_activity', 'get_device_state', 'get_low_batteries', 'get_openings', 'get_sunrise_sunset', 'get_thermostats', 'get_water_sensors', 'get_weather']);
    assert.equal(await service.runReadTool('set_power_state', { alias: 'Kitchen lights', state: 'off' }), null);
    assert.equal(((await service.runReadTool('get_device_state', { name: 'Kitchen fan' })) as R).devices[0].state, 'off');
  });

  it('gives the chat models the new tools too', () => {
    const names = service.TOOLS.map((t) => t.function.name);
    for (const n of ['get_thermostats', 'get_device_state', 'get_water_sensors']) assert.ok(names.includes(n), n);
  });
});
