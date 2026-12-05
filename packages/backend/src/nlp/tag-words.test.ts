/** Chat's green tags: in the language the question was asked in, with devices named as it calls them. Temp DB. */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-tag-words-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');

import { getDb } from '../db';
import { tagWords, withTagWords } from './tag-words';

getDb().prepare('INSERT INTO devices (alias, ip, driver_type, nicknames) VALUES (?, ?, ?, ?)')
  .run('Garage Left', '127.0.0.9', 'meross', JSON.stringify(['Garage doors', 'cửa ga-ra bên trái', '左邊車房門', '左边车库门']));
after(() => { try { getDb().close(); } catch { /* closed */ } fs.rmSync(TMP, { recursive: true, force: true }); });

const closed = { tool: 'set_power_state', args: { alias: 'Garage Left', state: 'off' }, result: { success: true, alias: 'Garage Left', state: 'off', kind: 'door' } };

describe('Chat tags', () => {
  it('follow the language the question was asked in', () => {
    assert.equal(tagWords([], '叫大家落嚟食飯喇').lang, 'yue', 'not English because the answer lists English speaker names');
    assert.equal(tagWords([], '係').lang, 'yue');
    assert.equal(tagWords([], 'close the left garage').lang, 'en');
    assert.equal(tagWords([], 'đóng cửa ga-ra bên trái').lang, 'vi');
    assert.equal(tagWords([], 'turn off the lights', 'zh').lang, 'zh', 'HomeHub’s own choice wins');
  });

  it('name a switched device as that language calls it', () => {
    const r = withTagWords({ response: '閂緊左邊車房門。', actions: [closed] }, '閂左邊車房門');
    assert.equal((r.actions[0].result as { shown?: string }).shown, '左邊車房門');
    assert.equal(r.lang, 'yue');
    const en = withTagWords({ response: 'Closing Garage Left.', actions: [closed] }, 'close garage left');
    assert.equal((en.actions[0].result as { shown?: string }).shown, undefined, 'English keeps its own name');
  });
});
