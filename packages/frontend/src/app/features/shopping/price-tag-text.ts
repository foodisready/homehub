/**
 * A price from the text read off a photo on the phone itself (2026-12-21), for Shop mode's 📷 when Claude can't be
 * asked: the shopping try-out, a HomeHub without the plan or a Claude key, or no signal. The reader (price-reader.ts,
 * Tesseract) gives each line of text and how tall it is; the shelf price is the biggest, so it wins over the small
 * "unit price" printed for comparing, and a sale price over the regular one beside it. A scale's sticker gives its
 * price per pound and the weight.
 */
import type { CartUnit } from './shopping-logic';

export interface ReadLine { text: string; height: number }
export interface ReadPrice { priceCents: number; unit: CartUnit; quantity: number | null }

const UNIT_WORD: Record<string, CartUnit> = { lb: 'lb', lbs: 'lb', pound: 'lb', kg: 'kg', oz: 'oz', ea: 'each', each: 'each' };
/** The unit just after a price: "/lb", "per lb", "lb", "ea". */
const UNIT_AFTER = /^\s*(?:\/|per\s+|a\s+)?\s*(lbs?|pound|kg|oz|ea|each)\b/i;
const OLD_PRICE = /\b(?:reg(?:ular)?|was|orig(?:inal)?|you\s+save|save|list)\b/i;
const COMPARE = /\bunit\s+price\b/i;

const cents = (n: number) => Math.round(n * 100);
const sane = (c: number) => c >= 1 && c <= 100_000;

/** "4.91" → 491, "$3 99" → 399, "399" (cents printed small) → 399. */
function amount(raw: string, withDollar: boolean): number | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  let m = /^(\d{1,4})[.,](\d{2})$/.exec(t);
  if (m) return Number(m[1]) * 100 + Number(m[2]);
  m = /^(\d{1,3}) (\d{2})$/.exec(t);
  if (m) return Number(m[1]) * 100 + Number(m[2]);
  m = /^(\d{3,4})$/.exec(t);
  if (m && withDollar) return Number(m[1]);
  m = /^(\d{1,3})$/.exec(t);
  if (m && withDollar) return Number(m[1]) * 100;
  return null;
}

/**
 * A line as the reader got it, with its usual slips in big print put right: "S" or "§" for "$", "Ib" or "1b" for
 * "lb", and a price broken up by stray marks ("S 1 [| 2 9" is $129, which `amount` reads as $1.29).
 */
