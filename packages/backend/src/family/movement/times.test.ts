/**
 * Tai chi times: the speaker asks at the time, on that speaker only, in its language; a yes starts the routine there,
 * a no leaves it for the day, no answer asks once more and then lets it be; nothing is asked while Away mode is on,
 * a routine is already going, or the speaker isn't connected. Temp DB; the voice bridge is played by the test.
 */
import { describe, it, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-movement-times-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../../db';
import { clearQueueForTests, pendingAnnouncements } from '../reminders';
import { dayKey, localTime } from '../checkin';
import { recordBridgeReport, setVoiceSettings } from '../../system/voice-bridge';
import { sessionNow, setSessionTimingForTests, stopSessionForTests } from './session';
import {
  ASK_AGAIN_MS, answerMovementInvite, checkMovementTimes, deleteMovementTime, invitation, listMovementTimes, MovementTimeError,
  openMovementAsks, saveMovementTime,
} from './times';

const today = dayKey(new Date());
const AT = localTime(today, '08:30');
const everyDay = [0, 1, 2, 3, 4, 5, 6];

before(() => {
  setVoiceSettings({ enabled: true, languages: ['en', 'yue', 'zh', 'vi'] });
  recordBridgeReport({ speakers: [{ name: 'Master Bedroom speaker', address: '10.1.0.7', connected: true }, { name: 'Den speaker', address: '10.1.0.8', connected: false }] });
  setSessionTimingForTests(5, 1);
});

after(() => {
  stopSessionForTests();
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

beforeEach(() => {
  clearQueueForTests();
  stopSessionForTests();
  getDb().prepare('DELETE FROM movement_times').run();
  getDb().prepare("DELETE FROM settings WHERE key LIKE 'away%'").run();
});

/** A time at 8:30 today, not yet asked (saving after 8:30 would otherwise leave it for tomorrow). */
function grandma(over: Record<string, unknown> = {}) {
  const t = saveMovementTime({ name: '嫲嫲', at: '08:30', days: everyDay, routine: 'tai-chi-8', speaker: 'Master Bedroom speaker', lang: 'yue', ...over });
  getDb().prepare('UPDATE movement_times SET last_day = NULL WHERE id = ?').run(t.id);
  return t;
}

describe('Tai chi times', () => {
  it('are checked when saved: a time, the days, a routine, a speaker, a language voice is on in', () => {
    assert.throws(() => saveMovementTime({ at: '8:30', routine: 'tai-chi-8', speaker: 'X', lang: 'yue' }), MovementTimeError);
    assert.throws(() => saveMovementTime({ at: '08:30', routine: 'karate', speaker: 'X', lang: 'yue' }), MovementTimeError);
    assert.throws(() => saveMovementTime({ at: '08:30', routine: 'tai-chi-8', speaker: '', lang: 'yue' }), MovementTimeError);
    assert.throws(() => saveMovementTime({ at: '08:30', routine: 'tai-chi-8', speaker: 'X', lang: 'fr' }), MovementTimeError);
    assert.throws(() => saveMovementTime({ at: '08:30', days: [], routine: 'tai-chi-8', speaker: 'X', lang: 'yue' }), MovementTimeError);
    const t = grandma({ days: [1, 3, 5, 1] });
    assert.deepEqual(t.days, [1, 3, 5]);
    assert.equal(saveMovementTime({ name: '  ' }, t.id).name, null, 'a blank name is none');
    assert.ok(deleteMovementTime(t.id));
    assert.deepEqual(listMovementTimes(), []);
  });

  it('asks on that speaker only, in its language, greeting the person, at the time and not before', () => {
    grandma();
    assert.equal(checkMovementTimes(AT - 60_000), 0, 'not yet');
    assert.equal(checkMovementTimes(AT + 30_000), 1);
    const [a] = pendingAnnouncements(AT + 30_000);
    assert.equal(a.text, '嫲嫲，打太極時間喇。要唔要開始八式太極拳？');
    assert.equal(a.lang, 'yue');
    assert.deepEqual(a.speakers, ['Master Bedroom speaker']);
    assert.equal(a.askKind, 'movement');
    assert.deepEqual(openMovementAsks(AT + 60_000), [{ id: a.ask!, lang: 'yue', kind: 'movement' }]);
    assert.equal(checkMovementTimes(AT + 60_000), 0, 'once a day');
    assert.ok(listMovementTimes()[0].today, 'the Family page sees it was asked');
  });

  it('a yes starts the routine on that speaker; it isn\'t asking after', async () => {
    grandma();
    checkMovementTimes(AT + 30_000);
    const id = pendingAnnouncements(AT + 30_000)[0].ask!;
    clearQueueForTests();
    assert.ok(answerMovementInvite(id, 'yes', AT + 60_000));
    assert.deepEqual(sessionNow() && { routine: sessionNow()!.routine, speaker: sessionNow()!.speaker }, { routine: 'tai-chi-8', speaker: 'Master Bedroom speaker' });
    assert.deepEqual(openMovementAsks(AT + 60_000), []);
    assert.equal(answerMovementInvite(id, 'yes', AT + 70_000), false);
    const t = listMovementTimes()[0].today!;
    assert.equal(t.answer, 'yes');
    assert.equal(t.started, true);
  });

  it('a no leaves it for today: no routine, not asked again', () => {
    grandma();
    checkMovementTimes(AT + 30_000);
    const id = pendingAnnouncements(AT + 30_000)[0].ask!;
    clearQueueForTests();
    assert.ok(answerMovementInvite(id, 'no', AT + 60_000));
    assert.equal(sessionNow(), null);
    assert.equal(checkMovementTimes(AT + ASK_AGAIN_MS + 120_000), 0);
    assert.deepEqual(pendingAnnouncements(AT + ASK_AGAIN_MS + 120_000), []);
  });

  it('no answer: asks once more ten minutes later, then lets it be, telling nobody', () => {
    grandma({ name: '', lang: 'en', routine: 'seated-stretch' });
    checkMovementTimes(AT);
    assert.equal(pendingAnnouncements(AT)[0].text, 'Tai chi time. Shall we start Seated Tai Chi and Stretches?');
    clearQueueForTests();
    assert.equal(checkMovementTimes(AT + ASK_AGAIN_MS - 1000), 0, 'not before ten minutes');
    assert.equal(checkMovementTimes(AT + ASK_AGAIN_MS + 1000), 1, 'asked again');
    clearQueueForTests();
    assert.equal(checkMovementTimes(AT + 2 * ASK_AGAIN_MS + 2000), 0, 'and no more');
    assert.deepEqual(openMovementAsks(AT + 3 * ASK_AGAIN_MS + 120_000), [], 'no longer listening for an answer');
  });

  it('isn\'t asked while Away mode is on, a routine is going, the speaker isn\'t connected, or HomeHub was off', () => {
    const t = grandma();
    getDb().prepare("INSERT INTO settings (key, value) VALUES ('away_state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ since: new Date(AT - 3_600_000).toISOString() }));
    assert.equal(checkMovementTimes(AT + 1000), 0);
    assert.equal(listMovementTimes()[0].today?.note, 'away');
    assert.deepEqual(pendingAnnouncements(AT + 1000), []);
    getDb().prepare("DELETE FROM settings WHERE key LIKE 'away%'").run();
    getDb().prepare('DELETE FROM movement_invites').run();

    saveMovementTime({ speaker: 'Den speaker' }, t.id);
    getDb().prepare('UPDATE movement_times SET last_day = NULL').run();
    assert.equal(checkMovementTimes(AT + 1000), 0);
    assert.equal(listMovementTimes()[0].today?.note, 'speaker');

    saveMovementTime({ speaker: 'Master Bedroom speaker' }, t.id);
    getDb().prepare('UPDATE movement_times SET last_day = NULL').run();
    getDb().prepare('DELETE FROM movement_invites').run();
    assert.equal(checkMovementTimes(AT + 20 * 60_000), 0);
    assert.equal(listMovementTimes()[0].today?.note, 'late');
  });

  it('says the invitation in each language', () => {
    assert.equal(invitation({ name: 'Grandma', routine: 'tai-chi-8', lang: 'en' }), 'Tai chi time for Grandma. Shall we start Eight-Form Tai Chi?');
    assert.equal(invitation({ name: null, routine: 'tai-chi-8', lang: 'zh' }), '打太极的时间到了。要不要开始八式太极拳？');
    assert.match(invitation({ name: 'Bà', routine: 'tai-chi-8', lang: 'vi' }), /^Đến giờ tập thái cực quyền rồi, Bà ơi\. Mình bắt đầu .+ nhé\?$/);
  });
});
