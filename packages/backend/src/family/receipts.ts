/**
 * Reading a shopping receipt from photos, with Claude (the HomeHub plan, or the household's own key): the shop, the
 * day, the total and tax, and each item with its price and kind, in plain words ("KRO 2% MLK GL": "Milk, 2%,
 * gallon"), and which of the shopping list's items were bought. The household checks it on the Shopping page
 * before anything is saved (family/shopping.ts saveTrip).
 *
 * The photos go to Claude to be read and aren't kept, here or by the relay. Card numbers, member numbers and
 * names on the receipt aren't asked for, and aren't kept.
 */
import { aiMode, anthropicOptions, CLAUDE_MODEL, claudeErrorText, explainKey, overLimit, recordClaudeFailure, recordClaudeUse } from '../nlp/ai-choice';
import { logger } from '../logger';
import { dayKey } from './checkin';
import { hintOf, unitOf, type ProductHint, type Unit } from './products';
import { CATEGORIES, cleanName, listItems, type Category, type TripKind } from './shopping';

export class ReceiptError extends Error {
  constructor(readonly reason: 'no_claude' | 'over_limit' | 'too_many' | 'not_receipt' | 'bad_photo' | 'failed', message: string = reason) { super(message); }
}

export interface Photo { data: string; type: string }
export interface ReceiptLine {
  name: string; priceCents: number; quantity: number | null; category: Category; listItemId: number | null;
  /** What the thing is, whatever the receipt calls it (family/products.ts); null for savings and fees. */
  product: ProductHint | null;
  unit: Unit | null;
}
export interface ReceiptDraft {
  /** dining: a restaurant's bill, with no items: kept for spending only. */
  kind: TripKind;
  store: string | null;
  day: string | null;
  totalCents: number | null;
  taxCents: number | null;
  tipCents: number | null;
  items: ReceiptLine[];
  /** List items bought, by id: those the receipt's lines are. */
  bought: number[];
}

export const RECEIPT_LIMITS = { photos: 4, photoBytes: 1_200_000, totalBytes: 3_200_000, perHour: 20 };
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HOUR_MS = 3_600_000;
const asked = new Map<string, number[]>();

/** For tests. */
export function forgetReceiptAsks(): void { asked.clear(); }

function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= RECEIPT_LIMITS.perHour) { asked.set(who, recent); return false; }
  asked.set(who, [...recent, now]);
  return true;
}

/** Whether receipts can be read here: Claude through the plan or the household's own key. */
export const canReadReceipts = (): boolean => !!explainKey();

/** The photos as sent: base64 JPEG, PNG or WebP, a few, not too big. */
export function checkPhotos(raw: unknown): Photo[] {
  if (!Array.isArray(raw) || !raw.length) throw new ReceiptError('bad_photo', 'Add a photo of the receipt.');
  if (raw.length > RECEIPT_LIMITS.photos) throw new ReceiptError('bad_photo', `Use at most ${RECEIPT_LIMITS.photos} photos.`);
  let total = 0;
  return raw.map((p) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const type = String(o['type'] ?? '');
    const data = typeof o['data'] === 'string' ? o['data'].replace(/^data:[^,]*,/, '') : '';
    if (!PHOTO_TYPES.has(type) || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new ReceiptError('bad_photo', 'A photo couldn’t be read. Take it again.');
    const bytes = Math.floor(data.length * 3 / 4);
    total += bytes;
    if (bytes > RECEIPT_LIMITS.photoBytes || total > RECEIPT_LIMITS.totalBytes) throw new ReceiptError('bad_photo', 'The photos are too big.');
    return { data, type };
  });
}

