/**
 * "Show me music commands", "what can I say?": the grouped list, in each language, with this home's
 * names; and every example in it run through Chat, which must understand it by its own rules (not
 * passed on to the AI model). Temp DB; device drivers are stand-ins, so nothing on the network switches.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-command-list-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');
process.env.OLLAMA_URL = 'http://127.0.0.1:1';
// Speech for Sonos isn't made here: the voice bridge's address answers nothing.
process.env.VOICE_RECORDING_URL = 'http://127.0.0.1:1';

import { getDb } from '../db';
import { getAllDrivers } from '../drivers/registry';
import { commandsAnswer, commandsQuestion, examples, homeForTests, type GroupId } from './command-list';
import { processMessage } from './nlp.service';
import { setVoiceSettings, recordBridgeReport } from '../system/voice-bridge';
import type { Lang } from './confirm';

let jeff = 0;

before(() => {
  const db = getDb();
  for (const d of getAllDrivers()) {
    const any = d as unknown as Record<string, unknown>;
    any.setPower = async () => undefined;
  }
  const add = db.prepare('INSERT INTO devices (alias, ip, room, driver_type, nicknames) VALUES (?, ?, ?, ?, ?)');
  add.run('192.168.86.208', '127.0.0.2', null, 'shelly', null);
  add.run('Kitchen ceiling lights', '127.0.0.3', 'Kitchen', 'shelly', JSON.stringify(['厨房吸顶灯', '廚房燈', 'đèn bếp']));
  add.run("Ethan's bed side lamp", '127.0.0.7', "Ethan's room", 'kasa', null);
  add.run('Kitchen & Patio Sonos', '127.0.0.1', 'Kitchen', 'sonos', JSON.stringify(['廚房喇叭']));
  add.run('Garage Left', '127.0.0.4', 'Garage', 'meross', JSON.stringify(['車房門', 'cửa gara']));
  add.run('Foyer camera', '127.0.0.5', 'Foyer', 'wyze', null);
  add.run('Roomba i8', '127.0.0.6', 'Kitchen', 'roomba', null);
  db.prepare("INSERT INTO scenes (name) VALUES ('Good night')").run();
  jeff = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Jeff', 'x', 'admin')").run().lastInsertRowid);
  db.prepare("INSERT INTO users (name, password_hash) VALUES ('brendenlu9@example.com', 'x')").run();
  db.prepare("INSERT INTO users (name, password_hash) VALUES ('kitchen', 'x')").run();
  db.prepare("INSERT INTO users (name, password_hash) VALUES ('ethan', 'x')").run();
  db.prepare("INSERT INTO users (name, password_hash) VALUES ('Ipad', 'x')").run();
  setVoiceSettings({ enabled: true, languages: ['en', 'yue', 'zh', 'vi'] });
  recordBridgeReport({ speakers: [{ name: 'HomeHub Voice 0adaaf', address: '10.1.0.5', connected: true }] });
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe('Showing what can be said', () => {
  it('reads the question in each language, and leaves commands and other questions alone', () => {
    const cases: [string, unknown][] = [
      ['show me music commands', { lang: 'en', groups: ['music'] }],
      ['what are the intercom commands?', { lang: 'en', groups: ['intercom'] }],
      ['show me some useful commands', { lang: 'en', groups: 'sample' }],
      ['what can I say?', { lang: 'en', groups: 'sample' }],
      ['list all commands', { lang: 'en', groups: 'all' }],
      ['有咩音樂指令？', { lang: 'yue', groups: ['music'] }],
      ['我可以講咩？', { lang: 'yue', groups: 'sample' }],
      ['所有指令', { lang: 'yue', groups: 'all' }],
      ['有什么指令', { lang: 'zh', groups: 'sample' }],
      ['cho tôi xem các lệnh nhạc', { lang: 'vi', groups: ['music'] }],
      ['tất cả các lệnh', { lang: 'vi', groups: 'all' }],
      ['turn on the kitchen lights', null], ['play some music', null], ['what can you do?', null],
      ['turn on the command center light', null], ['how do I play music?', null],
    ];
    for (const [text, want] of cases) assert.deepEqual(commandsQuestion(text), want, text);
  });

  it('groups them, with this home’s names, leaving out what it doesn’t have', () => {
    const r = commandsAnswer({ lang: 'en', groups: 'all' }, `user:${jeff}`);
    assert.match(r.response, /^What you can say:\n\nLights & plugs\n• turn on the Kitchen ceiling lights\n/);
    assert.match(r.response, /\n\nMusic\n• play some Jacky Cheung in the kitchen\n/);
    assert.match(r.response, /• tell Ethan to come downstairs/, 'a person by the name they’re called; not the kitchen tablet or the iPad, and a name before an email');
    assert.doesNotMatch(r.response, /192\.168|tell Kitchen|tell Ipad|Reminders/);
    assert.match(r.response, /\n\nRobot vacuum\n• vacuum the whole house\n• turn off the Roomba i8/);
    assert.ok(r.suggestions.length > 0 && r.suggestions.every((s) => /\?$/.test(s)), 'only questions to tap');
    const sample = commandsAnswer({ lang: 'en', groups: 'sample' }, `user:${jeff}`).response;
    assert.match(sample, /^Some things to try:/);
    assert.match(sample, /show me all commands/);
    assert.equal(commandsAnswer({ lang: 'en', groups: ['family'] }, `user:${jeff}`).response, 'There’s nothing in this home for that yet.', 'reminders need Claude');
    assert.match(commandsAnswer({ lang: 'yue', groups: ['lights'] }, `user:${jeff}`).response, /^你可以講：\n\n燈同插蘇\n• 開廚房燈/, 'traditional for Cantonese');
    assert.match(commandsAnswer({ lang: 'zh', groups: ['lights'] }, `user:${jeff}`).response, /• 打开厨房吸顶灯/, 'simplified for Mandarin');
    assert.match(r.response, /\n\nGarage door\n• close the Garage Left/);
    assert.match(r.response, /\n\nCameras\n• pause the cameras/);
    assert.match(r.response, /• is the garage door open\?/);
  });

  it('answers in Chat with buttons to tap', async () => {
    const r = await processMessage('show me intercom commands', [], `user:${jeff}`, 'admin');
    assert.match(r.response, /^You can say:\n\nIntercom\n/);
    assert.deepEqual(r.actions, []);
  });

  for (const lang of ['en', 'yue', 'zh', 'vi'] as Lang[]) {
    it(`every example in ${lang} is understood by Chat’s own rules`, async () => {
      const db = getDb();
      const h = homeForTests(`user:${jeff}`);
      const groups: GroupId[] = ['lights', 'scenes', 'music', 'intercom', 'questions', 'garage', 'cameras', 'vacuum'];
      const all = groups.flatMap((g) => examples(g, lang, h));
      assert.ok(all.length >= 8, `${lang}: ${all.length} examples`);
      const missed: string[] = [];
      for (const text of all) {
        db.prepare('DELETE FROM chat_commands').run();
        // Not understood, it goes on to the AI model, which isn't running here.
        await processMessage(text, [], `user:${jeff}`, 'admin').catch(() => undefined);
        const row = db.prepare('SELECT handled_by FROM chat_commands ORDER BY id DESC LIMIT 1').get() as { handled_by: string } | undefined;
        if (row?.handled_by !== 'rules') missed.push(text);
      }
      assert.deepEqual(missed, [], `${lang}: not understood by HomeHub’s own rules`);
    });
  }
});
