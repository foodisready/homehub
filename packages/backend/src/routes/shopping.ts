import { Router, Request, Response } from 'express';
import { aisleOrder, setAisle, setAisleOrder, shopInfo } from '../family/aisles';
import {
  addItems, CATEGORIES, deleteItem, deleteTrip, importOrders, importTrips, listItems, recentStores, renameItem, setCart, saveTrip, ShoppingError, spending, spendingPace, splitItems,
  setHeld, tickItem, usualItems,
} from '../family/shopping';
import { canReadReceipts, checkPhotos, readReceipt, ReceiptError } from '../family/receipts';
import { readPriceTag } from '../family/price-tag';
import { getProduct, listProducts, mergeProducts, productHistory, updateProduct, type ProductChange } from '../family/products';
import { flagLines, listEstimate, priceSummary } from '../family/prices';
import { boughtRecently, dueProducts, productRhythm, runningOut, setRemind, snooze } from '../family/restock';
import { freezeAll, freezer, getUseSoonReminder, markFresh, setUseSoonReminder, thrownOut, useSoon, type FreshDone } from '../family/use-soon';
import { allRecipes, dinnerIdeas, madeToday, markMade, unmarkMade } from '../family/dinner';
import { recipeList, recipeView } from '../family/recipes';
import { emitShopping } from '../socket';
import { canReadRecipes, deleteOwn, draftOf, LANGS, ownRecipe, readOwnRecipe, RecipeError, saveOwn, type Lang, type Who } from '../family/recipes/own';
import { aiMode, relayUrl } from '../nlp/ai-choice';
import { dayKey } from '../family/checkin';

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
/** An item with why HomeHub added it in words: "for Beef pho", "running low". */
function withReason<T extends { addedFor: string | null }>(i: T): T & { reason: string | null } {
  const f = i.addedFor;
  const dish = f?.startsWith('dinner:') ? allRecipes().find((r) => r.id === f.slice(7)) : undefined;
  return { ...i, reason: dish ? `for ${dish.en}` : f === 'low' ? 'running low' : null };
}

function view() {
  // Running low: bought at a steady pace and about due again (family/restock.ts). Not also under Often bought.
  const due = dueProducts();
  const dueNames = new Set(due.map((d) => d.name.toLowerCase()));
  return {
    // aisle and lastCents: for Shop mode, the list by part of the store (family/aisles.ts).
    items: listItems().map((i) => ({ ...withReason(i), ...shopInfo(i.name) })),
    // What the list will roughly cost, from each item's last price.
    estimate: listEstimate(),
    due: due.map((d) => ({ productId: d.productId, name: d.name, every: d.every, since: d.since })),
    // Fresh food to eat first, and what's in the freezer (family/use-soon.ts).
    useSoon: useSoon(),
    freezer: freezer(),
    usual: usualItems().filter((u) => !dueNames.has(u.toLowerCase())),
    stores: recentStores(),
    // The household's store's order of its parts, when set; null for the usual one.
    aisleOrder: aisleOrder(),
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
    // dish: a dinner idea's id, when its Add to list adds what it needs; low: added as running low.
    const { names, text, dish, low } = req.body as { names?: unknown; text?: unknown; dish?: unknown; low?: unknown };
    if (dish !== undefined && (typeof dish !== 'string' || !allRecipes().some((r) => r.id === dish))) {
      return res.status(400).json({ error: 'That dish isn’t known.', code: 'VALIDATION_ERROR' });
    }
    const addedFor = typeof dish === 'string' ? `dinner:${dish}` : low === true ? 'low' : null;
    const list = Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string')
      : typeof text === 'string' ? splitItems(text) : [];
    if (!list.length) return res.status(400).json({ error: 'Say what to add.', code: 'VALIDATION_ERROR' });
    const done = addItems(list, who(req), addedFor);
    // "Already got it?": what was just added but bought very recently, for a note with Remove.
    res.json({ ...done, recent: boughtRecently(done.added), ...view() });
  } catch (err) { bad(res, err); }
});

