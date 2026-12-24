import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getDb } from './index';
import { BackupError } from './backup-error';

/**
 * JSON backups of HomeHub's settings: devices, rooms, schedules, scenes,
 * motion rules, users and logins. History (energy readings, flow readings,
 * chat logs) is left out to keep files small enough to read and edit; the
 * daily SQLite backup in the same folder keeps that.
 *
 * Files sit next to the daily SQLite backups, in data/backups.
 */

export const BACKUP_TABLES = [
  'users',
  'devices',
  // A thermostat's comfort and allowed ranges and its heating and cooling system: settings, so kept.
  'thermostats',
  // Its temperature schedule.
  'thermostat_schedule',
  'sensors',
  'scenes',
  'scene_actions',
  'schedules',
  'motion_rules',
  // A motion rule's lights. Older backups don't have it: each rule then gets its first light only.
  'motion_rule_devices',
  'ip_cameras',
  'settings',
  'notification_preferences',
  'push_subscriptions',
  'checkins',
  'reminders',
  'sos_buttons',
  // The dashboard's map: each floor's picture (base64 in the file), and where each room is on it.
  'floor_maps',
  'floor_pins',
  // Where the alarm's doors and windows are on it. Older backups don't have it: none are placed.
  'floor_sensor_pins',
  // Wave sensors and what each gesture does.
  'wave_sensors',
  'wave_gestures',
  // Each gesture's devices. Older backups don't have it: a gesture then has its one device (wave_gestures.device_id).
  'wave_gesture_devices',
  // The shopping list, and the trips that record what was spent and bought.
  'shopping_items',
  // What's bought, whatever it's called, and every name it goes by (family/products.ts).
  'shopping_products',
  'shopping_product_names',
  'shopping_trips',
  'shopping_trip_items',
  // Dishes the family made, so the ones they like come first (family/dinner.ts).
  'dinner_made',
  // The household's own recipes (family/recipes/own.ts).
  'household_recipes',
  // Tai chi times: who a speaker asks, when, and which routine (family/movement/times.ts).
  'movement_times',
  // The bathroom scale (body/): the Bluetooth relays it's read through, who steps on it, and every weigh-in,
  // which is the family's own record and small (a few a day).
  'ble_relays',
  'body_people',
  'weigh_ins',
  // Each person's well-being goal, its history, and what their targets are worked out from (body/wellbeing.ts).
  'wellbeing_profiles',
  'wellbeing_goals',
  'wellbeing_answers',
] as const;
type TableName = typeof BACKUP_TABLES[number];

/** Columns holding JSON text, written into the backup as objects so they're easy to edit. */
const JSON_COLUMNS: Partial<Record<TableName, string[]>> = {
  devices: ['driver_config'],
  sensors: ['config'],
  household_recipes: ['names', 'card'],
  wellbeing_profiles: ['overrides'],
  wellbeing_answers: ['answer'],
};

/** Columns holding a picture or other bytes: base64 text in the file. */
const BLOB_COLUMNS: Partial<Record<TableName, string[]>> = {
  floor_maps: ['image'],
};

/** Shown in place of passwords and keys when a backup is viewed. */
export const HIDDEN = '<hidden>';

// Not every `_key`: shopping_product_names.name_key is a primary key, which putting hidden values back needs.
const SECRET_FIELD = /pass|secret|hash|token|^key$|localkey|^(device|api)_key$|^lock_pin$|^auth$|p256dh/i;
/** Not secret, but too long to read or edit: hidden in View / Edit the same way, and put back on save. */
const LONG_FIELD = /^image$/;
/** `settings` rows are key/value, so the row's key says whether its value is secret. */
const SECRET_SETTING = /pass|secret|auth|token|key/i;

const FORMAT = 'homehub-backup';
const VERSION = 1;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

type Row = Record<string, unknown>;
export interface BackupFile {
  format: string;
  version: number;
  created_at: string;
  note?: string;
  tables: Partial<Record<TableName, Row[]>>;
}
export interface BackupEntry {
  name: string;
  createdAt: string;
  note: string | null;
  size: number;
  counts: Record<string, number>;
}

