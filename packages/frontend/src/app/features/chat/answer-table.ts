/**
 * A table HomeHub sent with an answer, shown in the bubble in place of its sentences: "how much did I pay for
 * leek, beef bone and beef shank?" (backend family/prices.ts priceTable). Read aloud, the sentences are said.
 * No Angular, so Node tests it directly.
 */
/** title: a sentence above it (a total); note: one under it. */
export interface AnswerTable { columns: string[]; rows: string[][]; note?: string; title?: string }

export const TABLE_TOOL = 'show_table';

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** The table in an answer's actions, if one is there and well formed. */
export function tableOf(actions: readonly { tool: string; result?: unknown }[] | undefined): AnswerTable | null {
  const r = actions?.find((a) => a.tool === TABLE_TOOL)?.result as Partial<AnswerTable> | undefined;
  if (!r || !strings(r.columns) || !r.columns.length || !Array.isArray(r.rows) || !r.rows.length) return null;
  if (!r.rows.every((row) => strings(row) && row.length === r.columns!.length)) return null;
  const t: AnswerTable = { columns: r.columns, rows: r.rows };
  if (typeof r.title === 'string' && r.title) t.title = r.title;
  if (typeof r.note === 'string' && r.note) t.note = r.note;
  return t;
}

/**
 * A list HomeHub sent with an answer, shown as bullets in place of its sentence: "what's on the shopping list?".
 * ids: the shopping list items, one each, so each bullet ticks it off in the shop.
 */
export interface AnswerList { items: string[]; title?: string; note?: string; ids?: number[] }

export const LIST_TOOL = 'show_list';

/** The list in an answer's actions, if one is there and well formed. */
export function listOf(actions: readonly { tool: string; result?: unknown }[] | undefined): AnswerList | null {
  const r = actions?.find((a) => a.tool === LIST_TOOL)?.result as Partial<AnswerList> | undefined;
  if (!r || !strings(r.items) || !r.items.length) return null;
  const l: AnswerList = { items: r.items };
  if (typeof r.title === 'string' && r.title) l.title = r.title;
  if (typeof r.note === 'string' && r.note) l.note = r.note;
  if (Array.isArray(r.ids) && r.ids.length === r.items.length && r.ids.every((n) => Number.isInteger(n))) l.ids = r.ids;
  return l;
}

/** The actions shown as tags under the answer: not the table or the list. */
export const taggedActions = <T extends { tool: string }>(actions: readonly T[] | undefined): T[] =>
  (actions ?? []).filter((a) => a.tool !== TABLE_TOOL && a.tool !== LIST_TOOL);