// PATCH /api/shopping/items/:id { ticked?: boolean, name?: string, quantity?, priceCents?, unit? (in the cart, typed in the shop), aisle? (moved in Shop mode), held? ({ store, day } set aside at a shop, or null) }
shoppingRouter.patch('/items/:id', (req: Request, res: Response) => {
  try {
    const { ticked, name, quantity, priceCents, unit, aisle, held } = req.body as { ticked?: unknown; name?: unknown; quantity?: unknown; priceCents?: unknown; unit?: unknown; aisle?: unknown; held?: unknown };
    if (typeof name === 'string') renameItem(id(req), name);
    // Moved to another part of the store in Shop mode: kept for the thing, by its name.
    if (aisle !== undefined) {
      const item = listItems().find((i) => i.id === id(req));
      if (!item) throw new ShoppingError('That item isn’t on the list.');
      setAisle(item.name, aisle);
    }
    if (typeof ticked === 'boolean') tickItem(id(req), ticked, who(req));
    setCart(id(req), { quantity, priceCents, unit });
    if (held !== undefined) setHeld(id(req), held);
    res.json(view());
  } catch (err) { bad(res, err); }
});

// PUT /api/shopping/aisle-order { order: [category × 10] | null }: the household's store's order, or the usual one.
shoppingRouter.put('/aisle-order', (req: Request, res: Response) => {
  try { setAisleOrder((req.body as { order?: unknown })?.order ?? null); res.json(view()); } catch (err) { bad(res, err); }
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
    const draft = await readReceipt(photos, who(req));
    // A line far from its usual price: dearer, cheaper, or misread.
    res.json({ ...draft, items: flagLines(draft.items) });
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

// POST /api/shopping/price-tag { photo: { data: base64, type: 'image/jpeg' } }: the price on a shelf tag or scale
// sticker, read by Claude for Shop mode's cart → { priceCents, unit, quantity }. The photo isn't kept.
shoppingRouter.post('/price-tag', async (req: Request, res: Response) => {
  try {
    const [photo] = checkPhotos([(req.body as { photo?: unknown }).photo]);
    res.json(await readPriceTag(photo, who(req)));
  } catch (err) {
    if (!(err instanceof ReceiptError)) throw err;
    const status = err.reason === 'no_claude' ? 409 : err.reason === 'too_many' || err.reason === 'over_limit' ? 429 : err.reason === 'failed' ? 502 : 400;
    const message = {
      no_claude: 'Reading a price needs the HomeHub plan or your own Claude key: Settings → AI for Chat and voice.',
      over_limit: 'This month’s Claude limit is reached. Type the price instead.',
      too_many: 'That’s a lot of price photos this hour. Type the price instead.',
      not_receipt: 'No price could be read. Take it again, closer, or type it.',
      bad_photo: err.message,
      failed: `The price couldn’t be read: ${err.message} Type it instead.`,
    }[err.reason];
    res.status(status).json({ error: message, code: err.reason.toUpperCase() });
  }
});

// POST /api/shopping/trips { day, store, totalCents, taxCents?, source, items?, bought?, kind?, tipCents? }: Done shopping,
// or a restaurant's bill (kind 'dining': kept for spending, with no items).
shoppingRouter.post('/trips', (req: Request, res: Response) => {
  try {
    const b = req.body as Record<string, unknown>;
    const trip = saveTrip({
      day: b['day'] as string, store: (b['store'] as string | null) ?? null, totalCents: b['totalCents'] as number,
      taxCents: (b['taxCents'] as number | null | undefined) ?? null, source: b['source'] === 'receipt' ? 'receipt' : 'typed',
      ...(b['items'] !== undefined ? { items: b['items'] as never } : {}),
      bought: Array.isArray(b['bought']) ? (b['bought'] as number[]) : [],
      kind: b['kind'] === 'dining' ? 'dining' : 'groceries', tipCents: (b['tipCents'] as number | null | undefined) ?? null,
    }, who(req));
    res.status(201).json({ trip, ...view() });
  } catch (err) { bad(res, err); }
});

// POST /api/shopping/trips/import { trips: [{ day, store, totalCents, taxCents?, kind, tipCents?, items }] }: trips from
// HomeHub Shopping's saved copy (Import a saved list, 2026-12-27). One already here (same day, shop, total, kind and
// lines) is left out, so the same file again adds nothing. Up to 500 at a time. → { added, already }
shoppingRouter.post('/trips/import', (req: Request, res: Response) => {
  try { res.json(importTrips((req.body as Record<string, unknown>)?.['trips'], who(req))); } catch (err) { bad(res, err); }
});

// POST /api/shopping/orders/import { orders: [{ orderRef, day, store, totalCents, taxCents?, kind, items }] }: online
// orders read from a shop's file on the phone (2026-12-24). Groceries in an order are a groceries trip, the rest an
// online one; an order already here is left out. Up to 500 at a time. → { added, already }
shoppingRouter.post('/orders/import', (req: Request, res: Response) => {
  try { res.json(importOrders((req.body as Record<string, unknown>)?.['orders'], who(req))); } catch (err) { bad(res, err); }
});

// GET /api/shopping/products: everything bought, by name, for the item sheet's "Same as…".
shoppingRouter.get('/products', (_req: Request, res: Response) => {
  res.json({ products: listProducts().map((p) => ({ id: p.id, name: p.name })) });
});

// GET /api/shopping/products/:id: the item sheet.
shoppingRouter.get('/products/:id', (req: Request, res: Response) => {
  const p = getProduct(id(req));
  if (!p) return res.status(404).json({ error: 'That item isn’t known.', code: 'NOT_FOUND' });
  res.json({ product: p, history: productHistory(p.id), prices: priceSummary(p.id), rhythm: productRhythm(p.id) });
});

// PATCH /api/shopping/products/:id { name?, yue?, zh?, vi?, category?, keepsDays?, remind? }
shoppingRouter.patch('/products/:id', (req: Request, res: Response) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const change: ProductChange = {};
    for (const k of ['name', 'yue', 'zh', 'vi', 'category', 'keepsDays', 'remind'] as const) if (k in b) (change as Record<string, unknown>)[k] = b[k];
    const p = updateProduct(id(req), change);
    res.json({ product: p, history: productHistory(p.id), prices: priceSummary(p.id), rhythm: productRhythm(p.id) });
  } catch (err) { bad(res, err); }
});

