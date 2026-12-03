/** 👎 on a Chat answer is kept, to fix. */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-feedback-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../db';
import { listFeedback, saveFeedback } from './feedback';

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

describe('an answer marked wrong', () => {
  it('keeps what was said, the answer, who answered and what was meant', () => {
    const jeff = Number(getDb().prepare("INSERT INTO users (name, password_hash) VALUES ('Jeff', 'x')").run().lastInsertRowid);
    saveFeedback({ said: '調整主人房溫度68度華氏', answer: '而家華氏51度，多雲。', by: 'rules', meant: 'set the master bedroom to 68' }, jeff);
    const [f] = listFeedback();
    assert.equal(f.said, '調整主人房溫度68度華氏');
    assert.equal(f.handledBy, 'rules');
    assert.equal(f.meant, 'set the master bedroom to 68');
    assert.equal(f.userName, 'Jeff');
  });

  it('needs what was said and the answer; trims, caps and ignores an unknown "by"', () => {
    assert.throws(() => saveFeedback({ said: '', answer: 'x' }, null), /required/);
    saveFeedback({ said: '  hi  ', answer: 'x'.repeat(5000), by: 'hacker' }, null);
    const [f] = listFeedback();
    assert.equal(f.said, 'hi');
    assert.equal(f.answer.length, 2000);
    assert.equal(f.handledBy, null);
  });
});
