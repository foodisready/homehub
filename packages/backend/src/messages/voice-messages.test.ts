/** The voice bridge's copy of what it says on its own matches the catalog. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { voiceMessages, VOICE_IDS } from './voice-messages';

describe('Voice messages', () => {
  it('has every message in every language', () => {
    const v = voiceMessages();
    assert.deepEqual(Object.keys(v.messages), [...VOICE_IDS]);
    for (const [id, m] of Object.entries(v.messages)) for (const l of ['en', 'yue', 'zh', 'vi']) assert.ok(m[l], `${id} ${l}`);
    assert.equal(v.lists.yue.sep, '、');
  });

  it('matches the bridge’s copy (run scripts/build-voice-messages.js after changing them)', (t) => {
    const file = path.resolve(__dirname, '../../../voice-bridge/homehub_voice/messages.json');
    if (!fs.existsSync(file)) return t.skip('the voice bridge isn’t here');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { source } = require(path.resolve(__dirname, '../../scripts/build-voice-messages.js'));
    assert.equal(fs.readFileSync(file, 'utf8'), source());
  });
});
