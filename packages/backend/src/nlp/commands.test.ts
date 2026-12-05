/**
 * Runs chat commands against a real SQLite DB with a stubbed driver.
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

const TMP_BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-commands-test-'));

let db: Database.Database;
let commands: typeof import('./commands');
let findDeviceGroup: typeof import('./find-device').findDeviceGroup;

const calls: { ip: string; state: boolean }[] = [];
let failing = false;

describe('chat commands', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP_BASE, 'db.sqlite');
    const { getDb } = await import('../db');
    const { getDriver } = await import('../drivers/registry');
    commands = await import('./commands');
    ({ findDeviceGroup } = await import('./find-device'));
    db = getDb();

    getDriver('kasa').setPower = async (ip: string, state: boolean) => {
      if (failing) throw new Error('unreachable');
      calls.push({ ip, state });
    };

    const add = db.prepare('INSERT INTO devices (alias, ip) VALUES (?, ?)');
    ['My office lamp', 'Long Lamp', 'Media long lamp', 'Main Valve', 'Kitchen lights']
      .forEach((alias, i) => add.run(alias, `10.0.0.${i + 1}`));
  });

  after(() => {
    db.close();
    fs.rmSync(TMP_BASE, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.prepare('UPDATE devices SET override_state = NULL, override_until = NULL, timer_off_at = NULL').run();
    calls.length = 0;
    failing = false;
  });

  describe('off for a while', () => {
    it('turns it off and keeps it off, so motion and schedules leave it alone', async () => {
      const result = await commands.runPowerCommand('turn off my office lamp for 30 minutes');
      assert.deepEqual(calls, [{ ip: '10.0.0.1', state: false }]);
      assert.match(result!.response, /^Turned off My office lamp for 30 minutes\. Motion and schedules won't turn it on before \d{1,2}:\d\d [AP]M\.$/);
      const row = db.prepare("SELECT override_state, (julianday(override_until) - julianday('now')) * 1440 AS left, timer_off_at FROM devices WHERE alias = 'My office lamp'").get() as { override_state: number; left: number; timer_off_at: string | null };
      assert.equal(row.override_state, 0);
      assert.ok(row.left > 29 && row.left <= 30, String(row.left));
      assert.equal(row.timer_off_at, null, 'nothing turns it on or off when the time is up');
    });

    it('turning it off again keeps it kept off; turning it on ends that, so motion looks after it again', async () => {
      await commands.runPowerCommand('turn off my office lamp for 30 minutes');
      const held = () => (db.prepare("SELECT override_state FROM devices WHERE alias = 'My office lamp'").get() as { override_state: number | null }).override_state;
      await commands.runPowerCommand('turn off my office lamp');
      assert.equal(held(), 0, 'still kept off');
      await commands.runPowerCommand('turn on my office lamp');
      assert.equal(held(), null, 'on: no longer kept off');
      assert.deepEqual(calls.slice(-1), [{ ip: '10.0.0.1', state: true }]);
    });

  });

  describe('parsePowerCommand', () => {
    const parses: [string, { name: string; state: boolean; minutes?: number }][] = [
      ['turn on my office lamp',                { name: 'my office lamp', state: true }],
      ['Turn off the kitchen lights.',          { name: 'the kitchen lights', state: false }],
      ['switch the long lamp on',               { name: 'the long lamp', state: true }],
      ['please turn off office lamp',           { name: 'office lamp', state: false }],
      ['Could you turn on the lamp please?',    { name: 'the lamp', state: true }],
      ['hey homehub, turn on the lamp',         { name: 'the lamp', state: true }],
      ['turn on my office lamp for an hour',    { name: 'my office lamp', state: true, minutes: 60 }],
      ['turn on my office lamp and leave it on for an hour', { name: 'my office lamp', state: true, minutes: 60 }],
      ['turn on the lamp and keep it on for 45 minutes',     { name: 'the lamp', state: true, minutes: 45 }],
      ['turn the lamp on for 90 min',           { name: 'the lamp', state: true, minutes: 90 }],
      ['keep the lamp on for two hours',        { name: 'the lamp', state: true, minutes: 120 }],
      ['leave the lamp on for half an hour',    { name: 'the lamp', state: true, minutes: 30 }],
      ['turn of office lights',                 { name: 'office lights', state: false }],
      ['switch the lamp of',                    { name: 'the lamp', state: false }],
      ['turn office lights off',                { name: 'office lights', state: false }],
      // The voice bridge sends Vietnamese nicknames as they're written.
      ['turn on đèn bếp for 10 minutes',        { name: 'đèn bếp', state: true, minutes: 10 }],
      ['turn off cửa ga-ra',                    { name: 'cửa ga-ra', state: false }],
      // The name, then on or off, as people type it.
      ['porch light on for 10 minutes',         { name: 'porch light', state: true, minutes: 10 }],
      ['the kitchen lights off',                { name: 'the kitchen lights', state: false }],
      ['office lamp on',                        { name: 'office lamp', state: true }],
    ];

    for (const [text, expected] of parses) {
      it(`reads "${text}"`, () => {
        assert.deepEqual(commands.parsePowerCommand(text), expected);
      });
    }

    const passedToModel = [
      'what is on right now?',
      'is my office lamp on',
      'turn on the lamp at 7pm',
      'turn on the lamp for a while',
      'turn on the lamp for 3 days',
      'keep the lamp on',
      'turn on',
      'is the porch light on',
      'are the kitchen lights on?',
      'which lights are on',
      'porch light off for an hour',
    ];

    for (const text of passedToModel) {
      it(`leaves "${text}" for the model`, async () => {
        const parsed = commands.parsePowerCommand(text);
        if (parsed) {
          assert.equal(await commands.runPowerCommand(text), null);
        }
      });
    }
  });

  describe('parseDuration', () => {
    const durations: [string, number | null][] = [
      ['an hour', 60],
      ['1 hour', 60],
      ['1h', 60],
      ['2 hrs', 120],
      ['half an hour', 30],
      ['an hour and a half', 90],
      ['one and a half hours', 90],
      ['1.5 hours', 90],
      ['2 hours and 30 minutes', 150],
      ['forty five minutes', 45],
      ['10 mins', 10],
      ['30m', 30],
      ['a while', null],
      ['ten seconds', null],
    ];

    for (const [text, minutes] of durations) {
      it(`reads "${text}"`, () => {
        assert.equal(commands.parseDuration(text), minutes);
      });
    }
  });

  it('formats durations for replies', () => {
    assert.equal(commands.formatDuration(1), '1 minute');
    assert.equal(commands.formatDuration(45), '45 minutes');
    assert.equal(commands.formatDuration(60), '1 hour');
    assert.equal(commands.formatDuration(150), '2 hours 30 minutes');
  });

  describe('thermostats', () => {
    before(async () => {
      const { getDriver } = await import('../drivers/registry');
      getDriver('honeywell').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
      db.prepare("INSERT INTO devices (alias, ip, driver_type, driver_config, room) VALUES ('Hall Thermostat', 'honeywell:9', 'honeywell', '{\"kind\":\"thermostat\",\"deviceId\":9}', 'Hall')").run();
      db.prepare("INSERT INTO devices (alias, ip, room) VALUES ('Hall lamp', '10.0.0.51', 'Hall')").run();
    });
    after(() => { db.prepare("DELETE FROM devices WHERE alias IN ('Hall Thermostat', 'Hall lamp')").run(); });

    it('turning one off is asked first, and nothing is switched yet', async () => {
      const r = await commands.runPowerCommand('turn off the hall thermostat');
      assert.equal(r?.response, 'Should I turn off Hall Thermostat?');
      assert.deepEqual(r?.ask?.aliases, ['Hall Thermostat']);
      assert.deepEqual(calls, []);
    });

    it('turning one on needs no question', async () => {
      const r = await commands.runPowerCommand('turn on the hall thermostat');
      assert.equal(r?.ask, undefined);
      assert.deepEqual(calls, [{ ip: 'honeywell:9', state: true }]);
    });

    it('the room off turns the lamp off and leaves the thermostat on', async () => {
      const r = await commands.runPowerCommand('turn off the hall');
      assert.equal(r?.ask, undefined);
      assert.deepEqual(calls, [{ ip: '10.0.0.51', state: false }]);
      assert.match(r!.response, /I left Hall Thermostat on: say “turn off Hall Thermostat” to turn it off\./);
    });

    it('takes no timer: the room for 20 minutes leaves it as it is, and an ended timer never turns one off', async () => {
      // 2026-11-22 and 11-27: "kitchen lights for N minutes" caught Kitchen Thermostat, and the timer turned it off.
      const r = await commands.runPowerCommand('turn on the hall for 20 minutes');
      assert.deepEqual(calls, [{ ip: '10.0.0.51', state: true }]);
      assert.match(r!.response, /I left Hall Thermostat as it is: a thermostat doesn't take a timer\./);
      const timers = () => db.prepare("SELECT alias FROM devices WHERE timer_off_at IS NOT NULL ORDER BY alias").all().map((x) => (x as { alias: string }).alias);
      assert.deepEqual(timers(), ['Hall lamp']);
      calls.length = 0;
      const one = await commands.runPowerCommand('turn on the hall thermostat for 20 minutes');
      assert.match(one!.response, /doesn't take a timer/);
      assert.deepEqual(calls, []);
      // A timer already set on one (from before): when it ends, the thermostat stays on and the timer goes.
      db.prepare("UPDATE devices SET timer_off_at = datetime('now', '-1 minute') WHERE alias = 'Hall Thermostat'").run();
      const { sweepPowerTimers } = await import('../devices/power');
      await sweepPowerTimers();
      assert.ok(!(calls as { ip: string; state: boolean }[]).some((c) => c.ip === 'honeywell:9' && !c.state), 'not turned off');
      assert.ok(!timers().includes('Hall Thermostat'), 'its timer cleared');
    });

    it('is never one of the room\'s lights', async () => {
      // Voice PE, 2026-11-27: "Turn on the kitchen light" also turned on Kitchen Thermostat.
      const on = await commands.runPowerCommand('turn on the hall lights');
      assert.deepEqual(calls, [{ ip: '10.0.0.51', state: true }]);
      assert.doesNotMatch(on!.response, /Thermostat/);
      calls.length = 0;
      const off = await commands.runPowerCommand('turn off the hall light');
      assert.deepEqual(calls, [{ ip: '10.0.0.51', state: false }]);
      assert.doesNotMatch(off!.response, /Thermostat/);
    });
  });

  describe('garage doors', () => {
    before(async () => {
      const { getDriver } = await import('../drivers/registry');
      getDriver('meross').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
      db.prepare("INSERT INTO devices (alias, ip, driver_type, nicknames, room) VALUES ('Garage Left', '10.0.0.40', 'meross', '[\"Garage doors\"]', 'Garage')").run();
      db.prepare("INSERT INTO devices (alias, ip, room) VALUES ('Garage light', '10.0.0.41', 'Garage')").run();
    });
    after(() => { db.prepare("DELETE FROM devices WHERE alias IN ('Garage Left', 'Garage light')").run(); });

    it('closes the garage door without the model', async () => {
      // From the Pi, 2026-11-13: "Close garage door" went to the model, which picked a camera.
      const result = await commands.runPowerCommand('Close garage door');
      assert.equal(result?.response, 'Closing Garage Left.');
      assert.deepEqual(calls, [{ ip: '10.0.0.40', state: false }]);
    });

    it('closes it by its room, and nothing else in the room', async () => {
      const result = await commands.runPowerCommand('close the garage');
      assert.equal(result?.response, 'Closing Garage Left.');
      assert.deepEqual(calls, [{ ip: '10.0.0.40', state: false }]);
    });

    it('never opens it: that stays on the dashboard', async () => {
      assert.equal((await commands.runPowerCommand('open the garage door'))?.response, commands.DOOR_OPEN_REFUSED);
      assert.equal((await commands.runPowerCommand('open the garage'))?.response, commands.DOOR_OPEN_REFUSED);
      assert.match((await commands.runPowerCommand('turn on garage left'))!.response, /protected/);
      assert.deepEqual(calls, []);
    });

    it('reads shut as close', async () => {
      await commands.runPowerCommand('shut the garage door');
      assert.deepEqual(calls, [{ ip: '10.0.0.40', state: false }]);
    });

    it('leaves open or close of anything else to the model', async () => {
      assert.equal(await commands.runPowerCommand('close the kitchen lights'), null);
      assert.equal(await commands.runPowerCommand('open the garage light'), null);
      assert.deepEqual(calls, []);
    });
  });

  describe('runPowerCommand', () => {
    it('turns a device on with a timer and no model', async () => {
      const result = await commands.runPowerCommand('turn on my office lamp and leave it on for an hour');

      assert.equal(result?.response, 'Turned on My office lamp for 1 hour.');
      assert.deepEqual(calls, [{ ip: '10.0.0.1', state: true }]);
      const row = db.prepare("SELECT timer_off_at FROM devices WHERE alias = 'My office lamp'").get() as any;
      assert.ok(row.timer_off_at);
    });

    it('asks which device when a name is unclear, and switches nothing', async () => {
      const result = await commands.runPowerCommand('turn on the lamp');

      assert.match(result!.response, /Which one/);
      assert.match(result!.response, /My office lamp/);
      assert.match(result!.response, /Media long lamp/);
      assert.deepEqual(calls, []);
    });

    describe('scenes', () => {
      let sceneId: number;
      const addAction = (alias: string, state: number) => db.prepare(
        'INSERT INTO scene_actions (scene_id, device_id, state) SELECT ?, id, ? FROM devices WHERE alias = ?',
      ).run(sceneId, state, alias);

      beforeEach(() => {
        db.prepare('DELETE FROM scenes').run();
        sceneId = Number(db.prepare("INSERT INTO scenes (name) VALUES ('Goodnight')").run().lastInsertRowid);
        addAction('My office lamp', 0);
        addAction('Media long lamp', 1);
      });
      after(() => { db.prepare('DELETE FROM scenes').run(); });

      for (const text of [
        'run goodnight', 'goodnight', 'good night', 'Goodnight.', 'start the goodnight scene',
        'activate scene goodnight', 'turn on goodnight',
      ]) {
        it(`runs a scene from "${text}"`, async () => {
          const result = await commands.runPowerCommand(text);

          assert.equal(result?.response, 'Ran Goodnight.');
          assert.deepEqual(new Set(calls.map((call) => `${call.ip}=${call.state}`)),
            new Set(['10.0.0.1=false', '10.0.0.3=true']));
        });
      }

      it('needs the whole scene name', async () => {
        assert.equal(await commands.runPowerCommand('run good'), null);
        assert.deepEqual(calls, []);
      });

      it('does not turn "turn off" into running a scene', async () => {
        assert.equal(await commands.runPowerCommand('turn off goodnight'), null);
        assert.deepEqual(calls, []);
      });

      it('skips a protected device', async () => {
        addAction('Main Valve', 0);
        const result = await commands.runPowerCommand('run goodnight');

        assert.equal(calls.length, 2);
        assert.equal(result?.response, 'Ran part of Goodnight. Main Valve is protected, so I left it alone.');
      });

      it('reports a device it could not reach', async () => {
        failing = true;
        const result = await commands.runPowerCommand('run goodnight');
        assert.match(result!.response, /^Ran part of Goodnight\. I couldn't reach/);
      });

      it('says when a scene has no devices', async () => {
        db.prepare('DELETE FROM scene_actions').run();
        const result = await commands.runPowerCommand('run goodnight');
        assert.equal(result?.response, 'Goodnight has no devices in it.');
      });
    });

    describe('rooms', () => {
      beforeEach(() => {
        db.prepare("UPDATE devices SET room = 'Living room' WHERE alias IN ('My office lamp', 'Media long lamp', 'Main Valve')").run();
      });
      after(() => { db.prepare('UPDATE devices SET room = NULL').run(); });

      it('switches everything in a room except protected devices', async () => {
        const result = await commands.runPowerCommand('turn off the living room');

        assert.equal(calls.length, 2);
        assert.match(result!.response, /Main Valve is protected/);
      });

      it('lists room names for speech recognition', async () => {
        const { listDeviceNames } = await import('./find-device');
        assert.ok(listDeviceNames().includes('Living room'));
      });

      it('prefers a device with that exact name', async () => {
        db.prepare("UPDATE devices SET room = 'Kitchen lights' WHERE alias = 'Long Lamp'").run();
        await commands.runPowerCommand('turn off the kitchen lights');
        assert.deepEqual(calls, [{ ip: '10.0.0.5', state: false }]);
      });
    });

    describe("a room's lights", () => {
      beforeEach(() => {
        db.prepare("UPDATE devices SET room = 'Brenden''s room' WHERE alias IN ('My office lamp', 'Media long lamp', 'Main Valve')").run();
      });
      after(() => { db.prepare('UPDATE devices SET room = NULL').run(); });
      const switched = () => calls.map((c) => `${c.ip}=${c.state}`).sort();

      for (const text of ["turn on brenden's lights", "turn on Brenden's light", "turn on brenden's room lamps", 'turn on the brenden room lights']) {
        it(`switches the lamps in the room for "${text}"`, async () => {
          const result = await commands.runPowerCommand(text);
          assert.deepEqual(switched(), ['10.0.0.1=true', '10.0.0.3=true'], 'the valve, not a light, stays out');
          assert.match(result!.response, /^Turned on /);
        });
      }

      it('lets a name that fits one device win', async () => {
        db.prepare("UPDATE devices SET room = 'Office' WHERE alias IN ('My office lamp', 'Media long lamp')").run();
        await commands.runPowerCommand('turn off my office light');
        assert.deepEqual(switched(), ['10.0.0.1=false'], 'My office lamp only, not every lamp in the Office');
      });

      it('includes lights not named lamp or light, but not fans or protected devices', async () => {
        db.prepare("UPDATE devices SET room = 'Brenden''s room', alias = 'Ceiling' WHERE alias = 'Long Lamp'").run();
        db.prepare("UPDATE devices SET room = 'Brenden''s room', alias = 'Brenden fan' WHERE alias = 'Kitchen lights'").run();
        try {
          await commands.runPowerCommand("turn on brenden's lights");
          assert.deepEqual(switched(), ['10.0.0.1=true', '10.0.0.2=true', '10.0.0.3=true']);
        } finally {
          db.prepare("UPDATE devices SET alias = 'Long Lamp', room = NULL WHERE alias = 'Ceiling'").run();
          db.prepare("UPDATE devices SET alias = 'Kitchen lights', room = NULL WHERE alias = 'Brenden fan'").run();
        }
      });

      it('finds nothing when the room has only protected devices', async () => {
        db.prepare("UPDATE devices SET room = 'Garage' WHERE alias = 'Main Valve'").run();
        assert.equal(await commands.runPowerCommand('turn on the garage lights'), null);
        assert.deepEqual(calls, []);
      });

      for (const text of ['Turn on Master room light.', 'turn on the master bedroom lights', 'turn on the master lights']) {
        it(`finds a bedroom's lamps by how people say it: "${text}"`, async () => {
          db.prepare("UPDATE devices SET room = 'Master bedroom' WHERE alias IN ('My office lamp', 'Media long lamp')").run();
          await commands.runPowerCommand(text);
          assert.deepEqual(switched(), ['10.0.0.1=true', '10.0.0.3=true']);
        });
      }

      it('a pair named without left or right is both of them (from Chat: "Turn on Brenden\'s bedside lamp")', async () => {
        db.prepare("UPDATE devices SET alias = 'Brenden''s left bedside lamp' WHERE alias = 'My office lamp'").run();
        db.prepare("UPDATE devices SET alias = 'Brenden''s right bedside lamp' WHERE alias = 'Media long lamp'").run();
        try {
          for (const text of ["Turn on Brenden's bedside lamp", "turn on brenden's bedside lamps"]) {
            calls.length = 0;
            await commands.runPowerCommand(text);
            assert.deepEqual(switched(), ['10.0.0.1=true', '10.0.0.3=true'], text);
          }
          calls.length = 0;
          await commands.runPowerCommand("turn off brenden's left bedside lamp");
          assert.deepEqual(switched(), ['10.0.0.1=false'], 'one named, one switched');
        } finally {
          db.prepare("UPDATE devices SET alias = 'My office lamp' WHERE alias = 'Brenden''s left bedside lamp'").run();
          db.prepare("UPDATE devices SET alias = 'Media long lamp' WHERE alias = 'Brenden''s right bedside lamp'").run();
        }
      });

      it('a room said in Chinese is the room named in English (熄廚房)', async () => {
        db.prepare("UPDATE devices SET room = 'Kitchen' WHERE alias IN ('My office lamp', 'Media long lamp')").run();
        assert.deepEqual(findDeviceGroup('廚房').map((d) => d.alias).sort(), ['Media long lamp', 'My office lamp']);
        assert.deepEqual(findDeviceGroup('车库'), [], 'not the garage');
        db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Kitchen camera', '10.0.0.99', 'Kitchen', 'wyze')").run();
        try {
          assert.ok(!findDeviceGroup('廚房').some((d) => d.alias === 'Kitchen camera'), 'a camera stays as it is');
        } finally { db.prepare("DELETE FROM devices WHERE alias = 'Kitchen camera'").run(); }
      });

      it("doesn't take a room for a name without lights or lamps", async () => {
        assert.equal(await commands.runPowerCommand("turn on brenden's"), null);
        assert.deepEqual(calls, []);
      });
    });

    describe('devices sharing a nickname', () => {
      const setNicknames = (alias: string, nicknames: string[]) =>
        db.prepare('UPDATE devices SET nicknames = ? WHERE alias = ?').run(JSON.stringify(nicknames), alias);

      beforeEach(() => {
        setNicknames('My office lamp', ['upstairs lights']);
        setNicknames('Media long lamp', ['upstairs lights']);
      });
      after(() => {
        db.prepare("UPDATE devices SET nicknames = NULL WHERE alias IN ('My office lamp', 'Media long lamp', 'Main Valve')").run();
      });

      it('switches all of them', async () => {
        const result = await commands.runPowerCommand('turn off the upstairs lights');

        assert.equal(result?.actions.length, 2);
        assert.match(result!.response, /^Turned off .+ and .+\.$/);
        assert.equal(calls.length, 2);
        assert.ok(calls.every((call) => call.state === false));
      });

      it('accepts the singular form of the nickname', async () => {
        await commands.runPowerCommand('turn on upstairs light');
        assert.equal(calls.length, 2);
      });

      it('applies a timer to each device', async () => {
        const result = await commands.runPowerCommand('turn on the upstairs lights for an hour');
        assert.match(result!.response, /for 1 hour\.$/);
        const rows = db.prepare("SELECT timer_off_at FROM devices WHERE nicknames LIKE '%upstairs%'").all() as any[];
        assert.ok(rows.every((row) => row.timer_off_at));
      });

      it('still asks when only part of the nickname is given', async () => {
        const result = await commands.runPowerCommand('turn on the lamp');
        assert.match(result!.response, /Which one/);
        assert.deepEqual(calls, []);
      });

      it('never switches a protected device in the group', async () => {
        setNicknames('Main Valve', ['upstairs lights']);
        const result = await commands.runPowerCommand('turn off the upstairs lights');

        assert.equal(calls.length, 2);
        assert.match(result!.response, /Main Valve is protected/);
        setNicknames('Main Valve', []);
      });

      it('reports the device it could not reach', async () => {
        failing = true;
        const result = await commands.runPowerCommand('turn off the upstairs lights');
        assert.match(result!.response, /I couldn't reach/);
      });

      it('asks rather than grouping when the name is also a real device name', async () => {
        setNicknames('Media long lamp', ['my office lamp']);
        setNicknames('Long Lamp', ['my office lamp']);
        const result = await commands.runPowerCommand('turn off my office lamp');

        assert.match(result!.response, /Which one/);
        assert.deepEqual(calls, []);
        setNicknames('Long Lamp', []);
      });

      it('does not treat a single nickname as a group', async () => {
        setNicknames('Media long lamp', []);
        const result = await commands.runPowerCommand('turn off upstairs lights');
        assert.equal(result?.response, 'Turned off My office lamp.');
      });
    });

    it('leaves an unknown name for the model', async () => {
      assert.equal(await commands.runPowerCommand('turn off the garage door'), null);
      assert.deepEqual(calls, []);
    });

    it('does not read "it" as a device', async () => {
      assert.equal(await commands.runPowerCommand('turn it off'), null);
      assert.deepEqual(calls, []);
    });

    it('never switches the water valve', async () => {
      for (const text of ['turn off main valve', 'turn on the valve for an hour', 'turn off main']) {
        const result = await commands.runPowerCommand(text);
        assert.match(result!.response, /won't switch it/);
      }
      assert.deepEqual(calls, []);
    });

    it('reports an unreachable device and stores no timer', async () => {
      failing = true;

      const result = await commands.runPowerCommand('turn on the kitchen lights for 10 minutes');

      assert.equal(result?.response, "I couldn't reach Kitchen lights.");
      const row = db.prepare("SELECT timer_off_at FROM devices WHERE alias = 'Kitchen lights'").get() as any;
      assert.equal(row.timer_off_at, null);
    });
  });
});