export { BackupError };

function backupDir(): string {
  const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'db.sqlite');
  return path.join(path.dirname(dbPath), 'backups');
}

function filePath(name: string): string {
  if (!NAME_RE.test(name)) throw new BackupError('Invalid backup name');
  return path.join(backupDir(), name);
}

const pkOf = (table: string) => (table === 'settings' ? 'key' : table === 'thermostats' ? 'device_id' : table === 'floor_pins' || table === 'floor_sensor_pins' ? 'floor_id' : (table === 'wave_gestures' || table === 'wave_gesture_devices') ? 'sensor_id' : table === 'shopping_product_names' ? 'name_key' : table === 'wellbeing_profiles' ? 'person_id' : 'id');
/** The order rows are written in; a floor's pins, a wave sensor's gestures and a product's names have no id of their own. */
const orderOf = (table: string) => (table === 'floor_pins' ? 'floor_id, room' : table === 'floor_sensor_pins' ? 'floor_id, sensor_id' : table === 'wave_gestures' ? 'sensor_id, gesture' : table === 'wave_gesture_devices' ? 'sensor_id, gesture, device_id' : pkOf(table));

function columns(db: Database.Database, table: string): Set<string> {
  return new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
}

// ── Create ────────────────────────────────────────────────────────

export function snapshot(note?: string): BackupFile {
  const db = getDb();
  const tables: BackupFile['tables'] = {};
  for (const t of BACKUP_TABLES) {
    let rows = db.prepare(`SELECT * FROM ${t} ORDER BY ${orderOf(t)}`).all() as Row[];
    if (t === 'settings') rows = rows.filter((r) => !THIS_HOMEHUB_ONLY.includes(r.key as string));
    for (const row of rows) {
      for (const col of BLOB_COLUMNS[t] ?? []) {
        if (Buffer.isBuffer(row[col])) row[col] = (row[col] as Buffer).toString('base64');
      }
      for (const col of JSON_COLUMNS[t] ?? []) {
        if (typeof row[col] === 'string') {
          try { row[col] = JSON.parse(row[col] as string); } catch { /* keep text */ }
        }
      }
    }
    tables[t] = rows;
  }
  return {
    format: FORMAT,
    version: VERSION,
    created_at: new Date().toISOString(),
    ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}),
    tables,
  };
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function createBackup(note?: string, prefix = 'homehub'): BackupEntry {
  const data = snapshot(note);
  fs.mkdirSync(backupDir(), { recursive: true });
  let name = `${prefix}-${stamp()}.json`;
  for (let i = 2; fs.existsSync(path.join(backupDir(), name)); i++) name = `${prefix}-${stamp()}-${i}.json`;
  writeFileAtomic(path.join(backupDir(), name), data);
  return entryFor(name);
}

