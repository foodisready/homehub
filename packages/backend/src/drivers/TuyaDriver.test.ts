/** A Tuya plug found busy for a moment gets a second try. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as net from 'node:net';
import { answerWithin, closeTuya, withTuyaRetry, TUYA_ANSWER_MS, TUYA_TRIES, TUYA_RETRY_WAIT_MS } from './TuyaDriver';

describe('Tuya retry', () => {
  it('tries again after a short wait when the plug is busy', async () => {
    const tries: number[] = [];
    const waits: number[] = [];
    const result = await withTuyaRetry(async (connectS) => {
      tries.push(connectS);
      if (tries.length === 1) throw new Error('connection timed out');
      return 'switched';
    }, async (ms) => { waits.push(ms); });
    assert.equal(result, 'switched');
    assert.deepEqual(tries, [2, 3]);
    assert.deepEqual(waits, [TUYA_RETRY_WAIT_MS]);
  });

  it('does it once: a plug that answers needs no second try', async () => {
    let n = 0;
    await withTuyaRetry(async () => { n++; }, async () => undefined);
    assert.equal(n, 1);
  });

  it('gives the last reason when both tries fail, in about the time one failure took before', async () => {
    let n = 0;
    await assert.rejects(withTuyaRetry(async () => { n++; throw new Error(`busy ${n}`); }, async () => undefined), /busy 2/);
    assert.equal(n, TUYA_TRIES.length);
    const worst = TUYA_TRIES.reduce((s, t) => s + t.connectS * 1000, 0) + TUYA_RETRY_WAIT_MS;
    assert.ok(worst <= 6000, `worst case ${worst} ms`);
  });
});

describe('Tuya answer time limit', () => {
  it('passes on an answer that comes in time', async () => {
    assert.equal(await answerWithin(Promise.resolve(true), 50), true);
  });

  it('gives up on a plug that took the connection but never answers, so the next check can try again', async () => {
    const never = new Promise<boolean>(() => {});
    await assert.rejects(answerWithin(never, 20), /no answer after 20 ms/);
  });

  it('passes on the plug’s own error', async () => {
    await assert.rejects(answerWithin(Promise.reject(new Error('bad key')), 50), /bad key/);
  });

  it('leaves a check, both tries and their answers, well inside the 5-minute poll', () => {
    const worst = TUYA_TRIES.reduce((s, t) => s + t.connectS * 1000 + 1000 + TUYA_ANSWER_MS, 0) + TUYA_RETRY_WAIT_MS;
    assert.ok(worst <= 15_000, `worst case ${worst} ms`);
  });
});

describe('Tuya connection closing', () => {
  it('closes a connection that ran out of time mid-handshake, so the plug isn’t left busy', async () => {
    // A stand-in plug that takes the connection and never answers the v3.5 handshake.
    let closed!: () => void;
    const sawClose = new Promise<void>((r) => { closed = r; });
    const server = net.createServer((sock) => { sock.resume(); sock.on('close', () => closed()); sock.on('error', () => {}); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as net.AddressInfo).port;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const TuyAPI = require('tuyapi');
    const device = new TuyAPI({ id: 'abcdefghijklmnopqrstuv', key: '0123456789abcdef', ip: '127.0.0.1', port, version: '3.5', issueGetOnConnect: false });
    device.on('error', () => {});
    try {
      await assert.rejects(answerWithin(device.connect(), 300), /no answer after 300 ms/);
      closeTuya(device);
      await answerWithin(sawClose, 2000);
    } finally {
      closeTuya(device);
      server.close();
      server.unref();
    }
  });

  it('closes a finished connection the usual way', () => {
    const calls: string[] = [];
    closeTuya({ disconnect: () => calls.push('disconnect'), client: { destroy: () => calls.push('destroy') } });
    assert.deepEqual(calls, ['disconnect', 'destroy']);
  });
});