export const RECEIPT_SYSTEM = `You read shopping receipts for a household's spending records. The photos are of one receipt, in order from top to bottom; where they overlap, count each line once.

Fill in:
- kind: "dining" for a bill for food or drink made to eat now: a restaurant, café, bar, bubble tea or coffee shop, food truck, takeout or food delivery. "groceries" for anything else: supermarkets, markets, bakeries, pharmacies, hardware and other shops.
- For dining: store is the restaurant's name; date; total is what was paid, with the tip when one is printed or written in; tax; tip, or null; and items stays empty.
- store: the shop's name as people say it ("Kroger", "Costco", "H Mart"), or null.
- date: the day of the purchase as YYYY-MM-DD, or null if it isn't printed.
- total: the amount paid, after tax and savings. tax: the sales tax, or null.
- items: every item bought, in the receipt's order. name: what it is in plain everyday words, short, with the brand only when it matters, spelling out the receipt's abbreviations ("KRO 2% MLK GL" is "Milk, 2%, gallon"; "PRVT SEL CHKN THGH" is "Chicken thighs"). Write a name in the language the receipt prints it in. price: what was paid for that line, after any discount printed for it; a discount or coupon that can't be tied to one item is its own line named "Savings", with a negative price. quantity: how many or how much, when printed, else null. category: produce (fruit, vegetables, herbs), meat (meat, poultry, fish, seafood, tofu), dairy (milk, cheese, yogurt, eggs, butter), bakery (bread, cakes), pantry (rice, noodles, flour, sauces, oil, canned and dried food, spices), frozen, snacks (snacks, sweets, drinks, coffee, tea), household (cleaning, paper goods, kitchen and home things), personal (toiletries, medicine, baby and pet things), other (deposits, bag fees, anything else).
- product: what the thing is, so the same thing is known whatever each shop calls it. slug: plain English, singular, lower case, no brand, size, weight or packaging, but keeping what makes it a different thing ("milk" for 2% or whole milk in any size; "oat milk" isn't "milk"; "chicken thigh"; "bok choy"; "jasmine rice"; "soy sauce"). yue: its everyday name in Cantonese, in traditional characters (牛奶, 白菜, 豉油). zh: in Mandarin, in simplified characters (牛奶, 白菜, 酱油). vi: in Vietnamese (sữa, cải thìa, nước tương). keeps_days: for fresh food, about how many days it keeps once bought, stored as people usually store it (leafy greens 4, herbs 5, tofu 5, fresh fish 2, fresh meat 3, berries 4, bananas 5, milk 10, yogurt 14, eggs 28, bread 5, hard cheese 30); null for food that keeps (frozen, canned, dried, rice, noodles, sauces, snacks) and for anything that isn't food. product is null for a line that isn't a thing bought: savings, deposits, bag fees, a line printed only as a department.
- unit: "lb", "kg" or "oz" when it was sold by weight, "each" when by count, else null.
- list_item_id: when a line is clearly the same thing as an item on the household's shopping list (given below), that item's id; else null. Never the same id twice.
- tip: for dining, the tip when printed or written in, else null. null for groceries.
- is_receipt: false if the photos aren't a shopping receipt or a restaurant's bill, or are too blurred or cut off to read; then leave items empty.

Reading the lines:
- A price is printed on the same line as its item's name. A weight or count line ("3.23 lb @ $2.39/lb", "2 @ $1.19 each") isn't an item: it belongs to the item whose price it multiplies out to (3.23 × 2.39 = 7.72), which some shops print below that item and some above it. Use it for quantity.
- Every priced line is an item, even one printed only as a department ("PRODUCE", "GROCERY"); keep it, named as printed.
- Before answering, add up the items: they should come to the subtotal before tax (the total less the tax). If they don't, read the lines again for a price that was missed or put on the wrong item.

Leave out the subtotal, tax and total lines, payments, change, card numbers, member or loyalty numbers, barcodes, and any person's name, phone number or address. Don't guess a price you can't read: leave that item out.`;

export const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    is_receipt: { type: 'boolean' },
    kind: { type: 'string', enum: ['groceries', 'dining'] },
    tip: { type: ['number', 'null'] },
    store: { type: ['string', 'null'] },
    date: { type: ['string', 'null'] },
    total: { type: ['number', 'null'] },
    tax: { type: ['number', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          price: { type: 'number' },
          quantity: { type: ['number', 'null'] },
          category: { type: 'string', enum: [...CATEGORIES] },
          list_item_id: { type: ['integer', 'null'] },
          product: {
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                properties: {
                  slug: { type: 'string' },
                  yue: { type: ['string', 'null'] },
                  zh: { type: ['string', 'null'] },
                  vi: { type: ['string', 'null'] },
                  keeps_days: { type: ['integer', 'null'] },
                },
                required: ['slug', 'yue', 'zh', 'vi', 'keeps_days'],
                additionalProperties: false,
              },
            ],
          },
          unit: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['lb', 'kg', 'oz', 'each'] }] },
        },
        required: ['name', 'price', 'quantity', 'category', 'list_item_id', 'product', 'unit'],
        additionalProperties: false,
      },
    },
  },
  required: ['is_receipt', 'kind', 'tip', 'store', 'date', 'total', 'tax', 'items'],
  additionalProperties: false,
} as const;

type Client = { messages: { create: (body: any) => Promise<any> } };

const toCents = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : NaN;
  return Number.isFinite(n) && Math.abs(n) < 100_000 ? Math.round(n * 100) : null;
};

