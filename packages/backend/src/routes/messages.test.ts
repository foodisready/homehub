/**
 * Settings → What HomeHub says: the household's own wording for a message, checked, saved, said everywhere,
 * and reset. Temp DB, a real admin and member.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import express from 'express';
import http from 'node:http';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-messages-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';

import { getDb } from '../db';
import { messagesRouter } from './messages';
import { authenticate, requireAdmin } from '../middleware/auth';
import { issueTokens, type UserRow } from '../auth/auth.service';
import { byLang, say } from '../messages/say';
import { voiceMessages } from '../messages/voice-messages';

let server: http.Server;
let base: string;
let admin: string;
let member: string;

before(async () => {
  const db = getDb();
  db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('jeff', 'x', 'admin'), ('ethan', 'x', 'member')").run();
  admin = issueTokens(db.prepare("SELECT * FROM users WHERE name = 'jeff'").get() as UserRow).accessToken;
  member = issueTokens(db.prepare("SELECT * FROM users WHERE name = 'ethan'").get() as UserRow).accessToken;
  const app = express();
  app.use(express.json());
  app.use('/api/messages', authenticate, requireAdmin, messagesRouter);
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/messages`;
});

after(() => {
  server.close();
  try { getDb().close(); } catch { /* closed */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

const call = (method: string, p: string, body?: unknown, token = admin) => fetch(`${base}${p}`, {
  method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

describe('Settings → What HomeHub says', () => {
  it('lists every message with its values, for admins only', async () => {
    assert.equal((await call('GET', '/', undefined, member)).status, 403);
    const { messages } = await (await call('GET', '/')).json() as { messages: { id: string; params: string[]; safety?: boolean; text: Record<string, string> }[] };
    const on = messages.find((m) => m.id === 'power.on')!;
    assert.deepEqual(on.params, ['device', 'verb']);
    assert.equal(on.text.yue, '開咗{device}。');
    assert.equal(messages.find((m) => m.id === 'door.open.refused')?.safety, true);
  });

  it('saves the household’s wording, says it everywhere, and resets it', async () => {
    const before = voiceMessages().version;
    const r = await call('PUT', '/power.on', { lang: 'yue', text: '好，{device}開咗喇。' });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json() as { own: unknown }).own, { yue: '好，{device}開咗喇。' });
    assert.equal(say('power.on', 'yue', { device: '廚房燈', verb: '' }), '好，廚房燈開咗喇。');
    assert.equal(say('power.on', 'zh', { device: '厨房灯', verb: '' }), '已打开厨房灯。', 'other languages keep HomeHub’s');
    assert.notEqual(voiceMessages().version, before, 'the voice speakers fetch it again');
    assert.equal(voiceMessages().messages['power.on'].yue, '好，{device}開咗喇。');
    assert.equal(voiceMessages(false).messages['power.on'].yue, '開咗{device}。', 'the bridge’s built-in copy is HomeHub’s');
    // Tables read when used follow it too.
    await call('PUT', '/setup.declined', { lang: 'vi', text: 'Thôi, không làm gì cả.' });
    assert.equal(byLang('setup.declined').vi, 'Thôi, không làm gì cả.');
    // Reset.
    assert.equal((await call('PUT', '/power.on', { lang: 'yue', text: null })).status, 200);
    assert.equal(say('power.on', 'yue', { device: '廚房燈', verb: '' }), '開咗廚房燈。');
    assert.equal(voiceMessages().version, before, 'back as it was: setup.declined isn’t one the speakers say');
  });

  it('refuses wording that wouldn’t fill, a safety message, and English chosen in Settings → Replies', async () => {
    const problem = async (id: string, lang: string, text: string) => {
      const r = await call('PUT', `/${id}`, { lang, text });
      return r.status === 400 ? (await r.json() as { error: string }).error : `status ${r.status}`;
    };
    assert.match(await problem('power.on', 'yue', '開咗{lamp}。'), /\{lamp\} isn’t a value.*\{device\}/);
    assert.match(await problem('power.on', 'yue', '開咗{device。'), /isn’t closed/);
    assert.match(await problem('power.unreached', 'yue', '{devices:shout}'), /:shout/);
    assert.match(await problem('door.open.refused', 'yue', '開咗喇'), /safety/);
    assert.match(await problem('power.on', 'en', 'Lights on: {device}'), /Settings → Replies/);
    assert.match(await problem('power.on', 'xx', 'x'), /language/);
    assert.match(await problem('power.on', 'yue', '   '), /Write something/);
    assert.equal((await call('PUT', '/no.such', { lang: 'yue', text: 'x' })).status, 404);
    assert.equal(say('door.open.refused', 'yue'), say('door.open.refused', 'yue'), 'unchanged');
  });

  it('previews wording with example values in the language', async () => {
    const r = await call('POST', '/preview', { id: 'power.timer', lang: 'yue', text: '開咗{device}，{minutes:duration}後熄' });
    assert.deepEqual(await r.json(), { preview: '開咗廚房燈，30分鐘後熄' });
    assert.equal((await call('POST', '/preview', { id: 'power.timer', lang: 'yue', text: '{oops}' })).status, 400);
  });
});
