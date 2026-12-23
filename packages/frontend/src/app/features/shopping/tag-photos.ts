import { signal } from '@angular/core';

/**
 * Price-tag photos as proof (2026-12-23): the photo taken with 📷 for an item's price is kept with that item, on this
 * phone only (IndexedDB, never sent to HomeHub), so it can be shown at the till when it rings up more than the tag
 * said ("$4.59, regular $5.59"). Shop mode's cart shows a 🏷️ beside the price, and Done shopping's receipt check beside
 * a line charged more. Kept a week from when it was taken, then cleared; a newer photo of the same item replaces it.
 * Keyed by the list item's id; an item added with no signal has a stand-in id until HomeHub numbers it (moveTagPhoto).
 */

const DB = 'homehub-tag-photos';
const STORE = 'photos';
const KEEP_DAYS = 7;
/** The longest side kept: enough to read a tag's small print when zoomed, about 150–400 KB. */
const MAX_SIDE = 1600;

interface Kept { id: number; blob: Blob; at: number }

/** The item ids with a photo kept, for the 🏷️ marks. */
export const tagPhotoIds = signal<ReadonlySet<number>>(new Set());

let opened: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  opened ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return opened;
}

function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | null> {
  return db().then((d) => new Promise<T | null>((resolve) => {
    if (!d) { resolve(null); return; }
    try {
      const tx = d.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? (req.result as T) : null);
      tx.onerror = () => resolve(null);
    } catch { resolve(null); }
  }));
}

/** Clears photos older than a week, and notes which items have one. */
export async function loadTagPhotos(now = Date.now()): Promise<void> {
  const all = (await run<Kept[]>('readonly', (s) => s.getAll() as IDBRequest<Kept[]>)) ?? [];
  const old = all.filter((k) => now - k.at > KEEP_DAYS * 86_400_000);
  if (old.length) await run('readwrite', (s) => { for (const k of old) s.delete(k.id); });
  tagPhotoIds.set(new Set(all.filter((k) => !old.includes(k)).map((k) => k.id)));
}

/** Keeps the photo taken for an item's price, made smaller (JPEG, at most 1600 px), in place of any before it. */
export async function keepTagPhoto(id: number, file: Blob): Promise<void> {
  // Only the smaller copy is kept: if it can't be made, nothing is.
  const blob = await smaller(file).catch(() => null);
  if (!blob) return;
  const ok = await run('readwrite', (s) => s.put({ id, blob, at: Date.now() } satisfies Kept));
  if (ok !== null || tagPhotoIds().has(id)) tagPhotoIds.update((s) => new Set(s).add(id));
  else await loadTagPhotos();
}

/** The photo kept for an item, as a URL to show (revoke it when done), or null. */
export async function tagPhotoUrl(id: number): Promise<string | null> {
  const k = await run<Kept | undefined>('readonly', (s) => s.get(id) as IDBRequest<Kept | undefined>);
  return k?.blob ? URL.createObjectURL(k.blob) : null;
}

/** Signing out: every tag photo on this phone is deleted, so the next person to sign in doesn't see them. */
export function forgetTagPhotos(): void {
  tagPhotoIds.set(new Set());
  void db().then((d) => {
    d?.close();
    opened = null;
    try { indexedDB.deleteDatabase(DB); } catch { /* no IndexedDB */ }
  });
}

/** An item added with no signal, numbered by HomeHub: its photo moves to the new id. */
export async function moveTagPhoto(from: number, to: number): Promise<void> {
  if (!tagPhotoIds().has(from)) return;
  const k = await run<Kept | undefined>('readonly', (s) => s.get(from) as IDBRequest<Kept | undefined>);
  if (!k) return;
  await run('readwrite', (s) => { s.delete(from); s.put({ ...k, id: to }); });
  tagPhotoIds.update((s) => { const n = new Set(s); n.delete(from); n.add(to); return n; });
}

async function smaller(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/jpeg', 0.82));
}
