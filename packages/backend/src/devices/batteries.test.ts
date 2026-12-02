/** Low batteries: told once when one first goes low, again a week on, and forgotten once replaced. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describe as named, implausible, message, REMIND_MS, SETTLE_MS, whatToTell, type LowBattery } from './batteries';

const window: LowBattery = { key: 'alarm:5', name: 'Basement Center Window', kind: 'alarm-sensor', level: null };
const cam: LowBattery = { key: 'ring:9', name: 'Front Door', kind: 'ring-camera', level: 15 };
const alarm = (low: LowBattery[], known = true) => ({ kind: 'alarm-sensor' as const, known, low });
const ring = (low: LowBattery[], known = true) => ({ kind: 'ring-camera' as const, known, low });
const T0 = Date.parse('2026-12-02T16:00:00Z');
const H = 3_600_000;

describe('low batteries', () => {
  it('tells once when a battery first goes low, and not again every check', () => {
    const first = whatToTell([alarm([window]), ring([])], {}, T0);
    assert.deepEqual(first.tell.map((t) => [t.key, t.again, t.title]), [['alarm:5', false, '🔋 Basement Center Window: battery low']]);
    assert.match(first.tell[0].body, /panel keeps beeping until you do, and a dead sensor can’t protect that window|panel keeps beeping until you do, and a dead sensor can't protect that window/);
    const later = whatToTell([alarm([window]), ring([])], first.next, T0 + 6 * H);
    assert.deepEqual(later.tell, []);
  });

  it('reminds a week later if it’s still low', () => {
    const { next } = whatToTell([alarm([window])], {}, T0);
    const week = whatToTell([alarm([window])], next, T0 + REMIND_MS);
    assert.deepEqual(week.tell.map((t) => [t.key, t.again, t.title]), [['alarm:5', true, '🔋 Basement Center Window: battery still low']]);
    assert.deepEqual(whatToTell([alarm([window])], week.next, T0 + REMIND_MS + H).tell, []);
  });

  it('forgets a replaced battery after a day, and a flicker back to low isn’t told again', () => {
    let s = whatToTell([alarm([window])], {}, T0).next;
    s = whatToTell([alarm([])], s, T0 + H).next;
    assert.ok(s['alarm:5'].fineSince, 'fine, but kept a day');
    const flicker = whatToTell([alarm([window])], s, T0 + 2 * H);
    assert.deepEqual(flicker.tell, [], 'low again within the day: not told again');
    s = whatToTell([alarm([])], flicker.next, T0 + 3 * H).next;
    s = whatToTell([alarm([])], s, T0 + 3 * H + SETTLE_MS).next;
    assert.equal(s['alarm:5'], undefined, 'forgotten after a day fine');
    assert.equal(whatToTell([alarm([window])], s, T0 + 3 * H + SETTLE_MS + H).tell.length, 1, 'a new low battery later is told');
  });

  it('an alarm that can’t be read hasn’t replaced anything', () => {
    const s = whatToTell([alarm([window])], {}, T0).next;
    const out = whatToTell([alarm([], false)], s, T0 + 2 * SETTLE_MS);
    assert.deepEqual(out.next, s);
  });

  it('a Ring camera says its charge', () => {
    const t = whatToTell([ring([cam])], {}, T0).tell[0];
    assert.equal(t.title, '🔋 Front Door: battery low');
    assert.equal(t.body, 'The Ring camera’s battery is at 15%. Charge it soon, or it stops recording.'.replace('’', "'"));
    assert.equal(named(cam), 'Front Door (Ring camera, 15%)');
    assert.equal(named(window), 'Basement Center Window (alarm sensor)');
    assert.equal(message(cam, true).title, '🔋 Front Door: battery still low');
  });

  it('most of the alarm’s sensors low at once isn’t believed', () => {
    assert.equal(implausible(1, 30), false);
    assert.equal(implausible(3, 4), false, 'a few, in a small system');
    assert.equal(implausible(20, 30), true);
  });
});
