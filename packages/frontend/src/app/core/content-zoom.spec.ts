import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ZOOM, pinchedZoom, scrollFor } from './content-zoom.ts';

describe('Pinch to zoom the content', () => {
  it('follows the fingers, in 5% steps, between 100% and the most', () => {
    assert.equal(pinchedZoom(1, 100, 150), 1.5);
    assert.equal(pinchedZoom(1.5, 200, 100), 1, 'pinched in, back to normal');
    assert.equal(pinchedZoom(1, 100, 103), 1, 'near 100% snaps to it');
    assert.equal(pinchedZoom(1, 100, 112), 1.1);
    assert.equal(pinchedZoom(1, 100, 500), MAX_ZOOM);
    assert.equal(pinchedZoom(1.2, 0, 50), 1.2, 'no spread to go by');
  });

  it('keeps the point between the fingers in place', () => {
    assert.equal(scrollFor(0, 300, 1, 2), 300);
    assert.equal(scrollFor(500, 200, 2, 1), 150);
    assert.equal(scrollFor(0, 100, 2, 1), 0, 'never above the top');
  });
});
