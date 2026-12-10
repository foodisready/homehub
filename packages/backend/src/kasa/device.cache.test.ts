/**
 * A backup HomeHub leaves Tuya plugs alone: each check takes the plug's only connection.
 * Against a temp SQLite DB. Modules load in before(), after DB_PATH is set.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-device-cache-test-'));
let db: Database.Database;
let cache: typeof import('./device.cache');
let reads: string[] = [];

describe('checking devices on a backup HomeHub', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    const { getDriver } = await import('../drivers/registry');
    for (const type of ['tuya', 'kasa']) {
      (getDriver(type) as any).getPower = async (ip: string) => { reads.push(`${type} ${ip}`); return true; };
      (getDriver(type) as any).getEnergy = async () => null;
    }
    cache = await import('./device.cache');
    db.prepare("INSERT INTO devices (alias, ip, driver_type, driver_config) VALUES ('Bedside', '10.0.0.38', 'tuya', '{\"deviceId\":\"x\",\"key\":\"y\"}')").run();
    db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Lamp', '10.0.0.99', 'kasa')").run();
  });

  after(() => {
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const id = (alias: string) => (db.prepare('SELECT id FROM devices WHERE alias = ?').get(alias) as { id: number }).id;
  const role = (r: string) => db.prepare("INSERT INTO settings (key, value) VALUES ('server_role', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(r);

  it('leaves Tuya plugs alone on a backup, but still checks the others', async () => {
    role('backup');
    reads = [];
    await cache.pollDeviceNow(id('Bedside'));
    await cache.pollDeviceNow(id('Lamp'));
    assert.deepEqual(reads, ['kasa 10.0.0.99']);
  });

  it('checks Tuya plugs on the active HomeHub', async () => {
    role('active');
    reads = [];
    await cache.pollDeviceNow(id('Bedside'));
    assert.deepEqual(reads, ['tuya 10.0.0.38']);
  });

  it('"check now" reads only the devices named, and skips one read seconds ago', async () => {
    role('active');
    db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Desk', '10.0.0.77', 'kasa')").run();
    reads = [];
    await cache.checkNow([id('Desk')]);
    assert.deepEqual(reads, ['kasa 10.0.0.77']);
    reads = [];
    await cache.checkNow([id('Desk')]);
    assert.deepEqual(reads, [], 'just read: fresh enough');
    reads = [];
    await cache.checkNow([id('Desk')], Date.now() + cache.FRESH_MS);
    assert.deepEqual(reads, ['kasa 10.0.0.77'], 'a few seconds later it reads again');
  });

  it('a device back when HomeHub starts is noted back in Activity, once', async () => {
    // Brenden's lamp came back as HomeHub started, after five days away: Activity still said "went offline"
    // on Dec 5, so the next time it stopped answering Health would have counted from then (2026-12-10).
    role('active');
    db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Right bedside', '10.0.0.34', 'kasa')").run();
    const lamp = id('Right bedside');
    db.prepare("INSERT INTO device_events (device_id, device_alias, kind, state, source, at) VALUES (?, 'Right bedside', 'online', 0, 'homehub', '2026-12-05T08:38:14.361Z')").run(lamp);
    const backs = () => (db.prepare("SELECT COUNT(*) AS n FROM device_events WHERE device_id = ? AND kind = 'online' AND state = 1").get(lamp) as { n: number }).n;
    await cache.pollDeviceNow(lamp);
    assert.equal(backs(), 1);
    await cache.checkNow([lamp], Date.now() + cache.FRESH_MS);
    assert.equal(backs(), 1, 'said once');

    // One Activity never said went offline isn't said to be back.
    db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('New lamp', '10.0.0.35', 'kasa')").run();
    await cache.pollDeviceNow(id('New lamp'));
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM device_events WHERE device_id = ? AND kind = 'online'").get(id('New lamp')) as { n: number }).n, 0);
  });

  it('leaves a garage door alone while it moves after a switch, then checks it again', async () => {
    role('active');
    const { getDriver } = await import('../drivers/registry');
    const meross = getDriver('meross') as any;
    const was = meross.getPower;
    let reads = 0;
    meross.getPower = async () => { reads++; return false; };   // still on its "closed" sensor
    try {
      db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Garage', '10.0.0.50', 'meross')").run();
      const g = id('Garage');
      cache.noteState(g, true);                      // just tapped open
      await cache.pollDeviceNow(g);
      await cache.checkNow([g], Date.now() + cache.FRESH_MS);
      assert.equal(reads, 0, 'not read while the door moves');
      assert.equal(cache.getCachedState(g)?.state, true, 'still shows open');
      assert.equal(cache.isSettling(g), true);

      cache.noteState(g, true, Date.now() - meross.confirmAfterMs - 1);   // as if tapped long ago
      await cache.pollDeviceNow(g);
      assert.equal(reads, 1, 'read again once it has had time to move');
    } finally { meross.getPower = was; }
  });

  it('two callers asking about one device at once share a single read', async () => {
    const { getDriver } = await import('../drivers/registry');
    const kasa = getDriver('kasa') as any;
    const was = kasa.getPower;
    let calls = 0;
    kasa.getPower = async () => { calls++; await new Promise((r) => setTimeout(r, 30)); return false; };
    try {
      await Promise.all([cache.pollDeviceNow(id('Desk')), cache.pollDeviceNow(id('Desk'))]);
      assert.equal(calls, 1);
      assert.equal(cache.getCachedState(id('Desk'))?.state, false);
    } finally { kasa.getPower = was; }
  });
});
