import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { daysIn, nextTime, poseOf, shownRoutines, stepsOf, todayLine, type MovementTime, type Routine } from './movement-logic.ts';

const time = (over: Partial<MovementTime> = {}): MovementTime => ({
  id: 1, name: '嫲嫲', at: '08:30', days: [1, 2, 3, 4, 5], routine: 'tai-chi-8', speaker: 'Master Bedroom speaker', lang: 'yue', enabled: true, today: null, ...over,
});
const clock = () => '8:30';

describe('tai chi times on the page', () => {
  it('names the days in each language', () => {
    assert.equal(daysIn([0, 1, 2, 3, 4, 5, 6], 'en'), 'Every day');
    assert.equal(daysIn([1, 2, 3, 4, 5], 'yue'), '平日');
    assert.equal(daysIn([0, 6], 'vi'), 'Cuối tuần');
    assert.equal(daysIn([5, 1, 3], 'en'), 'Mon, Wed, Fri');
    assert.equal(daysIn([0, 3], 'zh'), '星期三、日', 'Monday first: Sunday last');
  });

  it('says how today went, or nothing when not asked yet', () => {
    assert.equal(todayLine(time(), 'en', clock), null);
    const asked = (o: Partial<NonNullable<MovementTime['today']>>) => time({ today: { askedAt: '2026-12-14T13:30:00Z', answer: null, started: false, note: null, ...o } });
    assert.equal(todayLine(asked({ answer: 'yes', started: true }), 'en', clock), 'Today: asked at 8:30, said yes and did it');
    assert.equal(todayLine(asked({ answer: 'no' }), 'yue', clock), '今日：8:30問咗，話今日唔做');
    assert.equal(todayLine(asked({}), 'zh', clock), '今天：8:30问了，还没人回答');
    assert.equal(todayLine(asked({ note: 'speaker' }), 'en', clock), 'Today: not asked (Master Bedroom speaker wasn’t connected)');
    assert.equal(todayLine(asked({ note: 'away' }), 'vi', clock), 'Hôm nay: không hỏi (đang bật chế độ vắng nhà)');
  });

  it('finds the next time, skipping ones turned off and days not chosen', () => {
    const sat = new Date(2026, 11, 12, 16, 30);   // Saturday 4:30 PM
    const weekdays = time({ id: 1 });
    const daily = time({ id: 2, at: '16:00', days: [0, 1, 2, 3, 4, 5, 6] });
    const n = nextTime([weekdays, daily], sat)!;
    assert.equal(n.time.id, 2);
    assert.equal(n.at.getDate(), 13, 'tomorrow at 4 PM: today’s has passed');
    assert.equal(nextTime([weekdays], sat)!.at.getDay(), 1, 'weekdays: Monday');
    assert.equal(nextTime([time({ enabled: false })], sat), null);
  });
});

describe('the workout', () => {
  const W = (t: string) => ({ en: t, yue: t, zh: t, vi: t });
  const move = (id: string, rest?: true) => ({ id, name: W(id), cue: W(id), seconds: 40, pose: `workout-${id}`, ...(rest ? { rest } : {}) });
  const workout: Routine = { id: 'workout', name: W('Workout'), about: W(''), seated: false, kind: 'workout', minutes: 11, start: W('go'), end: W('done'),
    rest: { seconds: 20, words: W('Rest.') }, moves: [move('march'), move('squat', true), move('lunge', true), move('fold')] };
  const gentle: Routine = { ...workout, id: 'tai-chi-8', kind: 'gentle', rest: undefined, moves: [move('a')] };

  it('rests after the moves that have one, standing easy', () => {
    const steps = stepsOf(workout);
    assert.deepEqual(steps.map((s) => s.kind), ['start', 'move', 'move', 'rest', 'move', 'rest', 'move', 'end']);
    assert.equal(steps[3].seconds, 20);
    assert.equal(steps[4].n, 3, 'moves keep their numbers');
    assert.equal(poseOf(workout, steps[3]), 'workout-rest');
  });

  it('stays off the wall display', () => {
    assert.deepEqual(shownRoutines([gentle, workout], true).map((r) => r.id), ['tai-chi-8']);
    assert.deepEqual(shownRoutines([gentle, workout], false).map((r) => r.id), ['tai-chi-8', 'workout']);
  });
});
