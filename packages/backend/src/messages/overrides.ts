/**
 * The household's own wording for a message, in a language, made in Settings → What HomeHub says
 * (docs/MESSAGE_CATALOG_PLAN.md, stage 5). Kept apart from the catalog, so Reset brings back HomeHub's own.
 *
 * Saved only when it fills: the same values as HomeHub's (no {placeholder} it doesn't take), every brace
 * closed. Safety messages (garage doors, cameras, the alarm, calls for help) can't be changed, and an
 * English reply chosen in Settings → Replies is changed there.
 */
import { getDb } from '../db';
import { CATALOG, type MessageId } from './catalog';
import { LANGS, type Lang } from '../language/lang';
import type { Entry } from './catalog/entry';

const KEY = 'message_overrides';
export const MAX_LENGTH = 500;

export type Overrides = Record<string, Partial<Record<Lang, string>>>;

let cache: Overrides | null = null;

export function getOverrides(): Overrides {
  if (cache) return cache;
  let saved: unknown = {};
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
    saved = row ? JSON.parse(row.value) : {};
  } catch { saved = {}; }
  // Only ones that still fit HomeHub's messages: an update may have removed or changed one.
  const out: Overrides = {};
  if (saved && typeof saved === 'object') {
    for (const [id, langs] of Object.entries(saved as Record<string, unknown>)) {
      if (!(id in CATALOG) || !langs || typeof langs !== 'object') continue;
      for (const [lang, text] of Object.entries(langs as Record<string, unknown>)) {
        if (typeof text === 'string' && !overrideProblem(id, lang, text)) (out[id] ??= {})[lang as Lang] = text;
      }
    }
  }
  cache = out;
  return out;
}

/** The household's wording for the message in the language, if it has one. */
export function overrideOf(id: string, lang: Lang): string | undefined {
  return getOverrides()[id]?.[lang];
}

/** For tests: forget what was read, so a new database is read again. */
export function forgetOverrides(): void { cache = null; }

/** The values a template uses: {device}, {devices:list}, {x? …} and those inside it. */
function used(template: string): string[] {
  return [...template.matchAll(/\{(\w+)(?:[:?][^{}]*)?/g)].map((m) => m[1]);
}

function balanced(template: string): boolean {
  let depth = 0;
  for (const c of template) {
    if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

const FORMATS = new Set(['and', 'list', 'comma', 'duration', 'until', 'cap', 'them', 'are']);

/** Why this wording can't be saved, or null when it can. */
export function overrideProblem(id: string, lang: string, text: string): string | null {
  const entry = (CATALOG as Record<string, Entry>)[id];
  if (!entry) return 'There’s no such message.';
  if (!(LANGS as readonly string[]).includes(lang)) return `The language must be one of ${LANGS.join(', ')}.`;
  if (entry.safety) return 'This one is about the house’s safety, so HomeHub’s own words are kept.';
  if (lang === 'en' && entry.moment) return 'Its English is chosen in Settings → Replies.';
  const t = text.trim();
  if (!t) return 'Write something, or reset it to HomeHub’s own.';
  if (t.length > MAX_LENGTH) return `Keep it under ${MAX_LENGTH} characters.`;
  if (!balanced(t)) return 'A { or } isn’t closed.';
  const declared = new Set(entry.params ?? []);
  const unknown = used(t).filter((p) => !declared.has(p));
  if (unknown.length) return `{${unknown[0]}} isn’t a value this message has.${declared.size ? ` It has: ${[...declared].map((p) => `{${p}}`).join(', ')}.` : ' It takes none.'}`;
  for (const m of t.matchAll(/\{\w+:(\w+)\}/g)) if (!FORMATS.has(m[1])) return `:${m[1]} isn’t a way HomeHub knows to write a value.`;
  return null;
}

/** Saves the household's wording (null: back to HomeHub's own). Throws with why it can't be saved. */
export function saveOverride(id: MessageId | string, lang: string, text: string | null): Overrides {
  const all = structuredClone(getOverrides());
  if (text === null) {
    if (all[id]) { delete all[id][lang as Lang]; if (!Object.keys(all[id]).length) delete all[id]; }
  } else {
    const problem = overrideProblem(id, lang, text);
    if (problem) throw new OverrideError(problem);
    (all[id] ??= {})[lang as Lang] = text.trim();
  }
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(all));
  cache = null;
  return getOverrides();
}

export class OverrideError extends Error {}
