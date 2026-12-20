import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, input, output, signal } from '@angular/core';
import { aisleDone, aisleGroups, money, toGoText, type ShopItem } from './shopping-logic';

type WakeLockSentinel = { release(): Promise<void> };
type WakeLockNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> } };

/**
 * Shop mode (2026-12-19): the list over the whole screen while shopping, by part of the store in the order it's
 * usually walked (aisleGroups), each row one big tap to put it in the cart, with Undo for a few seconds and how many
 * are in. The screen stays on while it's open (the Wake Lock API, where the browser has it). The phone's back
 * button closes it.
 */
@Component({
  selector: 'app-shop-mode',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; background: var(--bg); color: var(--text); }
    .head { flex: none; padding: calc(0.9rem + env(safe-area-inset-top, 0px)) 1rem 0.75rem; background: var(--surface); border-bottom: 1px solid var(--border); }
    .row1 { display: flex; align-items: center; gap: 0.65rem; }
    .back { width: 2.6rem; height: 2.6rem; flex: none; border-radius: 50%; background: var(--bg); color: var(--text); display: grid; place-items: center; padding: 0; }
    .back svg { width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    h1 { margin: 0; font-size: 1.25rem; font-weight: 700; }
    .sub { font-size: 0.78rem; color: var(--text-muted); margin-top: 0.1rem; }
    .meter { margin-top: 0.7rem; height: 6px; border-radius: 3px; background: var(--bg); overflow: hidden; }
    .meter span { display: block; height: 100%; background: var(--green); border-radius: 3px; transition: width 0.25s; }
    .body { flex: 1; overflow-y: auto; padding: 0.4rem 1rem 9rem; }
    h2 { display: flex; justify-content: space-between; margin: 1rem 0 0.4rem; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
    h2 .n { letter-spacing: 0; text-transform: none; }
    ul { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: 14px; overflow: hidden; }
    li + li { border-top: 1px solid var(--border); }
    .it { width: 100%; min-height: 4rem; display: flex; align-items: center; gap: 0.9rem; padding: 0 1rem; border-radius: 0; background: var(--surface); color: var(--text); text-align: left; }
    .ring { width: 1.75rem; height: 1.75rem; flex: none; border-radius: 50%; border: 2px solid var(--text-muted); }
    .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
    .nm b { font-size: 1.12rem; font-weight: 600; }
    .nm b::first-letter { text-transform: uppercase; }
    .nm small { font-size: 0.75rem; color: var(--text-muted); }
    .pr { font-size: 0.85rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cart h2 { color: var(--green); }
    .cart ul { border-color: var(--border); }
    .cart .it { min-height: 3rem; background: transparent; color: var(--text-muted); }
    .cart .it .nm b { font-size: 0.95rem; font-weight: 500; text-decoration: line-through; }
    .check { width: 1.4rem; height: 1.4rem; flex: none; border-radius: 50%; background: var(--green); display: grid; place-items: center; }
    .check svg { width: 0.85rem; height: 0.85rem; fill: none; stroke: #fff; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    .all { margin: 1rem 0 0; padding: 1.25rem 1rem; border-radius: 16px; text-align: center; background: color-mix(in srgb, var(--green) 14%, var(--surface)); border: 1px solid color-mix(in srgb, var(--green) 45%, transparent); }
    .all .big { font-size: 2rem; }
    .all strong { display: block; font-size: 1.1rem; margin-top: 0.3rem; }
    .all p { margin: 0.4rem 0 0; font-size: 0.85rem; color: var(--text-muted); line-height: 1.5; }
    .toast { position: fixed; left: 1rem; right: 1rem; bottom: calc(5.6rem + env(safe-area-inset-bottom, 0px)); min-height: 3.2rem; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
      padding: 0 0.4rem 0 1rem; border-radius: 14px; background: var(--text); color: var(--bg); font-size: 0.9rem; font-weight: 600; box-shadow: 0 10px 30px rgba(0,0,0,0.45); }
    .toast button { min-height: 2.5rem; padding: 0 0.9rem; background: transparent; color: var(--accent); font-weight: 700; }
    .foot { position: fixed; left: 0; right: 0; bottom: 0; display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 1rem calc(0.9rem + env(safe-area-inset-bottom, 0px)); background: var(--surface); border-top: 1px solid var(--border); }
    .foot span { flex: 1; font-size: 0.82rem; color: var(--text-muted); line-height: 1.35; }
    .foot button { min-height: 3rem; padding: 0 1.1rem; font-weight: 700; }
  `],
  template: `
    <div class="head">
      <div class="row1">
        <button type="button" class="back" (click)="leave()" aria-label="Back to the list"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
        <div>
          <h1 aria-live="polite">{{ inCart().length }} of {{ items().length }} in the cart</h1>
          <div class="sub">{{ awake() ? 'Screen stays on' : 'Shopping' }}{{ toGo() ? ' · ' + toGo() : '' }}</div>
        </div>
      </div>
      <div class="meter" aria-hidden="true"><span [style.width.%]="items().length ? (inCart().length / items().length) * 100 : 0"></span></div>
    </div>

    <div class="body">
      @if (!groups().length) {
        <div class="all">
          <div class="big" aria-hidden="true">🛒</div>
          <strong>Everything’s in the cart</strong>
          <p>Done shopping saves the trip. With the receipt, HomeHub keeps the prices.</p>
        </div>
      }
      @for (g of groups(); track g.aisle) {
        <section [attr.aria-label]="g.name">
          <h2><span>{{ g.icon }} {{ g.name }}</span><span class="n">{{ g.left.length === g.all ? g.all : g.left.length + ' left' }}</span></h2>
          <ul>
            @for (i of g.left; track i.id) {
              <li>
                <button type="button" class="it" (click)="put(i)" [attr.aria-label]="'Put ' + i.name + ' in the cart'">
                  <span class="ring" aria-hidden="true"></span>
                  <span class="nm"><b>{{ i.name }}</b>@if (i.reason) {<small>{{ i.reason }}</small>}</span>
                  @if (i.lastCents != null) { <span class="pr">{{ money(i.lastCents) }}</span> }
                </button>
              </li>
            }
          </ul>
        </section>
      }
      @if (inCart().length) {
        <section class="cart" aria-label="In the cart">
          <h2><span>In the cart · {{ inCart().length }}</span></h2>
          <ul>
            @for (i of inCart(); track i.id) {
              <li>
                <button type="button" class="it" (click)="tick.emit(i)" [attr.aria-label]="'Take ' + i.name + ' out of the cart'">
                  <span class="check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
                  <span class="nm"><b>{{ i.name }}</b></span>
                </button>
              </li>
            }
          </ul>
        </section>
      }
    </div>

    @if (undoFor(); as u) {
      <div class="toast" role="status"><span>{{ u.text }}</span><button type="button" (click)="undo()">Undo</button></div>
    }

    <div class="foot">
      <span>{{ left() ? left() + ' to get. Tap a row as it goes in the cart.' : 'All in the cart.' }}</span>
      <button type="button" [class.btn-primary]="!left()" [class.btn-ghost]="!!left()" (click)="done.emit()">Done shopping</button>
    </div>
  `,
})
export class ShopModeComponent implements OnInit, OnDestroy {
  readonly items = input.required<readonly ShopItem[]>();
  readonly tick = output<ShopItem>();
  readonly closed = output<void>();
  readonly done = output<void>();

  readonly groups = computed(() => aisleGroups(this.items()));
  readonly inCart = computed(() => this.items().filter((i) => i.ticked));
  readonly left = computed(() => this.items().length - this.inCart().length);
  readonly toGo = computed(() => toGoText(this.items()));
  readonly undoFor = signal<{ item: ShopItem; text: string } | null>(null);
  readonly awake = signal(false);
  readonly money = money;

  private lock: WakeLockSentinel | null = null;
  private undoTimer: ReturnType<typeof setTimeout> | undefined;
  private leaving = false;
  private readonly onVisible = () => { if (document.visibilityState === 'visible') void this.keepAwake(); };
  private readonly onBack = () => { this.leaving = true; this.closed.emit(); };

  ngOnInit(): void {
    void this.keepAwake();
    document.addEventListener('visibilitychange', this.onVisible);
    // The phone's back button leaves Shop mode, not the Shopping page.
    history.pushState({ shopMode: true }, '');
    addEventListener('popstate', this.onBack);
  }

  ngOnDestroy(): void {
    clearTimeout(this.undoTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    removeEventListener('popstate', this.onBack);
    void this.lock?.release().catch(() => undefined);
    this.lock = null;
    if (!this.leaving && history.state?.shopMode) history.back();
  }

  /** The screen stays on while shopping; a browser without it, or one that says no, just dims as usual. */
  private async keepAwake(): Promise<void> {
    try {
      this.lock = (await (navigator as WakeLockNav).wakeLock?.request('screen')) ?? null;
      this.awake.set(!!this.lock);
    } catch { this.awake.set(false); }
  }

  put(i: ShopItem): void {
    const finished = aisleDone(this.items(), i);
    this.tick.emit(i);
    clearTimeout(this.undoTimer);
    this.undoFor.set({ item: i, text: `${i.name.charAt(0).toUpperCase()}${i.name.slice(1)} in the cart${finished ? ' · ' + finished : ''}` });
    this.undoTimer = setTimeout(() => this.undoFor.set(null), 5000);
  }

  undo(): void {
    const u = this.undoFor();
    if (!u) return;
    clearTimeout(this.undoTimer);
    this.undoFor.set(null);
    const now = this.items().find((x) => x.id === u.item.id);
    if (now?.ticked) this.tick.emit(now);
  }

  leave(): void { this.closed.emit(); }
}
