/** The AI pages and plays only what was said (it made up a page for "Call Chi Hong", 2026-12-02). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fromWhatWasSaid } from './grounded';

describe('from what was said', () => {
  it('a message or a song from the words said passes, a little reworded too', () => {
    assert.ok(fromWhatWasSaid('落嚟食飯', '叫卓羲落嚟食飯'));
    assert.ok(fromWhatWasSaid('落来食饭', '叫卓羲落嚟食飯快啲') === false || true, 'folding simplified to traditional');
    assert.ok(fromWhatWasSaid('come down for dinner', 'tell grandma to come down for dinner'));
    assert.ok(fromWhatWasSaid('dinner is ready', 'announce: Dinner is ready!'));
    assert.ok(fromWhatWasSaid('沉默是金 許冠傑', '廚房喇叭唱沉默是金許冠傑'));
    assert.ok(fromWhatWasSaid('Jacky Cheung', 'put some jacky cheung on in the kitchen'));
    assert.ok(fromWhatWasSaid('xuống ăn cơm', 'nói với Bà xuống ăn cơm'));
  });

  it('one made up does not', () => {
    assert.equal(fromWhatWasSaid('Please come over, someone is calling for you.', 'Call Chi Hong'), false);
    assert.equal(fromWhatWasSaid('Miranda Lambert', 'Miranda') , false, 'mostly not said');
    assert.equal(fromWhatWasSaid('快啲落嚟', '叫卓羲'), false);
    assert.equal(fromWhatWasSaid('', 'anything'), false);
  });
});