// POST /api/shopping/products/:id/merge { into }: "this is the same as…".
shoppingRouter.post('/products/:id/merge', (req: Request, res: Response) => {
  try {
    const p = mergeProducts(id(req), Number((req.body as { into?: unknown })?.into));
    res.json({ product: p, history: productHistory(p.id), prices: priceSummary(p.id), rhythm: productRhythm(p.id) });
  } catch (err) { bad(res, err); }
});

// POST /api/shopping/products/:id/snooze: "Not yet", not suggested again for half its rhythm.
shoppingRouter.post('/products/:id/snooze', (req: Request, res: Response) => {
  try { snooze(id(req)); res.json(view()); } catch (err) { bad(res, err); }
});

// POST /api/shopping/products/:id/remind { remind: 'yes' | 'never' }: "Don't suggest", or suggest again.
shoppingRouter.post('/products/:id/remind', (req: Request, res: Response) => {
  try { setRemind(id(req), (req.body as { remind?: unknown })?.remind as 'yes' | 'never'); res.json(view()); } catch (err) { bad(res, err); }
});

// GET /api/shopping/dinner: tonight's dinner ideas from what's in the kitchen (family/dinner.ts).
// made: times the family made it lately; favourite; madeToday: the id of today's "We made it", to undo.
shoppingRouter.get('/dinner', (_req: Request, res: Response) => {
  const today = madeToday();
  res.json({ ideas: dinnerIdeas(undefined, 3, undefined, undefined, { keepToday: true }).map((d) => ({
    id: d.recipe.id, en: d.recipe.en, yue: d.recipe.yue, zh: d.recipe.zh, vi: d.recipe.vi, missing: d.missing,
    made: d.made, favourite: d.favourite, madeToday: today.get(d.recipe.id) ?? null, onList: d.onList,
    uses: d.uses.map((u) => ({ productId: u.product.id, name: u.product.name, daysLeft: u.daysLeft, frozen: u.frozen === true })),
  })) });
});

