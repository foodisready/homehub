/**
 * Saying a message from the catalog (catalog.ts) in a language: the one way HomeHub turns "what
 * happened" into words (docs/MESSAGE_CATALOG_PLAN.md).
 *
 * A message is a template per language. Placeholders:
 *
 *   {device}              the value as it is (a list is joined with "and", as {x:and})
 *   {devices:and}         a list, joined as the language joins one: "A, B and C", 「A、B同C」, "A, B và C"
 *   {devices:list}        a list with the language's plain separator: "A, B", 「A、B」
 *   {devices:comma}       a list with ", " in every language (names written as they are)
 *   {minutes:duration}    minutes as said: "1 hour 30 minutes", 1個鐘30分鐘, 1小时30分钟, 1 tiếng 30 phút
 *   {minutes:until}       the clock that many minutes from now, in the home's time zone: "10:45 AM"
 *   {place:cap}           with a capital first letter, as at the start of an English sentence
 *   {devices:them}        "it" or "them" (one thing, or more)
 *   {devices:are}         "is" or "are"
 *   {minutes? for {minutes:duration}}   only when the value is there (not empty, not 0). Everything after
 *                         the ? is kept as written, spaces included: " for 30 minutes".
 *
 * English messages linked to a reply moment ("on", "off", "timer", "scene") use the reply chosen in
 * Settings → Replies instead of the catalog's English, so a household's own wording still applies.
 */
import { CATALOG, type MessageId, type ParamsOf } from './catalog';
import { overrideOf } from './overrides';
import { LANGS, packOf, type Lang } from '../language/lang';
import { reply, type ReplyMoment } from '../nlp/replies';
import { getHomeSettings } from '../home/home-settings';

export type ParamValue = string | number | boolean | readonly string[] | null | undefined;
export type Params = Record<string, ParamValue>;

/**
 * Which message an answer is, so it can be said again in another language or aloud. Kept apart from the
 * `said: { lang }` some answers carry (the language they were said in).
 */
export interface SaidMessage<Id extends MessageId = MessageId> { id: Id; params?: Params }

// ── Formats, per language ───────────────────────────────────────

// Each language's grammar is its pack's (language/packs): nothing here is per language.
const SEP = (lang: Lang) => packOf(lang).list.sep;

const asList = (v: ParamValue): string[] => (Array.isArray(v) ? [...v] : v === null || v === undefined || v === '' ? [] : [String(v)]);
const many = (v: ParamValue): boolean => (Array.isArray(v) ? v.length > 1 : typeof v === 'number' ? v > 1 : v === true);

export function joinAnd(names: readonly string[], lang: Lang): string {
  if (names.length < 2) return names.join('');
  const { sep, and } = packOf(lang).list;
  return names.slice(0, -1).join(sep) + and + names[names.length - 1];
}

/** Minutes as each language says a while, from its pack: "1 hour 30 minutes", 1個鐘30分鐘, 1小时30分钟, 1 tiếng 30 phút. */
export function duration(minutes: number, lang: Lang): string {
  const { hour, minute, join } = packOf(lang).duration;
  const h = Math.floor(minutes / 60), m = minutes - h * 60;
  const unit = (n: number, forms: { one: string; other: string }) => (n === 1 ? forms.one : forms.other).replace('{n}', String(n));
  const parts = h ? [unit(h, hour)] : [];
  if (m || !h) parts.push(unit(m, minute));
  return parts.join(join);
}

/** "10:45 AM": the clock `minutes` from now, in the home's time zone. */
export function clockAfter(minutes: number, now = new Date()): string {
  const at = new Date(now.getTime() + minutes * 60_000);
  try {
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: getHomeSettings().timezone });
  } catch {
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
}

function format(value: ParamValue, how: string | undefined, lang: Lang): string {
  switch (how) {
    case undefined:
    case 'and': return Array.isArray(value) ? joinAnd(value, lang) : value === null || value === undefined ? '' : String(value);
    case 'list': return asList(value).join(SEP(lang));
    case 'comma': return asList(value).join(', ');
    case 'duration': return duration(Number(value), lang);
    case 'until': return clockAfter(Number(value));
    case 'cap': { const t = format(value, undefined, lang); return t ? t[0].toUpperCase() + t.slice(1) : t; }
    case 'them': return many(value) ? 'them' : 'it';
    case 'are': return many(value) ? 'are' : 'is';
    default: throw new Error(`Unknown format :${how}`);
  }
}

const present = (v: ParamValue): boolean => !(v === undefined || v === null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length));

/**
 * Fills a template: {name}, {name:format}, and {name? …} for a part said only when `name` is there.
 * Throws on a placeholder with no value, so a missing one never reaches anyone as "{device}".
 */
