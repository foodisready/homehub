/**
 * PUT /api/users/:id/ui-lang: the language of a person's Shopping page and Shop mode. Modules load in before(),
 * after DB_PATH is set (its own file: the database can't be reopened in one process).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

describe('the language of a person’s Shopping page', () => {
  const TMP2 = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-users-lang-'));
  let server2: http.Server;
  let base2 = '';
  let close2: () => void = () => {};
  let svc: typeof import('../auth/auth.service');
  let adminId2 = 0;
  let memberId2 = 0;
  let otherId2 = 0;
  let as: { sub: number; name: string; role: 'admin' | 'member' } = { sub: 0, name: '', role: 'admin' };
  const put = (id: number, body: unknown) =>
    fetch(`${base2}/api/users/${id}/ui-lang`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  before(async () => {
    process.env.DB_PATH = path.join(TMP2, 'db.sqlite');
    const db = await import('../db');
    svc = await import('../auth/auth.service');
    const { usersRouter } = await import('./users');
    close2 = () => db.getDb().close();
    adminId2 = (await svc.createUser('admin2', 'admin-pass-1', 'admin')).id;
    memberId2 = (await svc.createUser('grandma', 'grandma-pass', 'member')).id;
    otherId2 = (await svc.createUser('cousin', 'cousin-pass1', 'member')).id;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = as as typeof req.user; next(); });
    app.use('/api/users', usersRouter);
    await new Promise<void>((resolve) => { server2 = app.listen(0, '127.0.0.1', () => resolve()); });
    base2 = `http://127.0.0.1:${(server2.address() as { port: number }).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server2.close(() => resolve()));
    close2();
    fs.rmSync(TMP2, { recursive: true, force: true });
  });

  it('is English until chosen, and sign-in sends it', () => {
    const u = svc.findUserById(memberId2)!;
    assert.deepEqual(svc.signedInUser(u), { id: memberId2, name: 'grandma', role: 'member', uiLang: 'en' });
  });

  it('lets a person choose their own, and sign-in then sends it', async () => {
    as = { sub: memberId2, name: 'grandma', role: 'member' };
    const res = await put(memberId2, { lang: 'yue' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: memberId2, uiLang: 'yue' });
    assert.equal(svc.signedInUser(svc.findUserById(memberId2)!).uiLang, 'yue');
    assert.equal(svc.listUsers().find((u) => u.id === memberId2)?.ui_lang, 'yue');
  });

  it('keeps someone else’s to an admin', async () => {
    as = { sub: memberId2, name: 'grandma', role: 'member' };
    assert.equal((await put(otherId2, { lang: 'vi' })).status, 403);
    as = { sub: adminId2, name: 'admin2', role: 'admin' };
    assert.equal((await put(otherId2, { lang: 'vi' })).status, 200);
    assert.equal(svc.signedInUser(svc.findUserById(otherId2)!).uiLang, 'vi');
  });

  it('refuses a language the screens aren’t in, and goes back to English', async () => {
    as = { sub: adminId2, name: 'admin2', role: 'admin' };
    assert.equal((await put(memberId2, { lang: 'fr' })).status, 400);
    assert.equal((await put(memberId2, {})).status, 400);
    assert.equal((await put(memberId2, { lang: 'en' })).status, 200);
    assert.equal(svc.findUserById(memberId2)!.ui_lang, null);
  });
});
