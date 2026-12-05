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
 *   {devices:them}        "it" or "them" (one thing, or more)
 *   {devices:are}         "is" or "are"
 *   {minutes? for {minutes:duration}}   only when the value is there (not empty, not 0)
 *
 * English messages linked to a reply moment ("on", "off", "timer", "scene") use the reply chosen in
 * Settings → Replies instead of the catalog's English, so a household's own wording still applies.
 */
import { CATALOG, type MessageId, type ParamsOf } from './catalog';
import type { Lang } from '../language/lang';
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

const AND: Record<Lang, string> = { en: ' and ', yue: '同', zh: '和', vi: ' và ' };
const SEP: Record<Lang, string> = { en: ', ', yue: '、', zh: '、', vi: ', ' };

const asList = (v: ParamValue): string[] => (Array.isArray(v) ? [...v] : v === null || v === undefined || v === '' ? [] : [String(v)]);
const many = (v: ParamValue): boolean => (Array.isArray(v) ? v.length > 1 : typeof v === 'number' ? v > 1 : v === true);

export function joinAnd(names: readonly string[], lang: Lang): string {
  if (names.length < 2) return names.join('');
  return names.slice(0, -1).join(SEP[lang]) + AND[lang] + names[names.length - 1];
}

/** Minutes as each language says a while: "1 hour 30 minutes", 1個鐘30分鐘, 1小时30分钟, 1 tiếng 30 phút. */
export function duration(minutes: number, lang: Lang): string {
  const h = Math.floor(minutes / 60), m = minutes - h * 60;
  switch (lang) {
    case 'yue': return h ? `${h}個鐘${m ? `${m}分鐘` : ''}` : `${m}分鐘`;
    case 'zh': return h ? `${h}小时${m ? `${m}分钟` : ''}` : `${m}分钟`;
    case 'vi': return [h && `${h} tiếng`, m && `${m} phút`].filter(Boolean).join(' ');
    default: {
      const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? '' : 's'}`;
      if (!h) return unit(m, 'minute');
      return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
    }
  }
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
    case 'list': return asList(value).join(SEP[lang]);
    case 'comma': return asList(value).join(', ');
    case 'duration': return duration(Number(value), lang);
    case 'until': return clockAfter(Number(value));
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
export function fill(template: string, params: Params, lang: Lang): string {
  let out = '';
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c !== '{') { out += c; continue; }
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
      continue;
    }
    const m = /^(\w+)(?::(\w+))?$/.exec(inner);
    if (!m) throw new Error(`Bad placeholder {${inner}}`);
    if (!(m[1] in params)) throw new Error(`No value for {${m[1]}}`);
    out += format(params[m[1]], m[2], lang);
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
  return fill(entry[lang] ?? entry.en, params, lang);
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
