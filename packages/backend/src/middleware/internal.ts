import { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';

/** The same key, compared in constant time: how long a wrong key takes says nothing about the right one. */
export function sameKey(given: unknown, key: string): boolean {
  if (typeof given !== 'string') return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given), digest(key));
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
  if (!sameKey(req.headers['x-internal-key'], key)) {
    res.status(401).json({ error: 'Invalid internal key', code: 'UNAUTHORIZED' });
    return;
  }
  next();
}
