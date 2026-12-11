/**
 * Wave and motion sensors followed to a new address from the router (wave/wave.ts, sensors/motion.ts), and the
 * network sweep that finds hardware not in the address table yet (cameras/picture-status.ts). Real SQLite DB;
 * modules load in before(), after DB_PATH is set.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-followers-test-'));
const NOW = 1_800_000_000_000;
const MAC = '0CB815AABBCC';
const HOME = [{ address: '192.168.86.10', netmask: '255.255.255.0' }];

let db: Database.Database;
let wave: typeof import('../wave/wave');
let motion: typeof import('../sensors/motion');
let ps: typeof import('../cameras/picture-status');

describe('following sensors to a new address', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    wave = await import('../wave/wave');
    motion = await import('../sensors/motion');
    ps = await import('../cameras/picture-status');
  });
  after(() => { wave.stopWaveSensors(); db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => { db.exec('DELETE FROM wave_sensors; DELETE FROM motion_rules;'); wave.forgetWaveLooks(); });

  const reach = (table: Record<string, string>, macs: Record<string, string>, answering: string[]) => {
    const asked: string[] = [];
    return { asked, macAt: (ip: string) => macs[ip] ?? null, addressOf: async (mac: string) => table[mac] ?? null, answers: async (h: string) => { asked.push(h); return answering.includes(h); } };
  };
  const hostOf = (id: number) => (db.prepare('SELECT host FROM wave_sensors WHERE id = ?').get(id) as { host: string }).host;

  it('a wave sensor: its hardware noted as it connects, then followed when it answers elsewhere', async () => {
    const id = Number(db.prepare("INSERT INTO wave_sensors (name, host) VALUES ('Kitchen island', '192.168.86.250')").run().lastInsertRowid);
    assert.equal(await wave.followWaveSensor(id, reach({ [MAC]: '192.168.86.77' }, {}, ['192.168.86.77']), NOW), null, 'no hardware noted yet');
    wave.noteWaveMac(id, reach({}, { '192.168.86.250': MAC }, []));
    assert.equal((db.prepare('SELECT net_mac FROM wave_sensors WHERE id = ?').get(id) as { net_mac: string }).net_mac, MAC);
    wave.forgetWaveLooks();
    assert.equal(await wave.followWaveSensor(id, reach({ [MAC]: '192.168.86.77' }, {}, []), NOW), null, 'there, but not answering');
    assert.equal(hostOf(id), '192.168.86.250');
    assert.equal(await wave.followWaveSensor(id, reach({ [MAC]: '192.168.86.77' }, {}, ['192.168.86.77']), NOW + 60_000), null, 'looked a minute ago');
    const r = reach({ [MAC]: '192.168.86.77' }, {}, ['192.168.86.77']);
    assert.equal(await wave.followWaveSensor(id, r, NOW + wave.WAVE_LOOK_EVERY_MS), '192.168.86.77');
    assert.equal(hostOf(id), '192.168.86.77');
  });

  it('a wave sensor never takes another sensor’s address', async () => {
    const id = Number(db.prepare(`INSERT INTO wave_sensors (name, host, net_mac) VALUES ('Kitchen island', '192.168.86.250', '${MAC}')`).run().lastInsertRowid);
    db.prepare("INSERT INTO wave_sensors (name, host) VALUES ('Hall', '192.168.86.77')").run();
    const r = reach({ [MAC]: '192.168.86.77' }, {}, ['192.168.86.77']);
    assert.equal(await wave.followWaveSensor(id, r, NOW), null);
    assert.deepEqual(r.asked, []);
  });

  it('a motion sensor calling from a new address on the home network is asked there from then on', () => {
    db.exec('DELETE FROM devices');
    const lamp = Number(db.prepare("INSERT INTO devices (alias, ip) VALUES ('Hall light', '192.168.86.60')").run().lastInsertRowid);
    db.prepare("INSERT INTO motion_rules (name, token, device_id, off_after_minutes, sensor_ip) VALUES ('Hall', 'tok-hall', ?, 5, '192.168.86.198')").run(lamp);
    db.prepare("INSERT INTO motion_rules (name, token, device_id, off_after_minutes) VALUES ('Porch', 'tok-porch', ?, 5)").run(lamp);
    const ipOf = (t: string) => (db.prepare('SELECT sensor_ip FROM motion_rules WHERE token = ?').get(t) as { sensor_ip: string | null }).sensor_ip;
    const macs: Record<string, string> = { '192.168.86.198': MAC, '192.168.86.205': MAC, '192.168.86.66': 'B827EB000001' };
    const macOf = (ip: string) => macs[ip] ?? null;
    const follow = (from: string) => motion.followMotionSensor('tok-hall', from, HOME, macOf);
    assert.equal(follow('192.168.86.205'), null, 'its hardware not noted yet: a new address isn’t trusted');
    assert.equal(follow('::ffff:192.168.86.198'), null, 'from its own address: its hardware is noted');
    assert.equal((db.prepare("SELECT sensor_mac FROM motion_rules WHERE token = 'tok-hall'").get() as { sensor_mac: string }).sensor_mac, MAC);
    assert.equal(follow('192.168.86.66'), null, 'another computer with the token: never followed (the password would go there)');
    assert.equal(follow('172.18.0.3'), null, 'through the app’s web server: not the sensor');
    assert.equal(follow('100.64.1.2'), null, 'from away');
    assert.equal(ipOf('tok-hall'), '192.168.86.198');
    assert.equal(follow('::ffff:192.168.86.205'), '192.168.86.205');
    assert.equal(ipOf('tok-hall'), '192.168.86.205');
    assert.equal(motion.followMotionSensor('tok-porch', '192.168.86.40', HOME, () => MAC), null, 'never connected: nothing to follow');
    assert.equal(ipOf('tok-porch'), null);
  });

  it('the sweep covers HomeHub’s own network, but not itself, nor a huge one', () => {
    const all = ps.neighbourAddresses(HOME);
    assert.equal(all.length, 253);
    assert.equal(all[0], '192.168.86.1');
    assert.equal(all[all.length - 1], '192.168.86.254');
    assert.ok(!all.includes('192.168.86.10'));
    assert.deepEqual(ps.neighbourAddresses([{ address: '10.1.2.3', netmask: '255.0.0.0' }]), []);
  });
});
