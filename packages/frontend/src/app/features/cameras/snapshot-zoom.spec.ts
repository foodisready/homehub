import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SHOT_ZOOM, NO_ZOOM, clampView, cssOf, panBy, settled, zoomAt } from './snapshot-zoom.ts';

describe('Zooming into a snapshot', () => {
  it('keeps the point between the fingers on the same part of the picture', () => {
    const v = zoomAt(NO_ZOOM, 2, 100, 50, 400, 225);
    assert.deepEqual(v, { s: 2, x: -100, y: -50 });
    // That point of the picture (100, 50) is still under (100, 50) of the frame.
    assert.equal(v.x + 100 * v.s, 100);
  });

  it('never shows past the picture\'s edges', () => {
    assert.deepEqual(panBy({ s: 2, x: -100, y: -50 }, 500, 500, 400, 225), { s: 2, x: 0, y: 0 });
    assert.deepEqual(panBy({ s: 2, x: -100, y: -50 }, -999, -999, 400, 225), { s: 2, x: -400, y: -225 });
  });

  it('stays between 1× and the most', () => {
    assert.equal(zoomAt(NO_ZOOM, 50, 0, 0, 400, 225).s, MAX_SHOT_ZOOM);
    assert.deepEqual(zoomAt({ s: 2, x: -50, y: -20 }, 0.3, 10, 10, 400, 225), NO_ZOOM);
    assert.deepEqual(clampView({ s: 1, x: -30, y: 5 }, 400, 225), NO_ZOOM);
  });

  it('pinched nearly back to normal, it is normal', () => {
    assert.deepEqual(settled({ s: 1.05, x: -5, y: -2 }, 400, 225), NO_ZOOM);
    assert.equal(settled({ s: 1.5, x: -5, y: -2 }, 400, 225).s, 1.5);
    assert.equal(cssOf(NO_ZOOM), '');
    assert.equal(cssOf({ s: 2, x: -1, y: -2 }), 'translate(-1px, -2px) scale(2)');
  });
});
