/**
 * Tai chi and seated stretches: the routines are complete in every language, starting and stopping is understood
 * in each, and a session says each step on the speaker it was asked on, in order, waiting while each is done.
 * Temp DB; the voice bridge is played by the test, taking each announcement as said.
 */
import { describe, it, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-movement-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../../db';
import { announcementDone, clearQueueForTests, pendingAnnouncements } from '../reminders';
import { ROUTINES, routineSeconds } from './routines';
import { readMovementCommand, runMovementCommand, sessionNow, setSessionTimingForTests, stepsOf, stopSessionForTests } from './session';
import { allSteps, MovementSpeechError, speechOf, wordsFor } from './speech';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

after(() => {
  stopSessionForTests();
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});
beforeEach(() => { stopSessionForTests(); clearQueueForTests(); setSessionTimingForTests(5, 1); });

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

describe('Tai chi and stretches', () => {
  it('every routine is written in every language, with moves the app can draw', () => {
    const langs = ['en', 'yue', 'zh', 'vi'] as const;
    for (const r of ROUTINES) {
      for (const l of langs) {
        assert.ok(r.name[l] && r.about[l] && r.start[l] && r.end[l], `${r.id} ${l}`);
        for (const m of r.moves) assert.ok(m.name[l].trim() && m.cue[l].trim().length > 20, `${r.id} ${m.id} ${l}`);
      }
      assert.equal(new Set(r.moves.map((m) => m.id)).size, r.moves.length, 'move ids are unique');
      for (const m of r.moves) assert.ok(m.seconds >= 30 && m.seconds <= 120 && /^[a-z-]+$/.test(m.pose), m.id);
    }
    const taiChi = ROUTINES.find((r) => r.id === 'tai-chi-8')!;
    assert.deepEqual(taiChi.moves.map((m) => m.name.yue), ['起勢', '卷肱勢', '摟膝拗步', '野馬分鬃', '雲手', '金雞獨立', '蹬腳', '攬雀尾', '十字手', '收勢']);
    assert.ok(taiChi.moves.filter((m) => m.balance).every((m) => /chair/.test(m.cue.en) && /櫈/.test(m.cue.yue)), 'balance moves say to hold a chair');
    assert.equal(Math.round(routineSeconds(taiChi) / 60), 11);
    assert.deepEqual(ROUTINES.map((r) => [r.id, r.kind]), [['tai-chi-8', 'gentle'], ['seated-stretch', 'gentle'], ['stand-stretch', 'gentle'], ['workout', 'workout']]);
    const stand = ROUTINES.find((r) => r.id === 'stand-stretch')!;
    assert.equal(Math.round(routineSeconds(stand) / 60), 9);
    assert.ok(stand.moves.filter((m) => m.balance).every((m) => /chair/.test(m.cue.en) && /櫈/.test(m.cue.yue) && /椅/.test(m.cue.zh) && /ghế/.test(m.cue.vi)), 'the chair is said, in every language');
    assert.match(stand.about.en, /doctor/);
  });

  it('the workout rests between its moves, said on the speaker too, about 11 minutes in all', () => {
    const w = ROUTINES.find((r) => r.id === 'workout')!;
    const steps = stepsOf(w, 'en');
    const rests = steps.filter((st) => st.text === w.rest!.words.en);
    assert.equal(rests.length, w.moves.filter((m) => m.rest).length);
    assert.ok(rests.length >= 6 && rests.every((st) => st.seconds === 20));
    assert.equal(steps.length, 2 + w.moves.length + rests.length);
    assert.ok(!w.moves[0].rest && !w.moves.at(-1)!.rest, 'no rest after the warm-up or the cool-down');
    assert.equal(Math.round(routineSeconds(w) / 60), 11);
    assert.match(w.about.en, /younger family/);
    assert.match(w.moves.find((m) => m.id === 'push-ups')!.cue.yue, /膝頭落地/, 'push-ups say how to make them easier');
    assert.equal(wordsFor('workout', 'rest', 'yue'), w.rest!.words.yue);
    assert.equal(wordsFor('workout', 'push-ups', 'en'), steps.find((st) => st.text.includes('Push-ups'))!.text);
    assert.equal(wordsFor('tai-chi-8', 'rest', 'en'), null);
  });

  it('starting and stopping is understood in each language, and nothing else is', () => {
    const cases: [string, unknown][] = [
      ['start tai chi', { op: 'start', routine: 'tai-chi-8' }], ["let's do tai chi", { op: 'start', routine: 'tai-chi-8' }],
      ['start seated stretches', { op: 'start', routine: 'seated-stretch' }], ['do some stretching', { op: 'start', routine: 'seated-stretch' }],
      ['stop tai chi', { op: 'stop' }],
      ['開始打太極', { op: 'start', routine: 'tai-chi-8', lang: 'yue' }], ['一齊打太極拳啦', { op: 'start', routine: 'tai-chi-8' }],
      ['打太極', { op: 'start', routine: 'tai-chi-8' }], ['做伸展', { op: 'start', routine: 'seated-stretch' }],
      ['开始打太极', { op: 'start', routine: 'tai-chi-8', lang: 'zh' }], ['停太極', { op: 'stop' }], ['停止太极', { op: 'stop' }],
      ['tập thái cực quyền', { op: 'start', routine: 'tai-chi-8', lang: 'vi' }], ['tập giãn cơ', { op: 'start', routine: 'seated-stretch' }],
      ['dừng tập', { op: 'stop' }],
      ['start a workout', { op: 'start', routine: 'workout' }], ["let's do my workout", { op: 'start', routine: 'workout' }],
      ['stop the workout', { op: 'stop' }], ['開始健身', { op: 'start', routine: 'workout' }], ['一齊做徒手健身', { op: 'start', routine: 'workout' }],
      ['停止健身', { op: 'stop' }], ['tập thể hình', { op: 'start', routine: 'workout', lang: 'vi' }],
      ['健身', null], ['what is a good workout', null],
      ['start standing stretches', { op: 'start', routine: 'stand-stretch' }], ['do some balance exercises', { op: 'start', routine: 'stand-stretch' }],
      ['開始企住伸展', { op: 'start', routine: 'stand-stretch' }], ['做平衡運動', { op: 'start', routine: 'stand-stretch' }],
      ['开始站立伸展', { op: 'start', routine: 'stand-stretch', lang: 'zh' }], ['tập thăng bằng', { op: 'start', routine: 'stand-stretch' }],
      ['tập giãn cơ đứng', { op: 'start', routine: 'stand-stretch' }],
      ['太極', null], ['what is tai chi', null], ['stop', null], ['停', null], ['start the music', null], ['開始', null],
      ['turn on the kitchen lights', null], ['tai chi is good for you', null],
    ];
    for (const [text, want] of cases) {
      const got = readMovementCommand(text) as Record<string, unknown> | null;
      if (!want) { assert.equal(got, null, text); continue; }
      for (const [k, v] of Object.entries(want as object)) assert.equal(got?.[k], v, `${text}: ${k}`);
    }
  });

  it('a session says each step in order on the speaker it was asked on, then ends', async () => {
    const r = runMovementCommand('開始打太極', 'Kitchen speaker', 'yue')!;
    assert.match(r.response, /^開始八式太極拳，大約11分鐘/);
    const steps = stepsOf(ROUTINES[0], 'yue');
    assert.equal(steps[1].text.slice(0, 9), '第1式：起勢。左腳');
    const heard: string[] = [];
    for (let i = 0; i < 400 && heard.length < steps.length; i++) {
      for (const a of pendingAnnouncements()) {
        assert.deepEqual(a.speakers, ['Kitchen speaker']);
        assert.equal(a.lang, 'yue');
        heard.push(a.text);
        announcementDone(a.id, { said: ['Kitchen speaker'] });
      }
      await sleep(10);
    }
    assert.deepEqual(heard, steps.map((s) => s.text));
    await sleep(30);
    assert.equal(sessionNow(), null, 'over');
  });

  it('"stop tai chi" stops it; in Chat it says where to follow it, and says nothing on the speakers', async () => {
    setSessionTimingForTests(5, 50);
    runMovementCommand('start tai chi', 'Den speaker');
    await sleep(20);
    assert.ok(sessionNow());
    assert.equal(runMovementCommand('stop tai chi', 'Den speaker')!.response, 'Stopped. Well done.');
    assert.equal(sessionNow(), null);
    assert.equal(runMovementCommand('stop tai chi')!.response, "There's no tai chi going.");
    clearQueueForTests();
    assert.match(runMovementCommand('開始打太極')!.response, /打開「家庭」→「太極」/);
    assert.equal(sessionNow(), null);
    assert.deepEqual(pendingAnnouncements(), []);
  });

  it("the app's instructions are each step's own words, the same as the speakers say, and the breaths", () => {
    assert.equal(wordsFor('tai-chi-8', 'commencing', 'yue'), stepsOf(ROUTINES[0], 'yue')[1].text);
    assert.equal(wordsFor('tai-chi-8', 'start', 'en'), ROUTINES[0].start.en);
    assert.equal(wordsFor('seated-stretch', 'end', 'vi'), ROUTINES[1].end.vi);
    assert.equal(wordsFor('tai-chi-8', 'in', 'yue'), '吸氣。');
    assert.equal(wordsFor('tai-chi-8', 'out', 'zh'), '呼气。');
    assert.equal(wordsFor('tai-chi-8', 'say anything', 'en'), null, 'only a routine\'s own words');
    assert.equal(wordsFor('nope', 'start', 'en'), null);
    assert.equal(allSteps(['en', 'yue']).length, 2 * (2 + ROUTINES.reduce((n, r) => n + r.moves.length + 2 + (r.rest ? 1 : 0), 0)));
    assert.deepEqual(allSteps([]), []);
  });

  it("fetches a step's sound from the voice bridge, without the chime, and keeps it", async () => {
    const asked: Record<string, unknown>[] = [];
    const bridge = http.createServer((req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (d) => { body += d; });
        req.on('end', () => {
          asked.push(JSON.parse(body));
          const { port } = bridge.address() as AddressInfo;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/clip.wav`, seconds: 2.5 }));
        });
        return;
      }
      res.setHeader('Content-Type', 'audio/wav');
      res.end(Buffer.alloc(800, 1));
    });
    await new Promise<void>((ok) => bridge.listen(0, '127.0.0.1', () => ok()));
    process.env.VOICE_RECORDING_URL = `http://127.0.0.1:${(bridge.address() as AddressInfo).port}`;
    try {
      const got = await speechOf('tai-chi-8', 'cloud-hands', 'yue');
      assert.equal(got.type, 'audio/wav');
      assert.equal(got.audio.length, 800);
      assert.equal(got.seconds, 2.5);
      assert.equal(asked.length, 1);
      assert.equal(asked[0]['lang'], 'yue');
      assert.equal(asked[0]['chime'], undefined, 'no chime before instructions');
      assert.match(String(asked[0]['text']), /^第5式：雲手。/);
      await speechOf('tai-chi-8', 'cloud-hands', 'yue');
      assert.equal(asked.length, 1, 'kept: asked once');
      await assert.rejects(speechOf('tai-chi-8', 'hello', 'en'), MovementSpeechError);
    } finally {
      delete process.env.VOICE_RECORDING_URL;
      bridge.close();
    }
  });
});
