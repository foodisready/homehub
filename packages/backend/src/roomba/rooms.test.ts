/**
 * Learning a Roomba's rooms from its jobs, naming them, and cleaning them from the dashboard,
 * Chat and voice, against a temp DB and a pretend robot.
 *
 * Modules load dynamically in before(), after DB_PATH is set, so this file stays on its temp DB.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import type Database from 'better-sqlite3';
import type { MqttClient } from 'mqtt';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-roomba-rooms-test-'));

let db: Database.Database;
let rooms: typeof import('./rooms');
let link: typeof import('./link');
let service: typeof import('./service');
let voice: typeof import('../nlp/vacuum-rooms');
let protocol: typeof import('./protocol');

const MAP = 'MAPID1';

/** A robot that reports its state and, like a real one, the last job it was given. */
class FakeRobot extends EventEmitter {
  connected = false;
  sent: Record<string, unknown>[] = [];
  phase = 'charge';
  cycle = 'none';
  /** Takes no notice of anything sent. */
  deaf = false;
  /** When its job began, in seconds: set when it sets off. */
  missionStart = 0;
  battery = 90;
  lastCommand: Record<string, unknown> = { command: 'start', initiator: 'rmtApp' };
  start(): this {
    setImmediate(() => { this.connected = true; this.emit('connect'); this.report(); });
    return this;
  }
  subscribe(_t: string, _o: unknown, cb: () => void) { cb(); }
  publish(_topic: string, payload: string, _o: unknown, cb: (err?: Error) => void) {
    const cmd = JSON.parse(payload);
    this.sent.push(cmd);
    cb();
    if (this.deaf) return;
    // Like an i-series: a job it holds paused has to be ended before it takes a new one.
    if (cmd.command === 'resume' && this.cycle !== 'none') { this.phase = 'run'; this.report(); }
    if (cmd.command === 'stop') { this.cycle = 'none'; this.phase = this.phase === 'charge' ? 'charge' : 'stop'; this.report(); }
    if (cmd.command === 'start' && this.cycle === 'none') { this.cycle = 'clean'; this.phase = 'run'; this.lastCommand = cmd; this.missionStart = Number(cmd.time) + 2; this.report(); }
  }
  /** Someone started a job in the iRobot app. */
  appJob(regions: string[]) {
    this.lastCommand = { command: 'start', initiator: 'rmtApp', ordered: 1, pmap_id: MAP, user_pmapv_id: 'V1',
      regions: regions.map((id) => ({ region_id: id, type: 'rid' })) };
    this.report();
  }
  report() {
    this.emit('message', 'shadow', Buffer.from(JSON.stringify({ state: { reported: {
      batPct: this.battery, cleanMissionStatus: { cycle: this.cycle, phase: this.phase, error: 0, mssnStrtTm: this.missionStart }, lastCommand: this.lastCommand,
    } } })));
  }
  end() { this.connected = false; }
}

let robot: FakeRobot;
let deviceId: number;
const tick = () => new Promise((r) => setTimeout(r, 20));

