/**
 * The freezer, by voice and in Chat (family/use-soon.ts keeps it): "what's in the freezer?", 冰格有咩？; "I put the
 * pork belly in the freezer", 豬腩放咗入冰格; "I took the chicken out of the freezer", 我攞咗雞出嚟解凍. Marked
 * straight away, as the Use soon card's buttons are, since it's undone in a tap there.
 *
 * Only what was bought (on a receipt or Done shopping) can be marked. What goes in is counted from the day it was
 * bought; what comes out is fresh again for THAWED_KEEPS days.
 */
import { getDb } from '../db';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { dayKey } from './checkin';
import { langOf } from './page';
import { getProduct, findProduct, type Product } from './products';
import { nameIn } from './restock';
import { sameKey, type ShoppingAnswer } from './shopping';
import { freezeAll, freezer, markFresh, THAWED_KEEPS } from './use-soon';

export type FreezerSay = { op: 'ask'; lang: Lang } | { op: 'put' | 'took'; lang: Lang; items: string[]; sure: boolean };

const F_ZH = '(?:冰格|冷凍室|冷冻室|冷凍庫|冷冻库|冷凍櫃|冷冻柜|冰櫃|冰柜)';
const IN_ZH = '(?:度|裡|里|入面|裡面|里面)?';
const WHO_ZH = '(?:我|我哋|我們|我们|阿媽|阿妈|媽媽|妈妈)?(?:已經|已经|頭先|头先|啱啱|刚刚|剛剛|啱|刚)?';
const THAW_ZH = '(?:解凍|解冻|退冰|化雪)';
const OUT_ZH = '出(?:嚟|来|來)?';
const TAKE_ZH = '(?:攞|拎|拿|取)(?:咗|了|左)?';
const F_VI = '(?:tủ\\s+(?:đông|đá)|ngăn\\s+(?:đá|đông))';
const WHO_VI = '(?:(?:tôi|mình|em|anh|chị|mẹ|bọn\\s+tôi|chúng\\s+tôi|nhà\\s+mình)\\s+)?(?:đã\\s+|vừa\\s+|mới\\s+)?';

