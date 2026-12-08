import { getDb } from '../db';

/**
 * Which AI understands what the rules don't: the model on this HomeHub (the default; free,
 * private, works without the internet), Claude Haiku through the HomeHub plan (the relay, with the box's
 * plan token: no Anthropic account needed), or Claude Haiku with the household's own Anthropic key.
 *
 * Stored in the settings table. The key's row name contains "key", so backups hide it
 * (db/json-backup.ts SECRET_SETTING) and it's never sent back to the browser.
 */

export const AI_CHOICE_KEY = 'ai_choice';
export const ANTHROPIC_KEY_SETTING = 'anthropic_api_key';
export const AI_USAGE_KEY = 'ai_usage';

export const CLAUDE_MODEL = 'claude-haiku-5-5';
export const CLAUDE_LABEL = 'Claude Haiku';
/** US dollars per million tokens, prompts up to 100,000 tokens (HomeHub's are about 2,000). */
export const PRICE_PER_MTOK = { input: 0.10, output: 0.50 };

export type AiMode = 'local' | 'claude' | 'plan';

/** The HomeHub plan's token for this box ("hhp_…"). Its row name contains "key", so backups hide it too. */
export const PLAN_KEY_SETTING = 'homehub_plan_key';
/** The relay's address: set where HomeHub runs (HOMEHUB_RELAY_URL) until the plan is offered to everyone. */
export function relayUrl(): string | null {
  const u = (process.env['HOMEHUB_RELAY_URL'] ?? '').trim();
  // HTTPS only: the plan's token goes with every request. Plain HTTP only to this machine, for tests.
  return /^https:\/\/\S+$/.test(u) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/\S*)?$/.test(u) ? u.replace(/\/+$/, '') : null;
}

