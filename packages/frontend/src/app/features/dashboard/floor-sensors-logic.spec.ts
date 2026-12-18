import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { marksFor, openText, placeable, sensorName } from './floor-sensors-logic.ts';

const s = (id: string, name: string, kind: string, state: string, extra: object = {}) =>
  ({ id, name, kind, state, bypassed: false, lowBattery: false, changedAt: null, ...extra });

describe('doors and windows on the floor map', () => {
  const now = Date.parse('2026-12-18T18:00:00Z');
  const sensors = [
    s('1', 'FRONT DOOR', 'door', 'closed'),
    s('2', 'BSMT DOOR', 'door', 'open', { lastOpened: '2026-12-18T17:35:00Z' }),
    s('3', 'Kitchen window', 'window', 'open', { changedAt: '2026-12-18T17:58:00Z', lowBattery: true }),
    s('4', 'MOTION', 'motion', 'idle'),
    s('5', 'Garage left', 'door', 'closed', { opener: 12 }),
  ];

  it('offers doors and windows only, not motion or a garage opener', () => {
    assert.deepEqual(placeable(sensors).map((x) => x.id), ['2', '1', '3']);
    assert.equal(sensorName('BSMT DOOR'), 'Bsmt door');
    assert.equal(sensorName('Kitchen window'), 'Kitchen window');
  });

  it('marks each placed one with its state and how long it has been open', () => {
    const pins = [{ sensorId: '1', x: 0.1, y: 0.2 }, { sensorId: '2', x: 0.5, y: 0.9 }, { sensorId: '3', x: 0.8, y: 0.1 }, { sensorId: 'gone', x: 0.3, y: 0.3 }];
    const marks = marksFor(pins, sensors, now);
    assert.deepEqual(marks.map((m) => [m.name, m.kind, m.open, m.openMin, m.lowBattery]),
      [['Front door', 'door', false, null, false], ['Bsmt door', 'door', true, 25, false], ['Kitchen window', 'window', true, 2, true]]);
    assert.equal(marksFor(pins, sensors, now, true).at(-1)?.stale, true);
    assert.equal(openText(marks), 'Bsmt door and Kitchen window are open');
    assert.equal(openText(marks.slice(0, 1)), '');
  });
});
