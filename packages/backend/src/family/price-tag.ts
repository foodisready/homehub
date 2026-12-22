/**
 * A price from a photo in the shop, with Claude: a shelf tag, a sign or a scale's sticker, read into what one costs
 * (or a pound, ounce or kilogram) for Shop mode's cart, and the thing's name, for scanning a tag to add something
 * that isn't on the list (2026-12-22). The photo goes to Claude to be read and isn't kept.
 */
import { aiMode, anthropicOptions, CLAUDE_MODEL, claudeErrorText, explainKey, overLimit, recordClaudeFailure, recordClaudeUse } from '../nlp/ai-choice';
import { logger } from '../logger';
import { ReceiptError, type Photo } from './receipts';
import { CART_UNITS, type CartUnit } from './shopping';

export interface PriceTag {
  /** One's price, or a pound's, ounce's or kilogram's (unit). */
  priceCents: number;
  unit: CartUnit;
  /** How much a scale's sticker weighed, in unit; null for a shelf tag. */
  quantity: number | null;
  /** The thing's name as the tag gives it, in plain words ("Organic bananas"); null when it gives none. */
  name: string | null;
}

export const PRICE_TAG_PER_HOUR = 60;
const HOUR_MS = 3_600_000;
const asked = new Map<string, number[]>();

/** For tests. */
export function forgetPriceTagAsks(): void { asked.clear(); }

function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= PRICE_TAG_PER_HOUR) { asked.set(who, recent); return false; }
  asked.set(who, [...recent, now]);
  return true;
}

export const PRICE_TAG_SYSTEM = `You read a price in a shop from a photo, for a shopper keeping track of what their cart costs. The photo is of a shelf tag, a sign, a price sticker or a scale's label. Amounts are in US dollars.

Fill in:
- price: what the shopper pays, for one or for one unit of weight.
  - Something sold by weight (loose fruit and vegetables, meat, fish, bulk food): its price per pound, ounce or kilogram, with unit "lb", "oz" or "kg" as the tag says it.
  - A packaged thing or one sold by count: what one costs, with unit "each". Not the small "unit price" printed for comparing ($0.25/oz, $1.10 per 100 g) when a price for the whole package is shown.
  - A deal for several ("2 for $5", "3/$10"): the price of one (2.50), unit "each".
  - A sale or member price shown beside the regular one: the lower price.
- quantity: for a scale's label that prints a weight ("NET WT 1.23 LB"), that weight in unit; else null.
- name: what the thing is, from the tag's words, as a shopper would write it on a list: plain words with a capital first letter, abbreviations written out when they're clear ("ORG BNNA" is "Organic bananas", "KRGR 2% MLK GAL" is "2% milk, gallon"), with the brand only when it's part of what it is. Not the store's words (sale, unit price, item numbers). null if the tag doesn't say what it is.
- is_price: false if no price can be read in the photo; then price is 0.`;

export const PRICE_TAG_SCHEMA = {
  type: 'object',
  properties: {
    is_price: { type: 'boolean' },
    price: { type: 'number' },
    unit: { type: 'string', enum: [...CART_UNITS] },
    quantity: { type: ['number', 'null'] },
    name: { type: ['string', 'null'] },
  },
  required: ['is_price', 'price', 'unit', 'quantity', 'name'],
  additionalProperties: false,
} as const;

type Client = { messages: { create: (body: any) => Promise<any> } };

/** What Claude read, checked: a price from 1¢ to $1,000, a known unit, a sensible weight, a name of 60 letters at most. */
export function tagFrom(got: Record<string, unknown>): PriceTag {
  const price = Number(got['price']);
  if (got['is_price'] !== true || !Number.isFinite(price) || price <= 0 || price > 1000) throw new ReceiptError('not_receipt');
  const unit = CART_UNITS.includes(got['unit'] as CartUnit) ? (got['unit'] as CartUnit) : 'each';
  const q = Number(got['quantity']);
  const quantity = unit !== 'each' && got['quantity'] !== null && Number.isFinite(q) && q >= 0.01 && q <= 99 ? Math.round(q * 100) / 100 : null;
  const said = typeof got['name'] === 'string' ? got['name'].replace(/\s+/g, ' ').trim().slice(0, 60).trim() : '';
  return { priceCents: Math.round(price * 100), unit, quantity, name: said || null };
}

/** Reads the price in this photo. `who`: the person asking, for the hourly limit. */
export async function readPriceTag(photo: Photo, who: string, opts: { client?: Client } = {}): Promise<PriceTag> {
  const apiKey = explainKey();
  if (!apiKey && !opts.client) throw new ReceiptError('no_claude');
  if (aiMode() !== 'plan' && overLimit()) throw new ReceiptError('over_limit');
  if (!allowed(who)) throw new ReceiptError('too_many');

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client: Client = opts.client ?? new Anthropic({ ...anthropicOptions(apiKey!), timeout: 45_000, maxRetries: 0 });
  let res: any;
  const t0 = Date.now();
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 1_000,
      system: PRICE_TAG_SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: photo.type, data: photo.data } }, { type: 'text', text: 'The price, please.' }] }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PRICE_TAG_SCHEMA } },
    });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    logger.warn({ status: e.status, err: e.message }, 'Price tag not read');
    recordClaudeFailure(claudeErrorText(e.status, e.message ?? ''));
    throw new ReceiptError('failed', claudeErrorText(e.status, e.message ?? ''));
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new ReceiptError('failed', 'Claude couldn’t read it.');
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let got: Record<string, unknown>;
  try { got = JSON.parse(text); } catch { throw new ReceiptError('failed', 'Claude’s answer couldn’t be read.'); }
  const tag = tagFrom(got);
  logger.info({ ms: Date.now() - t0, unit: tag.unit, weighed: tag.quantity !== null }, 'Price tag read');
  return tag;
}
