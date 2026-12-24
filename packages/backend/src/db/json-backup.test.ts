/**
 * JSON backup, edit and restore against a temp SQLite DB.
 *
 * Modules load dynamically in before(), after DB_PATH is set, so this file
 * stays on its temp DB even under a runner that hoists static imports.
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP_BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-json-backup-test-'));
const BACKUP_DIR = path.join(TMP_BASE, 'backups');

let getDb: () => Database.Database;
let jb: typeof import('./json-backup');

const db = () => getDb();
const aliases = () => (db().prepare('SELECT alias FROM devices ORDER BY id').all() as { alias: string }[]).map((r) => r.alias);
const TABLES = ['floor_sensor_pins', 'floor_pins', 'floor_maps', 'energy_readings', 'schedules', 'settings', 'thermostats', 'devices', 'notification_preferences', 'push_subscriptions', 'users'];
const count = (sql: string) => (db().prepare(sql).get() as { n: number }).n;

function seed(): void {
  const d = db();
  d.prepare("INSERT INTO users (id, name, password_hash, role) VALUES (1, 'admin', 'bcrypt-hash', 'admin')").run();
  d.prepare(`INSERT INTO devices (id, alias, ip, driver_type, driver_config, room)
             VALUES (1, 'Kitchen lights', '10.0.0.1', 'shelly', ?, 'Kitchen')`)
    .run(JSON.stringify({ gen: 1, auth: { user: 'admin', pass: 'shelly-pass' } }));
  d.prepare("INSERT INTO devices (id, alias, ip, driver_type) VALUES (2, 'Porch', '10.0.0.2', 'kasa')").run();
  d.prepare("INSERT INTO schedules (device_id, label, trigger_type, cron_expression, state) VALUES (1, 'Morning', 'cron', '0 7 * * *', 1)").run();
  d.prepare("INSERT INTO settings (key, value) VALUES ('kasa_auth_v2', 'secret-hash'), ('kasa_username', 'me')").run();
  d.prepare('INSERT INTO energy_readings (device_id, wattage) VALUES (1, 5), (2, 7)').run();
}

describe('JSON backups', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP_BASE, 'db.sqlite');
    ({ getDb } = await import('./index'));
    jb = await import('./json-backup');
    getDb();
  });

  after(() => {
    getDb().close();
    fs.rmSync(TMP_BASE, { recursive: true, force: true });
  });

  beforeEach(() => {
    fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
    db().pragma('foreign_keys = OFF');
    for (const t of TABLES) db().prepare(`DELETE FROM ${t}`).run();
    db().pragma('foreign_keys = ON');
    seed();
  });

  it('writes a JSON file to the backups folder and lists it', () => {
    const entry = jb.createBackup('before moving to the Pi');
    assert.match(entry.name, /^homehub-\d{4}-\d{2}-\d{2}-\d{6}\.json$/);
    assert.ok(fs.existsSync(path.join(BACKUP_DIR, entry.name)));
    assert.equal(entry.note, 'before moving to the Pi');
    assert.equal(entry.counts.devices, 2);

    const file = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, entry.name), 'utf8'));
    assert.deepEqual(file.tables.devices[0].driver_config.auth, { user: 'admin', pass: 'shelly-pass' }, 'JSON columns are objects');
    assert.equal(file.tables.energy_readings, undefined, 'history is left out');
    assert.deepEqual(jb.listBackups().map((b) => b.name), [entry.name]);
  });

  it('restores deleted devices and their schedules', () => {
    const { name } = jb.createBackup();
    db().prepare('DELETE FROM devices WHERE id = 1').run();
    assert.equal(count('SELECT COUNT(*) n FROM schedules'), 0);

    const result = jb.restoreBackup(name);

    assert.deepEqual(aliases(), ['Kitchen lights', 'Porch']);
    assert.equal(count('SELECT COUNT(*) n FROM schedules'), 1);
    assert.equal(result.counts.devices, 2);
    const cfg = (db().prepare('SELECT driver_config c FROM devices WHERE id = 1').get() as { c: string }).c;
    assert.deepEqual(JSON.parse(cfg).auth.pass, 'shelly-pass');
  });

  it('restores what each device draws, the energy prices, and a thermostat’s ranges and system', () => {
    db().prepare('UPDATE devices SET watts = 40 WHERE id = 1').run();
    db().prepare("INSERT INTO settings (key, value) VALUES ('energy_prices', '{\"electricity\":0.32,\"gas\":1.8,\"currency\":\"USD\"}')").run();
    db().prepare("INSERT INTO thermostats (device_id, comfort_low, comfort_high, allowed_low, allowed_high, heat_system, heat_size) VALUES (2, 20, 24, 16, 28, 'gas', 80000)").run();
    const { name } = jb.createBackup();
    db().prepare('UPDATE devices SET watts = NULL').run();
    db().prepare('DELETE FROM thermostats').run();
    db().prepare("DELETE FROM settings WHERE key = 'energy_prices'").run();
    jb.restoreBackup(name);
    assert.equal((db().prepare('SELECT watts FROM devices WHERE id = 1').get() as { watts: number }).watts, 40);
    assert.deepEqual(db().prepare('SELECT device_id, comfort_low, heat_system, heat_size FROM thermostats').all(), [{ device_id: 2, comfort_low: 20, heat_system: 'gas', heat_size: 80000 }]);
    assert.match((db().prepare("SELECT value FROM settings WHERE key = 'energy_prices'").get() as { value: string }).value, /0\.32/);
  });

  it("keeps the energy history of devices that are in the backup", () => {
    const { name } = jb.createBackup();
    jb.restoreBackup(name);
    assert.equal(count('SELECT COUNT(*) n FROM energy_readings'), 2);
  });

  it('removes history for devices that are not in the backup', () => {
    const { name } = jb.createBackup();
    db().prepare("INSERT INTO devices (id, alias, ip) VALUES (3, 'New plug', '10.0.0.3')").run();
    db().prepare('INSERT INTO energy_readings (device_id, wattage) VALUES (3, 1)').run();

    const result = jb.restoreBackup(name);

    assert.deepEqual(aliases(), ['Kitchen lights', 'Porch']);
    assert.equal(count('SELECT COUNT(*) n FROM energy_readings'), 2);
    assert.equal(result.removed, 1);
    assert.equal(count('SELECT COUNT(*) n FROM energy_readings WHERE device_id NOT IN (SELECT id FROM devices)'), 0);
  });

  it('saves the current state before restoring', () => {
    const { name } = jb.createBackup();
    const { safetyBackup } = jb.restoreBackup(name);
    assert.match(safetyBackup, /^before-restore-/);
    assert.equal(jb.listBackups().length, 2);
  });

  it('hides passwords and keys when viewed', () => {
    const { name } = jb.createBackup();
    const shown = jb.readMasked(name);
    for (const secret of ['shelly-pass', 'bcrypt-hash', 'secret-hash']) assert.ok(!shown.includes(secret), secret);
    const data = JSON.parse(shown);
    assert.equal(data.tables.devices[0].driver_config.auth.user, 'admin');
    assert.equal(data.tables.devices[0].driver_config.auth.pass, jb.HIDDEN);
    assert.equal(data.tables.settings.find((s: { key: string }) => s.key === 'kasa_username').value, 'me');
  });

  it('saves edits and keeps hidden values', () => {
    const { name } = jb.createBackup();
    const data = JSON.parse(jb.readMasked(name));
    data.tables.devices[1].alias = 'Front porch';
    data.tables.devices[1].room = 'Outside';
    jb.saveEdited(name, JSON.stringify(data));

    jb.restoreBackup(name);

    assert.deepEqual(aliases(), ['Kitchen lights', 'Front porch']);
    const cfg = JSON.parse((db().prepare('SELECT driver_config c FROM devices WHERE id = 1').get() as { c: string }).c);
    assert.equal(cfg.auth.pass, 'shelly-pass');
    assert.equal((db().prepare("SELECT value FROM settings WHERE key = 'kasa_auth_v2'").get() as { value: string }).value, 'secret-hash');
    assert.equal((db().prepare('SELECT password_hash p FROM users').get() as { p: string }).p, 'bcrypt-hash');
  });

  it('rejects an edit that breaks a link, and leaves the file alone', () => {
    const { name } = jb.createBackup();
    const before = fs.readFileSync(path.join(BACKUP_DIR, name), 'utf8');
    const data = JSON.parse(jb.readMasked(name));
    data.tables.devices = data.tables.devices.filter((d: { id: number }) => d.id !== 1);

    assert.throws(() => jb.saveEdited(name, JSON.stringify(data)), /schedules id \d+ refers to devices 1/);
    assert.equal(fs.readFileSync(path.join(BACKUP_DIR, name), 'utf8'), before);
    assert.deepEqual(aliases(), ['Kitchen lights', 'Porch'], 'test restore was rolled back');
  });

  it('rejects broken JSON and duplicate names', () => {
    const { name } = jb.createBackup();
    assert.throws(() => jb.saveEdited(name, '{ "format": '), /Not valid JSON/);

    const data = JSON.parse(jb.readMasked(name));
    data.tables.devices[1].alias = 'Kitchen lights';
    assert.throws(() => jb.saveEdited(name, JSON.stringify(data)), /devices row 2: UNIQUE/);
  });

  it('rejects a hidden value it has nothing to fill in from', () => {
    const { name } = jb.createBackup();
    const data = JSON.parse(jb.readMasked(name));
    data.tables.devices[1].driver_config = { auth: { user: 'x', pass: jb.HIDDEN } };
    assert.throws(() => jb.saveEdited(name, JSON.stringify(data)), /devices id 2\.driver_config\.auth\.pass is <hidden>/);
  });

  it('leaves tables that are removed from the file untouched', () => {
    const { name } = jb.createBackup();
    const data = JSON.parse(jb.readMasked(name));
    delete data.tables.users;
    jb.saveEdited(name, JSON.stringify(data));
    db().prepare("INSERT INTO users (name, password_hash) VALUES ('newer', 'h')").run();

    const result = jb.restoreBackup(name);

    assert.equal(result.counts.users, undefined);
    assert.equal(count('SELECT COUNT(*) n FROM users'), 2);
  });

  it('refuses names outside the backups folder', () => {
    assert.throws(() => jb.readMasked('../db.sqlite'), /Invalid backup name/);
    assert.throws(() => jb.deleteBackup('../../x.json'), /Invalid backup name/);
  });

  it('downloads the whole file, passwords included, and moves it to another HomeHub', () => {
    const { name } = jb.createBackup('from the Mac');
    const file = jb.readFull(name);
    assert.ok(file.includes('shelly-pass'));

    // The other HomeHub: empty, with only its own admin.
    fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
    db().pragma('foreign_keys = OFF');
    for (const t of TABLES) db().prepare(`DELETE FROM ${t}`).run();
    db().pragma('foreign_keys = ON');
    db().prepare("INSERT INTO users (id, name, password_hash, role) VALUES (1, 'admin', 'pi-hash', 'admin')").run();

    const uploaded = jb.importBackup(file);
    assert.match(uploaded.name, /^uploaded-\d{4}-\d{2}-\d{2}-\d{6}\.json$/);
    assert.equal(uploaded.note, 'from the Mac');
    assert.deepEqual(aliases(), [], 'uploading changes nothing until restored');

    const result = jb.restoreBackup(uploaded.name);
    assert.deepEqual(aliases(), ['Kitchen lights', 'Porch']);
    const cfg = JSON.parse((db().prepare('SELECT driver_config c FROM devices WHERE id = 1').get() as { c: string }).c);
    assert.equal(cfg.auth.pass, 'shelly-pass');
    assert.equal((db().prepare('SELECT password_hash p FROM users').get() as { p: string }).p, 'pi-hash', "the Pi's admin keeps its password");
    assert.deepEqual(result.accounts, { added: [], kept: ['admin'] });
  });

  it('adds accounts from the backup, with their passwords and notification choices, and keeps the ones here', () => {
    db().prepare("INSERT INTO users (id, name, password_hash, role, ui_lang) VALUES (2, 'sam', 'sam-hash', 'member', 'vi')").run();
    db().prepare("UPDATE users SET ui_lang = 'yue' WHERE id = 1").run();
    db().prepare("INSERT INTO notification_preferences (user_id, channel, min_level) VALUES (1, 'push', 2), (2, 'push', 3)").run();
    const { name } = jb.createBackup();
    db().prepare('UPDATE users SET ui_lang = NULL WHERE id = 1').run();

    // This HomeHub: a different admin password and an account of its own on id 2.
    db().prepare('DELETE FROM notification_preferences').run();
    db().prepare('DELETE FROM users WHERE id = 2').run();
    db().prepare("UPDATE users SET password_hash = 'here-hash' WHERE id = 1").run();
    db().prepare("INSERT INTO users (id, name, password_hash, role) VALUES (2, 'alex', 'alex-hash', 'admin')").run();
    db().prepare("INSERT INTO notification_preferences (user_id, channel, min_level) VALUES (1, 'push', 1)").run();

    const result = jb.restoreBackup(name);

    assert.deepEqual(result.accounts, { added: ['sam'], kept: ['admin'] });
    const users = db().prepare('SELECT id, name, password_hash p, role FROM users ORDER BY id').all();
    assert.deepEqual(users, [
      { id: 1, name: 'admin', p: 'here-hash', role: 'admin' },
      { id: 2, name: 'alex', p: 'alex-hash', role: 'admin' },
      { id: 3, name: 'sam', p: 'sam-hash', role: 'member' },
    ]);
    const prefs = db().prepare('SELECT user_id u, min_level l FROM notification_preferences ORDER BY user_id').all();
    assert.deepEqual(prefs, [{ u: 1, l: 1 }, { u: 3, l: 3 }], "sam's choice moves to sam's new id; admin's here stays");
    const langs = db().prepare('SELECT name, ui_lang l FROM users ORDER BY id').all();
    assert.deepEqual(langs, [{ name: 'admin', l: 'yue' }, { name: 'alex', l: null }, { name: 'sam', l: 'vi' }], 'the language of each Shopping page comes across');
  });

  it("keeps this HomeHub's home location and time zone, and fills them in when unset", () => {
    db().prepare("INSERT INTO settings (key, value) VALUES ('home_latitude', '40.71'), ('home_longitude', '-74.01'), ('home_timezone', 'America/New_York')").run();
    const { name } = jb.createBackup();
    db().prepare("UPDATE settings SET value = '51.5' WHERE key = 'home_latitude'").run();
    db().prepare("UPDATE settings SET value = '-0.13' WHERE key = 'home_longitude'").run();
    db().prepare("DELETE FROM settings WHERE key = 'home_timezone'").run();
    db().prepare("UPDATE settings SET value = 'someone-else' WHERE key = 'kasa_username'").run();

    jb.restoreBackup(name);

    const get = (k: string) => (db().prepare('SELECT value FROM settings WHERE key = ?').get(k) as { value: string } | undefined)?.value;
    assert.equal(get('home_latitude'), '51.5');
    assert.equal(get('home_longitude'), '-0.13');
    assert.equal(get('home_timezone'), 'America/New_York', 'unset here, so taken from the backup');
    assert.equal(get('kasa_username'), 'me', 'other settings come from the backup');
  });

  it('refuses an upload with hidden values or that would not restore', () => {
    const { name } = jb.createBackup();
    assert.throws(() => jb.importBackup(jb.readMasked(name)), /<hidden> in place of passwords/);
    assert.throws(() => jb.importBackup('{"format":"other"}'), /Not a HomeHub backup/);

    const data = JSON.parse(jb.readFull(name));
    data.tables.devices = data.tables.devices.filter((d: { id: number }) => d.id !== 1);
    assert.throws(() => jb.importBackup(JSON.stringify(data)), /refers to devices 1/);
    assert.equal(jb.listBackups().length, 1, 'nothing saved');
  });

  it("restores a motion rule's lights, and gives a rule from an older backup only its first light", () => {
    const lightsOf = () => (db().prepare('SELECT rule_id, device_id FROM motion_rule_lights ORDER BY rule_id, device_id').all() as object[])
      .map((r) => Object.values(r).join(':'));
    db().prepare("INSERT INTO motion_rules (id, name, token, device_id, off_after_minutes) VALUES (1, 'Kitchen', 'tok', 1, 10)").run();
    db().prepare('INSERT INTO motion_rule_devices (rule_id, device_id) VALUES (1, 1), (1, 2)').run();
    try {
      const data = jb.snapshot();
      assert.equal(data.tables.motion_rule_devices?.length, 2);
      db().prepare('DELETE FROM motion_rule_devices WHERE device_id = 2').run();
      jb.applyBackup(data);
      assert.deepEqual(lightsOf(), ['1:1', '1:2']);

      // Made before rules had several lights: today's rule 1 lights must not join the restored rule 1.
      const old = { ...data, tables: { ...data.tables } };
      delete old.tables.motion_rule_devices;
      old.tables.motion_rules = [{ ...data.tables.motion_rules![0], name: 'Hall', device_id: 2 }];
      jb.applyBackup(old);
      assert.deepEqual(lightsOf(), ['1:2']);
    } finally {
      db().prepare('DELETE FROM motion_rules').run();
    }
  });

  it('keeps the floor map: each picture, hidden when viewed and kept through an edit, and where the rooms are', () => {
    const picture = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 7)]);
    db().prepare("INSERT INTO floor_maps (id, name, position, image, mime) VALUES (4, 'Ground floor', 0, ?, 'image/png')").run(picture);
    db().prepare("INSERT INTO floor_pins (floor_id, room, x, y) VALUES (4, 'Kitchen', 0.25, 0.5), (4, 'Den', 0.75, 0.4)").run();
    const { name, counts } = jb.createBackup();
    assert.equal(counts.floor_maps, 1);
    assert.equal(counts.floor_pins, 2);
    const shown = JSON.parse(jb.readMasked(name));
    assert.equal(shown.tables.floor_maps[0].image, jb.HIDDEN, 'too long to read');
    shown.tables.floor_maps[0].name = 'Downstairs';
    jb.saveEdited(name, JSON.stringify(shown));
    db().prepare('DELETE FROM floor_pins').run();
    db().prepare('DELETE FROM floor_maps').run();
    jb.restoreBackup(name);
    const f = db().prepare('SELECT name, image, mime FROM floor_maps WHERE id = 4').get() as { name: string; image: Buffer; mime: string };
    assert.equal(f.name, 'Downstairs');
    assert.ok(Buffer.isBuffer(f.image) && f.image.equals(picture), 'the same picture, byte for byte');
    assert.deepEqual(db().prepare('SELECT room, x, y FROM floor_pins ORDER BY room').all(), [{ room: 'Den', x: 0.75, y: 0.4 }, { room: 'Kitchen', x: 0.25, y: 0.5 }]);
    // Moved to another HomeHub by download and upload.
    const moved = jb.importBackup(jb.readFull(name));
    assert.equal(moved.counts.floor_maps, 1);
  });

  it('hides an AuraFlow sensor’s own key when viewed, and keeps it through an edit', () => {
    db().prepare("INSERT INTO sensors (id, sensor_id, type, alias, device_key) VALUES (77, 'aura-1', 'flow', 'Main line', 'the-sensors-own-key')").run();
    const { name } = jb.createBackup();
    const text = jb.readMasked(name);
    assert.ok(!text.includes('the-sensors-own-key'));
    const shown = JSON.parse(text);
    const row = shown.tables.sensors.find((r: { id: number }) => r.id === 77);
    assert.equal(row.device_key, jb.HIDDEN);
    row.alias = 'Mains';
    jb.saveEdited(name, JSON.stringify(shown));
    db().prepare('DELETE FROM sensors WHERE id = 77').run();
    jb.restoreBackup(name);
    assert.deepEqual(db().prepare('SELECT alias, device_key FROM sensors WHERE id = 77').get(), { alias: 'Mains', device_key: 'the-sensors-own-key' });
    db().prepare('DELETE FROM sensors WHERE id = 77').run();
  });

  it('hides a scale relay’s key and a lock PIN when viewed, and keeps both through an edit', () => {
    db().prepare("INSERT INTO ble_relays (id, name, host, api_key) VALUES (5, 'Bathroom', 'relay.local', 'relay-api-key')").run();
    db().prepare("UPDATE users SET lock_pin = '4:pin-hash' WHERE id = 1").run();
    const { name } = jb.createBackup();
    const text = jb.readMasked(name);
    assert.ok(!text.includes('relay-api-key') && !text.includes('pin-hash'));
    const shown = JSON.parse(text);
    assert.equal(shown.tables.ble_relays.find((r: { id: number }) => r.id === 5).api_key, jb.HIDDEN);
    assert.equal(shown.tables.users.find((r: { id: number }) => r.id === 1).lock_pin, jb.HIDDEN);
    shown.tables.ble_relays.find((r: { id: number }) => r.id === 5).name = 'Downstairs';
    jb.saveEdited(name, JSON.stringify(shown));
    db().prepare('DELETE FROM ble_relays WHERE id = 5').run();
    // A restore leaves people already here with their own sign-in and PIN, so the hidden one is never written back.
    jb.restoreBackup(name);
    assert.deepEqual(db().prepare('SELECT name, api_key FROM ble_relays WHERE id = 5').get(), { name: 'Downstairs', api_key: 'relay-api-key' });
    assert.equal((db().prepare('SELECT lock_pin FROM users WHERE id = 1').get() as { lock_pin: string }).lock_pin, '4:pin-hash');
    db().prepare('DELETE FROM ble_relays WHERE id = 5').run();
    db().prepare('UPDATE users SET lock_pin = NULL WHERE id = 1').run();
  });

  it('refuses a floor picture that isn’t base64', () => {
    const { name } = jb.createBackup();
    const data = JSON.parse(jb.readFull(name));
    data.tables.floor_maps = [{ id: 1, name: 'Up', position: 0, image: 'not a picture!', mime: 'image/png' }];
    assert.throws(() => jb.importBackup(JSON.stringify(data)), /floor_maps row 1: image must be the picture as base64 text/);
  });

  it('deletes a backup', () => {
    const { name } = jb.createBackup();
    jb.deleteBackup(name);
    assert.deepEqual(jb.listBackups(), []);
  });
});
