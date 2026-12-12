/**
 * The intercom: reading a page or a reply in each language, and where it goes: the voice speakers (all,
 * or those in the room), the person's phone, and back to whoever paged. Temp DB; no Sonos here, so
 * nothing is played on the network.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `homehub-page-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

import { getDb } from '../db';
import { setUserNicknames } from '../auth/auth.service';
import { forgetPagesForTests, nicknameProblem, readPage, runPageCommand, runPageTool, voiceIn } from './page';
import { clearQueueForTests, pendingAnnouncements } from './reminders';
import { forgetCastForTests, noteCast } from '../cast/speakers';
import { inQuietHours, pageSpeakerPrefs, pageVerdict, setPageSpeakerPref } from './page-speakers';
import { recordBridgeReport, setVoiceSettings } from '../system/voice-bridge';
import { processMessage } from '../nlp/nlp.service';

let jeff = 0, ethan = 0;

before(() => {
  const db = getDb();
  jeff = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Jeff', 'x', 'admin')").run().lastInsertRowid);
  ethan = Number(db.prepare("INSERT INTO users (name, password_hash) VALUES ('Ethan', 'x')").run().lastInsertRowid);
  db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://push.invalid/e', 'k', 'a')").run(ethan);
  setVoiceSettings({ enabled: true, languages: ['en', 'yue', 'zh', 'vi'] });
  recordBridgeReport({ speakers: [
    { name: 'Kitchen speaker', address: '10.1.0.5', connected: true },
    { name: 'Den speaker', address: '10.1.0.6', connected: true },
  ] });
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

beforeEach(() => { clearQueueForTests(); forgetPagesForTests(); });

describe('The intercom', () => {
  it('reads a page or a reply in each language, and leaves everything else alone', () => {
    const cases: [string, Record<string, unknown> | null][] = [
      ['announce dinner is ready', { op: 'page', message: 'dinner is ready' }],
      ['tell the kitchen dinner is ready', { op: 'page', message: 'dinner is ready' }],
      ['ask Ethan to come downstairs', { op: 'page', message: 'please come downstairs' }],
      ['tell everyone we leave in 5 minutes', { op: 'page', message: 'we leave in 5 minutes' }],
      ['let Jeff know the car is here', { op: 'page', message: 'the car is here' }],
      ['reply I am coming', { op: 'reply', message: 'I am coming' }],
      ['廣播食飯喇', { op: 'page', message: '食飯喇', lang: 'yue' }],
      ['叫Ethan落嚟食飯', { op: 'page', message: '落嚟食飯', lang: 'yue' }],
      ['跟Ethan说下来吃饭', { op: 'page', message: '下来吃饭', lang: 'zh' }],
      ['覆佢話就嚟', { op: 'reply', message: '就嚟', lang: 'yue' }],
      ['同大家講食飯喇', { op: 'page', message: '食飯喇', lang: 'yue' }], ['話俾大家知食飯喇', { op: 'page', message: '食飯喇' }],
      ['叫大家落嚟食飯', { op: 'page', message: '落嚟食飯' }], ['通知Ethan落嚟食飯', { op: 'page', message: '落嚟食飯' }],
      // Calling everyone to eat, said on its own (2026-12-12: "dinner time"); asking whether someone has eaten isn't.
      ['大家食飯喇', { op: 'page', to: { kind: 'everyone' }, message: '大家食飯喇', lang: 'yue' }], ['佢叫咩名', null],
      ['開飯啦', { op: 'page', to: { kind: 'everyone' } }], ['吃饭了', { op: 'page', to: { kind: 'everyone' }, lang: 'zh' }],
      ['食飯未', null], ['吃饭了吗', null], ['食飯', null], ['今晚食飯', null],
      ['dinner time', { op: 'page', to: { kind: 'everyone' }, message: 'dinner time' }],
      ["it's dinner time", { op: 'page', to: { kind: 'everyone' } }], ["dinner's ready", { op: 'page', to: { kind: 'everyone' } }],
      ['dinner is ready everyone', { op: 'page', to: { kind: 'everyone' } }], ['Lunch time!', { op: 'page', message: 'Lunch time' }],
      ["what's for dinner", null], ['dinner ideas', null], ['dinner time recipes', null], ['what time is dinner', null],
      ['ăn cơm thôi', { op: 'page', to: { kind: 'everyone' }, message: 'ăn cơm thôi', lang: 'vi' }],
      ['cả nhà xuống ăn cơm nào', { op: 'page', to: { kind: 'everyone' } }], ['cơm chín rồi', { op: 'page', to: { kind: 'everyone' } }],
      ['ăn cơm chưa', null], ['ăn cơm', null],
      // Broadcast, said every way (2026-12-12).
      ['hey google broadcast dinner time', { op: 'page', to: { kind: 'everyone' }, message: 'dinner time' }],
      ['Hey Google, broadcast dinner is ready', { op: 'page', message: 'dinner is ready' }],
      ['ok google broadcast that we leave in 5 minutes', { op: 'page', message: 'we leave in 5 minutes' }],
      ['send a broadcast dinner is ready', { op: 'page', to: { kind: 'everyone' }, message: 'dinner is ready' }],
      ['make an announcement: the car is here', { op: 'page', message: 'the car is here' }],
      ['broadcast message dinner is ready', { op: 'page', message: 'dinner is ready' }],
      ['broadcast saying dinner is ready', { op: 'page', message: 'dinner is ready' }],
      ['broadcast to the kitchen dinner is ready', { op: 'page', to: { kind: 'room', said: 'kitchen' }, message: 'dinner is ready' }],
      ['廣播去Den食飯喇', { op: 'page', to: { kind: 'room', said: 'Den' }, message: '食飯喇' }],
      ['喺Den廣播食飯喇', { op: 'page', to: { kind: 'room', said: 'Den' }, message: '食飯喇' }],
      ['廣播俾Ethan落嚟食飯', { op: 'page', message: '落嚟食飯' }],
      ['廣播到齊喇', { op: 'page', to: { kind: 'everyone' }, message: '到齊喇' }],
      ['phát thanh ăn cơm', { op: 'page', to: { kind: 'everyone' }, message: 'ăn cơm', lang: 'vi' }],
      ['phát loa cả nhà xuống ăn cơm', { op: 'page', to: { kind: 'everyone' }, message: 'xuống ăn cơm' }],
      ['hey google what time is it', null], ['google play music', null],
      // No account by that name (from Chat: 叫卓羲落嚟食飯快啲落嚟): called by name on every speaker.
      ['叫卓羲落嚟食飯快啲落嚟', { op: 'page', to: { kind: 'everyone', name: '卓羲' }, message: '落嚟食飯快啲落嚟', lang: 'yue' }],
      ['叫卓熙落嚟食飯', { op: 'page', to: { kind: 'everyone', name: '卓熙' }, message: '落嚟食飯' }],
      ['叫婆婆過嚟食飯', { op: 'page', to: { kind: 'everyone', name: '婆婆' }, message: '過嚟食飯' }],
      ['叫卓羲下来吃饭', { op: 'page', to: { kind: 'everyone', name: '卓羲' }, message: '下来吃饭', lang: 'zh' }],
      ['同卓羲講落嚟食飯', { op: 'page', to: { kind: 'everyone', name: '卓羲' }, message: '落嚟食飯' }],
      ['叫Grandma落嚟食飯', { op: 'page', to: { kind: 'everyone', name: 'Grandma' }, message: '落嚟食飯' }],
      ['叫車去機場', null], ['叫外賣', null], ['叫醒我', null], ['叫人落嚟幫手', null], ['佢叫卓羲', null], ['叫卓羲', null],
      ['叫做卓羲', null], ['叫咩名呀', null],
      ['thông báo ăn cơm', { op: 'page', message: 'ăn cơm', lang: 'vi' }],
      ['nói với Ethan xuống ăn cơm', { op: 'page', message: 'xuống ăn cơm', lang: 'vi' }],
      ['tell me a joke', null], ['turn on the kitchen lights', null], ['call the kitchen', null],
      ['what time is it', null], ['叫咩名', null], ['bật đèn bếp', null], ['tell Bob hello', null],
    ];
    for (const [text, want] of cases) {
      const got = readPage(text) as Record<string, unknown> | null;
      if (!want) { assert.equal(got, null, text); continue; }
      for (const [k, v] of Object.entries(want)) assert.deepEqual(got?.[k], v, `${text}: ${k}`);
    }
  });

  it('a page to everyone is said on every voice speaker, with who it’s from', async () => {
    const r = (await runPageCommand('announce dinner is ready', `user:${jeff}`))!;
    assert.equal(r.response, 'Paging Kitchen speaker and Den speaker: “dinner is ready”');
    const [a] = pendingAnnouncements();
    assert.equal(a.text, 'Jeff says: dinner is ready');
    assert.equal(a.speakers, undefined, 'every speaker');
  });

  it('a page to a room is said only on that room’s speaker', async () => {
    const r = (await runPageCommand('tell the kitchen dinner is ready', `user:${jeff}`))!;
    assert.equal(r.response, 'Paging Kitchen speaker: “dinner is ready”');
    assert.deepEqual(pendingAnnouncements()[0].speakers, ['Kitchen speaker']);
    assert.match((await runPageCommand('tell the garage dinner is ready', `user:${jeff}`))?.response ?? 'not a page', /not a page/);
  });

  it('a page to a person is said everywhere, by name, and goes to their phone; in Cantonese', async () => {
    const r = (await runPageCommand('叫Ethan落嚟食飯', `user:${jeff}`))!;
    assert.equal(r.response, '通知緊廚房、Den speaker、Ethan部手機：「落嚟食飯」');
    assert.equal(pendingAnnouncements()[0].text, 'Ethan，Jeff話：落嚟食飯');
    assert.equal(pendingAnnouncements()[0].lang, 'yue');
  });

  it('what the family calls someone pages them, on the speakers and their phone, said back by that name', async () => {
    setUserNicknames(ethan, ['卓羲', 'Little E']);
    try {
      const r = (await runPageCommand('叫卓羲落嚟食飯', `user:${jeff}`))!;
      assert.equal(r.response, '通知緊廚房、Den speaker、卓羲部手機：「落嚟食飯」', 'their phone too');
      assert.equal(pendingAnnouncements()[0].text, '卓羲，Jeff話：落嚟食飯');
      clearQueueForTests();
      await runPageCommand('tell little e to come down', `user:${jeff}`);
      assert.match(pendingAnnouncements()[0].text, /^little e, Jeff says: come down$/i);
    } finally { setUserNicknames(ethan, []); }
  });

  it('a page in Cantonese or Mandarin names people by their Chinese nicknames, which the voice can say', async () => {
    setUserNicknames(ethan, ['Little E', '卓羲']);
    setUserNicknames(jeff, ['爸爸']);
    try {
      await runPageCommand('叫Ethan落嚟食飯', `user:${jeff}`);
      assert.equal(pendingAnnouncements()[0].text, '卓羲，爸爸話：落嚟食飯', 'both, though Ethan was called by his English name');
      clearQueueForTests();
      await runPageCommand('廣播食飯喇', `user:${jeff}`);
      assert.equal(pendingAnnouncements()[0].text, '爸爸話：食飯喇');
      clearQueueForTests();
      await runPageCommand('跟Ethan说下来吃饭', `user:${jeff}`);
      assert.match(pendingAnnouncements()[0].text, /^卓羲.*爸爸/, 'Mandarin too');
      clearQueueForTests();
      await runPageCommand('tell Ethan to come down', `user:${jeff}`);
      assert.match(pendingAnnouncements()[0].text, /^Ethan, Jeff says/, 'English stays English');
      clearQueueForTests();
      const r = (await runPageCommand('叫Ethan落嚟食飯', `user:${jeff}`))!;
      assert.match(r.response, /Ethan部手機/, 'Chat still names the account');
    } finally { setUserNicknames(ethan, []); setUserNicknames(jeff, []); }
  });

  it('a nickname is one person’s, at most 30 characters, 10 of them', () => {
    assert.deepEqual(setUserNicknames(ethan, [' 卓羲 ', '卓羲', 'E']), ['卓羲', 'E'], 'trimmed, once each');
    assert.throws(() => setUserNicknames(jeff, ['卓羲']), /already Ethan’s/);
    assert.throws(() => setUserNicknames(jeff, ['ethan']), /already Ethan’s/, 'another person’s own name');
    assert.throws(() => setUserNicknames(jeff, ['x'.repeat(31)]), /too long/);
    assert.throws(() => setUserNicknames(jeff, Array.from({ length: 11 }, (_, i) => `n${i}`)), /At most 10/);
    assert.throws(() => setUserNicknames(jeff, '卓羲'), /must be a list/);
    setUserNicknames(ethan, []);
  });

  it('a nickname can’t take a room’s, everyone’s or another person’s page (security review)', () => {
    const check = (n: string, id = ethan) => nicknameProblem(n, id);
    assert.match(check('Kitchen speaker')!, /room or speaker/, 'its pages would go to their phone');
    assert.match(check('kitchen')!, /room or speaker/);
    assert.match(check('kitchen dinner')!, /room or speaker/, 'a room at its start (security review)');
    assert.match(check('everyone')!, /something else/);
    assert.match(check('大家')!, /something else/);
    assert.match(check('me')!, /something else/);
    assert.match(check('佢仔')!, /something else/);
    assert.match(check('E')!, /too short/);
    assert.match(check('JÉFF')!, /already Jeff’s/, 'compared as the intercom compares names');
    assert.equal(check('卓羲'), null);
    assert.equal(check('Daisy'), null, 'D is only 啲 in Chinese');
    // Saved before a room had that name: the room's page stays the room's.
    getDb().prepare("UPDATE users SET nicknames = ? WHERE id = ?").run(JSON.stringify(['kitchen dinner']), ethan);
    try {
      assert.deepEqual(readPage('tell kitchen dinner is ready')!, { op: 'page', to: { kind: 'room', said: 'kitchen' }, message: 'dinner is ready', lang: 'en' });
    } finally { getDb().prepare('UPDATE users SET nicknames = NULL WHERE id = ?').run(ethan); }
    // Through the route's check: refused, nothing saved.
    assert.throws(() => setUserNicknames(ethan, ['卓羲', 'kitchen'], (n) => nicknameProblem(n, ethan)), /room or speaker/);
  });

  it('pages only the speakers chosen, and not one in its quiet hours, saying so', async () => {
    const db = getDb();
    try {
      setPageSpeakerPref('voice:Den speaker', false, null, null);
      let r = (await runPageCommand('announce dinner is ready', `user:${jeff}`))!;
      assert.equal(r.response, 'Paging Kitchen speaker: “dinner is ready”', 'the Den speaker is turned off for pages');
      assert.deepEqual(pendingAnnouncements()[0].speakers, ['Kitchen speaker']);
      clearQueueForTests();
      // Quiet all day, so it's quiet now: left out, and said.
      setPageSpeakerPref('voice:Den speaker', true, '00:00', '23:59');
      r = (await runPageCommand('announce dinner is ready', `user:${jeff}`))!;
      assert.equal(r.response, 'Paging Kitchen speaker: “dinner is ready” Not said on Den speaker: its quiet hours.');
      clearQueueForTests();
      // A room page respects it too: the kitchen's only speaker turned off, nowhere to say it.
      setPageSpeakerPref('voice:Kitchen speaker', false, null, null);
      r = (await runPageCommand('tell the kitchen dinner is ready', `user:${jeff}`))!;
      assert.match(r.response, /nowhere to say it/);
    } finally { db.prepare("DELETE FROM settings WHERE key IN ('page_speakers', 'cast_page_skip')").run(); }
  });

  it('keeps each speaker’s choice, quiet hours past midnight, and the Google speakers turned off before', () => {
    const db = getDb();
    try {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('cast_page_skip', ?)").run(JSON.stringify(['abc']));
      assert.deepEqual(pageSpeakerPrefs()['cast:abc'], { use: false }, 'turned off before the list: still off');
      setPageSpeakerPref('sonos:12', true, '22:00', '07:00');
      const p = pageSpeakerPrefs();
      assert.deepEqual(p['sonos:12'], { use: true, quietFrom: '22:00', quietTo: '07:00' });
      assert.deepEqual(p['cast:abc'], { use: false }, 'carried into the new list');
      const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 12, h, m));
      assert.equal(inQuietHours(p['sonos:12'], at(23), 'UTC'), true);
      assert.equal(inQuietHours(p['sonos:12'], at(6, 59), 'UTC'), true);
      assert.equal(inQuietHours(p['sonos:12'], at(7), 'UTC'), false);
      assert.equal(inQuietHours(p['sonos:12'], at(12), 'UTC'), false);
      assert.equal(pageVerdict('sonos:12', at(23), p, 'UTC'), 'quiet');
      assert.equal(pageVerdict('cast:abc', at(12), p, 'UTC'), 'off');
      assert.equal(pageVerdict('sonos:99', at(23), p, 'UTC'), 'yes', 'not listed: used');
      assert.throws(() => setPageSpeakerPref('sonos:12', true, '22:00', null), /start and an end/);
      assert.throws(() => setPageSpeakerPref('sonos:12', true, '25:00', '07:00'), /start and an end/);
      assert.throws(() => setPageSpeakerPref('fridge', true, null, null), /isn’t a speaker/);
      setPageSpeakerPref('sonos:12', true, null, null);
      assert.equal(pageSpeakerPrefs()['sonos:12'], undefined, 'back to the default: not kept');
    } finally { db.prepare("DELETE FROM settings WHERE key IN ('page_speakers', 'cast_page_skip')").run(); }
  });

  it('a Google speaker named for a room is the room, but never a household member', () => {
    const home = [{ address: '127.0.0.1', netmask: '255.0.0.0' }] as never;
    noteCast([
      { id: 'g1', name: 'Ethan’s Room speaker', model: 'Google Home Mini', host: '127.0.0.2', port: 8009, seen: Date.now() },
      { id: 'g2', name: 'Ethan', model: 'Google Home Mini', host: '127.0.0.3', port: 8009, seen: Date.now() },
      { id: 'g3', name: 'Ethan to come down', model: 'Google Home Mini', host: '127.0.0.4', port: 8009, seen: Date.now() },
    ], home);
    try {
      assert.equal((readPage("tell Ethan's room dinner is ready") as { to: { kind: string } }).to.kind, 'room');
      assert.deepEqual((readPage('tell Ethan to come down') as { to: unknown }).to, { kind: 'person', id: ethan, name: 'Ethan' }, 'Ethan, not a device calling itself Ethan');
    } finally { forgetCastForTests(); }
  });

  it('a reply goes back to whoever paged; with nothing paged lately, says so', async () => {
    assert.equal((await runPageCommand('reply coming', `user:${ethan}`))!.response, 'There’s no page in the last 15 minutes to reply to.');
    await runPageCommand('tell Ethan to come down', `user:${jeff}`);
    clearQueueForTests();
    assert.equal((await runPageCommand('reply coming', `user:${ethan}`))!.response, 'Sent your reply to Jeff.');
    assert.equal(pendingAnnouncements().length, 0, 'paged from Chat: the reply goes to Jeff’s phone, not the speakers');
    // Paged from a voice speaker: the reply is said on the speakers.
    await runPageCommand('tell Ethan to come down', 'voice');
    clearQueueForTests();
    await runPageCommand('reply coming', `user:${ethan}`);
    assert.equal(pendingAnnouncements()[0].text, 'Ethan says: coming');
    // A reply from a voice speaker isn't said to be from the person paged: nobody knows who answered.
    await runPageCommand('tell Ethan to come down', `user:${jeff}`);
    clearQueueForTests();
    assert.equal((await runPageCommand('reply coming', 'voice'))!.response, 'Sent your reply to Jeff.');
  });

  it('an account named after a room is the room; a person is called the way people say their name', async () => {
    const db = getDb();
    const kitchen = Number(db.prepare("INSERT INTO users (name, password_hash) VALUES ('kitchen', 'x')").run().lastInsertRowid);
    const brenden = Number(db.prepare("INSERT INTO users (name, password_hash) VALUES ('brendenlu9@example.com', 'x')").run().lastInsertRowid);
    try {
      const r = (await runPageCommand('tell the kitchen this is a test', `user:${jeff}`))!;
      assert.equal(r.response, 'Paging Kitchen speaker: “this is a test”', 'the kitchen tablet’s account isn’t a person');
      clearQueueForTests();
      const b = (await runPageCommand('tell brenden to come downstairs', `user:${jeff}`))!;
      assert.equal(b.response, 'Paging Kitchen speaker and Den speaker: “come downstairs” Brenden hasn’t turned on HomeHub notifications, so nothing went to their phone: they can in Settings → Notifications on it.');
      db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://push.invalid/b', 'k', 'a')").run(brenden);
      clearQueueForTests();
      const b2 = (await runPageCommand('tell brenden to come downstairs', `user:${jeff}`))!;
      assert.equal(b2.response, 'Paging Kitchen speaker, Den speaker and Brenden’s phone: “come downstairs”', 'with notifications on, to the phone too');
      assert.equal(pendingAnnouncements()[0].text, 'Brenden, Jeff says: come downstairs');
      // From Chat (2026-12-01): said as to another assistant.
      clearQueueForTests();
      const b3 = (await runPageCommand('tell google to page brenden to come downstairs', `user:${jeff}`))!;
      assert.equal(b3.response, 'Paging Kitchen speaker, Den speaker and Brenden’s phone: “come downstairs”');
      // Replying from that account: called by name, never by the email.
      clearQueueForTests();
      await runPageCommand('reply coming', `user:${brenden}`);
      await runPageCommand('tell everyone hi', `user:${brenden}`);
      assert.equal(pendingAnnouncements()[0].text, 'Brendenlu says: hi');
    } finally {
      db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(kitchen, brenden);
    }
  });

  it('someone without an account is called by name on every speaker; assistants and pronouns aren’t', async () => {
    const r = (await runPageCommand('tell grandma to come for dinner', `user:${jeff}`))!;
    assert.equal(r.response, 'Paging Kitchen speaker and Den speaker: “come for dinner”');
    assert.equal(pendingAnnouncements()[0].text, 'Grandma, Jeff says: come for dinner');
    for (const t of ['tell alexa to turn off the lights', 'ask google to play music', 'tell them to stop', 'tell Bob hello']) assert.equal(readPage(t), null, t);
    // Said out of habit to another assistant, then the page (2026-12-03, from Chat).
    assert.deepEqual(readPage('tell google to tell Grandma to come down'), { op: 'page', to: { kind: 'everyone', name: 'Grandma' }, message: 'come down', lang: 'en' });
    assert.equal((readPage('Ask Alexa to tell the kitchen dinner is ready') as { message?: string } | null)?.message, 'dinner is ready');
    clearQueueForTests();
    const y = (await runPageCommand('叫卓羲落嚟食飯快啲落嚟', `user:${jeff}`))!;
    assert.match(y.response, /落嚟食飯快啲落嚟/);
    assert.equal(pendingAnnouncements()[0].text, '卓羲，Jeff話：落嚟食飯快啲落嚟');
    // In the language the voice speaker heard: 跟Ethan说下来吃饭 reads as Mandarin, but a speaker that heard
    // Cantonese is answered in Cantonese (2026-12-03). Without a heard language, the characters decide.
    clearQueueForTests();
    assert.match((await runPageCommand('跟Ethan说下来吃饭', 'voice', 'yue'))!.response, /^通知緊/);
    clearQueueForTests();
    assert.match((await runPageCommand('跟Ethan说下来吃饭', 'voice'))!.response, /^正在通知/);
    clearQueueForTests();
    assert.match((await runPageCommand('跟Ethan说下来吃饭', 'voice', 'en'))!.response, /^正在通知/, 'only Cantonese and Mandarin swap');
    // The AI's page tool: the same, for a way of asking the rules don't read.
    clearQueueForTests();
    const t = await runPageTool({ to: '卓羲', message: '快啲落嚟食飯' }, `user:${jeff}`, 'yue');
    assert.ok(!('error' in t));
    assert.equal(pendingAnnouncements()[0].text, '卓羲，Jeff話：快啲落嚟食飯');
    clearQueueForTests();
    await runPageTool({ to: 'everyone', message: 'dinner is ready' }, `user:${jeff}`, 'en');
    assert.equal(pendingAnnouncements()[0].text, 'Jeff says: dinner is ready');
    assert.deepEqual(await runPageTool({ to: 'Ethan' }, `user:${jeff}`, 'en'), { error: 'message is required: what to say' });
  });

  it('with voice control off and no Sonos, there’s nowhere to say it', async () => {
    setVoiceSettings({ enabled: false, languages: ['en'] });
    try {
      assert.match((await runPageCommand('announce hello', `user:${jeff}`))!.response, /^There’s nowhere to say it/);
    } finally {
      setVoiceSettings({ enabled: true, languages: ['en', 'yue', 'zh', 'vi'] });
    }
  });

  it('through Chat, switching nothing', async () => {
    const r = await processMessage('tell everyone we leave in 5 minutes', [], `user:${jeff}`, 'member');
    assert.equal(r.response, 'Paging Kitchen speaker and Den speaker: “we leave in 5 minutes”');
    assert.equal(r.actions[0].tool, 'page');
  });
});

describe('Speakers named in the page’s language', () => {
  it('by the room in their name, as 語音喇叭 for a factory name, else as given', () => {
    assert.equal(voiceIn('yue', 'Kitchen speaker'), '廚房');
    assert.equal(voiceIn('yue', 'HomeHub Voice 0adaaf'), '語音喇叭');
    assert.equal(voiceIn('zh', 'HomeHub Voice 0adaaf'), '语音音箱');
    assert.equal(voiceIn('yue', 'Den speaker'), 'Den speaker', 'no Cantonese word for its room: the name it was given');
    assert.equal(voiceIn('en', 'HomeHub Voice 0adaaf'), 'HomeHub Voice 0adaaf');
  });
});