describe('Roomba rooms', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    rooms = await import('./rooms');
    link = await import('./link');
    service = await import('./service');
    voice = await import('../nlp/vacuum-rooms');
    protocol = await import('./protocol');
    service.startRoombaUpdates();
    service.setWaitsForTests({ endMs: 300, startMs: 300, stepMs: 20 });
  });

  after(() => {
    link.closeAll();
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  beforeEach(async () => {
    db.pragma('foreign_keys = OFF');
    db.prepare('DELETE FROM device_events').run();
    db.prepare('DELETE FROM devices').run();
    db.pragma('foreign_keys = ON');
    deviceId = Number(db.prepare("INSERT INTO devices (alias, ip, driver_type, driver_config) VALUES ('Roomba i8', '10.0.0.55', 'roomba', ?)")
      .run(JSON.stringify({ blid: 'BLID', password: 'pw' })).lastInsertRowid);
    robot = new FakeRobot();
    link.setConnectForTests(() => robot.start() as unknown as MqttClient);
    await link.readStatus('10.0.0.55', { blid: 'BLID', password: 'pw' });
  });

  afterEach(() => link.closeAll());

  it('learns a room from a one-room job started in the iRobot app, unnamed', async () => {
    robot.appJob(['7']);
    await tick();
    const learned = rooms.roomsOf(deviceId);
    assert.equal(learned.length, 1);
    assert.equal(learned[0].id, '7');
    assert.equal(learned[0].name, null);
  });

  it('learns nothing new from a job of several rooms: it doesn’t say which is which', async () => {
    robot.appJob(['7', '9']);
    await tick();
    assert.equal(rooms.roomsOf(deviceId).length, 0);
  });

  it('a whole-house job teaches nothing', async () => {
    robot.lastCommand = { command: 'start', initiator: 'localApp' };
    robot.report();
    await tick();
    assert.equal(rooms.roomsOf(deviceId).length, 0);
  });

  it('names a room, refusing a blank name or one another room has', async () => {
    robot.appJob(['7']); await tick();
    robot.appJob(['9']); await tick();
    const [a, b] = rooms.roomsOf(deviceId);
    rooms.nameRoom(deviceId, a.key, '  Kitchen ');
    assert.equal(rooms.roomsOf(deviceId).find((r) => r.key === a.key)?.name, 'Kitchen');
    assert.throws(() => rooms.nameRoom(deviceId, b.key, ' '), /Give the room a name/);
    assert.throws(() => rooms.nameRoom(deviceId, b.key, 'kitchen'), /already called Kitchen/);
  });

  it('keeps rooms and the robot’s login when learning, and never shows the password in the room list', async () => {
    robot.appJob(['7']); await tick();
    const config = JSON.parse((db.prepare('SELECT driver_config FROM devices WHERE id = ?').get(deviceId) as { driver_config: string }).driver_config);
    assert.equal(config.password, 'pw');
    assert.equal(config.maps[MAP], 'V1');
    assert.ok(!JSON.stringify(rooms.roomsView(JSON.stringify(config))).includes('pw'));
  });

  it('cleans named rooms in the order asked, on the map and version they were learned on', async () => {
    robot.appJob(['7']); await tick();
    robot.appJob(['9']); await tick();
    const [k, l] = rooms.roomsOf(deviceId);
    rooms.nameRoom(deviceId, k.key, 'Kitchen');
    rooms.nameRoom(deviceId, l.key, 'Living Room');
    robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
    // HomeHub has known it off a while: a start it sees on its own counts as done outside HomeHub.
    (await import('../kasa/device.cache')).noteState(deviceId, false, Date.now() - 60_000);
    const done = await service.cleanRooms(deviceId, [l.key, k.key]);
    assert.deepEqual(done.names, ['Living Room', 'Kitchen']);
    const sent = robot.sent.at(-1)!;
    assert.equal(sent.command, 'start');
    assert.equal(sent.pmap_id, MAP);
    assert.equal(sent.user_pmapv_id, 'V1');
    assert.equal(sent.ordered, 1);
    assert.deepEqual(sent.regions, [{ region_id: '9', type: 'rid' }, { region_id: '7', type: 'rid' }]);
    await tick();
    // Recorded once, as HomeHub switching it on, not as something done outside HomeHub.
    const events = db.prepare("SELECT state, source FROM device_events WHERE device_id = ? AND kind = 'power' AND at >= datetime('now', '-1 minute')").all(deviceId) as { state: number; source: string }[];
    assert.deepEqual(events.filter((e) => e.state === 1).map((e) => e.source).filter((s) => s === 'outside'), []);
    assert.equal(events.filter((e) => e.state === 1).length, 1);
    // The dashboard names the job's rooms, in order.
    assert.deepEqual(service.vacuumViewOf(deviceId, JSON.stringify({ blid: 'BLID' }))?.job, { whole: false, rooms: ['Living Room', 'Kitchen'] });
  });

  it('won’t start rooms while it’s out on a job, which would quietly replace that job', async () => {
    robot.appJob(['7']); await tick();
    rooms.nameRoom(deviceId, rooms.roomsOf(deviceId)[0].key, 'Kitchen');
    robot.cycle = 'clean'; robot.phase = 'run'; robot.report(); await tick();
    await assert.rejects(service.cleanRooms(deviceId, [rooms.roomsOf(deviceId)[0].key]), /already cleaning/);
    assert.equal(robot.sent.length, 0);
  });

  it('ends a job it holds paused on its dock before starting the rooms: it ignores a new job until then', async () => {
    robot.appJob(['7']); await tick();
    const [k] = rooms.roomsOf(deviceId);
    rooms.nameRoom(deviceId, k.key, 'Kitchen');
    robot.cycle = 'clean'; robot.phase = 'charge'; robot.report(); await tick();
    // Sent home part way: full, and not counting down to carry on.
    robot.emit('message', 'shadow', Buffer.from(JSON.stringify({ state: { reported: { batPct: 100, cleanMissionStatus: { rechrgM: 0 } } } })));
    await tick();
    assert.equal((await link.readStatus('10.0.0.55', { blid: 'BLID', password: 'pw' })).activity, 'paused');
    await service.cleanRooms(deviceId, [k.key]);
    assert.deepEqual(robot.sent.map((c) => c.command), ['stop', 'start']);
    assert.deepEqual((robot.sent[1].regions as { region_id: string }[]).map((r) => r.region_id), ['7']);
  });

  it('says so, and records nothing, when the robot doesn’t set off', async () => {
    robot.appJob(['7']); await tick();
    const [k] = rooms.roomsOf(deviceId);
    rooms.nameRoom(deviceId, k.key, 'Kitchen');
    robot.deaf = true;
    await assert.rejects(service.cleanRooms(deviceId, [k.key]), /didn’t start/);
    const started = db.prepare("SELECT COUNT(*) AS n FROM device_events WHERE device_id = ? AND kind = 'power' AND state = 1").get(deviceId) as { n: number };
    assert.equal(started.n, 0);
  });

  it('ends a job on request, as the app’s End now', async () => {
    robot.cycle = 'clean'; robot.phase = 'stop'; robot.report(); await tick();
    await service.endJob(deviceId);
    assert.deepEqual(robot.sent.map((c) => c.command), ['stop']);
    await assert.rejects(service.endJob(deviceId), /no job to end/);
  });

  it('still knows the job’s rooms after another command and a restart: the start was kept', async () => {
    robot.appJob(['7']); await tick();
    robot.appJob(['9']); await tick();
    const [k, l] = rooms.roomsOf(deviceId);
    rooms.nameRoom(deviceId, k.key, 'Kitchen');
    rooms.nameRoom(deviceId, l.key, 'Living Room');
    robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
    await service.cleanRooms(deviceId, [l.key, k.key]);
    await tick();
    // The iRobot app asks about the dock: the robot's last command is no longer the start.
    robot.lastCommand = { command: 'querydock', initiator: 'rmtApp' };
    robot.phase = 'charge'; robot.report(); await tick();
    // HomeHub restarts: it connects afresh and hears only the query.
    link.closeAll();
    await link.readStatus('10.0.0.55', { blid: 'BLID', password: 'pw' });
    await tick();
    assert.deepEqual(service.vacuumViewOf(deviceId, JSON.stringify({ blid: 'BLID' }))?.job, { whole: false, rooms: ['Living Room', 'Kitchen'] });
    // A job that began long after that start isn't it.
    robot.missionStart += 3600; robot.report(); await tick();
    assert.equal(service.vacuumViewOf(deviceId, JSON.stringify({ blid: 'BLID' }))?.job, null);
  });

  describe('carrying on a job it stopped at home', () => {
    beforeEach(() => { service.setAutoResumeForTests({ waitMs: 0, maxTries: 2 }); });
    /** Out on a job, then home part way for `phase`, then sitting there full. */
    async function stopsAtHome(wentHome: 'hmMidMsn' | 'hmUsrDock') {
      robot.cycle = 'clean'; robot.phase = 'run'; robot.battery = 40; robot.report(); await tick();
      robot.phase = wentHome; robot.report(); await tick();
      robot.phase = 'charge'; robot.battery = 100; robot.report(); await tick();
      robot.sent = [];
    }

    it('carries on, once charged, a job it went home to recharge from, and records it as HomeHub’s', async () => {
      await stopsAtHome('hmMidMsn');
      assert.equal((await link.readStatus('10.0.0.55', { blid: 'BLID', password: 'pw' })).activity, 'paused');
      await service.checkAutoResume();
      assert.deepEqual(robot.sent.map((c) => c.command), ['resume']);
      const last = db.prepare("SELECT state, source, detail FROM device_events WHERE device_id = ? AND kind = 'power' ORDER BY id DESC").get(deviceId) as { state: number; source: string; detail: string };
      assert.deepEqual([last.state, last.source], [1, 'homehub']);
      assert.match(last.detail, /after recharging/);
    });

    it('never carries on a job someone sent home', async () => {
      await stopsAtHome('hmUsrDock');
      await service.checkAutoResume();
      assert.deepEqual(robot.sent, []);
    });

    it('waits for its battery to be full', async () => {
      await stopsAtHome('hmMidMsn');
      robot.battery = 80; robot.report(); await tick();
      await service.checkAutoResume();
      assert.deepEqual(robot.sent, []);
    });

    it('stays out of it when turned off', async () => {
      rooms.setAutoResume(deviceId, false);
      await stopsAtHome('hmMidMsn');
      await service.checkAutoResume();
      assert.deepEqual(robot.sent, []);
      rooms.setAutoResume(deviceId, true);
    });

    it('tries twice a job, then leaves it to a person', async () => {
      await stopsAtHome('hmMidMsn');
      robot.deaf = true;
      await service.checkAutoResume();
      await service.checkAutoResume();
      await service.checkAutoResume();
      await service.checkAutoResume();
      assert.deepEqual(robot.sent.map((c) => c.command), ['resume', 'resume']);
    });
  });

  describe('on a schedule', () => {
    let server: import('node:http').Server;
    let url = '';
    const KEY = 'rooms-test-internal-key';
    const run = (body: Record<string, unknown>) => fetch(`${url}/internal/devices/${deviceId}/execute`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': KEY }, body: JSON.stringify({ state: true, label: 'Vacuum Mon, Wed, Fri', ...body }),
    }).then(async (r) => ({ status: r.status, body: await r.json() as any }));
    /** Two named rooms, the robot docked with no job, known off a while. */
    const twoRooms = async () => {
      robot.appJob(['7']); await tick();
      robot.appJob(['9']); await tick();
      const [k, l] = rooms.roomsOf(deviceId);
      rooms.nameRoom(deviceId, k.key, 'Kitchen');
      rooms.nameRoom(deviceId, l.key, 'Living Room');
      robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
      (await import('../kasa/device.cache')).noteState(deviceId, false, Date.now() - 60_000);
      return { kitchen: k.key, living: l.key };
    };

    before(async () => {
      process.env.INTERNAL_API_KEY = KEY;
      const express = (await import('express')).default;
      const { internalRouter } = await import('../routes/internal');
      const app = express();
      app.use(express.json());
      app.use('/internal', internalRouter);
      await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
      url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    after(async () => { await new Promise<void>((ok) => server.close(() => ok())); });

    it('cleans its rooms in order, recorded as the schedule', async () => {
      const { kitchen, living } = await twoRooms();
      const r = await run({ rooms: [living, kitchen] });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.rooms, ['Living Room', 'Kitchen']);
      assert.deepEqual((robot.sent.at(-1)!.regions as { region_id: string }[]).map((x) => x.region_id), ['9', '7']);
      await tick();
      const events = db.prepare("SELECT source, detail FROM device_events WHERE device_id = ? AND kind = 'power' AND state = 1").all(deviceId) as { source: string; detail: string }[];
      assert.deepEqual(events, [{ source: 'schedule', detail: 'Vacuum Mon, Wed, Fri' }]);
    });

    it('cleans the whole house with no rooms, ending a job it held paused first', async () => {
      await twoRooms();
      robot.cycle = 'clean'; robot.phase = 'charge'; robot.report(); await tick();
      robot.emit('message', 'shadow', Buffer.from(JSON.stringify({ state: { reported: { batPct: 100, cleanMissionStatus: { rechrgM: 0 } } } })));
      await tick();
      const r = await run({});
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.rooms, []);
      assert.deepEqual(robot.sent.map((c) => c.command), ['stop', 'start']);
      assert.equal(robot.sent[1].regions, undefined, 'a plain start: the whole house');
    });

    it('leaves out a room forgotten since, and cleans nothing when none is left', async () => {
      const { kitchen, living } = await twoRooms();
      rooms.removeRoom(deviceId, living);
      const r = await run({ rooms: [living, kitchen] });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.rooms, ['Kitchen']);
      assert.equal(r.body.missing, 1);

      robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
      robot.sent.length = 0;
      rooms.removeRoom(deviceId, kitchen);
      const none = await run({ rooms: [living, kitchen] });
      assert.equal(none.status, 503);
      assert.match(none.body.error, /None of this schedule’s rooms/);
      assert.equal(robot.sent.length, 0, 'not the whole house instead');
    });

    it('leaves a robot already out on a job to it', async () => {
      const { kitchen } = await twoRooms();
      robot.cycle = 'clean'; robot.phase = 'run'; robot.report(); await tick();
      const r = await run({ rooms: [kitchen] });
      assert.equal(r.status, 200);
      assert.equal(r.body.skipped, true);
      assert.equal(robot.sent.length, 0);
    });

    it('says so when the robot doesn’t set off', async () => {
      await twoRooms();
      robot.deaf = true;
      const r = await run({});
      assert.equal(r.status, 503);
      assert.match(r.body.error, /didn’t start/);
    });
  });

  it('won’t clean a room that hasn’t been named', async () => {
    robot.appJob(['7']); await tick();
    assert.throws(() => rooms.jobFor(deviceId, [rooms.roomsOf(deviceId)[0].key]), /isn’t known/);
  });

  describe('by voice and in Chat', () => {
    beforeEach(async () => {
      robot.appJob(['7']); await tick();
      robot.appJob(['9']); await tick();
      robot.appJob(['12']); await tick();
      const [k, l, b] = rooms.roomsOf(deviceId);
      rooms.nameRoom(deviceId, k.key, 'Kitchen');
      rooms.nameRoom(deviceId, l.key, 'Living Room');
      rooms.nameRoom(deviceId, b.key, 'Breakfast Room');
      robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
      robot.sent = [];
    });

    const regionsSent = () => (robot.sent.at(-1)?.regions as { region_id: string }[] | undefined)?.map((r) => r.region_id);

    it('"vacuum the kitchen"', async () => {
      const r = await voice.runVacuumCommand('Vacuum the kitchen');
      assert.equal(r?.response, 'Cleaning the Kitchen.');
      assert.deepEqual(regionsSent(), ['7']);
    });

    it('"clean the breakfast room and the living room", in that order', async () => {
      const r = await voice.runVacuumCommand('clean the breakfast room and the living room');
      assert.equal(r?.response, 'Cleaning the Breakfast Room and Living Room.');
      assert.deepEqual(regionsSent(), ['12', '9']);
    });

    it('"have the robot clean the living room"', async () => {
      await voice.runVacuumCommand('have the robot clean the living room please');
      assert.deepEqual(regionsSent(), ['9']);
    });

    it('掃廚房, in Cantonese, answered in Cantonese', async () => {
      const r = await voice.runVacuumCommand('掃廚房啦');
      assert.equal(r?.response, '而家去掃廚房。');
      assert.deepEqual(r?.said, { lang: 'yue' });
      assert.deepEqual(regionsSent(), ['7']);
    });

    it('打扫厨房和客厅, in Mandarin with simplified characters', async () => {
      const r = await voice.runVacuumCommand('打扫厨房和客厅');
      assert.equal(r?.lang, 'zh');
      assert.deepEqual(regionsSent(), ['7', '9']);
    });

    it('hút bụi nhà bếp, in Vietnamese, accents or not', async () => {
      const r = await voice.runVacuumCommand('hút bụi nhà bếp');
      assert.equal(r?.response, 'Đang hút bụi nhà bếp.');
      robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
      await voice.runVacuumCommand('hut bui phong khach');
      assert.deepEqual(regionsSent(), ['9']);
    });

    it('"vacuum the whole house" is a plain start', async () => {
      const r = await voice.runVacuumCommand('vacuum the whole house');
      assert.match(r!.response, /whole house/);
      assert.equal(robot.sent.at(-1)?.command, 'start');
      assert.equal(robot.sent.at(-1)?.regions, undefined);
    });

    it('hút bụi cả nhà, the whole house in Vietnamese, isn’t read as a room "cả" with a polite "nha"', async () => {
      robot.cycle = 'none'; robot.phase = 'charge'; robot.report(); await tick();
      const r = await voice.runVacuumCommand('hút bụi cả nhà nha');
      assert.ok(r, 'understood');
      assert.equal(robot.sent.at(-1)?.command, 'start');
      assert.equal(robot.sent.at(-1)?.regions, undefined);
    });

    it('leaves anything else for the other rules: a room it doesn’t have, or a light', async () => {
      assert.equal(await voice.runVacuumCommand('clean the garage'), null);
      assert.equal(await voice.runVacuumCommand('turn on the kitchen light'), null);
      assert.equal(await voice.runVacuumCommand('what time is it'), null);
      assert.equal(robot.sent.length, 0);
    });

    it('says the robot is busy rather than replacing its job', async () => {
      robot.cycle = 'clean'; robot.phase = 'run'; robot.report(); await tick();
      const r = await voice.runVacuumCommand('vacuum the kitchen');
      assert.match(r!.response, /already cleaning/);
      assert.equal(robot.sent.length, 0);
    });

    it('the chat models’ tool lists the rooms when a name doesn’t fit', async () => {
      const r = await voice.cleanRoomsByName('Garage');
      assert.ok('error' in r && /Breakfast Room, Kitchen, Living Room|Kitchen/.test(r.error));
      const ok = await voice.cleanRoomsByName('Kitchen, Living Room');
      assert.ok('success' in ok);
      assert.deepEqual(regionsSent(), ['7', '9']);
    });
  });

  it('reads a room job from what the robot reports', () => {
    assert.deepEqual(protocol.roomJobOf({ lastCommand: { command: 'start', pmap_id: 'M', user_pmapv_id: 'V', regions: [{ region_id: 3, type: 'rid' }] } }),
      { pmapId: 'M', versionId: 'V', regions: [{ id: '3', type: 'rid' }] });
    assert.equal(protocol.roomJobOf({ lastCommand: { command: 'dock' } }), null);
    assert.equal(protocol.roomJobOf({ lastCommand: { command: 'start' } }), null);
  });
});
