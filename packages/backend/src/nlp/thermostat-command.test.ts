/**
 * Setting a thermostat by Chat or voice, with this home's three thermostats: no database, the
 * thermostats given and their changes recorded.
 */
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readTemperatureCommand, runThermostatCommand, setThermostatCommandDepsForTests, setThermostatByTool, setThermostatSlowMsForTests, thermostatToolQuestion } from './thermostat-command';
import { askText } from './confirm';
import type { Place } from './indoor';
import type { ThermostatView } from '../thermostat/thermostat';

const HOME: Place[] = [
  { id: 37, alias: '2nd Floor Thermostat', room: 'Hallway' },
  { id: 38, alias: 'Kitchen Thermostat', room: 'Kitchen' },
  { id: 39, alias: 'M. Bedroom Thermostat', room: 'Master bedroom' },
];

const c = (f: number) => Math.round(((f - 32) * 5 / 9) * 1000) / 1000;
// As set: to the hundredth of a degree.
const set = (f: number) => Math.round(((f - 32) * 5 / 9) * 100) / 100;
const f = (cel: number) => Math.round(cel * 9 / 5 + 32);
// 60–82 °F allowed, as HomeHub's default.
const view = (p: Place, mode: ThermostatView['mode'], heat: number | null, cool: number | null, more: Partial<ThermostatView> = {}): ThermostatView => ({
  ...p, temperature: c(70), heat: heat == null ? null : c(heat), cool: cool == null ? null : c(cool), mode,
  modes: ['off', 'heat', 'cool', 'auto'], running: null, heatLimits: [4, 32], coolLimits: [10, 35], deadband: 1.5, unit: 'F', online: true,
  comfort: { low: c(68), high: c(76) }, allowed: { low: c(60), high: c(82) }, ...more,
});

let views: Map<number, ThermostatView>;
let changes: { id: number; change: Record<string, unknown>; source: string }[];
let protectedIds: number[];

beforeEach(() => {
  views = new Map([[37, view(HOME[0], 'heat', 66, null)], [38, view(HOME[1], 'heat', 70, 76)], [39, view(HOME[2], 'auto', 66, 76)]]);
  changes = [];
  protectedIds = [];
  setThermostatCommandDepsForTests({
    places: () => HOME,
    read: async (id) => views.get(id)!,
    change: async (id, change, source) => {
      changes.push({ id, change, source });
      const v = { ...views.get(id)!, ...change } as ThermostatView;
      views.set(id, v);
      return v;
    },
    resumeMode: () => 'heat',
    isProtected: (id) => protectedIds.includes(id),
  });
});
afterEach(() => setThermostatCommandDepsForTests(null));

const read = (text: string) => readTemperatureCommand(text, HOME);
const run = (text: string, who = 'user:1') => runThermostatCommand(text, who);
const heatF = (id: number) => f(Number(changes.filter((x) => x.id === id).at(-1)?.change.heat));

