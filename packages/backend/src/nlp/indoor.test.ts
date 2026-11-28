/**
 * "What's the temperature in the kitchen?" answered from the thermostats, with this home's three:
 * no database, the thermostats given.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { answerIndoorQuestion, readIndoorQuestion, type Place } from './indoor';
import type { ThermostatView } from '../thermostat/thermostat';
import { weatherQuestion } from './questions';
import { spokenAnswer } from './spoken';

const HOME: Place[] = [
  { id: 37, alias: '2nd Floor Thermostat', room: 'Hallway' },
  { id: 38, alias: 'Kitchen Thermostat', room: 'Kitchen' },
  { id: 39, alias: 'M. Bedroom Thermostat', room: 'Master bedroom' },
];

const f = (n: number) => Math.round(((n - 32) * 5 / 9) * 1000) / 1000;
const view = (p: Place, temp: number | null, mode: ThermostatView['mode'], heat: number | null, cool: number | null, online = true): ThermostatView => ({
  ...p, temperature: temp == null ? null : f(temp), heat: heat == null ? null : f(heat), cool: cool == null ? null : f(cool), mode,
  modes: ['off', 'heat', 'cool', 'auto'], running: null, heatLimits: null, coolLimits: null, deadband: 1.5, unit: 'F', online,
  comfort: { low: 20, high: 24 }, allowed: { low: 15, high: 28 },
});
const VIEWS = [view(HOME[0], 69, 'heat', 66, null), view(HOME[1], 71, 'heat', 68, null), view(HOME[2], 67, 'auto', 66, 76)];

const ids = (text: string) => readIndoorQuestion(text, HOME)?.ids ?? null;
const ask = (text: string) => answerIndoorQuestion(text, () => HOME, async () => VIEWS);

describe('the temperature inside, by room', () => {
  it('finds the thermostat for the room asked about', () => {
    assert.deepEqual(ids("What's the temperature in the kitchen?"), [38]);
    assert.deepEqual(ids('what is the temperature in the master bedroom'), [39]);
    assert.deepEqual(ids('How warm is it upstairs?'), [37]);
    assert.deepEqual(ids("what's the temp on the second floor"), [37]);
    assert.deepEqual(ids('is it cold in the bedroom'), [39]);
    assert.deepEqual(ids('Kitchen temperature?'), [38]);
    assert.deepEqual(ids("what's the hallway temperature"), [37]);
    assert.deepEqual(ids('how hot is it in the master bedroom right now'), [39]);
    assert.deepEqual(ids("what's the kitchen thermostat set to?"), [38]);
  });

  it('gives every room for "inside" or "in the house"', () => {
    assert.deepEqual(readIndoorQuestion("What's the temperature inside?", HOME), { lang: 'en', ids: [37, 38, 39], all: true });
    assert.deepEqual(ids('how warm is it in the house'), [37, 38, 39]);
  });

  it('leaves the weather, commands and other things alone', () => {
    for (const text of ["What's the temperature?", "what's the temperature outside", 'what is the weather in the kitchen',
      'set the kitchen thermostat to 70', 'turn up the heat upstairs', 'turn off the kitchen light', "what's the temperature tomorrow"]) {
      assert.equal(ids(text), null, text);
    }
    // The weather still has these.
    assert.equal(weatherQuestion("What's the temperature?"), 'today');
  });

  it('hears Cantonese, Mandarin and Vietnamese', () => {
    assert.deepEqual(readIndoorQuestion('主人房幾度？', HOME), { lang: 'yue', ids: [39], all: false });
    assert.deepEqual(readIndoorQuestion('樓上而家幾多度呀', HOME), { lang: 'yue', ids: [37], all: false });
    assert.deepEqual(readIndoorQuestion('廚房溫度係幾多', HOME)?.ids, [38]);
    assert.deepEqual(readIndoorQuestion('屋企入面幾度', HOME)?.ids, [37, 38, 39]);
    assert.deepEqual(readIndoorQuestion('主卧温度多少', HOME), { lang: 'zh', ids: [39], all: false });
    assert.deepEqual(readIndoorQuestion('Nhiệt độ trong bếp bao nhiêu?', HOME), { lang: 'vi', ids: [38], all: false });
    assert.deepEqual(readIndoorQuestion('phong ngu lon may do', HOME)?.ids, [39]);
    // As speech recognition writes Cantonese: simplified characters, still Cantonese (Ava, 2026-11-28).
    assert.equal(readIndoorQuestion('而家主人房几多度？', HOME)?.lang, 'yue');
    assert.equal(readIndoorQuestion('而家室内几多度？', HOME)?.lang, 'yue');
    assert.equal(readIndoorQuestion('主卧温度多少', HOME, 'yue')?.lang, 'yue', 'the speaker heard Cantonese');
    assert.equal(readIndoorQuestion('今日幾度', HOME), null, 'the weather');
    assert.equal(readIndoorQuestion('出面幾度', HOME), null, 'outside');
    assert.equal(readIndoorQuestion('Thời tiết hôm nay thế nào', HOME), null);
  });

  it('answers with the temperature and what the thermostat is set to', async () => {
    assert.equal((await ask("What's the temperature in the kitchen?"))?.response, 'It’s 71°F in the kitchen. The heat is set to 68°F.');
    assert.equal((await ask('How warm is it upstairs?'))?.response, 'It’s 69°F on the 2nd floor. The heat is set to 66°F.');
    assert.equal((await ask('temperature in the master bedroom'))?.response, 'It’s 67°F in the master bedroom. It’s set to keep it between 66°F and 76°F.');
    assert.equal((await ask("What's the temperature inside?"))?.response, 'Inside now: 2nd floor 69°F, kitchen 71°F and master bedroom 67°F.');
  });

  it('answers in the language asked, for the speaker to say as it is', async () => {
    const yue = await ask('主人房幾度？');
    assert.equal(yue?.response, '主人房而家華氏67度。設定咗保持喺66度至76度之間。');
    assert.deepEqual(yue?.said, { lang: 'yue' });
    // As the speaker says it: the numbers in words, 華氏 once.
    assert.equal(spokenAnswer(yue!.response, 'yue'), '主人房而家華氏六十七度。設定咗保持喺六十六度至七十六度之間。');
    assert.equal((await ask('廚房幾度'))?.response, '廚房而家華氏71度。暖氣設定咗68度。');
    assert.equal((await ask('屋企入面幾度'))?.response, '屋企而家：樓上華氏69度，廚房71度，主人房67度。');
    assert.equal((await ask('主卧温度多少'))?.response, '主卧现在华氏67度。设定保持在66度到76度之间。');
    assert.equal((await ask('nhiệt độ trong bếp'))?.response, 'Bếp bây giờ 71 độ F. Máy sưởi đặt ở 68 độ.');
  });

  it('says when a thermostat is offline or not reporting', async () => {
    const off = await answerIndoorQuestion('kitchen temperature', () => HOME, async () => [view(HOME[1], 70, 'off', null, null, false)]);
    assert.equal(off?.response, 'It’s 70°F in the kitchen (its last reading: the thermostat is offline). The thermostat is off.');
    const none = await answerIndoorQuestion('kitchen temperature', () => HOME, async () => [view(HOME[1], null, 'other', null, null, false)]);
    assert.equal(none?.response, 'The kitchen thermostat isn’t reporting a temperature right now.');
  });

  it('is not asked without thermostats', async () => {
    assert.equal(await answerIndoorQuestion("what's the temperature inside", () => [], async () => []), null);
  });
});
