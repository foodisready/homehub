/**
 * Runs findDeviceByName against a real SQLite DB.
 *
 * Modules load dynamically in before(), after DB_PATH is set, so this file
 * stays on its temp DB even under a runner that hoists static imports.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP_BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-find-device-test-'));

let db: Database.Database;
let find: typeof import('./find-device').findDeviceByName;

const foundAlias = (name: string) => {
  const match = find(name);
  return 'device' in match ? match.device.alias : null;
};

describe('findDeviceByName', () => {
  it('treats light and lamp as the same word when nothing else matches', () => {
    assert.equal(foundAlias('my office light'), 'My office lamp');
    assert.equal(foundAlias('office lights'), 'My office lamp');
    assert.equal(foundAlias('kitchen lamp'), 'Kitchen lights');
  });

  it('asks when light could mean several lamps', () => {
    const match = find('long light');
    assert.deepEqual('candidates' in match ? match.candidates : null, ['"Long Lamp"', '"Media long lamp"']);
  });

  it('does not make a valve match by swapping words', () => {
    assert.equal(foundAlias('valve light'), null);
  });

  before(async () => {
    process.env.DB_PATH = path.join(TMP_BASE, 'db.sqlite');
    const { getDb } = await import('../db');
    ({ findDeviceByName: find } = await import('./find-device'));
    db = getDb();
    const add = db.prepare('INSERT INTO devices (alias, ip) VALUES (?, ?)');
    ['My office lamp', 'Long Lamp', 'Media long lamp', 'Main Valve', 'Kitchen lights']
      .forEach((alias, i) => add.run(alias, `10.0.0.${i + 1}`));
    const named = db.prepare('INSERT INTO devices (alias, ip, nicknames, room) VALUES (?, ?, ?, ?)');
    named.run('Kitchen ceiling lights', '10.1.0.1', '["đèn bếp","廚房燈"]', 'Kitchen');
    named.run('Kitchen counter lights', '10.1.0.2', '["đèn bếp","廚房燈"]', 'Kitchen');
    named.run('Bedroom lamp', '10.1.0.3', '[]', 'Bedroom');
  });

  after(() => {
    db.close();
    fs.rmSync(TMP_BASE, { recursive: true, force: true });
  });

  it('matches the full name in any case', () => {
    assert.equal(foundAlias('MY OFFICE LAMP'), 'My office lamp');
  });

  it('ignores a leading my or the on either side', () => {
    assert.equal(foundAlias('office lamp'), 'My office lamp');
    assert.equal(foundAlias('the kitchen lights'), 'Kitchen lights');
    assert.equal(foundAlias('my main valve'), 'Main Valve');
  });

  it('treats underscores and hyphens as spaces', () => {
    assert.equal(foundAlias('office_lamp'), 'My office lamp');
    assert.equal(foundAlias('kitchen-lights'), 'Kitchen lights');
  });

  it('accepts a partial name that fits one device', () => {
    assert.equal(foundAlias('office'), 'My office lamp');
  });

  it('matches whole words only', () => {
    assert.equal(foundAlias('it'), null);
    assert.equal(foundAlias('off'), null);
  });

  it('treats singular and plural as the same word', () => {
    assert.equal(foundAlias('kitchen light'), 'Kitchen lights');
  });

  it('prefers an exact match over a longer name containing it', () => {
    assert.equal(foundAlias('long lamp'), 'Long Lamp');
  });

  it('refuses to guess when a name fits several devices', () => {
    const match = find('lamp');
    assert.ok('error' in match);
    assert.match(match.error, /"My office lamp"/);
    assert.match(match.error, /"Media long lamp"/);
  });

  it('finds a device by a nickname', () => {
    db.prepare("UPDATE devices SET nicknames = ? WHERE alias = 'Long Lamp'")
      .run(JSON.stringify(['Reading light', 'tall lamp']));

    assert.equal(foundAlias('reading light'), 'Long Lamp');
    assert.equal(foundAlias('the tall lamp'), 'Long Lamp');
    assert.equal(foundAlias('reading'), 'Long Lamp');
  });

  it('finds a device by a Vietnamese nickname', () => {
    db.prepare("UPDATE devices SET nicknames = ? WHERE alias = 'Long Lamp'")
      .run(JSON.stringify(['đèn phòng khách', 'cửa ga-ra']));
    assert.equal(foundAlias('đèn phòng khách'), 'Long Lamp');
    assert.equal(foundAlias('cửa ga-ra'), 'Long Lamp');
    db.prepare("UPDATE devices SET nicknames = NULL WHERE alias = 'Long Lamp'").run();
  });

  it('refuses to guess when a nickname is another device\'s name', () => {
    db.prepare("UPDATE devices SET nicknames = ? WHERE alias = 'Main Valve'")
      .run(JSON.stringify(['Kitchen lights']));

    const match = find('kitchen lights');
    db.prepare("UPDATE devices SET nicknames = NULL WHERE alias = 'Main Valve'").run();

    assert.ok('error' in match);
    assert.deepEqual(match.candidates, ['"Main Valve"', '"Kitchen lights"']);
  });

  it('ignores a damaged nickname value', () => {
    db.prepare("UPDATE devices SET nicknames = 'not json' WHERE alias = 'Kitchen lights'").run();

    const alias = foundAlias('kitchen lights');
    db.prepare("UPDATE devices SET nicknames = NULL WHERE alias = 'Kitchen lights'").run();

    assert.equal(alias, 'Kitchen lights');
  });

  it('reports an unknown name', () => {
    const match = find('garage door');
    assert.ok('error' in match);
    assert.match(match.error, /not found/);
  });

  it('finds the home’s name inside a longer one: a word misheard after it, or words around it', async () => {
    const { knownNameWithin: within } = await import('./find-device');
    // From the voice speaker, 2026-12-06: MỞ ĐÈN BẾP SẦU RIÊNG.
    assert.equal(within('đèn bếp sầu riêng'), 'đèn bếp');
    assert.equal(within('the bedroom lamp please now'), 'bedroom lamp');
    // Two things named, the whole name already one, or no name in it: nothing.
    assert.equal(within('đèn bếp and bedroom lamp'), null);
    assert.equal(within('bedroom lamp and the kitchen'), null);
    // Words of a device's name left over: more was meant than the room (Kitchen ceiling lights).
    assert.equal(within('ceiling lights in the kitchen please'), null);
    // When, whether or how long: never left out.
    assert.equal(within('bedroom lamp every day at sunset'), null);
    assert.equal(within('bedroom lamp if it is dark'), null);
    assert.equal(within('đèn bếp lúc 7 giờ'), null);
    assert.equal(within('đèn bếp sáng mai'), null);
    // More than a word or two misheard: not a guess.
    assert.equal(within('đèn bếp sầu riêng mùa hè ngon'), null);
    // From the replay of real commands, 2026-12-06: a room alone is never the guess, nor two verbs.
    assert.equal(within('the kitchen like this'), null);
    assert.equal(within('kitchen line'), null);
    assert.equal(within('turn on bedroom lamp'), null);
    assert.equal(within('đèn bếp và phòng ngủ'), null);
    assert.equal(within('bedroom lamp'), null);
    assert.equal(within('sầu riêng'), null);
    assert.equal(within('lights'), null);
  });

  it('rejects an empty name instead of matching everything', () => {
    assert.ok('error' in find('   '));
    assert.ok('error' in find('my '));
  });
});

