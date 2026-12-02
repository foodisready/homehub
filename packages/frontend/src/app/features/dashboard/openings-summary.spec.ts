import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alarmWords, since, summarize, type Opening, type OpeningsView } from './openings-summary.ts';

const NOW = Date.parse('2026-12-02T23:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const g = (name: string, state: Opening['state'], openSince: string | null = null): Opening => ({ key: `garage:${name}`, name, kind: 'garage', state, openSince, deviceId: 1 });
const s = (name: string, kind: 'door' | 'window', state: Opening['state'], openSince: string | null = null): Opening => ({ key: `alarm:${name}`, name, kind, state, openSince });
const view = (items: Opening[], armed: string | null = 'disarmed'): OpeningsView => ({ items, alarm: armed ? { connection: 'ready', updatedAt: null, armed } : null, garageAlert: { on: true, minutes: 15, when: 'dark' } });

describe('what’s open, at a glance', () => {
  it('all closed: one word, with each kind ticked and the windows the alarm doesn’t watch counted apart', () => {
    const v = view([g('Garage Left', 'closed'), g('Garage Right', 'closed'), s('BACK DOOR', 'door', 'closed'), s('KITCHEN', 'window', 'closed'), s('CENTER BASEMENT', 'window', 'unwatched')]);
    assert.deepEqual(summarize(v, NOW), {
      tone: 'ok', headline: 'All closed',
      chips: [{ label: 'Garage ✓', tone: 'ok' }, { label: 'Doors ✓', tone: 'ok' }, { label: 'Windows ✓', tone: 'ok' }, { label: '1 not watched by alarm', tone: 'muted' }],
    });
  });

  it('open: names them with how long, garage first', () => {
    const v = view([g('Garage Left', 'open', ago(25)), s('BACK DOOR', 'door', 'open', ago(2)), s('KITCHEN', 'window', 'closed')]);
    assert.deepEqual(summarize(v, NOW), { tone: 'warn', headline: 'Open: Garage Left · 25 min, BACK DOOR · 2 min', chips: [] });
  });

  it('a garage opener not answering is never taken for closed', () => {
    const v = view([g('Garage Left', 'unknown'), s('BACK DOOR', 'door', 'closed')]);
    const r = summarize(v, NOW)!;
    assert.equal(r.tone, 'warn');
    assert.equal(r.headline, 'Garage Left isn’t answering');
    assert.deepEqual(r.chips, [{ label: 'Doors ✓', tone: 'ok' }]);
  });

  it('more than three open: the rest counted', () => {
    const v = view(['A', 'B', 'C', 'D', 'E'].map((n) => s(n, 'window', 'open')));
    assert.equal(summarize(v, NOW)!.headline, 'Open: A, B, C, +2 more');
  });

  it('nothing to show without garage doors or alarm sensors', () => {
    assert.equal(summarize(view([], null), NOW), null);
  });

  it('says how long simply, and the alarm in the corner', () => {
    assert.deepEqual([since(ago(1), NOW), since(ago(59), NOW), since(ago(60), NOW), since(ago(95), NOW), since(ago(300), NOW)], ['1 min', '59 min', '1 hr', '1 hr 30 min', '5 hr']);
    assert.equal(alarmWords(view([], 'armed-away')), 'Armed · Away');
    assert.equal(alarmWords(view([], 'disarmed')), 'Alarm off');
    assert.equal(alarmWords(view([], null)), null);
  });
});
