import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, inject, output, signal } from '@angular/core';
import { ShoppingStore } from '../features/shopping/shopping-store';
import { t } from '../shared/ui-lang';

/** One stop on the tour: what to point at, what to say, and what to do on the real page first. */
interface Stop {
  say: string;
  /** The part of the page to light up; none for a closing card in the middle. */
  at?: () => Element | null;
  /** Done on arriving: taps the real buttons, or changes the sample list as someone shopping would. */
  first?: () => void | Promise<void>;
}

const STOP_MS = 3500;
const $ = (sel: string) => document.querySelector(sel);
const withText = (sel: string, text: string) => [...document.querySelectorAll(sel)].find((e) => e.textContent?.includes(text)) ?? null;
const shopRow = (name: string) => [...document.querySelectorAll('app-shop-mode li')].find((li) => li.querySelector('.nm b')?.textContent?.trim() === name) ?? null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for a part of the page to be there (it appears once the list has loaded, or a sheet has opened). */
async function until(find: () => Element | null, ms = 4000): Promise<Element | null> {
  for (let t = 0; t < ms; t += 100) { const e = find(); if (e) return e; await wait(100); }
  return null;
}

/**
 * Show me around (2026-12-21): about 20 seconds on the sample list, done on the real page. It opens Shop mode, types
 * a good price for eggs, puts a few things in the cart and points at what each shows, one stop every 3½ seconds,
 * with Next and ✕. What it does is what a shopper would: the sample list ends up with three things in the cart.
 */