function read<T>(key: string): T | null {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

interface Choice { mode?: string; monthlyLimitUsd?: number | null }

export function aiMode(): AiMode {
  const mode = read<Choice>(AI_CHOICE_KEY)?.mode;
  return mode === 'claude' || mode === 'plan' ? mode : 'local';
}

/** The household's own monthly limit on Claude, in US dollars, or null for none. */
export function monthlyLimitUsd(): number | null {
  const v = read<Choice>(AI_CHOICE_KEY)?.monthlyLimitUsd;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

export const LIMIT_RANGE = { min: 0.1, max: 100 };

/** This month's Claude use has reached the limit: this HomeHub answers until next month. */
export function overLimit(now = new Date()): boolean {
  const limit = monthlyLimitUsd();
  return limit !== null && costUsd(aiUsage(now)) >= limit;
}

export function claudeKey(): string | null {
  const k = read<string>(ANTHROPIC_KEY_SETTING);
  return typeof k === 'string' && k.trim() ? k.trim() : null;
}

/**
 * The key to use for this message, or null to use the model on this HomeHub. With the plan, the plan's token:
 * its monthly cap is the relay's to keep, and past it the relay says so and this HomeHub answers.
 */
export function claudeInUse(now = new Date()): string | null {
  const mode = aiMode();
  if (mode === 'plan') return relayUrl() ? planToken() : null;
  return mode === 'claude' && !overLimit(now) ? claudeKey() : null;
}

/** For lyrics explained: the plan's token with the plan, else the household's own key, if either. */
export function explainKey(): string | null {
  return aiMode() === 'plan' ? claudeInUse() : claudeKey();
}

/** How to reach Claude with this key: Anthropic for the household's own, the relay for the plan's. */
export function anthropicOptions(key: string): { apiKey: string; baseURL?: string } {
  const relay = relayUrl();
  return relay && key === planToken() ? { apiKey: key, baseURL: relay } : { apiKey: key };
}

export function planToken(): string | null {
  const t = read<string>(PLAN_KEY_SETTING);
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}
export function looksLikePlanToken(t: string): boolean { return /^hhp_[A-Za-z0-9_-]{30,}$/.test(t.trim()); }
export function setPlanToken(t: string): void { write(PLAN_KEY_SETTING, t.trim()); }
export function removePlanToken(): void {
  getDb().prepare('DELETE FROM settings WHERE key = ?').run(PLAN_KEY_SETTING);
  if (aiMode() === 'plan') setAiMode('local');
}

export function setAiMode(mode: AiMode): void { write(AI_CHOICE_KEY, { ...read<Choice>(AI_CHOICE_KEY), mode }); }
export function setMonthlyLimit(usd: number | null): void {
  write(AI_CHOICE_KEY, { mode: aiMode(), monthlyLimitUsd: usd });
}
export function setClaudeKey(key: string): void { write(ANTHROPIC_KEY_SETTING, key.trim()); }
export function removeClaudeKey(): void {
  getDb().prepare('DELETE FROM settings WHERE key = ?').run(ANTHROPIC_KEY_SETTING);
  if (aiMode() === 'claude') setAiMode('local');
}

/** The last characters of the key, so a person can tell which one is saved. */
export function keyHint(key: string | null): string | null {
  return key ? `…${key.slice(-4)}` : null;
}

/** Plausible shape of an Anthropic API key. The real check is asking Anthropic. */
export function looksLikeKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

// ── Usage, this month ─────────────────────────────────────────────

export interface AiUsage {
  /** 'YYYY-MM' in the home's time zone. */
  month:        string;
  requests:     number;
  inputTokens:  number;
  outputTokens: number;
  /** Messages that went to this HomeHub's model because Claude couldn't be reached. */
  fallbacks:    number;
  lastError?:   string;
  lastErrorAt?: string;
  /** When Claude last answered, so a problem it has answered since is known to be over. */
  lastOkAt?:    string;
}

/** How long a problem is shown, unless Claude has answered since. */
export const PROBLEM_SHOWN_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the last problem is still worth telling the household about: from the last day, with no answer from Claude
 * since. An old problem that has fixed itself only makes them think something is broken.
 */
export function problemNow(u: Pick<AiUsage, 'lastError' | 'lastErrorAt' | 'lastOkAt'>, now = new Date()): boolean {
  if (!u.lastError || !u.lastErrorAt) return false;
  const at = Date.parse(u.lastErrorAt);
  if (!Number.isFinite(at) || now.getTime() - at > PROBLEM_SHOWN_MS) return false;
  return !u.lastOkAt || Date.parse(u.lastOkAt) < at;
}

function monthOf(now: Date): string {
  const tz = process.env.TIMEZONE || process.env.TZ || undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(now);
    return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}`;
  } catch {
    return now.toISOString().slice(0, 7);
  }
}

export function aiUsage(now = new Date()): AiUsage {
  const month = monthOf(now);
  const u = read<AiUsage>(AI_USAGE_KEY);
  const fresh: AiUsage = { month, requests: 0, inputTokens: 0, outputTokens: 0, fallbacks: 0 };
  if (!u || u.month !== month) {
    return { ...fresh, ...(u?.lastError ? { lastError: u.lastError, lastErrorAt: u.lastErrorAt } : {}), ...(u?.lastOkAt ? { lastOkAt: u.lastOkAt } : {}) };
  }
  return { ...fresh, ...u };
}

export function recordClaudeUse(inputTokens: number, outputTokens: number, now = new Date()): void {
  const u = aiUsage(now);
  write(AI_USAGE_KEY, { ...u, requests: u.requests + 1, inputTokens: u.inputTokens + inputTokens, outputTokens: u.outputTokens + outputTokens, lastOkAt: now.toISOString() });
}

/** Claude couldn't answer, so this HomeHub's model did. */
export function recordClaudeFailure(error: string, now = new Date()): void {
  const u = aiUsage(now);
  write(AI_USAGE_KEY, { ...u, fallbacks: u.fallbacks + 1, lastError: error.slice(0, 300), lastErrorAt: now.toISOString() });
}

export function clearClaudeError(): void {
  const u = aiUsage();
  delete u.lastError;
  delete u.lastErrorAt;
  write(AI_USAGE_KEY, u);
}

export function costUsd(u: Pick<AiUsage, 'inputTokens' | 'outputTokens'>): number {
  return (u.inputTokens * PRICE_PER_MTOK.input + u.outputTokens * PRICE_PER_MTOK.output) / 1_000_000;
}

/** A short reason a person can act on, from an Anthropic or relay error. Never includes the key. */
export function claudeErrorText(status: number | undefined, message: string, plan = aiMode() === 'plan'): string {
  if (plan) {
    if (status === 401) return 'The HomeHub plan code isn’t recognized. Enter it again in Settings → AI.';
    if (status === 403) return 'The HomeHub plan isn’t active.';
    if (status === 429 && /plan_limit/.test(message)) return 'This month’s HomeHub plan use is reached. Claude answers again on the 1st.';
    if (status === 429) return 'Too many requests at once to the HomeHub plan.';
    if (status === 503) return 'The HomeHub plan is paused for now.';
    if (status !== undefined && status >= 500) return 'The HomeHub plan had a problem answering.';
    if (status === undefined) return 'Couldn’t reach the HomeHub plan. Is the internet down?';
    return `The HomeHub plan answered with an error (${status}).`;
  }
  if (status === 401) return 'Anthropic rejected the key. Check it was copied whole, or make a new one.';
  if (status === 403) return 'The key isn’t allowed to use Claude Haiku.';
  if (status === 429) return 'Anthropic is limiting requests, or the account’s spending limit was reached.';
  if (status === 400 && /credit|billing|balance/i.test(message)) return 'The Anthropic account is out of credit.';
  if (status !== undefined && status >= 500) return 'Anthropic had a problem answering.';
  if (status === undefined) return 'Couldn’t reach Anthropic. Is the internet down?';
  return `Anthropic answered with an error (${status}).`;
}
