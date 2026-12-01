/**
 * "How do I…?" in Chat: which messages are questions about using HomeHub (and which aren't, so commands
 * and questions about the house go on as before), and HomeHub's own answers, without Claude.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-help-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
// No chat model and no Claude here.
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

import { getDb } from '../db';
import { answerHelp, forgetHints, guideText, helpInstructions, helpQuestion, TOPICS, userIdOf } from './help';
import { GUIDE_SECTIONS } from './guide-sections';
import { processMessage } from './nlp.service';

let admin = 0, member = 0;

before(() => {
  const db = getDb();
  admin = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Jeff', 'x', 'admin')").run().lastInsertRowid);
  member = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Mum', 'x', 'member')").run().lastInsertRowid);
  db.prepare("INSERT INTO devices (alias, ip) VALUES ('Porch light', '10.9.0.1')").run();
  db.prepare("INSERT INTO devices (alias, ip) VALUES ('Kitchen light', '10.9.0.2')").run();
  db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES ('Garage', '10.9.0.3', 'meross')").run();
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

beforeEach(() => forgetHints());

const topic = (text: string) => helpQuestion(text)?.topics[0]?.id ?? (helpQuestion(text)?.general ? 'general' : null);

describe('Which messages are questions about using HomeHub', () => {
  it('finds the topic asked about, in each language', () => {
    const cases: [string, string][] = [
      ['How does SOS work?', 'sos'],
      ['how do I set up my floor map?', 'map'],
      ['How to show second floor map', 'map'],
      ['What can I do with scheduling?', 'schedules'],
      ['How does it notify my loved one?', 'notifications'],
      ['how do i make the porch light come on at sunset', 'schedules'],
      ['What does Away mode do?', 'away'],
      ['Is there a way to use it with Siri?', 'siri'],
      ['how can I add my wife to homehub', 'people'],
      ['what is a scene', 'scenes'],
      ['SOS點樣用？', 'sos'],
      ['地圖點樣加第二層', 'map'],
      ['點樣用Siri', 'siri'],
      ['每日報平安點用？', 'checkin'],
      ['离家模式怎么用？', 'away'],
      ['语音提醒怎么设置', 'reminders'],
      ['SOS hoạt động thế nào?', 'sos'],
      ['Làm sao thêm tầng vào bản đồ?', 'map'],
      ['How do I add HomeHub to Google Home?', 'linked'],
      ['can I play an album by voice', 'music'],
      ['can you play a playlist', 'music'],
      ['how do I test the intercom', 'intercom'],
      ['how do I set up Alexa?', 'linked'],
      ['how do I make the Apple TV a home hub?', 'linked'],
      ['點樣加 HomeHub 落 Google Home？', 'linked'],
      ['怎么连接 Alexa？', 'linked'],
      ['Làm sao để kết nối Google Home?', 'linked'],
      ['how do I add a Matter device from Google Home?', 'devices'],
    ];
    for (const [text, id] of cases) assert.equal(topic(text), id, text);
    assert.equal(topic('can you play a playlist called Chill'), null, 'that one is played');
  });

  it('knows each topic’s own question, the ones offered to tap, in every language', () => {
    for (const t of TOPICS) {
      for (const lang of ['en', 'yue', 'zh', 'vi'] as const) assert.equal(topic(t.q[lang]), t.id, `${t.id} ${lang}: ${t.q[lang]}`);
    }
  });

  it('knows "what can HomeHub do?"', () => {
    for (const text of ['What can you do?', 'what can homehub do', 'What can I ask?', '你可以做咩？', 'HomeHub有咩功能', '你能做什么？', 'Bạn có thể làm gì?']) {
      assert.equal(topic(text), 'general', text);
    }
  });

  it('leaves commands and questions about the house alone', () => {
    for (const text of [
      'turn on the kitchen light', 'turn off all devices', '熄廚房燈', '開門口燈30分鐘', 'bật đèn bếp',
      "what's on right now?", 'Which devices are on right now?', 'how warm is it upstairs?', 'how much energy did we use this month?',
      "what's the temperature in the kitchen?", 'When is sunset today?', 'Show me all schedules', 'what schedules do I have',
      'help me', 'help', 'how do I turn off the kitchen light', 'yes', '係', 'run goodnight', 'pause the porch schedule',
      '廚房燈點樣', '冷氣點樣', 'is the garage door open?', 'remind Mum to take her medicine at 9 every morning',
    ]) {
      assert.equal(helpQuestion(text), null, text);
    }
  });

  it('reads who is asking', () => {
    assert.equal(userIdOf('user:12'), 12);
    assert.equal(userIdOf('siri:3'), 3);
    assert.equal(userIdOf('chat'), null);
  });
});

describe('HomeHub’s own answers', () => {
  const ctxAdmin = () => ({ who: `user:${admin}`, admin: true });
  const ctxMember = () => ({ who: `user:${member}`, admin: false });

  it('answers about SOS with who in this home would be told, and buttons to Family and notifications', () => {
    const a = answerHelp(helpQuestion('How does SOS work?')!, ctxAdmin(), false);
    assert.match(a.response, /call for help/i);
    assert.match(a.response, /nobody would be told/i);
    assert.deepEqual(a.help.links.map((l) => l.path), ['/family', '/family/sos', '/settings']);
    assert.deepEqual(a.help.links[2].query, { section: 'notifications' });
    assert.ok(!a.help.suggestions.includes('How does SOS work?'));
  });

  it('names the phones that would be told, and says when yours isn’t one', () => {
    getDb().prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://push.example/1', 'k', 'a')").run(admin);
    try {
      const mine = answerHelp(helpQuestion('How does SOS work?')!, ctxAdmin(), false).response;
      assert.match(mine, /reaches 1 phone \(Jeff\)/);
      assert.doesNotMatch(mine, /Your own phone/);
      const hers = answerHelp(helpQuestion('How does SOS work?')!, ctxMember(), false).response;
      assert.match(hers, /Your own phone isn’t getting HomeHub notifications/);
    } finally {
      getDb().prepare('DELETE FROM push_subscriptions').run();
    }
  });

  it('answers in the language asked, with this home’s own setup', () => {
    const a = answerHelp(helpQuestion('地圖點樣加第二層')!, ctxAdmin(), false);
    assert.match(a.response, /編輯地圖/);
    assert.match(a.response, /仲未有地圖/);
    assert.equal(a.help.links[0].label, '打開地圖');
    assert.deepEqual(a.help.links[0].query, { view: 'map' });
  });

  it('answers about Alexa, Google & Apple Home with whether this home shares, and the settings button', () => {
    const db = getDb();
    const off = answerHelp(helpQuestion('How do I set up Alexa?')!, ctxAdmin(), false);
    assert.match(off.response, /console\.home\.google\.com/);
    assert.match(off.response, /Sharing is off in this home\./);
    assert.deepEqual(off.help.links[0].query, { section: 'assistants' });
    db.prepare("INSERT INTO settings (key, value) VALUES ('matter_bridge', ?)").run(JSON.stringify({ enabled: true }));
    db.prepare("UPDATE devices SET matter_share = 1 WHERE alias IN ('Porch light', 'Kitchen light')").run();
    try {
      assert.match(answerHelp(helpQuestion('How do I set up Alexa?')!, ctxAdmin(), false).response, /Sharing is on, with 2 devices shared\./);
      assert.match(answerHelp(helpQuestion('點樣加 HomeHub 落 Google Home？')!, ctxAdmin(), false).response, /分享緊2個裝置/);
    } finally {
      db.prepare("DELETE FROM settings WHERE key = 'matter_bridge'").run();
      db.prepare('UPDATE devices SET matter_share = 0').run();
    }
  });

  it('tells a family member to ask an admin, and leaves out admin-only buttons', () => {
    const a = answerHelp(helpQuestion('How do I add a second floor to the map?')!, ctxMember(), false);
    assert.match(a.response, /Only an admin can change this: ask Jeff\./);
    const ai = answerHelp(helpQuestion('What does Claude add to Chat?')!, ctxMember(), false);
    assert.equal(ai.help.links.length, 0);
  });

  it('mentions Claude where it could set it up, once a day for each person, and never through Siri', () => {
    const asked = helpQuestion('What can I do with schedules?')!;
    assert.equal(answerHelp(asked, ctxAdmin(), false).help.hint, 'admin');
    assert.equal(answerHelp(asked, ctxAdmin(), false).help.hint, undefined);
    assert.equal(answerHelp(asked, ctxMember(), false).help.hint, 'member');
    assert.equal(answerHelp(asked, { who: `siri:${admin}`, admin: false }, false).help.hint, undefined);
    // Nothing Claude could set up: no hint.
    forgetHints();
    assert.equal(answerHelp(helpQuestion('How does SOS work?')!, ctxAdmin(), false).help.hint, undefined);
  });

  it('with Claude in use (but not answering this time), suggests what to say instead', () => {
    const a = answerHelp(helpQuestion('What can I do with schedules?')!, ctxAdmin(), true);
    assert.match(a.response, /try “Turn the porch light on at sunset every day”/);
    assert.equal(a.help.hint, undefined);
  });

  it('"what can HomeHub do?" describes this home and offers what isn’t tried yet', () => {
    const a = answerHelp(helpQuestion('What can you do?')!, ctxAdmin(), false);
    assert.match(a.response, /2 lights and plugs, a garage door/);
    assert.match(a.response, /SOS/);
    assert.equal(a.help.suggestions[0], 'What can I do with schedules?');
    const yue = answerHelp(helpQuestion('你可以做咩？')!, ctxAdmin(), false);
    assert.match(yue.response, /2個燈同插蘇/);
  });
});

describe('Through Chat', () => {
  it('a help question is answered with buttons and never switches anything', async () => {
    const r = await processMessage('How do I set up my floor map?', [], `user:${admin}`, 'admin');
    assert.match(r.response, /Edit map/);
    assert.equal(r.actions.length, 0);
    assert.equal(r.help?.links[0].path, '/dashboard');
  });
});

describe('The guide behind the answers', () => {
  it('has every section a topic answers from', () => {
    const titles = new Set(GUIDE_SECTIONS.map((s) => s.title));
    for (const t of TOPICS) for (const g of t.guide) assert.ok(titles.has(g), `${t.id}: "${g}"`);
  });

  it('gives Claude the topic’s sections, with the ones under them, and what it can set up', () => {
    const asked = helpQuestion('How do I make the porch light come on at sunset?')!;
    const text = guideText(asked.topics);
    assert.match(text, /^## Schedules/);
    const told = helpInstructions(asked, { who: `user:${member}`, admin: false });
    assert.match(told, /Turn the porch light on at sunset every day/);
    assert.match(told, /aren't an admin/);
    assert.ok(told.length < 12_000);
  });

  it('matches docs/USER_GUIDE.md (run scripts/build-guide.js after changing the guide)', (t) => {
    const guide = path.resolve(__dirname, '../../../../docs/USER_GUIDE.md');
    if (!fs.existsSync(guide)) return t.skip('the guide isn’t here');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { source } = require(path.resolve(__dirname, '../../scripts/build-guide.js'));
    const made = fs.readFileSync(path.resolve(__dirname, '../../src/nlp/guide-sections.ts'), 'utf8');
    assert.equal(made, source(fs.readFileSync(guide, 'utf8')));
  });
});