@Component({
  selector: 'app-tryout-tour',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .shade { position: fixed; inset: 0; z-index: 200; }
    .spot { position: fixed; z-index: 201; border-radius: 12px; border: 2px solid var(--accent); box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.6); pointer-events: none; transition: all 0.3s ease; }
    .dim { position: fixed; inset: 0; z-index: 201; background: rgba(0, 0, 0, 0.6); pointer-events: none; }
    .card { position: fixed; left: 50%; transform: translateX(-50%); z-index: 202; width: calc(100% - 2rem); max-width: 420px; padding: 0.9rem 1rem 0.8rem; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5); }
    .card.low { bottom: calc(1rem + env(safe-area-inset-bottom, 0px)); }
    .card.high { top: calc(1rem + env(safe-area-inset-top, 0px)); }
    .card.mid { top: 50%; transform: translate(-50%, -50%); }
    .card p { margin: 0 0 0.7rem; font-size: 1rem; line-height: 1.45; color: var(--text); white-space: pre-line; }
    .bar { height: 3px; border-radius: 2px; background: var(--border); overflow: hidden; margin-bottom: 0.7rem; }
    .bar span { display: block; height: 100%; background: var(--accent); width: 0; }
    .bar span.go { animation: fill linear forwards; }
    @keyframes fill { to { width: 100%; } }
    .row { display: flex; align-items: center; gap: 0.5rem; }
    .row small { flex: 1; color: var(--text-muted); font-size: 0.8rem; }
    .row button { min-height: 2.4rem; padding: 0 1rem; }
  `],
  template: `
    <div class="shade" (click)="next()" aria-hidden="true"></div>
    @if (spot(); as r) {
      <div class="spot" [style.left.px]="r.left - 6" [style.top.px]="r.top - 6" [style.width.px]="r.width + 12" [style.height.px]="r.height + 12"></div>
    } @else { <div class="dim"></div> }
    <section class="card" [class.low]="place() === 'low'" [class.high]="place() === 'high'" [class.mid]="place() === 'mid'" role="dialog" aria-live="polite" [attr.aria-label]="t('Show me around')">
      @if (!last()) { <div class="bar" aria-hidden="true"><span [class.go]="!busy()" [style.animation-duration.ms]="stopMs"></span></div> }
      <p>{{ text() }}</p>
      <div class="row">
        <small>{{ t('{n} of {total}', { n: n() + 1, total: stops.length }) }}</small>
        @if (last()) {
          <button type="button" class="btn-ghost" (click)="ownList.emit()">{{ t('Start my own list') }}</button>
          <button type="button" class="btn-primary" (click)="close()">{{ t('Keep trying it') }}</button>
        } @else {
          <button type="button" class="btn-ghost" (click)="close()" [attr.aria-label]="t('Stop the tour')">✕</button>
          <button type="button" class="btn-primary" (click)="next()" [disabled]="busy()">{{ t('Next ›') }}</button>
        }
      </div>
    </section>
  `,
})
export class TryoutTourComponent implements OnInit, OnDestroy {
  readonly closed = output<void>();
  /** Start my own list: the sample cleared. */
  readonly ownList = output<void>();
  private store = inject(ShoppingStore);
  readonly stopMs = STOP_MS;
  readonly t = t;

  readonly n = signal(0);
  readonly text = signal('');
  readonly spot = signal<DOMRect | null>(null);
  readonly place = signal<'low' | 'high' | 'mid'>('low');
  readonly last = signal(false);
  /** Moving to the next stop (taps being done on the page). */
  readonly busy = signal(true);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private frame = 0;
  private target: Element | null = null;
  private done = false;

  private itemId(name: string): number | null {
    return this.store.view()?.items.find((i) => i.name === name)?.id ?? null;
  }
  private putIn(name: string, priceCents: number): void {
    const id = this.itemId(name);
    if (id !== null) this.store.change(id, { ticked: true, priceCents });
  }

  readonly stops: Stop[] = [
    { say: t('Here’s a week’s list. Make yours by typing, or by talking to your phone’s keyboard.\nIn the store, tap Start shopping.'),
      at: () => withText('app-shopping button.btn-primary', t('Start shopping')) },
    { say: t('Shop mode goes aisle by aisle, in your store’s order, so nothing’s missed.'),
      first: () => (withText('app-shopping button.btn-primary', t('Start shopping')) as HTMLElement | null)?.click(),
      at: () => $('app-shop-mode .body section') },
    { say: t('Each thing shows what it cost last time.'),
      at: () => shopRow(t('Eggs|sample'))?.querySelector('.pr') ?? null },
    { say: t('Type the price on the shelf, or 📷 snap the tag.\nIt tells you when it’s a good price.'),
      first: async () => {
        (shopRow(t('Eggs|sample'))?.querySelector('.pr') as HTMLElement | null)?.click();
        await until(() => $('app-shop-mode .sheet'));
        const id = this.itemId(t('Eggs|sample'));
        if (id !== null) this.store.change(id, { priceCents: 379 });
        await wait(300);
      },
      at: () => $('app-shop-mode .sheet') },
    { say: t('Tap things into the cart as you go: your total, before the till.\nSet a budget, and it shows what’s left.'),
      first: async () => {
        (withText('app-shop-mode .sheet .foot button', t('Put in cart')) as HTMLElement | null)?.click();
        this.putIn(t('Milk|sample'), 389);
        this.putIn(t('Bread|sample'), 349);
        await until(() => $('app-shop-mode .foot .carts'));
      },
      at: () => $('app-shop-mode > .foot .carts') },
    { say: t('At the till, type the receipt’s total. It tells you if something doesn’t match, so you can ask before you leave.'),
      at: () => withText('app-shop-mode > .foot button', t('Done shopping')) },
    { say: t('📵 Works with no signal.\n🔒 Kept on this phone only. Nothing is sent anywhere.\n\nNext time, it remembers what you paid.') },
  ];

  ngOnInit(): void {
    const follow = () => {
      const r = this.target?.isConnected ? this.target.getBoundingClientRect() : null;
      const s = this.spot();
      if (r && (!s || s.top !== r.top || s.left !== r.left || s.width !== r.width || s.height !== r.height)) this.spot.set(r);
      this.frame = requestAnimationFrame(follow);
    };
    this.frame = requestAnimationFrame(follow);
    void this.go(0);
  }

  ngOnDestroy(): void {
    this.done = true;
    cancelAnimationFrame(this.frame);
    if (this.timer) clearTimeout(this.timer);
  }

  @HostListener('document:keydown.escape') close(): void { this.closed.emit(); }

  next(): void {
    if (this.busy() || this.last()) return;
    void this.go(this.n() + 1);
  }

  private async go(k: number): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.busy.set(true);
    const stop = this.stops[k];
    this.n.set(k);
    this.text.set(stop.say);
    this.last.set(k === this.stops.length - 1);
    try { await stop.first?.(); } catch { /* the page changed: point at what's there */ }
    const el = stop.at ? await until(stop.at, 3000) : null;
    if (this.done) return;
    this.target = el;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      const r = el.getBoundingClientRect();
      this.spot.set(r);
      this.place.set(r.top + r.height / 2 > innerHeight / 2 ? 'high' : 'low');
    } else {
      this.spot.set(null);
      this.place.set('mid');
    }
    this.busy.set(false);
    if (!this.last()) this.timer = setTimeout(() => this.next(), STOP_MS);
  }
}
