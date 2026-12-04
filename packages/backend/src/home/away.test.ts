/**
 * Away mode, against a temp SQLite DB with a stubbed thermostat and stubbed plug drivers.
 * The home is in San Francisco's time zone (the default location), with °F.
 * 2026-11-16 is a Monday.
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import type { ThermostatView } from '../thermostat/thermostat';

process.env.TZ = 'America/Los_Angeles';
process.env.TEMPERATURE_UNIT = 'F';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-away-test-'));

let db: Database.Database;
let a: typeof import('./away');
let sched: typeof import('../thermostat/schedule');
let flow: typeof import('../sensors/flow-store');
let checkin: typeof import('../family/checkin');
let reminders: typeof import('../family/reminders');
let thermostatId = 0, lampId = 0, doorId = 0;
const switched: { ip: string; state: boolean }[] = [];

const at = (d: number, h = 0, min = 0) => new Date(2026, 10, d, h, min);
const f = (x: number) => Math.round(((x - 32) * 5 / 9) * 1000) / 1000;

/** A stub thermostat: what it reads as, and the changes sent to it. */
let view: ThermostatView;
const sent: { heat?: number; cool?: number }[] = [];
const fresh = (over: Partial<ThermostatView> = {}): ThermostatView => ({
  id: thermostatId, alias: 'Hall', room: null, online: true, unit: 'F', temperature: 20, heat: f(68), cool: f(76), mode: 'heat',
  modes: ['off', 'heat', 'cool', 'auto'], running: 'idle', heatLimits: [7, 30], coolLimits: [16, 32], deadband: 2.5,
  comfort: { low: f(68), high: f(76) }, allowed: { low: f(60), high: f(82) }, ...over,
});

const near = (x: number | undefined, y: number) => x !== undefined && Math.abs(x - y) < 0.05;