function writeFileAtomic(dest: string, data: BackupFile): void {
  const tmp = `${dest}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, dest);
}

// ── List / read ───────────────────────────────────────────────────

function entryFor(name: string): BackupEntry {
  const file = filePath(name);
  const stat = fs.statSync(file);
  let note: string | null = null;
  let createdAt = stat.mtime.toISOString();
  const counts: Record<string, number> = {};
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as BackupFile;
    note = typeof data.note === 'string' ? data.note : null;
    if (typeof data.created_at === 'string') createdAt = data.created_at;
    for (const [t, rows] of Object.entries(data.tables ?? {})) {
      if (Array.isArray(rows)) counts[t] = rows.length;
    }
  } catch { /* a file edited by hand outside HomeHub can still be listed */ }
  return { name, createdAt, note, size: stat.size, counts };
}

export function listBackups(): BackupEntry[] {
  if (!fs.existsSync(backupDir())) return [];
  return fs.readdirSync(backupDir())
    .filter((f) => NAME_RE.test(f))
    .map(entryFor)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function readBackup(name: string): BackupFile {
  const file = filePath(name);
  if (!fs.existsSync(file)) throw new BackupError('Backup not found', 404);
  return parseBackup(fs.readFileSync(file, 'utf8'));
}

/** The backup as text to show, with passwords and keys replaced by HIDDEN. */
export function readMasked(name: string): string {
  return JSON.stringify(mask(readBackup(name)), null, 2);
}

/**
 * The saved file exactly as it is, passwords and keys included, for moving to
 * another HomeHub. Admin only, like every backup route.
 */
export function readFull(name: string): string {
  const file = filePath(name);
  if (!fs.existsSync(file)) throw new BackupError('Backup not found', 404);
  return fs.readFileSync(file, 'utf8');
}

/**
 * Save a backup file brought from another HomeHub (or this one) into the
 * backups folder, after checking it would restore cleanly. Nothing changes
 * until it is restored.
 */
export function importBackup(text: string): BackupEntry {
  const data = parseBackup(text);
  if (JSON.stringify(data).includes(JSON.stringify(HIDDEN))) {
    throw new BackupError(
      `This file has ${HIDDEN} in place of passwords and keys, so it can't be restored. ` +
      'Use Download on the other HomeHub, not text copied from View / Edit.',
    );
  }
  applyBackup(data, { dryRun: true });
  fs.mkdirSync(backupDir(), { recursive: true });
  let name = `uploaded-${stamp()}.json`;
  for (let i = 2; fs.existsSync(path.join(backupDir(), name)); i++) name = `uploaded-${stamp()}-${i}.json`;
  writeFileAtomic(path.join(backupDir(), name), data);
  return entryFor(name);
}

export function deleteBackup(name: string): void {
  const file = filePath(name);
  if (!fs.existsSync(file)) throw new BackupError('Backup not found', 404);
  fs.unlinkSync(file);
}

// ── Hiding secrets ────────────────────────────────────────────────

function maskValue(value: unknown, key: string): unknown {
  if (typeof value === 'string' && value !== '' && (SECRET_FIELD.test(key) || LONG_FIELD.test(key))) return HIDDEN;
  if (Array.isArray(value)) return value.map((v) => maskValue(v, ''));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskValue(v, k)]));
  }
  return value;
}

function mask(data: BackupFile): BackupFile {
  const tables: BackupFile['tables'] = {};
  for (const [t, rows] of Object.entries(data.tables) as [TableName, Row[]][]) {
    tables[t] = rows.map((row) => {
      if (t === 'settings') {
        const secret = typeof row.key === 'string' && SECRET_SETTING.test(row.key) && row.value !== '';
        return secret ? { ...row, value: HIDDEN } : row;
      }
      return maskValue(row, '') as Row;
    });
  }
  return { ...data, tables };
}

/** Put back each HIDDEN value from the saved file, matching rows by id. */
function unmask(edited: BackupFile, original: BackupFile): BackupFile {
  const fill = (value: unknown, orig: unknown, where: string): unknown => {
    if (value === HIDDEN) {
      if (orig === undefined || orig === HIDDEN) {
        throw new BackupError(`${where} is ${HIDDEN}, but the saved backup has no value for it. Enter the real value or remove the field.`);
      }
      return orig;
    }
    if (Array.isArray(value)) {
      return value.map((v, i) => fill(v, Array.isArray(orig) ? orig[i] : undefined, `${where}[${i}]`));
    }
    if (value && typeof value === 'object') {
      const o = orig && typeof orig === 'object' ? (orig as Row) : {};
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, o[k], `${where}.${k}`)]));
    }
    return value;
  };

  const tables: BackupFile['tables'] = {};
  for (const [t, rows] of Object.entries(edited.tables) as [TableName, Row[]][]) {
    const pk = pkOf(t);
    const before = new Map((original.tables[t] ?? []).map((r) => [r[pk], r]));
    tables[t] = rows.map((row) => fill(row, before.get(row[pk]), `${t} ${pk} ${String(row[pk])}`) as Row);
  }
  return { ...edited, tables };
}