describe('setting a thermostat by Chat or voice', () => {
  it('reads a temperature to set, with the room, in English', () => {
    const set = (value: number, unit: 'F' | 'C' | null = null, side: 'heat' | 'cool' | null = null) => ({ kind: 'set', value, unit, side });
    assert.deepEqual(read('Set kitchen temperature to 69° f'), { lang: 'en', ask: set(69, 'F'), ids: [38] });
    assert.deepEqual(read('set the kitchen to 69'), { lang: 'en', ask: set(69), ids: [38] });
    assert.deepEqual(read('Set the temperature in the master bedroom to 70 degrees.'), { lang: 'en', ask: set(70), ids: [39] });
    assert.deepEqual(read('please set the thermostat upstairs to 68'), { lang: 'en', ask: set(68), ids: [37] });
    assert.deepEqual(read('kitchen thermostat to 21 celsius'), { lang: 'en', ask: set(21, 'C'), ids: [38] });
    assert.deepEqual(read('heat the kitchen to 70'), { lang: 'en', ask: set(70, null, 'heat'), ids: [38] });
    assert.deepEqual(read('set the AC in the master bedroom to 74'), { lang: 'en', ask: set(74, null, 'cool'), ids: [39] });
    assert.deepEqual(read('set the thermostat to 69'), { lang: 'en', ask: set(69), ids: [] });
    assert.deepEqual(read('set the house to 68 degrees'), { lang: 'en', ask: set(68), ids: [37, 38, 39], all: true });
    assert.deepEqual(read('set the garage temperature to 60'), { lang: 'en', ask: set(60), ids: [], nowhere: 'garage' });
  });

  it('reads warmer and cooler, by steps', () => {
    const step = (up: boolean, by: number | null = null, unit: 'F' | 'C' | null = null) => ({ kind: 'step', up, by, unit });
    assert.deepEqual(read('make it warmer'), { lang: 'en', ask: step(true), ids: [] });
    assert.deepEqual(read('make the kitchen a bit cooler'), { lang: 'en', ask: step(false), ids: [38] });
    assert.deepEqual(read('make it warmer in the master bedroom'), { lang: 'en', ask: step(true), ids: [39] });
    assert.deepEqual(read('make it colder upstairs by 2 degrees'), { lang: 'en', ask: step(false, 2), ids: [37] });
    assert.deepEqual(read('turn up the heat'), { lang: 'en', ask: step(true), ids: [] });
    assert.deepEqual(read('turn the kitchen thermostat down'), { lang: 'en', ask: step(false), ids: [38] });
    assert.deepEqual(read('raise the temperature in the kitchen by 3 degrees'), { lang: 'en', ask: step(true, 3), ids: [38] });
  });

  it('in Cantonese, Mandarin and Vietnamese', () => {
    assert.deepEqual(read('廚房調到69度'), { lang: 'yue', ask: { kind: 'set', value: 69, unit: null, side: null }, ids: [38] });
    assert.deepEqual(read('主人房溫度較到七十度'), { lang: 'yue', ask: { kind: 'set', value: 70, unit: null, side: null }, ids: [39] });
    assert.deepEqual(read('唔該將樓上暖氣調去華氏六十八度啦'), { lang: 'yue', ask: { kind: 'set', value: 68, unit: 'F', side: 'heat' }, ids: [37] });
    assert.deepEqual(read('把厨房温度调到21度C'), { lang: 'zh', ask: { kind: 'set', value: 21, unit: 'C', side: null }, ids: [38] });
    assert.deepEqual(read('主人房暖啲'), { lang: 'yue', ask: { kind: 'step', up: true, by: null, unit: null }, ids: [39] });
    assert.deepEqual(read('廚房凍一啲'), { lang: 'yue', ask: { kind: 'step', up: false, by: null, unit: null }, ids: [38] });
    assert.deepEqual(read('樓上溫度調高兩度'), { lang: 'yue', ask: { kind: 'step', up: true, by: 2, unit: null }, ids: [37] });
    assert.deepEqual(read('主卧冷一点'), { lang: 'zh', ask: { kind: 'step', up: false, by: null, unit: null }, ids: [39] });
    assert.deepEqual(read('Chỉnh nhiệt độ bếp 69 độ'), { lang: 'vi', ask: { kind: 'set', value: 69, unit: null, side: null }, ids: [38] });
    assert.deepEqual(read('đặt nhiệt độ phòng ngủ lên sáu mươi tám độ F'), { lang: 'vi', ask: { kind: 'set', value: 68, unit: 'F', side: null }, ids: [39] });
    assert.deepEqual(read('tăng nhiệt độ phòng ngủ 2 độ'), { lang: 'vi', ask: { kind: 'step', up: true, by: 2, unit: null }, ids: [39] });
  });

  it('the verb first, or no verb with 溫度 (from Chat, 2026-12-02: taken for the weather)', () => {
    assert.deepEqual(read('調整主人房溫度68度華氏'), { lang: 'yue', ask: { kind: 'set', value: 68, unit: 'F', side: null }, ids: [39] });
    assert.deepEqual(read('设定厨房温度到21度'), { lang: 'zh', ask: { kind: 'set', value: 21, unit: null, side: null }, ids: [38] });
    assert.deepEqual(read('調主人房去七十度'), { lang: 'yue', ask: { kind: 'set', value: 70, unit: null, side: null }, ids: [39] });
    assert.deepEqual(read('主人房溫度68度'), { lang: 'yue', ask: { kind: 'set', value: 68, unit: null, side: null }, ids: [39] });
    for (const t of ['主人房68度', '主人房而家溫度68度', '而家幾多度', '今日最高68度', '主人房溫度幾多度']) assert.equal(read(t), null, t);
    // 較溫度, said any way round.
    const set68 = (unit: 'F' | null = null) => ({ lang: 'yue', ask: { kind: 'set', value: 68, unit, side: null }, ids: [39] });
    for (const t of ['較主人房溫度68度', '主人房較溫度68度', '較溫度主人房68度', '校主人房溫度68度']) assert.deepEqual(read(t), set68(), t);
    // 教 and 攪 as the keyboard picks them for 較, and 到 anywhere (2026-12-02).
    for (const t of ['教主人房溫度68度', '攪主人房溫度68度', '主人房教溫度68度']) assert.deepEqual(read(t), set68(), t);
    assert.deepEqual(read('教主人房溫度到68度華氏'), set68('F'));
    assert.deepEqual(read('主人房較溫度去68度華氏'), set68('F'));
    assert.deepEqual(read('較高主人房溫度'), { lang: 'yue', ask: { kind: 'step', up: true, by: null, unit: null }, ids: [39] });
    assert.deepEqual(read('較低主人房溫度兩度'), { lang: 'yue', ask: { kind: 'step', up: false, by: 2, unit: null }, ids: [39] });
  });

  it('Vietnamese down is down, and a light is never a thermostat (review, 2026-12-02)', async () => {
    for (const [t, up] of [['giảm nhiệt độ bếp', false], ['làm mát bếp', false], ['làm lạnh bếp', false], ['chỉnh xuống nhiệt độ bếp', false],
      ['tăng nhiệt độ bếp', true], ['làm ấm bếp', true], ['chỉnh lên nhiệt độ bếp', true]] as const) {
      assert.equal((read(t)?.ask as { up?: boolean } | undefined)?.up, up, t);
    }
    await run('giảm nhiệt độ bếp');
    assert.equal(heatF(38), 68, 'the kitchen at 70 goes down a step');
    for (const t of ['tăng đèn bếp', 'giảm đèn phòng ngủ', 'chỉnh đèn bếp 70 độ', 'tăng phòng ngủ', 'giảm bếp']) assert.equal(read(t), null, t);
    assert.deepEqual(read('tăng nhiệt độ trong nhà')?.ids, [37, 38, 39], 'trong nhà is the whole house');
  });

  it('in auto, the other target stays inside the range too', async () => {
    // Master bedroom: auto at 66/76 °F, deadband 1.5 °C (2.7 °F), allowed 60–82 °F.
    const r = (await run('set the master bedroom heat to 82'))!;
    assert.match(r.response, /^Chat and voice can set master bedroom between 60°F and 79°F/);
    assert.equal(changes.length, 0);
    await run('set the master bedroom heat to 75');
    const last = changes.at(-1)!.change;
    assert.deepEqual([f(Number(last.heat)), f(Number(last.cool))], [75, 78], 'cooling moved up to keep its distance');
    assert.match((await run('set the AC in the master bedroom to 60'))!.response, /between 63°F and 82°F/);
    // A step stops where the nearer target meets the edge, both moving together.
    views.set(39, view(HOME[2], 'auto', 79, 81));
    await run('make the master bedroom warmer');
    assert.deepEqual([f(Number(changes.at(-1)!.change.heat)), f(Number(changes.at(-1)!.change.cool))], [80, 82]);
    // A target set past the edge on the card: "warmer" doesn't pull it back down.
    views.set(37, view(HOME[0], 'heat', 84, null));
    assert.match((await run('make it warmer upstairs'))!.response, /already at 84°F/);
  });

  it('the language a speaker heard it in, and simplified characters, tell Mandarin from Cantonese', () => {
    assert.equal(read('空调调到26度')?.lang, 'zh');
    assert.equal(readTemperatureCommand('把廚房温度調到21度', HOME, 'yue')?.lang, 'yue');
    assert.equal(readTemperatureCommand('廚房調到21度', HOME, 'zh')?.lang, 'zh');
  });

  it('leaves everything else alone', () => {
    for (const t of [
      'turn on the kitchen lights', 'set the kitchen lights to 50%', 'set the volume to 30 in the kitchen', 'turn up the music',
      "what's the temperature in the kitchen?", 'turn off the kitchen thermostat', 'set the kitchen to 5', 'turn the kitchen to 69',
      'set a timer for 10 minutes', 'make it louder', 'set the kitchen to 69 at 6 pm', 'I am cold',
      '廚房幾度？', '開廚房燈', '主人房冷', '主人房好冷', '調高音量', '廚房燈調低啲', '熄冷氣',
      'tăng âm lượng', 'bật đèn bếp', 'nhiệt độ trong bếp bao nhiêu',
      'set the water heater to 120', 'set the oven temperature to 350', 'turn up the heat lamp', 'set the heater fan to 3',
    ]) assert.equal(read(t), null, t);
  });

  it('sets the target of the mode it’s in, and says so in the language asked', async () => {
    const r = (await run('Set kitchen temperature to 69° f'))!;
    assert.equal(r.response, 'Kitchen is set to heat to 69°F.');
    assert.deepEqual(changes.map((x) => [x.id, heatF(38), x.source]), [[38, 69, 'chat']]);
    assert.equal((await run('廚房調到70度', 'voice'))!.response, '廚房暖氣調咗去70°F。');
    assert.equal(changes.at(-1)!.source, 'voice');
    assert.equal((await run('Chỉnh nhiệt độ bếp 68 độ'))!.response, 'Đã chỉnh sưởi bếp đến 68°F.');
    // 21 °C said, in a home in °F; and 21 alone, which can only be °C.
    await run('kitchen thermostat to 21 celsius');
    assert.equal(heatF(38), 70);
    await run('set the kitchen to 69');
    assert.equal((await run('把厨房温度调到21度'))!.response, '厨房暖气已调到70°F。');
    assert.equal(heatF(38), 70);
  });

  it('in auto, moves the target nearer the number, keeping them apart', async () => {
    // Both targets are sent, the one not asked about as it was.
    await run('set the master bedroom to 68');
    assert.deepEqual(changes.at(-1)!.change, { heat: set(68), cool: c(76) });
    await run('set the master bedroom to 78');
    assert.deepEqual(changes.at(-1)!.change, { heat: set(68), cool: set(78) });
    assert.match((await run('set the AC in the master bedroom to 77'))!.response, /^Master bedroom is set to keep it between 68°F and 77°F\.$/);
  });

  it('warmer and cooler go a step, 2 °F, or as many degrees as said; in auto both move', async () => {
    await run('make the kitchen warmer');
    assert.equal(heatF(38), 72);
    await run('樓上溫度調低三度');
    assert.equal(heatF(37), 63);
    await run('make the master bedroom cooler');
    assert.deepEqual([f(Number(changes.at(-1)!.change.heat)), f(Number(changes.at(-1)!.change.cool))], [64, 74]);
  });

  it('never beyond the range allowed: a number outside it is refused, a step stops at its edge', async () => {
    const r = (await run('set the kitchen to 85'))!;
    assert.equal(r.response, 'Chat and voice can set kitchen between 60°F and 82°F. Change that range in Settings → Devices, or use its card.');
    assert.equal(changes.length, 0);
    views.set(37, view(HOME[0], 'heat', 81, null));
    await run('make it warmer upstairs');
    assert.equal(heatF(37), 82, 'up to the edge, not past it');
    assert.match((await run('make it warmer upstairs'))!.response, /^2nd floor is already at 82°F, as far as Chat and voice can set it/);
    assert.equal(changes.length, 1);
  });

  it('turns one that’s off on, in the mode it was last in; never off', async () => {
    views.set(38, view(HOME[1], 'off', 68, 76));
    const r = (await run('set the kitchen to 69'))!;
    assert.equal(r.response, 'Kitchen is set to heat to 69°F. It was off, so I turned it on.');
    assert.deepEqual(changes.at(-1)!.change, { mode: 'heat', heat: set(69) });
  });

  it('asks which, or says why not: none there, protected, offline', async () => {
    assert.match((await run('set the thermostat to 69'))!.response, /^Which thermostat\? .*: 2nd Floor Thermostat, Kitchen Thermostat, M\. Bedroom Thermostat\.$/);
    assert.equal((await run('暖啲啦，溫度', 'voice')), null, 'no place and no clear step');
    assert.equal((await run('把温度调到21度', 'voice'))!.response, '哪个温控器？说上房间，比如“厨房调到21度”。');
    assert.match((await run('set the garage temperature to 60'))!.response, /^There’s no thermostat for “garage”/);
    protectedIds = [38];
    assert.equal((await run('set the kitchen to 69'))!.response, 'Kitchen Thermostat is protected, so it can only be changed from its card.');
    views.set(39, view(HOME[2], 'heat', 66, null, { online: false }));
    assert.equal((await run('set the master bedroom to 69'))!.response, 'Master bedroom isn’t connected right now.');
    assert.equal(changes.length, 0);
  });

  it('a slow thermostat is answered as on its way, and still changes (Honeywell took 36 s, 2026-12-02)', async () => {
    setThermostatCommandDepsForTests({
      places: () => HOME, read: async (id) => views.get(id)!, resumeMode: () => 'heat', isProtected: () => false,
      change: async (id, change, source) => {
        await new Promise((ok) => setTimeout(ok, 80));
        changes.push({ id, change, source });
        return { ...views.get(id)!, ...change } as ThermostatView;
      },
    });
    setThermostatSlowMsForTests(20);
    try {
      const r = (await run('set the kitchen to 69', 'voice'))!;
      assert.equal(r.response, 'Kitchen is being set to heat to 69°F. The thermostat is slow to answer, so it can take a minute.');
      assert.equal(changes.length, 0, 'answered before it landed');
      await new Promise((ok) => setTimeout(ok, 120));
      assert.equal(heatF(38), 69, 'and it lands');
      assert.equal((await run('廚房調到70度', 'voice'))!.response, '廚房暖氣調緊去70°F。恆溫器回應慢，可能要等一陣。');
    } finally { setThermostatSlowMsForTests(6_000); }
  });

  it('every thermostat at once for the house', async () => {
    const r = (await run('set the house to 68 degrees'))!;
    assert.deepEqual(changes.map((x) => x.id), [37, 38, 39]);
    assert.equal(r.actions.length, 3);
  });

  it('for Chat’s AI: the local model sets it; Claude asks first, and is told why not before asking', async () => {
    assert.deepEqual(await setThermostatByTool({ name: 'Kitchen Thermostat', temperature: 69 }, 'user:1'), { success: true, note: 'Kitchen is set to heat to 69°F.' });
    assert.deepEqual(await setThermostatByTool({ name: 'garage', temperature: 69 }, 'user:1'), { error: 'No thermostat is called or in “garage”. Thermostats: 2nd Floor Thermostat (Hallway), Kitchen Thermostat (Kitchen), M. Bedroom Thermostat (Master bedroom).' });
    const before = changes.length;
    const q = await thermostatToolQuestion({ name: 'upstairs', temperature: 70 }, 'warm up the second floor to 70', 'en');
    assert.ok('proposal' in q);
    assert.equal(askText(q.proposal), 'Should I set 2nd Floor Thermostat to 70 degrees Fahrenheit?');
    assert.equal(askText({ ...q.proposal, lang: 'yue' }), '係咪要將2nd Floor Thermostat調到華氏70度？');
    assert.equal(changes.length, before, 'nothing changed before the yes');
    assert.deepEqual(await thermostatToolQuestion({ name: 'kitchen', temperature: 90 }, 'x', 'en'), { error: 'Chat and voice can set Kitchen Thermostat between 60°F and 82°F. Change that range in Settings → Devices, or use its card.' });
  });
});
