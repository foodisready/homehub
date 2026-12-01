/**
 * Chat: the names devices have in Google Home, Alexa and Apple Home, in English, Cantonese, Mandarin and
 * Vietnamese, for all of them or one; and it never takes a command or a "how do I…" question. Temp DB.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-app-names-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
process.env.OLLAMA_URL = 'http://127.0.0.1:59999';

import { getDb } from '../db';
import { answerAppNamesQuestion as ask } from './app-names';
import { processMessage } from './nlp.service';
import { getDriver } from '../drivers/registry';

const switched: string[] = [];

before(() => {
  const db = getDb();
  const add = db.prepare('INSERT INTO devices (alias, ip, driver_type, nicknames, matter_share, matter_name) VALUES (?, ?, ?, ?, ?, ?)');
  add.run('Kitchen ceiling lights', '10.2.0.1', 'shelly', JSON.stringify(['廚房天花板燈', 'đèn trần bếp']), 1, 'Kitchen ceiling');
  add.run('Kitchen counter lights', '10.2.0.2', 'shelly', JSON.stringify(['counter lights', '廚房枱面燈']), 1, 'Counter lights');
  add.run('Woman statue', '10.2.0.3', 'kasa', JSON.stringify(['客廳女人燈']), 1, null);
  add.run('Garage Left', '10.2.0.4', 'meross', '[]', 0, null);
  add.run('Porch', '10.2.0.5', 'kasa', JSON.stringify(['門口燈']), 0, null);
  db.prepare("INSERT INTO settings (key, value) VALUES ('matter_bridge', ?)").run(JSON.stringify({ enabled: true, passcode: 20202021, discriminator: 3840, serial: 'x' }));
  getDriver('kasa').setPower = async (ip: string) => { switched.push(ip); };
  getDriver('shelly').setPower = async (ip: string) => { switched.push(ip); };
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

describe('The names in Google Home, Alexa and Apple Home', () => {
  it('lists every shared device with its name there, in English', () => {
    const a = ask('What are the names in Google Home?')!;
    assert.equal(a.lang, 'en');
    assert.match(a.response, /- Kitchen ceiling lights: Kitchen ceiling/);
    assert.match(a.response, /- Kitchen counter lights: Counter lights/);
    assert.match(a.response, /- Woman statue\n/, 'its own name, said once');
    assert.doesNotMatch(a.response, /Porch|Garage/, 'only shared devices');
    for (const q of ['list the short names', 'Show me the device names in Alexa', 'which names does Apple Home use?']) assert.ok(ask(q), q);
  });

  it('answers for one device, by any of its names', () => {
    assert.equal(ask('What does Alexa call the kitchen counter lights?')!.response, 'Google Home, Alexa and Apple Home call Kitchen counter lights “Counter lights”.');
    assert.equal(ask("what's the woman statue called in Google Home?")!.response, 'Google Home, Alexa and Apple Home call Woman statue by its own name.');
    assert.equal(ask('What does Google call the porch?')!.response, 'Porch isn’t shared with Google Home, Alexa and Apple Home.');
  });

  it('in Cantonese, Mandarin and Vietnamese', () => {
    const yue = ask('Google Home 入面啲燈叫咩名？')!;
    assert.equal(yue.lang, 'yue');
    assert.match(yue.response, /^Google Home、Alexa 同 Apple Home 用呢啲名：/);
    assert.equal(ask('Alexa 點叫廚房枱面燈？')!.response, 'Google Home、Alexa 同 Apple Home 叫 Kitchen counter lights 做「Counter lights」。');
    const zh = ask('Google Home 里设备叫什么名字？')!;
    assert.equal(zh.lang, 'zh');
    assert.match(zh.response, /^Google Home、Alexa 和 Apple Home 用这些名字：/);
    const vi = ask('Trong Google Home các đèn tên gì?')!;
    assert.equal(vi.lang, 'vi');
    assert.match(vi.response, /^Trong Google Home, Alexa và Apple Home, các thiết bị có tên:/);
    assert.equal(ask('Alexa gọi đèn trần bếp là gì?')!.response, 'Google Home, Alexa và Apple Home gọi Kitchen ceiling lights là “Kitchen ceiling”.');
  });

  it('never takes a command, a "how do I" question, or anything without the other apps', () => {
    for (const q of ['turn on kitchen ceiling lights', 'how do I add HomeHub to Google Home?', 'how do I rename a device in Alexa?',
      '開廚房燈', '打开厨房灯', 'bật đèn bếp', 'what time is it', 'what is the name of the wifi', 'call mom']) {
      assert.equal(ask(q), null, q);
    }
  });

  it('says so while sharing is off', () => {
    const db = getDb();
    db.prepare("UPDATE settings SET value = json_set(value, '$.enabled', json('false')) WHERE key = 'matter_bridge'").run();
    assert.match(ask('What are the names in Alexa?')!.response, /Sharing with Google Home, Alexa and Apple Home is off/);
    db.prepare("UPDATE settings SET value = json_set(value, '$.enabled', json('true')) WHERE key = 'matter_bridge'").run();
  });

  it('is answered in Chat, switching nothing', async () => {
    const r = await processMessage('What does Alexa call the kitchen counter lights?', [], 'test', 'member');
    assert.match(r.response, /“Counter lights”/);
    assert.deepEqual(r.actions, []);
    assert.deepEqual(switched, []);
  });
});
