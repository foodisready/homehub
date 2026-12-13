import crypto from 'crypto';
import os from 'os';
import { getDb } from './index';
import { BackupError } from './backup-error';
import { BackupKey, checkHint, encryptBackup, makeBackupKey } from './backup-crypto';
import { HIDDEN, parseBackup, readFull, snapshot, type BackupFile } from './json-backup';
import { automationsPaused } from '../automation/pause';
import { EmailMessage, emailConfigured, emailRecipients, sendEmail } from '../notifications/providers/email';
import { VERSION_RE } from '../system/updater';
import { logger } from '../logger';

/**
 * Email an encrypted backup, so a copy survives the computer HomeHub runs on.
 *
 * - By hand: the ⋯ menu on any backup in Settings → Backups.
 * - Automatically, when turned on: a fresh backup every week, 2 weeks or month
 *   (as chosen), and after a HomeHub update if none has gone in the last week.
 *   Only when something in it has changed since the last one sent (or that was
 *   3 months ago), so the inbox isn't filled with copies of the same backup.
 *   Not while automations are paused, so a development or backup copy of
 *   HomeHub doesn't send its own.
 *
 * Nothing is ever emailed unencrypted: a backup holds every device login.
 * All these settings belong to this HomeHub only (json-backup's
 * THIS_HOMEHUB_ONLY), so they never travel inside a backup.
 */

const KEY = 'backup_email_key';
/** A reminder for the passphrase, emailed with each backup. Never the passphrase itself. */
const HINT = 'backup_email_hint';
const AUTO = 'backup_email_auto';
/** The last attempt, by hand or automatic. */
const LAST = 'backup_email_last';
/** The last automatic email that went out, for spacing them. */
const SENT = 'backup_email_sent';
/** How often, in days: 7, 14 or 30. */
const EVERY = 'backup_email_every';

const DAY_MS = 24 * 60 * 60 * 1000;
export const EVERY_DAYS = [7, 14, 30] as const;
export type EveryDays = (typeof EVERY_DAYS)[number];
/** After an update, one is sent only if none has gone in this long. */
const UPDATE_GAP_MS = 7 * DAY_MS;
/** Even with nothing changed, one is sent this often, so the inbox's copy and the passphrase stay fresh. */
const UNCHANGED_MS = 90 * DAY_MS;
/** Once a due email is found to have nothing new, look again this much later. */
const UNCHANGED_RECHECK_MS = 24 * 60 * 60 * 1000;
/** After a failed automatic email, wait this long before trying again. */
const RETRY_MS = 6 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 2 * 60 * 1000;

export type EmailReason = 'manual' | 'weekly' | 'update';

export interface LastAttempt {
  at: string;
  ok: boolean;
  reason: EmailReason;
  file: string;
  error?: string;
}
/** `fingerprint`: what the backup held (fingerprint()), to know when nothing has changed. Older ones haven't one. */
interface Sent { at: string; version: string; fingerprint?: string }

export interface BackupEmailStatus {
  /** An email server and at least one recipient are set up. */
  emailReady: boolean;
  recipients: string[];
  passphraseSet: boolean;
  /** The passphrase hint, or '' for none. */
  hint: string;
  auto: boolean;
  /** How often, in days. */
  every: EveryDays;
  /** Automations are paused here, so automatic emails wait. */
  paused: boolean;
  last: LastAttempt | null;
}

// ── Settings ─────────────────────────────────────────────────────────