const EN: [FreezerSay['op'], RegExp, boolean][] = [
  ['put', /^(?:i|we)\s+(?:just\s+|already\s+)?(?:put|froze|have\s+put|['’]ve\s+put|have\s+frozen|['’]ve\s+frozen)\s+(.+?)\s+in(?:to)?\s+the\s+freezer$/i, true],
  ['put', /^(?:the\s+)?(.+?)\s+(?:is|are|went|['’]s|['’]re)\s+(?:already\s+)?in(?:to)?\s+the\s+freezer$/i, true],
  ['put', /^(?:put|mark)\s+(.+?)\s+(?:as\s+)?in(?:to)?\s+the\s+freezer$/i, true],
  ['put', /^(?:i|we)\s+(?:just\s+|already\s+)?(?:froze|have\s+frozen|['’]ve\s+frozen)\s+(.+)$/i, false],
  ['took', /^(?:i|we)\s+(?:just\s+)?(?:took|have\s+taken|['’]ve\s+taken|got|pulled)\s+(.+?)\s+out\s+of\s+the\s+freezer(?:\s+to\s+(?:thaw|defrost))?$/i, true],
  ['took', /^(?:i|we)\s+(?:just\s+)?(?:took|have\s+taken|['’]ve\s+taken|got|pulled)\s+(.+?)\s+out\s+to\s+(?:thaw|defrost)$/i, true],
  ['took', /^(?:i|we)(?:['’]m|['’]re|\s+am|\s+are)\s+(?:thawing|defrosting)\s+(.+)$/i, true],
  ['took', /^(?:i|we)\s+(?:just\s+)?(?:thawed|defrosted)\s+(.+)$/i, true],
  ['took', /^take\s+(.+?)\s+out\s+of\s+the\s+freezer$/i, true],
];
const ZH: [FreezerSay['op'], RegExp, boolean][] = [
  ['put', new RegExp(`^${WHO_ZH}(?:將|将|把)?(.+?)(?:放|擺|摆|收|塞|雪)(?:咗|了|左)?(?:入|進|进|喺|在|到)(?:咗|了)?${F_ZH}${IN_ZH}(?:了|喇|啦|嘞)?$`, 'u'), true],
  ['put', new RegExp(`^(.+?)(?:已經|已经)?(?:喺|在|放咗喺|放了在|放在)${F_ZH}${IN_ZH}(?:了|喇|啦|嘞)?$`, 'u'), true],
  ['put', new RegExp(`^${WHO_ZH}雪(?:咗|左)(.+)$`, 'u'), false],
  ['put', new RegExp(`^${WHO_ZH}(?:把|將|将)(.+?)(?:冻|凍)(?:起来|起來)(?:了)?$`, 'u'), true],
  ['took', new RegExp(`^${WHO_ZH}(?:將|将|把)?(.+?)(?:由|從|从)${F_ZH}${TAKE_ZH}${OUT_ZH}${THAW_ZH}?(?:咗|了)?$`, 'u'), true],
  ['took', new RegExp(`^${WHO_ZH}(?:由|從|从)${F_ZH}${TAKE_ZH}(.+?)${OUT_ZH}${THAW_ZH}?(?:咗|了)?$`, 'u'), true],
  ['took', new RegExp(`^${WHO_ZH}${TAKE_ZH}(.+?)${OUT_ZH}${THAW_ZH}(?:咗|了)?$`, 'u'), true],
  ['took', new RegExp(`^${WHO_ZH}(?:將|将|把)(.+?)${TAKE_ZH}${OUT_ZH}${THAW_ZH}(?:咗|了)?$`, 'u'), true],
  ['took', new RegExp(`^${WHO_ZH}${THAW_ZH}(?:咗|了|左)(.+)$`, 'u'), true],
];
const VI: [FreezerSay['op'], RegExp, boolean][] = [
  ['put', new RegExp(`^${WHO_VI}(?:để|cho|bỏ|cất)\\s+(.+?)\\s+vào\\s+${F_VI}(?:\\s+rồi)?$`, 'iu'), true],
  ['put', new RegExp(`^(.+?)\\s+(?:đã\\s+)?(?:ở|nằm)\\s+trong\\s+${F_VI}(?:\\s+rồi)?$`, 'iu'), true],
  ['took', new RegExp(`^${WHO_VI}lấy\\s+(.+?)\\s+ra(?:\\s+khỏi\\s+${F_VI})?\\s+(?:để\\s+)?rã\\s+đông(?:\\s+rồi)?$`, 'iu'), true],
  ['took', new RegExp(`^${WHO_VI}lấy\\s+(.+?)\\s+ra\\s+khỏi\\s+${F_VI}(?:\\s+rồi)?$`, 'iu'), true],
  ['took', new RegExp(`^${WHO_VI}rã\\s+đông\\s+(.+?)(?:\\s+rồi)?$`, 'iu'), true],
];

const ASK_EN = /^what(?:['’]s|\s+is|\s+do\s+(?:we|i)\s+have|\s+have\s+(?:we|i)\s+got|\s+(?:have\s+)?(?:we|i)\s+got)\s+in\s+(?:the|our|my)\s+freezer$/i;
const ASK_ZH = new RegExp(`^(?:雪櫃|雪柜|冰箱)?(?:的)?${F_ZH}${IN_ZH}(?:仲|还|還)?有(?:咩|乜嘢|乜|什麼|什么|啲咩|哪些|啲乜)(?:嘢|東西|东西)?(?:呀|啊|呢|吖)?$`, 'u');
const ASK_VI = new RegExp(`^(?:trong\\s+)?${F_VI}\\s+(?:còn\\s+)?có\\s+(?:gì|những\\s+gì|món\\s+gì)(?:\\s+(?:vậy|thế|không|nhỉ))?$`, 'iu');

/** Each thing named: "the pork belly and the chicken", 豬腩同雞, "thịt ba chỉ và gà". */
function things(said: string, lang: Lang): string[] {
  const parts = lang === 'yue' || lang === 'zh'
    ? said.split(/同埋|同|和|跟|及|、|，|,|仲有|还有|還有/u)
    : said.split(lang === 'vi' ? /\s*(?:,|\bvà\b|\bvới\b)\s*/iu : /\s*(?:,|\band\b|&)\s*/i);
  return parts.map((p) => p.trim()
    .replace(/^(?:(?:the|some|all\s+the|all|our|my|a|an|both)\s+)+/i, '')
    .replace(/^(?:những|mấy|cái|con|miếng|gói)\s+/iu, '')
    .replace(/^(?:啲|嗰啲|个|個|嗰個|嗰个|塊|块|嗰塊|包|嗰包|盒|袋|隻|只|條|条|份|[一二兩两三四五六七八九十\d]+(?:包|塊|块|盒|袋|隻|只|條|条|份|磅))+/u, '')
    .replace(/\s+(?:too|as well)$/i, '').trim()).filter(Boolean).slice(0, 8);
}

export function readFreezerSay(text: string): FreezerSay | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 120) return null;
  const lang = langOf(t);
  if (lang === 'yue' || lang === 'zh') {
    const s = t.replace(/\s+/gu, '');
    if (ASK_ZH.test(s)) return { op: 'ask', lang };
    for (const [op, re, sure] of ZH) { const m = re.exec(s); if (m) { const items = things(m[1], lang); if (items.length) return { op, lang, items, sure }; } }
    return null;
  }
  const s = lang === 'en' ? t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?/i, '') : t;
  if ((lang === 'vi' ? ASK_VI : ASK_EN).test(s)) return { op: 'ask', lang };
  for (const [op, re, sure] of lang === 'vi' ? VI : EN) { const m = re.exec(s); if (m) { const items = things(m[1], lang); if (items.length) return { op, lang, items, sure }; } }
  return null;
}

const named = (p: Product, lang: Lang) => { const n = nameIn(p, lang); return lang === 'en' && /^[\x00-\x7f]+$/.test(n) ? n.toLowerCase() : n; };

/** The one of `candidates` that `said` names: by its saved names first, then any of its four names, either way round. */
function match(said: string, candidates: Product[]): Product | null {
  const found = findProduct(said);
  if (found && candidates.some((c) => c.id === found.id)) return found;
  const k = sameKey(said);
  if (!k) return null;
  return candidates.find((c) => [c.name, c.yue, c.zh, c.vi].some((n) => { const m = n ? sameKey(n) : ''; return !!m && (m === k || m.includes(k) || (k.length >= 2 && k.includes(m))); })) ?? null;
}

/** What was bought in the last month, not used, thrown out or in the freezer (taken out counts): what can go in. */
function notFrozen(today: string): Map<number, number[]> {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - 30 * 86_400_000));
  const rows = getDb().prepare(`SELECT i.id, i.product_id FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.product_id IS NOT NULL AND i.used_at IS NULL AND (i.frozen_at IS NULL OR i.thawed_at IS NOT NULL) AND t.day >= ? AND t.day <= ? ORDER BY t.day, i.id`)
    .all(since, today) as { id: number; product_id: number }[];
  const by = new Map<number, number[]>();
  for (const r of rows) by.set(r.product_id, [...(by.get(r.product_id) ?? []), r.id]);
  return by;
}

export function runFreezerSay(ask: FreezerSay, today = dayKey(new Date())): ShoppingAnswer | null {
  const { lang } = ask;
  if (ask.op === 'ask') {
    const inside = freezer(today);
    if (!inside.length) return { response: say('shopping.freezer_none', lang), actions: [], lang };
    const items = inside.slice(0, 10).map((f) => {
      const p = getProduct(f.productId);
      const item = p ? named(p, lang) : f.name;
      return f.count > 1 ? say('shopping.freezer.count', lang, { item, n: f.count }) : item;
    });
    return { response: say('shopping.freezer', lang, { items }), actions: [], lang };
  }
  if (ask.op === 'put') {
    const can = notFrozen(today);
    const products = [...can.keys()].map((id) => getProduct(id)).filter((p): p is Product => !!p);
    const put: Product[] = [];
    const missed: string[] = [];
    for (const said of ask.items) {
      const p = match(said, products);
      if (p && !put.some((x) => x.id === p.id)) put.push(p); else if (!p) missed.push(said);
    }
    // "I froze …" without the word freezer: only when it names something bought.
    if (!put.length && !ask.sure) return null;
    if (put.length) freezeAll(put.flatMap((p) => can.get(p.id) ?? []));
    const parts = [];
    if (put.length) parts.push(say('shopping.froze', lang, { items: put.map((p) => named(p, lang)) }));
    if (missed.length) parts.push(say('shopping.froze_unknown', lang, { item: missed[0] }));
    return { response: parts.join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: [], lang };
  }
  const inside = freezer(today);
  const products = inside.map((f) => getProduct(f.productId)).filter((p): p is Product => !!p);
  const took: Product[] = [];
  const missed: string[] = [];
  for (const said of ask.items) {
    const p = match(said, products);
    if (p && !took.some((x) => x.id === p.id)) took.push(p); else if (!p) missed.push(said);
  }
  // The one in there longest comes out.
  for (const p of took) markFresh(inside.find((f) => f.productId === p.id)!.ids[0], 'thawed', today);
  const parts = [];
  if (took.length) parts.push(say('shopping.thawed', lang, { items: took.map((p) => named(p, lang)), days: THAWED_KEEPS }));
  if (missed.length) parts.push(say('shopping.thawed_unknown', lang, { item: missed[0] }));
  return { response: parts.join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: [], lang };
}

/** heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. */
export function runFreezerCommand(text: string, heard?: Lang | null): ShoppingAnswer | null {
  const ask = readFreezerSay(text);
  return ask ? runFreezerSay({ ...ask, lang: asHeard(ask.lang, heard) }) : null;
}

/** What's in the freezer, for Claude's shopping tool (read only). */
export function runFreezerAsk(lang: Lang): ShoppingAnswer {
  return runFreezerSay({ op: 'ask', lang })!;
}