/** Reads the receipt in these photos. `who`: the person asking, for the hourly limit. */
export async function readReceipt(photos: Photo[], who: string, opts: { client?: Client; now?: Date } = {}): Promise<ReceiptDraft> {
  const apiKey = explainKey();
  if (!apiKey && !opts.client) throw new ReceiptError('no_claude');
  // The plan's cap is the relay's to keep; the household's own limit is for its own key.
  if (aiMode() !== 'plan' && overLimit()) throw new ReceiptError('over_limit');
  if (!allowed(who)) throw new ReceiptError('too_many');

  const list = listItems().map((i) => ({ id: i.id, name: i.name }));
  const now = opts.now ?? new Date();
  const ask = [
    `Today is ${dayKey(now)}. Amounts are in US dollars.`,
    list.length ? `The household's shopping list: ${JSON.stringify(list)}` : 'The household’s shopping list is empty.',
  ].join('\n');

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // A long receipt takes a while to write out; nobody is waiting at a speaker, so no retry on top.
  const client: Client = opts.client ?? new Anthropic({ ...anthropicOptions(apiKey!), timeout: 90_000, maxRetries: 0 });
  let res: any;
  const t0 = Date.now();
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL,
      // Haiku 5.5 thinks first (about 2,000 tokens for 30 lines), then writes out every line.
      max_tokens: 16_000,
      system: RECEIPT_SYSTEM,
      messages: [{
        role: 'user',
        content: [
          ...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } })),
          { type: 'text', text: ask },
        ],
      }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: RECEIPT_SCHEMA } },
    });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    logger.warn({ status: e.status, err: e.message }, 'Receipt not read');
    recordClaudeFailure(claudeErrorText(e.status, e.message ?? ''));
    throw new ReceiptError('failed', claudeErrorText(e.status, e.message ?? ''));
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') {
    throw new ReceiptError('failed', res.stop_reason === 'max_tokens' ? 'The receipt is too long to read at once. Try fewer photos at a time.' : 'Claude couldn’t read it.');
  }
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let got: Record<string, unknown>;
  try { got = JSON.parse(text); } catch { throw new ReceiptError('failed', 'Claude’s answer couldn’t be read.'); }
  const draft = draftFrom(got, list.map((i) => i.id), now);
  logger.info({ ms: Date.now() - t0, photos: photos.length, kind: draft.kind, items: draft.items.length, bought: draft.bought.length }, 'Receipt read');
  return draft;
}

/** Claude's product for a line, as products.ts takes it: keeps_days is keepsDays there. */
function productHint(raw: unknown): ProductHint | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  return hintOf({ slug: o['slug'], yue: o['yue'], zh: o['zh'], vi: o['vi'], keepsDays: o['keeps_days'] });
}

/** What Claude read, checked: only real list ids, each once; a sensible day; amounts in cents. */
export function draftFrom(got: Record<string, unknown>, listIds: number[], now = new Date()): ReceiptDraft {
  if (got['is_receipt'] !== true) throw new ReceiptError('not_receipt');
  const kind: TripKind = got['kind'] === 'dining' ? 'dining' : 'groceries';
  const ids = new Set(listIds);
  const used = new Set<number>();
  const items: ReceiptLine[] = [];
  // A restaurant's dishes aren't kept: nothing for prices, the kitchen or the list.
  for (const raw of kind === 'groceries' && Array.isArray(got['items']) ? got['items'].slice(0, 200) : []) {
    const i = (raw ?? {}) as Record<string, unknown>;
    const name = cleanName(String(i['name'] ?? ''));
    const priceCents = toCents(i['price']);
    if (!name || priceCents === null) continue;
    const id = Number(i['list_item_id']);
    const listItemId = Number.isInteger(id) && ids.has(id) && !used.has(id) ? id : null;
    if (listItemId !== null) used.add(listItemId);
    const q = Number(i['quantity']);
    items.push({
      name, priceCents,
      quantity: i['quantity'] !== null && Number.isFinite(q) && q > 0 && q < 10_000 ? q : null,
      category: CATEGORIES.includes(i['category'] as Category) ? (i['category'] as Category) : 'other',
      listItemId,
      product: productHint(i['product']),
      unit: unitOf(i['unit']),
    });
  }
  if (kind === 'groceries' && !items.length) throw new ReceiptError('not_receipt');
  // A day printed on it, not after tomorrow (time zones) and not years ago (a misread year).
  const date = typeof got['date'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(got['date']) && !Number.isNaN(Date.parse(got['date'])) ? got['date'] : null;
  const latest = dayKey(new Date(now.getTime() + 86_400_000));
  const earliest = dayKey(new Date(now.getTime() - 366 * 86_400_000));
  const store = typeof got['store'] === 'string' && got['store'].trim() ? got['store'].trim().slice(0, 60) : null;
  const total = toCents(got['total']);
  const tax = toCents(got['tax']);
  const tip = kind === 'dining' ? toCents(got['tip']) : null;
  if (kind === 'dining' && (total === null || total <= 0)) throw new ReceiptError('not_receipt');
  return {
    kind,
    store,
    day: date && date <= latest && date >= earliest ? date : null,
    totalCents: total !== null && total >= 0 ? total : null,
    taxCents: tax !== null && tax >= 0 ? tax : null,
    tipCents: tip !== null && tip >= 0 ? tip : null,
    items,
    bought: [...used],
  };
}