// ── Validate / save edits ─────────────────────────────────────────

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new BackupError(`Not valid JSON: ${(err as Error).message}`);
  }
  const d = data as BackupFile;
  if (!d || typeof d !== 'object' || d.format !== FORMAT) {
    throw new BackupError(`Not a HomeHub backup (expected "format": "${FORMAT}")`);
  }
  if (typeof d.version !== 'number' || d.version > VERSION) {
    throw new BackupError('This backup is from a newer version of HomeHub');
  }
  if (!d.tables || typeof d.tables !== 'object' || Array.isArray(d.tables)) {
    throw new BackupError('"tables" must be an object');
  }
  for (const [t, rows] of Object.entries(d.tables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(t)) {
      throw new BackupError(`Unknown table "${t}". Allowed: ${BACKUP_TABLES.join(', ')}`);
    }
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) {
      throw new BackupError(`"${t}" must be a list of objects`);
    }
  }
  return d;
}

/**
 * Save an edited backup. HIDDEN values are filled back in from the saved file,
 * and the result is test-restored and rolled back, so a bad edit is caught now
 * rather than at restore time.
 */
export function saveEdited(name: string, text: string): BackupEntry {
  const original = readBackup(name);
  const data = unmask(parseBackup(text), original);
  applyBackup(data, { dryRun: true });
  writeFileAtomic(filePath(name), data);
  return entryFor(name);
}

// ── Restore ───────────────────────────────────────────────────────

export interface RestoreResult {
  counts: Record<string, number>;
  /** History rows removed because their device, sensor or user is gone. */
  removed: number;
  /** Accounts the backup brought in, and backup accounts already here (kept as they are). */
  accounts: { added: string[]; kept: string[] };
}

/** Tables whose rows belong to one account: they follow that account in or stay out. */
const PER_USER_TABLES = new Set<string>(['push_subscriptions', 'notification_preferences']);

/**
 * Settings that describe this HomeHub, not the home: never backed up, and a
 * restore leaves them as they are. The backup email key in particular must
 * never travel inside a backup, encrypted or not.
 */
export const THIS_HOMEHUB_ONLY = [
  'automations_paused', 'server_role', 'server_active_since',
  // Whether this home is in Away mode now: a restored backup mustn't turn it on or off.
  'away_state', 'away_restore', 'away_family_until',
  'backup_email_key', 'backup_email_hint', 'backup_email_auto', 'backup_email_last', 'backup_email_sent', 'backup_email_every',
  // Ring replaces its sign-in token as it's used, so two HomeHubs sharing one would sign each other out.
  'ring_token',
  // Alarm.com's trusted-device token: made for this HomeHub when its code was entered.
  'alarmcom_trust',
  // Which low batteries this HomeHub has told people about (devices/batteries.ts): a backup tells nobody.
  'battery_alerts',
  // Which garage doors this HomeHub has told people were left open (home/openings.ts).
  'garage_alert_state',
  // Pairing between an active HomeHub and its backup (backup-sync.ts): each side's own.
  'backup_sync_serve', 'backup_sync_follow',
  // What this HomeHub spent on Claude this month.
  'ai_usage',
  // Sharing with Alexa, Google & Apple Home: its pairing passcode and identity are this HomeHub's own.
  'matter_bridge',
  // When a password was last reset on this HomeHub computer (auth/password-reset.ts).
  'password_reset_at',
];

/** Settings this HomeHub keeps when it already has them: the backup fills them in only if unset. */
const LOCAL_SETTINGS = [['home_latitude', 'home_longitude'], ['home_timezone']];