// POST /api/shopping/dinner/:recipeId/made: "We made it". → { id }, to undo.
shoppingRouter.post('/dinner/:recipeId/made', (req: Request, res: Response) => {
  try { res.json({ id: markMade(String(req.params['recipeId']), Number(req.user!.sub)) }); } catch (err) { bad(res, err); }
});

// GET /api/shopping/recipes: the whole recipe book, the family's own first, with what the household has for each
// (family/recipes). canRead: Claude can read and translate a family recipe; me and admin: whose recipes this person
// may change (their own, or all for an administrator).
shoppingRouter.get('/recipes', (req: Request, res: Response) => {
  res.json({ recipes: recipeList(), canRead: canReadRecipes(), me: Number(req.user!.sub), admin: req.user!.role === 'admin' });
});

/** A family recipe's error, as said to the person. */
function recipeBad(res: Response, err: unknown): void {
  if (err instanceof ReceiptError && err.reason === 'bad_photo') { res.status(400).json({ error: err.message, code: 'BAD_PHOTO' }); return; }
  if (!(err instanceof RecipeError)) throw err;
  const status = { bad: 400, not_found: 404, not_yours: 403, no_claude: 409, over_limit: 429, too_many: 429, not_recipe: 422, failed: 502, full: 409 }[err.reason];
  res.status(status).json({ error: err.message, code: err.reason.toUpperCase() });
}
const whoIs = (req: Request): Who => ({ userId: Number(req.user!.sub) || null, admin: req.user!.role === 'admin' });

// POST /api/shopping/recipes/read { lang, text?, photos? }: a family recipe read by Claude into a draft in lang, to
// check before it's kept. Photos as for a receipt; they aren't kept.
shoppingRouter.post('/recipes/read', async (req: Request, res: Response) => {
  try {
    const b = (req.body ?? {}) as { lang?: unknown; text?: unknown; photos?: unknown };
    const lang = LANGS.includes(b.lang as Lang) ? (b.lang as Lang) : 'en';
    const photos = Array.isArray(b.photos) && b.photos.length ? checkPhotos(b.photos) : [];
    res.json({ draft: await readOwnRecipe({ text: typeof b.text === 'string' ? b.text : null, photos }, lang, who(req)) });
  } catch (err) { recipeBad(res, err); }
});

// POST /api/shopping/recipes { draft }: keeps a family recipe, in four languages with Claude. → { id: 'own-N' }.
shoppingRouter.post('/recipes', async (req: Request, res: Response) => {
  try { const id = await saveOwn((req.body as { draft?: unknown })?.draft, whoIs(req)); emitShopping(); res.json({ id }); } catch (err) { recipeBad(res, err); }
});

// GET /api/shopping/recipes/:id/draft?lang=: a family recipe as written in one language, to change it.
shoppingRouter.get('/recipes/:id/draft', (req: Request, res: Response) => {
  const o = ownRecipe(String(req.params['id']));
  if (!o) { res.status(404).json({ error: 'That recipe isn’t here any more.', code: 'NOT_FOUND' }); return; }
  const lang = LANGS.includes(req.query['lang'] as Lang) ? (req.query['lang'] as Lang) : o.sourceLang;
  res.json({ draft: draftOf(o, lang) });
});

// PUT /api/shopping/recipes/:id { draft }: changes a family recipe (whoever added it, or an administrator).
shoppingRouter.put('/recipes/:id', async (req: Request, res: Response) => {
  try { const id = await saveOwn((req.body as { draft?: unknown })?.draft, whoIs(req), String(req.params['id'])); emitShopping(); res.json({ id }); } catch (err) { recipeBad(res, err); }
});

// DELETE /api/shopping/recipes/:id: deletes a family recipe (whoever added it, or an administrator).
shoppingRouter.delete('/recipes/:id', (req: Request, res: Response) => {
  try { deleteOwn(String(req.params['id']), whoIs(req)); emitShopping(); res.json({ ok: true }); } catch (err) { recipeBad(res, err); }
});

