/**
 * Settings → Alexa, Google & Apple Home: the name each device has in the other apps, and what each
 * connected app is called. With sharing off, so matter.js isn't loaded. Temp DB.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

const TMP_DB = path.join(os.tmpdir(), `homehub-matter-bridge-route-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = TMP_DB;

import { getDb } from '../db';
import { matterBridgeRouter } from './matter-bridge';
import { appLabelOf, appName, cleanAppName } from '../matter/bridge/shared';

let server: http.Server;
let base = '';
let lamp = 0;

before(async () => {
  lamp = Number(getDb().prepare("INSERT INTO devices (alias, ip, driver_type, matter_share) VALUES ('Kitchen ceiling lights', '10.1.0.1', 'shelly', 1)").run().lastInsertRowid);
  const app = express();
  app.use(express.json());
  app.use('/api/matter-bridge', matterBridgeRouter);
  await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
  try { getDb().close(); } catch { /* closed */ }
  for (const f of [TMP_DB, `${TMP_DB}-wal`, `${TMP_DB}-shm`]) fs.rmSync(f, { force: true });
});

const put = async (body: unknown) => {
  const r = await fetch(`${base}/api/matter-bridge/devices/${lamp}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() as any };
};
const mine = (view: { devices: { id: number; appName: string | null }[] }) => view.devices.find((d) => d.id === lamp)!;

describe('A device’s name in the other apps', () => {
  it('is its own until one is chosen, and the chosen one is what the apps get', async () => {
    const before = await (await fetch(`${base}/api/matter-bridge`)).json() as any;
    assert.equal(mine(before).appName, null);
    const set = await put({ name: '  Kitchen   lights ' });
    assert.equal(set.status, 200);
    assert.equal(mine(set.body).appName, 'Kitchen lights', 'spaces tidied');
    const row = getDb().prepare('SELECT alias, matter_name FROM devices WHERE id = ?').get(lamp) as { alias: string; matter_name: string | null };
    assert.equal(appLabelOf(row), 'Kitchen lights');
    assert.equal(row.alias, 'Kitchen ceiling lights', 'HomeHub’s own name is unchanged');
  });

  it('goes back to its own when cleared, or set to its own', async () => {
    assert.equal(mine((await put({ name: '' })).body).appName, null);
    await put({ name: 'Kitchen lights' });
    assert.equal(mine((await put({ name: 'Kitchen ceiling lights' })).body).appName, null);
    assert.equal(mine((await put({ name: null })).body).appName, null);
  });

  it('refuses one longer than Matter allows', async () => {
    const r = await put({ name: 'A very long name for a kitchen light here' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /32 characters/);
    assert.throws(() => cleanAppName(5));
    assert.equal(cleanAppName('廚房燈'), '廚房燈');
  });
});

describe('Connected apps', () => {
  it('names Apple’s own second pairing, instead of “another app”', () => {
    assert.equal(appName(0x1349), 'Apple Home');
    assert.equal(appName(0x1384), 'Apple Home (iCloud Keychain)');
    assert.equal(appName(0x6006), 'Google Home');
    assert.equal(appName(0x1217), 'Alexa');
    assert.equal(appName(0xabcd), 'another app');
  });
});
