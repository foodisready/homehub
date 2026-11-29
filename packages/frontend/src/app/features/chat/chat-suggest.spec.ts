/**
 * Chat's suggestions while typing. Run with `npm run test:unit` (Node runs the TypeScript itself).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { score, suggest, type ChatName, type ChatNames } from './chat-suggest.ts';

const d = (name: string, extra: Partial<ChatName> = {}): ChatName =>
  ({ name, nicknames: [], room: null, on: false, mayOn: true, mayOff: true, kind: 'light', ...extra });

const names: ChatNames = {
  devices: [
    d('Kitchen ceiling lights', { room: 'Kitchen', nicknames: ['廚房燈', 'đèn bếp'] }),
    d('Kitchen counter lights', { room: 'Kitchen', on: true, nicknames: ['廚房燈'] }),
    d('Kitchen Island camera', { room: 'Kitchen', kind: 'other', on: null }),
    d('My office lamp', { room: 'Office' }),
    d('Office corner lamp', { room: 'Office', on: true }),
    d("Brenden's desk lamp", { room: "Brenden's room", nicknames: ['卓希枱燈'] }),
    d('Garage Left', { kind: 'door', mayOn: false, on: false }),
    d('Porch light', { room: 'Outside', on: true }),
  ],
  scenes: [{ name: 'Good night', nicknames: [] }, { name: 'Movie', nicknames: [] }],
  rooms: ["Brenden's room", 'Kitchen', 'Office', 'Outside'],
};

const texts = (t: string, r: string[] = []) => suggest(t, names, r).map((c) => c.text);

describe('Chat suggestions', () => {
  it('"turn on kitchen…" offers the kitchen lights, lights before the camera', () => {
    assert.deepEqual(texts('turn on kit'), ['turn on Kitchen lights', 'turn on Kitchen ceiling lights', 'turn on Kitchen counter lights', 'turn on Kitchen Island camera']);
    assert.ok(suggest('turn on kit', names).every((c) => !c.send), 'a name fills in the box');
  });

  it('a whole name offers how long, sent when tapped', () => {
    const chips = suggest('turn on Kitchen ceiling lights', names);
    assert.deepEqual(chips.map((c) => c.text), ['turn on Kitchen ceiling lights for 30 minutes', 'turn on Kitchen ceiling lights for 1 hour']);
    assert.ok(chips.every((c) => c.send));
    assert.deepEqual(texts('turn off Porch light'), []);
  });

  it('finds names typed with slips, and says the verb right', () => {
    assert.deepEqual(texts('turn on ffice'), ['turn on Office lights', 'turn on My office lamp', 'turn on Office corner lamp']);
    assert.deepEqual(texts('turn on office liights'), ['turn on Office lights']);
    assert.equal(texts('turn of office')[0], 'turn off Office lights');
    assert.equal(texts('Trun on kitchen c')[0], 'Turn on Kitchen ceiling lights');
    assert.ok(score('Brenden’s desk lamp', 'brendens desk') >= 80);
  });

  it('never offers what Chat won’t do: a garage door opened, or anything but a door to close', () => {
    assert.deepEqual(texts('open gar'), []);
    assert.deepEqual(texts('turn on gar'), []);
    assert.deepEqual(texts('close the gar'), ['close the Garage Left']);
  });

  it('Chinese and Vietnamese, with the nicknames in that language', () => {
    assert.deepEqual(texts('開廚房'), ['開廚房燈']);
    assert.deepEqual(texts('熄'), ['熄廚房燈'], 'only what is on, for 熄 alone');
    assert.deepEqual(texts('開廚房燈'), ['開廚房燈30分鐘', '開廚房燈1個鐘']);
    assert.deepEqual(texts('开厨'), []);
    assert.deepEqual(texts('bật đèn b'), ['bật đèn bếp']);
  });

  it('no verb yet: whole commands, the likely change first, and scenes', () => {
    assert.deepEqual(texts('porch'), ['Turn off Porch light']);
    assert.deepEqual(texts('office'), ['Turn off Office corner lamp', 'Turn on My office lamp']);
    assert.deepEqual(texts('good n'), ['Run Good night']);
    assert.deepEqual(texts('turn'), []);
    assert.deepEqual(texts('x'), []);
  });

  it('scenes after "run"', () => {
    assert.deepEqual(texts('run mo'), ['run Movie']);
  });

  it('an empty box offers recent commands', () => {
    assert.deepEqual(texts('', ['Turn off office light', 'Run Movie', 'a', 'b']), ['Turn off office light', 'Run Movie', 'a']);
    assert.deepEqual(suggest('turn on kit', null), []);
  });
});
