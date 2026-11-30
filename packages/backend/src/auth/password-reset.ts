import { getDb } from '../db';
import { logger } from '../logger';
import { resetLoginLimiter } from './login-limiter';

/**
 * A password reset made on the HomeHub computer itself (cli/reset-password.ts) runs in its own
 * process, so it can't clear the running HomeHub's "try again in 15 minutes" counts, which live in
 * memory. It leaves this setting instead, and the next sign-in clears them when it changes.
 */
export const RESET_KEY = 'password_reset_at';

let seen: string | null | undefined;

const read = (): string | null =>
  (getDb().prepare('SELECT value FROM settings WHERE key = ?').get(RESET_KEY) as { value: string } | undefined)?.value ?? null;

/** Called on each sign-in, before the limit is checked. */
export function clearLimitsAfterReset(): void {
  const now = read();
  // Since this HomeHub started, counts are new anyway: only a reset made after that matters.
  if (seen === undefined) { seen = now; return; }
  if (now === seen) return;
  seen = now;
  resetLoginLimiter();
  let who: string | undefined;
  try { who = now ? JSON.parse(now).name : undefined; } catch { /* just clear */ }
  logger.warn({ user: who }, 'Password reset on the HomeHub computer: sign-in limits cleared');
}
