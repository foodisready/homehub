/**
 * "Undo that" and follow-ups, against a temp SQLite DB with a stubbed driver: what's read as one, and what
 * each does after a command at a speaker or in a person's Chat.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-undo-test-'));

let db: Database.Database;
let u: typeof import('./undo');
let commands: typeof import('./commands');
let activity: typeof import('../activity/activity');
let journal: typeof import('../activity/undo-journal');
const calls: { ip: string; state: boolean }[] = [];

describe('undo and follow-ups', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    const { getDriver } = await import('../drivers/registry');
    getDriver('kasa').setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
    u = await import('./undo');
    commands = await import('./commands');
    activity = await import('../activity/activity');
    journal = await import('../activity/undo-journal');
    const add = db.prepare('INSERT INTO devices (alias, ip, nicknames) VALUES (?, ?, ?)');
    add.run('Kitchen lights', '10.0.0.1', '["廚房燈","đèn bếp"]');
    add.run('Porch light', '10.0.0.2', '["門口燈","đèn hiên"]');
    add.run('Office lamp', '10.0.0.3', null);
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => {
    calls.length = 0;
    journal.clearJournalsForTests();
    db.exec('DELETE FROM device_events');
    db.prepare('UPDATE devices SET override_state = NULL, override_until = NULL, timer_off_at = NULL').run();
  });

  /** A command at the kitchen speaker. */
  const atKitchen = (text: string, command = String(Math.random())) =>
    activity.withActivity({ source: 'voice', undo: 'voice:Kitchen', command }, () => commands.runPowerCommand(text));
  const follow = (text: string, key = 'voice:Kitchen', lang: 'en' | 'yue' | 'zh' | 'vi' | null = null) => u.runFollowUp(text, key, lang);

  describe('reading', () => {
    const read = (t: string) => u.readFollowUp(t);
    it('reads undo in each language, after "no" or "that\'s wrong"', () => {
      for (const t of ['undo', 'Undo that.', 'no, undo that', "That's wrong, put it back", 'change it back please', 'revert that',
        '唔係呀，返返轉頭', '還原', '返轉頭啦', '不对，恢复', '撤销', '取消刚才的', 'không phải, trả lại', 'Trả lại như cũ đi', 'hoàn tác']) {
        assert.deepEqual(read(t), { kind: 'undo' }, t);
      }
    });
    it('reads a length of time alone as a timer', () => {
      assert.deepEqual(read('for 20 minutes'), { kind: 'timer', minutes: 20 });
      assert.deepEqual(read('an hour'), { kind: 'timer', minutes: 60 });
      assert.deepEqual(read('半個鐘'), { kind: 'timer', minutes: 30 });
      assert.deepEqual(read('二十分钟'), { kind: 'timer', minutes: 20 });
      assert.deepEqual(read('hai mươi phút'), { kind: 'timer', minutes: 20 });
      assert.deepEqual(read('開返半個鐘'), { kind: 'timer', minutes: 30 });
      assert.deepEqual(read('個半鐘'), { kind: 'timer', minutes: 90 });
    });
    it('reads another one too, and "not that one"', () => {
      assert.deepEqual(read('and the porch light too'), { kind: 'also', name: 'porch light' });
      assert.deepEqual(read('the porch light too'), { kind: 'also', name: 'porch light' });
      assert.deepEqual(read('仲有門口燈'), { kind: 'also', name: '門口燈' });
      assert.deepEqual(read('还有门口灯'), { kind: 'also', name: '门口灯' });
      assert.deepEqual(read('cả đèn hiên nữa'), { kind: 'also', name: 'đèn hiên' });
      assert.deepEqual(read('not that one, the porch light'), { kind: 'instead', name: 'porch light' });
      assert.deepEqual(read('唔係呢個，門口燈'), { kind: 'instead', name: '門口燈' });
      assert.deepEqual(read('không phải cái đó, đèn hiên'), { kind: 'instead', name: 'đèn hiên' });
    });
    it('leaves commands, questions and "later" alone', () => {
      for (const t of ['皇帝燈二十分鐘', '屋企晃凳十五分鐘', '書房燈十五分鐘', 'đèn vua hai mươi phút', 'turn on the kitchen lights', "what's the weather", '開廚房燈半個鐘', 'tắt đèn bếp 10 phút nữa', '十分鐘後',
        'go back', 'cancel', '取消', 'no', '唔係', 'không phải', 'turn off the kitchen lights in 20 minutes']) {
        assert.equal(read(t), null, t);
      }
    });
  });

  it('undoes the last command at the same speaker, once, and says what it put back', async () => {
    await atKitchen('turn on kitchen lights');
    assert.deepEqual(calls, [{ ip: '10.0.0.1', state: true }]);
    assert.equal((await follow('undo that', 'voice:Bedroom'))!.response, "There's nothing to undo.", 'another speaker');
    const done = await follow('undo that');
    assert.equal(done!.response, 'OK, I put Kitchen lights back.');
    assert.deepEqual(calls.at(-1), { ip: '10.0.0.1', state: false });
    assert.equal((await follow('undo that'))!.response, "There's nothing to undo.", "undo isn't undone in turn");
    assert.equal(calls.length, 2);
  });

  it('answers in the language asked, with the name in it', async () => {
    await atKitchen('turn on kitchen lights');
    assert.equal((await follow('唔係呀，返返轉頭', 'voice:Kitchen', 'yue'))!.response, '好，廚房燈已經還原。');
    await atKitchen('turn on kitchen lights');
    assert.equal((await follow('không phải, trả lại', 'voice:Kitchen', 'vi'))!.response, 'Được, đã trả đèn bếp lại như cũ.');
  });

  it("leaves what something else switched since", async () => {
    await atKitchen('turn on kitchen lights');
    await activity.withActivity({ source: 'app' }, () => commands.runPowerCommand('turn off kitchen lights'));
    await activity.withActivity({ source: 'app' }, () => commands.runPowerCommand('turn on kitchen lights'));
    const done = await follow('undo');
    assert.equal(done!.response, 'Something else switched Kitchen lights since, so I left it alone.');
    assert.deepEqual(calls.at(-1), { ip: '10.0.0.1', state: true });
  });

  it('a new command replaces the last; one that changed nothing does not', async () => {
    await atKitchen('turn on kitchen lights');
    await atKitchen('turn on office lamp');
    await atKitchen('turn on office lamp');   // already on: nothing switched
    await follow('undo');
    assert.deepEqual(calls.at(-1), { ip: '10.0.0.3', state: false });
    assert.equal(calls.filter((c) => c.ip === '10.0.0.1').length, 1, 'the kitchen stays on');
  });

  it('puts a timer on what was just switched', async () => {
    await atKitchen('turn on kitchen lights');
    const done = await follow('for 20 minutes');
    assert.equal(done!.response, 'Turned on Kitchen lights for 20 minutes.');
    const row = db.prepare("SELECT timer_off_at FROM devices WHERE alias = 'Kitchen lights'").get() as { timer_off_at: string | null };
    assert.ok(row.timer_off_at);
    await atKitchen('turn on kitchen lights', 'x');
    assert.match((await follow('半個鐘', 'voice:Kitchen', 'yue'))!.response, /^開咗廚房燈，/);
  });

  it('does the same for another, or that one instead', async () => {
    await atKitchen('turn on kitchen lights');
    const also = await follow('and the porch light too');
    assert.equal(also!.response, 'Turned on Porch light.');
    assert.deepEqual(calls.at(-1), { ip: '10.0.0.2', state: true });

    calls.length = 0;
    await atKitchen('turn on office lamp');
    const instead = await follow('not that one, the porch light');
    // The one named is found and switched first, so nothing is undone for a name it doesn't know.
    assert.deepEqual(calls, [{ ip: '10.0.0.3', state: true }, { ip: '10.0.0.2', state: true }, { ip: '10.0.0.3', state: false }]);
    assert.match(instead!.response, /^OK, I put Office lamp back\./);
  });

  it('leaves a follow-up with nothing recent, or no name it knows, to the rules', async () => {
    assert.equal(await follow('and the porch light too'), null);
    assert.equal(await follow('for 20 minutes'), null);
    await atKitchen('turn on kitchen lights');
    assert.equal(await follow('and the moon too'), null);
    assert.equal(await u.runFollowUp('undo', undefined), null, 'no key: not a speaker or Chat');
  });

  it("follows up only the last command, if none since wasn't understood; undo still works", async () => {
    await atKitchen('turn on kitchen lights');
    journal.noteMiss('voice:Kitchen');
    assert.equal(await follow('for 20 minutes'), null);
    assert.equal(await follow('and the porch light too'), null);
    assert.equal((await follow('undo'))!.response, 'OK, I put Kitchen lights back.');
  });

  it('forgets a command after 2 minutes', () => {
    const change = { deviceId: 1, alias: 'Kitchen lights', before: false, after: true, eventId: 1, source: 'voice', detail: null };
    journal.noteChange('voice:Kitchen', 'c', change, 1_000_000);
    assert.ok(journal.lastSwitched('voice:Kitchen', u.FOLLOW_UP_WINDOW_MS, 1_000_000 + 119_000));
    assert.equal(journal.lastSwitched('voice:Kitchen', u.FOLLOW_UP_WINDOW_MS, 1_000_000 + 121_000), null);
  });
});
