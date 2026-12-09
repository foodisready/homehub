/**
 * Claude Haiku as an option: the household's own key, chosen in Settings, with this HomeHub's
 * model taking over when Claude can't answer. Against a temp DB, a fake Anthropic API and a fake
 * Ollama, so nothing leaves the machine.
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-claude-option-test-'));
const KEY = 'sk-ant-api03-' + 'x'.repeat(40);

let db: Database.Database;
let choice: typeof import('./ai-choice');
let nlp: typeof import('./nlp.service');
let chat: typeof import('./claude-chat');
let fake: http.Server;
let appServer: http.Server;
let api = '';
let internal = '';
const INTERNAL = 'test-internal-key';
const switched: { ip: string; state: boolean }[] = [];

/** What the fake Anthropic API saw and will answer. */
const anthropic = {
  requests: [] as any[],
  questions: [] as any[],
  keys: [] as string[],
  status: 200,
  errorMessage: 'invalid x-api-key',
  form: { action: 'on', target: 'Porch light', scene: null, minutes: null, lang: 'en' } as Record<string, unknown>,
  chat: [] as any[],   // answers to chat requests, in order
};
const ollama = { requests: [] as any[], form: { action: 'on', target: 'Porch light', scene: null, minutes: null, lang: 'en' } };

const message = (content: any[], stop = 'end_turn') =>
  ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: stop, usage: { input_tokens: 2000, output_tokens: 100 } });

function startFake(): Promise<number> {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const json = body ? JSON.parse(body) : {};
      if (req.url?.startsWith('/v1/messages')) {
        // The question reader (question-reader.ts) reads each miss too: nothing was asked, here.
        if (json.output_config?.format?.schema?.properties?.place_said) {
          anthropic.questions.push(json);
          res.writeHead(200, { 'content-type': 'application/json' });
          return res.end(JSON.stringify(message([{ type: 'text', text: JSON.stringify({ ask: 'none', day: 'today', place: null, place_said: null }) }])));
        }
        anthropic.requests.push(json);
        anthropic.keys.push(String(req.headers['x-api-key'] ?? req.headers.authorization ?? '').replace(/^Bearer /, ''));
        if (anthropic.status !== 200) {
          res.writeHead(anthropic.status, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: anthropic.errorMessage } }));
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        if (json.output_config?.format) return res.end(JSON.stringify(message([{ type: 'text', text: JSON.stringify(anthropic.form) }])));
        return res.end(JSON.stringify(anthropic.chat.shift() ?? message([{ type: 'text', text: 'Hello from Claude.' }])));
      }
      if (req.url === '/api/chat' || req.url === '/api/generate') {
        ollama.requests.push(json);
        res.writeHead(200, { 'content-type': 'application/json' });
        if (json.format) return res.end(JSON.stringify({ message: { content: JSON.stringify(ollama.form) }, done: true }) + '\n');
        return res.end(JSON.stringify({ message: { role: 'assistant', content: 'Hello from the Pi.' }, done: true }) + '\n');
      }
      res.writeHead(404); res.end();
    });
  });
  return new Promise((ok) => fake.listen(0, '127.0.0.1', () => ok((fake.address() as { port: number }).port)));
}

const usage = () => choice.aiUsage();

