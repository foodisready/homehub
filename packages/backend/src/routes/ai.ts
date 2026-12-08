import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth';
import {
  aiMode, aiUsage, problemNow, CLAUDE_MODEL, claudeErrorText, claudeKey, clearClaudeError, costUsd, keyHint, LIMIT_RANGE,
  looksLikeKey, looksLikePlanToken, monthlyLimitUsd, overLimit, planToken, PRICE_PER_MTOK, relayUrl, removeClaudeKey,
  removePlanToken, setAiMode, setClaudeKey, setMonthlyLimit, setPlanToken,
} from '../nlp/ai-choice';
import { collectPlan, forgetPlanLink, pendingPlanLink, planPortal, startPlanLink, stopCollecting } from '../nlp/plan-signup';

/**
 * Which AI understands what the rules don’t in Chat, mounted at /api/ai (admin only). The key is never sent
 * back: only its last four characters.
 */
export const aiRouter = Router();
aiRouter.use(requireAdmin);

/** Asks Anthropic whether the key works. Costs nothing: it only looks the model up. Replaced in tests. */
let verifyKey = async (key: string): Promise<string | null> => {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  try {
    await new Anthropic({ apiKey: key, timeout: 10_000, maxRetries: 1 }).models.retrieve(CLAUDE_MODEL);
    return null;
  } catch (err) {
    if (err instanceof Anthropic.APIError) return claudeErrorText(err.status, err.message, false);
    return claudeErrorText(undefined, (err as Error).message, false);
  }
};
export function setKeyVerifier(fn: typeof verifyKey): void { verifyKey = fn; }

/** The plan's state at the relay, for this box's token: this month's use against its cap. */
export interface PlanStatus {
  active: boolean; month: string; requests: number; costUsd: number; capUsd: number;
  /** Paid through the sign-up page, so Stripe's billing page can change the card or cancel. */
  billed: boolean;
}