// GET /api/shopping/dinner/:recipeId/recipe: how to make a dish, in four languages, with what the household has for
// it (family/recipes). 404 for a dish with no recipe.
shoppingRouter.get('/dinner/:recipeId/recipe', (req: Request, res: Response) => {
  const view = recipeView(String(req.params['recipeId']));
  if (!view) { res.status(404).json({ error: 'No recipe for that dish.', code: 'NOT_FOUND' }); return; }
  const made = madeToday().get(view.id) ?? null;
  res.json({ ...view, madeToday: made });
});

// DELETE /api/shopping/dinner/made/:id: undo "We made it".
shoppingRouter.delete('/dinner/made/:id', (req: Request, res: Response) => {
  try { unmarkMade(id(req)); res.json({ ok: true }); } catch (err) { bad(res, err); }
});

// GET /api/shopping/running-low: what's at or past its usual gap, for the Dashboard's one line.
shoppingRouter.get('/running-low', (_req: Request, res: Response) => {
  res.json({ items: runningOut().map((d) => ({ productId: d.productId, name: d.name, every: d.every, since: d.since })) });
});

// GET /api/shopping/use-soon: fresh food to eat first, for the Dashboard's card, and what's in the freezer.
shoppingRouter.get('/use-soon', (_req: Request, res: Response) => { res.json({ items: useSoon(), freezer: freezer() }); });

// GET /api/shopping/freezer: what's in the freezer, a line a product, the longest in first.
shoppingRouter.get('/freezer', (_req: Request, res: Response) => { res.json({ freezer: freezer() }); });

// POST /api/shopping/fresh/freeze { ids }: several into the freezer at once, each from the day it was bought.
shoppingRouter.post('/fresh/freeze', (req: Request, res: Response) => {
  try {
    const ids = (req.body as { ids?: unknown })?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every((i) => Number.isInteger(i))) throw new ShoppingError('ids is a list of items.');
    freezeAll(ids as number[]);
    res.json({ items: useSoon(), freezer: freezer() });
  } catch (err) { bad(res, err); }
});

// POST /api/shopping/fresh/:id { done: 'used' | 'wasted' | 'frozen' | 'thawed' | null, day? }: Used, Thrown out,
// In the freezer (from the day bought, or day), Taken out of the freezer, or Undo.
shoppingRouter.post('/fresh/:id', (req: Request, res: Response) => {
  try {
    const b = (req.body ?? {}) as { done?: unknown; day?: unknown };
    markFresh(id(req), b.done === undefined ? null : b.done as FreshDone | null, undefined, typeof b.day === 'string' ? b.day : undefined);
    res.json({ items: useSoon(), freezer: freezer() });
  } catch (err) { bad(res, err); }
});

// GET /api/shopping/reminder, PUT { on?, at?, lang? }: the afternoon use-soon reminder on the speakers (off by default).
shoppingRouter.get('/reminder', (_req: Request, res: Response) => { const { lastDay: _, ...r } = getUseSoonReminder(); res.json(r); });
shoppingRouter.put('/reminder', (req: Request, res: Response) => {
  try { const { lastDay: _, ...r } = setUseSoonReminder(req.body); res.json(r); } catch (err) { bad(res, err); }
});

// GET /api/shopping/spending?month=YYYY-MM
shoppingRouter.get('/spending', (req: Request, res: Response) => {
  try {
    const month = spending(typeof req.query['month'] === 'string' ? req.query['month'] : undefined);
    // What was thrown out that month, from Use soon: shown only once there's any.
    // On pace for…: only for the month we're in, once there's enough to compare with (null until then).
    const today = dayKey(new Date());
    res.json({ ...month, thrownOut: thrownOut(month.month), pace: month.month === today.slice(0, 7) ? spendingPace(today) : null });
  } catch (err) { bad(res, err); }
});

// DELETE /api/shopping/trips/:id
shoppingRouter.delete('/trips/:id', (req: Request, res: Response) => {
  deleteTrip(id(req));
  res.status(204).end();
});