describe('Away mode', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    a = await import('./away');
    sched = await import('../thermostat/schedule');
    flow = await import('../sensors/flow-store');
    checkin = await import('../family/checkin');
    reminders = await import('../family/reminders');
    const { getDriver } = await import('../drivers/registry');
    for (const kind of ['kasa', 'wyze', 'meross']) {
      getDriver(kind).setPower = async (ip: string, state: boolean) => { switched.push({ ip, state }); };
    }
    const add = db.prepare('INSERT INTO devices (alias, ip, room, driver_type, driver_config) VALUES (?, ?, ?, ?, ?)');
    thermostatId = Number(add.run('Hall', 'matter:1:1', 'Hall', 'matter', '{"kind":"thermostat","nodeId":"1","endpoint":1}').lastInsertRowid);
    lampId = Number(add.run('Living room lamp', '10.0.0.1', 'Living room', 'kasa', null).lastInsertRowid);
    doorId = Number(add.run('Garage door', '10.0.0.2', 'Garage', 'meross', null).lastInsertRowid);
    a.setAwayDeps({
      read: async () => view,
      change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; },
    });
  });

  after(() => { a.stopAwayMode(); sched.stopThermostatSchedules(); db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  beforeEach(async () => {
    db.exec("DELETE FROM settings WHERE key LIKE 'away%' OR key = 'automations_paused'; DELETE FROM thermostat_schedule; DELETE FROM thermostats;");
    view = fresh();
    sent.length = 0;
    switched.length = 0;
  });

  describe('thermostats', () => {
    it('go to the edges of their allowed range, and back to what they were when it ends', async () => {
      const v = await a.startAway({}, 'alice', at(16, 9));
      assert.equal(v.active, true);
      assert.equal(v.by, 'alice');
      assert.equal(sent.length, 1);
      assert.ok(near(sent[0].heat, f(60)) && near(sent[0].cool, f(82)), JSON.stringify(sent[0]));
      assert.equal(v.thermostats[0].set, true);

      const back = await a.endAway('person', at(16, 18));
      assert.equal(back.active, false);
      assert.ok(near(sent[1].heat, f(68)) && near(sent[1].cool, f(76)), 'what it was before');
    });

    it('go back to what the schedule says now, rather than what they were', async () => {
      await sched.saveSchedule(thermostatId, { points: [
        { days: [0, 1, 2, 3, 4, 5, 6], time: '06:30', heat: f(70) },
        { days: [0, 1, 2, 3, 4, 5, 6], time: '22:30', heat: f(62) },
      ] }, async () => view);
      await a.startAway({}, null, at(16, 9));
      // The schedule waits while away.
      db.prepare('UPDATE thermostats SET schedule_checked_at = ? WHERE device_id = ?').run(at(16, 22).toISOString(), thermostatId);
      assert.equal(await sched.runThermostatSchedule(thermostatId, at(16, 22, 31), { read: async () => view, change: async () => assert.fail('schedule ran while away') }), 'paused');
      await a.endAway('person', at(17, 8));
      assert.ok(near(sent[sent.length - 1].heat, f(70)), 'the 6:30 AM change is the one in effect');
      // And the schedule doesn't make it again.
      assert.equal(await sched.runThermostatSchedule(thermostatId, at(17, 8, 1), { read: async () => view, change: async () => assert.fail('made twice') }), 'none');
    });

    it('one following its own schedule (Honeywell) follows it again when it ends; a HomeHub schedule still wins', async () => {
      const resumed: number[] = [];
      const deps = (resume: boolean | 'offline') => a.setAwayDeps({
        read: async () => view,
        change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; },
        resume: async (id) => {
          if (resume === 'offline') { const { ThermostatError } = await import('../thermostat/thermostat'); throw new ThermostatError('offline', 503); }
          resumed.push(id);
          return resume;
        },
      });
      try {
        deps(true);
        view = fresh({ hold: 'schedule' });
        await a.startAway({}, null, at(16, 9));
        assert.equal(sent.length, 1);
        await a.endAway('person', at(16, 18));
        assert.deepEqual(resumed, [thermostatId]);
        assert.equal(sent.length, 1, 'no targets sent: its own schedule takes over');

        // Offline when it ends: tried again on the next check.
        resumed.length = 0;
        view = fresh({ hold: 'schedule' });
        await a.startAway({}, null, at(17, 9));
        deps('offline');
        await a.endAway('person', at(17, 18));
        deps(true);
        await a.tick(at(17, 18, 1));
        assert.deepEqual(resumed, [thermostatId]);

        // Holding a target before Away mode: that target comes back.
        resumed.length = 0;
        sent.length = 0;
        view = fresh({ hold: 'temporary' });
        await a.startAway({}, null, at(18, 9));
        await a.endAway('person', at(18, 18));
        assert.deepEqual(resumed, []);
        assert.ok(near(sent[sent.length - 1].heat, f(68)));

        // A HomeHub schedule is what it goes back to, even if it followed its own before.
        sent.length = 0;
        await sched.saveSchedule(thermostatId, { points: [{ days: [0, 1, 2, 3, 4, 5, 6], time: '06:30', heat: f(70) }] }, async () => view);
        view = fresh({ hold: 'schedule' });
        await a.startAway({}, null, at(19, 9));
        await a.endAway('person', at(20, 8));
        assert.deepEqual(resumed, []);
        assert.ok(near(sent[sent.length - 1].heat, f(70)));
      } finally {
        a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; } });
      }
    });

    it('uses away temperatures saved in its settings, and only what the thermostat has', async () => {
      a.saveAwaySettings({ thermostats: { [thermostatId]: { heat: f(62), cool: null } } });
      view = fresh({ coolLimits: null });
      await a.startAway({}, null, at(16, 9));
      assert.deepEqual(Object.keys(sent[0]), ['heat']);
      assert.ok(near(sent[0].heat, f(62)));
    });

    it('sets one that was offline when it comes back, and leaves everything alone while automations are paused', async () => {
      view = fresh({ online: false });
      await a.startAway({}, null, at(16, 9));
      assert.equal(sent.length, 0);
      view = fresh();
      db.prepare("INSERT INTO settings (key, value) VALUES ('automations_paused', '1')").run();
      await a.tick(at(16, 9, 1));
      assert.equal(sent.length, 0, 'paused');
      db.prepare("DELETE FROM settings WHERE key = 'automations_paused'").run();
      await a.tick(at(16, 9, 2));
      assert.equal(sent.length, 1);
      await a.tick(at(16, 9, 3));
      assert.equal(sent.length, 1, 'once');
    });
  });

  describe('the day back', () => {
    it('warms up the set time before: thermostats back, and Away mode stays on until someone is home', async () => {
      const st = await import('./away-state');
      a.saveAwaySettings({ warmUpMinutes: 90 });
      const v = await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      assert.equal(v.endsAt, at(20, 16, 30).toISOString());
      assert.equal(v.phase, 'away');
      assert.equal(st.awayHoldsThermostats(), true);
      await a.tick(at(20, 16, 29));
      assert.equal(a.awayView().phase, 'away');
      await a.tick(at(20, 16, 30));
      const w = a.awayView();
      assert.equal(w.active, true, 'still on: nobody is home yet');
      assert.equal(w.phase, 'warm');
      assert.ok(near(sent[sent.length - 1].heat, f(68)), 'thermostat back');
      assert.equal(st.awayHoldsThermostats(), false, 'its schedule runs again');
      assert.ok(st.awayWatchesWaterSince(), 'water still watched');
      assert.equal(st.awayPausesFamily(at(20, 17).getTime()), true, 'check-ins still wait');
      const n = sent.length;
      await a.tick(at(20, 16, 31));
      assert.equal(sent.length, n, 'not set to away again');
      await a.endAway('person', at(20, 18, 5));
      assert.equal(a.awayView().active, false);
      assert.equal(sent.length, n, 'nothing more to put back');
    });

    it('a later day back while warming up goes back to away temperatures', async () => {
      a.saveAwaySettings({ warmUpMinutes: 60 });
      await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      await a.tick(at(20, 17));
      assert.equal(a.awayView().phase, 'warm');
      const v = await a.startAway({ until: at(21, 18).toISOString() }, null, at(20, 17, 30));
      assert.equal(v.phase, 'away');
      assert.ok(near(sent[sent.length - 1].heat, f(60)), 'away temperature again');
      await a.tick(at(21, 17));
      assert.equal(a.awayView().phase, 'warm');
      assert.ok(near(sent[sent.length - 1].heat, f(68)), 'and back for the new time');
    });

    it('can be changed while away, and must be later than now and within 90 days', async () => {
      await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      const v = await a.startAway({ until: at(22, 18).toISOString() }, null, at(16, 10));
      assert.equal(v.until, at(22, 18).toISOString());
      assert.equal(sent.length, 1, 'not set again');
      await assert.rejects(a.startAway({ until: at(16, 9, 2).toISOString() }, null, at(16, 10)), /later than now/);
      await assert.rejects(a.startAway({ until: new Date(2027, 5, 1).toISOString() }, null, at(16, 10)), /up to 90 days/);
      await assert.rejects(a.startAway({ until: 'Sunday' }, null, at(16, 10)), /date and time/);
    });
  });

  describe('found in review', () => {
    it('ending while a check waits on a slow thermostat still puts it back', async () => {
      view = fresh({ online: false });
      await a.startAway({}, null, at(16, 9));
      view = fresh();
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      a.setAwayDeps({
        read: async () => { await gate; return view; },
        change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; },
      });
      try {
        const checking = a.tick(at(16, 9, 1));          // waits on the read
        const ending = a.endAway('person', at(16, 9, 1)); // a person taps "I'm back" meanwhile
        release();
        await Promise.all([checking, ending]);
      } finally {
        a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; } });
      }
      assert.equal(a.awayView().active, false);
      assert.ok(near(sent[sent.length - 1].heat, f(68)), `last change puts it back, got ${JSON.stringify(sent)}`);
    });

    it('starting again keeps what to go back to from a return still waiting', async () => {
      await a.startAway({}, null, at(16, 9));                 // 68 → 60
      view = fresh({ online: false, heat: f(60), cool: f(82) });
      await a.endAway('person', at(16, 10));                  // offline: return waits
      view = fresh({ heat: f(60), cool: f(82) });
      await a.startAway({}, null, at(16, 11));
      await a.endAway('person', at(16, 12));
      assert.ok(near(sent[sent.length - 1].heat, f(68)), 'back to 68, not the away 60');
    });

    it('a heat-only schedule brings cooling back to what it was', async () => {
      await sched.saveSchedule(thermostatId, { points: [{ days: [0, 1, 2, 3, 4, 5, 6], time: '06:30', heat: f(70) }] }, async () => view);
      await a.startAway({}, null, at(16, 9));
      await a.endAway('person', at(17, 8));
      const last = sent[sent.length - 1];
      assert.ok(near(last.heat, f(70)) && near(last.cool, f(76)), JSON.stringify(last));
    });

    it('fits away targets to the thermostat\'s own gap between heating and cooling', async () => {
      a.saveAwaySettings({ thermostats: { [thermostatId]: { heat: f(70), cool: f(73) } } });
      view = fresh({ deadband: 2.5 });
      await a.startAway({}, null, at(16, 9));
      assert.ok(sent[0].cool! - sent[0].heat! >= 2.5 - 0.01, JSON.stringify(sent[0]));
    });

    it('won\'t start if the warm-up would end it at once', async () => {
      a.saveAwaySettings({ warmUpMinutes: 60 });
      await assert.rejects(a.startAway({ until: at(16, 9, 45).toISOString() }, null, at(16, 9)), /60 minutes before/);
      assert.equal(a.awayView().active, false);
    });

    it('keeps check-ins waiting while it warms up, until someone is home', async () => {
      a.saveAwaySettings({ warmUpMinutes: 60 });
      const state = await import('./away-state');
      await a.startAway({ until: at(22, 10).toISOString() }, null, at(16, 9));
      await a.tick(at(22, 9));                                    // warms up at 9:00, still away
      assert.equal(a.awayView().active, true);
      assert.equal(state.awayPausesFamily(at(22, 7).getTime()), true, 'a 7–10 window is skipped');
      await a.endAway('person', at(22, 10, 5));                   // home
      assert.equal(state.awayPausesFamily(at(22, 10, 30).getTime()), false, 'later ones aren\'t');
      assert.equal(state.awayPausesFamily(at(23, 7).getTime()), false, 'nor the next day');
    });

    it('doesn\'t count water already running when Away started', async () => {
      const engine = await import('../sensors/flow-engine');
      await a.startAway({}, null, at(16, 9));
      const config = flow.parseSensorConfig(null);
      assert.equal(config.vacationSince, at(16, 9).toISOString());
      const reading = { rate: 0.5, totalM3: 1, recordedAt: at(16, 9, 10), signalQuality: 90 } as never;
      const event = (start: Date) => ({ id: 1, startTime: start, peakRate: 0.5, alertLevel: 0, totalM3Start: 1 }) as never;
      const level = (start: Date) => engine.evaluateFlowReading({
        reading, config, state: { pendingState: 'flowing', pendingCount: 5, snoozedUntil: null }, activeEvent: event(start),
      }).updateEvent?.alertLevel ?? 0;
      assert.ok(level(at(16, 8, 50)) < 3, 'the dishwasher that was on');
      assert.equal(level(at(16, 9, 5)), 3, 'flow that started after');
    });
  });

  describe('with automations paused', () => {
    it('warms up on time without touching devices, and puts things back once they resume', async () => {
      a.saveAwaySettings({ lights: [lampId] });
      await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      const p = a.lightPlan(lampId, at(19))!;
      await a.tick(new Date(p.on.getTime() + 60_000));   // lamp on, thermostat at away
      const before = { sent: sent.length, switched: switched.length };
      db.prepare("INSERT INTO settings (key, value) VALUES ('automations_paused', '1')").run();
      a.saveAwaySettings({ warmUpMinutes: 60 });
      await a.tick(at(20, 17));
      assert.equal(a.awayView().phase, 'warm', 'still warms up');
      assert.deepEqual([sent.length, switched.length], [before.sent, before.switched], 'nothing switched while paused');
      db.prepare("DELETE FROM settings WHERE key = 'automations_paused'").run();
      await a.tick(at(20, 17, 1));
      assert.ok(near(sent[sent.length - 1].heat, f(68)), 'thermostat back');
      await a.endAway('person', at(20, 23, 45));
      assert.deepEqual(switched[switched.length - 1], { ip: '10.0.0.1', state: false }, 'lamp off once home');
    });
  });

  describe('lived-in lights', () => {
    it('plans each lamp\'s evening the same way every time, different each day', () => {
      const p = a.lightPlan(lampId, at(16))!;
      assert.deepEqual(a.lightPlan(lampId, at(16)), p);
      assert.ok(p.on.getHours() >= 16 && p.on.getHours() <= 18, `on around sunset, got ${p.on}`);
      assert.ok(p.off >= at(16, 22) && p.off <= at(16, 23, 30), `off late evening, got ${p.off}`);
      const days = new Set([16, 17, 18, 19, 20].map((d) => a.lightPlan(lampId, at(d))!.off.getMinutes()));
      assert.ok(days.size > 1, 'not the same every day');
    });

    it('turns the lamp on in its evening and off after, and off when Away ends', async () => {
      a.saveAwaySettings({ lights: [lampId] });
      await a.startAway({}, null, at(16, 12));
      const p = a.lightPlan(lampId, at(16))!;
      await a.tick(new Date(p.on.getTime() - 60_000));
      assert.deepEqual(switched, []);
      await a.tick(new Date(p.on.getTime() + 60_000));
      assert.deepEqual(switched, [{ ip: '10.0.0.1', state: true }]);
      await a.tick(new Date(p.on.getTime() + 120_000));
      assert.equal(switched.length, 1, 'once');
      await a.endAway('person', new Date(p.on.getTime() + 180_000));
      assert.deepEqual(switched[1], { ip: '10.0.0.1', state: false });
    });

    it('refuses protected devices and thermostats as lamps', () => {
      assert.throws(() => a.saveAwaySettings({ lights: [doorId] }), /Garage door can’t be used/);
      assert.throws(() => a.saveAwaySettings({ lights: [thermostatId] }), /Hall can’t be used/);
      assert.throws(() => a.saveAwaySettings({ lights: [9999] }), /no device 9999/);
      assert.deepEqual(a.awayView().lamps.map((l) => l.alias), ['Living room lamp']);
    });

    it('offers no speakers, TVs or devices still named by their address, unless already chosen', () => {
      const add = db.prepare('INSERT INTO devices (alias, ip, driver_type) VALUES (?, ?, ?)');
      const sonos = Number(add.run('Kitchen Sonos', '10.0.0.40', 'sonos').lastInsertRowid);
      const tv = Number(add.run('Den TV', '10.0.0.41', 'lgtv').lastInsertRowid);
      const bare = Number(add.run('10.0.0.42', '10.0.0.42', 'kasa').lastInsertRowid);
      try {
        assert.deepEqual(a.awayView().lamps.map((l) => l.alias), ['Living room lamp']);
        a.saveAwaySettings({ lights: [sonos] });
        assert.deepEqual(a.awayView().lamps.map((l) => l.alias), ['Kitchen Sonos', 'Living room lamp'], 'so it can be unchosen');
      } finally {
        a.saveAwaySettings({ lights: [] });
        db.prepare('DELETE FROM devices WHERE id IN (?, ?, ?)').run(sonos, tv, bare);
      }
    });
  });

  describe('settings', () => {
    it('keeps away temperatures inside the allowed range', () => {
      assert.throws(() => a.saveAwaySettings({ thermostats: { [thermostatId]: { heat: f(50) } } }), /inside the allowed 60°F–82°F/);
      assert.throws(() => a.saveAwaySettings({ thermostats: { 9999: { heat: f(62) } } }), /no thermostat 9999/);
      assert.throws(() => a.saveAwaySettings({ warmUpMinutes: 500 }), /0 to 240/);
      assert.throws(() => a.saveAwaySettings({ water: 'yes' }), /true or false/);
      const s = a.saveAwaySettings({ water: false, warmUpMinutes: 0 });
      assert.equal(s.water, false);
      assert.equal(s.cameras, true, 'others kept');
    });
  });

  describe('the rest of the house', () => {
    it('counts any water flow as a leak while away, unless turned off', async () => {
      assert.equal(flow.parseSensorConfig(null).vacationMode, false);
      await a.startAway({}, null, at(16, 9));
      assert.equal(flow.parseSensorConfig('{"warnAfterMin": 10}').vacationMode, true);
      assert.equal(flow.parseSensorConfig('{"warnAfterMin": 10}').warnAfterMin, 10);
      a.saveAwaySettings({ water: false });
      assert.equal(flow.parseSensorConfig(null).vacationMode, false);
    });

    it('holds check-ins and reminders, without catching up on them afterwards', async () => {
      db.prepare("INSERT INTO settings (key, value) VALUES ('voice_settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify({ enabled: true, languages: ['en'] }));
      const c = checkin.saveCheckin({ name: 'Mom', from: '05:00', by: '10:00', devices: null, motion: null, appUsers: null, voice: true, water: true, days: [0, 1, 2, 3, 4, 5, 6] });
      reminders.saveReminder({ text: 'Take your pills', at: '09:00', language: 'en' });
      // Saving marks a time already past on the real clock as done today; this test sets its own clock.
      db.prepare('UPDATE reminders SET last_day = NULL').run();
      db.prepare('UPDATE checkins SET last_day = NULL, last_result = NULL').run();
      await a.startAway({}, null, at(16, 8));
      assert.equal(await checkin.checkOne(checkin.listCheckins().find((x) => x.id === c.id)!, at(16, 11).getTime()), 'skipped');
      assert.equal(reminders.checkReminders(at(16, 9, 1).getTime()), 0);
      await a.endAway('person', at(16, 12));
      assert.equal(await checkin.checkOne(checkin.listCheckins().find((x) => x.id === c.id)!, at(16, 12, 5).getTime()), 'skipped', 'today was already handled');
      assert.equal(checkin.listCheckins().find((x) => x.id === c.id)!.lastResult, 'away');
      assert.equal(reminders.checkReminders(at(16, 12, 5).getTime()), 0, 'not said late');
      assert.match(JSON.stringify(reminders.listReminders()), /Away mode was on/);
    });
  });
  describe('someone home', () => {
    const awayState = () => JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'away_state'").get() as { value: string }).value);

    it('ends when the alarm is disarmed from armed, by anyone, and not otherwise', async () => {
      await a.startAway({}, null, at(16, 9));
      await a.alarmChanged({ name: 'House', from: 'disarmed', to: 'armed-away' }, at(16, 10));
      await a.alarmChanged({ name: 'House', from: 'armed-away', to: 'armed-stay' }, at(16, 10));
      assert.equal(a.awayView().active, true);
      await a.alarmChanged({ name: 'House', from: 'armed-stay', to: 'disarmed' }, at(16, 11));
      assert.equal(a.awayView().active, false);
      assert.ok(near(sent[sent.length - 1].heat, f(68)), 'thermostat back');
    });

    it('pauses again the cameras it resumed, and only those', async () => {
      const { noteState } = await import('../kasa/device.cache');
      const add = db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES (?, ?, 'Yard', 'wyze')");
      const resumed = Number(add.run('Yard cam', '10.0.0.9').lastInsertRowid);
      const already = Number(add.run('Porch cam', '10.0.0.10').lastInsertRowid);
      try {
        noteState(resumed, false);
        noteState(already, true);
        await a.startAway({}, null, at(16, 9));
        assert.deepEqual(switched.filter((x) => x.ip.startsWith('10.0.0.9') || x.ip === '10.0.0.10'), [{ ip: '10.0.0.9', state: true }]);
        noteState(resumed, true);
        switched.length = 0;
        await a.endAway('person', at(17, 9));
        assert.deepEqual(switched.filter((x) => x.ip === '10.0.0.9' || x.ip === '10.0.0.10'), [{ ip: '10.0.0.9', state: false }]);
      } finally {
        db.prepare('DELETE FROM devices WHERE id IN (?, ?)').run(resumed, already);
      }
    });

    it('pauses the cameras chosen for when you’re home, however they were turned on; not when “I’m home” is only said (2026-12-02)', async () => {
      const { noteState } = await import('../kasa/device.cache');
      const add = db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES (?, ?, 'Inside', 'wyze')");
      const living = Number(add.run('Living room camera', '10.0.0.21').lastInsertRowid);
      const yoda = Number(add.run('Yoda Cam', '10.0.0.22').lastInsertRowid);
      const ours = (x: { ip: string }) => x.ip === '10.0.0.21' || x.ip === '10.0.0.22';
      try {
        a.saveAwaySettings({ pauseCameras: [living] });
        assert.throws(() => a.saveAwaySettings({ pauseCameras: [lampId] }), /isn’t a camera/);
        // Both on before Away mode (a scene): it resumes neither.
        noteState(living, true); noteState(yoda, true);
        await a.startAway({}, null, at(16, 9));
        switched.length = 0;
        await a.endAway('disarm', at(17, 9));
        assert.deepEqual(switched.filter(ours), [{ ip: '10.0.0.21', state: false }], 'the chosen one paused; Yoda Cam stays on');
        // Said "I'm home": only what it resumed itself.
        noteState(living, true);
        await a.startAway({}, null, at(18, 9));
        switched.length = 0;
        await a.endAway('voice', at(19, 9), 'the kitchen speaker');
        assert.deepEqual(switched.filter(ours), [], 'anyone near a speaker could say it');
      } finally {
        a.saveAwaySettings({ pauseCameras: [] });
        db.prepare('DELETE FROM devices WHERE id IN (?, ?)').run(living, yoda);
      }
    });

    it('asks “Is that you?” when a garage door opens, at most every 15 minutes, and ends nothing', async () => {
      let doors = [{ key: 'garage:1', name: 'Garage door', open: false as boolean | null }];
      const told: { title: string; data: Record<string, unknown> }[] = [];
      a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; }, doors: () => doors,
        push: (title, _body, data) => { told.push({ title, data }); } });
      try {
        await a.startAway({}, null, at(16, 9));
        await a.tick(at(16, 9, 1));
        assert.equal(awayState().askedAt, undefined, 'seen closed: nothing to ask');
        doors = [{ key: 'garage:1', name: 'Garage door', open: true }];
        await a.tick(at(16, 10));
        assert.equal(awayState().askedAt, at(16, 10).toISOString());
        assert.equal(a.awayView().active, true, 'still away');
        assert.deepEqual(told, [{ title: 'Garage door opened', data: { url: '/dashboard', urgent: true, tag: 'homehub-away-door' } }],
          'urgent, so an idle phone shows it at once');
        doors = [{ key: 'garage:1', name: 'Garage door', open: false }];
        await a.tick(at(16, 10, 1));
        doors = [{ key: 'garage:1', name: 'Garage door', open: true }];
        await a.tick(at(16, 10, 5));
        assert.equal(awayState().askedAt, at(16, 10).toISOString(), 'not again within 15 minutes');
        doors = [{ key: 'garage:1', name: 'Garage door', open: null }];
        await a.tick(at(16, 11));
        doors = [{ key: 'garage:1', name: 'Garage door', open: true }];
        await a.tick(at(16, 12));
        assert.equal(awayState().askedAt, at(16, 10).toISOString(), 'unknown in between isn’t a change');
        assert.equal(told.length, 1, 'told once');
      } finally {
        a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; } });
      }
    });

    it('asks once if you’re still away, hours after the day back', async () => {
      a.saveAwaySettings({ warmUpMinutes: 60 });
      await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      await a.tick(at(20, 17));
      await a.tick(at(20, 20, 59));
      assert.equal(awayState().nudged, undefined);
      await a.tick(at(20, 21));
      assert.equal(awayState().nudged, true);
      assert.equal(a.awayView().active, true, 'still on');
    });

    it('a scene named “I’m home” still runs, after Away mode ends', async () => {
      const home = await import('../nlp/home-again');
      const scene = Number(db.prepare("INSERT INTO scenes (name) VALUES ('I''m home')").run().lastInsertRowid);
      try {
        await a.startAway({}, null, at(16, 9));
        assert.equal(await home.runHomeAgainCommand("I'm home", 'user:1'), null, 'the scene has it');
        assert.equal(a.awayView().active, false, 'and Away mode ended');
      } finally {
        db.prepare('DELETE FROM scenes WHERE id = ?').run(scene);
      }
    });

    it('doesn’t ask about doors opening as people leave, nor end on a disarm just after it starts', async () => {
      let doors = [{ key: 'garage:1', name: 'Garage door', open: false as boolean | null }];
      a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; }, doors: () => doors });
      try {
        await a.startAway({}, null, at(16, 9));
        doors = [{ key: 'garage:1', name: 'Garage door', open: true }];
        await a.tick(at(16, 9, 2));
        assert.equal(awayState().askedAt, undefined, 'leaving');
        await a.alarmChanged({ name: 'House', from: 'armed-stay', to: 'disarmed' }, at(16, 9, 1));
        assert.equal(a.awayView().active, true, 'Stay to Away on the panel');
      } finally {
        a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; } });
      }
    });

    it('a late flight: while warming up, a day back only minutes later is taken', async () => {
      a.saveAwaySettings({ warmUpMinutes: 60 });
      await a.startAway({ until: at(20, 18).toISOString() }, null, at(16, 9));
      await a.tick(at(20, 17));
      const v = await a.startAway({ until: at(20, 18, 15).toISOString() }, null, at(20, 17, 30));
      assert.equal(v.until, at(20, 18, 15).toISOString());
      assert.equal(v.phase, 'warm', 'its warm-up time (17:15) has passed: stays warming up');
      const w = await a.startAway({ until: at(20, 18, 45).toISOString() }, null, at(20, 17, 31));
      assert.equal(w.phase, 'away', 'warm-up at 17:45: away temperatures until then');
    });

    it('pauses resumed cameras once automations resume, when someone came home while they were paused', async () => {
      const { noteState } = await import('../kasa/device.cache');
      const cam = Number(db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Yard cam', '10.0.0.9', 'Yard', 'wyze')").run().lastInsertRowid);
      try {
        noteState(cam, false);
        await a.startAway({}, null, at(16, 9));
        noteState(cam, true);
        db.prepare("INSERT INTO settings (key, value) VALUES ('automations_paused', '1')").run();
        switched.length = 0;
        await a.endAway('person', at(17, 9));
        assert.equal(switched.length, 0, 'nothing while paused');
        db.prepare("DELETE FROM settings WHERE key = 'automations_paused'").run();
        await a.tick(at(17, 9, 1));
        assert.deepEqual(switched.filter((x) => x.ip === '10.0.0.9'), [{ ip: '10.0.0.9', state: false }]);
      } finally {
        db.prepare("DELETE FROM settings WHERE key = 'automations_paused'").run();
        db.prepare('DELETE FROM devices WHERE id = ?').run(cam);
      }
    });

    it('“I’m home” in each language ends it, never disarming; other sentences aren’t it', async () => {
      const home = await import('../nlp/home-again');
      const cases: [string, string | null][] = [
        ["I'm home", 'en'], ['We are back home.', 'en'], ["I'm back", 'en'], ['got home', 'en'],
        ['我返嚟喇', 'yue'], ['我哋返到屋企喇。', 'yue'], ['我返咗屋企', 'yue'],
        ['我回来了', 'zh'], ['我到家了', 'zh'], ['Tôi về rồi', 'vi'], ['chúng tôi về nhà rồi', 'vi'],
        ['I’m home', 'en'], ['We’re back.', 'en'],
        ["I'm home alone", null], ['is anyone home?', null], ['turn on the home lights', null], ['我返工', null],
        // Said on the way home, not there yet.
        ['我返屋企', null], ['我返屋企喇', null], ['我回家', null], ['我回家了', null], ['tôi về nhà', null], ["I'm going home", null],
      ];
      for (const [text, lang] of cases) assert.equal(home.readImHome(text), lang, text);
      assert.equal(await home.runHomeAgainCommand("I'm home", 'user:1'), null, 'not away: left to scenes and the rest');
      await a.startAway({}, null, at(16, 9));
      assert.equal(await home.runHomeAgainCommand("I'm home", 'rewrite'), null, 'never from the model’s rewrite');
      assert.equal(a.awayView().active, true);
      const r = await home.runHomeAgainCommand('我返嚟喇', 'voice');
      assert.equal(r?.lang, 'yue');
      assert.match(r!.response, /離家模式已經關咗/);
      assert.equal(a.awayView().active, false);
    });
  });

  describe('the alarm', () => {
    type Part = { id: string; name: string; state: string; pending: string | null };
    let parts: Part[] | null;
    let armed: { mode: string; id: string; bypass: boolean; by: string | null }[];
    let open: string[];
    let fail: Error | null;
    const withAlarm = () => a.setAwayDeps({
      read: async () => view,
      change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; },
      alarm: {
        partitions: () => parts,
        arm: async (mode, id, bypass, by) => {
          if (fail) throw fail;
          if (open.length && !bypass) {
            const { AlarmCommandError } = await import('../alarmcom/alarmcom');
            throw new AlarmCommandError(`${open.join(', ')} is open.`, 409, { open, code: 'ALARM_OPEN_SENSORS' });
          }
          armed.push({ mode, id, bypass, by });
          parts = parts!.map((p) => (p.id === id ? { ...p, state: `armed-${mode}` } : p));
        },
      },
    });
    beforeEach(() => {
      parts = [{ id: 'p1', name: 'House', state: 'disarmed', pending: null }];
      armed = []; open = []; fail = null;
      withAlarm();
    });
    after(() => a.setAwayDeps({ read: async () => view, change: async (_id, c) => { sent.push(c); view = { ...view, ...c }; } }));

    it('arms Away or Stay as Away mode starts, and offers the last choice next time', async () => {
      assert.deepEqual(a.awayView().alarm, { armed: null, choice: 'none', canDisarm: false });
      const v = await a.startAway({ arm: 'stay' }, 'alice', at(16, 9));
      assert.deepEqual(armed, [{ mode: 'stay', id: 'p1', bypass: false, by: 'alice' }]);
      assert.equal(v.active, true);
      assert.deepEqual(v.alarm, { armed: 'stay', choice: 'stay', canDisarm: false });
      assert.equal(v.armNote, undefined);
    });

    it('never disarms when Away mode ends, by hand or by itself', async () => {
      await a.startAway({ arm: 'away', until: at(20, 18).toISOString() }, null, at(16, 9));
      await a.tick(at(20, 17, 1));
      assert.equal(a.awayView().phase, 'warm');
      assert.equal(a.awayView().alarm?.armed, 'away');
      await a.endAway('person', at(20, 18, 5));
      const v = a.awayView();
      assert.equal(v.active, false);
      assert.equal(v.alarm?.armed, 'away');
      assert.equal(armed.length, 1);
    });

    it('doesn’t arm when only the day back changes, or when told not to', async () => {
      await a.startAway({ arm: 'none' }, null, at(16, 9));
      await a.startAway({ arm: 'away', until: at(20, 18).toISOString() }, null, at(16, 10));
      assert.equal(armed.length, 0);
      assert.equal(a.awayView().alarm?.choice, 'none');
    });

    it('stops with the open doors named, starting nothing, and arms anyway with bypass', async () => {
      open = ['Back door'];
      await assert.rejects(a.startAway({ arm: 'away' }, null, at(16, 9)), (e: Error & { status?: number; extra?: Record<string, unknown> }) =>
        e.status === 409 && (e.extra?.open as string[])?.[0] === 'Back door' && e.extra?.code === 'ALARM_OPEN_SENSORS');
      assert.equal(a.awayView().active, false);
      assert.equal(sent.length, 0, 'thermostats untouched');
      const v = await a.startAway({ arm: 'away', bypass: true }, null, at(16, 9));
      assert.equal(v.active, true);
      assert.equal(armed[0].bypass, true);
    });

    it('starts anyway, saying why, when the alarm can’t be armed; skips a part already armed that way', async () => {
      fail = new Error('HomeHub couldn’t reach Alarm.com');
      const v = await a.startAway({ arm: 'away' }, null, at(16, 9));
      assert.equal(v.active, true);
      assert.match(v.armNote ?? '', /wasn’t armed: HomeHub couldn’t reach/);
      await a.endAway('person', at(16, 10));

      fail = null;
      parts = [{ id: 'p1', name: 'House', state: 'armed-away', pending: null }, { id: 'p2', name: 'Garage', state: 'disarmed', pending: null }];
      await a.startAway({ arm: 'away' }, null, at(16, 11));
      assert.deepEqual(armed.map((x) => x.id), ['p2']);
    });

    it('isn’t offered, and says so if asked, without Alarm.com', async () => {
      parts = null;
      assert.equal(a.awayView().alarm, null);
      const v = await a.startAway({ arm: 'away' }, null, at(16, 9));
      assert.equal(v.active, true);
      assert.match(v.armNote ?? '', /isn’t connected to Alarm.com/);
      await assert.rejects(a.startAway({ arm: 'night' }, null, at(16, 10)), /none, away or stay/);
    });
  });
});
