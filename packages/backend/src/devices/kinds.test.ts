/** The device kinds table: each kind recognised, and behaving as HomeHub always has (devices/kinds.ts). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, timersOf, voicePolicy } from './kinds';

const dev = (driver_type: string, kind?: string) => ({ driver_type, driver_config: kind ? JSON.stringify({ kind }) : null });

describe('Device kinds', () => {
  it('recognises each kind by its driver, and a thermostat by its config whatever its driver', () => {
    assert.equal(kindOf(dev('meross')).id, 'door');
    assert.equal(kindOf(dev('wyze')).id, 'camera');
    assert.equal(kindOf(dev('sonos')).id, 'speaker');
    assert.equal(kindOf(dev('roomba')).id, 'vacuum');
    assert.equal(kindOf(dev('lgtv')).id, 'tv');
    assert.equal(kindOf(dev('honeywell', 'thermostat')).id, 'thermostat');
    assert.equal(kindOf(dev('matter', 'thermostat')).id, 'thermostat');
    assert.equal(kindOf(dev('kasa')).id, 'switch');
    assert.equal(kindOf({ driver_type: null }).id, 'switch');
  });

  it('only garage doors and cameras are protected by kind, with what voice may still do', () => {
    for (const d of ['kasa', 'shelly', 'sonos', 'roomba', 'lgtv']) assert.ok(!kindOf(dev(d)).protected, d);
    assert.ok(kindOf(dev('meross')).protected);
    assert.ok(kindOf(dev('wyze')).protected);
    // Closing a garage door is fine by voice; opening one is a tap in the app. A camera resumes, never pauses.
    assert.equal(voicePolicy(dev('meross'), false), 'allow');
    assert.equal(voicePolicy(dev('meross'), true), 'tap');
    assert.equal(voicePolicy(dev('wyze'), true), 'allow');
    assert.equal(voicePolicy(dev('wyze'), false), 'refuse');
    // A protected switch (a valve, or one marked) has no policy: refused.
    assert.equal(voicePolicy(dev('kasa'), true), 'refuse');
  });

  it('offers the same times on each tile as before', () => {
    assert.deepEqual(timersOf(dev('meross')), { on: [15, 30, 60], off: [] });
    assert.deepEqual(timersOf(dev('roomba')), { on: [30, 60, 120], off: [] });
    assert.deepEqual(timersOf(dev('honeywell', 'thermostat')), { on: [], off: [] });
    assert.deepEqual(timersOf(dev('kasa')), { on: [60, 120, 240], off: [15, 30, 60, 120, 240] });
  });
});
