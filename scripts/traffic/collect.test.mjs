// node --test scripts/traffic
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dayRange, merge, ourCheckoutsByDay, othersClones, render } from './collect.mjs';

const job = (started_at, checkout = true, conclusion = 'success') => ({
  started_at,
  steps: [{ name: 'Set up job', conclusion: 'success' }, ...(checkout ? [{ name: 'Run actions/checkout@11d5960a', conclusion }] : [])],
});
const at = (d, count, uniques) => ({ timestamp: `${d}T00:00:00Z`, count, uniques });
const repo = { name: 'o/r', stars: 3, forks: 1, watchers: 2 };

describe('traffic history', () => {
  it('counts our own jobs’ checkouts by day, not skipped jobs or jobs without one', () => {
    assert.deepEqual(ourCheckoutsByDay([
      job('2026-12-01T23:59:00Z'), job('2026-12-01T10:00:00Z'), job('2026-12-02T00:01:00Z'),
      job('2026-12-02T01:00:00Z', false), job('2026-12-02T02:00:00Z', true, 'skipped'), { started_at: null, steps: [] },
    ]), { '2026-12-01': 2, '2026-12-02': 1 });
  });

  it('keeps older days and replaces the days GitHub still shows', () => {
    const old = { days: { '2026-11-01': { views: 5, visitors: 2, clones: 30, cloners: 9, ours: 28 }, '2026-11-20': { views: 1, clones: 3 } } };
    const h = merge(old, {
      at: '2026-12-02T06:17:00Z',
      views: [at('2026-11-20', 4, 2), at('2026-12-02', 1, 1)],
      clones: [at('2026-11-20', 50, 20), at('2026-12-02', 30, 25)],
      ours: { '2026-11-20': 40, '2026-12-02': 28, '2026-10-01': 9 },
      referrers: [{ referrer: 'news.ycombinator.com', count: 3, uniques: 2 }], paths: [], repo,
    });
    assert.deepEqual(h.days['2026-11-01'], old.days['2026-11-01'], 'kept as it was');
    assert.deepEqual(h.days['2026-11-20'], { views: 4, visitors: 2, clones: 50, cloners: 20, ours: 40 });
    assert.deepEqual(h.days['2026-12-02'], { views: 1, visitors: 1, clones: 30, cloners: 25, ours: 28, stars: 3, forks: 1, watchers: 2 });
    assert.equal(h.days['2026-10-01'], undefined, 'a day GitHub no longer shows isn’t made up from our jobs alone');
    assert.deepEqual(Object.keys(h.days), ['2026-11-01', '2026-11-20', '2026-12-02'], 'in order');
    assert.equal(othersClones(h.days['2026-11-20']), 10);
    assert.equal(othersClones({ clones: 5, ours: 9 }), 0, 'never below zero');
  });

  it('renders totals, charts and the last 14 days', () => {
    const h = merge(null, {
      at: '2026-12-02T06:17:00Z', views: [at('2026-12-01', 12, 4)], clones: [at('2026-12-01', 60, 30)], ours: { '2026-12-01': 56 },
      referrers: [], paths: [{ path: '/o/r', title: 'o/r: HomeHub', count: 9, uniques: 3 }], repo,
    });
    const md = render(h);
    assert.match(md, /^# o\/r on GitHub/);
    assert.match(md, /\| Last 7 days \| 12 \| 4 \| 4 \| 60 \|/);
    assert.match(md, /\| 2026-12-01 \| 12 \| 4 \| 60 \| 30 \| 56 \| 4 \|/);
    assert.match(md, /xychart-beta/);
    assert.match(md, /★ 3 stars · 1 forks · 2 watching/);
    assert.match(md, /No other sites have sent visitors\./);
    assert.match(md, /\| o\/r: HomeHub \| 9 \| 3 \|/);
  });

  it('lists every day of a range', () => {
    assert.deepEqual(dayRange('2026-11-29', '2026-12-02'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });
});