function get(key: string): string | null {
  return (getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
}
function set(key: string, value: string): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
function getJson<T>(key: string): T | null {
  const v = get(key);
  if (!v) return null;
  try { return JSON.parse(v) as T; } catch { return null; }
}

function storedKey(): BackupKey | null {
  const k = getJson<BackupKey>(KEY);
  return k && typeof k.key === 'string' && typeof k.salt === 'string' ? k : null;
}

export function backupEmailStatus(): BackupEmailStatus {
  return {
    emailReady: emailConfigured(),
    recipients: emailRecipients(),
    passphraseSet: !!storedKey(),
    hint: get(HINT) ?? '',
    auto: get(AUTO) === '1',
    every: everyDays(),
    paused: automationsPaused(),
    last: getJson<LastAttempt>(LAST),
  };
}

/**
 * Choose a new passphrase. Backups already emailed keep the passphrase they
 * were sent with.
 */
export async function setBackupPassphrase(passphrase: string, hint?: string): Promise<void> {
  const tidyHint = checkHint(hint, passphrase);   // before the slow part, so a bad hint fails fast
  set(KEY, JSON.stringify(await makeBackupKey(passphrase)));
  set(HINT, tidyHint);
  logger.info('Backup email passphrase set');
}

function everyDays(): EveryDays {
  const n = Number(get(EVERY));
  return (EVERY_DAYS as readonly number[]).includes(n) ? (n as EveryDays) : 7;
}

export function setEmailEvery(days: number): void {
  if (!(EVERY_DAYS as readonly number[]).includes(days)) throw new BackupError('Choose every 7, 14 or 30 days');
  set(EVERY, String(days));
  logger.info({ days }, 'Backup email frequency changed');
}

export function setAutoEmail(on: boolean): void {
  if (on) {
    if (!storedKey()) throw new BackupError('Choose a backup passphrase first');
    if (!emailConfigured()) throw new BackupError('Set up email first, under Settings → Integrations → Email alerts');
  }
  set(AUTO, on ? '1' : '0');
  logger.info({ on }, 'Automatic backup emails changed');
}

// ── Sending ──────────────────────────────────────────────────────────

/** Replaced in tests, so nothing is really sent. */
let send: (msg: EmailMessage) => Promise<void> = sendEmail;
export function setEmailSenderForTests(fn: (msg: EmailMessage) => Promise<void>): void { send = fn; }

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const EVERY_TEXT: Record<EveryDays, string> = { 7: 'every week', 14: 'every 2 weeks', 30: 'every month' };

function messageFor(createdAt: string, reason: EmailReason, version: string, hint: string): string {
  const when = new Date(createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const why = {
    manual: 'You asked HomeHub to email it.',
    weekly: `HomeHub emails a backup ${EVERY_TEXT[everyDays()]} when something in it has changed.`,
    update: `HomeHub emails a backup after an update when something has changed. This one is from ${version}.`,
  }[reason];
  return [
    `This is an encrypted backup of HomeHub on ${os.hostname()}, made ${when}. ${why}`,
    '',
    "It has your devices, rooms, schedules, scenes, motion rules, users and device logins. It doesn't include energy history, the Wyze and Ring sign-ins or Matter pairings, which you set up again after restoring.",
    '',
    'To restore it, for example on a new computer:',
    '1. Install HomeHub and open it in a browser.',
    '2. Open Settings → Backups and select Upload a backup.',
    `3. Choose the attached file and enter your backup passphrase.${hint ? ` Your hint: "${hint}"` : ''}`,
    '4. Select Restore on it.',
    '',
    "Without the passphrase this file can't be opened, and HomeHub can't recover it. Keep the passphrase somewhere other than HomeHub's computer.",
  ].join('\n');
}

/**
 * Email a backup: a saved one by name, or (without a name) a fresh one made
 * now. Returns where it went.
 */
export async function emailBackup(opts: { name?: string; reason: EmailReason; data?: BackupFile }): Promise<{ file: string; recipients: string[] }> {
  if (!emailConfigured()) throw new BackupError('Set up email first, under Settings → Integrations → Email alerts');
  const key = storedKey();
  if (!key) throw new BackupError('Choose a backup passphrase first, so the email is encrypted', 400, 'PASSPHRASE_NOT_SET');

  let plaintext: string;
  let createdAt: string;
  let base: string;
  let print: string | undefined;
  if (opts.name) {
    plaintext = readFull(opts.name);
    const data = parseBackup(plaintext);
    if (plaintext.includes(JSON.stringify(HIDDEN))) {
      throw new BackupError(`This backup has ${HIDDEN} in place of some passwords, so it couldn't be restored. Email a different one.`);
    }
    createdAt = typeof data.created_at === 'string' ? data.created_at : new Date().toISOString();
    base = opts.name.replace(/\.json$/, '');
  } else {
    const data = opts.data ?? snapshot();
    data.note = opts.reason === 'update' ? 'Emailed after an update' : 'Emailed automatically';
    print = fingerprint(data);
    plaintext = JSON.stringify(data, null, 2) + '\n';
    createdAt = data.created_at;
    base = `homehub-${stamp(new Date(createdAt))}`;
  }

  const version = process.env.HOMEHUB_VERSION ?? 'dev';
  const file = `${base}.encrypted.json`;
  const day = new Date(createdAt).toLocaleDateString('en-US', { dateStyle: 'medium' });
  const attempt: LastAttempt = { at: new Date().toISOString(), ok: false, reason: opts.reason, file };
  try {
    await send({
      subject: `HomeHub backup from ${os.hostname()}, ${day}`,
      text: messageFor(createdAt, opts.reason, version, get(HINT) ?? ''),
      attachments: [{ filename: file, content: encryptBackup(plaintext, key, createdAt, get(HINT) || undefined), contentType: 'application/json' }],
    });
  } catch (err) {
    const error = (err as Error).message || String(err);
    set(LAST, JSON.stringify({ ...attempt, error }));
    logger.warn({ err, reason: opts.reason }, 'Backup email failed');
    throw new BackupError(`Couldn't send the email: ${error}`, 502, 'EMAIL_FAILED');
  }
  set(LAST, JSON.stringify({ ...attempt, ok: true }));
  if (opts.reason !== 'manual') set(SENT, JSON.stringify({ at: attempt.at, version, fingerprint: print } satisfies Sent));
  const recipients = emailRecipients();
  logger.info({ file, reason: opts.reason, recipients: recipients.length }, 'Backup emailed');
  return { file, recipients };
}

// ── Automatic ────────────────────────────────────────────────────────

/**
 * What a backup holds that people chose, as a short hash: not when it was made, nor what changes by itself as HomeHub
 * runs (when something was last seen, timers, a sensor's signal, today's check-in, what was last said, sign-in tokens),
 * so an unchanged home gives the same fingerprint day after day.
 */
const OWN_COLUMN = /^last_|_at$|_until$|_since$|_count$/;
const OWN_COLUMNS = new Set(['override_state', 'timer_label', 'pending_state', 'occupied', 'stale_since', 'firmware_version',
  'quiet_state', 'quiet_spell', 'quiet_ask_id', 'skipped_reason', 'last_seen_where']);
const OWN_SETTING = /(_sent|_last|_at|_state|_seen|_since|_until|_count|_cache|_token|_checked|_alerts?)$/;

export function fingerprint(data: BackupFile): string {
  const tables: Record<string, unknown[]> = {};
  for (const [t, rows] of Object.entries(data.tables)) {
    tables[t] = (rows ?? [])
      .filter((r) => t !== 'settings' || !OWN_SETTING.test(String(r.key)))
      .map((r) => Object.fromEntries(Object.entries(r).filter(([c]) => !OWN_COLUMN.test(c) && !OWN_COLUMNS.has(c))));
  }
  return crypto.createHash('sha256').update(JSON.stringify(tables)).digest('hex').slice(0, 32);
}

export interface AutoState {
  auto: boolean;
  every: EveryDays;
  passphraseSet: boolean;
  emailReady: boolean;
  paused: boolean;
  last: LastAttempt | null;
  sent: Sent | null;
  version: string;
}

/**
 * Why an automatic email is due now, or null when it isn't: the first one; after an update, if none has gone in a
 * week; otherwise when the chosen time has passed. Whether anything has changed is asked after (worthSending).
 */
export function dueReason(now: number, s: AutoState): Exclude<EmailReason, 'manual'> | null {
  if (!s.auto || !s.passphraseSet || !s.emailReady || s.paused) return null;
  if (s.last && !s.last.ok && s.last.reason !== 'manual' && now - Date.parse(s.last.at) < RETRY_MS) return null;
  if (!s.sent) return 'weekly';
  const since = now - Date.parse(s.sent.at);
  if (since >= s.every * DAY_MS) return 'weekly';
  if (VERSION_RE.test(s.version) && s.sent.version !== s.version && since >= UPDATE_GAP_MS) return 'update';
  return null;
}

/** A due email goes only if the backup has changed since the last one sent, or that was 3 months ago. */
export function worthSending(now: number, sent: Sent | null, print: string): boolean {
  return !sent || sent.fingerprint !== print || now - Date.parse(sent.at) >= UNCHANGED_MS;
}

let checking = false;
/** After finding nothing new, the next look; kept in memory, so a restart just looks again. */
let quietUntil = 0;

/** Send an automatic backup email if one is due. Never throws: it runs on a timer. */
export async function checkBackupEmail(now = Date.now()): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    if (now < quietUntil) return;
    const status = backupEmailStatus();
    const sent = getJson<Sent>(SENT);
    const reason = dueReason(now, { ...status, sent, version: process.env.HOMEHUB_VERSION ?? 'dev' });
    if (!reason) return;
    const data = snapshot();
    if (!worthSending(now, sent, fingerprint(data))) {
      quietUntil = now + UNCHANGED_RECHECK_MS;
      logger.info({ reason }, 'Backup email due, but nothing has changed since the last one: not sent');
      return;
    }
    await emailBackup({ reason, data });
  } catch (err) {
    if (!(err instanceof BackupError)) logger.error({ err }, 'Automatic backup email check failed');
  } finally {
    checking = false;
  }
}

/** Tests: forget the day's "nothing new". */
export function resetQuietForTests(): void { quietUntil = 0; }

export function startBackupEmails(): void {
  setTimeout(() => { void checkBackupEmail(); }, FIRST_CHECK_MS).unref();
  setInterval(() => { void checkBackupEmail(); }, CHECK_EVERY_MS).unref();
}
