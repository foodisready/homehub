/**
 * Settings → What HomeHub says (docs/MESSAGE_CATALOG_PLAN.md, stage 5): every message HomeHub says, in its
 * four languages, and the household's own wording for any of them. Admin only.
 *
 * GET  /api/messages                       every message: HomeHub's words, the household's, its values
 * PUT  /api/messages/:id  { lang, text }   saves the household's wording; text null resets it
 * POST /api/messages/preview { id, lang, text }  the wording filled with example values
 */
import { Router, type Request, type Response } from 'express';
import { ENTRIES } from '../messages/catalog';
import { fill } from '../messages/say';
import { getOverrides, MAX_LENGTH, OverrideError, overrideProblem, saveOverride } from '../messages/overrides';
import { LANGS, type Lang } from '../language/lang';
import { logger } from '../logger';

export const messagesRouter = Router();

/** Example values for a preview, in the language: 廚房燈 for {device} in Cantonese. */
const EXAMPLES: Record<string, Partial<Record<Lang, unknown>> & { en: unknown }> = {
  device: { en: 'Kitchen light', yue: '廚房燈', zh: '厨房灯', vi: 'đèn bếp' },
  devices: { en: ['Garage Left', 'Garage Right'], yue: ['左邊車房門', '右邊車房門'], zh: ['左边车库门', '右边车库门'], vi: ['cửa ga-ra trái', 'cửa ga-ra phải'] },
  name: { en: 'Kitchen light', yue: '廚房燈', zh: '厨房灯', vi: 'đèn bếp' },
  names: { en: ['Kitchen light', 'Porch light'], yue: ['廚房燈', '門口燈'], zh: ['厨房灯', '门口灯'], vi: ['đèn bếp', 'đèn hiên'] },
  scene: { en: 'Good night', yue: '晚安', zh: '晚安', vi: 'Chúc ngủ ngon' },
  room: { en: 'Kitchen', yue: '廚房', zh: '厨房', vi: 'nhà bếp' },
  rooms: { en: ['Kitchen', 'Bedroom'], yue: ['廚房', '主人房'], zh: ['厨房', '主卧'], vi: ['nhà bếp', 'phòng ngủ'] },
  minutes: { en: 30 }, n: { en: 3 }, level: { en: 30 }, h: { en: 2 }, m: { en: 25 },
  verb: { en: 'turn on', vi: 'bật' }, by: { en: 'Jeff' }, from: { en: 'Jeff' }, to: { en: 'Ethan' }, robot: { en: 'Roomba' },
};
const example = (param: string, lang: Lang): unknown => {
  const e = EXAMPLES[param];
  return e ? e[lang] ?? e.en : '…';
};

function view(id: string) {
  const e = ENTRIES[id];
  const own = getOverrides()[id] ?? {};
  return {
    id, params: e.params ?? [], ...(e.note ? { note: e.note } : {}), ...(e.moment ? { moment: e.moment } : {}), ...(e.safety ? { safety: true } : {}),
    text: Object.fromEntries(LANGS.map((l) => [l, e[l]])), own,
  };
}

messagesRouter.get('/', (_req: Request, res: Response) => {
  res.json({ maxLength: MAX_LENGTH, messages: Object.keys(ENTRIES).map(view) });
});

messagesRouter.post('/preview', (req: Request, res: Response) => {
  const { id, lang, text } = (req.body ?? {}) as { id?: unknown; lang?: unknown; text?: unknown };
  if (typeof id !== 'string' || typeof lang !== 'string' || typeof text !== 'string') {
    return res.status(400).json({ error: 'id, lang and text are needed', code: 'VALIDATION_ERROR' });
  }
  const problem = overrideProblem(id, lang, text);
  if (problem && !/safety|Settings → Replies/.test(problem)) return res.status(400).json({ error: problem, code: 'MESSAGE_PROBLEM' });
  const params = Object.fromEntries((ENTRIES[id]?.params ?? []).map((p) => [p, example(p, lang as Lang)]));
  try {
    res.json({ preview: fill(text.trim(), params as never, lang as Lang) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'It doesn’t fill.', code: 'MESSAGE_PROBLEM' });
  }
});

messagesRouter.put('/:id', (req: Request, res: Response) => {
  const id = String(req.params['id']);
  const { lang, text } = (req.body ?? {}) as { lang?: unknown; text?: unknown };
  if (!(id in ENTRIES)) return res.status(404).json({ error: 'There’s no such message.', code: 'NOT_FOUND' });
  if (typeof lang !== 'string' || !(text === null || typeof text === 'string')) {
    return res.status(400).json({ error: 'lang, and text (or null to reset), are needed', code: 'VALIDATION_ERROR' });
  }
  try {
    saveOverride(id, lang, text);
    logger.info({ id, lang, reset: text === null, by: req.user?.sub }, 'Message wording changed in Settings');
    res.json(view(id));
  } catch (err) {
    if (err instanceof OverrideError) return res.status(400).json({ error: err.message, code: 'MESSAGE_PROBLEM' });
    throw err;
  }
});
