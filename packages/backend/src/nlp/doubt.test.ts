/** A weather answer to a thermostat setting the rules didn't read is left to the AI (2026-12-02). */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-doubt-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../db';
import { doubtfulWeather, namesHomeAndNumber } from './doubt';

before(() => {
  getDb().prepare("INSERT INTO devices (alias, ip, room, driver_type, driver_config) VALUES ('M. Bedroom Thermostat', 'x', 'Master bedroom', 'honeywell', ?)")
    .run(JSON.stringify({ kind: 'thermostat' }));
});
after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

describe('a doubtful weather answer', () => {
  const weather = { actions: [{ tool: 'get_weather' }] };

  it('a room with a thermostat and a number is a setting, not the weather', () => {
    for (const t of ['調整主人房溫度68度華氏', 'master bedroom 68 degrees', 'nhiệt độ phòng ngủ 68 độ']) assert.equal(namesHomeAndNumber(t), true, t);
    for (const t of ['而家幾多度', '紐約今日幾多度', "what's the weather tomorrow", '主人房溫度幾多度', 'how hot will it be at 3']) assert.equal(namesHomeAndNumber(t), false, t);
  });

  it('is left to the AI only when there is one, and only instead of the weather', () => {
    assert.equal(doubtfulWeather('調整主人房溫度68度華氏', weather, true), true);
    assert.equal(doubtfulWeather('調整主人房溫度68度華氏', weather, false), false, 'no AI: the answer stands');
    assert.equal(doubtfulWeather('調整主人房溫度68度華氏', { actions: [{ tool: 'set_thermostat' }] }, true), false, 'not the weather');
    assert.equal(doubtfulWeather('啊主人房溫度到68度華氏', { actions: [{ tool: 'get_indoor_temperature' }] }, true), true, 'a room\'s temperature now, for a setting');
    assert.equal(doubtfulWeather('主人房溫度幾多度', { actions: [{ tool: 'get_indoor_temperature' }] }, true), false, 'asked: no number');
    assert.equal(doubtfulWeather('而家幾多度', weather, true), false);
    assert.equal(doubtfulWeather('anything', null, true), false);
  });
});
