import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alarmWords, clock, freshness, since, summarize, type Opening, type OpeningsView } from './openings-summary.ts';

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
      chips: [{ label: 'Garage ✓', tone: 'ok' }, { label: 'Doors ✓', tone: 'ok' }, { label: 'Windows ✓', tone: 'ok' }, { label: '1 with no status', tone: 'muted' }],
    });
  });

  it('open: names them with how long, garage first', () => {
    const v = view([g('Garage Left', 'open', ago(25)), s('BACK DOOR', 'door', 'open', ago(2)), s('KITCHEN', 'window', 'closed')]);
    assert.deepEqual(summarize(v, NOW), { tone: 'warn', headline: 'Open: Garage Left for 25 min, BACK DOOR for 2 min', chips: [] });
  });

  it('one open: how long it has been open and since when, never read as "ago"', () => {
    const v = view([g('Garage Left', 'open', ago(53)), s('KITCHEN', 'window', 'closed')]);
    assert.equal(summarize(v, NOW)!.headline, `Garage Left open for 53 min · since ${clock(ago(53), NOW)}`);
    assert.match(clock(ago(53), NOW), /^(\w{3},? )?(\w{3} \d+, )?\d{1,2}:\d{2}\s?[AP]M$/);
    assert.match(clock(ago(3 * 1440), NOW), /^\w{3} \d{1,2}:\d{2}\s?[AP]M$/);
    assert.match(clock(ago(10 * 1440), NOW), /^\w{3} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M$/);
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

describe('how fresh it is', () => {
  const NOW = Date.parse('2026-12-02T21:00:00Z');
  const t = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
  const g: Opening = { key: 'garage:1', name: 'Garage Left', kind: 'garage', state: 'closed', openSince: null, deviceId: 1 };
  const d: Opening = { key: 'alarm:1', name: 'BACK DOOR', kind: 'door', state: 'closed', openSince: null };
  const base = { garageAlert: { on: true, minutes: 15, when: 'dark' as const } };

  it('says when it was last checked, from the oldest of the garage openers and Alarm.com', () => {
    const v: OpeningsView = { ...base, items: [g, d], garagesCheckedAt: t(0.2), alarm: { connection: 'ready', updatedAt: t(2.5), live: false, armed: 'disarmed' } };
    assert.deepEqual(freshness(v, NOW), { label: 'Checked 2 min ago', tone: 'muted', detail: null });
  });

  it('Alarm.com telling HomeHub about changes as they happen is current', () => {
    const v: OpeningsView = { ...base, items: [g, d], garagesCheckedAt: t(0.3), alarm: { connection: 'ready', updatedAt: t(4), live: true, armed: 'disarmed' } };
    assert.equal(freshness(v, NOW)!.label, 'Checked just now');
  });

  it('amber, with why, when a source is old or not answering', () => {
    const old: OpeningsView = { ...base, items: [g, d], garagesCheckedAt: t(0.3), alarm: { connection: 'ready', updatedAt: t(12), live: false, armed: 'disarmed' } };
    assert.deepEqual(freshness(old, NOW), { label: 'Checked 12 min ago', tone: 'warn', detail: 'Alarm.com last answered 12 min ago, so this may be out of date.' });
    const down: OpeningsView = { ...base, items: [g, d], garagesCheckedAt: t(0.3), alarm: { connection: 'error', updatedAt: t(1), live: false, armed: 'disarmed' } };
    assert.equal(freshness(down, NOW)!.tone, 'warn');
    const garageOnly: OpeningsView = { ...base, items: [g], garagesCheckedAt: t(7), alarm: null };
    assert.equal(freshness(garageOnly, NOW)!.detail, 'The garage openers last answered 7 min ago, so this may be out of date.');
  });

  it('nothing to say with nothing to check', () => {
    assert.equal(freshness({ ...base, items: [], alarm: null }, NOW), null);
  });
});
