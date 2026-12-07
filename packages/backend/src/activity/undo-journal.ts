/**
 * What the last command at each speaker, or in each person's Chat, switched: for "undo that" and short
 * follow-ups (nlp/undo.ts). Filled by activity.ts as switches are recorded, for work run with an `undo` key.
 * Kept in memory only: a restart forgets it, and nothing older than a few minutes is ever used.
 */

export interface Change {
  deviceId: number;
  alias: string;
  /** Its state before the command, and after. */
  before: boolean;
  after: boolean;
  /** The Activity row the switch was recorded as: a later row for the device means something else switched it since. */
  eventId: number;
  source: string;
  /** The scene's name, for a scene's switch. */
  detail: string | null;
}

export interface Journal {
  command: string; at: number; changes: Change[];
  /** A command at the same speaker since wasn't understood: "for 20 minutes" may mean that one, not this. */
  missedSince?: boolean;
}

const journals = new Map<string, Journal>();
const KEEP_MS = 10 * 60_000;

/** A switch made by command `command` for `key`. A new command's first switch replaces what was kept. */
export function noteChange(key: string, command: string, change: Change, now = Date.now()): void {
  const kept = journals.get(key);
  if (kept && kept.command === command) { kept.changes.push(change); kept.at = now; return; }
  journals.set(key, { command, at: now, changes: [change] });
  for (const [k, j] of journals) if (now - j.at > KEEP_MS) journals.delete(k);
}

/** The last command's switches for `key`, if within `withinMs`. */
export function lastSwitched(key: string, withinMs: number, now = Date.now()): Journal | null {
  const j = journals.get(key);
  return j && now - j.at <= withinMs ? j : null;
}

export function forgetSwitched(key: string): void { journals.delete(key); }

/** A command for `key` wasn't understood: only undo still follows the last one that was. */
export function noteMiss(key: string): void {
  const j = journals.get(key);
  if (j) j.missedSince = true;
}

export function clearJournalsForTests(): void { journals.clear(); }
