/**
 * How the week went (week.ts): each person's mornings and usual time, a run of late mornings noticed, the
 * reminders answered, tai chi done, and the weekly note sent once at its time. Temp DB, a fixed "now".
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-week-test-'));

let db: Database.Database;
let w: typeof import('./week');
let c: typeof import('./checkin');
const told: { title: string; body: string }[] = [];

// Sunday 13 December 2026, 7:30 PM.
const NOW = new Date(2026, 11, 13, 19, 30);
const at = (daysBack: number, h: number, min = 0) => new Date(2026, 11, 13 - daysBack, h, min);
const iso = (d: Date) => d.toISOString();
const switched = (d: Date) => db.prepare("INSERT INTO device_events (device_id, device_alias, kind, state, source, at) VALUES (1, 'Kitchen light', 'power', 1, 'outside', ?)").run(iso(d));

describe('the week at home', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    c = await import('./checkin');
    w = await import('./week');
    w.setWeekTellForTests(async (title, body) => { told.push({ title, body }); });
    db.prepare("INSERT INTO devices (id, alias, ip, driver_type) VALUES (1, 'Kitchen light', '192.0.2.1', 'kasa')").run();
  });
  after(() => { try { db.close(); } catch { /* closed */ } fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => {
    db.exec("DELETE FROM device_events; DELETE FROM homehub_uptime; DELETE FROM checkins; DELETE FROM reminders; DELETE FROM movement_times; DELETE FROM settings WHERE key LIKE 'family_week%';");
    told.length = 0;
    // HomeHub running all along.
    db.prepare('INSERT INTO homehub_uptime (started_at, last_seen) VALUES (?, ?)').run(iso(at(40, 0)), iso(NOW));
  });

  it('knows each morning, the usual time from the weeks before, and a run of late mornings', () => {
    c.saveCheckin({ name: '嫲嫲', from: '05:00', by: '11:00', devices: null, motion: null, appUsers: null, voice: true, water: true });
    for (let i = 7; i < 28; i++) switched(at(i, 7, 10));            // the three weeks before: up at 7:10
    // This week (Monday 7 to Sunday 13): usual twice, then late on Wednesday, Thursday and Saturday, and no sign by 11 on Friday.
    for (const [back, h, m] of [[6, 7, 5], [5, 7, 20], [4, 8, 30], [3, 9, 0], [1, 8, 45], [0, 7, 0]] as const) switched(at(back, h, m));
    const p = w.weekSummary(NOW).people[0];
    assert.equal(p.name, '嫲嫲');
    assert.equal(p.usual, '07:10');
    assert.equal(p.mornings.length, 7);
    assert.equal(p.mornings[0].day, '2026-12-07');
    assert.deepEqual(p.lateDays, ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
    assert.deepEqual(p.noSign, ['2026-12-11']);
    const lines = w.noteLines(w.weekSummary(NOW));
    assert.match(lines[0], /^嫲嫲 was usually up by 7:10\s?AM \(seen 6 of 7 mornings\)\.$/);
    assert.match(lines[1], /^嫲嫲 was up later than usual on 4 days \(Wed, Thu, Fri, Sat\)\. Maybe give them a call\.$/);
  });

  it('doesn\'t count a morning still going, or one HomeHub was off for', () => {
    c.saveCheckin({ name: 'Mom', from: '05:00', by: '11:00', devices: null, motion: null, appUsers: null, voice: true, water: true });
    const morning = new Date(2026, 11, 13, 9, 0);
    assert.equal(w.weekSummary(morning).people[0].mornings.at(-1)!.day, '2026-12-12', 'today is still going: the week ends yesterday');
    // Running a month ago only: off all this week.
    db.exec('DELETE FROM homehub_uptime');
    db.prepare('INSERT INTO homehub_uptime (started_at, last_seen) VALUES (?, ?)').run(iso(at(40, 0)), iso(at(30, 0)));
    const p = w.weekSummary(NOW).people[0];
    assert.ok(p.mornings.every((m) => m.homehubOff));
    assert.deepEqual(p.noSign, [], 'no sign while HomeHub was off says nothing');
    assert.equal(p.usual, null, 'too little to go on');
  });

  it('adds the reminders answered and tai chi done', () => {
    const r = Number(db.prepare("INSERT INTO reminders (text, at_time) VALUES ('Take your blood pressure pill', '08:00')").run().lastInsertRowid);
    const ask = db.prepare('INSERT INTO reminder_asks (reminder_id, day, first_at, last_at, answer) VALUES (?, ?, ?, ?, ?)');
    for (const [day, answer] of [['2026-12-08', 'yes'], ['2026-12-09', 'yes'], ['2026-12-10', null], ['2026-12-01', 'yes']] as const) ask.run(r, day, iso(NOW), iso(NOW), answer);
    const t = Number(db.prepare("INSERT INTO movement_times (name, at_time, routine, speaker, lang) VALUES ('爺爺', '16:00', 'seated-stretch', 'Kitchen', 'yue')").run().lastInsertRowid);
    const inv = db.prepare('INSERT INTO movement_invites (time_id, day, first_at, last_at, asks, answer, started) VALUES (?, ?, ?, ?, 1, ?, ?)');
    inv.run(t, '2026-12-11', iso(NOW), iso(NOW), 'yes', 1);
    inv.run(t, '2026-12-12', iso(NOW), iso(NOW), 'no', 0);
    const week = w.weekSummary(NOW);
    assert.deepEqual(week.reminders, [{ id: r, text: 'Take your blood pressure pill', asked: 3, yes: 2, no: 0, noAnswer: 1 }], 'only this week\'s');
    assert.deepEqual(week.movement.map((m) => [m.name, m.routineName, m.asked, m.done]), [['爺爺', 'Seated Tai Chi and Stretches', 2, 1]]);
    assert.deepEqual(w.noteLines(week), [
      '爺爺: Seated Tai Chi and Stretches done on 1 of 2 days.',
      '“Take your blood pressure pill”: answered yes on 2 of 3 days.',
    ]);
  });

  it('sends the note once, at its day and time, only when turned on', async () => {
    c.saveCheckin({ name: 'Mom', from: '05:00', by: '11:00', devices: null, motion: null, appUsers: null, voice: true, water: true });
    assert.equal(await w.checkNote(NOW), false, 'off to start');
    assert.throws(() => w.saveNoteSettings({ at: '7pm' }), w.WeekNoteError);
    w.saveNoteSettings({ enabled: true, day: 0, at: '19:00' });
    assert.equal(await w.checkNote(new Date(2026, 11, 13, 18, 59)), false, 'not yet');
    assert.equal(await w.checkNote(NOW), true);
    assert.equal(told.length, 1);
    assert.equal(told[0].title, 'This week at home with Mom');
    assert.equal(await w.checkNote(new Date(2026, 11, 13, 19, 45)), false, 'once');
    assert.equal(await w.checkNote(new Date(2026, 11, 14, 19, 30)), false, 'only on its day');
  });
});
