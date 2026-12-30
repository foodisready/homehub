/**
 * A PIN for a shared screen: a wall tablet signed in as "Kitchen tablet" locks, by hand or after a
 * few idle minutes, and opens again with a short PIN instead of the account's password.
 *
 * The PIN belongs to the login, kept here hashed like a password (bcrypt), never in the browser.
 * Wrong guesses are slowed: after 5, a minute's wait, doubling with each further miss up to 15
 * minutes, until a right one. A wrong password given instead of the PIN (to change or remove a
 * forgotten one) is slowed the same way, on its own count, so it's no way round the wait, and a right
 * PIN doesn't clear wrong passwords (nor a right password wrong PINs). Each try is counted before it's
 * checked, so tries sent together can't all slip past the wait. Counts are kept in memory, so a
 * restart clears them.
 *
 * A wrong PIN is a 403, not a 401: the app reads a 401 as a lapsed sign-in and would sign the screen out.
 *
 * Forgetting it: sign out from the lock screen, sign in again with the password, and remove or
 * change the PIN with the password instead of the old PIN.
 */
import bcrypt from 'bcrypt';
import { getDb } from '../db';
import { findUserById } from './auth.service';

const ROUNDS = 10;
const PIN = /^\d{4,8}$/;
const FREE_TRIES = 5;
const FIRST_WAIT_MS = 60_000;
const MAX_WAIT_MS = 15 * 60_000;

export class LockPinError extends Error {
  constructor(message: string, readonly status = 400, readonly retryAfterSeconds?: number) { super(message); }
}

/** Stored as "<digits>:<bcrypt hash>": the screen shows how many digits to enter, as a phone does. */
const stored = (userId: number) =>
  (getDb().prepare('SELECT lock_pin FROM users WHERE id = ?').get(userId) as { lock_pin: string | null } | undefined)?.lock_pin ?? null;
const hashOf = (userId: number) => stored(userId)?.replace(/^\d:/, '') ?? null;

export const hasPin = (userId: number) => !!stored(userId);
/** How many digits the PIN has; null without one. */
export const pinLength = (userId: number): number | null => {
  const v = stored(userId);
  return v ? Number(/^(\d):/.exec(v)?.[1] ?? 4) : null;
};

interface Misses { count: number; until: number }
/** Wrong PINs and wrong passwords are counted apart: a right PIN mustn't clear the password's count, or the other way round. */
const pinMisses = new Map<number, Misses>();
const passwordMisses = new Map<number, Misses>();
export function clearMissesForTests(): void { pinMisses.clear(); passwordMisses.clear(); }

/**
 * Counts a try as a miss before checking it (bcrypt takes a moment, and tries sent together mustn't all get
 * past the wait), and throws while a wait is still running. A right answer then takes it off (book.delete).
 */
function reserve(book: Map<number, Misses>, userId: number, now: number): Misses & { wait: number } {
  const m = book.get(userId);
  if (m && m.until > now) {
    throw new LockPinError('Too many wrong tries. Wait, then try again.', 429, Math.ceil((m.until - now) / 1000));
  }
  const count = (m?.count ?? 0) + 1;
  const wait = count < FREE_TRIES ? 0 : Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (count - FREE_TRIES));
  book.set(userId, { count, until: now + wait });
  return { count, until: now + wait, wait };
}

/** A wrong PIN or password (already counted by reserve): says how many tries are left or how long to wait. */
function wrong(what: 'PIN' | 'password', { count, wait }: { count: number; wait: number }): never {
  throw new LockPinError(
    wait ? `Wrong ${what}. Wait ${Math.round(wait / 60_000)} min before trying again.` : `Wrong ${what}. ${FREE_TRIES - count} ${FREE_TRIES - count === 1 ? 'try' : 'tries'} left before a wait.`,
    403, wait ? Math.ceil(wait / 1000) : undefined,
  );
}

/** Checks the PIN, slowing guesses down. Throws LockPinError when it's wrong or it's too soon. */
export async function checkPin(userId: number, pin: unknown, now = Date.now()): Promise<void> {
  const hash = hashOf(userId);
  if (!hash) throw new LockPinError('No PIN is set', 404);
  const tried = reserve(pinMisses, userId, now);
  if (typeof pin === 'string' && PIN.test(pin) && await bcrypt.compare(pin, hash)) {
    pinMisses.delete(userId);
    return;
  }
  wrong('PIN', tried);
}

/**
 * The current PIN, or the account's password (Settings → Lock HomeHub → "Forgot it? Use your password"),
 * proves it's theirs to change or remove. Wrong passwords are slowed as wrong PINs are, on a count of their own.
 */
async function proveOwner(userId: number, current: unknown, password: unknown, now = Date.now()): Promise<void> {
  if (!hasPin(userId)) return;
  if (typeof password === 'string' && password) {
    const tried = reserve(passwordMisses, userId, now);
    const user = findUserById(userId) as { password_hash?: string } | undefined;
    if (user?.password_hash && await bcrypt.compare(password, user.password_hash)) { passwordMisses.delete(userId); return; }
    wrong('password', tried);
  }
  await checkPin(userId, current, now);
}

export async function setPin(userId: number, pin: unknown, current?: unknown, password?: unknown): Promise<void> {
  if (typeof pin !== 'string' || !PIN.test(pin)) throw new LockPinError('A PIN is 4 to 8 digits');
  if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
    throw new LockPinError('Choose a PIN that’s harder to guess than repeated or consecutive digits');
  }
  await proveOwner(userId, current, password);
  getDb().prepare('UPDATE users SET lock_pin = ? WHERE id = ?').run(`${pin.length}:${await bcrypt.hash(pin, ROUNDS)}`, userId);
  pinMisses.delete(userId);
}

export async function removePin(userId: number, current?: unknown, password?: unknown): Promise<void> {
  if (!hasPin(userId)) return;
  await proveOwner(userId, current, password);
  getDb().prepare('UPDATE users SET lock_pin = NULL WHERE id = ?').run(userId);
  pinMisses.delete(userId);
}
