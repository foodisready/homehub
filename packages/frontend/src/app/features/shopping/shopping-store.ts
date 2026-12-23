import { Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, throwError, timeout, type Observable } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { SocketService } from '../../core/socket/socket.service';
import type { ShoppingItem } from './done-shopping.component';
import type { DueItem } from './running-low.component';
import type { Category } from './shopping-logic';
import { t } from '../../shared/ui-lang';
import { applyOps, enqueue, renumber, standInId, unreachable, type ItemChange, type Op } from './shopping-offline';
import { moveTagPhoto } from './tag-photos';

export interface ShoppingView {
  items: ShoppingItem[];
  usual: string[];
  stores: string[];
  /** Running low: bought at a steady pace, and about due again. */
  due?: DueItem[];
  /** What the list will roughly cost: each item's last price. */
  estimate?: { cents: number; priced: number; unpriced: number };
  receipts: { canRead: boolean; plan: boolean; privacy: string | null };
  /** The household's store's order of its parts, when set (Shop mode's "Your store's order"); null or missing for the usual one. */
  aisleOrder?: Category[] | null;
}
/** Just added, but bought very recently (the backend's family/restock.ts boughtRecently). */
export interface Recent { name: string; productId: number; day: string; store: string | null; since: number }

/** The Shopping page running as the try-out on GitHub Pages (src/app/demo): only the list, Shop mode and Spending. */
export const SHOPPING_TRYOUT = new InjectionToken<boolean>('shopping try-out');

/** The list and the changes not sent yet, kept on this phone (cleared on Sign out: core/auth/auth.service.ts). */
const KEY = 'homehub.shopping.offline';
interface Saved { user: number; view: ShoppingView; ops: Op[]; at: string | null }
/** How often to try HomeHub again while it can't be reached, or changes wait. */
const RETRY_MS = 15_000;
/** A change still not answered after this, on a weak signal, is tried again later: each says what the item becomes, so twice is the same. */
const SEND_MS = 15_000;

/**
 * The shopping list on this phone (2026-12-20), so Shop mode works with no signal in a store. What's done to the
 * list (add, tick, a price, remove) shows at once, is queued (shopping-offline.ts) and sent in order; when
 * HomeHub can't be reached the queue waits, kept through closing the app, and is sent once it can, then the
 * list is loaded again with what everyone else did meanwhile. One per app, so it keeps trying from any page.
 */
@Injectable({ providedIn: 'root' })
export class ShoppingStore {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private socket = inject(SocketService);

  /** The list as HomeHub last sent it. */
  readonly server = signal<ShoppingView | null>(null);
  /** Changes made here, not sent yet. */
  readonly ops = signal<Op[]>([]);
  /** The one being sent. */
  private readonly sending = signal<Op | null>(null);
  /** HomeHub couldn't be reached last time it was tried. */
  readonly offline = signal(false);
  /** When the list was last loaded from HomeHub. */
  readonly loadedAt = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  /** Something just added was bought very recently ("Already got it?"). */
  onRecent: ((r: Recent[]) => void) | null = null;

  private readonly me = computed(() => this.auth.user()?.name ?? null);
  /** The list as it is on this phone. */
  readonly view = computed<ShoppingView | null>(() => {
    const s = this.server();
    if (!s) return null;
    const pending = this.sending();
    return { ...s, items: applyOps(s.items, pending ? [pending, ...this.ops()] : this.ops(), this.me()) };
  });
  /** Changes waiting to be sent. */
  readonly waiting = computed(() => this.ops().length + (this.sending() ? 1 : 0));

  /** Counts lists set from what HomeHub sent after a change: a load started before one is out of date. */
  private acks = 0;
  private flushing = false;
  private offSocket: (() => void)[] = [];

  constructor() {
    this.restore();
    effect(() => {
      const s = this.server(), ops = this.ops(), user = this.auth.user()?.id;
      if (!s || user === undefined) return;
      try { localStorage.setItem(KEY, JSON.stringify({ user, view: s, ops, at: untracked(this.loadedAt) } satisfies Saved)); } catch { /* full or private: this visit only */ }
    });
    // Each time the live connection comes up (the first time too, after opening with no signal): listen, and catch up.
    effect(() => {
      if (!this.socket.connects()) return;
      untracked(() => {
        this.offSocket.forEach((off) => off());
        this.offSocket = [this.socket.onShopping(() => this.load())];
        this.load();
      });
    });
    const again = () => { if ((this.offline() || this.waiting()) && document.visibilityState === 'visible') this.load(); };
    setInterval(again, RETRY_MS);
    addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
  }