function insertRow(
  db: Database.Database, t: TableName, row: Row, i: number,
  opts: { omit?: string[]; set?: Row; orIgnore?: boolean } = {},
): Database.RunResult {
  const cols = columns(db, t);
  const jsonCols = new Set(JSON_COLUMNS[t] ?? []);
  const blobCols = new Set(BLOB_COLUMNS[t] ?? []);
  const merged: Row = { ...row, ...opts.set };
  const keys = Object.keys(merged).filter((k) => cols.has(k) && !opts.omit?.includes(k));
  if (keys.length === 0) throw new BackupError(`${t} row ${i + 1} has no known fields`);
  const values = keys.map((k) => {
    const v = merged[k];
    if (v === HIDDEN) throw new BackupError(`${t} row ${i + 1}: ${k} is still ${HIDDEN}`);
    if (jsonCols.has(k) && v !== null && typeof v === 'object') return JSON.stringify(v);
    if (blobCols.has(k)) {
      const bytes = typeof v === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(v) ? Buffer.from(v, 'base64') : null;
      if (!bytes?.length) throw new BackupError(`${t} row ${i + 1}: ${k} must be the picture as base64 text`);
      return bytes;
    }
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v !== null && typeof v === 'object') {
      throw new BackupError(`${t} row ${i + 1}: ${k} must be text, a number or null`);
    }
    return v;
  });
  try {
    return db.prepare(
      `INSERT ${opts.orIgnore ? 'OR IGNORE ' : ''}INTO ${t} (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    ).run(...values);
  } catch (err) {
    throw new BackupError(`${t} row ${i + 1}: ${(err as Error).message}`);
  }
}

/**
 * Restore the backup's devices, rooms, schedules and settings, keeping this
 * HomeHub's accounts. Runs in one transaction; tables left out of the file
 * are untouched.
 *
 * - Most tables are replaced with the backup's rows.
 * - Accounts are merged: every account here stays as it is, password
 *   included, so whoever restores can still sign in. A backup account whose
 *   name isn't here is added with its password; one whose name is here is
 *   skipped. Push subscriptions and notification choices come along only for
 *   added accounts.
 * - The home's location and time zone stay if this HomeHub has them set.
 *
 * Foreign keys are off during the swap so deleting devices doesn't cascade
 * into the history tables. Afterwards, settings rows that point at something
 * missing fail the restore; history rows that do are removed.
 */
export function applyBackup(data: BackupFile, opts: { dryRun?: boolean } = {}): RestoreResult {
  const db = getDb();
  const tables = BACKUP_TABLES.filter((t) => data.tables[t]);
  const result: RestoreResult = { counts: {}, removed: 0, accounts: { added: [], kept: [] } };
  const ROLLBACK = Symbol('rollback');
  /** Backup user id → id of an account added from the backup. */
  const addedIds = new Map<unknown, number>();

  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      // From a backup made before rules had several lights: the lights here belong to today's rules,
      // which the restore replaces, so they'd be added to whichever restored rule has the same id.
      if (tables.includes('motion_rules') && !tables.includes('motion_rule_devices')) {
        db.prepare('DELETE FROM motion_rule_devices').run();
      }
      for (const t of tables) {
        const rows = data.tables[t]!;

        if (t === 'users') {
          const here = new Set((db.prepare('SELECT name FROM users').all() as { name: string }[]).map((u) => u.name));
          rows.forEach((row, i) => {
            if (typeof row.name !== 'string' || !row.name.trim()) throw new BackupError(`users row ${i + 1} has no name`);
            if (here.has(row.name)) {
              // Kept as it is here, but what the family calls them comes across (to the backup HomeHub too).
              if (typeof row.nicknames === 'string' || row.nicknames === null) db.prepare('UPDATE users SET nicknames = ? WHERE name = ?').run(row.nicknames ?? null, row.name);
              // Their own scenes too (scenes keep their ids in a restore); one that's gone is ignored when asked.
              if (typeof row.personal_scenes === 'string' || row.personal_scenes === null) db.prepare('UPDATE users SET personal_scenes = ? WHERE name = ?').run(row.personal_scenes ?? null, row.name);
              // And the language of their Shopping page (one the screens aren't in is left as it is here).
              if (row.ui_lang === null || ['yue', 'zh', 'vi'].includes(row.ui_lang as string)) db.prepare('UPDATE users SET ui_lang = ? WHERE name = ?').run(row.ui_lang ?? null, row.name);
              result.accounts.kept.push(row.name);
              return;
            }
            const { lastInsertRowid } = insertRow(db, t, row, i, { omit: ['id'] });
            addedIds.set(row.id, Number(lastInsertRowid));
            here.add(row.name);
            result.accounts.added.push(row.name);
          });
          result.counts[t] = result.accounts.added.length;
          continue;
        }

        if (PER_USER_TABLES.has(t)) {
          let n = 0;
          rows.forEach((row, i) => {
            const userId = addedIds.get(row.user_id);
            if (userId === undefined) return;
            n += insertRow(db, t, row, i, { omit: ['id'], set: { user_id: userId }, orIgnore: true }).changes;
          });
          result.counts[t] = n;
          continue;
        }

        if (t === 'settings') {
          const isSetHere = (k: string) =>
            !!(db.prepare("SELECT 1 FROM settings WHERE key = ? AND value <> ''").get(k));
          const keep = [...LOCAL_SETTINGS.filter((group) => isSetHere(group[0])).flat(), ...THIS_HOMEHUB_ONLY];
          db.prepare(`DELETE FROM settings WHERE key NOT IN (${keep.map(() => '?').join(', ') || "''"})`).run(...keep);
          let n = 0;
          rows.forEach((row, i) => {
            if (keep.includes(row.key as string)) return;
            insertRow(db, t, row, i);
            n++;
          });
          result.counts[t] = n;
          continue;
        }

        if (t === 'body_people') {
          // Linked to an account by its name: an account kept here has this HomeHub's id, not the backup's.
          const nameOf = new Map((data.tables.users ?? []).map((u) => [u.id, u.name]));
          const idHere = (name: unknown) =>
            (db.prepare('SELECT id FROM users WHERE name = ?').get(name) as { id: number } | undefined)?.id ?? null;
          db.prepare(`DELETE FROM ${t}`).run();
          rows.forEach((row, i) => insertRow(db, t, row, i, { set: { user_id: row.user_id == null ? null : idHere(nameOf.get(row.user_id)) } }));
          result.counts[t] = rows.length;
          continue;
        }

        db.prepare(`DELETE FROM ${t}`).run();
        rows.forEach((row, i) => insertRow(db, t, row, i));
        result.counts[t] = rows.length;
      }

      result.removed = fixReferences(db, new Set(tables));
      if (opts.dryRun) throw ROLLBACK;
    })();
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  } finally {
    db.pragma('foreign_keys = ON');
  }
  return result;
}

interface FkViolation { table: string; rowid: number; parent: string; fkid: number }
interface FkInfo { id: number; from: string; on_delete: string }

function fixReferences(db: Database.Database, restored: Set<string>): number {
  let removed = 0;
  // Removing a flow event can orphan its acknowledgements, so repeat.
  for (let pass = 0; pass < 5; pass++) {
    const violations = db.prepare('PRAGMA foreign_key_check').all() as FkViolation[];
    if (violations.length === 0) return removed;

    const bad = violations.find((v) => restored.has(v.table));
    if (bad) {
      const fk = (db.prepare(`PRAGMA foreign_key_list(${bad.table})`).all() as FkInfo[]).find((f) => f.id === bad.fkid);
      const row = db.prepare(`SELECT * FROM ${bad.table} WHERE rowid = ?`).get(bad.rowid) as Row | undefined;
      const id = row?.[pkOf(bad.table)];
      throw new BackupError(
        `${bad.table} ${pkOf(bad.table)} ${String(id)} refers to ${bad.parent} ${String(row?.[fk?.from ?? ''])}, which isn't in the backup`,
      );
    }

    for (const v of violations) {
      const fk = (db.prepare(`PRAGMA foreign_key_list(${v.table})`).all() as FkInfo[]).find((f) => f.id === v.fkid);
      if (fk?.on_delete === 'SET NULL') {
        db.prepare(`UPDATE ${v.table} SET "${fk.from}" = NULL WHERE rowid = ?`).run(v.rowid);
      } else {
        removed += db.prepare(`DELETE FROM ${v.table} WHERE rowid = ?`).run(v.rowid).changes;
      }
    }
  }
  throw new BackupError('Could not tidy up references after restoring');
}

/** Restore a saved backup, saving the current state first so it can be undone. */
export function restoreBackup(name: string): RestoreResult & { safetyBackup: string } {
  const data = readBackup(name);
  applyBackup(data, { dryRun: true });   // fail before writing anything
  const safety = createBackup(`Automatic, before restoring ${name}`, 'before-restore');
  const result = applyBackup(data);
  return { ...result, safetyBackup: safety.name };
}
