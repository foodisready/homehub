import { Router, Request, Response } from 'express';
import {
  addItems, CATEGORIES, deleteItem, deleteTrip, listItems, recentStores, renameItem, saveTrip, ShoppingError, spending, splitItems,
  tickItem, usualItems,
} from '../family/shopping';
import { canReadReceipts, checkPhotos, readReceipt, ReceiptError } from '../family/receipts';
import { aiMode, relayUrl } from '../nlp/ai-choice';

/**
 * The shopping list and what shopping cost, mounted at /api/shopping: the Shopping page. Everyone in the
 * household can use it; a change reaches every open page at once (`shopping:changed`).
 */
export const shoppingRouter = Router();

const who = (req: Request) => `user:${req.user!.sub}`;
const id = (req: Request) => Number(req.params['id']);
const bad = (res: Response, err: unknown) => {
  if (err instanceof ShoppingError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
  throw err;
};

/** The list, with what's often bought and the shops used, and whether receipts can be read. */
function view() {
  return {
    items: listItems(),
    usual: usualItems(),
    stores: recentStores(),
    categories: CATEGORIES,
    // privacy: the HomeHub plan's privacy policy, which says what happens to receipt photos; with the household's own
    // key they go straight to Anthropic.
    receipts: { canRead: canReadReceipts(), plan: aiMode() === 'plan', privacy: aiMode() === 'plan' && relayUrl() ? `${relayUrl()}/privacy` : null },
  };
}

// GET /api/shopping
shoppingRouter.get('/', (_req: Request, res: Response) => { res.json(view()); });

// POST /api/shopping/items { names: string[] } or { text: "milk, eggs and bread" }
shoppingRouter.post('/items', (req: Request, res: Response) => {
  try {
    const { names, text } = req.body as { names?: unknown; text?: unknown };
    const list = Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string')
      : typeof text === 'string' ? splitItems(text) : [];
    if (!list.length) return res.status(400).json({ error: 'Say what to add.', code: 'VALIDATION_ERROR' });
    const done = addItems(list, who(req));
    res.json({ ...done, ...view() });
  } catch (err) { bad(res, err); }
});

// PATCH /api/shopping/items/:id { ticked?: boolean, name?: string }
shoppingRouter.patch('/items/:id', (req: Request, res: Response) => {
  try {
    const { ticked, name } = req.body as { ticked?: unknown; name?: unknown };
    if (typeof name === 'string') renameItem(id(req), name);
    if (typeof ticked === 'boolean') tickItem(id(req), ticked, who(req));
    res.json(view());
  } catch (err) { bad(res, err); }
});

// DELETE /api/shopping/items/:id
shoppingRouter.delete('/items/:id', (req: Request, res: Response) => {
  deleteItem(id(req));
  res.json(view());
});

// POST /api/shopping/receipt { photos: [{ data: base64, type: 'image/jpeg' }] }: what the receipt says, to check before saving.
shoppingRouter.post('/receipt', async (req: Request, res: Response) => {
  try {
    const photos = checkPhotos((req.body as { photos?: unknown }).photos);
    res.json(await readReceipt(photos, who(req)));
  } catch (err) {
    if (!(err instanceof ReceiptError)) throw err;
    const status = err.reason === 'no_claude' ? 409 : err.reason === 'too_many' || err.reason === 'over_limit' ? 429 : err.reason === 'failed' ? 502 : 400;
    const message = {
      no_claude: 'Reading receipts needs the HomeHub plan or your own Claude key: Settings → AI for Chat and voice.',
      over_limit: 'This month’s Claude limit is reached. Type the total instead.',
      too_many: 'That’s a lot of receipts this hour. Try again later, or type the total.',
      not_receipt: 'That doesn’t look like a receipt that can be read. Take the photo again, flat and in good light, or type the total.',
      bad_photo: err.message,
      failed: `The receipt couldn’t be read: ${err.message} Type the total instead, or try again.`,
    }[err.reason];
    res.status(status).json({ error: message, code: err.reason.toUpperCase() });
  }
});

// POST /api/shopping/trips { day, store, totalCents, taxCents?, source, items?, bought? }: Done shopping.
shoppingRouter.post('/trips', (req: Request, res: Response) => {
  try {
    const b = req.body as Record<string, unknown>;
    const trip = saveTrip({
      day: b['day'] as string, store: (b['store'] as string | null) ?? null, totalCents: b['totalCents'] as number,
      taxCents: (b['taxCents'] as number | null | undefined) ?? null, source: b['source'] === 'receipt' ? 'receipt' : 'typed',
      ...(b['items'] !== undefined ? { items: b['items'] as never } : {}),
      bought: Array.isArray(b['bought']) ? (b['bought'] as number[]) : [],
    }, who(req));
    res.status(201).json({ trip, ...view() });
  } catch (err) { bad(res, err); }
});

// GET /api/shopping/spending?month=YYYY-MM
shoppingRouter.get('/spending', (req: Request, res: Response) => {
  try {
    res.json(spending(typeof req.query['month'] === 'string' ? req.query['month'] : undefined));
  } catch (err) { bad(res, err); }
});

// DELETE /api/shopping/trips/:id
shoppingRouter.delete('/trips/:id', (req: Request, res: Response) => {
  deleteTrip(id(req));
  res.status(204).end();
});
