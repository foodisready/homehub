/**
 * A table HomeHub sent with an answer, shown in the bubble in place of its sentences: "how much did I pay for
 * leek, beef bone and beef shank?" (backend family/prices.ts priceTable). Read aloud, the sentences are said.
 * No Angular, so Node tests it directly.
 */
export interface AnswerTable { columns: string[]; rows: string[][]; note?: string }

export const TABLE_TOOL = 'show_table';

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** The table in an answer's actions, if one is there and well formed. */
export function tableOf(actions: readonly { tool: string; result?: unknown }[] | undefined): AnswerTable | null {
  const r = actions?.find((a) => a.tool === TABLE_TOOL)?.result as Partial<AnswerTable> | undefined;
  if (!r || !strings(r.columns) || !r.columns.length || !Array.isArray(r.rows) || !r.rows.length) return null;
  if (!r.rows.every((row) => strings(row) && row.length === r.columns!.length)) return null;
  return typeof r.note === 'string' && r.note ? { columns: r.columns, rows: r.rows, note: r.note } : { columns: r.columns, rows: r.rows };
}

/** The actions shown as tags under the answer: not the table. */
export const taggedActions = <T extends { tool: string }>(actions: readonly T[] | undefined): T[] =>
  (actions ?? []).filter((a) => a.tool !== TABLE_TOOL);
