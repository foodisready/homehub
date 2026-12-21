import { signal } from '@angular/core';
import { emptyState, type DemoState } from './demo-home';

/**
 * Where the try-out keeps its list, cart and trips (2026-12-21): IndexedDB, with the browser asked to keep it
 * (navigator.storage.persist), and in memory while the page is open so the stand-in API answers at once. A try-out
 * from before kept it in localStorage: moved on first open. Where IndexedDB can't be used, localStorage as before.
 * Also when a copy was last saved to a file, so the Spending page can say what isn't saved anywhere else.
 */
const DB = 'homehub-tryout';
const KV = 'kv';
const OLD_KEY = 'homehub.tryout';

/** When a copy was last saved, and the next id then: trips from that id on aren't in any copy. */
export interface SavedCopy { at: string; nextId: number }

let memory: DemoState = emptyState();
let db: IDBDatabase | null = null;
/** Bumped on each change, so what's shown about it updates. */
export const changed = signal(0);
export const savedCopy = signal<SavedCopy | null>(null);
/** The browser agreed to keep it (not cleared to free space); null when it can't say. */
export const kept = signal<boolean | null>(null);

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(KV);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function get<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const r = db!.transaction(KV).objectStore(KV).get(key);
    r.onsuccess = () => resolve(r.result as T | undefined);
    r.onerror = () => reject(r.error);
  });
}
/** Writes it; resolves once it's kept (a reload straight after mustn't lose it). */
function put(key: string, value: unknown): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db!.transaction(KV, 'readwrite');
      tx.objectStore(KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => resolve();
    } catch { resolve(); }
  });
}

const valid = (s: DemoState | null | undefined): s is DemoState => !!s && Array.isArray(s.items) && Array.isArray(s.trips) && Number.isInteger(s.nextId);
const fromLocal = (): DemoState | null => { try { const s = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null'); return valid(s) ? s : null; } catch { return null; } };

/** Loads what's kept, before the page starts. */
export async function startStore(): Promise<void> {
  try {
    db = await open();
    const s = await get<DemoState>('state');
    if (valid(s)) memory = s;
    else { const old = fromLocal(); if (old) { memory = old; await put('state', old); } }
    try { localStorage.removeItem(OLD_KEY); } catch { /* none */ }
    savedCopy.set((await get<SavedCopy>('savedCopy')) ?? null);
  } catch {
    db = null;
    memory = fromLocal() ?? emptyState();
  }
  if (hasOwn(memory)) void keepIt();
}

/** Something of the visitor's own, not just the sample: worth asking the browser to keep. */
const hasOwn = (s: DemoState) => s.items.length > 0 || s.trips.some((t) => !t.sample);

/** Asks the browser to keep it rather than clear it to free space. Chrome decides by itself (more so once installed); Firefox may ask. */
export async function keepIt(): Promise<void> {
  const st = navigator.storage;
  if (!st?.persist) { kept.set(null); return; }
  try { kept.set((await st.persisted()) || (await st.persist())); } catch { kept.set(null); }
}

export function loadState(): DemoState { return memory; }

export function saveState(s: DemoState): Promise<void> {
  const first = !hasOwn(memory) && hasOwn(s);
  memory = s;
  changed.update((n) => n + 1);
  if (first) void keepIt();
  if (db) return put('state', s);
  try { localStorage.setItem(OLD_KEY, JSON.stringify(s)); } catch { /* full or private: this visit only */ }
  return Promise.resolve();
}

/** A copy was saved to a file just now. */
export function markSaved(): Promise<void> {
  const c = { at: new Date().toISOString(), nextId: memory.nextId };
  savedCopy.set(c);
  return db ? put('savedCopy', c) : Promise.resolve();
}

/** Trips of the visitor's own not in any saved copy. */
export function unsavedTrips(): number {
  const from = savedCopy()?.nextId ?? 0;
  return memory.trips.filter((t) => !t.sample && t.id >= from).length;
}
