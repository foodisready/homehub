/**
 * Where someone uses HomeHub from (on home Wi-Fi, or through Tailscale), and "Home Wi-Fi only". Against a
 * temp SQLite DB; modules load in before(), after DB_PATH is set. Requests reach the test server from
 * 127.0.0.1, as the page's nginx does, with the headers nginx and `tailscale serve` add.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { whereFrom } from './where';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-home-only-test-'));

describe('Where HomeHub is used from', () => {
  const nginx = '172.18.0.2';
  it('the home network, straight to the page', () => {
    assert.equal(whereFrom(nginx, { 'x-real-ip': '192.168.86.36', 'x-forwarded-for': '192.168.86.36' }), 'home');
    assert.equal(whereFrom(`::ffff:${nginx}`, { 'x-real-ip': 'fd57:19ce:a808:c162::5' }), 'home', 'the home’s own IPv6');
  });
  it('through Tailscale: `tailscale serve` on the HomeHub computer names the phone', () => {
    assert.equal(whereFrom(nginx, { 'x-real-ip': '172.18.0.1', 'x-forwarded-for': '100.117.127.85, 172.18.0.1' }), 'tailscale');
    assert.equal(whereFrom(nginx, { 'x-real-ip': '100.117.127.85' }), 'tailscale', 'the page’s port on the Tailscale address');
    assert.equal(whereFrom('100.117.127.85', {}), 'tailscale', 'the backend’s port on the Tailscale address');
  });
  it('a home address written by the person doesn’t count', () => {
    assert.equal(whereFrom(nginx, { 'x-real-ip': '172.18.0.1', 'x-forwarded-for': '192.168.1.5, 100.117.127.85, 172.18.0.1' }), 'tailscale');
    assert.equal(whereFrom('100.117.127.85', { 'x-real-ip': '192.168.86.36' }), 'tailscale', 'headers only believed from nginx');
    assert.equal(whereFrom('203.0.113.9', { 'x-real-ip': '192.168.86.36' }), 'internet');
  });
  it('HomeHub’s own services and the computer itself', () => {
    assert.equal(whereFrom('172.18.0.5', {}), 'local');
    assert.equal(whereFrom('127.0.0.1', {}), 'local');
    // Through Docker's port forwarder (IPv6, or the computer itself) with no Tailscale entry: not known to be home.
    assert.equal(whereFrom(nginx, { 'x-real-ip': '172.18.0.1', 'x-forwarded-for': '172.18.0.1' }), 'internet');
    assert.equal(whereFrom(nginx, { 'x-real-ip': '172.18.0.1', 'x-forwarded-for': '192.168.86.36, 172.18.0.1' }), 'internet', 'a home address written over IPv6');
    assert.equal(whereFrom(nginx, { 'x-real-ip': '172.18.0.1' }), 'internet');
    assert.equal(whereFrom(nginx, { 'x-real-ip': '203.0.113.9' }), 'internet');
  });
});

let server: http.Server;
let base: string;
let closeDb: () => void;
let auth: typeof import('./auth.service');
let homeOnly: typeof import('./home-only');
let adminId: number;
let memberId: number;

const HOME = { 'x-real-ip': '192.168.86.36' };
const AWAY = { 'x-real-ip': '172.18.0.1', 'x-forwarded-for': '100.117.127.85, 172.18.0.1' };

describe('Home Wi-Fi only', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    const { getDb } = await import('../db');
    auth = await import('./auth.service');
    homeOnly = await import('./home-only');
    const { authRouter } = await import('../routes/auth');
    const { usersRouter } = await import('../routes/users');
    const { authenticate } = await import('../middleware/auth');
    closeDb = () => getDb().close();
    adminId = (await auth.createUser('admin', 'admin-pass-1', 'admin')).id;
    memberId = (await auth.createUser('kitchen', 'kitchen-pass-1', 'member')).id;

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/auth', authRouter);
    app.use('/api', authenticate, homeOnly.homeOnlyGuard);
    app.get('/api/ping', (_req, res) => { res.json({ ok: true }); });
    app.use('/api/users', usersRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const login = (name: string, password: string, from: Record<string, string>) => fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...from }, body: JSON.stringify({ username: name, password }),
  });
  const token = (id: number, name: string, role: 'admin' | 'member') => auth.issueTokens({ id, name, role, password_hash: '', created_at: '' }).accessToken;
  const call = (path: string, who: string, from: Record<string, string>, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${who}`, 'content-type': 'application/json', ...from } });
  const people = async () => (await (await call('/api/users', token(adminId, 'admin', 'admin'), HOME)).json()) as { name: string; home_only: boolean; last_seen_where: string | null; last_seen_at: string | null }[];

  it('notes when and from where each person last used HomeHub', async () => {
    homeOnly.forgetSeen();
    assert.equal((await call('/api/ping', token(memberId, 'kitchen', 'member'), AWAY)).status, 200);
    let kitchen = (await people()).find((p) => p.name === 'kitchen')!;
    assert.equal(kitchen.last_seen_where, 'tailscale');
    assert.ok(kitchen.last_seen_at);
    assert.equal(kitchen.home_only, false);
    assert.equal((await login('kitchen', 'kitchen-pass-1', HOME)).status, 200);
    kitchen = (await people()).find((p) => p.name === 'kitchen')!;
    assert.equal(kitchen.last_seen_where, 'home', 'a change of place is written at once');
  });

  it('a family member set to home only: refused away from home, still fine at home', async () => {
    const admin = token(adminId, 'admin', 'admin');
    const r = await call(`/api/users/${memberId}/home-only`, admin, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: true }) });
    assert.equal(r.status, 200);
    assert.equal((await people()).find((p) => p.name === 'kitchen')!.home_only, true);

    const kitchen = token(memberId, 'kitchen', 'member');
    const away = await call('/api/ping', kitchen, AWAY);
    assert.equal(away.status, 403);
    const body = await away.json() as { code: string; error: string };
    assert.equal(body.code, 'HOME_ONLY');
    assert.match(body.error, /only on the home Wi-Fi/);
    assert.equal((await call('/api/ping', kitchen, HOME)).status, 200);

    // Signing in: the right password away from home is still refused, and says why.
    const signIn = await login('kitchen', 'kitchen-pass-1', AWAY);
    assert.equal(signIn.status, 403);
    assert.equal((await signIn.json() as { code: string }).code, 'HOME_ONLY');
    assert.equal((await login('kitchen', 'wrong-password', AWAY)).status, 401, 'a wrong password says nothing more');
    assert.equal((await login('kitchen', 'kitchen-pass-1', HOME)).status, 200);
  });

  it('never an admin: they can’t be limited, so no one is locked out', async () => {
    const admin = token(adminId, 'admin', 'admin');
    const r = await call(`/api/users/${adminId}/home-only`, admin, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: true }) });
    assert.equal(r.status, 400);
    assert.equal((await call('/api/ping', admin, AWAY)).status, 200);
    assert.equal((await login('admin', 'admin-pass-1', AWAY)).status, 200);
  });

  it('only admins change it, with true or false', async () => {
    const kitchen = token(memberId, 'kitchen', 'member');
    assert.equal((await call(`/api/users/${memberId}/home-only`, kitchen, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: false }) })).status, 403);
    const admin = token(adminId, 'admin', 'admin');
    assert.equal((await call(`/api/users/${memberId}/home-only`, admin, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: 'yes' }) })).status, 400);
    assert.equal((await call('/api/users/999/home-only', admin, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: true }) })).status, 404);
    assert.equal((await call(`/api/users/${memberId}/home-only`, admin, HOME, { method: 'PATCH', body: JSON.stringify({ homeOnly: false }) })).status, 200);
    assert.equal((await call('/api/ping', kitchen, AWAY)).status, 200);
  });
});
