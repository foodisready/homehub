import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sameKey } from './internal';

describe('sameKey', () => {
  it('takes only the same key, of any length, and nothing that isn’t text', () => {
    assert.equal(sameKey('a1b2c3', 'a1b2c3'), true);
    assert.equal(sameKey('a1b2c4', 'a1b2c3'), false);
    assert.equal(sameKey('a1b2c3x', 'a1b2c3'), false, 'longer');
    assert.equal(sameKey('', 'a1b2c3'), false);
    assert.equal(sameKey(undefined, 'a1b2c3'), false);
    assert.equal(sameKey(['a1b2c3'], 'a1b2c3'), false, 'a header sent twice');
  });
});
