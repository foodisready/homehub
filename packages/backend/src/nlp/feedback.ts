/**
 * 👎 on a Chat answer: what was said, what HomeHub answered and who answered it, and, if they say, what
 * they meant. Each one is a miss to fix and keep fixed with a test; misses used to be found only in logs.
 */
import { getDb } from '../db';
import { logger } from '../logger';

export class FeedbackError extends Error {}

export interface Feedback { id: number; said: string; answer: string; handledBy: string | null; meant: string | null; createdAt: string; userName: string | null }

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function saveFeedback(body: unknown, userId: number | null): { id: number } {
  const b = (body ?? {}) as Record<string, unknown>;
  const said = text(b.said, 500), answer = text(b.answer, 2000), meant = text(b.meant, 500);
  const by = typeof b.by === 'string' && /^(?:rules|model)$/.test(b.by) ? b.by : null;
  if (!said || !answer) throw new FeedbackError('said and answer are required');
  const { lastInsertRowid } = getDb().prepare('INSERT INTO chat_feedback (user_id, said, answer, handled_by, meant) VALUES (?, ?, ?, ?, ?)')
    .run(userId, said, answer, by, meant || null);
  // Only the shape: what was said stays in the database, not the log.
  logger.info({ id: Number(lastInsertRowid), by, meant: !!meant }, 'Chat answer marked wrong');
  return { id: Number(lastInsertRowid) };
}

export function listFeedback(limit = 50): Feedback[] {
  return (getDb().prepare(`
    SELECT f.id, f.said, f.answer, f.handled_by AS handledBy, f.meant, f.created_at AS createdAt, u.name AS userName
    FROM chat_feedback f LEFT JOIN users u ON u.id = f.user_id ORDER BY f.id DESC LIMIT ?`).all(limit) as Feedback[]);
}
