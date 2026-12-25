import type Database from 'better-sqlite3';
import { getDb } from '../db';

/**
 * Deleted scenes, kept for a while so they can be brought back (2026-12-25): the scene, its devices, its
 * schedules and the wave-sensor gestures that ran it, as they were. Shown on Activity with who deleted it, and
 * offered as Undo on Scenes right after. Not in the JSON backups: it's only a safety net.
 */

export const KEEP_DELETED_DAYS = 30;

type Row = Record<string, unknown>;
interface Snapshot { scene: Row; actions: Row[]; schedules: Row[]; gestures: Row[] }
interface TrashRow { id: number; scene_id: number; name: string; snapshot: string; user_name: string | null; at: string }

export interface DeletedScene {
  id: number;
  sceneId: number;
  name: string;
  icon: string | null;
  /** How many devices and schedules it had. */
  devices: number;
  schedules: number;
  by: string | null;
  at: string;
}

/** Drops what's older than KEEP_DELETED_DAYS. */
function prune(db: Database.Database, now: number): void {
  db.prepare('DELETE FROM deleted_scenes WHERE at < ?').run(new Date(now - KEEP_DELETED_DAYS * 86_400_000).toISOString());
}

/** Deletes the scene, keeping a copy to bring back. Null when there's no such scene. */
export function deleteScene(sceneId: number, by: string | null, now = Date.now()): DeletedScene | null {
  const db = getDb();
  return db.transaction(() => {
    const scene = db.prepare('SELECT * FROM scenes WHERE id = ?').get(sceneId) as Row | undefined;
    if (!scene) return null;
    const snapshot: Snapshot = {
      scene,
      actions: db.prepare('SELECT * FROM scene_actions WHERE scene_id = ? ORDER BY id').all(sceneId) as Row[],
      schedules: db.prepare('SELECT * FROM schedules WHERE scene_id = ? ORDER BY id').all(sceneId) as Row[],
      gestures: db.prepare('SELECT * FROM wave_gestures WHERE scene_id = ?').all(sceneId) as Row[],
    };
    prune(db, now);
    const r = db.prepare('INSERT INTO deleted_scenes (scene_id, name, snapshot, user_name, at) VALUES (?, ?, ?, ?, ?)')
      .run(sceneId, String(scene.name), JSON.stringify(snapshot), by, new Date(now).toISOString());
    db.prepare('DELETE FROM scenes WHERE id = ?').run(sceneId);
    return toDeleted(db.prepare('SELECT * FROM deleted_scenes WHERE id = ?').get(r.lastInsertRowid) as TrashRow);
  })();
}

function toDeleted(r: TrashRow): DeletedScene {
  const s = JSON.parse(r.snapshot) as Snapshot;
  return {
    id: r.id, sceneId: r.scene_id, name: r.name, icon: (s.scene.icon as string | null) ?? null,
    devices: s.actions.length, schedules: s.schedules.length, by: r.user_name, at: r.at,
  };
}

/** Scenes deleted in the last KEEP_DELETED_DAYS, newest first. */
export function deletedScenes(now = Date.now()): DeletedScene[] {
  const db = getDb();
  prune(db, now);
  return (db.prepare('SELECT * FROM deleted_scenes ORDER BY id DESC').all() as TrashRow[]).map(toDeleted);
}

export type RestoreResult =
  | { ok: true; sceneId: number; name: string; /** Devices removed from HomeHub since, so left out. */ missingDevices: number }
  | { ok: false; reason: 'not-found' | 'name-taken'; name?: string };

/**
 * Puts a column-by-column copy of `row` back into `table`, leaving out columns it no longer has. Its id is kept
 * (ids aren't reused, AUTOINCREMENT) unless something has it, when it gets a new one.
 */
function reinsert(db: Database.Database, table: string, row: Row): void {
  const have = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  const idTaken = 'id' in row && !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(row.id as never);
  const cols = Object.keys(row).filter((c) => have.has(c) && !(c === 'id' && idTaken));
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as never));
}

/** Brings a deleted scene back as it was, with the same id, so commands and pages that knew it still do. */
export function restoreScene(deletedId: number): RestoreResult {
  const db = getDb();
  return db.transaction((): RestoreResult => {
    const r = db.prepare('SELECT * FROM deleted_scenes WHERE id = ?').get(deletedId) as TrashRow | undefined;
    if (!r) return { ok: false, reason: 'not-found' };
    const s = JSON.parse(r.snapshot) as Snapshot;
    if (db.prepare('SELECT 1 FROM scenes WHERE name = ? COLLATE NOCASE').get(r.name)) return { ok: false, reason: 'name-taken', name: r.name };
    // Scene ids are never reused (AUTOINCREMENT), so its own is free.
    reinsert(db, 'scenes', s.scene);
    const deviceThere = db.prepare('SELECT 1 FROM devices WHERE id = ?');
    let missingDevices = 0;
    for (const a of s.actions) {
      if (!deviceThere.get(a.device_id)) { missingDevices++; continue; }
      reinsert(db, 'scene_actions', a);
    }
    for (const sc of s.schedules) reinsert(db, 'schedules', sc);
    const sensorThere = db.prepare('SELECT 1 FROM wave_sensors WHERE id = ?');
    const gestureTaken = db.prepare('SELECT 1 FROM wave_gestures WHERE sensor_id = ? AND gesture = ?');
    // A gesture given something else to do since keeps it.
    for (const g of s.gestures) if (sensorThere.get(g.sensor_id) && !gestureTaken.get(g.sensor_id, g.gesture)) reinsert(db, 'wave_gestures', g);
    db.prepare('DELETE FROM deleted_scenes WHERE id = ?').run(deletedId);
    return { ok: true, sceneId: r.scene_id, name: r.name, missingDevices };
  })();
}
