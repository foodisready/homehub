/**
 * Daily check-ins, against a temp SQLite DB, in New York time so the clock change is real:
 * what counts as a sign someone is there, when the family is told, and when they aren't.
 */
process.env.TZ = 'America/New_York';

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-checkin-test-'));

let db: Database.Database;
let c: typeof import('./checkin');
const told: { title: string; body: string }[] = [];

const at = (d: number, h: number, min = 0, m = 10) => new Date(2026, m, d, h, min).getTime();   // November 2026
const iso = (t: number) => new Date(t).toISOString();
const sql = (t: number) => iso(t).slice(0, 19).replace('T', ' ');
const event = (deviceId: number, source: string, t: number, extra: { via?: string; user?: string; detail?: string; state?: 0 | 1 } = {}) =>
  db.prepare("INSERT INTO device_events (device_id, device_alias, kind, state, source, detail, via, user_name, at) VALUES (?, ?, 'power', ?, ?, ?, ?, ?, ?)")
    .run(deviceId, deviceId === 1 ? 'Kitchen light' : 'Bedside lamp', extra.state ?? 1, source, extra.detail ?? null, extra.via ?? null, extra.user ?? null, iso(t));
const running = (from: number, to: number) => db.prepare('INSERT INTO homehub_uptime (started_at, last_seen) VALUES (?, ?)').run(iso(from), iso(to));
const base = { from: '05:00', by: '10:00', devices: null, motion: null, appUsers: null, voice: true, water: true };

