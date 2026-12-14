/**
 * "Is the garage closed?", 車房門閂咗未？, 车库门关了吗？, "Cửa ga-ra đóng chưa?": answered from set states
 * against a temp DB, in the language asked, and never read as a command. Modules load in before(),
 * after DB_PATH is set.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-state-question-test-'));

let db: Database.Database;
let sq: typeof import('./state-question');
let native: typeof import('./native-commands');
let cache: Map<number, unknown>;
const ids: Record<string, number> = {};

const set = (alias: string, state: boolean | 'offline') =>
  cache.set(ids[alias], { state: state === true, online: state !== 'offline', wattage: null, lastPolled: new Date() });

describe('Is the garage closed?', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    sq = await import('./state-question');
    native = await import('./native-commands');
    cache = (await import('../kasa/device.cache')).getAllCachedStates() as Map<number, unknown>;
    const add = (alias: string, state: boolean | 'offline', extra: { room?: string; driver?: string; nicknames?: string[] } = {}) => {
      ids[alias] = Number(db.prepare('INSERT INTO devices (alias, ip, room, driver_type, nicknames) VALUES (?, ?, ?, ?, ?)')
        .run(alias, `10.0.0.${Object.keys(ids).length + 1}`, extra.room ?? null, extra.driver ?? 'kasa', JSON.stringify(extra.nicknames ?? [])).lastInsertRowid);
      set(alias, state);
    };
    // As on the Pi, 2026-11-29.
    add('Garage Left', false, { room: 'Garage', driver: 'meross',
      nicknames: ['Garage doors', 'cửa ga-ra bên trái', 'cửa nhà xe bên trái', 'cửa ga-ra', 'cửa nhà xe', '左邊車房門', '車房門', '左边车库门', '车库门'] });
    add('Garage driveway lamps', true, { room: 'Garage', driver: 'shelly' });
    add('Yoda Cam', true, { room: 'Garage', driver: 'wyze' });
    add('Kitchen ceiling lights', true, { room: 'Kitchen', nicknames: ['廚房燈', 'đèn bếp'] });
    add('Oil painting lamps', false, { room: 'Living room', nicknames: ['客廳燈', '油畫燈'] });
    add('Living room lamp', false, { room: 'Living room', nicknames: ['客廳燈'] });
    add('Hallway lamp', 'offline', { nicknames: ['走廊燈', 'đèn hành lang'] });
  });

  after(() => {
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const say = (q: string, heard: 'yue' | 'zh' | 'vi' | 'en' | null = null) => sq.answerStateQuestion(q, heard)?.response ?? null;

  it('answers the garage door closed, in each language, with nothing to offer', () => {
    set('Garage Left', false);
    assert.equal(say('Is the garage closed?'), 'Garage Left is closed.');
    assert.equal(say('is the garage door open'), 'Garage Left is closed.');
    assert.equal(say('Did I close the garage?'), 'Garage Left is closed.');
    assert.equal(say('did we leave the garage door open?'), 'Garage Left is closed.');
    assert.equal(say('車房門閂咗未？'), '左邊車房門閂咗。');
    assert.equal(say('有冇閂車房門呀'), '左邊車房門閂咗。');
    assert.equal(say('车库门关了吗'), '左边车库门关着。');
    assert.equal(say('Cửa ga-ra đóng chưa?'), 'Cửa ga-ra bên trái đã đóng.');
    assert.equal(say('cua nha xe co dong khong'), 'Cửa nhà xe bên trái đã đóng.');
    assert.equal(sq.answerStateQuestion('車房門閂咗未')?.offer, undefined);
  });

  it('offers to close a garage door found open, never to open one', () => {
    set('Garage Left', true);
    const en = sq.answerStateQuestion('is the garage door closed?')!;
    assert.equal(en.response, 'Garage Left is open. Should I close Garage Left?');
    assert.deepEqual([en.offer!.door, en.offer!.state, en.offer!.deviceIds], [true, false, [ids['Garage Left']]]);
    assert.equal(say('車房門閂咗未'), '左邊車房門開咗。係咪要閂左邊車房門？');
    assert.equal(say('车库门关好了没有'), '左边车库门开着。要关上左边车库门吗？');
    assert.equal(say('cửa ga-ra mở hay đóng'), 'Cửa ga-ra bên trái đang mở. Có phải bạn muốn đóng cửa ga-ra bên trái không?');
    // A speaker that can't listen for the yes is told only what it is.
    const told = sq.answerStateQuestion('is the garage closed', 'en', false)!;
    assert.equal(told.response, 'Garage Left is open.');
    assert.equal(told.offer, undefined);
    set('Garage Left', false);
  });

  it('"is everything closed?" covers the garage door, and offers to close it when open', () => {
    // No alarm signed in here: the garage door alone.
    set('Garage Left', false);
    assert.equal(say('Is everything closed?'), 'Everything\'s closed: the garage door.');
    assert.equal(say('啲門窗閂晒未？'), '全部閂晒：車房門。');
    set('Garage Left', true);
    const r = sq.answerStateQuestion('is anything open?')!;
    assert.match(r.response, /^Open: Garage Left( \(\d+ min\))?\. Should I close Garage Left\?$/);
    assert.deepEqual([r.offer!.door, r.offer!.state, r.offer!.deviceIds], [true, false, [ids['Garage Left']]]);
    assert.match(say('有冇門窗開咗')!, /^開咗：左邊車房門(（\d+分鐘）)?。係咪要閂左邊車房門？$/);
    set('Garage Left', false);
  });

  it('answers lights on or off, and an offline one as not known', () => {
    assert.equal(say('廚房燈開咗未？'), '廚房燈開咗。');
    assert.equal(say('厨房灯开着吗'), '厨房灯开着。');
    assert.equal(say('Đèn bếp bật chưa?'), 'Đèn bếp đang bật.');
    assert.equal(say('đèn bếp có tắt không'), 'Đèn bếp đang bật.');
    assert.equal(say('走廊燈熄咗未'), '連唔到走廊燈，唔知佢開定熄。');
    assert.equal(say('đèn hành lang tắt chưa'), 'Không kết nối được đèn hành lang, nên tôi không biết đang bật hay tắt.');
  });

  it('answers a shared nickname for all its devices, and the longest name in the question', () => {
    assert.equal(say('客廳燈熄咗未'), '客廳燈全部熄咗。');
    set('Living room lamp', true);
    assert.equal(say('客廳燈熄咗未'), '客廳燈開咗，油畫燈熄咗。');
    assert.equal(say('客廳油畫燈開咗未'), '油畫燈熄咗。');
    set('Living room lamp', false);
  });

  it('answers each of several names, a shorter one too (2026-12-14)', () => {
    // đèn hành lang is longer than đèn bếp, which was left out.
    assert.equal(say('đèn bếp và đèn hành lang có bật không'),
      'Đèn bếp đang bật. Không kết nối được đèn hành lang, nên tôi không biết đang bật hay tắt.');
    assert.equal(say('廚房燈同走廊燈開咗未'), '廚房燈開咗，連唔到走廊燈，唔知佢開定熄。');
    // Two names both off: each said, not as one name's "all of them".
    assert.equal(say('油畫燈同走廊燈熄咗未'), '油畫燈熄咗，連唔到走廊燈，唔知佢開定熄。');
    set('Hallway lamp', false);
    assert.equal(say('廚房燈同走廊燈熄咗未'), '廚房燈開咗，走廊燈熄咗。');
    assert.equal(say('油畫燈同走廊燈熄咗未'), '油畫燈同走廊燈熄咗。');
    set('Hallway lamp', 'offline');
  });

  it('leaves alone what isn’t a question about a device', () => {
    for (const q of ['開廚房燈', '幫我閂車房門', '開燈好嗎', '可以开厨房灯吗', '係咪要開廚房燈', 'bật đèn bếp', 'giúp tôi tắt đèn bếp nhé',
      'close the garage door', 'is the kitchen light on', 'is the front door locked', '今日天氣點', 'is the pool open']) {
      assert.equal(sq.answerStateQuestion(q), null, q);
    }
  });

  it('keeps questions from being read as commands', () => {
    for (const q of ['厨房灯开了吗', '车库门关了吗', '廚房燈開咗未', '有冇開廚房燈', 'đèn bếp bật chưa', 'bật đèn bếp chưa']) {
      assert.equal(native.parseNativeCommand(q), null, q);
    }
    // Requests still are.
    assert.equal(native.parseNativeCommand('开厨房灯好吗')?.state, true);
    assert.equal(native.parseNativeCommand('厨房灯关了')?.state, false);
    assert.equal(native.parseNativeCommand('tắt đèn bếp nhé')?.state, false);
  });
});
