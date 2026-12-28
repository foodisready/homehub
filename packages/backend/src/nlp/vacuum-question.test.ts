/**
 * "What rooms does the vacuum know?", "what's the vacuum doing?", in four languages: read, answered from
 * the rooms the robot learnt and what it reports, and never taken for a command. Temp DB; no robot is
 * connected, so nothing is started.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-vacuum-question-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');
process.env.OLLAMA_URL = 'http://127.0.0.1:1';

import { getDb } from '../db';
import { readVacuumQuestion, roomsAnswer, runVacuumQuestion, statusAnswer } from './vacuum-question';
import { readVacuumCommand } from './vacuum-rooms';
import { readBatteryQuestion } from './battery-question';
import { processMessage } from './nlp.service';
import type { VacuumView } from '../roomba/service';

const room = (id: string, name: string | null) => ({ key: `m1:${id}`, pmapId: 'm1', id, type: 'rid', name, seenAt: '2026-12-01T10:00:00Z' });

before(() => {
  const config = { blid: 'B1', password: 'x', rooms: [room('1', 'Kitchen'), room('2', 'Living Room'), room('3', 'Master Closet'), room('4', null)] };
  getDb().prepare('INSERT INTO devices (alias, ip, room, driver_type, driver_config) VALUES (?, ?, ?, ?, ?)')
    .run('Roomba', '127.0.0.6', 'Kitchen', 'roomba', JSON.stringify(config));
  getDb().prepare('INSERT INTO devices (alias, ip, room, driver_type) VALUES (?, ?, ?, ?)').run('Kitchen light', '127.0.0.7', 'Kitchen', 'kasa');
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

const view = (over: Partial<VacuumView>): VacuumView => ({
  activity: 'docked', cleaning: false, jobOpen: false, onDock: true, stoppedAfterEmptying: false,
  battery: 100, binFull: false, error: null, job: null, autoResume: true, ...over,
});

describe('Asking about the robot vacuum', () => {
  it('reads which rooms it knows, in each language', () => {
    for (const t of ['what rooms does the vacuum know?', 'Which rooms has the vacuum learned?', 'what rooms can the vacuum clean',
      'list the vacuum rooms', 'show me the robot vacuum’s rooms', '吸塵機識邊啲房？', '掃地機識掃邊啲房', '扫地机认识哪些房间？',
      '扫地机可以打扫哪些房间', 'Robot hút bụi biết những phòng nào?']) assert.equal(readVacuumQuestion(t)?.asked, 'rooms', t);
    assert.equal(readVacuumQuestion('吸塵機識邊啲房？')?.lang, 'yue');
    assert.equal(readVacuumQuestion('扫地机认识哪些房间？')?.lang, 'zh');
    assert.equal(readVacuumQuestion('吸尘机认识哪些房间', 'zh')?.lang, 'zh', 'the language the speaker heard');
    // 識 and 啲 are Cantonese words: they win over a recogniser that labelled it Mandarin (language/lang.ts).
    assert.equal(readVacuumQuestion('掃地機識邊啲房', 'zh')?.lang, 'yue');
    assert.equal(readVacuumQuestion('Robot hút bụi biết những phòng nào?')?.lang, 'vi');
  });

  it('reads what it’s doing, in each language', () => {
    for (const t of ['What’s the vacuum doing?', 'where is the vacuum', 'is the vacuum done?', 'Is the roomba cleaning?',
      'which rooms is the vacuum cleaning?', 'vacuum battery?', 'the vacuum’s status', 'is the vacuum’s bin full?', 'has the vacuum finished',
      'is the robot stuck?', '掃地機做緊咩？', '掃地機喺邊呀', '扫地机在哪里？', '吸塵機有幾多電', '掃地機掃完未', '扫地机扫完了吗',
      '掃地機而家掃緊邊間房？', '扫地机的尘盒满了吗', 'robot hút bụi đang làm gì?', 'Robot hút bụi ở đâu?', 'robot hút bụi còn bao nhiêu pin?',
      'robot hút bụi xong chưa']) assert.equal(readVacuumQuestion(t)?.asked, 'status', t);
  });

  it('leaves commands and other questions alone', () => {
    for (const t of ['vacuum the kitchen', 'clean the breakfast room and the living room', 'vacuum the whole house', 'send the vacuum home',
      'turn off the vacuum', 'start the vacuum', 'pause the vacuum', 'is the vacuum on?', 'how do I clean rooms with the vacuum?',
      'how do I add a robot vacuum', '掃廚房', '打扫厨房', '叫掃地機返去充電', '掃地機返去充電啦', '吸塵機開咗未', 'hút bụi nhà bếp',
      'cho robot về sạc', 'which batteries are low?', 'what rooms are the lights on in', 'is the kitchen light on']) {
      assert.equal(readVacuumQuestion(t), null, t);
    }
    // Its own questions aren't commands or battery questions either.
    for (const t of ['what rooms does the vacuum know?', '吸塵機識邊啲房？', 'vacuum battery?']) {
      assert.equal(readBatteryQuestion(t), null, t);
    }
    assert.equal(readVacuumCommand('what rooms can the vacuum clean'), null);
  });

  it('lists the named rooms, says how many wait for a name, and how to use them', () => {
    const robot = { alias: 'Roomba', named: ['Kitchen', 'Living Room', 'Master Closet'], waiting: 1 };
    assert.equal(roomsAnswer(robot, 'en'), 'Roomba knows 3 rooms: Kitchen, Living Room and Master Closet. One more is waiting for a name on its row on the dashboard. Say “vacuum the kitchen”, or several rooms in the order to clean them.');
    assert.equal(roomsAnswer(robot, 'yue'), '掃地機識3間房：廚房、客廳同Master Closet。仲有1間等緊你喺主頁改名。講「掃廚房」，或者照次序講幾間房。');
    assert.equal(roomsAnswer(robot, 'yue', true), '掃地機識3間房：廚房、客廳同另外1間。仲有1間等緊你喺主頁改名。', 'a Chinese voice can’t say English names');
    assert.equal(roomsAnswer(robot, 'zh', true), '扫地机认识3个房间：厨房、客厅和另外1间。还有1个在等你在主页命名。');
    assert.match(roomsAnswer(robot, 'vi'), /^Robot hút bụi biết 3 phòng: nhà bếp, phòng khách và Master Closet\./);
    assert.match(roomsAnswer({ alias: 'Roomba', named: [], waiting: 0 }, 'en'), /^Roomba hasn't learned any rooms yet\. .*iRobot app/);
  });

  it('says what it’s doing, as its row does', () => {
    const r = (v: Partial<VacuumView> | null) => ({ alias: 'Roomba', view: v ? view(v) : null });
    assert.equal(statusAnswer(r({ activity: 'cleaning', cleaning: true, onDock: false, jobOpen: true, battery: 64, job: { whole: false, rooms: ['Kitchen', 'Living Room'] } }), 'en'),
      'Roomba is cleaning the Kitchen and Living Room. Battery 64%.');
    assert.equal(statusAnswer(r({ activity: 'cleaning', cleaning: true, onDock: false, jobOpen: true, battery: 64, job: { whole: true, rooms: [] } }), 'yue'),
      '掃地機掃緊成間屋。電量64%。');
    assert.equal(statusAnswer(r({ activity: 'docked', battery: 88, binFull: true, error: 'Bin full' }), 'en'), 'Roomba is home, charging. Battery 88%. Its bin is full.');
    assert.equal(statusAnswer(r({ activity: 'docked', battery: 100 }), 'zh'), '扫地机在充电座上。电量100%。');
    assert.equal(statusAnswer(r({ activity: 'stuck', onDock: false, battery: 40, error: 'Path blocked' }), 'en'), 'Roomba is stuck: Path blocked. Battery 40%.');
    assert.equal(statusAnswer(r({ activity: 'paused', onDock: true, jobOpen: true, battery: 90, job: { whole: false, rooms: ['Kitchen'] } }), 'en'),
      'Roomba is home with a job paused (the Kitchen). Select Resume on its row on the dashboard to carry on. Battery 90%.');
    assert.equal(statusAnswer(r({ activity: 'recharging', cleaning: true, jobOpen: true, battery: 20, job: { whole: false, rooms: ['Kitchen'] } }), 'vi'),
      'Robot hút bụi đang về sạc, sạc xong sẽ tiếp tục hút nhà bếp. Pin 20%.');
    assert.equal(statusAnswer(r(null), 'en'), 'HomeHub isn\'t connected to Roomba right now, so I can\'t tell what it\'s doing.');
  });

  it('answers from this home’s robot, and only reads', async () => {
    const rooms = await runVacuumQuestion('what rooms does the vacuum know?', 'user:1');
    assert.match(rooms!.response, /^Roomba knows 3 rooms: Kitchen, Living Room and Master Closet\. One more/);
    assert.equal(rooms!.actions[0].tool, 'vacuum_rooms');
    const status = await runVacuumQuestion('掃地機做緊咩？', 'voice', 'yue');
    assert.equal(status!.response, '而家連唔到掃地機，所以唔知佢做緊咩。', 'no robot connected in the test');
    assert.equal(await runVacuumQuestion('turn on the kitchen light', 'user:1'), null);
  });

  it('is answered in Chat by HomeHub itself, not the AI', async () => {
    const r = await processMessage('which rooms has the vacuum learned?', [], 'user:1', 'admin');
    assert.match(r.response, /^Roomba knows 3 rooms/);
    assert.equal(r.actions[0]?.tool, 'vacuum_rooms');
    const yue = await processMessage('吸塵機識邊啲房？', [], 'user:1', 'admin');
    assert.match(yue.response, /^掃地機識3間房：廚房、客廳同Master Closet。/);
  });
});
