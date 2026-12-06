import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { soundPieces, unitsOf } from './lyrics-timing.ts';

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

  it('shares a timed word of several characters out a character each', () => {
    const u = unitsOf({ at: 0, text: '化雨', words: [{ at: 0, text: '化雨' }, { at: 1_000, text: '暖' }] }, 3_000);
    assert.deepEqual(u, [{ text: '化', start: 0, end: 500 }, { text: '雨', start: 500, end: 1_000 }, { text: '暖', start: 1_000, end: 2_200 }]);
  });
});

describe('Sounds over the characters', () => {
  it('gives each character its sound, letters and marks running together with none', () => {
    const line = '長街，love you';
    const sounds = ['coeng4', 'gaai1', null, null, null, null, null, null, null, null, null, null];
    assert.deepEqual(soundPieces(['長', '街，', 'love ', 'you'], line, sounds), [
      [{ text: '長', sound: 'coeng4' }], [{ text: '街', sound: 'gaai1' }, { text: '，', sound: null }],
      [{ text: 'love ', sound: null }], [{ text: 'you', sound: null }],
    ]);
    assert.deepEqual(soundPieces([line], line, null)[0].map((p) => p.text), ['長', '街', '，love ', 'you']);
  });

  it('keeps following the line when the timed words differ from it a little', () => {
    assert.deepEqual(soundPieces(['我', '愛'], '我 愛', ['ngo5', null, 'oi3']), [[{ text: '我', sound: 'ngo5' }], [{ text: '愛', sound: 'oi3' }]]);
  });
});
