import { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { logger } from '../logger';

/** The same key, compared in constant time: how long a wrong key takes says nothing about the right one. */
export function sameKey(given: unknown, key: string): boolean {
  if (typeof given !== 'string') return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given), digest(key));
}

// ── Wrong keys (security pass, 2026-12-25) ──────────────────────────────────
// The key is long and random, so guessing it is hopeless; this only stops anyone on the network from trying
// endlessly. After FREE_MISSES wrong keys from one address, that address is refused for a while, the wait doubling
// up to MAX_WAIT_MS, whatever key it sends. HomeHub's own services (this machine and its Docker networks) are never
// held back: one of them left with an old key mustn't lock out the others that share its address.
const FREE_MISSES = 10;
const FIRST_WAIT_MS = 60_000;
const MAX_WAIT_MS = 15 * 60_000;
/** Misses are forgotten after this long without one. */
const FORGET_MS = 60 * 60_000;

interface Misses { count: number; until: number; last: number }
const misses = new Map<string, Misses>();
export function clearWrongKeysForTests(): void { misses.clear(); }

/** This machine, or a Docker network (172.16.0.0/12): HomeHub's own services. */
export function isLocalAddress(ip: string | undefined): boolean {
  if (!ip) return false;
  const v4 = ip.replace(/^::ffff:/, '');
  if (v4 === '127.0.0.1' || ip === '::1') return true;
  const m = /^172\.(\d+)\./.exec(v4);
  return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31;
}

/** How many ms this address must still wait; 0 when it may try. */
export function waitFor(ip: string, now = Date.now()): number {
  const m = misses.get(ip);
  return m && m.until > now ? m.until - now : 0;
}

/** Counts a wrong key from `ip`; returns the wait it now has (0 while it still has free tries). */
export function noteWrongKey(ip: string, now = Date.now()): number {
  const kept = misses.get(ip);
  const count = (kept && now - kept.last < FORGET_MS ? kept.count : 0) + 1;
  const wait = count <= FREE_MISSES ? 0 : Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (count - FREE_MISSES - 1));
  misses.set(ip, { count, until: now + wait, last: now });
  if (misses.size > 1000) for (const [k, v] of misses) if (now - v.last >= FORGET_MS) misses.delete(k);
  return wait;
}

/**
 * Guards internal service-to-service endpoints.
 * Requires `X-Internal-Key: $INTERNAL_API_KEY` header.
 */
export function requireInternalKey(req: Request, res: Response, next: NextFunction): void {
  const key = process.env.INTERNAL_API_KEY;
  if (!key) {
    // If no key is configured, block all internal calls
    res.status(503).json({ error: 'Internal API not configured', code: 'NOT_CONFIGURED' });
    return;
  }
  const ip = req.socket.remoteAddress ?? '';
  const held = isLocalAddress(ip) ? 0 : waitFor(ip);
  if (held) {
    res.setHeader('Retry-After', String(Math.ceil(held / 1000)));
    res.status(429).json({ error: 'Too many wrong keys. Try again later.', code: 'RATE_LIMITED' });
    return;
  }
  if (!sameKey(req.headers['x-internal-key'], key)) {
    if (!isLocalAddress(ip)) {
      const wait = noteWrongKey(ip);
      if (wait && wait === FIRST_WAIT_MS) logger.warn({ ip }, 'Internal API: too many wrong keys, refusing this address for a while');
    }
    res.status(401).json({ error: 'Invalid internal key', code: 'UNAUTHORIZED' });
    return;
  }
  next();
}