/** Asks the relay about this token: its plan, or why it can't be used. Replaced in tests. */
let checkPlan = async (token: string): Promise<{ plan: PlanStatus } | { problem: string }> => {
  const relay = relayUrl();
  if (!relay) return { problem: 'The HomeHub plan isn’t offered on this HomeHub yet.' };
  try {
    const r = await fetch(`${relay}/v1/plan`, { headers: { 'x-api-key': token }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { problem: claudeErrorText(r.status, await r.text().catch(() => ''), true) };
    const p = await r.json() as PlanStatus;
    if (!p.active) return { problem: claudeErrorText(403, '', true) };
    return { plan: { active: true, month: String(p.month), requests: Number(p.requests) || 0, costUsd: Number(p.costUsd) || 0, capUsd: Number(p.capUsd) || 0, billed: p.billed === true } };
  } catch {
    return { problem: claudeErrorText(undefined, '', true) };
  }
};
export function setPlanChecker(fn: typeof checkPlan): void { checkPlan = fn; }

function view() {
  const usage = aiUsage();
  return {
    mode:    aiMode(),
    keyHint: keyHint(claudeKey()),
    // The HomeHub plan: offered when this HomeHub knows the relay; linked once its code is entered.
    // signingUp: a sign-up link is waiting for payment; HomeHub collects the plan's code by itself once it's paid.
    // legal: the plan's terms and privacy policy, on the relay.
    plan:    {
      offered: !!relayUrl(), linked: !!planToken(), hint: keyHint(planToken()), signingUp: !!pendingPlanLink(),
      legal: relayUrl() ? { terms: `${relayUrl()}/terms`, privacy: `${relayUrl()}/privacy` } : null,
    },
    model:   CLAUDE_MODEL,
    price:   PRICE_PER_MTOK,
    // problemNow: whether the last problem (and the messages this HomeHub answered for it) is still worth showing.
    usage:   { ...usage, costUsd: costUsd(usage), problemNow: problemNow(usage) },
    monthlyLimitUsd: monthlyLimitUsd(),
    overLimit:       overLimit(),
  };
}

// GET /api/ai
aiRouter.get('/', (_req: Request, res: Response) => { res.json(view()); });

// PUT /api/ai  { mode?: 'local' | 'plan' | 'claude', apiKey?: string, planCode?: string, monthlyLimitUsd?: number | null }
aiRouter.put('/', async (req: Request, res: Response) => {
  const { mode, apiKey, planCode, monthlyLimitUsd: limit } = (req.body ?? {}) as { mode?: unknown; apiKey?: unknown; planCode?: unknown; monthlyLimitUsd?: unknown };
  if (mode !== undefined && mode !== 'local' && mode !== 'claude' && mode !== 'plan') {
    return res.status(400).json({ error: 'Choose this HomeHub, the HomeHub plan or your own Anthropic key.', code: 'VALIDATION_ERROR' });
  }
  if (planCode !== undefined) {
    if (typeof planCode !== 'string' || !looksLikePlanToken(planCode)) {
      return res.status(400).json({ error: 'That doesn’t look like a HomeHub plan code. It starts with hhp_.', code: 'VALIDATION_ERROR' });
    }
    const checked = await checkPlan(planCode.trim());
    if ('problem' in checked) return res.status(400).json({ error: checked.problem, code: 'PLAN_REJECTED' });
    setPlanToken(planCode);
    clearClaudeError();
  }
  if (mode === 'plan' && (!relayUrl() || !planToken())) {
    return res.status(400).json({ error: relayUrl() ? 'Enter the HomeHub plan code first.' : 'The HomeHub plan isn’t offered on this HomeHub yet.', code: 'NO_PLAN' });
  }
  if (limit !== undefined && limit !== null &&
      (typeof limit !== 'number' || !Number.isFinite(limit) || limit < LIMIT_RANGE.min || limit > LIMIT_RANGE.max)) {
    return res.status(400).json({ error: `A monthly limit is from $${LIMIT_RANGE.min.toFixed(2)} to $${LIMIT_RANGE.max}.`, code: 'VALIDATION_ERROR' });
  }
  if (apiKey !== undefined) {
    if (typeof apiKey !== 'string' || !looksLikeKey(apiKey)) {
      return res.status(400).json({ error: 'That doesn’t look like an Anthropic API key. It starts with sk-ant-.', code: 'VALIDATION_ERROR' });
    }
    const problem = await verifyKey(apiKey.trim());
    if (problem) return res.status(400).json({ error: problem, code: 'KEY_REJECTED' });
    setClaudeKey(apiKey);
    clearClaudeError();
  }
  if (mode === 'claude' && !claudeKey()) {
    return res.status(400).json({ error: 'Enter an Anthropic API key first.', code: 'NO_KEY' });
  }
  if (mode !== undefined) setAiMode(mode);
  if (limit !== undefined) setMonthlyLimit(limit === null ? null : Math.round(limit * 100) / 100);
  res.json(view());
});

// POST /api/ai/check — is the saved key still accepted?
aiRouter.post('/check', async (_req: Request, res: Response) => {
  const key = claudeKey();
  if (!key) return res.status(400).json({ error: 'No key is saved.', code: 'NO_KEY' });
  const problem = await verifyKey(key);
  if (problem) return res.status(400).json({ error: problem, code: 'KEY_REJECTED' });
  clearClaudeError();
  res.json(view());
});

// GET /api/ai/plan — this month's use of the HomeHub plan, from the relay
aiRouter.get('/plan', async (_req: Request, res: Response) => {
  const token = planToken();
  if (!token) return res.status(404).json({ error: 'No HomeHub plan code is saved.', code: 'NO_PLAN' });
  const checked = await checkPlan(token);
  if ('problem' in checked) return res.status(502).json({ error: checked.problem, code: 'PLAN_UNAVAILABLE' });
  res.json(checked.plan);
});

// POST /api/ai/plan/signup — a one-time sign-up link for the plan, for Settings to open
aiRouter.post('/plan/signup', async (_req: Request, res: Response) => {
  const r = await startPlanLink();
  if ('problem' in r) return res.status(502).json({ error: r.problem, code: 'SIGNUP_UNAVAILABLE' });
  res.json(r);
});

// POST /api/ai/plan/collect — is the sign-up paid? If so the plan's code is saved and the plan chosen
aiRouter.post('/plan/collect', async (_req: Request, res: Response) => {
  const status = await collectPlan();
  res.json({ status, view: view() });
});

// DELETE /api/ai/plan/signup — stop waiting for a sign-up
aiRouter.delete('/plan/signup', (_req: Request, res: Response) => {
  forgetPlanLink();
  stopCollecting();
  res.json(view());
});

// POST /api/ai/plan/billing — Stripe's page for the card and cancelling
aiRouter.post('/plan/billing', async (_req: Request, res: Response) => {
  const token = planToken();
  if (!token) return res.status(404).json({ error: 'No HomeHub plan code is saved.', code: 'NO_PLAN' });
  const r = await planPortal(token);
  if ('problem' in r) return res.status(502).json({ error: r.problem, code: 'BILLING_UNAVAILABLE' });
  res.json(r);
});

// DELETE /api/ai/plan — forget the plan's code; with the plan chosen, this HomeHub's model answers from now on
aiRouter.delete('/plan', (_req: Request, res: Response) => {
  removePlanToken();
  res.json(view());
});

// DELETE /api/ai/key — forget the key; this HomeHub's model answers from now on
aiRouter.delete('/key', (_req: Request, res: Response) => {
  removeClaudeKey();
  res.json(view());
});