describe('daily check-in', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    c = await import('./checkin');
    c.setTellForTests(async (title, body) => { told.push({ title, body }); });
    db.prepare("INSERT INTO devices (id, alias, ip, driver_type) VALUES (1, 'Kitchen light', '192.0.2.1', 'kasa'), (2, 'Bedside lamp', '192.0.2.2', 'kasa')").run();
    db.prepare("INSERT INTO motion_rules (id, name, token, device_id, off_after_minutes, ring_camera_id) VALUES (1, 'Hallway', 't1', 1, 5, NULL), (2, 'Front door', 't2', 1, 5, 7)").run();
    db.prepare("INSERT INTO sensors (id, sensor_id, type, alias) VALUES (1, 'flow-1', 'flow', 'Water')").run();
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => {
    db.exec('DELETE FROM device_events; DELETE FROM voice_commands; DELETE FROM flow_events; DELETE FROM motion_seen; DELETE FROM homehub_uptime; DELETE FROM checkins;');
    told.length = 0;
  });

  describe('signs someone is there', () => {
    const signs = (s = {}) => c.signsBetween({ ...base, ...s }, at(16, 5), at(16, 10)).map((x) => x.what);

    it('counts a wall switch, a voice or chat command, but not schedules, timers or HomeHub', () => {
      event(1, 'schedule', at(16, 6));
      event(1, 'timer', at(16, 6, 5));
      event(1, 'homehub', at(16, 6, 10));
      assert.deepEqual(signs(), []);
      event(2, 'outside', at(16, 7));
      event(1, 'voice', at(16, 7, 30), { state: 0 });
      assert.deepEqual(signs(), ['Bedside lamp turned on at the switch', 'Kitchen light turned off by voice']);
    });

    it('counts a scene a person started, not one a schedule ran', () => {
      event(1, 'scene', at(16, 6), { via: 'schedule', detail: 'Morning' });
      event(2, 'scene', at(16, 7), { via: 'voice', detail: 'Good morning' });
      assert.deepEqual(signs(), ['Bedside lamp turned on by the scene Good morning']);
    });

    it('counts app use only by the people chosen', () => {
      event(1, 'app', at(16, 6), { user: 'daughter' });
      event(2, 'app', at(16, 7), { user: 'mom' });
      assert.equal(signs().length, 2);
      assert.deepEqual(signs({ appUsers: ['mom'] }), ['Bedside lamp turned on in the app by mom']);
      // A scene run from the app is someone in the app too.
      event(1, 'scene', at(16, 8), { via: 'app', user: 'daughter', detail: 'Lights' });
      assert.deepEqual(signs({ appUsers: ['mom'] }), ['Bedside lamp turned on in the app by mom']);
    });

    it('counts only the devices chosen', () => {
      event(1, 'outside', at(16, 6));
      event(2, 'outside', at(16, 7));
      assert.deepEqual(signs({ devices: [2] }), ['Bedside lamp turned on at the switch']);
    });

    it('counts a voice command understood, not a miss: a TV wakes the speaker too', () => {
      db.prepare('INSERT INTO voice_commands (text, understood, created_at) VALUES (?, 0, ?), (?, 1, ?)')
        .run('I heard words', sql(at(16, 6)), '開廚房燈', sql(at(16, 8)));
      assert.deepEqual(signs(), ['a voice command: “開廚房燈”']);
      assert.deepEqual(signs({ voice: false }), []);
    });

    it('counts water starting to run', () => {
      db.prepare("INSERT INTO flow_events (sensor_id, start_time, status) VALUES (1, ?, 'closed')").run(sql(at(16, 6, 40)));
      db.prepare("INSERT INTO flow_events (sensor_id, start_time, status) VALUES (1, ?, 'closed')").run(sql(at(16, 4, 0)));   // before the window
      assert.deepEqual(signs(), ['water used']);
      assert.deepEqual(signs({ water: false }), []);
    });

    it('counts motion, but not from a Ring camera unless chosen', () => {
      db.prepare('INSERT INTO motion_seen (rule_id, at) VALUES (2, ?), (1, ?)').run(iso(at(16, 6)), iso(at(16, 9)));
      assert.deepEqual(signs(), ['motion: Hallway']);
      assert.deepEqual(signs({ motion: [2] }), ['motion: Front door']);
      // A light that motion turned on is motion too.
      event(1, 'motion', at(16, 7), { detail: 'Hallway' });
      event(1, 'motion', at(16, 7, 30), { detail: 'Front door' });
      assert.deepEqual(signs(), ['Kitchen light turned on by motion', 'motion: Hallway']);
    });

    it('lists signs earliest first, whatever kind', () => {
      db.prepare("INSERT INTO flow_events (sensor_id, start_time, status) VALUES (1, ?, 'closed')").run(sql(at(16, 9)));
      event(2, 'outside', at(16, 6));
      assert.deepEqual(signs(), ['Bedside lamp turned on at the switch', 'water used']);
    });
  });

  describe('checking', () => {
    const make = (s: Record<string, unknown> = {}) => {
      const made = c.saveCheckin({ name: 'Mom', ...base, ...s });
      // Saved "now" (after 10:00 in real time, maybe): start fresh for the day being tested.
      db.prepare('UPDATE checkins SET last_day = NULL, last_result = NULL WHERE id = ?').run(made.id);
      return c.getCheckin(made.id)!;
    };

    it('waits until the check time, then is happy with any sign', async () => {
      const ci = make();
      running(at(16, 0), at(16, 12));
      event(2, 'outside', at(16, 7, 12));
      assert.equal(await c.checkOne(ci, at(16, 9, 59)), 'waiting');
      assert.equal(await c.checkOne(ci, at(16, 10)), 'ok');
      const saved = c.getCheckin(ci.id)!;
      assert.equal(saved.lastResult, 'ok');
      assert.equal(saved.lastSign, 'Bedside lamp turned on at the switch');
      assert.equal(await c.checkOne(saved, at(16, 10, 1)), 'skipped');
      assert.equal(told.length, 0);
    });

    it('tells the family when nothing happened, then again at the first sign', async () => {
      const ci = make();
      running(at(16, 0), at(16, 23));
      assert.equal(await c.checkOne(ci, at(16, 10, 0)), 'alerted');
      assert.equal(told.length, 1);
      assert.equal(told[0].title, 'No sign of Mom this morning');
      assert.match(told[0].body, /since 5:00\sAM: no lights or plugs switched, no voice commands, no water used, no motion\./);
      assert.doesNotMatch(told[0].body, /HomeHub was off/);
      let saved = c.getCheckin(ci.id)!;
      assert.equal(await c.checkOne(saved, at(16, 10, 30)), 'waiting');
      event(1, 'outside', at(16, 10, 42));
      assert.equal(await c.checkOne(saved, at(16, 10, 43)), 'all-clear');
      assert.equal(told.length, 2);
      assert.match(told[1].body, /^Activity at home at 10:42\sAM: Kitchen light turned on at the switch\.$/);
      saved = c.getCheckin(ci.id)!;
      assert.equal(await c.checkOne(saved, at(16, 11)), 'skipped');
      assert.equal(told.length, 2);
    });

    it('says when HomeHub was off for part of the morning', async () => {
      const ci = make();
      // Before HomeHub first kept track, it counts as running: so it kept track the day before.
      running(at(15, 0), at(15, 23));
      running(at(16, 8), at(16, 12));
      assert.equal(await c.checkOne(ci, at(16, 10)), 'alerted');
      assert.match(told[0].body, /HomeHub was off for part of that time/);
    });

    it('checks late after HomeHub was off at the time, counting signs up to now', async () => {
      const ci = make();
      running(at(16, 0), at(16, 8));
      running(at(16, 11), at(16, 12));
      event(1, 'outside', at(16, 10, 30));
      assert.equal(await c.checkOne(ci, at(16, 11, 5)), 'ok');
      assert.equal(told.length, 0);
    });

    it("doesn't alert hours late: it notes the check was missed", async () => {
      const ci = make();
      assert.equal(await c.checkOne(ci, at(16, 13, 30)), 'missed');
      assert.equal(told.length, 0);
    });

    it('skips days not chosen, paused days and a turned-off check-in', async () => {
      // 2026-11-15 is a Sunday.
      const weekdays = make({ days: [1, 2, 3, 4, 5] });
      assert.equal(await c.checkOne(weekdays, at(15, 10)), 'skipped');
      const paused = make({ pausedUntil: '2026-11-20' });
      assert.equal(await c.checkOne(paused, at(16, 10)), 'skipped');
      assert.equal(await c.checkOne(paused, at(21, 10)), 'alerted');
      const off = make({ enabled: false });
      assert.equal(await c.checkOne(off, at(16, 10)), 'skipped');
    });

    it('checks the right hours on the days the clocks change', async () => {
      // 2027-03-14: clocks go forward at 2:00. 2026-11-01: back at 2:00.
      assert.equal(new Date(c.localTime('2027-03-14', '10:00')).getHours(), 10);
      assert.equal(c.localTime('2027-03-14', '10:00') - c.localTime('2027-03-14', '01:00'), 8 * 3600_000);
      assert.equal(c.localTime('2026-11-01', '10:00') - c.localTime('2026-11-01', '01:00'), 10 * 3600_000);
      const ci = make({ from: '01:00' });
      const spring = (h: number) => new Date(2027, 2, 14, h).getTime();
      running(spring(0), spring(12));
      event(1, 'outside', spring(4));
      assert.equal(await c.checkOne(ci, spring(10)), 'ok');
    });

    it('starts tomorrow when made after the check time, and rechecks today when the time moves', () => {
      const late = c.saveCheckin({ name: 'Dad', ...base, by: '00:01', from: '00:00' });
      assert.equal(late.lastDay, c.dayKey(new Date()));
      const edited = c.saveCheckin({ by: '23:59' }, late.id);
      assert.equal(edited.lastDay, null);
    });

    it('rejects a check time before it starts looking, and bad times', () => {
      assert.throws(() => c.saveCheckin({ name: 'Mom', from: '11:00', by: '10:00' }), /after the time it starts/);
      assert.throws(() => c.saveCheckin({ name: 'Mom', by: '25:00' }), /HH:MM/);
      assert.throws(() => c.saveCheckin({ name: '' }), /name is required/);
      assert.throws(() => c.saveCheckin({ name: 'Mom', devices: ['x'] }), /list of ids/);
    });
  });

  describe('the last two weeks', () => {
    describe('asking at home first', () => {
      let r: typeof import('./reminders');
      const voice = (on: boolean, languages = ['en', 'yue']) => db.prepare("INSERT INTO settings (key, value) VALUES ('voice_settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify({ enabled: on, languages }));
      const asked = () => r.pendingAnnouncements().filter((a) => a.askKind === 'checkin');
      const sayIt = (said: string[] = ['Living room']) => { for (const a of asked()) r.announcementDone(a.id, { said }); };
      const make = (s: Record<string, unknown> = {}) => {
        const made = c.saveCheckin({ name: 'Mom', ...base, ...s });
        db.prepare('UPDATE checkins SET last_day = NULL, last_result = NULL WHERE id = ?').run(made.id);
        return c.getCheckin(made.id)!;
      };
      const askIt = () => make({ name: '亞娘', askFirst: true });

      before(async () => { r = await import('./reminders'); });
      beforeEach(() => { voice(true); r.clearQueueForTests(); db.exec('DELETE FROM checkin_asks'); });

      it('asks in Cantonese at the check time instead of telling the family, and "冇事" means all is well', async () => {
        const ci = askIt();
        running(at(16, 0), at(16, 12));
        assert.equal(await c.checkOne(ci, at(16, 10)), 'asking');
        assert.equal(told.length, 0);
        assert.deepEqual(asked().map((a) => [a.text, a.lang]), [['亞娘，你冇事吖嘛？冇事就講「冇事」。', 'yue']]);
        const open = c.openCheckinAsks();
        assert.equal(open.length, 1);
        assert.deepEqual([open[0].lang, open[0].kind], ['yue', 'checkin']);
        assert.equal(asked()[0].ask, open[0].id, 'the speaker listens for the answer to this question');
        sayIt();
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 1)), 'asking');

        assert.equal(c.answerCheckinAsk(open[0].id, 'yes', at(16, 10, 2)), true);
        assert.equal(c.answerCheckinAsk(open[0].id, 'yes', at(16, 10, 2)), false, 'answered already');
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 2)), 'ok');
        const saved = c.getCheckin(ci.id)!;
        assert.equal(saved.lastSign, "said they're OK when asked at home");
        assert.equal(saved.lastAsk?.answer, 'yes');
        assert.deepEqual(c.openCheckinAsks(), []);
        assert.equal(told.length, 0);
      });

      it('"I\'m not OK" tells the family at once, urgently', async () => {
        const ci = askIt();
        running(at(16, 0), at(16, 12));
        await c.checkOne(ci, at(16, 10));
        sayIt();
        c.answerCheckinAsk(c.openCheckinAsks()[0].id, 'no', at(16, 10, 1));
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 1)), 'alerted');
        assert.equal(told[0].title, "亞娘 said they're not OK");
        assert.match(told[0].body, /When HomeHub asked at home at 10:00\sAM, 亞娘 said they're not OK\./);
      });

      it('asks once more after 5 minutes, then tells the family nobody answered', async () => {
        const ci = askIt();
        running(at(16, 0), at(16, 12));
        await c.checkOne(ci, at(16, 10));
        sayIt();
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 4)), 'asking');
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 5)), 'asking');
        assert.equal(asked().length, 1, 'asked again');
        sayIt();
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 9)), 'asking');
        assert.equal(told.length, 0);
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 10)), 'alerted');
        assert.equal(told[0].title, 'No sign of 亞娘 this morning');
        assert.match(told[0].body, /HomeHub asked at home at 10:00\sAM and 10:05\sAM and nobody answered\./);
        assert.deepEqual(c.openCheckinAsks(), [], 'a "冇事" now is too late to stop the alert; activity still sends the all-clear');
        event(1, 'outside', at(16, 10, 20));
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 21)), 'all-clear');
      });

      it('any other sign while it asks counts: the kettle, a lamp', async () => {
        const ci = askIt();
        running(at(16, 0), at(16, 12));
        await c.checkOne(ci, at(16, 10));
        sayIt();
        db.prepare('INSERT INTO flow_events (sensor_id, start_time, end_time) VALUES (1, ?, ?)').run(sql(at(16, 10, 2)), sql(at(16, 10, 3)));
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 3)), 'ok');
        assert.equal(c.getCheckin(ci.id)!.lastSign, 'water used');
        assert.equal(told.length, 0);
      });

      it('tells the family at once when no speaker could ask, or voice is off', async () => {
        const ci = askIt();
        running(at(16, 0), at(16, 12));
        await c.checkOne(ci, at(16, 10));
        sayIt([]);
        assert.equal(await c.checkOne(c.getCheckin(ci.id)!, at(16, 10, 1)), 'alerted');
        assert.match(told[0].body, /HomeHub tried to ask at home first, but no speaker could say it\./);

        told.length = 0;
        const other = make({ name: 'Grandpa', askFirst: true });
        voice(false);
        assert.equal(await c.checkOne(other, at(16, 10)), 'alerted');
        assert.match(told[0].body, /HomeHub couldn't ask at home: voice control, or the language to ask in, is off\./);
      });

      it('asks in the language chosen, and needs it on in Voice control', () => {
        assert.equal(c.askText('Mom', 'en'), 'Mom, are you OK? If you\'re fine, say "I\'m OK".');
        assert.equal(c.askLanguage('亞娘', 'auto'), 'yue');
        assert.equal(c.askLanguage('Bà Nội', 'auto'), null, 'Vietnamese is off');
        assert.equal(c.askLanguage('Mom', 'yue'), 'yue');
        assert.throws(() => c.saveCheckin({ name: 'Bà', ...base, askFirst: true, askLang: 'vi' }), /turn on voice control and the language/);
        assert.throws(() => c.saveCheckin({ name: 'Bà', ...base, askLang: 'fr' }), /askLang must be one of/);
        voice(false);
        assert.throws(() => c.saveCheckin({ name: '亞娘', ...base, askFirst: true }), /turn on voice control/);
        assert.equal(c.saveCheckin({ name: '亞娘', ...base, askFirst: false }).askFirst, false, 'off needs nothing');
      });
    });

    it('shows the first sign each day, which days would alert, and mornings HomeHub was off', () => {
      const now = new Date(2026, 10, 15, 12);
      // Nov 1 to 14. HomeHub ran every day but Nov 3.
      for (let d = 1; d <= 14; d++) if (d !== 3) running(at(d, 0), at(d, 23, 59));
      for (let d = 1; d <= 14; d++) if (d !== 7 && d !== 3) event(2, 'outside', at(d, 6 + (d % 3)));
      event(2, 'outside', at(7, 10, 37));   // after the check time
      const days = c.preview(base, [0, 1, 2, 3, 4, 5, 6], 14, now);
      assert.equal(days.length, 14);
      assert.equal(days[0].day, '2026-11-01');
      assert.equal(days[13].day, '2026-11-14');
      assert.deepEqual(days.filter((d) => d.alert).map((d) => d.day), ['2026-11-07']);
      assert.deepEqual(days.filter((d) => d.homehubOff).map((d) => d.day), ['2026-11-03']);
      assert.equal(days[1].first?.what, 'Bedside lamp turned on at the switch');
      // A later check time wouldn't have alerted.
      assert.deepEqual(c.preview({ ...base, by: '11:00' }, undefined, 14, now).filter((d) => d.alert), []);
    });
  });

  describe('quiet spells', () => {
    let r: typeof import('./reminders');
    const voice = (on: boolean, languages = ['en', 'yue']) => db.prepare("INSERT INTO settings (key, value) VALUES ('voice_settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify({ enabled: on, languages }));
    const asked = () => r.pendingAnnouncements().filter((a) => a.askKind === 'checkin');
    const sayIt = (said: string[] = ['Living room']) => { for (const a of asked()) r.announcementDone(a.id, { said }); };
    /** A check-in with a 4-hour quiet spell, its morning already checked: a lamp at 7:00. */
    const morningDone = async (s: Record<string, unknown> = {}) => {
      const made = c.saveCheckin({ name: 'Mom', ...base, quietHours: 4, ...s });
      db.prepare('UPDATE checkins SET last_day = NULL, last_result = NULL WHERE id = ?').run(made.id);
      event(2, 'outside', at(16, 7));
      assert.equal(await c.checkOne(c.getCheckin(made.id)!, at(16, 10)), 'ok');
      return made.id;
    };
    const quiet = (id: number, t: number) => c.quietCheck(c.getCheckin(id)!, t);

    before(async () => { r = await import('./reminders'); });
    beforeEach(() => { voice(true); r.clearQueueForTests(); db.exec('DELETE FROM checkin_asks'); running(at(16, 0), at(16, 23, 59)); });

    it('is off by default, 08:00 to 21:00, and takes 3, 4 or 6 hours within its times', () => {
      const made = c.saveCheckin({ name: 'Mom', ...base });
      assert.deepEqual([made.quietHours, made.quietFrom, made.quietTo, made.quietState], [null, '08:00', '21:00', null]);
      const on = c.saveCheckin({ quietHours: 6, quietFrom: '09:00', quietTo: '20:00' }, made.id);
      assert.deepEqual([on.quietHours, on.quietFrom, on.quietTo], [6, '09:00', '20:00']);
      assert.equal(c.saveCheckin({ name: 'Mom' }, made.id).quietHours, 6, 'kept when not sent');
      assert.equal(c.saveCheckin({ quietHours: null }, made.id).quietHours, null);
      assert.throws(() => c.saveCheckin({ quietHours: 5 }, made.id), /quietHours must be 3, 4, 6/);
      assert.throws(() => c.saveCheckin({ quietHours: 4, quietFrom: '21:00', quietTo: '08:00' }, made.id), /must end after it starts/);
      assert.throws(() => c.saveCheckin({ quietHours: 6, quietFrom: '18:00', quietTo: '21:00' }, made.id), /at least 6 hours apart/);
      assert.throws(() => c.saveCheckin({ quietTo: '25:00' }, made.id), /HH:MM/);
    });

    it('tells the family after 4 quiet hours, once, then at the first sign; the next spell counts from it', async () => {
      const id = await morningDone();
      assert.equal(await quiet(id, at(16, 11, 59)), 'waiting');
      assert.equal(await quiet(id, at(16, 12)), 'alerted');
      assert.equal(told.length, 1);
      assert.match(told[0].title, /^No sign of Mom since 8:00\sAM$/);
      assert.match(told[0].body, /^Nothing at home since 8:00\sAM: no lights or plugs switched, no voice commands, no water used, no motion\. You may want to call Mom\./);
      assert.equal(c.getCheckin(id)!.quietState, 'alerted');
      assert.equal(await quiet(id, at(16, 13)), 'waiting');
      assert.equal(told.length, 1, 'once a spell');
      event(1, 'outside', at(16, 14));
      assert.equal(await quiet(id, at(16, 14, 1)), 'all-clear');
      assert.match(told[1].body, /^Activity at home at 2:00\sPM: Kitchen light turned on at the switch\.$/);
      assert.equal(c.getCheckin(id)!.quietState, null);
      assert.equal(await quiet(id, at(16, 17, 59)), 'waiting');
      assert.equal(await quiet(id, at(16, 18, 1)), 'alerted');
      assert.match(told[2].title, /since 2:00\sPM$/);
    });

    it('counts from the last sign: a lamp at 9:30 means nothing until 1:30', async () => {
      const id = await morningDone();
      event(1, 'outside', at(16, 9, 30));
      assert.equal(await quiet(id, at(16, 12)), 'waiting');
      assert.equal(await quiet(id, at(16, 13, 31)), 'alerted');
      assert.match(told[0].title, /since 9:30\sAM$/);
    });

    it('a wave at the sensor is a sign, and so is a scene started by one', async () => {
      const id = await morningDone();
      event(1, 'wave', at(16, 11));
      assert.equal(await quiet(id, at(16, 12)), 'waiting');
      event(2, 'scene', at(16, 15), { via: 'wave', detail: 'Reading' });
      assert.equal(await quiet(id, at(16, 18)), 'waiting');
      assert.deepEqual(c.signsBetween(base, at(16, 10), at(16, 16)).map((x) => x.what), ['Kitchen light turned on by a wave', 'Bedside lamp turned on by the scene Reading']);
    });

    it('waits for the morning check, and says nothing while it asks or after it told the family', async () => {
      const made = c.saveCheckin({ name: 'Mom', ...base, by: '13:00', quietHours: 4 });
      db.prepare('UPDATE checkins SET last_day = NULL, last_result = NULL WHERE id = ?').run(made.id);
      assert.equal(await quiet(made.id, at(16, 12, 30)), 'waiting', 'the morning check is at 1:00');
      assert.equal(await c.checkOne(c.getCheckin(made.id)!, at(16, 13)), 'alerted');
      assert.equal(await quiet(made.id, at(16, 13, 1)), 'waiting');
      assert.equal(told.length, 1);
    });

    it('says nothing for a spell that would end after its hours, or that HomeHub was off for', async () => {
      const id = await morningDone();
      event(1, 'outside', at(16, 18));
      assert.equal(await quiet(id, at(16, 21)), 'waiting');
      assert.equal(await quiet(id, at(16, 22, 1)), 'waiting', 'after 9:00 PM: the next morning takes over');
      assert.equal(told.length, 0);

      db.exec('DELETE FROM homehub_uptime');
      running(at(15, 0), at(15, 23, 59));
      running(at(16, 11), at(16, 23, 59));
      const other = await morningDone({ name: 'Dad' });
      assert.equal(await quiet(other, at(16, 12)), 'waiting', 'HomeHub was off until 11:00');
      assert.equal(await quiet(other, at(16, 15)), 'alerted');
    });

    it('rests in Away mode, on paused days and days not chosen, and when turned off', async () => {
      const id = await morningDone();
      c.saveCheckin({ pausedUntil: '2026-11-16' }, id);
      assert.equal(await quiet(id, at(16, 12)), 'skipped');
      c.saveCheckin({ pausedUntil: null, quietHours: null }, id);
      assert.equal(await quiet(id, at(16, 12)), 'off');
      c.saveCheckin({ quietHours: 4, days: [0] }, id);   // 2026-11-16 is a Monday
      assert.equal(await quiet(id, at(16, 12)), 'skipped');
      db.prepare("INSERT INTO settings (key, value) VALUES ('away_family_until', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(iso(at(17, 0))));
      c.saveCheckin({ days: [1] }, id);
      assert.equal(await quiet(id, at(16, 12)), 'skipped');
      db.prepare("DELETE FROM settings WHERE key = 'away_family_until'").run();
      assert.equal(await quiet(id, at(16, 12)), 'alerted');
    });

    it('asks at home first; "I\'m OK" counts the next spell from the answer', async () => {
      const id = await morningDone({ name: '亞娘', askFirst: true });
      assert.equal(await quiet(id, at(16, 12)), 'asking');
      assert.equal(told.length, 0);
      assert.deepEqual(asked().map((a) => [a.text, a.lang]), [['亞娘，你冇事吖嘛？冇事就講「冇事」。', 'yue']]);
      const open = c.openCheckinAsks();
      assert.equal(open.length, 1);
      sayIt();
      assert.equal(c.answerCheckinAsk(open[0].id, 'yes', at(16, 12, 2)), true);
      assert.equal(await quiet(id, at(16, 12, 3)), 'ok');
      assert.deepEqual(c.openCheckinAsks(), []);
      assert.equal(await quiet(id, at(16, 13)), 'waiting');
      assert.equal(await quiet(id, at(16, 16, 1)), 'waiting');
      assert.equal(await quiet(id, at(16, 16, 3)), 'asking', '4 hours after the answer');
      assert.equal(told.length, 0);
      assert.equal(c.getCheckin(id)!.lastAsk, null, "the morning's question is its own");
    });

    it('"I\'m not OK", or no answer twice, tells the family', async () => {
      const id = await morningDone({ name: '亞娘', askFirst: true });
      assert.equal(await quiet(id, at(16, 12)), 'asking');
      sayIt();
      c.answerCheckinAsk(c.openCheckinAsks()[0].id, 'no', at(16, 12, 1));
      assert.equal(await quiet(id, at(16, 12, 2)), 'alerted');
      assert.equal(told[0].title, "亞娘 said they're not OK");

      told.length = 0;
      const other = await morningDone({ name: 'Mom', askFirst: true, askLang: 'en' });
      assert.equal(await quiet(other, at(16, 12)), 'asking');
      sayIt();
      assert.equal(await quiet(other, at(16, 12, 1)), 'asking');
      assert.equal(await quiet(other, at(16, 12, 5)), 'asking', 'asked again');
      sayIt();
      assert.equal(await quiet(other, at(16, 12, 10)), 'alerted');
      assert.match(told[0].body, /HomeHub asked at home at 12:00\sPM and 12:05\sPM and nobody answered\./);
    });
  });
});
