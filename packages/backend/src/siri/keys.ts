/**
 * Siri keys: what lets a Siri Shortcut on someone's iPhone or iPad talk to HomeHub, since a Shortcut can't
 * sign in the way the app does. Each belongs to one person and acts as them in Chat, with a member's
 * reach: it can switch things and ask, but not change HomeHub's setup. Shown once when made; only a
 * SHA-256 hash is kept, with the last four letters to tell keys apart. Removing one stops it at once.
 */
import crypto from 'node:crypto';
import { getDb } from '../db';

export const KEY_PREFIX = 'hhs_';
const MAX_KEYS = 20;

export interface SiriKey { id: number; name: string; hint: string; createdAt: string; lastUsedAt: string | null; owner?: string }
export interface KeyOwner { keyId: number; userId: number; userName: string }

export class SiriKeyError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const hash = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

/** A new key for `userId`, named for the device it's for. The key itself is only ever returned here. */
export function createKey(userId: number, name: unknown): { key: string; saved: SiriKey } {
  const label = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
  if (!label) throw new SiriKeyError('Name the device, such as “Jeff’s iPhone”.');
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM voice_keys WHERE user_id = ?').get(userId) as { n: number }).n;
  if (count >= MAX_KEYS) throw new SiriKeyError(`You have ${MAX_KEYS} Siri keys already. Remove one first.`);
  const key = KEY_PREFIX + crypto.randomBytes(24).toString('base64url');
  const id = Number(db.prepare('INSERT INTO voice_keys (user_id, name, key_hash, hint) VALUES (?, ?, ?, ?)')
    .run(userId, label, hash(key), key.slice(-4)).lastInsertRowid);
  return { key, saved: listKeys(userId, false).find((k) => k.id === id)! };
}

/** This person's keys; for an admin, everyone's, with whose each is. */
export function listKeys(userId: number, admin: boolean): SiriKey[] {
  const rows = getDb().prepare(`
    SELECT k.id, k.name, k.hint, k.created_at, k.last_used_at, u.name AS owner
      FROM voice_keys k JOIN users u ON u.id = k.user_id
     ${admin ? '' : 'WHERE k.user_id = ?'} ORDER BY k.created_at DESC, k.id DESC`)
    .all(...(admin ? [] : [userId])) as { id: number; name: string; hint: string; created_at: string; last_used_at: string | null; owner: string }[];
  return rows.map((r) => ({ id: r.id, name: r.name, hint: r.hint, createdAt: r.created_at, lastUsedAt: r.last_used_at, ...(admin ? { owner: r.owner } : {}) }));
}

/** Removes a key: one's own, or anyone's for an admin (a lost phone). */
export function removeKey(id: number, userId: number, admin: boolean): void {
  const r = admin
    ? getDb().prepare('DELETE FROM voice_keys WHERE id = ?').run(id)
    : getDb().prepare('DELETE FROM voice_keys WHERE id = ? AND user_id = ?').run(id, userId);
  if (!r.changes) throw new SiriKeyError('No such Siri key.', 404);
}

/** Whose key this is, or null. Notes when it was last used, at most once a minute. */
export function keyOwner(key: string): KeyOwner | null {
  if (!key.startsWith(KEY_PREFIX) || key.length > 100) return null;
  const db = getDb();
  const row = db.prepare('SELECT k.id, k.user_id, u.name FROM voice_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ?')
    .get(hash(key)) as { id: number; user_id: number; name: string } | undefined;
  if (!row) return null;
  db.prepare("UPDATE voice_keys SET last_used_at = datetime('now') WHERE id = ? AND (last_used_at IS NULL OR last_used_at < datetime('now', '-1 minute'))").run(row.id);
  return { keyId: row.id, userId: row.user_id, userName: row.name };
}
