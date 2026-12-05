/**
 * The message catalog: every entry complete in the four languages, using only the values it declares,
 * and every template filling without a stray brace. Plus the formats themselves.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from './catalog';
import { duration, fill, joinAnd, placeholders, say } from './say';
import { LANGS } from '../language/lang';

const SAMPLE: Record<string, unknown> = { device: 'Kitchen lights', devices: ['Garage Left', 'Garage Right'], names: ['A', 'B'], minutes: 90, several: true, verb: 'bật', state: 'on', phrase: 'x', n: 69 };

describe('The message catalog', () => {
  for (const [id, e] of Object.entries(ENTRIES)) {
    it(`${id}: all four languages, only its own values, and it fills`, () => {
      const declared = new Set(e.params ?? []);
      for (const lang of LANGS) {
        const text = e[lang];
        assert.ok(typeof text === 'string' && text.trim(), `${id} has no ${lang}`);
        for (const p of placeholders(text)) assert.ok(declared.has(p), `${id} (${lang}) uses {${p}}, which it doesn't declare`);
        const params = Object.fromEntries([...declared].map((p) => [p, SAMPLE[p] ?? 'x'])) as never;
        const out = fill(text, params, lang);
        assert.doesNotMatch(out, /[{}]/, `${id} (${lang}) left a brace: ${out}`);
      }
      for (const p of declared) {
        assert.ok(LANGS.some((l) => placeholders(e[l]).includes(p)), `${id} declares {${p}} but no language uses it`);
      }
    });
  }

  it('ids are area.thing, in lower case', () => {
    for (const id of Object.keys(ENTRIES)) assert.match(id, /^[a-z]+(\.[a-z_]+)+$/, id);
  });
});

describe('Templates', () => {
  it('fills values, formats and optional parts', () => {
    assert.equal(fill('Turned on {device}.', { device: 'Lamp' }, 'en'), 'Turned on Lamp.');
    assert.equal(fill('{d:and}', { d: ['A', 'B', 'C'] }, 'en'), 'A, B and C');
    assert.equal(fill('{d:and}', { d: ['A', 'B', 'C'] }, 'yue'), 'A、B同C');
    assert.equal(fill('{d:and}', { d: ['A', 'B'] }, 'vi'), 'A và B');
    assert.equal(fill('{d:list}', { d: ['A', 'B'] }, 'zh'), 'A、B');
    assert.equal(fill('{d:comma}', { d: ['A', 'B'] }, 'yue'), 'A, B');
    assert.equal(fill('{d:are} {d:them}', { d: ['A'] }, 'en'), 'is it');
    assert.equal(fill('{d:are} {d:them}', { d: ['A', 'B'] }, 'en'), 'are them');
    assert.equal(fill('On{m? for {m:duration}}.', { m: 30 }, 'en'), 'On for 30 minutes.');
    assert.equal(fill('On{m? for {m:duration}}.', { m: 0 }, 'en'), 'On.');
    assert.equal(fill('On{m? for {m:duration}}.', { m: undefined }, 'en'), 'On.');
  });

  it('refuses a placeholder with no value, rather than saying "{device}"', () => {
    assert.throws(() => fill('Turned on {device}.', {}, 'en'), /No value for \{device\}/);
    assert.throws(() => fill('Turned on {device', { device: 'x' }, 'en'), /Unclosed/);
    assert.throws(() => fill('{device:shout}', { device: 'x' }, 'en'), /Unknown format/);
  });

  it('says a while as each language does', () => {
    assert.equal(duration(30, 'en'), '30 minutes');
    assert.equal(duration(60, 'en'), '1 hour');
    assert.equal(duration(90, 'en'), '1 hour 30 minutes');
    assert.equal(duration(90, 'yue'), '1個鐘30分鐘');
    assert.equal(duration(120, 'zh'), '2小时');
    assert.equal(duration(90, 'vi'), '1 tiếng 30 phút');
    assert.equal(joinAnd(['A'], 'en'), 'A');
  });

  it('says a message, the English from Settings → Replies where it has a moment', () => {
    assert.equal(say('door.open.tap', 'yue'), '為咗安全，我唔會淨係聽講就開車房門。㩒下面個掣就開到，或者用主頁上面個掣。');
    assert.equal(say('power.on', 'yue', { device: '廚房燈', verb: '' }), '開咗廚房燈。');
    assert.equal(say('confirm.ask.close', 'yue', { names: '左邊車房門', minutes: null }), '係咪要閂左邊車房門？');
    assert.equal(say('confirm.ask.on', 'en', { names: 'Porch light', minutes: 30 }), 'Should I turn on Porch light for 30 minutes?');
  });
});

describe('Spaces in Chinese', () => {
  it('drops a template’s space between Chinese characters, keeps it beside English and inside a value', () => {
    assert.equal(fill('喺 {room} 播緊{what}。', { room: '廚房', what: '「陳奕迅 精選」' }, 'yue'), '喺廚房播緊「陳奕迅 精選」。');
    assert.equal(fill('喺 {room} 播緊{what}。', { room: 'Kitchen Sonos', what: '「十年」' }, 'yue'), '喺 Kitchen Sonos 播緊「十年」。');
    assert.equal(fill('{room} 大聲咗。', { room: '客廳' }, 'yue'), '客廳大聲咗。');
    assert.equal(fill('{room} 音量 {level}。', { room: '客廳', level: 30 }, 'zh'), '客廳音量 30。');
    assert.equal(fill('Playing on {room}.', { room: '廚房' }, 'en'), 'Playing on 廚房.', 'only languages written in Chinese characters');
  });
});
