/**
 * followMove against a real SQLite DB. Modules load in before(), after DB_PATH is set, so this file stays
 * on its temp DB even under a runner that hoists static imports.
 */
import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import type { MoveReach, Moving } from './follow-move';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-follow-move-test-'));
const MAC = '74FECE360816';
const NOW = 1_800_000_000_000;

let db: Database.Database;
let mod: typeof import('./follow-move');

/** The address table and who answers, as told. */
function reach(table: Record<string, string>, answering: string[]): MoveReach & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    addressOf: (mac) => table[mac] ?? null,
    answers: async (_d, ip) => { asked.push(ip); return answering.includes(ip); },
  };
}

const ipOf = (id: number) => (db.prepare('SELECT ip FROM devices WHERE id = ?').get(id) as { ip: string }).ip;

describe('followMove', () => {
  let lamp: Moving;

  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    mod = await import('./follow-move');
  });

  beforeEach(() => {
    mod.forgetLooks();
    db.prepare('DELETE FROM devices').run();
    const id = Number(db.prepare("INSERT INTO devices (alias, ip, mac, net_mac, driver_type) VALUES ('Right bedside lamp', '192.168.86.45', ?, ?, 'kasa')")
      .run(MAC, MAC).lastInsertRowid);
    lamp = { id, alias: 'Right bedside lamp', ip: '192.168.86.45', driverType: 'kasa' };
  });

  it('follows a device to the address the router gave it, once it answers there', async () => {
    // Brenden's lamp: answering at .34 in the Kasa app for five days while HomeHub asked .45 (2026-12-10).
    const r = reach({ [MAC]: '192.168.86.34' }, ['192.168.86.34']);
    assert.equal(await mod.followMove(lamp, r, NOW), '192.168.86.34');
    assert.equal(ipOf(lamp.id), '192.168.86.34');
    assert.deepEqual(r.asked, ['192.168.86.34']);
  });

  it('stays put when its hardware is nowhere else, or doesn’t answer as itself there', async () => {
    assert.equal(await mod.followMove(lamp, reach({}, []), NOW), null);
    mod.forgetLooks();
    assert.equal(await mod.followMove(lamp, reach({ [MAC]: '192.168.86.45' }, []), NOW), null, 'still at its address: just not answering');
    mod.forgetLooks();
    assert.equal(await mod.followMove(lamp, reach({ [MAC]: '192.168.86.34' }, []), NOW), null, 'there, but not answering');
    assert.equal(ipOf(lamp.id), '192.168.86.45');
  });

  it('never takes an address another device is saved at', async () => {
    db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Desk lamp', '192.168.86.34', 'kasa')").run();
    const r = reach({ [MAC]: '192.168.86.34' }, ['192.168.86.34']);
    assert.equal(await mod.followMove(lamp, r, NOW), null);
    assert.equal(ipOf(lamp.id), '192.168.86.45');
    assert.deepEqual(r.asked, [], 'not even asked');
  });

  it('looks at most every 10 minutes for each device, and leaves cameras and Matter devices alone', async () => {
    const r = reach({}, []);
    await mod.followMove(lamp, r, NOW);
    const r2 = reach({ [MAC]: '192.168.86.34' }, ['192.168.86.34']);
    assert.equal(await mod.followMove(lamp, r2, NOW + 60_000), null, 'looked a minute ago');
    assert.equal(await mod.followMove(lamp, r2, NOW + mod.LOOK_EVERY_MS), '192.168.86.34');

    mod.forgetLooks();
    const cam = reach({ [MAC]: '192.168.86.50' }, ['192.168.86.50']);
    assert.equal(await mod.followMove({ ...lamp, driverType: 'wyze' }, cam, NOW), null);
    assert.equal(await mod.followMove({ ...lamp, ip: 'matter:5:1', driverType: 'matter' }, cam, NOW), null);
    assert.deepEqual(cam.asked, []);
  });

  it('finds a Tuya plug by the id it announces, when its hardware address was never noted', async () => {
    const id = Number(db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Main Valve', '192.168.86.168', 'tuya')").run().lastInsertRowid);
    const valve = { id, alias: 'Main Valve', ip: '192.168.86.168', driverType: 'tuya', config: { deviceId: 'bf123' } };
    const heard: string[] = [];
    const r = { ...reach({}, ['192.168.86.170']), tuyaAt: async (dev: string) => { heard.push(dev); return dev === 'bf123' ? '192.168.86.170' : null; } };
    assert.equal(await mod.followMove(valve, r, NOW), '192.168.86.170');
    assert.equal(ipOf(id), '192.168.86.170');
    assert.deepEqual(heard, ['bf123']);
    mod.forgetLooks();
    assert.equal(await mod.followMove({ ...valve, ip: '192.168.86.170' }, { ...reach({}, []), tuyaAt: async () => null }, NOW), null, 'not heard: stays');
  });

  it('keeps the port of an address saved with one', async () => {
    const id = Number(db.prepare("INSERT INTO devices (alias, ip, mac, driver_type) VALUES ('Kitchen counter lights', '192.168.86.201:80', 'AABBCCDDEEFF', 'shelly')").run().lastInsertRowid);
    const r = reach({ AABBCCDDEEFF: '192.168.86.209' }, ['192.168.86.209:80']);
    assert.equal(await mod.followMove({ id, alias: 'Kitchen counter lights', ip: '192.168.86.201:80', driverType: 'shelly' }, r, NOW), '192.168.86.209:80');
    assert.deepEqual(r.asked, ['192.168.86.209:80']);
    assert.deepEqual(mod.hostAndPort('192.168.86.201:80'), { host: '192.168.86.201', port: '80' });
    assert.deepEqual(mod.hostAndPort('matter:5:1'), { host: 'matter:5:1', port: null });
  });

  it('a device with no hardware address noted is left to Discover', async () => {
    db.prepare('UPDATE devices SET mac = NULL, net_mac = NULL WHERE id = ?').run(lamp.id);
    assert.equal(await mod.followMove(lamp, reach({ [MAC]: '192.168.86.34' }, ['192.168.86.34']), NOW), null);
  });
});