export function tidyLine(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim()
    .replace(/(?<![A-Za-z])[I1l|]b(s?)\b/g, 'lb$1')
    .replace(/(^|\s)[S§](?=\s*\d)/g, '$1$$');
  const m = /^([$])?\s*([\d\s|[\]()'’:;.,]*\d[\d\s|[\]()'’:;.,]*?)\s*((?:\/|per\s+)?\s*(?:lbs?|kg|oz|ea|each))?\s*$/i.exec(t);
  if (m && /\d.*[\s|[\]()'’:;].*\d/.test(m[2])) {
    const digits = m[2].replace(/[^\d.,]/g, '');
    t = `${m[1] ?? ''}${digits}${m[3] ? ' ' + m[3].trim() : ''}`;
  }
  // A price line ("$ 1 LJ 2 9 per lb"): short marks between its digits are the point or the reader's noise.
  const p = /^\$\s*(.*?)\s*((?:\/|per\s+)?\s*(?:lbs?|kg|oz|ea|each))?\s*$/i.exec(t);
  if (p && /\d.*\s.*\d/.test(p[1]) && p[1].split(' ').every((w) => /^[\d.,]+$/.test(w) || (w.length <= 2 && !/\d/.test(w)))) {
    t = '$' + p[1].replace(/[^\d.,]/g, '') + (p[2] ? ' ' + p[2].trim() : '');
  }
  return t.replace(/[|]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** What the price is, from the lines read off the photo; null when none can be found. */
export function priceFromLines(lines: readonly ReadLine[]): ReadPrice | null {
  const ls = lines.map((l) => ({ text: tidyLine(l.text), height: l.height })).filter((l) => l.text);
  const all = ls.map((l) => l.text).join('\n');

  // A scale's sticker: the weight, and the price per pound (or what it came to, divided by the weight).
  const wt = /\b(?:net\s*wt\.?|net\s*weight|wt\.?|weight)\s*:?\s*(\d{1,2}(?:[.,]\d{1,3})?)\s*(lbs?|kg|oz)\b/i.exec(all);
  if (wt) {
    const qty = Number(wt[1].replace(',', '.'));
    const unit = UNIT_WORD[wt[2].toLowerCase()];
    const per = /(?:\$\s*\/\s*(lb|kg)|(?:price|unit)\s*(?:\/|per)\s*(lb|kg)|per\s*(lb|kg))\s*:?\s*\$?\s*(\d{1,3}[.,]\d{2})/i.exec(all);
    if (per && qty > 0) {
      const u = UNIT_WORD[(per[1] ?? per[2] ?? per[3]).toLowerCase()];
      const c = amount(per[4], false);
      if (c !== null && sane(c)) return { priceCents: c, unit: u, quantity: u === unit ? Math.round(qty * 100) / 100 : null };
    }
    const total = /\b(?:total\s*price|total|price|amount)\s*:?\s*\$?\s*(\d{1,3}[.,]\d{2})/i.exec(all);
    const t = total ? amount(total[1], false) : null;
    if (t !== null && qty > 0 && unit !== 'each') {
      const c = Math.round(t / qty);
      if (sane(c)) return { priceCents: c, unit, quantity: Math.round(qty * 100) / 100 };
    }
  }

  // "2 for $5", "3/$10": one of them.
  for (const l of [...ls].sort((a, b) => b.height - a.height)) {
    const m = /\b(\d{1,2})\s*(?:for|\/)\s*\$\s*(\d{1,3}(?:[.,]\d{2})?)\b/i.exec(l.text) ?? /\b(\d{1,2})\s+for\s+\$?\s*(\d{1,3}(?:[.,]\d{2})?)\b/i.exec(l.text);
    if (m && Number(m[1]) >= 2) {
      const whole = amount(m[2], true);
      if (whole !== null) { const c = Math.round(whole / Number(m[1])); if (sane(c)) return { priceCents: c, unit: 'each', quantity: null }; }
    }
  }

  // Every price on the tag, with how tall it's printed and the unit after it.
  interface Found { cents: number; height: number; unit: CartUnit | null; old: boolean; compare: boolean; sure: boolean }
  const found: Found[] = [];
  ls.forEach((l, k) => {
    const re = /(\$\s*)?(\d{1,4}[.,]\d{2}|\d{1,3} \d{2}(?!\d)|\d{1,4})(?![\d.,%])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(l.text))) {
      const dollar = !!m[1];
      const bare = /^\d+$/.test(m[2]);
      // A bare number only counts as a price with a $ before it, or alone on the line in big print (cents printed small).
      const alone = l.text.replace(/[$\s]/g, '') === m[2].replace(/\s/g, '');
      const c = amount(m[2], dollar || alone);
      if (c === null || !sane(c) || (bare && !dollar && !alone)) continue;
      const after = l.text.slice(m.index + m[0].length);
      const next = ls[k + 1]?.text ?? '';
      const u = UNIT_AFTER.exec(after) ?? (next.length <= 8 ? UNIT_AFTER.exec(next) : null);
      found.push({ cents: c, height: l.height, unit: u ? UNIT_WORD[u[1].toLowerCase()] : null, old: OLD_PRICE.test(l.text), compare: COMPARE.test(l.text) || (u?.[1].toLowerCase() === 'oz' && !dollar), sure: dollar || !bare });
    }
  });
  const pick = found.filter((f) => !f.old && !f.compare);
  const from = pick.length ? pick : found.filter((f) => !f.compare).length ? found.filter((f) => !f.compare) : found;
  if (!from.length) return null;
  from.sort((a, b) => b.height - a.height || Number(b.sure) - Number(a.sure) || a.cents - b.cents);
  const best = from[0];
  return { priceCents: best.cents, unit: best.unit ?? 'each', quantity: null };
}
