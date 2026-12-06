import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { unitsOf } from './lyrics-timing.ts';

describe('Karaoke timing', () => {
  it('gives each Chinese character a syllable, punctuation riding along', () => {
    const u = unitsOf({ at: 10_000, text: '春風化雨，暖' }, 13_000);
    assert.deepEqual(u.map((x) => x.text), ['春', '風', '化', '雨，', '暖']);
    assert.equal(u[0].start, 10_000);
    assert.equal(u[4].end, 10_000 + 5 * 520, 'no slower than a syllable a half second, though the next line is 3 s away');
  });

  it('spreads a quick line over its time', () => {
    const u = unitsOf({ at: 0, text: '一二三四' }, 1_000);
    assert.deepEqual(u.map((x) => [x.start, x.end]), [[0, 250], [250, 500], [500, 750], [750, 1000]]);
  });

  it('weighs English words by their syllables', () => {
    const u = unitsOf({ at: 0, text: 'Another turning point' }, 2_400);
    assert.deepEqual(u.map((x) => x.text), ['Another ', 'turning ', 'point']);
    assert.ok(u[0].end - u[0].start > u[2].end - u[2].start, 'three syllables take longer than one');
  });

  it('uses the lyrics’ own word timing when they have it', () => {
    const u = unitsOf({ at: 0, text: '春風', words: [{ at: 0, text: '春' }, { at: 700, text: '風' }] }, 3_000);
    assert.deepEqual(u, [{ text: '春', start: 0, end: 700 }, { text: '風', start: 700, end: 1_900 }]);
  });
});
