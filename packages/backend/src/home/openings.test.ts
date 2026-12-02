/** A garage door left open: told once after the chosen minutes (after dark, when chosen), again 45 minutes on. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN_MS, duration, garageToTell, GARAGE_ALERT_DEFAULT, type Opening } from './openings';

const T0 = Date.parse('2026-12-02T23:00:00Z');
const MIN = 60_000;
const door = (state: Opening['state'], openSince: string | null): Opening => ({ key: 'garage:7', name: 'Garage Left', kind: 'garage', state, openSince, deviceId: 7 });
const at = (ms: number) => new Date(ms).toISOString();

describe('a garage door left open', () => {
  it('after dark: told once at 15 minutes, once more 45 minutes later, then not again', () => {
    const opened = at(T0);
    let s = garageToTell([door('open', opened)], {}, GARAGE_ALERT_DEFAULT, T0 + 10 * MIN, true);
    assert.deepEqual(s.tell, [], 'not yet');
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 15 * MIN, true);
    assert.deepEqual(s.tell, [{ deviceId: 7, title: '🚗 Garage Left is open', body: 'It’s been open 15 minutes, and it’s dark out. Close it from Home, or say “close the garage”.' }]);
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 30 * MIN, true);
    assert.deepEqual(s.tell, []);
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 15 * MIN + AGAIN_MS, true);
    assert.equal(s.tell[0].title, '🚗 Garage Left is still open');
    assert.match(s.tell[0].body, /open 1 hour\./);
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 5 * 60 * MIN, true);
    assert.deepEqual(s.tell, [], 'twice is enough');
  });

  it('left open since the afternoon: told when it gets dark, and the second time 45 minutes after that', () => {
    const opened = at(T0 - 3 * 60 * MIN);
    let s = garageToTell([door('open', opened)], {}, GARAGE_ALERT_DEFAULT, T0 - 60 * MIN, false);
    assert.deepEqual(s.tell, [], 'daylight');
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0, true);
    assert.match(s.tell[0].body, /^It’s been open 3 hours, and it’s dark out\./);
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + MIN, true);
    assert.deepEqual(s.tell, [], 'not both at once');
  });

  it('closing it starts over; off, or any time, as chosen', () => {
    let s = garageToTell([door('open', at(T0))], {}, GARAGE_ALERT_DEFAULT, T0 + 20 * MIN, true);
    assert.equal(s.tell.length, 1);
    s = garageToTell([door('closed', null)], s.next, GARAGE_ALERT_DEFAULT, T0 + 25 * MIN, true);
    assert.deepEqual(s.next, {});
    s = garageToTell([door('open', at(T0 + 30 * MIN))], s.next, GARAGE_ALERT_DEFAULT, T0 + 46 * MIN, true);
    assert.equal(s.tell.length, 1, 'opened again: told again');
    assert.deepEqual(garageToTell([door('open', at(T0))], {}, { ...GARAGE_ALERT_DEFAULT, on: false }, T0 + 60 * MIN, true).tell, []);
    const day = garageToTell([door('open', at(T0))], {}, { on: true, minutes: 30, when: 'always' }, T0 + 30 * MIN, false);
    assert.equal(day.tell[0].body, 'It’s been open 30 minutes. Close it from Home, or say “close the garage”.');
  });

  it('one not answering, or one HomeHub saw open without its time, is handled', () => {
    assert.deepEqual(garageToTell([door('unknown', null)], {}, GARAGE_ALERT_DEFAULT, T0, true).next, {});
    const first = garageToTell([door('open', null)], {}, GARAGE_ALERT_DEFAULT, T0, true);
    assert.deepEqual(first.tell, [], 'counted from when it was first seen open');
    assert.equal(garageToTell([door('open', null)], first.next, GARAGE_ALERT_DEFAULT, T0 + 15 * MIN, true).tell.length, 1);
  });

  it('an opener that drops off for a moment doesn’t tell again (review)', () => {
    const opened = at(T0);
    let s = garageToTell([door('open', opened)], {}, GARAGE_ALERT_DEFAULT, T0 + 15 * MIN, true);
    assert.equal(s.tell.length, 1);
    s = garageToTell([door('unknown', null)], s.next, GARAGE_ALERT_DEFAULT, T0 + 16 * MIN, true);
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 17 * MIN, true);
    assert.deepEqual(s.tell, [], 'the same opening: not told again');
    s = garageToTell([door('open', opened)], s.next, GARAGE_ALERT_DEFAULT, T0 + 15 * MIN + AGAIN_MS, true);
    assert.equal(s.tell[0].title, '🚗 Garage Left is still open');
  });

  it('says how long', () => {
    assert.deepEqual([duration(MIN), duration(15 * MIN), duration(60 * MIN), duration(80 * MIN), duration(120 * MIN)], ['1 minute', '15 minutes', '1 hour', '1 hour 20 minutes', '2 hours']);
  });
});
