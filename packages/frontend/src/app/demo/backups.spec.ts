import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUPS_KEPT, backupCounts, validBackups, withBackup, type Backup } from './backups.ts';
import { emptyState, type DemoState } from './demo-home.ts';

const day = (d: number) => new Date(2026, 11, d, 9);
const withItems = (...names: string[]): DemoState => ({ ...emptyState(), nextId: names.length + 1,
  items: names.map((name, i) => ({ id: i + 1, name, addedAt: '2026-12-01', ticked: false, tickedAt: null, cartQuantity: null, cartPriceCents: null, cartUnit: null })) });

describe('backups on the phone', () => {
  it('makes the first one straight away, then waits a week', () => {
    const first = withBackup([], withItems('milk'), day(1), true)!;
    assert.equal(first.length, 1);
    assert.equal(withBackup(first, withItems('milk', 'eggs'), day(5), true), null, 'four days on: not yet');
    assert.equal(withBackup(first, withItems('milk', 'eggs'), day(8), true)!.length, 2, 'a week on');
  });

  it('keeps the last three: the 4th replaces the 1st', () => {
    let list: Backup[] = [];
    for (const [i, d] of [1, 8, 15, 22, 29].entries()) list = withBackup(list, withItems(...Array.from({ length: i + 1 }, (_, k) => `thing ${k}`)), day(d), true)!;
    assert.equal(list.length, BACKUPS_KEPT);
    assert.deepEqual(list.map((b) => backupCounts(b).items), [5, 4, 3], 'newest first; the 1st and 2nd are gone');
  });

  it('never backs up an empty list, so a wiped one can’t push the good copies out', () => {
    const list = withBackup([], withItems('milk'), day(1), true)!;
    assert.equal(withBackup(list, emptyState(), day(20), true), null);
    assert.equal(withBackup(list, emptyState(), day(20), false), null);
  });

  it('skips one the same as the newest', () => {
    const list = withBackup([], withItems('milk'), day(1), true)!;
    assert.equal(withBackup(list, withItems('milk'), day(20), true), null);
  });

  it('backs up straight away before something replaces it', () => {
    const list = withBackup([], withItems('milk'), day(1), true)!;
    assert.equal(withBackup(list, withItems('milk', 'eggs'), day(2), false)!.length, 2);
  });

  it('keeps its own copy, not the live list', () => {
    const s = withItems('milk');
    const [b] = withBackup([], s, day(1), true)!;
    s.items[0].name = 'changed';
    assert.equal(b.state.items[0].name, 'milk');
  });

  it('reads back only real backups', () => {
    assert.deepEqual(validBackups(undefined), []);
    assert.equal(validBackups([{ at: 'x', state: withItems('a') }, { nope: 1 }, null]).length, 1);
  });
});
