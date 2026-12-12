import { Injectable, signal } from '@angular/core';

export interface ActionTaken {
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
}

export interface ChatEntry {
  role: 'user' | 'assistant';
  content: string;
  /** The answer's language, from HomeHub (backend nlp/tag-words.ts): its tags are in it. */
  lang?: 'en' | 'yue' | 'zh' | 'vi';
  actions?: ActionTaken[];
  error?: boolean;
  /** Who answered: HomeHub's own rules, or the AI model, and how long it took. */
  by?: 'rules' | 'model';
  model?: string;
  seconds?: number;
  /** A help answer's buttons to the screens that do it (backend nlp/help.ts). */
  links?: HelpLink[];
  /** Questions to tap next. Shown under the latest answer only. */
  next?: string[];
  /** Claude could have done more here: an admin sees how to turn it on, a member to ask one. */
  hint?: 'admin' | 'member';
  /** Buttons for what Chat won't do from words alone: open a garage door with a tap (backend nlp/offers.ts). */
  offers?: ChatOffer[];
}

export type ChatOffer =
  | {
    kind: 'open-garage'; deviceId: number; name: string;
    /** In the message's language, from HomeHub's message catalog: the button, its question, and how opening goes. */
    label?: string; confirm?: string;
    status?: { opening: string; open: string; notOpen: string; unknown: string; unreached: string };
  }
  /** Chat asked "Should I…?": buttons that send the yes or the no, in the question's language. */
  | { kind: 'answer'; yes: string; no: string }
  /** Chat asked which one ("Which speaker?"): a button for each, which sends its name. */
  | { kind: 'choices'; choices: string[] };
export type DoorOffer = Extract<ChatOffer, { kind: 'open-garage' }>;

export interface HelpLink { label: string; path: string; query?: Record<string, string> }

const KEY = 'homehub.chat';
/** Enough to scroll back through; the model is only ever sent the last 10. */
const MAX_ENTRIES = 200;

/**
 * The conversation in Chat, kept while the browser tab is open: going to
 * another page and back, or reloading, doesn't lose it. Closing the tab, or
 * signing out, does. It's stored per person, so someone signing in after
 * you on the same tab never sees yours.
 */
@Injectable({ providedIn: 'root' })
export class ChatHistory {
  private readonly _entries = signal<ChatEntry[]>([]);
  readonly entries = this._entries.asReadonly();
  private userId: number | null = null;

  /** Load this person's conversation, if this tab has one. */
  open(userId: number): void {
    if (this.userId === userId) return;
    this.userId = userId;
    let entries: ChatEntry[] = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
      if (saved?.userId === userId && Array.isArray(saved.entries)) entries = saved.entries;
    } catch { /* storage blocked or unreadable: start empty */ }
    this._entries.set(entries);
  }

  add(entry: ChatEntry): void {
    this._entries.update((list) => [...list, entry].slice(-MAX_ENTRIES));
    this.save();
  }

  /** "New chat". */
  clear(): void {
    this._entries.set([]);
    try { sessionStorage.removeItem(KEY); } catch { /* nothing to remove */ }
  }

  /** Signing out: nothing of this conversation stays behind. */
  forget(): void {
    this.clear();
    this.userId = null;
  }

  private save(): void {
    if (this.userId === null) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ userId: this.userId, entries: this._entries() }));
    } catch { /* full or blocked: still kept in memory */ }
  }
}
