/**
 * Tidying what a voice speaker heard before it's read, against a temp DB. Every case here was heard on
 * the HomeHub box (2026-11 and 12), found by scripts/replay-commands.js.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-voice-clean-'));

describe('the command in what a voice speaker heard', () => {
  let db: Database.Database;
  let clean: typeof import('./voice-clean');

  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    clean = await import('./voice-clean');
    const add = db.prepare("INSERT INTO devices (alias, ip, room, nicknames, driver_type) VALUES (?, ?, ?, ?, 'kasa')");
    add.run('Kitchen ceiling lights', '127.0.0.41', 'Kitchen', JSON.stringify(['廚房燈']));
    add.run('Oil painting lamps', '127.0.0.42', 'Living room', JSON.stringify(['油畫燈']));
    add.run('Living room statue', '127.0.0.43', 'Living room', null);
    db.prepare("INSERT INTO scenes (name) VALUES ('Good night')").run();
  });

  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('drops a sound or the wake word caught at the start', () => {
    for (const [heard, want] of [
      ['呃開廚房燈', '開廚房燈'], ['哼開阿亮燈', '開阿亮燈'], ['位老友熄油畫燈', '熄油畫燈'], ['老友開廚房燈', '開廚房燈'], ['老友記開廚房燈', '開廚房燈'], ['喂老友記，熄油畫燈', '熄油畫燈'], ['記熄阿亮燈', '熄阿亮燈'],
      ['冇有熄啊亮燈', '熄啊亮燈'], ['嗯，熄油畫燈', '熄油畫燈'], ['Um, turn on the kitchen ceiling lights', 'turn on the kitchen ceiling lights'],
    ]) assert.equal(clean.commandIn(heard), want, heard);
  });

  it('leaves a question, or words that would be nothing without the start, as they were', () => {
    assert.equal(clean.commandIn('有冇開廚房燈？'), '有冇開廚房燈？', '有冇 asks a question; only 冇有 is the wake word heard again');
    assert.equal(clean.commandIn('廚房燈開咗未'), '廚房燈開咗未');
    assert.equal(clean.commandIn('Okay.'), 'Okay.');
    assert.equal(clean.commandIn('嗯'), '嗯');
  });

  it('picks the command out of talk around it, the last sentence first', () => {
    assert.equal(clean.commandIn('Mm-hmm. Turn on living room lights.'), 'Turn on living room lights.');
    assert.equal(clean.commandIn('And those legs here. Turn on the kitchen ceiling lights for 30 minutes. I’m going to authorize this chunk.'),
      'Turn on the kitchen ceiling lights for 30 minutes');
    assert.equal(clean.commandIn('Good night. Thank you.'), 'Good night');
    assert.equal(clean.commandIn('Good night. Good night.'), 'Good night.', 'said twice: once');
  });

  it('never picks a sentence that only looks like a command', () => {
    const story = 'Here’s what’s going on. You’re going to turn around and put that in the market, okay? You’re going to pick a slow number.';
    assert.equal(clean.commandIn(story), story, '"going on" names no device');
    assert.equal(clean.commandIn('It was too long. Turn on the moon.'), 'It was too long. Turn on the moon.');
  });
});
