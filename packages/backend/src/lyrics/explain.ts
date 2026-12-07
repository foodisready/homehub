/**
 * A line of a song explained, for someone learning it: what it means in their language, the words a learner
 * may not know, and any slang or idiom. By Claude, with the household's own key (nlp/ai-choice.ts): the model
 * on this HomeHub makes up meanings that sound right, which is worse than nothing for a learner. Only the
 * line, the lines beside it, and the song's title and artist are sent. Answers are kept, so a line tapped
 * again is free.
 */
import { aiMode, anthropicOptions, CLAUDE_MODEL, explainKey, overLimit, recordClaudeUse } from '../nlp/ai-choice';
import type { Lang } from '../language/lang';
import { soundsOf, type SoundKind } from './sounds';

export interface LineAsked {
  title: string;
  artist: string | null;
  line: string;
  /** The lines just before and after, so a line that runs on is read right. */
  before: string | null;
  after: string | null;
  /** The language to explain it in. */
  lang: Lang;
  /** Sounds for the words picked out, when the song is in Chinese. */
  sounds: SoundKind | null;
}

export interface Explanation {
  translation: string;
  words: { text: string; sound: string | null; meaning: string }[];
  note: string | null;
}

export class ExplainError extends Error {
  constructor(readonly reason: 'no_claude' | 'over_limit' | 'too_many' | 'failed', message: string = reason) { super(message); }
}

/** How each language is to be written in the answer. */
const IN_LANGUAGE: Record<Lang, string> = {
  en: 'English',
  yue: 'Cantonese, written in traditional Chinese characters as Hong Kong people write everyday Cantonese (e.g. 係, 唔, 嘅)',
  zh: 'Mandarin Chinese, in simplified characters',
  vi: 'Vietnamese',
};

const SYSTEM = `You help a family learn the songs they listen to at home. You are given one line of a song's lyrics, the lines just before and after it for context, and the song's title and artist.

Explain the given line only. Never quote, add or complete any other lyrics.

- translation: what the line means, written naturally as a person would say it, not word for word. If the line is already in the language asked for, say it again in plain everyday words instead.
- words: up to 4 words or short phrases from the line that a learner may not know, each copied exactly as written in the line, with a meaning of a few words. Leave out the easy ones; an empty list is fine.
- note: one short sentence on slang, an idiom, wordplay or a cultural reference in the line. Most lines have none: then the note is an empty string. Never write a note saying there is none, and never just repeat the translation.

Write everything you write (the translation, every meaning and the note) in the language asked for, even when the line is in another language. Only the words copied from the line stay as they are.`;

const SCHEMA = {
  type: 'object',
  properties: {
    translation: { type: 'string' },
    words: {
      type: 'array',
      items: { type: 'object', properties: { text: { type: 'string' }, meaning: { type: 'string' } }, required: ['text', 'meaning'], additionalProperties: false },
    },
    note: { type: 'string' },
  },
  required: ['translation', 'words', 'note'],
  additionalProperties: false,
} as const;

const MAX_KEPT = 400;
const kept = new Map<string, Explanation>();

/** Lines a person may have explained by Claude in an hour (ones already explained are free). */
export const PER_HOUR = 60;
const HOUR_MS = 3_600_000;
const asked = new Map<string, number[]>();

/** For tests. */
export function forgetExplanations(): void { kept.clear(); asked.clear(); }

/** Whether `who` may ask Claude again now; counts the ask when so. */
function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= PER_HOUR) { asked.set(who, recent); return false; }
  recent.push(now);
  asked.set(who, recent);
  return true;
}

type Client = { messages: { create: (body: any) => Promise<any> } };

/** `who`: the person asking, for the hourly cap. */
export async function explainLine(q: LineAsked, who: string, opts: { client?: Client } = {}): Promise<Explanation> {
  const key = JSON.stringify([q.title, q.artist, q.line, q.before, q.after, q.lang]);
  const had = kept.get(key);
  if (had) return withSounds(had, q);

  const apiKey = explainKey();
  if (!apiKey && !opts.client) throw new ExplainError('no_claude');
  // The plan's cap is the relay's to keep; the household's own limit is for its own key.
  if (aiMode() !== 'plan' && overLimit()) throw new ExplainError('over_limit');
  if (!allowed(who)) throw new ExplainError('too_many');

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client: Client = opts.client ?? new Anthropic({ ...anthropicOptions(apiKey!), timeout: 20_000, maxRetries: 1 });
  const ask = [
    `Song: ${q.title}${q.artist ? ` by ${q.artist}` : ''}`,
    q.before ? `Line before: ${q.before}` : null,
    `Line to explain: ${q.line}`,
    q.after ? `Line after: ${q.after}` : null,
    `Write the translation, every meaning and the note in ${IN_LANGUAGE[q.lang]}.`,
  ].filter(Boolean).join('\n');

  let res: any;
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 2048,
      system: SYSTEM,
      messages: [{ role: 'user', content: ask }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    });
  } catch (err) {
    throw new ExplainError('failed', (err as Error).message);
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new ExplainError('failed', res.stop_reason);
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let got: { translation?: unknown; words?: unknown; note?: unknown };
  try { got = JSON.parse(text); } catch { throw new ExplainError('failed', 'not JSON'); }
  if (typeof got.translation !== 'string' || !got.translation.trim()) throw new ExplainError('failed', 'no translation');

  const words = (Array.isArray(got.words) ? got.words : [])
    .filter((w): w is { text: string; meaning: string } => typeof w?.text === 'string' && typeof w?.meaning === 'string' && !!w.text.trim())
    // Only words really in the line: nothing the model added.
    .filter((w) => q.line.includes(w.text.trim()))
    .slice(0, 4)
    .map((w) => ({ text: w.text.trim(), sound: null, meaning: w.meaning.trim() }));
  const out: Explanation = { translation: got.translation.trim(), words, note: typeof got.note === 'string' && got.note.trim() ? got.note.trim() : null };
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, out);
  return withSounds(out, q);
}

/** The words' sounds, as they're said in the line (lyrics/sounds.ts), worked out here, never by the model. */
function withSounds(e: Explanation, q: LineAsked): Explanation {
  if (!q.sounds) return e;
  const line = soundsOf(q.line, q.sounds);
  return {
    ...e,
    words: e.words.map((w) => {
      const at = [...q.line.slice(0, Math.max(0, q.line.indexOf(w.text)))].length;
      const s = line.slice(at, at + [...w.text].length).filter((x): x is string => !!x);
      return { ...w, sound: s.length ? s.join(' ') : null };
    }),
  };
}
