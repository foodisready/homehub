/**
 * Signing up for the HomeHub plan from Settings, without anyone copying a code (the relay's side is in the private
 * homehub-relay repo, `src/signup.ts`):
 *
 * 1. `startPlanLink()` asks the relay for a one-time sign-up link, and keeps the link's claim secret here.
 * 2. Settings opens the link: the household chooses yearly or monthly and pays Stripe there.
 * 3. `collectPlan()` asks the relay, with the claim secret, whether it's paid; once it is, the relay hands over
 *    this HomeHub's plan code, once, and the plan is chosen. It runs every 15 seconds while a link waits, so it
 *    happens even if Settings was closed, and again after a restart.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { relayUrl, setAiMode, setPlanToken, clearClaudeError, looksLikePlanToken } from './ai-choice';

/** The waiting link. Its row name contains "key", so backups hide its claim secret too. */
export const PLAN_LINK_SETTING = 'homehub_plan_link_key';
export const COLLECT_EVERY_MS = 15_000;

export interface PendingLink { linkId: string; claim: string; url: string; expiresAt: string }

/** What the relay said, as status and body. Replaced in tests. */
type RelayCall = (path: string, init: { method: 'POST'; body?: unknown; token?: string }) => Promise<{ status: number; body: Record<string, unknown> }>;
let callRelay: RelayCall = async (path, init) => {
  const relay = relayUrl();
  if (!relay) throw new Error('No relay');
  const r = await fetch(`${relay}${path}`, {
    method: init.method,
    headers: { 'content-type': 'application/json', ...(init.token ? { 'x-api-key': init.token } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, unknown> };
};
export function setRelayCall(fn: RelayCall): void { callRelay = fn; }

export function pendingPlanLink(now = new Date()): PendingLink | null {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(PLAN_LINK_SETTING) as { value: string } | undefined;
    const link = row ? JSON.parse(row.value) as PendingLink : null;
    if (!link) return null;
    // The relay keeps a paid link a month; an unpaid one two days. Past that there's nothing to collect.
    if (Date.parse(link.expiresAt) + 30 * 86_400_000 < now.getTime()) { forgetPlanLink(); return null; }
    return link;
  } catch {
    return null;
  }
}
function savePlanLink(link: PendingLink): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(PLAN_LINK_SETTING, JSON.stringify(link));
}
export function forgetPlanLink(): void {
  try { getDb().prepare('DELETE FROM settings WHERE key = ?').run(PLAN_LINK_SETTING); } catch { /* no database yet */ }
}

/** A sign-up link for Settings to open, or why there isn't one. */
export async function startPlanLink(): Promise<{ url: string } | { problem: string }> {
  if (!relayUrl()) return { problem: 'The HomeHub plan isn’t offered on this HomeHub yet.' };
  try {
    const r = await callRelay('/v1/link', { method: 'POST' });
    const { linkId, claim, url, expiresAt } = r.body as Partial<PendingLink>;
    if (r.status !== 200 || !linkId || !claim || !url || !expiresAt) {
      return { problem: r.status === 503 ? 'Signing up for the HomeHub plan isn’t open yet.' : r.status === 429 ? 'Too many sign-up links were asked for. Try again later.' : 'HomeHub’s service couldn’t start the sign-up. Try again later.' };
    }
    // Only HomeHub's own relay may send Settings somewhere to pay.
    if (!url.startsWith(`${relayUrl()}/link/`)) return { problem: 'HomeHub’s service gave an unexpected sign-up address.' };
    savePlanLink({ linkId, claim, url, expiresAt });
    startCollecting();
    return { url };
  } catch {
    return { problem: 'HomeHub’s service couldn’t be reached. Is the internet down?' };
  }
}

export type Collected = 'none' | 'waiting' | 'ready' | 'gone' | 'unreachable';
let collecting: Promise<Collected> | null = null;

/** Asks once whether the waiting link is paid; if it is, saves the plan code and chooses the plan. */
export function collectPlan(): Promise<Collected> {
  collecting ??= (async (): Promise<Collected> => {
    const link = pendingPlanLink();
    if (!link || !relayUrl()) return 'none';
    try {
      const r = await callRelay('/v1/link/claim', { method: 'POST', body: { linkId: link.linkId, claim: link.claim } });
      if (r.status === 202) return 'waiting';
      const token = r.body['token'];
      if (r.status === 200 && typeof token === 'string' && looksLikePlanToken(token)) {
        setPlanToken(token);
        setAiMode('plan');
        clearClaudeError();
        forgetPlanLink();
        logger.info('HomeHub plan: signed up, and the plan is chosen');
        return 'ready';
      }
      if (r.status === 404 || r.status === 410) { forgetPlanLink(); return 'gone'; }
      return 'unreachable';
    } catch {
      return 'unreachable';
    }
  })().finally(() => { collecting = null; });
  return collecting;
}

let timer: NodeJS.Timeout | null = null;
/** Collects every COLLECT_EVERY_MS while a link waits, and stops once it's collected or gone. */
export function startCollecting(): void {
  if (timer || !pendingPlanLink()) return;
  timer = setInterval(() => {
    void collectPlan().then((c) => { if (c === 'none' || c === 'ready' || c === 'gone') stopCollecting(); });
  }, COLLECT_EVERY_MS);
  timer.unref();
}
export function stopCollecting(): void { if (timer) clearInterval(timer); timer = null; }

/** Stripe's page for the card and cancelling, for a plan paid through the sign-up page. */
export async function planPortal(token: string): Promise<{ url: string } | { problem: string }> {
  try {
    const r = await callRelay('/v1/plan/portal', { method: 'POST', token });
    const url = r.body['url'];
    if (r.status === 200 && typeof url === 'string' && /^https:\/\/billing\.stripe\.com\//.test(url)) return { url };
    if (r.status === 404) return { problem: 'This plan wasn’t paid through the sign-up page, so there’s no billing page for it.' };
    return { problem: 'HomeHub’s service couldn’t open the billing page. Try again later.' };
  } catch {
    return { problem: 'HomeHub’s service couldn’t be reached. Is the internet down?' };
  }
}
