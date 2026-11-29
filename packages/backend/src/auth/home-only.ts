/**
 * Settings → People: when each person last used HomeHub and from where, and "Home Wi-Fi only", which
 * refuses a family member's sign-in, app, live updates and Siri anywhere but at home (where.ts).
 * Admins are never limited, so no one can lock HomeHub's admins out.
 */
import type { NextFunction, Request, Response } from 'express';
import os from 'os';
import { getDb } from '../db';
import { atHome, whereFrom, type Where } from './where';

export const whereOf = (req: Pick<Request, 'headers' | 'socket'>): Where => whereFrom(req.socket.remoteAddress, req.headers);

/** How often the same person's last use is written down, when where they are hasn't changed. */
const WRITE_EVERY_MS = 60_000;
const written = new Map<number, { at: number; where: Where }>();

/** Notes that this person used HomeHub just now, from `where`. Written at most once a minute. */
export function noteSeen(userId: number, where: Where, now = Date.now()): void {
  const last = written.get(userId);
  if (last && last.where === where && now - last.at < WRITE_EVERY_MS) return;
  written.set(userId, { at: now, where });
  getDb().prepare('UPDATE users SET last_seen_at = ?, last_seen_where = ? WHERE id = ?').run(new Date(now).toISOString(), where, userId);
}

/** For tests. */
export function forgetSeen(): void { written.clear(); }

/** Whether this person may use HomeHub from `where`: anyone at home; away, admins and those not limited. */
export function mayUseFrom(userId: number, where: Where): boolean {
  if (atHome(where)) return true;
  const row = getDb().prepare('SELECT role, home_only FROM users WHERE id = ?').get(userId) as { role: string; home_only: number } | undefined;
  return !row || row.role === 'admin' || !row.home_only;
}

/** HomeHub's address on the home network, for the refusal: "use http://192.168.86.88:4200 on home Wi-Fi". */
function homeAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && (/^192\.168\./.test(a.address) || /^10\./.test(a.address))) return `http://${a.address}:4200`;
    }
  }
  return null;
}

export function homeOnlyRefusal(): { error: string; code: 'HOME_ONLY' } {
  const at = homeAddress();
  return {
    error: `This account works only on the home Wi-Fi${at ? `, at ${at}` : ''}. An admin can change that in Settings → People.`,
    code: 'HOME_ONLY',
  };
}

export function setHomeOnly(userId: number, on: boolean): void {
  getDb().prepare('UPDATE users SET home_only = ? WHERE id = ?').run(on ? 1 : 0, userId);
}

/** After sign-in is checked, on every /api request: refuses "Home Wi-Fi only" away from home, and notes the use. */
export function homeOnlyGuard(req: Request, res: Response, next: NextFunction): void {
  const where = whereOf(req);
  const userId = Number(req.user!.sub);
  if (!mayUseFrom(userId, where)) { res.status(403).json(homeOnlyRefusal()); return; }
  // The AI assistant's server calls as the first admin, from HomeHub itself: not that person's own use.
  if (req.headers['x-homehub-client'] !== 'mcp') noteSeen(userId, where);
  next();
}
