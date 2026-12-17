/**
 * The Body page's routes and the bridge's weigh-ins, against a temp SQLite DB. Modules load in before(),
 * after DB_PATH is set. Whoever is signed in is set per request with the X-Test-User header.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-body-test-'));
const KEY = 'vR8nNq2lqbH0Z1n8ZcLrX9mH3S2v8b0QkqkJbq2H3pQ=';

let server: http.Server;
let base: string;
let db: import('better-sqlite3').Database;
let adminId: number, dadId: number, kidUserId: number;
let users: Record<string, { sub: number; role: string }>;

const call = (who: string, method: string, url: string, body?: object) => fetch(`${base}${url}`, {
  method, headers: { 'Content-Type': 'application/json', 'X-Test-User': who }, body: body ? JSON.stringify(body) : undefined,
});
const weigh = (weightKg: number, extra: object = {}) => call('bridge', 'POST', '/internal/voice/weigh-ins',
  { relayId: 1, scale: 'ES-CS20M', address: 'FB:01:00:26:4C:F7', weightKg, resistance: 450, ...extra });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

describe('the bathroom scale', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.INTERNAL_API_KEY = 'test-internal-key';
    process.env.TIMEZONE = 'America/New_York';
    const { getDb } = await import('../db');
    const auth = await import('../auth/auth.service');
    const { bodyRouter } = await import('../routes/body');
    const { bleRelaysRouter } = await import('../routes/ble-relays');
    const { internalRouter } = await import('../routes/internal');
    db = getDb();
    adminId = (await auth.createUser('mum', 'pass-word-1', 'admin')).id;
    dadId = (await auth.createUser('dad', 'pass-word-2', 'member')).id;
    kidUserId = (await auth.createUser('teen', 'pass-word-3', 'member')).id;
    users = { mum: { sub: adminId, role: 'admin' }, dad: { sub: dadId, role: 'member' }, teen: { sub: kidUserId, role: 'member' } };

    const app = express();
    app.use(express.json());
    app.use('/internal', (req, _res, next) => { req.headers['x-internal-key'] = 'test-internal-key'; next(); }, internalRouter);
    app.use((req, _res, next) => {
      const u = users[String(req.headers['x-test-user'])];
      req.user = { sub: u.sub, name: String(req.headers['x-test-user']), role: u.role } as typeof req.user;
      next();
    });
    app.use('/api/body', bodyRouter);
    app.use('/api/ble-relays', (req, res, next) => (req.user!.role === 'admin' ? next() : res.status(403).end()), bleRelaysRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  beforeEach(() => {
    db.prepare('DELETE FROM weigh_ins').run();
    db.prepare('DELETE FROM body_people').run();
    db.prepare('DELETE FROM ble_relays').run();
    db.prepare("INSERT INTO ble_relays (id, name, host, api_key) VALUES (1, 'Downstairs', '192.168.86.69', ?)").run(KEY);
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const addPerson = async (who: string, body: object) => {
    const res = await call(who, 'POST', '/api/body/people', body);
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()) as { id: number; userId: number | null; unit: string; canEdit: boolean };
  };
  const dadProfile = { name: 'Dad', sex: 'male', birthDate: '1965-03-02', heightCm: 167.6 };
  const mumProfile = { name: 'Mum', sex: 'female', birthDate: '1968-07-20', heightCm: 158 };

  it('gives the bridge its relays, their keys, the unit and the home’s UTC offset', async () => {
    const res = await call('bridge', 'GET', '/internal/voice/scales');
    const cfg = await res.json() as { relays: { id: number; host: string; key: string }[]; unit: string; utcOffsetMinutes: number; lastWeightKg: null };
    assert.deepEqual(cfg.relays.map((r) => [r.id, r.host, r.key]), [[1, '192.168.86.69', KEY]]);
    assert.equal(cfg.unit, 'lb');
    assert.ok([-300, -240].includes(cfg.utcOffsetMinutes));
    assert.equal(cfg.lastWeightKg, null);
  });

  it('gives every weigh-in to the only person while there is one, but not a visitor’s', async () => {
    const dad = await addPerson('dad', dadProfile);
    assert.equal(dad.unit, 'lb');
    assert.equal(((await (await weigh(65.85)).json()) as { personId: number }).personId, dad.id);
    assert.equal(((await (await weigh(95.2, { at: minutesAgo(-0.5) })).json()) as { personId: number | null }).personId, null);
  });

  it('matches weigh-ins by weight, and asks when two people are too close to tell', async () => {
    const dad = await addPerson('dad', dadProfile);
    const mum = await addPerson('mum', mumProfile);
    // Nobody weighed yet: asked.
    const first = await (await weigh(65.8, { at: minutesAgo(600) })).json() as { id: number; personId: number | null };
    assert.equal(first.personId, null);
    assert.equal((await call('dad', 'PATCH', `/api/body/weigh-ins/${first.id}`, { personId: dad.id })).status, 200);
    const second = await (await weigh(54.1, { at: minutesAgo(500) })).json() as { id: number };
    await call('mum', 'PATCH', `/api/body/weigh-ins/${second.id}`, { personId: mum.id });
    // Now each is matched to the nearer.
    assert.equal(((await (await weigh(66.3, { at: minutesAgo(400) })).json()) as { personId: number }).personId, dad.id);
    assert.equal(((await (await weigh(53.6, { at: minutesAgo(300) })).json()) as { personId: number }).personId, mum.id);
    // 60 kg is 6 kg from each: nobody.
    assert.equal(((await (await weigh(60, { at: minutesAgo(200) })).json()) as { personId: null }).personId, null);
    const overview = await (await call('mum', 'GET', '/api/body')).json() as { unclaimed: { weightKg: number }[]; people: { id: number; latest: { guessed: boolean } }[] };
    assert.deepEqual(overview.unclaimed.map((r) => r.weightKg), [60]);
    assert.equal(overview.people.find((p) => p.id === dad.id)!.latest.guessed, true);
  });

  it('lets only an admin delete a weigh-in nobody has claimed, and lets a wrong claim be taken back', async () => {
    const dad = await addPerson('dad', dadProfile);
    await addPerson('mum', mumProfile);
    const w = await (await weigh(90, { at: minutesAgo(30) })).json() as { id: number; personId: number | null };
    assert.equal(w.personId, null);
    // A member can't delete it: it may be someone's real weigh-in.
    assert.equal((await call('dad', 'DELETE', `/api/body/weigh-ins/${w.id}`)).status, 403);
    // Claimed by mistake, then given back.
    assert.equal((await call('dad', 'PATCH', `/api/body/weigh-ins/${w.id}`, { personId: dad.id })).status, 200);
    assert.equal((await call('dad', 'PATCH', `/api/body/weigh-ins/${w.id}`, { personId: null })).status, 200);
    assert.equal((await call('mum', 'DELETE', `/api/body/weigh-ins/${w.id}`)).status, 204);
  });

  it('keeps a weigh-in sent twice once', async () => {
    await addPerson('dad', dadProfile);
    const a = await weigh(65.85);
    const b = await weigh(65.86);
    assert.equal(a.status, 201);
    assert.equal(b.status, 200);
    assert.equal(((await a.json()) as { id: number }).id, ((await b.json()) as { id: number }).id);
  });

  it('works out the measures for each reading, and only BMI with shoes on', async () => {
    const dad = await addPerson('dad', dadProfile);
    await weigh(65.75, { resistance: 466, at: minutesAgo(10) });
    await weigh(66.1, { resistance: null, at: minutesAgo(1) });
    const { readings } = await (await call('dad', 'GET', `/api/body/people/${dad.id}/readings?days=30`)).json() as
      { readings: { metrics: { bmi: number; bodyFatPct: number | null } }[] };
    assert.equal(readings.length, 2);
    assert.ok(readings[0].metrics.bodyFatPct! > 15 && readings[0].metrics.bodyFatPct! < 25);
    assert.equal(readings[1].metrics.bodyFatPct, null);
    assert.equal(readings[1].metrics.bmi, 23.7);
  });

  it('lets each see their own and the children’s, admins everyone, and only the right people change them', async () => {
    const dad = await addPerson('dad', dadProfile);
    const mum = await addPerson('mum', { ...mumProfile, userId: adminId });
    const kid = await addPerson('mum', { name: 'Ah Ming', sex: 'male', birthDate: '2016-05-01', heightCm: 140, userId: null });
    assert.equal(kid.userId, null);
    const seen = (who: string) => call(who, 'GET', '/api/body').then((r) => r.json() as Promise<{ people: { name: string }[] }>).then((o) => o.people.map((p) => p.name));
    assert.deepEqual(await seen('dad'), ['Ah Ming', 'Dad']);
    assert.deepEqual(await seen('mum'), ['Ah Ming', 'Dad', 'Mum']);
    assert.equal((await call('dad', 'PATCH', `/api/body/people/${mum.id}`, { heightCm: 170 })).status, 404);
    assert.equal((await call('teen', 'PATCH', `/api/body/people/${dad.id}`, { heightCm: 170 })).status, 404, 'hidden, not just refused');
    assert.equal((await call('teen', 'PATCH', `/api/body/people/${kid.id}`, { heightCm: 141 })).status, 403, 'a child’s: admins only');
    assert.equal((await call('dad', 'PATCH', `/api/body/people/${dad.id}`, { heightCm: 168 })).status, 200);
    // A member can't make a profile for someone else, or a second one for themself.
    assert.equal((await call('dad', 'POST', '/api/body/people', { ...mumProfile, userId: adminId })).status, 403);
    assert.equal((await call('dad', 'POST', '/api/body/people', dadProfile)).status, 400);
    // A weigh-in of Dad's can't be taken by the teen.
    const w = await (await weigh(65.9)).json() as { id: number };
    await call('mum', 'PATCH', `/api/body/weigh-ins/${w.id}`, { personId: dad.id });
    assert.equal((await call('teen', 'PATCH', `/api/body/weigh-ins/${w.id}`, { personId: null })).status, 403);
    assert.equal((await call('dad', 'PATCH', `/api/body/weigh-ins/${w.id}`, { personId: null })).status, 200);
  });

  it('links an admin’s own profile to their account, so Chat and “Me” find it', async () => {
    const res = await call('mum', 'POST', '/api/body/people', { ...mumProfile, userId: adminId });
    assert.equal(res.status, 201);
    const overview = await (await call('mum', 'GET', '/api/body')).json() as { me: { personId: number | null } };
    assert.equal(overview.me.personId, ((await res.json()) as { id: number }).id);
  });

  it('checks profiles', async () => {
    const bad = (body: object) => call('mum', 'POST', '/api/body/people', { ...mumProfile, ...body }).then((r) => r.status);
    assert.equal(await bad({ sex: 'other' }), 400);
    assert.equal(await bad({ birthDate: '2031-01-01' }), 400);
    assert.equal(await bad({ birthDate: '1990-02-30' }), 400);
    assert.equal(await bad({ heightCm: 40 }), 400);
    assert.equal(await bad({ unit: 'stone' }), 400);
    assert.equal(await bad({ name: '' }), 400);
  });

  it('takes relays with a valid key, never sends it back, and shows what the bridge reported', async () => {
    const res = await call('mum', 'POST', '/api/ble-relays', { name: 'Upstairs', host: 'homehub-ble-relay-aa.local', key: KEY });
    const relay = await res.json() as { id: number; hasKey: boolean; connected: boolean | null; key?: string };
    assert.equal(res.status, 201);
    assert.equal(relay.key, undefined);
    assert.equal(relay.connected, null);
    assert.equal((await call('mum', 'POST', '/api/ble-relays', { name: 'X', host: '10.0.0.2', key: 'short' })).status, 400);
    assert.equal((await call('dad', 'GET', '/api/ble-relays')).status, 403);
    await call('bridge', 'POST', '/internal/voice/scales/status', { relays: [{ id: relay.id, connected: true, scaleSeenAt: minutesAgo(1) }, { id: 999, connected: true }] });
    const list = await (await call('mum', 'GET', '/api/ble-relays')).json() as { id: number; connected: boolean; scaleSeenAt: string }[];
    const shown = list.find((r) => r.id === relay.id)!;
    assert.equal(shown.connected, true);
    assert.ok(shown.scaleSeenAt);
  });

  it('sets up a relay found on the network with a key HomeHub makes, which only the bridge sees', async () => {
    const mac = 'a0b1c2d3e4f5';
    await call('bridge', 'POST', '/internal/voice/scales/found', { relays: [
      { mac: 'A0:B1:C2:D3:E4:F5', device: 'homehub-ble-relay-d3e4f5', address: '192.168.86.70', provisionable: true },
      { mac: '112233445566', device: 'homehub-ble-relay-445566', provisionable: false },
      // A name that doesn't end with its hardware address: not shown.
      { mac: '998877665544', device: 'homehub-ble-relay-aabbcc', provisionable: true },
      { mac: 'nonsense', device: 'x y' },
    ] });
    const found = await (await call('mum', 'GET', '/api/ble-relays/found')).json() as { mac: string; device: string; installedHere: boolean }[];
    assert.deepEqual(found.map((f) => f.mac), [mac, '112233445566']);
    assert.equal(found[0].installedHere, false);
    // Not installed from this page: added only when the admin says it's theirs.
    const notHere = await call('mum', 'POST', '/api/ble-relays/adopt', { mac, name: 'Bathroom' });
    assert.equal(notHere.status, 409);
    assert.equal(((await notHere.json()) as { code: string }).code, 'NOT_INSTALLED_HERE');
    assert.equal((await call('mum', 'POST', '/api/ble-relays/installed', { device: 'kitchen-speaker' })).status, 400);
    assert.equal((await call('mum', 'POST', '/api/ble-relays/installed', { device: 'homehub-ble-relay-d3e4f5' })).status, 200);
    assert.equal(((await (await call('mum', 'GET', '/api/ble-relays/found')).json()) as { installedHere: boolean }[])[0].installedHere, true);
    assert.equal((await call('dad', 'POST', '/api/ble-relays/adopt', { mac, name: 'Bathroom' })).status, 403);
    // One set up before can't take a key: it's reset first.
    assert.equal((await call('mum', 'POST', '/api/ble-relays/adopt', { mac: '112233445566', name: 'Hall', mine: true })).status, 409);
    assert.equal((await call('mum', 'POST', '/api/ble-relays/adopt', { mac: 'ffffffffffff', name: 'Hall' })).status, 404);
    const res = await call('mum', 'POST', '/api/ble-relays/adopt', { mac, name: 'Bathroom' });
    assert.equal(res.status, 201);
    const relay = await res.json() as { id: number; host: string; settingUp: boolean; key?: string };
    assert.equal(relay.host, 'homehub-ble-relay-d3e4f5.local');
    assert.equal(relay.settingUp, true);
    assert.equal(relay.key, undefined);
    // Two devices claiming one hardware address: neither is offered.
    await call('bridge', 'POST', '/internal/voice/scales/found', { relays: [
      { mac: '445566778899', device: 'homehub-ble-relay-778899', address: '192.168.86.80', provisionable: true },
      { mac: '445566778899', device: 'homehub-ble-relay-778899', address: '192.168.86.81', provisionable: true },
      { mac: '112233445566', device: 'homehub-ble-relay-445566', provisionable: false },
    ] });
    // Added: no longer "found".
    assert.deepEqual((await (await call('mum', 'GET', '/api/ble-relays/found')).json() as { mac: string }[]).map((f) => f.mac), ['112233445566']);
    // The bridge gets the key to give it, and asks again soon.
    const cfg = await (await call('bridge', 'GET', '/internal/voice/scales')).json() as
      { relays: { id: number; key: string; setKey?: boolean; mac?: string; address?: string }[]; pollSeconds: number };
    const given = cfg.relays.find((r) => r.id === relay.id)!;
    // Only to that relay: at the address it was at when added (not wherever an announcement says now).
    assert.equal(given.mac, mac);
    assert.equal(given.address, '192.168.86.70');
    assert.match(given.key, /^[A-Za-z0-9+/]{43}=$/);
    assert.notEqual(given.key, KEY);
    assert.equal(given.setKey, true);
    assert.equal(cfg.pollSeconds, 5);
    // Given: set up.
    await call('bridge', 'POST', '/internal/voice/scales/status', { relays: [{ id: relay.id, connected: true, keySet: true }] });
    const after = await (await call('bridge', 'GET', '/internal/voice/scales')).json() as { relays: { id: number; setKey?: boolean }[]; pollSeconds: number };
    assert.equal(after.relays.find((r) => r.id === relay.id)!.setKey, undefined);
    assert.equal(after.pollSeconds, 60);
    const shown = (await (await call('mum', 'GET', '/api/ble-relays')).json() as { id: number; settingUp: boolean }[]).find((r) => r.id === relay.id)!;
    assert.equal(shown.settingUp, false);
  });

  it('answers “how much do I weigh?” in Chat for the asker, and on a speaker only right after a weigh-in', async () => {
    const { runBodyQuestion, readBodyQuestion } = await import('./question');
    for (const q of ['How much do I weigh?', "what's my body fat", 'how heavy am I', '我而家幾重？', '我嘅體脂幾多？', '我现在多重？', 'tôi nặng bao nhiêu?']) {
      assert.ok(readBodyQuestion(q), q);
    }
    for (const q of ['how much does the turkey weigh?', 'turn on the scale light', '呢個包裹幾重？', 'weigh the flour']) {
      assert.equal(readBodyQuestion(q), null, q);
    }
    assert.match(runBodyQuestion('how much do I weigh?', `user:${dadId}`)!.response, /body profile/);
    const dad = await addPerson('dad', { ...dadProfile, unit: 'kg' });
    assert.match(runBodyQuestion('how much do I weigh?', `user:${dadId}`)!.response, /No weigh-in yet/);
    await weigh(66.4, { at: new Date(Date.now() - 7 * 86_400_000).toISOString() });
    await weigh(65.75, { resistance: 466 });
    assert.equal(runBodyQuestion('how much do I weigh?', `user:${dadId}`)!.response,
      'You weighed 65.8 kg today. Body fat 19.1%. That’s 0.6 kg less than a week before.');
    assert.equal(runBodyQuestion('我而家幾重？', `user:${dadId}`)!.response, '你今日磅咗65.8公斤。體脂19.1%。比一個星期前輕咗0.6公斤。');
    // "Show all measurements": the same sentences, and every measure as a table in Chat.
    for (const q of ['Show all measurements', 'show my body composition', '我嘅身體數據', '显示所有数据', 'xem tất cả chỉ số']) {
      assert.equal(readBodyQuestion(q)?.all, true, q);
    }
    for (const q of ['show energy measurements', 'room measurements for the kitchen']) assert.equal(readBodyQuestion(q), null, q);
    const all = runBodyQuestion('Show all measurements', `user:${dadId}`)!;
    assert.equal(all.response, 'You weighed 65.8 kg today. Body fat 19.1%. That’s 0.6 kg less than a week before.');
    const table = all.actions[0].result as { title: string; columns: string[]; rows: string[][]; note: string };
    assert.equal(all.actions[0].tool, 'show_table');
    assert.deepEqual(table.columns, ['Measure', 'Value']);
    assert.equal(table.rows.length, 13);
    assert.deepEqual(table.rows[0], ['Weight', '65.8 kg']);
    assert.deepEqual(table.rows[2], ['Body fat', '19.1%']);
    assert.match(table.rows.find((r) => r[0] === 'Resting calories')![1], /^\d,\d{3} kcal$/);
    assert.match(table.rows.find((r) => r[0] === 'Metabolic age')![1], /^\d+ years$/);
    assert.equal(runBodyQuestion('我嘅身體數據', `user:${dadId}`)!.actions.length, 1);
    assert.equal(runBodyQuestion('how much do I weigh?', `user:${dadId}`)!.actions.length, 0);
    // A unit asked for: "in metrics" is metric.
    assert.match(runBodyQuestion("Show today's weight in pounds", `user:${dadId}`)!.response, /^You weighed 145 lb today\./);
    assert.match(runBodyQuestion("Show today's weight in metrics", `user:${dadId}`)!.response, /^You weighed 65\.8 kg today\./);
    assert.match(runBodyQuestion('what is my weight in lbs', `user:${dadId}`)!.response, /lb less than a week before/);
    // A speaker names whose weigh-in it was; long after, it can't tell who's asking.
    assert.match(runBodyQuestion('how much do I weigh', 'voice')!.response, /^Dad weighed 65\.8 kg today\./);
    db.prepare('UPDATE weigh_ins SET at = ? WHERE person_id = ?').run(new Date(Date.now() - 3600_000).toISOString(), dad.id);
    assert.match(runBodyQuestion('how much do I weigh', 'voice')!.response, /can’t tell who’s asking/);
  });

  it('compares morning with morning, and evening with evening, a week before', async () => {
    const { runBodyQuestion } = await import('./question');
    const { runBodyTool } = await import('./tool');
    const { isMorning } = await import('./body');
    await addPerson('dad', { ...dadProfile, unit: 'kg' });
    const t = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    // A weigh-in at the other time of day, closer to a week back, and one like now's, a little further.
    let other = 0;
    for (let h = 9; h <= 15 && !other; h++) if (isMorning(iso(t - 7 * 86_400_000 + h * 3600_000)) !== isMorning(iso(t))) other = t - 7 * 86_400_000 + h * 3600_000;
    assert.ok(other, 'an hour at the other time of day');
    // And one at the same time of day as now, further from a week back (7.8 days alone was a morning at 10 PM).
    let same = 0;
    for (let h = 18; h <= 30 && !same; h++) if (isMorning(iso(t - 7 * 86_400_000 - h * 3600_000)) === isMorning(iso(t))) same = t - 7 * 86_400_000 - h * 3600_000;
    assert.ok(same, 'an hour at the same time of day');
    await weigh(66.4, { at: iso(same) });
    await weigh(67.4, { at: iso(other) });
    await weigh(65.75, { resistance: 466 });
    assert.match(runBodyQuestion('how much do I weigh?', `user:${dadId}`)!.response, /0\.6 kg less than a week before/,
      'not 1.6 kg less, against the evening (or morning) one');
    const tool = runBodyTool({}, `user:${dadId}`) as { measures: { weightKg: { weekBefore?: { value: number } } }; weeklyAveragesAreMornings: boolean };
    assert.equal(tool.measures.weightKg.weekBefore?.value, 66.4);
    assert.equal(typeof tool.weeklyAveragesAreMornings, 'boolean');
  });

  it('gives Claude the asker’s own weigh-ins, and nobody else’s', async () => {
    const { runBodyTool } = await import('./tool');
    const { runBodyQuestion } = await import('./question');
    await addPerson('dad', { ...dadProfile, unit: 'kg' });
    await weigh(66.4, { at: new Date(Date.now() - 7 * 86_400_000).toISOString() });
    await weigh(65.75, { resistance: 466 });
    type M = { now: number; weekBefore?: { value: number } };
    const mine = runBodyTool({}, `user:${dadId}`) as { name: string; weighIns: number; measures: Record<string, M>; weekly: { weightKg: number }[] };
    assert.equal(mine.name, 'Dad', JSON.stringify(mine));
    assert.equal(mine.weighIns, 2);
    assert.equal(mine.measures.weightKg.now, 65.8);
    assert.equal(mine.measures.weightKg.weekBefore?.value, 66.4, 'a week before, for the trend');
    assert.equal(mine.measures.bodyFatPct.now, 19.1);
    assert.equal(mine.measures.bodyFatPct.weekBefore?.value, 19.5);
    assert.equal(typeof mine.measures.muscleKg.now, 'number');
    assert.equal(mine.weekly.length, 2);
    // "How am I doing?" goes to Claude when it's in use; the rules still answer it without.
    assert.equal(runBodyQuestion('how am I doing with my body fat?', `user:${dadId}`, null, true), null);
    assert.equal(runBodyQuestion('我嘅體重有冇進步？', `user:${dadId}`, null, true), null);
    assert.ok(runBodyQuestion('how am I doing with my body fat?', `user:${dadId}`));
    assert.ok(runBodyQuestion("what's my body fat", `user:${dadId}`, null, true), 'a plain question: still the rules, at once');
    assert.match((runBodyTool({}, 'user:99999') as { error: string }).error, /no body profile/);
    assert.match((runBodyTool({}, 'chat') as { error: string }).error, /can’t tell who/);
  });

  it('refuses a weight that can’t be real', async () => {
    assert.equal((await weigh(0.5)).status, 400);
    assert.equal((await weigh(Number.NaN)).status, 400);
  });
});
