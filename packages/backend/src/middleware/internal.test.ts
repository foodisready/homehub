import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clearWrongKeysForTests, isLocalAddress, noteWrongKey, sameKey, waitFor } from './internal';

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

describe('wrong internal keys', () => {
  it('after 10 wrong keys an address waits a minute, then longer, up to 15 minutes', () => {
    clearWrongKeysForTests();
    const ip = '192.168.86.50', t0 = 1_000_000;
    for (let i = 0; i < 10; i++) assert.equal(noteWrongKey(ip, t0 + i), 0);
    assert.equal(waitFor(ip, t0 + 10), 0);
    assert.equal(noteWrongKey(ip, t0 + 20), 60_000);
    assert.equal(waitFor(ip, t0 + 30), 59_990);
    assert.equal(waitFor('192.168.86.51', t0 + 30), 0, 'another address');
    assert.equal(noteWrongKey(ip, t0 + 100_000), 120_000);
    for (let i = 0; i < 10; i++) noteWrongKey(ip, t0 + 200_000 + i);
    assert.equal(waitFor(ip, t0 + 200_010), 15 * 60_000 - 1);
    // An hour with no wrong key: the count starts again.
    assert.equal(noteWrongKey(ip, t0 + 200_010 + 60 * 60_000), 0);
  });

  it('never holds back this machine or its Docker networks', () => {
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '172.17.0.1', '::ffff:172.18.0.4', '172.31.255.1']) assert.equal(isLocalAddress(ip), true, ip);
    for (const ip of ['192.168.86.50', '172.15.0.1', '172.32.0.1', '10.0.0.2', '', undefined]) assert.equal(isLocalAddress(ip), false, String(ip));
  });
});
