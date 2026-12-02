/** "Which batteries are low?" in four languages, answered from what's low. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { batteryAnswer, readBatteryQuestion } from './battery-question';
import type { LowBattery } from '../devices/batteries';

const window: LowBattery = { key: 'alarm:5', name: 'Basement Center Window', kind: 'alarm-sensor', level: null };
const cam: LowBattery = { key: 'ring:9', name: 'Front Door', kind: 'ring-camera', level: 15 };

describe('asking about low batteries', () => {
  it('reads the question in each language', () => {
    for (const [t, lang] of [
      ['Which batteries are low?', 'en'], ['any low batteries', 'en'], ['what needs a new battery?', 'en'], ['check the batteries', 'en'],
      ['邊啲電池就嚟冇電？', 'yue'], ['有冇電池冇電呀', 'yue'], ['電池夠唔夠電', 'yue'],
      ['哪些电池快没电了？', 'zh'], ['有没有电池电量低', 'zh'],
      ['Pin nào sắp hết?', 'vi'], ['có pin nào yếu không', 'vi'],
    ] as const) assert.equal(readBatteryQuestion(t), lang, t);
  });

  it('leaves other things alone', () => {
    for (const t of ['what is the vacuum battery', 'is my phone battery low', 'turn on the battery charger', 'turn on the kitchen light',
      '吸塵機仲有幾多電', '開廚房燈', 'mã pin là gì', 'bật đèn bếp', 'battery']) assert.equal(readBatteryQuestion(t), null, t);
  });

  it('answers with the names in Chat, and how many by a Cantonese, Mandarin or Vietnamese voice', () => {
    assert.equal(batteryAnswer([], 'en'), 'No batteries are low.');
    assert.equal(batteryAnswer([window], 'en'), 'One battery is low: Basement Center Window (alarm sensor).');
    assert.equal(batteryAnswer([window, cam], 'en'), '2 batteries are low: Basement Center Window (alarm sensor) and Front Door (Ring camera, 15%).');
    assert.equal(batteryAnswer([window], 'yue'), '電池就嚟冇電：Basement Center Window（警報感應器）。');
    assert.equal(batteryAnswer([window, cam], 'yue', true), '1個警報感應器同1個 Ring 鏡頭電池就嚟冇電。喺 HomeHub 嘅「健康」頁睇係邊個。');
    assert.equal(batteryAnswer([window], 'en', true), 'One battery is low: Basement Center Window (alarm sensor).', 'English says the names aloud');
    assert.equal(batteryAnswer([], 'vi'), 'Không có pin nào sắp hết.');
  });
});