  private restore(): void {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
      if (!s || s.user !== this.auth.user()?.id || !Array.isArray(s.view?.items)) return;
      this.server.set(s.view);
      this.ops.set(Array.isArray(s.ops) ? s.ops : []);
      this.loadedAt.set(s.at ?? null);
    } catch { /* nothing kept */ }
  }

  /** Sends what's waiting, then loads the list. */
  load(): void {
    if (this.waiting()) { void this.flush(); return; }
    const seen = this.acks;
    this.http.get<ShoppingView>('/api/shopping').subscribe({
      next: (v) => { if (seen === this.acks) this.fromHomeHub(v); },
      error: (e) => this.failed(e, t('The list couldn’t be loaded. Is HomeHub running?')),
    });
  }

  /** Sets the list from HomeHub's answer to something that isn't queued (Not yet, Don't suggest). */
  set(v: ShoppingView): void { this.acks++; this.fromHomeHub(v); }

  private fromHomeHub(v: ShoppingView): void {
    this.server.set(v);
    this.loadedAt.set(new Date().toISOString());
    this.offline.set(false);
  }

  private failed(e: unknown, text: string): void {
    if (unreachable((e as HttpErrorResponse)?.status ?? 0)) {
      this.offline.set(true);
      // With a list kept on the phone, no signal isn't an error: Shop mode says so quietly.
      this.error.set(this.server() ? null : t('The list couldn’t be loaded: HomeHub can’t be reached.'));
    } else {
      this.error.set((e as { error?: { error?: string } })?.error?.error ?? text);
    }
  }

  /** Adds it; the id to change it by meanwhile (a stand-in until HomeHub gives it one). */
  add(name: string, low = false): number {
    const s = this.server();
    const id = standInId(s?.items ?? [], this.ops());
    this.do({ kind: 'add', id, name, ...(low ? { low: true } : {}), at: new Date().toISOString() });
    return id;
  }
  change(id: number, change: ItemChange): void { this.do({ kind: 'patch', id, change, at: new Date().toISOString() }); }
  remove(id: number): void { this.do({ kind: 'delete', id, at: new Date().toISOString() }); }

  private do(op: Op): void {
    this.error.set(null);
    this.ops.update((q) => enqueue(q, op));
    void this.flush();
  }

  private send(op: Op): Observable<ShoppingView & { added?: string[]; already?: string[]; recent?: Recent[] }> {
    if (op.kind === 'add') return this.http.post<ShoppingView>('/api/shopping/items', { names: [op.name], ...(op.low ? { low: true } : {}) });
    if (op.kind === 'delete') return this.http.delete<ShoppingView>(`/api/shopping/items/${op.id}`);
    return this.http.patch<ShoppingView>(`/api/shopping/items/${op.id}`, op.change);
  }

  /** Sends the queue in order, one at a time. Stops, keeping the rest, when HomeHub can't be reached. */
  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    let sent = false;
    try {
      while (this.ops().length) {
        const op = this.ops()[0];
        this.ops.update((q) => q.slice(1));
        this.sending.set(op);
        try {
          const v = await firstValueFrom(this.send(op).pipe(timeout({ first: SEND_MS, with: () => throwError(() => ({ status: 0 })) })));
          this.acks++;
          sent = true;
          if (op.kind === 'add') {
            // Changes made to it here go to the id HomeHub gave it.
            const name = v.added?.[0] ?? v.already?.[0];
            const real = v.items.find((i) => i.name === name && !i.ticked) ?? v.items.find((i) => i.name === name);
            this.ops.update((q) => (real ? renumber(q, op.id, real.id) : q.filter((o) => o.id !== op.id)));
            if (real) void moveTagPhoto(op.id, real.id);
            if (v.recent?.length) this.onRecent?.(v.recent);
          }
          this.sending.set(null);
          this.fromHomeHub(v);
        } catch (e) {
          const status = (e as HttpErrorResponse)?.status ?? 0;
          if (unreachable(status) || status === 401) {
            // Back at the front, to send when HomeHub is reached again.
            this.ops.update((q) => [op, ...q]);
            this.sending.set(null);
            if (unreachable(status)) this.offline.set(true);
            return;
          }
          // HomeHub said no: an item someone else already removed is just gone; anything else is said.
          this.sending.set(null);
          if (op.kind === 'add') this.ops.update((q) => q.filter((o) => o.id !== op.id));
          const text = (e as { error?: { error?: string } })?.error?.error ?? t('That didn’t work. Try again.');
          if (!/isn’t on the list any more/.test(text) && text !== t('That item isn’t on the list any more.')) this.error.set(text);
        }
      }
    } finally {
      this.flushing = false;
    }
    // Anything someone else did meanwhile.
    if (sent && !this.ops().length) this.load();
  }
}
