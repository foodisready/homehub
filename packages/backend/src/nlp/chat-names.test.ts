/**
 * The names Chat suggests while typing: only what Chat may switch, with nicknames, rooms and scenes.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-chat-names-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../db';
import { chatNames } from './chat-names';

before(() => {
  const db = getDb();
  db.prepare("INSERT INTO devices (alias, ip, room, nicknames) VALUES ('Kitchen ceiling lights', '10.7.0.1', 'Kitchen', '[\"廚房燈\",\"đèn bếp\"]')").run();
  db.prepare("INSERT INTO devices (alias, ip, room, is_protected) VALUES ('Freezer', '10.7.0.2', 'Garage', 1)").run();
  db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Garage Left', '10.7.0.3', 'meross')").run();
  db.prepare("INSERT INTO devices (alias, ip, room, nicknames) VALUES ('Main water valve', '10.7.0.4', 'Garage', 'not json')").run();
  db.prepare("INSERT INTO scenes (name, nicknames) VALUES ('Good night', '[\"晚安\"]')").run();
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

describe('Names for Chat’s suggestions', () => {
  it('lists what Chat may switch, a garage door only to close, and leaves protected devices out', () => {
    const n = chatNames();
    assert.deepEqual(n.devices.map((d) => d.name), ['Garage Left', 'Kitchen ceiling lights']);
    const kitchen = n.devices.find((d) => d.name === 'Kitchen ceiling lights')!;
    assert.deepEqual(kitchen.nicknames, ['廚房燈', 'đèn bếp']);
    assert.equal(kitchen.room, 'Kitchen');
    assert.equal(kitchen.kind, 'light');
    assert.equal(kitchen.on, null, 'not read yet');
    const door = n.devices.find((d) => d.name === 'Garage Left')!;
    assert.deepEqual([door.kind, door.mayOn, door.mayOff], ['door', false, true]);
    assert.deepEqual(n.rooms, ['Kitchen'], 'only rooms with something to switch');
    assert.deepEqual(n.scenes, [{ name: 'Good night', nicknames: ['晚安'] }]);
  });
});