// A Chinese character or a Chinese punctuation mark.
const HAN_MARK = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff01-\uff60]/u;
const isHan = (c: string | undefined) => !!c && HAN_MARK.test(c);

/**
 * Fills a template. A language written in Chinese characters puts no space between two of them, so a
 * template's own space beside a value, there for an English name (喺 Kitchen Sonos 播緊), goes when the
 * value beside it is Chinese (喺廚房播緊). Spaces inside a value (a title: 陳奕迅 精選) are kept.
 */
export function fill(template: string, params: Params, lang: Lang): string {
  const han = packOf(lang).script === 'han';
  let out = '';
  let valueEndsHan = false;
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c !== '{') {
      // The template's space after a Chinese value, before a Chinese character.
      if (han && c === ' ' && valueEndsHan && isHan(template[i + 1])) { valueEndsHan = false; continue; }
      out += c; valueEndsHan = false; continue;
    }
    // The closing brace, allowing nested ones in an optional part.
    let depth = 1, j = i + 1;
    for (; j < template.length && depth; j++) {
      if (template[j] === '{') depth++;
      else if (template[j] === '}') depth--;
    }
    if (depth) throw new Error(`Unclosed { in "${template}"`);
    const inner = template.slice(i + 1, j - 1);
    i = j - 1;
    const optional = /^(\w+)\?([\s\S]*)$/.exec(inner);
    if (optional) {
      if (present(params[optional[1]])) out += fill(optional[2], params, lang);
      valueEndsHan = false;
      continue;
    }
    const m = /^(\w+)(?::(\w+))?$/.exec(inner);
    if (!m) throw new Error(`Bad placeholder {${inner}}`);
    if (!(m[1] in params)) throw new Error(`No value for {${m[1]}}`);
    const value = format(params[m[1]], m[2], lang);
    // The template's space before a Chinese value, after a Chinese character.
    if (han && out.endsWith(' ') && isHan(out.at(-2)) && isHan(value[0])) out = out.slice(0, -1);
    out += value;
    valueEndsHan = han && isHan(value.at(-1));
  }
  return out;
}

/** Placeholder names a template uses, optional parts included. */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)(?:[:?][^{}]*)?/g)].map((m) => m[1]))];
}

// ── Saying ──────────────────────────────────────────────────────

export interface SayOptions {
  /** A protected device's confirmation: always the plain reply, never a funny one. */
  plain?: boolean;
}

/** The message in `lang`, with its values filled in. */
export function say<Id extends MessageId>(id: Id, lang: Lang, ...rest: ParamsOf<Id> extends never ? [params?: Params, opts?: SayOptions] : [params: Record<ParamsOf<Id>, ParamValue>, opts?: SayOptions]): string {
  const [params = {}, opts = {}] = rest as [Params?, SayOptions?];
  const entry = CATALOG[id] as { en: string; yue: string; zh: string; vi: string; moment?: ReplyMoment };
  if (lang === 'en' && entry.moment) {
    // The household's own English reply (Settings → Replies), with the same values it has always had.
    return reply(entry.moment, momentValues(params, lang), { plain: opts.plain });
  }
  // The household's own wording, from Settings → What HomeHub says, else HomeHub's. Safety messages are never changed.
  const own = (entry as { safety?: boolean }).safety ? undefined : overrideOf(id, lang);
  return fill(own ?? entry[lang] ?? entry.en, params, lang);
}

/**
 * A message in each language, read when it's used (so the household's wording from Settings applies), for
 * the tables that keep a sentence per language: PLAN_DECLINED[lang].
 */
export function byLang<Id extends MessageId>(id: Id, params: Params = {}): Record<Lang, string> {
  const out = {} as Record<Lang, string>;
  for (const l of LANGS) Object.defineProperty(out, l, { get: () => say(id, l, params as never), enumerable: true });
  return out;
}


/** The values a reply template takes: {device}, {minutes} and {scene}, already in words. */
function momentValues(params: Params, lang: Lang): Partial<Record<'device' | 'minutes' | 'scene', string>> {
  const out: Partial<Record<'device' | 'minutes' | 'scene', string>> = {};
  if ('device' in params) out.device = format(params.device, 'and', lang);
  if ('minutes' in params && params.minutes) out.minutes = duration(Number(params.minutes), lang);
  if ('scene' in params) out.scene = String(params.scene ?? '');
  return out;
}

/** An answer: what to say in English (the rules' language), and what it was, to say again in another. */
export function answered<Id extends MessageId>(id: Id, params: Params = {}, opts: SayOptions = {}): { response: string; message: SaidMessage } {
  return { response: say(id, 'en', params as never, opts), message: { id, params } };
}
