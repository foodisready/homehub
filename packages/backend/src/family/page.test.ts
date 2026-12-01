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
import { forgetPagesForTests, readPage, runPageCommand } from './page';
import { clearQueueForTests, pendingAnnouncements } from './reminders';
import { recordBridgeReport, setVoiceSettings } from '../system/voice-bridge';
import { processMessage } from '../nlp/nlp.service';

let jeff = 0, ethan = 0;

before(() => {
  const db = getDb();
  jeff = Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('Jeff', 'x', 'admin')").run().lastInsertRowid);
  ethan = Number(db.prepare("INSERT INTO users (name, password_hash) VALUES ('Ethan', 'x')").run().lastInsertRowid);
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
    assert.equal(r.response, '通知緊Kitchen speaker、Den speaker、Ethan部手機：「落嚟食飯」');
    assert.equal(pendingAnnouncements()[0].text, 'Ethan，Jeff話：落嚟食飯');
    assert.equal(pendingAnnouncements()[0].lang, 'yue');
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