describe('Claude Haiku option', () => {
  before(async () => {
    const port = await startFake();
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
    process.env.OLLAMA_URL = `http://127.0.0.1:${port}`;
    process.env.OLLAMA_MODEL = 'qwen2.5:1.5b';
    process.env.SCHEDULER_URL = 'http://127.0.0.1:1';
    delete process.env.ANTHROPIC_API_KEY;
    process.env.INTERNAL_API_KEY = INTERNAL;
    db = (await import('../db')).getDb();
    choice = await import('./ai-choice');
    nlp = await import('./nlp.service');
    chat = await import('./claude-chat');
    const { getDriver } = await import('../drivers/registry');
    getDriver('kasa').setPower = async (ip: string, state: boolean) => { switched.push({ ip, state }); };
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Porch light', '192.0.2.10', 'Front', 'kasa')").run();
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Desk lamp', '192.0.2.11', 'Office', 'kasa')").run();

    const { aiRouter, setKeyVerifier } = await import('../routes/ai');
    setKeyVerifier(async (k) => (k.endsWith('bad'.repeat(10)) ? 'Anthropic rejected the key. It may have been deleted; enter a new one.' : null));
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = { userId: 1, username: 't', role: req.headers['x-role'] ?? 'admin' } as never; next(); });
    app.use('/api/ai', aiRouter);
    app.use('/internal', (await import('../routes/internal')).internalRouter);
    await new Promise<void>((ok) => { appServer = app.listen(0, '127.0.0.1', () => ok()); });
    api = `http://127.0.0.1:${(appServer.address() as { port: number }).port}/api/ai`;
    internal = api.replace('/api/ai', '/internal/voice');
  });

  after(async () => {
    await new Promise<void>((ok) => appServer.close(() => ok()));
    await new Promise<void>((ok) => fake.close(() => ok()));
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  beforeEach(() => {
    anthropic.requests = []; anthropic.questions = []; anthropic.keys = []; anthropic.status = 200; anthropic.chat = []; anthropic.errorMessage = 'invalid x-api-key';
    delete process.env.HOMEHUB_RELAY_URL;
    anthropic.form = { action: 'on', target: 'Porch light', scene: null, minutes: null, lang: 'en' };
    ollama.requests = [];
    switched.length = 0;
    db.prepare("DELETE FROM settings WHERE key IN ('ai_choice', 'anthropic_api_key', 'ai_usage', 'homehub_plan_key', 'homehub_plan_link_key')").run();
  });

  const send = async (method: string, url: string, body?: unknown, role = 'admin') => {
    const r = await fetch(api + url, { method, headers: { 'content-type': 'application/json', 'x-role': role }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() as any };
  };

  // ── Settings ──────────────────────────────────────────────────

  it('starts on this HomeHub, and never sends the key back', async () => {
    let r = await send('GET', '');
    assert.equal(r.body.mode, 'local');
    assert.equal(r.body.keyHint, null);
    r = await send('PUT', '', { apiKey: KEY, mode: 'claude' });
    assert.equal(r.status, 200);
    assert.equal(r.body.mode, 'claude');
    assert.equal(r.body.keyHint, '…xxxx');
    assert.ok(!JSON.stringify(r.body).includes(KEY));
    assert.ok(!JSON.stringify((await send('GET', '')).body).includes(KEY));
  });

  it('won’t choose Claude without a key, and checks a key before saving it', async () => {
    assert.equal((await send('PUT', '', { mode: 'claude' })).body.code, 'NO_KEY');
    assert.equal((await send('PUT', '', { apiKey: 'hello' })).status, 400);
    const bad = await send('PUT', '', { apiKey: 'sk-ant-api03-' + 'bad'.repeat(10) });
    assert.equal(bad.body.code, 'KEY_REJECTED');
    assert.match(bad.body.error, /rejected the key/);
    assert.equal(choice.claudeKey(), null);
    assert.equal(choice.aiMode(), 'local');
  });

  it('forgetting the key goes back to this HomeHub', async () => {
    await send('PUT', '', { apiKey: KEY, mode: 'claude' });
    const r = await send('DELETE', '/key');
    assert.equal(r.body.mode, 'local');
    assert.equal(r.body.keyHint, null);
    assert.equal(choice.claudeInUse(), null);
  });

  // ── The HomeHub plan: Claude through the relay, with the box's plan code ──

  const PLAN = 'hhp_' + 'p'.repeat(43);
  const relayOn = () => { process.env.HOMEHUB_RELAY_URL = process.env.ANTHROPIC_BASE_URL; };

  it('the plan is offered only once this HomeHub knows its relay, which checks the code before it’s saved', async () => {
    const { setPlanChecker } = await import('../routes/ai');
    assert.deepEqual((await send('GET', '')).body.plan, { offered: false, linked: false, hint: null, signingUp: false, legal: null });
    assert.equal((await send('PUT', '', { mode: 'plan' })).body.code, 'NO_PLAN');
    relayOn();
    setPlanChecker(async (t) => (t === PLAN ? { plan: { active: true, month: '2026-12', requests: 3, costUsd: 0.01, capUsd: 1.5, billed: false } } : { problem: 'The HomeHub plan code isn’t recognized. Enter it again in Settings → AI.' }));
    assert.equal((await send('PUT', '', { mode: 'plan' })).body.code, 'NO_PLAN', 'no code yet');
    assert.equal((await send('PUT', '', { planCode: 'sk-ant-nope' })).status, 400);
    const bad = await send('PUT', '', { planCode: 'hhp_' + 'q'.repeat(43), mode: 'plan' });
    assert.equal(bad.body.code, 'PLAN_REJECTED');
    assert.equal(choice.aiMode(), 'local');
    const r = await send('PUT', '', { planCode: PLAN, mode: 'plan' });
    assert.equal(r.body.mode, 'plan');
    assert.deepEqual(r.body.plan, { offered: true, linked: true, hint: '…pppp', signingUp: false, legal: { terms: `${process.env.HOMEHUB_RELAY_URL}/terms`, privacy: `${process.env.HOMEHUB_RELAY_URL}/privacy` } });
    assert.ok(!JSON.stringify(r.body).includes(PLAN));
    assert.deepEqual((await send('GET', '/plan')).body, { active: true, month: '2026-12', requests: 3, costUsd: 0.01, capUsd: 1.5, billed: false });
  });

  it('with the plan: Claude is asked through the relay with the plan’s code, never the own key', async () => {
    relayOn();
    choice.setClaudeKey(KEY); choice.setPlanToken(PLAN); choice.setAiMode('plan');
    const r = await nlp.processMessage('make the front brighter', [], 'tp1');
    assert.equal(anthropic.requests.length, 1);
    assert.equal(anthropic.keys[0], PLAN);
    assert.match(r.response, /Porch light/);
    choice.setMonthlyLimit(0.1);
    db.prepare("INSERT INTO settings (key, value) VALUES ('ai_usage', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify({ month: choice.aiUsage().month, requests: 999, inputTokens: 10_000_000, outputTokens: 0, fallbacks: 0 }));
    assert.equal(choice.claudeInUse(), PLAN, 'the own key’s limit isn’t the plan’s: the relay keeps the plan’s');
  });

  it('with the plan: past its monthly use, the Pi answers and Settings says so', async () => {
    relayOn();
    choice.setPlanToken(PLAN); choice.setAiMode('plan');
    anthropic.status = 429; anthropic.errorMessage = 'plan_limit: this month’s HomeHub plan use is reached; back on the 1st';
    const r = await nlp.processMessage('make the front brighter', [], 'tp2');
    assert.ok(ollama.requests.length > 0, 'the Pi’s model took over');
    assert.match(r.response, /Porch light/);
    assert.match(usage().lastError ?? '', /This month’s HomeHub plan use is reached/);
  });

  it('signing up: a link from the relay, then the plan’s code collected once it’s paid, and the plan chosen', async () => {
    const signup = await import('./plan-signup');
    relayOn();
    const relay = process.env.HOMEHUB_RELAY_URL!;
    const calls: { path: string; body?: unknown; token?: string }[] = [];
    let paid = false;
    signup.setRelayCall(async (path, init) => {
      calls.push({ path, body: init.body, token: init.token });
      if (path === '/v1/link') return { status: 200, body: { linkId: 'link-1', claim: 'claim-secret', url: `${relay}/link/link-1`, expiresAt: new Date(Date.now() + 86_400_000).toISOString() } };
      if (path === '/v1/link/claim') return paid ? { status: 200, body: { status: 'ready', token: PLAN } } : { status: 202, body: { status: 'waiting' } };
      if (path === '/v1/plan/portal') return { status: 200, body: { url: 'https://billing.stripe.com/p/session/test_1' } };
      return { status: 404, body: {} };
    });
    try {
      const started = await send('POST', '/plan/signup');
      assert.deepEqual(started.body, { url: `${relay}/link/link-1` });
      assert.ok(!JSON.stringify(started.body).includes('claim-secret'), 'the claim secret stays on this HomeHub');
      assert.equal((await send('GET', '')).body.plan.signingUp, true);

      const waiting = await send('POST', '/plan/collect');
      assert.equal(waiting.body.status, 'waiting');
      assert.equal(waiting.body.view.mode, 'local');
      assert.deepEqual(calls[1], { path: '/v1/link/claim', body: { linkId: 'link-1', claim: 'claim-secret' }, token: undefined });

      paid = true;
      const ready = await send('POST', '/plan/collect');
      assert.equal(ready.body.status, 'ready');
      assert.equal(ready.body.view.mode, 'plan');
      assert.deepEqual(ready.body.view.plan, { offered: true, linked: true, hint: '…pppp', signingUp: false, legal: { terms: `${process.env.HOMEHUB_RELAY_URL}/terms`, privacy: `${process.env.HOMEHUB_RELAY_URL}/privacy` } });
      assert.ok(!JSON.stringify(ready.body).includes(PLAN), 'the code is never shown');
      assert.equal(choice.planToken(), PLAN);
      assert.equal((await send('POST', '/plan/collect')).body.status, 'none', 'nothing more to collect');

      const billing = await send('POST', '/plan/billing');
      assert.equal(billing.body.url, 'https://billing.stripe.com/p/session/test_1');
      assert.equal(calls.at(-1)!.token, PLAN);
    } finally {
      signup.stopCollecting();
    }
  });

  it('signing up: a sign-up address that isn’t the relay’s, a link that’s gone, and stopping', async () => {
    const signup = await import('./plan-signup');
    relayOn();
    let claimStatus = 410;
    signup.setRelayCall(async (path) => path === '/v1/link'
      ? { status: 200, body: { linkId: 'l', claim: 'c', url: 'https://pay.example.com/steal', expiresAt: new Date(Date.now() + 86_400_000).toISOString() } }
      : { status: claimStatus, body: {} });
    try {
      const r = await send('POST', '/plan/signup');
      assert.equal(r.status, 502);
      assert.equal(r.body.code, 'SIGNUP_UNAVAILABLE');
      assert.equal(signup.pendingPlanLink(), null, 'nothing kept');

      signup.setRelayCall(async (path) => path === '/v1/link'
        ? { status: 200, body: { linkId: 'l', claim: 'c', url: `${process.env.HOMEHUB_RELAY_URL}/link/l`, expiresAt: new Date(Date.now() + 86_400_000).toISOString() } }
        : { status: claimStatus, body: {} });
      await send('POST', '/plan/signup');
      assert.equal((await send('POST', '/plan/collect')).body.status, 'gone', 'collected elsewhere or expired');
      assert.equal(signup.pendingPlanLink(), null);

      await send('POST', '/plan/signup');
      claimStatus = 202;
      assert.equal((await send('DELETE', '/plan/signup')).body.plan.signingUp, false);
      assert.equal(choice.aiMode(), 'local');

      signup.setRelayCall(async () => ({ status: 503, body: {} }));
      assert.match((await send('POST', '/plan/signup')).body.error, /isn’t open yet/);
      delete process.env.HOMEHUB_RELAY_URL;
      assert.match((await send('POST', '/plan/signup')).body.error, /isn’t offered/);
    } finally {
      signup.stopCollecting();
    }
  });

  it('removing the plan’s code goes back to this HomeHub; removing the own key leaves the plan', async () => {
    relayOn();
    choice.setClaudeKey(KEY); choice.setPlanToken(PLAN); choice.setAiMode('plan');
    assert.equal((await send('DELETE', '/key')).body.mode, 'plan');
    const r = await send('DELETE', '/plan');
    assert.equal(r.body.mode, 'local');
    assert.equal(r.body.plan.linked, false);
    assert.equal(choice.claudeInUse(), null);
  });

  it('without the relay, a plan chosen earlier answers on this HomeHub', () => {
    choice.setPlanToken(PLAN); choice.setAiMode('plan');
    assert.equal(choice.claudeInUse(), null);
    assert.deepEqual(choice.anthropicOptions(KEY), { apiKey: KEY });
  });

  it('is for admins only', async () => {
    assert.equal((await send('GET', '', undefined, 'member')).status, 403);
    assert.equal((await send('PUT', '', { mode: 'local' }, 'member')).status, 403);
  });

  // ── Chat ──────────────────────────────────────────────────────

  it('on this HomeHub, a saved key isn’t used', async () => {
    choice.setClaudeKey(KEY);
    const r = await nlp.processMessage('make the front brighter', [], 't1');
    assert.equal(anthropic.requests.length, 0);
    assert.ok(ollama.requests.length > 0);
    assert.match(r.response, /Porch light/);
  });

  it('with Claude: the rules still answer first, without asking Claude', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    await nlp.processMessage('turn on porch light', [], 't2');
    assert.equal(anthropic.requests.length, 0);
    assert.deepEqual(switched, [{ ip: '192.0.2.10', state: true }]);
  });

  it('with Claude: it reads the command, HomeHub asks first, and the use is counted', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const r = await nlp.processMessage('make the front brighter', [], 't3');
    assert.equal(anthropic.requests.length, 1);
    assert.equal(anthropic.keys[0], KEY);
    assert.equal(ollama.requests.length, 0, 'the Pi’s model isn’t asked');
    assert.match(r.response, /Porch light/);
    assert.equal(switched.length, 0, 'nothing switched before a yes');
    await nlp.processMessage('yes', [], 't3');
    assert.deepEqual(switched, [{ ip: '192.0.2.10', state: true }]);
    const u = usage();
    // The form, and the question reader's look at the same words: both cost.
    assert.equal(anthropic.questions.length, 1);
    assert.equal(u.requests, 2);
    assert.equal(u.inputTokens, 4000);
    assert.equal(u.outputTokens, 200);
    assert.ok(Math.abs(choice.costUsd(u) - 0.0005) < 1e-9);
  });

  it('with Claude: a question is answered by Claude with HomeHub’s tools, not the Pi', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'question', target: null, scene: null, minutes: null, lang: 'en' };
    anthropic.chat = [
      message([{ type: 'tool_use', id: 'tu_1', name: 'list_devices', input: {} }], 'tool_use'),
      message([{ type: 'text', text: 'Nothing is on.' }]),
    ];
    const r = await nlp.processMessage('is anything left running?', [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'hello' }], 't4');
    assert.equal(r.response, 'Nothing is on.');
    assert.equal(r.actions[0].tool, 'list_devices');
    assert.equal(ollama.requests.length, 0);
    const second = anthropic.requests[2];
    assert.equal(second.messages[0].role, 'user', 'history starts with a person');
    const results = second.messages.at(-1).content;
    assert.equal(results[0].type, 'tool_result');
    assert.equal(results[0].tool_use_id, 'tu_1');
    assert.ok(Array.isArray(JSON.parse(results[0].content).offline), 'HomeHub’s own device list went back');
    assert.equal(usage().requests, 3, 'the form, the question reader and the chat');
  });

  it('with Claude: a switch Claude picks in chat is asked about first, never done', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'unclear', target: null, scene: null, minutes: null, lang: 'en' };
    anthropic.chat = [
      message([{ type: 'tool_use', id: 'tu_2', name: 'set_power_state', input: { alias: 'Office', state: 'on' } }], 'tool_use'),
      message([{ type: 'text', text: 'Done, the office is on!' }]),
    ];
    const r = await nlp.processMessage('the office is too dark', [], 't7');
    assert.equal(switched.length, 0);
    assert.match(r.response, /Desk lamp\?/, 'HomeHub asks, in its own words');
    assert.equal(anthropic.requests.length, 2, 'the chat stops once HomeHub asks');
    await nlp.processMessage('yes', [], 't7');
    assert.deepEqual(switched, [{ ip: '192.0.2.11', state: true }]);
  });

  it('with Claude: a schedule isn’t mistaken for a switch now', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.chat = [message([{ type: 'text', text: 'Which days?' }])];
    const r = await nlp.processMessage('turn the porch thing off every day at 11pm', [], 't8');
    assert.equal(r.response, 'Which days?');
    assert.ok(!anthropic.requests.some((b) => b.output_config?.format), 'the form isn’t asked');
    assert.equal(switched.length, 0);
  });

  it('with Claude: replies are told to be short and in the home’s time zone', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'question', target: null, scene: null, minutes: null, lang: 'en' };
    await nlp.processMessage('should we water the garden tonight', [], 't9');
    const system = anthropic.requests.find((b) => b.tools)!.system as string;
    assert.match(system, /no markdown/);
    assert.match(system, /time zone is /);
  });

  it('when Claude rejects the key, the Pi answers and Settings says why', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.status = 401;
    const r = await nlp.processMessage('make the front brighter', [], 't5');
    assert.ok(ollama.requests.length > 0, 'the Pi’s model took over');
    assert.match(r.response, /Porch light/);
    const u = usage();
    assert.equal(u.fallbacks, 1);
    assert.match(u.lastError ?? '', /rejected the key/);
    assert.ok(!(u.lastError ?? '').includes(KEY));
    const view = await send('GET', '');
    assert.match(view.body.usage.lastError, /rejected the key/);
  });

  it('streaming names Claude as the one answering', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const events = [];
    for await (const e of nlp.processMessageStream('make the front brighter', [], 't6')) events.push(e);
    assert.deepEqual(events[0], { type: 'meta', by: 'model', model: 'Claude Haiku' });
  });

  it('a monthly limit hands chat back to this HomeHub once reached, until next month', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    assert.equal((await send('PUT', '', { monthlyLimitUsd: 500 })).status, 400);
    assert.equal((await send('PUT', '', { monthlyLimitUsd: 0.01 })).status, 400);
    assert.equal((await send('PUT', '', { monthlyLimitUsd: '5' })).status, 400);
    let r = await send('PUT', '', { monthlyLimitUsd: 0.1 });
    assert.equal(r.body.monthlyLimitUsd, 0.1);
    assert.equal(r.body.overLimit, false);
    assert.equal(r.body.mode, 'claude', 'the limit keeps the choice');

    choice.recordClaudeUse(1_000_000, 0);   // $0.10: the limit
    r = await send('GET', '');
    assert.equal(r.body.overLimit, true);
    const answer = await nlp.processMessage('make the front brighter', [], 't10');
    assert.equal(anthropic.requests.length, 0, 'Claude isn’t asked past the limit');
    assert.ok(ollama.requests.length > 0, 'this HomeHub answers');
    assert.match(answer.response, /Porch light/);

    const nextMonth = new Date(Date.now() + 32 * 86_400_000);
    assert.equal(choice.claudeInUse(nextMonth), KEY, 'a new month starts again');

    r = await send('PUT', '', { monthlyLimitUsd: null });
    assert.equal(r.body.monthlyLimitUsd, null);
    assert.equal(r.body.overLimit, false);
    assert.equal(choice.aiMode(), 'claude');
  });

  // ── Pieces ────────────────────────────────────────────────────

  it('a new month starts the count again, keeping the last problem', () => {
    choice.recordClaudeUse(1000, 50, new Date('2026-10-31T12:00:00Z'));
    choice.recordClaudeFailure('Couldn’t reach Anthropic.', new Date('2026-10-31T12:00:00Z'));
    const u = choice.aiUsage(new Date('2026-11-20T12:00:00Z'));
    assert.equal(u.month, '2026-11');
    assert.equal(u.requests, 0);
    assert.equal(u.fallbacks, 0);
    assert.equal(u.lastError, 'Couldn’t reach Anthropic.');
  });

  it('a problem is shown only while it lasts: within a day, and until Claude answers again', () => {
    const at = new Date('2026-12-05T18:20:00Z');
    choice.recordClaudeFailure('Couldn’t reach Anthropic.', at);
    assert.equal(choice.problemNow(choice.aiUsage(at), new Date(at.getTime() + 60_000)), true);
    assert.equal(choice.problemNow(choice.aiUsage(at), new Date(at.getTime() + choice.PROBLEM_SHOWN_MS + 1)), false, 'a day later');
    choice.recordClaudeUse(1000, 50, new Date(at.getTime() + 120_000));
    const u = choice.aiUsage(at);
    assert.equal(u.lastError, 'Couldn’t reach Anthropic.', 'kept, for the record');
    assert.equal(choice.problemNow(u, new Date(at.getTime() + 180_000)), false, 'Claude answered since');
    choice.recordClaudeFailure('Couldn’t reach Anthropic.', new Date(at.getTime() + 240_000));
    assert.equal(choice.problemNow(choice.aiUsage(at), new Date(at.getTime() + 300_000)), true, 'a new problem after that');
    assert.equal(choice.problemNow({}), false);
  });

  it('chat with Claude merges repeated turns and reports API errors with their status', async () => {
    const seen: any[] = [];
    const client = { messages: { create: async (b: any) => { seen.push(structuredClone(b)); return message([{ type: 'text', text: 'ok' }]); } } };
    await chat.chatWithClaude('third', [{ role: 'user', content: 'one' }, { role: 'user', content: 'two' }], { apiKey: KEY, system: 's', tools: [], execute: async () => null, client });
    assert.deepEqual(seen[0].messages.map((m: any) => m.role), ['user', 'assistant', 'user']);
    assert.equal(seen[0].messages[0].content, 'one\ntwo');

    const refusing = { messages: { create: async () => message([], 'refusal') } };
    await assert.rejects(chat.chatWithClaude('x', [], { apiKey: KEY, system: 's', tools: [], execute: async () => null, client: refusing }), /refused/);
  });

  it('error texts say what to do and never carry the key', () => {
    assert.match(choice.claudeErrorText(401, `bad key ${KEY}`), /rejected the key/);
    assert.match(choice.claudeErrorText(400, 'Your credit balance is too low'), /out of credit/);
    assert.match(choice.claudeErrorText(undefined, 'ECONNREFUSED'), /internet/);
    assert.ok(!choice.claudeErrorText(500, KEY).includes(KEY));
  });
  // ── Voice ─────────────────────────────────────────────────────

  const voice = async (url: string, body: unknown) => {
    const r = await fetch(internal + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': INTERNAL }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() as any };
  };

  it('voice: with Claude, a missed command is asked about out loud, and a yes switches it', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const r = await voice('/command', { text: 'make the front brighter', ask: true, lang: 'en' });
    assert.equal(r.body.handled, false);
    assert.equal(r.body.say, 'Should I turn on Porch light?');
    assert.equal(r.body.lang, 'en');
    assert.ok(r.body.confirmId);
    assert.equal(switched.length, 0, 'nothing switched before a yes');
    assert.equal(usage().requests, 2, 'the form and the question reader, counted with Chat’s use');
    const yes = await voice(`/confirm/${r.body.confirmId}`, { answer: 'yes' });
    assert.equal(yes.status, 200);
    assert.equal(yes.body.handled, true);
    assert.deepEqual(switched, [{ ip: '192.0.2.10', state: true }]);
    // Answered: a second yes finds nothing to answer.
    assert.equal((await voice(`/confirm/${r.body.confirmId}`, { answer: 'yes' })).status, 404);
  });

  it('voice: Claude is told the wake word, and whether each device is on now', async () => {
    // From the Pi, 2026-11-21: "冇有熄啊亮灯" after 老友, its end heard as 冇有; and "欧亮灯", its 熄 lost,
    // of a lamp that was on.
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const { getAllCachedStates } = await import('../kasa/device.cache');
    const porch = (db.prepare("SELECT id FROM devices WHERE alias = 'Porch light'").get() as { id: number }).id;
    getAllCachedStates().set(porch, { state: true, wattage: null, online: true, lastPolled: new Date() });
    try {
      await voice('/command', { text: '冇有熄啊亮灯', ask: true, lang: 'yue', wake: '老友' });
      const system = anthropic.requests.at(-1).system as string;
      assert.match(system, /straight after its wake word, "老友"/);
      assert.match(system, /- Porch light \(room: Front; now on\)/);
      // No wake word (listening again), none said; offline, no state.
      getAllCachedStates().set(porch, { state: true, wattage: null, online: false, lastPolled: new Date() });
      await voice('/command', { text: '欧亮灯', ask: true, lang: 'yue' });
      const again = anthropic.requests.at(-1).system as string;
      assert.doesNotMatch(again, /wake word/);
      assert.match(again, /- Porch light \(room: Front\)/);
    } finally {
      getAllCachedStates().delete(porch);
    }
  });

  it('voice: a no leaves everything, said in the language heard', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'off', target: 'Desk lamp', scene: null, minutes: null, lang: 'en' };
    const r = await voice('/command', { text: 'ván đèn bàn đi', ask: true, lang: 'vi' });
    assert.equal(r.body.say, 'Có phải bạn muốn tắt Desk lamp không?');
    assert.equal(r.body.lang, 'vi');
    const no = await voice(`/confirm/${r.body.confirmId}`, { answer: 'no' });
    assert.equal(no.body.response, 'Được, tôi không thay đổi gì.');
    assert.equal(switched.length, 0);
  });

  it('voice: no question without Claude, from an older bridge, or on a first try heard again', async () => {
    choice.setClaudeKey(KEY);
    let r = await voice('/command', { text: 'make the front brighter', ask: true });
    assert.equal(r.body.confirmId, undefined, 'this HomeHub’s model never asks out loud');
    choice.setAiMode('claude');
    r = await voice('/command', { text: 'make the front brighter' });
    assert.equal(r.body.confirmId, undefined, 'a bridge that doesn’t say it can listen for the answer');
    r = await voice('/command', { text: 'make the front brighter', ask: true, retry: true });
    assert.equal(r.body.confirmId, undefined);
    assert.equal(anthropic.requests.length, 0);
    assert.equal(ollama.requests.length, 0);
    assert.match(r.body.response, /understand/i);
  });

  it('voice: the rules still act at once, and Claude failing just means not understood', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    let r = await voice('/command', { text: 'turn on porch light', ask: true });
    assert.equal(r.body.handled, true);
    assert.equal(anthropic.requests.length, 0);
    anthropic.status = 401;
    r = await voice('/command', { text: 'make the front brighter', ask: true });
    assert.equal(r.body.confirmId, undefined);
    assert.match(usage().lastError ?? '', /rejected the key/);
  });

  it('voice: music or a page the rules missed is read by Claude, with only what was said, and done at once', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const toolUse = (name: string, input: Record<string, unknown>) => message([{ type: 'tool_use', id: 'tu_1', name, input }], 'tool_use');
    // Said with the words the rules don't take: Claude pages, with the message as said.
    anthropic.chat = [toolUse('page', { to: 'everyone', message: '落嚟食飯' })];
    const r = await voice('/command', { text: '可唔可以同大家講聲落嚟食飯', ask: true, lang: 'yue' });
    const tools = anthropic.requests.find((q) => Array.isArray(q.tools))?.tools.map((t: { name: string }) => t.name);
    assert.deepEqual(tools, ['play_music', 'page'], 'only music and the intercom');
    assert.equal(r.body.handled, true);
    assert.equal(r.body.lang, 'yue');
    assert.match(r.body.say, /落嚟食飯|冇地方/, 'paged, or said there was nowhere to');
    // A message that wasn't said is refused, and nothing is done.
    anthropic.requests = [];
    anthropic.chat = [toolUse('page', { to: 'everyone', message: 'the house is on fire' }), message([{ type: 'text', text: 'NONE' }])];
    const made = await voice('/command', { text: '可唔可以同大家講聲落嚟食飯', ask: true, lang: 'yue' });
    assert.notEqual(made.body.handled, true);
    // Nothing of music or a page in the words: Claude isn't asked for them at all.
    anthropic.requests = [];
    await voice('/command', { text: 'make the front brighter', ask: true, lang: 'en' });
    assert.ok(!anthropic.requests.some((q) => Array.isArray(q.tools)), 'no music or page call');
  });

  it('voice: shopping the rules missed is read by Claude, with only what was said (冇晒豉油, 2026-12-09)', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const toolUse = (name: string, input: Record<string, unknown>) => message([{ type: 'tool_use', id: 'tu_1', name, input }], 'tool_use');
    db.exec('DELETE FROM shopping_items');
    try {
      anthropic.requests = [];
      anthropic.chat = [toolUse('shopping_list', { action: 'add', items: ['豉油'] })];
      const r = await voice('/command', { text: '冇晒豉油', ask: true, lang: 'yue' });
      const tools = anthropic.requests.find((q) => Array.isArray(q.tools))?.tools.map((t: { name: string }) => t.name);
      assert.deepEqual(tools, ['shopping_list'], 'only shopping: nothing of music or a page was said');
      assert.deepEqual([r.body.handled, r.body.say, r.body.lang], [true, '已經將豉油加咗落購物清單。', 'yue']);
      assert.deepEqual((db.prepare('SELECT name FROM shopping_items').all() as { name: string }[]).map((x) => x.name), ['豉油']);
      // Something that wasn't said isn't added.
      anthropic.chat = [toolUse('shopping_list', { action: 'add', items: ['milk'] }), message([{ type: 'text', text: 'NONE' }])];
      const made = await voice('/command', { text: '冇晒豉油', ask: true, lang: 'yue' });
      assert.notEqual(made.body.handled, true);
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM shopping_items').get() as { n: number }).n, 1);
    } finally {
      db.exec('DELETE FROM shopping_items');
    }
  });

  it('voice: opening a garage door is refused, never asked', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Garage', '192.0.2.12', 'Garage', 'meross')").run();
    try {
      anthropic.form = { action: 'open', target: 'Garage', scene: null, minutes: null, lang: 'en' };
      const r = await voice('/command', { text: 'let the car out', ask: true, lang: 'yue' });
      assert.equal(r.body.confirmId, undefined);
      assert.match(r.body.say, /車房門/);
    } finally {
      db.prepare("DELETE FROM devices WHERE alias = 'Garage'").run();
    }
  });

  it('voice and Chat: "is the garage closed?" is answered, an open door offered to be closed, and a yes closes it', async () => {
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type, nicknames) VALUES ('Garage', '192.0.2.12', 'Garage', 'meross', '[\"車房門\"]')").run();
    const id = (db.prepare("SELECT id FROM devices WHERE alias = 'Garage'").get() as { id: number }).id;
    const { getAllCachedStates } = await import('../kasa/device.cache');
    const { getDriver } = await import('../drivers/registry');
    const meross = getDriver('meross');
    const was = meross.setPower;
    meross.setPower = async (ip: string, state: boolean) => { switched.push({ ip, state }); };
    try {
      getAllCachedStates().set(id, { state: false, wattage: null, online: true, lastPolled: new Date() });
      const closed = await voice('/command', { text: '車房門閂咗未', ask: true, lang: 'yue' });
      assert.deepEqual([closed.body.handled, closed.body.say, closed.body.lang, closed.body.confirmId], [true, '車房門閂咗。', 'yue', undefined]);

      getAllCachedStates().set(id, { state: true, wattage: null, online: true, lastPolled: new Date() });
      const open = await voice('/command', { text: 'is the garage door closed', ask: true, lang: 'en' });
      assert.equal(open.body.say, 'Garage is open. Should I close Garage?');
      assert.ok(open.body.confirmId);
      assert.equal(switched.length, 0, 'nothing switched by the question');
      const yes = await voice(`/confirm/${open.body.confirmId}`, { answer: 'yes' });
      assert.equal(yes.body.handled, true);
      assert.deepEqual(switched, [{ ip: '192.0.2.12', state: false }]);

      // Chat: the same question, and a yes typed after it. (Closing it noted it closed: open again.)
      switched.length = 0;
      getAllCachedStates().set(id, { state: true, wattage: null, online: true, lastPolled: new Date() });
      const asked = await nlp.processMessage('车库门关了吗', [], 'garage-chat', 'member');
      assert.equal(asked.response, '车房门开着。要关上车房门吗？');
      assert.equal(switched.length, 0, 'a question never closes it');
      await nlp.processMessage('yes', [], 'garage-chat', 'member');
      assert.deepEqual(switched, [{ ip: '192.0.2.12', state: false }]);
    } finally {
      meross.setPower = was;
      getAllCachedStates().delete(id);
      db.prepare("DELETE FROM devices WHERE alias = 'Garage'").run();
    }
  });

  it('voice: past the monthly limit, no question', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude'); choice.setMonthlyLimit(0.1);
    choice.recordClaudeUse(1_000_000, 0);
    const r = await voice('/command', { text: 'make the front brighter', ask: true });
    assert.equal(r.body.confirmId, undefined);
    assert.equal(anthropic.requests.length, 0);
  });

  // ── Setting things up from Chat (setup-tools.ts) ──────────────

  const tool = (name: string, input: Record<string, unknown>, id = 'tu_s') =>
    message([{ type: 'tool_use', id, name, input }], 'tool_use');
  const lastToolResult = () => {
    const req = anthropic.requests.at(-1);
    const turn = req.messages.at(-1);
    return JSON.parse(turn.content.find((c: any) => c.type === 'tool_result').content);
  };

  it('with Claude: Chat never schedules a garage door to open, but can schedule it to close', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Garage', '192.0.2.12', 'Garage', 'meross')").run();
    try {
      anthropic.chat = [
        tool('create_schedule', { alias: 'Garage', label: 'Garage open', trigger_type: 'cron', state: 'on', cron_expression: '0 7 * * *' }),
        message([{ type: 'text', text: 'I can’t do that.' }]),
      ];
      await nlp.processMessage('open the garage every morning at 7', [], 's1', 'admin');
      assert.match(lastToolResult().error, /can't schedule Garage to open/);
      assert.equal((db.prepare('SELECT COUNT(*) n FROM schedules').get() as { n: number }).n, 0);

      anthropic.chat = [
        tool('create_schedule', { alias: 'Garage', label: 'Garage close', trigger_type: 'cron', state: 'off', cron_expression: '0 23 * * *' }),
        message([{ type: 'text', text: 'Done.' }]),
      ];
      await nlp.processMessage('close the garage every night at 11', [], 's1', 'admin');
      assert.equal(lastToolResult().success, true);
      assert.equal((db.prepare("SELECT COUNT(*) n FROM schedules WHERE state = 0").get() as { n: number }).n, 1);
    } finally {
      db.prepare('DELETE FROM schedules').run();
      db.prepare("DELETE FROM devices WHERE alias = 'Garage'").run();
    }
  });

  it('with Claude: only an admin adds or deletes schedules from Chat, as on the Schedules page', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    try {
      anthropic.chat = [
        tool('create_schedule', { alias: 'Porch light', label: 'Porch on', trigger_type: 'solar', state: 'on', solar_event: 'sunset' }),
        message([{ type: 'text', text: 'Only an admin can.' }]),
      ];
      await nlp.processMessage('turn the porch light on at sunset every day', [], 's2', 'user');
      assert.match(lastToolResult().error, /Only an admin/);
      anthropic.chat = [
        tool('create_schedule', { alias: 'Porch light', label: 'Porch on', trigger_type: 'solar', state: 'on', solar_event: 'sunset' }),
        message([{ type: 'text', text: 'Done.' }]),
      ];
      await nlp.processMessage('turn the porch light on at sunset every day', [], 's2');
      assert.match(lastToolResult().error, /Only an admin/, 'no role is not an admin');
      const id = (db.prepare("INSERT INTO schedules (device_id, label, trigger_type, solar_event, state) VALUES (1, 'x', 'solar', 'sunset', 1)").run()).lastInsertRowid;
      anthropic.form = { action: 'unclear', target: null, scene: null, minutes: null, lang: 'en' };
      anthropic.chat = [tool('delete_schedule', { schedule_id: String(id) }), message([{ type: 'text', text: 'No.' }])];
      await nlp.processMessage('delete that schedule', [], 's2', 'user');
      assert.match(lastToolResult().error, /Only an admin/);
      assert.equal((db.prepare('SELECT COUNT(*) n FROM schedules').get() as { n: number }).n, 1);
    } finally {
      db.prepare('DELETE FROM schedules').run();
    }
  });

  it('with Claude: a time the scheduler can’t read isn’t saved', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.chat = [
      tool('create_schedule', { alias: 'Porch light', label: 'Porch off', trigger_type: 'cron', state: 'off', cron_expression: '0 30 * * *' }),
      message([{ type: 'text', text: 'Hmm.' }]),
    ];
    await nlp.processMessage('turn the porch light off at 12:30 every night', [], 's3', 'admin');
    assert.match(lastToolResult().error, /minute comes first/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM schedules').get() as { n: number }).n, 0);
  });

  it('with Claude: a reminder is read back, and saved only on a yes', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    try {
      anthropic.chat = [tool('create_reminder', { text: 'Time to take your medicine', times: ['9:00'], ask: true, lang: 'en' })];
      let r = await nlp.processMessage('remind mum to take her medicine at 9 every morning and check she did', [], 's4', 'user');
      assert.equal(r.response, 'Should I add this reminder? At 9 AM every day the speakers will say “Time to take your medicine”, then ask if it’s done. If nobody says yes, the family is told.');
      assert.equal(anthropic.requests.length, 1, 'Claude isn’t asked again once HomeHub is asking');
      assert.equal((db.prepare('SELECT COUNT(*) n FROM reminders').get() as { n: number }).n, 0, 'nothing saved before the yes');
      r = await nlp.processMessage('yes', [], 's4', 'user');
      assert.match(r.response, /^Done\. The reminder is on the Family page/);
      const row = db.prepare('SELECT * FROM reminders').get() as { at_time: string; days: string; ask: number; text: string };
      assert.deepEqual([row.at_time, row.days, row.ask, row.text], ['09:00', '0123456', 1, 'Time to take your medicine']);

      // Several times a day, on weekdays; then "no" saves nothing.
      anthropic.chat = [tool('create_reminder', { text: 'Time to drink some water', times: ['09:00', '11:00', '13:00'], days: [1, 2, 3, 4, 5], lang: 'en' })];
      r = await nlp.processMessage('remind me to drink water every 2 hours from 9 to 1 on weekdays', [], 's4', 'user');
      assert.match(r.response, /At 9 AM, 11 AM and 1 PM on weekdays the speakers will say “Time to drink some water”\.$/);
      r = await nlp.processMessage('no', [], 's4', 'user');
      assert.equal(r.response, 'OK, I didn’t set anything up.');
      assert.equal((db.prepare('SELECT COUNT(*) n FROM reminders').get() as { n: number }).n, 1);

      // A bad time goes back to Claude as an error; nothing is asked.
      anthropic.chat = [tool('create_reminder', { text: 'Stretch', times: ['25:00'], lang: 'en' }), message([{ type: 'text', text: 'What time?' }])];
      r = await nlp.processMessage('remind me to stretch at 25', [], 's4', 'user');
      assert.equal(r.response, 'What time?');
      assert.match(lastToolResult().error, /HH:MM/);
    } finally {
      db.prepare('DELETE FROM reminders').run();
    }
  });

  it('with Claude: deleting a reminder asks first, in the language asked in', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const id = Number(db.prepare("INSERT INTO reminders (text, language, at_time, days, enabled, ask) VALUES ('食藥喇', 'auto', '21:00', '0123456', 1, 0)").run().lastInsertRowid);
    try {
      anthropic.form = { action: 'unclear', target: null, scene: null, minutes: null, lang: 'yue' };
      anthropic.chat = [tool('delete_reminder', { ids: [id], lang: 'yue' })];
      let r = await nlp.processMessage('唔使再提我食藥', [], 's5', 'user');
      assert.equal(r.response, '要唔要刪除呢個提醒？每日晚上9點：“食藥喇”');
      r = await nlp.processMessage('係', [], 's5', 'user');
      assert.equal(r.response, '已經刪咗。');
      assert.equal((db.prepare('SELECT COUNT(*) n FROM reminders').get() as { n: number }).n, 0);
    } finally {
      db.prepare('DELETE FROM reminders').run();
    }
  });

  it('with Claude: a check-in is an admin’s, read back with who would be told', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    try {
      anthropic.chat = [tool('create_checkin', { name: 'Mum', by: '10:00', lang: 'en' }), message([{ type: 'text', text: 'Ask an admin.' }])];
      let r = await nlp.processMessage('tell us if mum isn’t up by 10', [], 's6', 'user');
      assert.match(lastToolResult().error, /Only an admin/);

      anthropic.chat = [tool('create_checkin', { name: 'Mum', by: '10:00', ask_first: false, lang: 'en' })];
      r = await nlp.processMessage('tell us if mum isn’t up by 10', [], 's6', 'admin');
      assert.match(r.response, /^Should I set up a check-in for Mum\? If there’s no sign of activity at home between 5 AM and 10 AM every day/);
      assert.match(r.response, /Nobody would be told yet/, 'no phone or email is set up in this test');
      assert.equal((db.prepare('SELECT COUNT(*) n FROM checkins').get() as { n: number }).n, 0, 'the check is rolled back');
      r = await nlp.processMessage('yes', [], 's6', 'admin');
      assert.match(r.response, /^Done\./);
      const c = db.prepare('SELECT * FROM checkins').get() as { name: string; by_time: string; from_time: string };
      assert.deepEqual([c.name, c.from_time, c.by_time], ['Mum', '05:00', '10:00']);

      anthropic.chat = [tool('who_gets_alerts', {}), message([{ type: 'text', text: 'Nobody yet.' }])];
      r = await nlp.processMessage('who gets told in an emergency?', [], 's6', 'user');
      assert.equal(lastToolResult().phones, 0);
      assert.equal(r.response, 'Nobody yet.');
    } finally {
      db.prepare('DELETE FROM checkins').run();
    }
  });

  it('with Claude: what happened is looked up in Activity, read only', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    db.prepare('DELETE FROM device_events').run();   // what earlier tests switched
    const ins = db.prepare("INSERT INTO device_events (device_id, device_alias, kind, state, source, detail, user_name, at) VALUES (?, ?, 'power', ?, ?, ?, ?, ?)");
    ins.run(2, 'Desk lamp', 1, 'app', null, 'Anna', '2026-11-22T07:43:56.298Z');
    ins.run(1, 'Porch light', 1, 'motion', 'Porch at night', null, '2026-11-22T07:51:03.334Z');
    ins.run(1, 'Porch light', 0, 'timer', null, null, '2026-11-22T08:01:03.334Z');
    ins.run(1, 'Porch light', 1, 'schedule', 'Sunset', null, '2026-11-21T22:00:00.000Z');
    try {
      const { getHomeSettings } = await import('../home/home-settings');
      const tz = getHomeSettings().timezone;
      const local = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16);
      anthropic.form = { action: 'question', target: null, scene: null, minutes: null, lang: 'en' };
      anthropic.chat = [
        tool('get_activity', { from: local('2026-11-22T05:00:00Z'), to: local('2026-11-22T10:00:00Z'), state: 'on' }),
        message([{ type: 'text', text: 'Two things.' }]),
      ];
      const r = await nlp.processMessage('what got turned on between midnight and 5 this morning?', [], 's8', 'user');
      assert.equal(r.response, 'Two things.');
      const got = lastToolResult();
      assert.deepEqual(got.changes.map((c: any) => [c.device, c.state, c.by]),
        [['Desk lamp', 'on', 'the app (Anna)'], ['Porch light', 'on', 'a motion light (Porch at night)']]);

      anthropic.chat = [tool('get_activity', { device: 'Porch light', newest_first: true, from: local('2026-11-21T00:00:00Z'), to: local('2026-11-23T00:00:00Z') }), message([{ type: 'text', text: 'A timer.' }])];
      await nlp.processMessage('what turned the porch light off?', [], 's8', 'user');
      const porch = lastToolResult().changes;
      assert.deepEqual(porch.map((c: any) => c.state), ['off', 'on', 'on']);
      assert.equal(porch[0].by, 'a timer');
      assert.equal(porch[0].wasOnFor, '10 min');
      assert.equal(switched.length, 0);
    } finally {
      db.prepare('DELETE FROM device_events').run();
    }
  });

  it('with Claude: a one-time reminder says its day', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const { dayKey } = await import('../family/checkin');
    const tomorrow = dayKey(new Date(Date.now() + 86_400_000));
    try {
      anthropic.chat = [tool('create_reminder', { text: 'Take the laundry out', times: ['15:00'], date: tomorrow, lang: 'en' })];
      let r = await nlp.processMessage('remind me tomorrow at 3 to take the laundry out', [], 's9', 'user');
      assert.equal(r.response, 'Should I add this reminder? At 3 PM tomorrow the speakers will say “Take the laundry out”.');
      r = await nlp.processMessage('yes', [], 's9', 'user');
      assert.equal(r.response, 'Done. The reminder is on the Family page, where you can change it.');
      assert.equal((db.prepare('SELECT on_day FROM reminders').get() as { on_day: string }).on_day, tomorrow);
    } finally {
      db.prepare('DELETE FROM reminders').run();
    }
  });

  it('with Claude: an admin sets a device’s watts from Chat, after a yes', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'unclear', target: null, scene: null, minutes: null, lang: 'en' };
    anthropic.chat = [tool('set_device_watts', { device: 'Desk lamp', watts: 36, lang: 'en' }), message([{ type: 'text', text: 'Ask an admin.' }])];
    await nlp.processMessage('the desk lamp is 4 bulbs of 9 watts', [], 's10', 'user');
    assert.match(lastToolResult().error, /Only an admin/);
    anthropic.chat = [tool('set_device_watts', { device: 'Desk lamp', watts: 36, lang: 'en' })];
    let r = await nlp.processMessage('the desk lamp is 4 bulbs of 9 watts', [], 's10', 'admin');
    assert.equal(r.response, 'Should I set Desk lamp to 36 W? The Energy page will estimate its use from that.');
    r = await nlp.processMessage('yes', [], 's10', 'admin');
    assert.equal(r.response, 'Done. Desk lamp is counted at 36 W.');
    assert.equal((db.prepare("SELECT watts FROM devices WHERE alias = 'Desk lamp'").get() as { watts: number }).watts, 36);
    db.prepare("UPDATE devices SET watts = NULL WHERE alias = 'Desk lamp'").run();
  });

  it('with Claude: an admin pauses or moves a schedule from Chat, but never one that opens a garage door', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.form = { action: 'unclear', target: null, scene: null, minutes: null, lang: 'en' };
    const porch = Number(db.prepare("INSERT INTO schedules (device_id, label, trigger_type, cron_expression, state) VALUES (1, 'Porch off', 'cron', '0 21 * * *', 0)").run().lastInsertRowid);
    db.prepare("INSERT INTO devices (alias, ip, room, driver_type) VALUES ('Garage', '192.0.2.12', 'Garage', 'meross')").run();
    const garageId = (db.prepare("SELECT id FROM devices WHERE alias = 'Garage'").get() as { id: number }).id;
    const garage = Number(db.prepare("INSERT INTO schedules (device_id, label, trigger_type, cron_expression, state, enabled) VALUES (?, 'Garage open', 'cron', '0 7 * * *', 1, 0)").run(garageId).lastInsertRowid);
    try {
      anthropic.chat = [tool('update_schedule', { schedule_id: porch, cron_expression: '0 22 * * *', lang: 'en' })];
      let r = await nlp.processMessage('move the porch light off to 10', [], 's11', 'admin');
      assert.equal(r.response, 'Should I change Porch light’s “Porch off” schedule to turn it off every day at 10 PM?');
      r = await nlp.processMessage('yes', [], 's11', 'admin');
      assert.match(r.response, /^Done/);
      assert.equal((db.prepare('SELECT cron_expression FROM schedules WHERE id = ?').get(porch) as { cron_expression: string }).cron_expression, '0 22 * * *');
      // Named by its own time, it's renamed with it; a name of its own is kept.
      const auto = Number(db.prepare("INSERT INTO schedules (device_id, label, trigger_type, cron_expression, state) VALUES (1, 'Every day at midnight', 'cron', '0 0 * * *', 0)").run().lastInsertRowid);
      anthropic.chat = [tool('update_schedule', { schedule_id: auto, cron_expression: '30 23 * * *', lang: 'en' })];
      r = await nlp.processMessage('move the midnight one to 11:30 pm', [], 's11', 'admin');
      assert.equal(r.response, 'Should I change Porch light’s “Every day at midnight” schedule to turn it off every day at 11:30 PM?');
      await nlp.processMessage('yes', [], 's11', 'admin');
      assert.equal((db.prepare('SELECT label FROM schedules WHERE id = ?').get(auto) as { label: string }).label, 'Every day at 11:30 PM');
      assert.equal((db.prepare('SELECT label FROM schedules WHERE id = ?').get(porch) as { label: string }).label, 'Porch off');
      // In another language, the move is read back in full in it (2026-12-05): no longer English only.
      anthropic.chat = [tool('update_schedule', { schedule_id: porch, cron_expression: '30 7 * * 1-5', lang: 'yue' }), message([{ type: 'text', text: '唔該。' }])];
      r = await nlp.processMessage('將門廊燈改做平日七點半熄', [], 's11', 'admin');
      assert.equal(r.response, '要唔要將Porch light嘅「Porch off」時間表改做星期一至五上午7點30分閂？');
      await nlp.processMessage('唔係', [], 's11', 'admin');
      db.prepare("UPDATE schedules SET trigger_type = 'solar', cron_expression = NULL, solar_event = 'sunset', solar_offset_minutes = 0 WHERE id = ?").run(porch);
      anthropic.chat = [tool('update_schedule', { schedule_id: porch, solar_event: 'sunset', solar_offset_minutes: -30, lang: 'vi' }), message([{ type: 'text', text: 'Ừ.' }])];
      r = await nlp.processMessage('đổi đèn hiên tắt trước khi mặt trời lặn 30 phút', [], 's11', 'admin');
      assert.equal(r.response, 'Có phải bạn muốn đổi lịch “Porch off” của Porch light thành tắt 30 phút trước khi mặt trời lặn mỗi ngày không?');
      await nlp.processMessage('không', [], 's11', 'admin');
      db.prepare("UPDATE schedules SET trigger_type = 'cron', cron_expression = '0 22 * * *', solar_event = NULL WHERE id = ?").run(porch);

      anthropic.chat = [tool('update_schedule', { schedule_id: porch, enabled: false, lang: 'en' })];
      r = await nlp.processMessage('pause the porch schedule', [], 's11', 'admin');
      assert.equal(r.response, 'Should I pause Porch light’s “Porch off” schedule?');
      await nlp.processMessage('yes', [], 's11', 'admin');
      assert.equal((db.prepare('SELECT enabled FROM schedules WHERE id = ?').get(porch) as { enabled: number }).enabled, 0);

      anthropic.chat = [tool('update_schedule', { schedule_id: garage, enabled: true, lang: 'en' }), message([{ type: 'text', text: 'No.' }])];
      await nlp.processMessage('resume the garage schedule', [], 's11', 'admin');
      assert.match(lastToolResult().error, /doesn’t resume or move a schedule that opens Garage/);
      assert.equal((db.prepare('SELECT enabled FROM schedules WHERE id = ?').get(garage) as { enabled: number }).enabled, 0);

      anthropic.chat = [tool('update_schedule', { schedule_id: porch, cron_expression: '0 30 * * *', lang: 'en' }), message([{ type: 'text', text: 'Hm.' }])];
      await nlp.processMessage('move it to 12:30', [], 's11', 'admin');
      assert.match(lastToolResult().error, /minute comes first/);
    } finally {
      db.prepare('DELETE FROM schedules').run();
      db.prepare("DELETE FROM devices WHERE alias = 'Garage'").run();
    }
  });

  it('with Claude: a "how do I…?" question is answered from the guide, with buttons, and can set it up', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.chat = [message([{ type: 'text', text: 'Open Daily check-in on the Family page. Want me to set one up? Tell me who and by what time.' }])];
    const r = await nlp.processMessage('How does the daily check-in work?', [], 'user:1', 'admin');
    assert.match(r.response, /Want me to set one up/);
    assert.deepEqual(r.help?.links.map((l) => l.path), ['/family']);
    const req = anthropic.requests.at(-1);
    assert.match(req.system, /This message asks how to use HomeHub/);
    assert.match(req.system, /## Daily check-in/);
    assert.match(req.system, /Tell us if there’s no activity at Mum’s by 10 AM/);
    assert.ok(req.tools.some((t: any) => t.name === 'create_checkin'), 'Claude can set it up');
    assert.equal(switched.length, 0);
    // Asked through a help question, a check-in is still read back and saved only on a yes.
    anthropic.chat = [tool('create_checkin', { name: 'Mum', by: '10:00', lang: 'en' })];
    const asked = await nlp.processMessage('How do I make sure Mum is up by 10 every day, can I set a check-in?', [], 'user:1', 'admin');
    assert.match(asked.response, /^Should I set up a check-in for Mum\?/);
    await nlp.processMessage('no', [], 'user:1', 'admin');
    assert.equal((db.prepare('SELECT COUNT(*) n FROM checkins').get() as { n: number }).n, 0);
  });

  it('with Claude: a help answer is plain text, even when Claude copies the guide’s bold', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.chat = [message([{ type: 'text', text: 'Press and hold **Call for help** on the **Family** screen, then tap **I’m on it**.' }])];
    const r = await nlp.processMessage('How does SOS work?', [{ role: 'user', content: 'What does Away mode do?' }, { role: 'assistant', content: 'It sets the thermostats…' }], 'user:1', 'admin');
    assert.equal(r.response, 'Press and hold Call for help on the Family screen, then tap I’m on it.');
    assert.match(anthropic.requests.at(-1).system, /Answer only this latest question, without remarks about earlier answers/);
  });

  it('with Claude unreachable, a help question is answered by HomeHub itself, never the local model', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    anthropic.status = 500;
    const r = await nlp.processMessage('How does SOS work?', [], 'user:1', 'admin');
    assert.match(r.response, /call for help/);
    assert.equal(r.help?.links[0].path, '/family');
    assert.equal(ollama.requests.length, 0);
  });

  it('"what can HomeHub do?" is HomeHub’s own answer, even with Claude', async () => {
    choice.setClaudeKey(KEY); choice.setAiMode('claude');
    const r = await nlp.processMessage('What can you do?', [], 'user:1', 'admin');
    assert.match(r.response, /In this home, HomeHub runs 2 lights and plugs/);
    assert.match(r.response, /I can also set up schedules/);
    assert.equal(anthropic.requests.length, 0);
  });

  it('the local model has no setup tools, and isn’t told it can set them up', async () => {
    await nlp.processMessage('remind me to drink water at 3pm', [], 's7', 'admin');
    const chatReq = ollama.requests.find((q) => Array.isArray(q.tools));
    assert.ok(chatReq, 'the local chat model answered');
    assert.ok(!chatReq.tools.some((t: any) => t.function.name === 'create_reminder'));
    assert.match(chatReq.messages[0].content, /cannot set up spoken reminders/);
  });
});
