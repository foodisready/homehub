/**
 * A person's own version of a house scene, against a temp DB. Modules load in before(), after
 * DB_PATH is set, so the real database is never touched.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-personal-scenes-'));

describe('personal scenes', () => {
  let db: Database.Database;
  let personal: typeof import('./personal-scenes');
  let commands: typeof import('./commands');
  let activity: typeof import('../activity/activity');
  let house = 0, brendens = 0, other = 0, brenden = 0, ethan = 0;
  const switched: string[] = [];

  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    personal = await import('./personal-scenes');
    commands = await import('./commands');
    activity = await import('../activity/activity');
    // The lamps note who was switched, instead of reaching for real ones.
    const kasa = (await import('../drivers/registry')).getDriver('kasa');
    kasa.setPower = async (ip: string) => { switched.push(ip); };
    kasa.getPower = async () => false;
    const lamp = (alias: string, ip: string) => Number(db.prepare("INSERT INTO devices (alias, ip, driver_type) VALUES (?, ?, 'kasa')").run(alias, ip).lastInsertRowid);
    const bedroom = lamp('Bedroom lamp', '127.0.0.21');
    const desk = lamp('Desk lamp', '127.0.0.22');
    const scene = (name: string, device: number) => {
      const id = Number(db.prepare('INSERT INTO scenes (name) VALUES (?)').run(name).lastInsertRowid);
      db.prepare('INSERT INTO scene_actions (scene_id, device_id, state) VALUES (?, ?, 0)').run(id, device);
      return id;
    };
    house = scene('Good night', bedroom);
    brendens = scene('Brenden good night', desk);
    other = scene('Movie time', desk);
    const user = (name: string) => Number(db.prepare("INSERT INTO users (name, password_hash, role) VALUES (?, 'x', 'member')").run(name).lastInsertRowid);
    brenden = user('brenden');
    ethan = user('ethan');
  });

  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('runs the person’s own scene when HomeHub knows who asked, and the house scene otherwise', async () => {
    personal.setPersonalScenes(brenden, [{ sceneId: house, runSceneId: brendens }]);
    const said = async (userId: number | null, text = 'good night') => {
      switched.length = 0;
      return (await activity.withActivity({ source: 'voice', userId }, () => commands.runPowerCommand(text)))!.response;
    };
    assert.match(await said(brenden), /Brenden good night/);
    assert.deepEqual(switched, ['127.0.0.22'], 'his desk lamp only');
    assert.doesNotMatch(await said(ethan), /Brenden/, 'someone without one gets the house scene');
    assert.deepEqual(switched, ['127.0.0.21']);
    assert.doesNotMatch(await said(null), /Brenden/, 'the voice speaker, which can’t tell who spoke');
    assert.deepEqual(switched, ['127.0.0.21']);
    // Asking for one's own scene by name runs it; it isn't swapped again.
    assert.match(await said(brenden, 'brenden good night'), /Brenden good night/);
    assert.deepEqual(switched, ['127.0.0.22']);
  });

  it('finds a scene by a Cantonese, Mandarin or Vietnamese name, simplified or traditional, with or without accents', async () => {
    const find = (await import('./find-device')).findScene;
    db.prepare('UPDATE scenes SET nicknames = ? WHERE id = ?').run(JSON.stringify(['廚房早晨', 'Chúc ngủ ngon']), brendens);
    for (const said of ['廚房早晨', '厨房早晨。', '厨房 早晨', 'Chúc ngủ ngon', 'chuc ngu ngon!']) assert.equal(find(said)?.name, 'Brenden good night', said);
    for (const said of ['早晨', '廚房', '開廚房燈', '']) assert.equal(find(said), null, said);
    assert.equal(find('good night')?.name, 'Good night', 'English as before');
    switched.length = 0;
    const r = await activity.withActivity({ source: 'voice' }, () => commands.runPowerCommand('厨房早晨。'));
    assert.match(r!.response, /Brenden good night/);
    assert.deepEqual(switched, ['127.0.0.22']);
    db.prepare('UPDATE scenes SET nicknames = NULL WHERE id = ?').run(brendens);
  });

  it('checks what’s saved, and forgets a swap to a scene that’s gone', () => {
    assert.throws(() => personal.setPersonalScenes(ethan, [{ sceneId: house, runSceneId: house }]), /different scene/);
    assert.throws(() => personal.setPersonalScenes(ethan, [{ sceneId: house, runSceneId: 999 }]), /from the list/);
    assert.throws(() => personal.setPersonalScenes(ethan, [{ sceneId: house, runSceneId: other }, { sceneId: house, runSceneId: brendens }]), /once/);
    assert.throws(() => personal.setPersonalScenes(ethan, 'nope'), /list/);
    assert.deepEqual(personal.setPersonalScenes(ethan, [{ sceneId: house, runSceneId: other }]), [{ sceneId: house, runSceneId: other }]);
    assert.equal(personal.personalSceneFor(ethan, house)?.name, 'Movie time');
    db.prepare('DELETE FROM scenes WHERE id = ?').run(other);
    assert.equal(personal.personalSceneFor(ethan, house), null);
    assert.deepEqual(personal.setPersonalScenes(ethan, []), []);
    assert.equal((db.prepare('SELECT personal_scenes FROM users WHERE id = ?').get(ethan) as { personal_scenes: string | null }).personal_scenes, null);
  });
});
