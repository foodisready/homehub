/** "Is everything closed?" in four languages, answered from the garage doors and the alarm's doors and windows. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readOpeningsQuestion, sayOpenings } from './openings-question';
import type { Opening, OpeningsView } from '../home/openings';

const NOW = Date.parse('2026-12-02T23:00:00Z');
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const g = (name: string, state: Opening['state'], since: string | null = null): Opening => ({ key: `garage:${name}`, name, kind: 'garage', state, openSince: since, deviceId: 7 });
const s = (name: string, kind: 'door' | 'window', state: Opening['state'], since: string | null = null): Opening => ({ key: `alarm:${name}`, name, kind, state, openSince: since });
const view = (items: Opening[], connection = 'ready'): OpeningsView => ({ items, alarm: { connection, updatedAt: null, live: false, armed: 'disarmed' }, garagesCheckedAt: null, garageAlert: { on: true, minutes: 15, when: 'dark' } });
const HOUSE = [g('Garage Left', 'closed'), g('Garage Right', 'closed'), s('BACK DOOR', 'door', 'closed'), s('FRONT DOOR', 'door', 'closed'), s('KITCHEN', 'window', 'closed'), s('CENTER BASEMENT', 'window', 'unwatched'), s('L BASEMENT', 'window', 'unwatched')];

describe('is everything closed?', () => {
  it('reads the question in each language', () => {
    for (const [t, lang] of [
      ['Is everything closed?', 'en'], ['are all the doors and windows shut', 'en'], ['is anything open?', 'en'], ['is anything left open', 'en'],
      ['did I leave anything open?', 'en'], ["what's open?", 'en'], ['is the house closed up for the night', 'en'], ['are any windows open', 'en'],
      ['啲門窗閂晒未？', 'yue'], ['啲門窗閂曬未', 'yue'], ['門窗全部閂曬未呀', 'yue'], ['門窗全部閂晒未呀', 'yue'], ['有冇門窗開咗', 'yue'],
      ['门窗都关了吗？', 'zh'], ['有没有门窗开着', 'zh'],
      ['Cửa đã đóng hết chưa?', 'vi'], ['Có cửa nào mở không?', 'vi'],
    ] as const) assert.equal(readOpeningsQuestion(t), lang, t);
  });

  it('leaves the rest to the other questions and commands', () => {
    for (const t of ['is the garage closed?', 'is the kitchen light on?', 'close the garage', 'what is on?', '啲燈閂晒未', '車房門閂咗未', 'open the window',
      'turn off everything', 'đèn bếp bật chưa', 'is everything off',
      // Lights and plugs too, not only doors (review): left to the rules that see every device.
      '有冇嘢開咗', '有没有东西开着', '全部关了吗', '所有东西都关了吗', '全部閂晒未', '所有嘢閂晒未', '閂晒未', '閂咗未', '都閂咗未', '全部閂晒']) assert.equal(readOpeningsQuestion(t), null, t);
  });

  it('all closed, with what it can’t tell about said apart', () => {
    assert.equal(sayOpenings(view(HOUSE), 'en', NOW, false)!.response,
      'Everything\'s closed: both garage doors and all 3 doors and windows. 2 windows don’t report open or closed, so I can’t tell about them.');
    assert.equal(sayOpenings(view(HOUSE), 'yue', NOW, false)!.response, '全部閂晒：兩道車房門同3個門窗。有2個窗唔會報開定閂，唔知閂咗未。');
  });

  it('open: what and for how long, the rest closed', () => {
    const v = view([g('Garage Left', 'open', ago(25)), g('Garage Right', 'closed'), s('BACK DOOR', 'door', 'open', ago(2)), s('KITCHEN', 'window', 'closed')]);
    const r = sayOpenings(v, 'en', NOW, false)!;
    assert.equal(r.response, 'Open: Garage Left (25 min) and BACK DOOR (2 min). Everything else is closed.');
    assert.deepEqual(r.open.map((o) => o.name), ['Garage Left', 'BACK DOOR']);
    // A Cantonese speaker can't say BACK DOOR: the garage by its nickname, the rest counted.
    assert.equal(sayOpenings(v, 'yue', NOW, true, (o) => o.name === 'Garage Left' ? '左邊車房門' : o.name)!.response, '開咗：左邊車房門（25分鐘）同1個門。其他全部閂晒。');
  });

  it('a garage door not answering, or the alarm not answering, is said', () => {
    assert.equal(sayOpenings(view([g('Garage Left', 'unknown'), s('BACK DOOR', 'door', 'closed')]), 'en', NOW, false)!.response,
      'Everything\'s closed: the door. Garage Left isn’t answering, so I can’t tell.');
    assert.match(sayOpenings(view([s('BACK DOOR', 'door', 'closed')], 'error'), 'en', NOW, false)!.response, /The alarm isn’t answering, so the doors and windows may be out of date\.$/);
    assert.equal(sayOpenings(view([]), 'en', NOW, false), null);
  });
});
