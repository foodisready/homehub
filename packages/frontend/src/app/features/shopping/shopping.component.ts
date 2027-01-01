import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SocketService } from '../../core/socket/socket.service';
import { DoneShoppingComponent, type SavedTrip, type ShoppingItem } from './done-shopping.component';
import { SHOPPING_USED } from './shopping-used';
import { DiningHintComponent, HowItWorksComponent, TripSavedComponent } from './how-it-works.component';
import { ReturnsCardComponent } from './returns-card.component';
import { ItemSheetComponent } from './item-sheet.component';
import { ShareQrComponent } from '../../shared/share-qr.component';
import { RunningLowComponent } from './running-low.component';
import { UseSoonCardComponent } from './use-soon-card.component';
import { FreezerComponent } from './freezer.component';
import { RecipeBookComponent } from './recipe-book.component';
import { PhoneKitchenComponent } from './phone-kitchen.component';
import { DinnerIdeasComponent } from './dinner-ideas.component';
import { UseSoonReminderComponent } from './use-soon-reminder.component';
import { ShopModeComponent, forgetBudget, type CartChange } from './shop-mode.component';
import { SHOPPING_TRYOUT, ShoppingStore, type Recent, type ShoppingView } from './shopping-store';
import { pendingText, type ItemChange } from './shopping-offline';
import { ScanTagComponent, type Scanned } from './scan-tag.component';
import { keepTagPhoto } from './tag-photos';
import { TRYOUT_KEEPING } from './tryout-keeping';
import { cheaperAt, cheaperText, monthSentence, holidayAhead, holidayWindow, holidayBuys, holidayText, HOLIDAY_ICON, type HolidayId, type PastTrip } from './shopping-ideas';
import { splitRun } from './aisle-words';
import { cartChange, importText, readImport } from './shopping-import';
import { catchError, firstValueFrom, forkJoin, of } from 'rxjs';
import { AmazonImportComponent } from './amazon-import.component';
import { listJoin, t, uiLang } from '../../shared/ui-lang';
import { CATEGORY_NAME, waitingTrips, itemsForDone, type WaitingTrip, cartSubtotal, cartTax, savedTaxRate, reasonText, ago, boughtText, dayName, money, monthName, paceText, shiftMonth, today, typedPlan, type Category, type SpendingPace, TRYOUT_URL, shareLink, shareText, sharedNames, tripsCsv } from './shopping-logic';

type View = ShoppingView;
interface TripItem { name: string; priceCents: number | null; quantity: number | null; category: Category | null; productId?: number | null; ret?: 'returned' | 'kept' }
interface Trip {
  id: number; day: string; store: string | null; totalCents: number; taxCents: number | null; source: 'typed' | 'receipt'; addedBy: string | null; items: TripItem[];
  /** dining: a meal out, kept for spending only, apart from groceries. online: an online order that isn't groceries. */
  kind?: 'groceries' | 'dining' | 'online'; tipCents?: number | null;
  /** The shop's order number, for an order brought in from its file (Import Amazon orders). */
  orderRef?: string | null;
}
interface Spending {
  month: string; totalCents: number; trips: Trip[];
  byStore: { store: string | null; cents: number; trips: number }[];
  byCategory: { category: Category; cents: number }[];
  taxCents: number; notItemizedCents: number;
  months: { month: string; totalCents: number; trips: number; diningCents?: number; onlineCents?: number }[];
  /** Eating out that month: not in totalCents. */
  dining?: { cents: number; trips: number; tipCents: number };
  /** Online orders that aren't groceries, by shop: not in totalCents (2026-12-24). */
  online?: { store: string; cents: number; orders: number }[];
  /** Thrown out that month, from Use soon. */
  thrownOut?: { cents: number; items: number } | null;
  /** On pace for…: this month only, once there are three whole months before it (null until then). */
  pace?: SpendingPace | null;
}

type Tab = 'list' | 'kitchen' | 'spending' | 'recipes';
const TAB_KEY = 'homehub.shopping.tab';
const SAVE_LATER_KEY = 'homehub.shop.save-later';
const SAVE_WEEK_MS = 7 * 86_400_000;
/** HomeHub Shopping's three steps were put away with Got it. */
const STEPS_KEY = 'homehub.tryout.steps';
const DINING_HINT_KEY = 'homehub.shopping.diningHint';

/**
 * Shopping: the household's list, shared by everyone and by voice, ticked off in the shop; Done shopping
 * records what it cost, typed or read from the receipt; Spending shows each month by shop and by kind.
 */
@Component({
  selector: 'app-shopping',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, AmazonImportComponent, DoneShoppingComponent, ItemSheetComponent, RunningLowComponent, UseSoonCardComponent, FreezerComponent, UseSoonReminderComponent, DinnerIdeasComponent, RecipeBookComponent, PhoneKitchenComponent, ShopModeComponent, ShareQrComponent, ScanTagComponent, HowItWorksComponent, TripSavedComponent, DiningHintComponent, ReturnsCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .page { max-width: 720px; padding-bottom: 7rem; }
    .top { margin-bottom: 0.9rem; }
    .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem 0.75rem; margin-bottom: 0.75rem; }
    h1 { font-size: 1.4rem; font-weight: 700; margin: 0; }
    .tabs { display: inline-flex; flex: none; max-width: 100%; overflow-x: auto; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); }
    .tabs button { padding: 0.4rem 0.95rem; white-space: nowrap; border-radius: 999px; background: transparent; color: var(--text-muted); font-weight: 600; min-height: 36px; }
    .tabs button[aria-selected="true"] { background: var(--accent); color: #fff; }

    .add { display: flex; gap: 0.5rem; }
    .add input { flex: 1; min-width: 0; font-size: 1.05rem; padding: 0.7rem 0.9rem; }
    .add button { flex: none; min-height: 46px; padding: 0 1.2rem; }
    .usual { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; margin: 0.75rem 0 0; }
    .usual-label { font-size: 0.75rem; color: var(--text-muted); margin-right: 0.15rem; }
    .chip { font-size: 0.85rem; padding: 0.3rem 0.7rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); min-height: 32px; }
    .chip:hover { border-color: var(--accent); }
    .chip b { color: var(--accent); font-weight: 700; margin-right: 0.2rem; }

    .list-h { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 1.1rem 0 0; font-weight: 600; }
    .list-h + .list, .list-h + .empty { margin-top: 0.4rem; }
    .list { list-style: none; margin: 1.1rem 0 0; padding: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
    .item { display: flex; align-items: center; gap: 0.75rem; padding: 0.35rem 0.5rem 0.35rem 0.75rem; border-top: 1px solid var(--border); min-height: 3.4rem; }
    .item:first-child { border-top: none; }
    .tick { flex: none; width: 2.75rem; height: 2.75rem; margin: -0.2rem 0 -0.2rem -0.4rem; padding: 0; background: transparent; display: grid; place-items: center; border-radius: 50%; }
    .tick span { width: 1.55rem; height: 1.55rem; border-radius: 50%; border: 2px solid var(--border); display: grid; place-items: center; transition: background 0.12s, border-color 0.12s; }
    .tick:hover span { border-color: var(--accent); }
    .tick svg { width: 0.95rem; height: 0.95rem; fill: none; stroke: #fff; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; opacity: 0; }
    .item.done .tick span { background: var(--green); border-color: var(--green); }
    .item.done .tick svg { opacity: 1; }
    .what { flex: 1; min-width: 0; }
    .name { font-size: 1.05rem; overflow-wrap: anywhere; background: none; border: none; color: var(--text); padding: 0; text-align: left; font: inherit; font-size: 1.05rem; cursor: text; }
    .item.done .name { color: var(--text-muted); text-decoration: line-through; }
    .meta { display: block; font-size: 0.75rem; color: var(--text-muted); margin-top: 0.05rem; }
    .rename { width: 100%; font-size: 1rem; padding: 0.35rem 0.5rem; }
    .del { flex: none; width: 2.4rem; height: 2.4rem; padding: 0; border-radius: 50%; background: transparent; color: var(--text-muted); font-size: 1.15rem; }
    .del:hover { background: var(--bg); color: var(--text); }
    .cart-head { display: flex; align-items: center; justify-content: space-between; padding: 0.55rem 0.9rem; background: var(--bg); border-top: 1px solid var(--border);
      font-size: 0.75rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted); }
    .cart-head button { background: none; border: none; color: var(--accent); font-size: 0.8rem; text-transform: none; letter-spacing: 0; padding: 0.2rem 0; font-weight: 500; }
    .empty { margin: 1.1rem 0 0; padding: 1.6rem 1.2rem; border: 1px dashed var(--border); border-radius: var(--radius); text-align: center; color: var(--text-muted); line-height: 1.55; }
    .empty strong { display: block; color: var(--text); font-size: 1.05rem; margin-bottom: 0.25rem; }
    .voice { font-size: 0.8rem; color: var(--text-muted); margin: 1rem 0 0; line-height: 1.6; }
    .voice q { color: var(--text); quotes: '“' '”'; }

    .bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
      background: var(--bg); border-top: 1px solid var(--border); }
    .bar-inner { max-width: 720px; margin: 0 auto; display: flex; align-items: center; gap: 0.75rem; }
    .bar-inner .count { flex: 1; font-size: 0.88rem; color: var(--text-muted); }
    .bar-inner .count strong { color: var(--text); }
    .bar-inner button { min-height: 46px; padding: 0 1.4rem; font-size: 0.95rem; }
    @media (max-width: 899px) { .bar { bottom: calc(3.6rem + env(safe-area-inset-bottom, 0px)); padding-bottom: 0.75rem; } .page { padding-bottom: 11rem; } }

    .month-nav { display: flex; align-items: center; gap: 0.5rem; }
    .month-nav h2 { flex: 1; font-size: 1.05rem; font-weight: 600; margin: 0; text-align: center; }
    .arrow { width: 2.6rem; height: 2.6rem; padding: 0; border-radius: 50%; background: var(--surface); border: 1px solid var(--border); color: var(--text); font-size: 1.1rem; }
    .total { text-align: center; margin: 0.6rem 0 1rem; }
    .total strong { display: block; font-size: 2.3rem; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
    .total span { color: var(--text-muted); font-size: 0.88rem; }
    .total .eat { display: block; margin-top: 0.3rem; color: var(--text); font-size: 0.95rem; }
    .pace { text-align: center; margin: -0.4rem 0 1rem; font-size: 0.92rem; }
    .chart { display: flex; align-items: flex-end; gap: 0.3rem; height: 6.5rem; padding: 0 0.2rem; margin-bottom: 0.3rem; }
    .col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; gap: 0.25rem; background: none; border: none; padding: 0; min-width: 0; }
    .col i { display: block; width: 100%; max-width: 2rem; border-radius: 4px 4px 1px 1px; background: var(--border); min-height: 2px; }
    .col.on i { background: var(--accent); }
    .col span { font-size: 0.68rem; color: var(--text-muted); }
    .col.on span { color: var(--text); font-weight: 600; }
    .card { padding: 1rem 1.15rem; margin-top: 1rem; }
    .card h3 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.6rem; }
    .rows { display: flex; flex-direction: column; gap: 0.55rem; }
    .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.15rem 0.75rem; font-size: 0.92rem; }
    .row .amt { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; }
    .row .meter { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: var(--bg); overflow: hidden; }
    .row .meter i { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
    .row small { color: var(--text-muted); font-size: 0.78rem; }
    .row.plain { color: var(--text-muted); font-size: 0.85rem; }
    .trips { list-style: none; margin: 0; padding: 0; }
    .trip { border-top: 1px solid var(--border); }
    .trip:first-child { border-top: none; }
    .trip > button { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.1rem 0.75rem; text-align: left; padding: 0.65rem 0; background: none; color: var(--text); border-radius: 0; }
    .trip .shop { font-weight: 600; overflow-wrap: anywhere; }
    .trip .amt { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; }
    .trip small { color: var(--text-muted); font-size: 0.78rem; }
    .trip-items { list-style: none; margin: 0 0 0.75rem; padding: 0.6rem 0.75rem; background: var(--bg); border-radius: 8px; font-size: 0.86rem; }
    .trip-items li { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.15rem 0; }
    .item-link { background: none; border: none; padding: 0; color: var(--text); text-align: left; font: inherit; text-decoration: underline dotted var(--text-muted); text-underline-offset: 3px; }
    .item-link:hover { color: var(--accent); }
    .trip-items li span:last-child { font-variant-numeric: tabular-nums; color: var(--text-muted); white-space: nowrap; }
    .trip-foot { display: flex; justify-content: space-between; align-items: center; margin: -0.25rem 0 0.75rem; }
    .trip-foot button { font-size: 0.8rem; padding: 0.3rem 0.7rem; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text-muted); }
    .trip-foot button.danger { border-color: var(--red); color: var(--red); }
    .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 1rem; }
    .actions button { min-height: 42px; padding: 0 1.1rem; }
    .muted { color: var(--text-muted); font-size: 0.88rem; }
    /* Names are kept as said ("milk"); written here with a capital. */
    .cap { display: inline-block; }
    .cap::first-letter { text-transform: uppercase; }
    .err { color: var(--red); font-size: 0.88rem; margin: 0.6rem 0 0; }
    .recent { margin: 0.6rem 0 0; font-size: 0.85rem; color: var(--text-muted); }
    .recent button { background: none; border: none; color: var(--accent); padding: 0.2rem; font-size: 0.85rem; }
    .estimate { font-size: 0.85rem; color: var(--text-muted); margin: 0.6rem 0.2rem 0; }
    .estimate strong { color: var(--text); font-variant-numeric: tabular-nums; }
  `],
  template: `
    <div class="page">
      <!-- Kept at the top on a phone: the title with List, Spending or Recipes, and under it Add, or the month. -->
      <div class="top hh-sticky">
        <div class="head">
          <h1>{{ t('Shopping') }}</h1>
          <!-- HomeHub Shopping's 💬 Ask goes here (demo/tryout.component.ts); HomeHub's own page puts nothing. -->
          <ng-content select="[shopping-head]" />
          <div class="tabs" role="tablist" [attr.aria-label]="t('Shopping')">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'list'" (click)="setTab('list')">{{ t('List') }}</button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'kitchen'" (click)="setTab('kitchen')">{{ t('Kitchen') }}</button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'spending'" (click)="setTab('spending')">{{ t('Spending') }}</button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'recipes'" (click)="setTab('recipes')">{{ t('Recipes') }}</button>
          </div>
        </div>
        @if (tab() === 'list') {
          <form class="add" (submit)="$event.preventDefault(); add()">
            <input #addBox [(ngModel)]="typed" (ngModelChange)="splitOffer.set(null)" name="typed" [placeholder]="t('Add an item, or a few: milk, eggs')" maxlength="300" autocomplete="off" enterkeyhint="enter" [attr.aria-label]="t('Add to the list')" />
            <!-- pointerdown kept from the button so the typing box keeps the cursor and the phone keeps its keyboard -->
            <button type="submit" class="btn-primary" [disabled]="!typed.trim()" (pointerdown)="$event.preventDefault()">{{ t('Add') }}</button>
            <app-scan-tag [canRead]="!!view()?.receipts?.canRead" [offline]="store.offline()" [listNames]="openNames()" (scanned)="addScanned($event)" />
          </form>
          @if (splitOffer(); as o) {
            <div role="status" style="margin-top:0.6rem;padding:0.7rem 0.85rem;border-radius:10px;background:var(--surface);border:1px solid var(--border);font-size:0.92rem;line-height:1.5">
              <strong>{{ offerTitle(o.split!.length, !!o.shared) }}</strong>
              <div style="color:var(--text-muted)">{{ o.split!.join(' · ') }}</div>
              <div style="display:flex;gap:0.5rem;margin-top:0.55rem;flex-wrap:wrap">
                <button type="button" class="btn-primary" (click)="addNames(o.split!)">{{ t('Add {n}', { n: o.split!.length }) }}</button>
                @if (o.shared) { <button type="button" class="btn-ghost" (click)="splitOffer.set(null)">{{ t('No thanks') }}</button> }
                @else { <button type="button" class="btn-ghost" (click)="addNames(o.names)">{{ o.names.length > 1 ? t('Add as typed ({n})', { n: o.names.length }) : t('Add as typed') }}</button> }
              </div>
            </div>
          }
        } @else if (tab() === 'spending') {
          <div class="month-nav">
            <button type="button" class="arrow" (click)="go(-1)" [attr.aria-label]="t('The month before')">‹</button>
            <h2>{{ monthName(month()) }}</h2>
            <button type="button" class="arrow" (click)="go(1)" [disabled]="month() >= thisMonth" [attr.aria-label]="t('The month after')">›</button>
          </div>
        }
      </div>

      @if (tab() === 'list') {
        @for (r of recent(); track r.productId) {
          <p class="recent" role="status"><span class="cap">{{ r.name }}</span>{{ r.store ? t(': {when} at {store}. Added anyway.', { when: boughtText(r.day), store: r.store }) : t(': {when}. Added anyway.', { when: boughtText(r.day) }) }} <button type="button" (click)="removeRecent(r)">{{ t('Remove') }}</button></p>
        }
        @if (error() || store.error(); as e) { <p class="err" role="alert">{{ e }}</p> }
        @if (notice()) { <p role="status" style="margin:0.6rem 0 0;font-size:0.88rem;color:var(--green)">✓ {{ notice() }}</p> }
        @if (store.offline() && view()) {
          <p role="status" style="font-size:0.85rem;color:var(--text-muted);margin:0.6rem 0 0;padding:0.55rem 0.8rem;border-radius:10px;background:var(--surface);border:1px solid var(--border);line-height:1.45">📵 {{ store.waiting() ? t('No connection to HomeHub. Changes are kept on this phone and sent when you’re back · {waiting}.', { waiting: pending(store.waiting()) }) : t('No connection to HomeHub. Changes are kept on this phone and sent when you’re back.') }}</p>
        }

        @if (view(); as v) {
          @if (kitchenLine(); as k) {
            <button type="button" (click)="setTab('kitchen')" style="display:block;width:100%;margin:0 0 0.8rem;padding:0.65rem 0.9rem;border-radius:12px;background:var(--surface);border:1px solid var(--border);color:var(--text);font:inherit;font-size:0.92rem;text-align:left">🍳 {{ k }} <span aria-hidden="true">›</span></button>
          }
          @for (w of waiting(); track w.key) {
            <div role="group" [attr.aria-label]="t('Waiting for a receipt')" style="margin:0 0 0.8rem;padding:0.75rem 0.9rem;border-radius:12px;background:var(--surface);border:1px solid #f59e0b">
              <div style="font-size:0.75rem;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#f59e0b">🧾 {{ t('Waiting for a receipt') }}</div>
              <div style="margin-top:0.25rem;font-size:1rem"><b>{{ w.store }}</b> · {{ waitingDay(w.day) }} · {{ w.ids.length === 1 ? t('1 item') : t('{n} items', { n: w.ids.length }) }}@if (waitingMoney(w); as m) { · <b>{{ m }}</b> }</div>
              <div style="font-size:0.82rem;color:var(--text-muted);margin-top:0.15rem">{{ w.names.slice(0, 5).join(', ') }}{{ w.names.length > 5 ? '…' : '' }}</div>
              <div style="font-size:0.85rem;margin-top:0.4rem;line-height:1.45">{{ t('When you have {shop}’s receipt, tap Done shopping and take a photo of it, or type its total.', { shop: w.store }) }}</div>
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.6rem">
                <button type="button" class="btn-primary" style="min-height:40px;padding:0 0.9rem" (click)="doneWith(w.key)">{{ t('Done shopping') }} ›</button>
                <button type="button" class="btn-ghost" style="min-height:40px;padding:0 0.9rem" (click)="backInCart(w)">{{ t('Back in the cart') }}</button>
              </div>
            </div>
          }
          <!-- Can still return (returns-logic.ts): HomeHub Shopping only for now; a last day 2 days away or less. -->
          @if (tryout) { <app-returns-card mode="soon" (open)="setTab('spending')" /> }
          @if (saveNudge(); as n) {
            <div role="note" style="margin:0 0 0.8rem;padding:0.75rem 0.9rem;border-radius:12px;background:var(--surface);border:1px solid #f59e0b;font-size:0.92rem;line-height:1.45">
              💾 {{ n === 1 ? t('1 trip isn’t saved anywhere else. Save a copy, so clearing the browser doesn’t lose it.') : t('{n} trips aren’t saved anywhere else. Save a copy, so clearing the browser doesn’t lose them.', { n }) }}
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.55rem">
                <button type="button" class="btn-primary" style="min-height:40px;padding:0 0.9rem" (click)="keeping!.save()">{{ t('Save a copy') }}</button>
                <button type="button" class="btn-ghost" style="min-height:40px;padding:0 0.9rem" (click)="saveLater(n)">{{ t('Later') }}</button>
              </div>
            </div>
          }
          @if (holiday(); as h) {
            <div role="note" style="margin:0 0 0.8rem;padding:0.75rem 0.9rem;border-radius:12px;background:var(--surface);border:1px solid var(--border);font-size:0.92rem;line-height:1.45">
              {{ h.icon }} {{ h.text }}
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.55rem">
                <button type="button" class="btn-primary" style="min-height:40px;padding:0 0.9rem" (click)="addNames(h.names); holidayDone(h.key)">{{ h.names.length === 1 ? t('Add it') : t('Add these ({n})', { n: h.names.length }) }}</button>
                <button type="button" class="btn-ghost" style="min-height:40px;padding:0 0.9rem" (click)="holidayDone(h.key)">{{ t('Not this year') }}</button>
              </div>
            </div>
          }
          <h2 class="list-h" id="list-title">{{ t('Shopping list') }}{{ open().length + inCart().length ? ' · ' + (open().length + inCart().length) : '' }}</h2>
          @if (open().length || !inCart().length) {
            <button type="button" class="btn-primary" (click)="cartOnly.set(false); shopping.set(true)"
                    style="width: 100%; min-height: 3.6rem; margin: 0 0 0.9rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0 1rem; text-align: left">
              <span style="display: flex; flex-direction: column; gap: 0.1rem"><span style="font-size: 1rem; font-weight: 700">{{ t('Start shopping') }}</span>
                <span style="font-size: 0.75rem; font-weight: 500; opacity: 0.85">{{ open().length ? t('By aisle, tap a row as it goes in the cart') : t('No list? Add things as they go in the cart') }}</span></span>
              <span aria-hidden="true" style="font-weight: 700">{{ open().length || '' }} ›</span>
            </button>
          }
          @if (v.items.length) {
            <ul class="list" aria-labelledby="list-title">
              @for (i of open(); track i.id) { <ng-container *ngTemplateOutlet="row; context: { $implicit: i }" /> }
              @if (inCart().length) {
                <li class="cart-head"><span>{{ t('In the cart') }} · {{ inCart().length }}</span><button type="button" (click)="untickAll()">{{ t('Untick all') }}</button></li>
                @for (i of inCart(); track i.id) { <ng-container *ngTemplateOutlet="row; context: { $implicit: i }" /> }
              }
            </ul>
            @if (v.estimate?.priced && open().length) {
              @let e = estimateText(v.estimate!);
              <p class="estimate">{{ e[0] }}<strong>{{ money(v.estimate!.cents) }}</strong>{{ e[1] }}</p>
            }
            @if (cheaper(); as c) { <p class="estimate">💡 {{ cheaperText(c) }}</p> }
            @if (open().length) {
              <button type="button" class="btn-ghost" (click)="sendList()" style="margin-top:0.7rem;font-size:0.88rem">📤 {{ t('Send list') }}</button>
            }
          } @else if (!steps()) {
            <div class="empty"><strong>{{ t('The list is empty') }}</strong>{{ tryout ? t('Add what you need above.') : t('Add what you need above, or say it to a voice speaker.') }}</div>
          }
          @if (steps()) {
            <!-- HomeHub Shopping, until the first trip of their own is saved (2026-12-28): what to do, in three steps. -->
            <app-how-it-works [empty]="!v.items.length" (seen)="stepsSeen()" />
          }
          @if (view()?.due?.length) {
            <app-running-low [due]="view()!.due!" (add)="addOne($event, true)" (open)="sheetFor.set($event)" (notYet)="notYet($event)" (dontSuggest)="dontSuggest($event)" />
          }
          @if (view()?.usual?.length) {
            <div class="usual" [attr.aria-label]="t('Often bought')">
              <span class="usual-label">{{ t('Often bought') }}</span>
              @for (u of view()!.usual; track u) { <button type="button" class="chip" (click)="addOne(u)" [attr.aria-label]="t('Add {name}', { name: u })"><b>+</b><span class="cap">{{ u }}</span></button> }
            </div>
          }
          @if (!waiting().length && !saveNudge() && !steps()) { <ng-content select="[shopping-tip]" /> }
          @if (!tryout) {
          <p class="voice">{{ t('By voice or in Chat:') }} <q>add milk to the shopping list</q>, <q>加牛奶落購物清單</q>, <q>把牛奶加到购物清单</q>, <q>thêm sữa vào danh sách mua sắm</q>, <q>what’s on the shopping list?</q>. {{ t('Prices:') }} <q>how much was milk last time?</q>, <q>上次牛奶幾錢？</q>, <q>哪里买鸡蛋最便宜？</q>, <q>sữa lần trước bao nhiêu?</q></p>
          <p class="voice">{{ t('Someone without HomeHub?') }} <button type="button" (click)="sharingTryout.set(true)" style="background:none;border:none;padding:0;color:var(--accent);font:inherit;text-decoration:underline">{{ t('Show them HomeHub Shopping’s QR code') }}</button>{{ t(': they can keep a list and shop with it on their phone, free.') }}</p>
          <p class="voice">{{ t('Kept a list in HomeHub Shopping?') }} <button type="button" (click)="importBox.click()" [disabled]="importing()" style="background:none;border:none;padding:0;color:var(--accent);font:inherit;text-decoration:underline">{{ importing() ? t('Bringing it in…') : t('Import a saved list') }}</button>
            <input #importBox type="file" accept=".json,application/json" hidden (change)="importList($event)" /></p>
          }
        } @else {
          <p class="muted" style="margin-top:1rem">{{ t('Loading…') }}</p>
        }

        <div class="bar" #bar>
          <div class="bar-inner">
            <span class="count">
              @if (inCart().length) { @let c = cartCount(); <button type="button" style="min-height:46px;padding:0;background:none;border:0;color:inherit;font:inherit;text-align:left;text-decoration:underline dotted;text-underline-offset:3px;cursor:pointer" (click)="showCart()" [attr.aria-label]="t('Show what’s in the cart')">🛒 {{ c[0] }}<strong>{{ inCart().length }}</strong>{{ c[1] }}@if (cartMoney(); as m) { · <strong>{{ m }}</strong> }</button> }
              @else if (open().length) { <span class="hint">{{ t('{n} to get. Tap each as it goes in the cart.', { n: open().length }) }}</span> }
              @else { <span class="hint">{{ t('Back from the shops?') }}</span> }
            </span>
            <button type="button" class="btn-primary" (click)="doneShopping()">{{ t('Done shopping') }}</button>
          </div>
        </div>
      }

      @if (tab() === 'kitchen') {
        @if (tryout) {
          <!-- HomeHub Shopping: the phone's own simple Kitchen (phone-kitchen.component.ts), not HomeHub's. -->
          @defer (on immediate) { <app-phone-kitchen /> } @placeholder { <p style="color:var(--text-muted);padding:1rem 0">…</p> }
        } @else {
          <app-dinner-ideas />
          <app-use-soon-card />
          <app-freezer />
          <app-use-soon-reminder />
        }
      }

      @if (tab() === 'recipes') { <app-recipe-book [canAdd]="!tryout" /> }

      @if (tab() === 'spending') {
        @if (justSaved(); as j) {
          <app-trip-saved [line]="savedLine(j)" (back)="setTab('list'); scrollTop()" />
        }
        @if (tryout) { <app-returns-card [reload]="spending()" (changed)="loadSpending()" /> }
        @if (keeping; as k) {
          <div role="note" [style.border-color]="k.unsaved() ? '#f59e0b' : null" style="margin:0 0 1rem;padding:0.8rem 0.9rem;border-radius:12px;background:var(--surface);border:1px solid var(--border);font-size:0.88rem;line-height:1.5;color:var(--text-muted)">
            <strong style="color:var(--text)">{{ t('Kept in this browser only.') }}</strong>
            {{ k.iphoneTip ? t('Clearing the browser’s data, or not opening it for 7 days on an iPhone, erases it.') : t('Clearing the browser’s data erases it.') }}
            @if (k.unsaved()) { <strong style="color:#f59e0b">{{ k.unsaved() === 1 ? t('1 trip isn’t saved anywhere else.') : t('{n} trips aren’t saved anywhere else.', { n: k.unsaved() }) }}</strong> }
            @else if (k.lastSaved()) { {{ t('Last saved {when}.', { when: ago(k.lastSaved()!) }) }} }
            @if (k.iphoneTip) { <br>{{ t('On an iPhone, add it to your Home Screen (Share → Add to Home Screen) and Safari keeps it.') }} }
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin:0.6rem 0 0.5rem">
              <button type="button" class="btn-primary" style="min-height:2.5rem;padding:0 1rem" (click)="k.save()">{{ t('Save a copy') }}</button>
              @if (k.canInstall()) { <button type="button" class="btn-ghost" style="min-height:2.5rem;padding:0 1rem" (click)="k.install()">{{ t('Add to home screen') }}</button> }
            </div>
            {{ t('With HomeHub at home, it’s kept for good and shared with your family.') }}
          </div>
        }
        @if (spending(); as s) {
          @let shops = groceryTrips(s);
          @let ordered = onlineCents(s);
          <div class="total"><strong>{{ money(s.totalCents) }}</strong><span>{{ s.dining?.trips || ordered ? (shops === 1 ? t('1 trip, groceries') : t('{n} trips, groceries', { n: shops })) : (shops === 1 ? t('1 trip') : t('{n} trips', { n: shops })) }}</span>
            @if (s.dining?.trips && !ordered) {
              <span class="eat">🍽 {{ s.dining!.trips === 1 ? t('{amount} eating out, 1 meal · {all} in all', { amount: money(s.dining!.cents), all: money(s.totalCents + s.dining!.cents) }) : t('{amount} eating out, {n} meals · {all} in all', { amount: money(s.dining!.cents), n: s.dining!.trips, all: money(s.totalCents + s.dining!.cents) }) }}</span>
            } @else if (ordered) {
              @if (s.dining?.trips) { <span class="eat">🍽 {{ s.dining!.trips === 1 ? t('{amount} eating out, 1 meal', { amount: money(s.dining!.cents) }) : t('{amount} eating out, {n} meals', { amount: money(s.dining!.cents), n: s.dining!.trips }) }}</span> }
              @for (o of s.online!; track o.store) {
                <span class="eat">📦 {{ o.orders === 1 ? t('{amount} at {store}, 1 order', { amount: money(o.cents), store: o.store }) : t('{amount} at {store}, {n} orders', { amount: money(o.cents), store: o.store, n: o.orders }) }}</span>
              }
              <span class="eat">{{ t('{all} in all', { all: money(s.totalCents + (s.dining?.cents ?? 0) + ordered) }) }}</span>
            }
          </div>
          @if (monthLine(); as m) { <p class="pace" style="line-height:1.5">{{ m }}</p> }
          @else if (s.month === thisMonth && dayOfMonth <= 7 && lastMonthHad(s)) {
            <p class="pace"><button type="button" (click)="go(-1)" style="background:none;border:none;padding:0;color:var(--accent);font:inherit;text-decoration:underline">{{ t('How {month} went ›', { month: monthName(shiftMonth(s.month, -1)) }) }}</button></p>
          }
          @if (s.pace) { <p class="pace">{{ paceText(s.pace) }}</p> }
          @if (diningHint(s)) { <app-dining-hint (add)="addMeal()" (hide)="hideDiningHint()" /> }
          @if (s.months.length > 1) {
            <div class="chart" role="img" [attr.aria-label]="chartLabel(s)">
              @for (m of s.months; track m.month) {
                <button type="button" class="col" [class.on]="m.month === s.month" (click)="setMonth(m.month)" [attr.aria-label]="monthName(m.month) + ': ' + money(m.totalCents)">
                  <i [style.height.%]="barHeight(s, m.totalCents)"></i>
                  <span>{{ monthName(m.month, true) }}</span>
                </button>
              }
            </div>
          }

          @if (s.trips.length) {
            @if (s.byCategory.length) {
              <div class="card">
                <h3>{{ tryout ? t('By kind') : t('By kind, from receipts') }}</h3>
                <div class="rows">
                  @for (c of s.byCategory; track c.category) {
                    <div class="row"><span>{{ t(categoryName[c.category]) }}</span><span class="amt">{{ money(c.cents) }}</span>
                      <span class="meter"><i [style.width.%]="share(c.cents, s.byCategory[0].cents)"></i></span></div>
                  }
                  @if (s.taxCents) { <div class="row plain"><span>{{ t('Tax') }}</span><span class="amt">{{ money(s.taxCents) }}</span></div> }
                  @if (s.notItemizedCents) { <div class="row plain"><span>{{ t('Trips without a receipt') }}</span><span class="amt">{{ money(s.notItemizedCents) }}</span></div> }
                  @if (s.thrownOut?.items) { <div class="row plain"><span>{{ s.thrownOut!.items === 1 ? t('Thrown out this month · 1 item') : t('Thrown out this month · {n} items', { n: s.thrownOut!.items }) }}</span><span class="amt">{{ money(s.thrownOut!.cents) }}</span></div> }
                </div>
              </div>
            }
            @if (s.dining?.trips) {
              <div class="card">
                <h3>{{ t('Eating out') }}</h3>
                <div class="rows">
                  <div class="row plain"><span>🍽 {{ s.dining!.trips === 1 ? t('1 meal out, not in the total above') : t('{n} meals out, not in the total above', { n: s.dining!.trips }) }}</span><span class="amt">{{ money(s.dining!.cents) }}</span></div>
                  @if (s.dining!.tipCents) { <div class="row plain"><span>{{ t('Tips') }}</span><span class="amt">{{ money(s.dining!.tipCents) }}</span></div> }
                </div>
              </div>
            }
            @if (ordered) {
              <div class="card">
                <h3>{{ t('Online orders') }}</h3>
                <div class="rows">
                  @for (o of s.online!; track o.store) {
                    <div class="row plain"><span>📦 {{ o.store }} <small>· {{ o.orders === 1 ? t('1 order') : t('{n} orders', { n: o.orders }) }}</small></span><span class="amt">{{ money(o.cents) }}</span></div>
                  }
                  <div class="row plain"><span>{{ t('Not in the groceries total above. Food and drink from an order count as groceries.') }}</span></div>
                </div>
              </div>
            }
            <div class="card">
              <h3>{{ t('By shop') }}</h3>
              <div class="rows">
                @for (b of s.byStore; track $index) {
                  <div class="row"><span>{{ b.store || t('Shop not given') }} <small>· {{ b.trips === 1 ? t('1 trip') : t('{n} trips', { n: b.trips }) }}</small></span><span class="amt">{{ money(b.cents) }}</span>
                    <span class="meter"><i [style.width.%]="share(b.cents, s.byStore[0].cents)"></i></span></div>
                }
              </div>
            </div>
            <div class="card">
              <h3>{{ t('Trips') }}</h3>
              <ul class="trips">
                @for (trip of s.trips; track trip.id) {
                  <li class="trip">
                    <button type="button" (click)="toggleTrip(trip.id)" [attr.aria-expanded]="openTrip() === trip.id">
                      <span class="shop">{{ trip.store || t('Shop not given') }}</span><span class="amt">{{ money(trip.totalCents) }}</span>
                      <small>{{ dayName(trip.day) }} · {{ trip.kind === 'dining' ? '🍽 ' + (trip.tipCents ? t('Eating out, tip {amount}', { amount: money(trip.tipCents) }) : t('Eating out')) : trip.kind === 'online' ? '📦 ' + (trip.items.length === 1 ? t('Online order, 1 thing') : t('Online order, {n} things', { n: trip.items.length })) : trip.orderRef ? (trip.items.length === 1 ? t('1 grocery from an online order') : t('{n} groceries from an online order', { n: trip.items.length })) : trip.source === 'receipt' ? t('{n} items from the receipt', { n: trip.items.length }) : trip.items.length ? t('{n} from the list', { n: trip.items.length }) : t('total only') }}{{ trip.addedBy ? ' · ' + trip.addedBy : '' }}</small>
                    </button>
                    @if (openTrip() === trip.id) {
                      @if (trip.items.length) {
                        <ul class="trip-items">
                          @for (i of trip.items; track $index) {
                            <li>
                              @if (i.productId) {
                                <button type="button" class="item-link cap" (click)="sheetFor.set(i.productId)" [attr.aria-label]="t('About {name}', { name: i.name })">{{ i.name }}</button>
                              } @else {
                                <span class="cap">{{ i.name }}</span>
                              }
                              <span>{{ i.ret === 'returned' ? '↩ ' + t('Returned') + ' ' : '' }}{{ i.priceCents === null ? '' : money(i.priceCents) }}</span>
                            </li>
                          }
                          @if (trip.taxCents) { <li><span>{{ t('Tax') }}</span><span>{{ money(trip.taxCents) }}</span></li> }
                        </ul>
                      }
                      <div class="trip-foot">
                        <span class="muted"></span>
                        @if (confirmDelete() === trip.id) {
                          <span><button type="button" class="danger" (click)="deleteTrip(trip.id)">{{ t('Delete this trip') }}</button> <button type="button" (click)="confirmDelete.set(null)">{{ t('Keep') }}</button></span>
                        } @else {
                          <button type="button" (click)="confirmDelete.set(trip.id)">{{ t('Delete') }}</button>
                        }
                      </div>
                    }
                  </li>
                }
              </ul>
            </div>
          } @else {
            <div class="empty"><strong>{{ month() === thisMonth ? t('Nothing recorded this month yet') : t('Nothing recorded that month') }}</strong>
              @let a = afterShopping();
              {{ a[0] }}<b>{{ t('Done shopping') }}</b>{{ a[1] }}</div>
          }
        } @else {
          <p class="muted" style="margin-top:1rem">{{ t('Loading…') }}</p>
        }
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
        <div class="actions">
          @if (view()?.receipts?.canRead) {
            <button type="button" class="btn-primary" (click)="openDone('photos')">{{ t('Add a receipt') }}</button>
            <button type="button" class="btn-ghost" (click)="openDone('typed')">{{ t('Add a trip') }}</button>
          } @else {
            <button type="button" class="btn-primary" (click)="openDone('typed')">{{ t('Add a trip') }}</button>
          }
          @if (spending()?.trips?.length) { <button type="button" class="btn-ghost" (click)="downloadCsv()">⬇ {{ t('Spreadsheet (.csv)') }}</button> }
          <button type="button" class="btn-ghost" (click)="amazon.set(true)">📦 {{ t('Import Amazon orders') }}</button>
        </div>
        @if (amazon()) { <app-amazon-import (done)="amazonDone($event)" /> }
        @if (notice()) { <p role="status" style="margin:0.6rem 0 0;font-size:0.88rem;color:var(--green)">✓ {{ notice() }}</p> }
      }
    </div>

    <ng-template #row let-i>
      <li class="item" [class.done]="i.ticked">
        <button type="button" class="tick" (click)="tick(i)" [attr.aria-pressed]="i.ticked" [attr.aria-label]="i.ticked ? t('Take {name} out of the cart', { name: i.name }) : t('Put {name} in the cart', { name: i.name })">
          <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
        </button>
        <div class="what">
          @if (renaming() === i.id) {
            <input class="rename" [value]="i.name" (keydown.enter)="rename(i, $any($event.target).value)" (keydown.escape)="renaming.set(null)"
                   (blur)="rename(i, $any($event.target).value)" maxlength="80" [attr.aria-label]="t('Item name')" autofocus />
          } @else {
            <button type="button" class="name cap" (click)="renaming.set(i.id)" [attr.aria-label]="t('Rename {name}', { name: i.name })">{{ i.name }}</button>
            <span class="meta">{{ meta(i) }}</span>
          }
        </div>
        <button type="button" class="del" (click)="remove(i)" [attr.aria-label]="t('Remove {name}', { name: i.name })">×</button>
      </li>
    </ng-template>

    @if (shopping() && view(); as v) {
      <app-shop-mode [cartOnly]="cartOnly()" [items]="current()" [stores]="v.stores" [order]="v.aisleOrder ?? null" [canRead]="!!v.receipts.canRead" [offline]="store.offline()" [waiting]="store.waiting()" (tick)="tick($any($event))" (cart)="setCart($event)" (scanned)="addScanned($event)" (closed)="shopping.set(false); asideNow.set(false)" (done)="doneShopping()" [aside]="asideNow()" />
    }
    @if (choosingTrip()) {
      <div style="position:fixed;inset:0;z-index:70;background:rgba(0,0,0,0.55)" (click)="choosingTrip.set(false)" aria-hidden="true"></div>
      <section role="dialog" aria-modal="true" aria-labelledby="which-trip" style="position:fixed;left:0;right:0;bottom:0;z-index:71;max-width:720px;margin:0 auto;padding:1.1rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px));border-radius:18px 18px 0 0;background:var(--surface);border:1px solid var(--border)">
        <h2 id="which-trip" style="margin:0 0 0.8rem;font-size:1.1rem">{{ t('Which shop is it for?') }}</h2>
        @for (w of waiting(); track w.key) {
          <button type="button" (click)="doneWith(w.key)" style="display:block;width:100%;text-align:left;margin:0 0 0.5rem;padding:0.75rem 0.9rem;border-radius:12px;border:1px solid var(--border);background:var(--bg);color:var(--text);font:inherit">🧾 <b>{{ w.store }}</b> · {{ waitingDay(w.day) }} · {{ w.ids.length === 1 ? t('1 item') : t('{n} items', { n: w.ids.length }) }}@if (waitingMoney(w); as m) { · {{ m }} }</button>
        }
        @if (inCart().length) {
          <button type="button" (click)="doneWith(null)" style="display:block;width:100%;text-align:left;margin:0 0 0.5rem;padding:0.75rem 0.9rem;border-radius:12px;border:1px solid var(--border);background:var(--bg);color:var(--text);font:inherit">🛒 <b>{{ t('The cart now') }}</b> · {{ inCart().length === 1 ? t('1 item') : t('{n} items', { n: inCart().length }) }}@if (cartMoney(); as m) { · {{ m }} }</button>
        } @else {
          <button type="button" (click)="doneWith(null)" style="display:block;width:100%;text-align:left;margin:0 0 0.5rem;padding:0.75rem 0.9rem;border-radius:12px;border:1px solid var(--border);background:var(--bg);color:var(--text);font:inherit">＋ {{ t('Another trip') }}</button>
        }
        <button type="button" class="btn-ghost" style="margin-top:0.3rem" (click)="choosingTrip.set(false)">{{ t('Cancel') }}</button>
      </section>
    }
    @if (done(); as start) {
      <app-done-shopping [listItems]="doneItems()" [shop]="doneTrip()?.store ?? ''" [onDay]="doneTrip()?.day ?? ''" [stores]="view()?.stores ?? []" [canRead]="!!view()?.receipts?.canRead" [offline]="store.offline()"
        [privacyUrl]="view()?.receipts?.privacy ?? ''" [start]="start" [dining]="doneDining()" [canSetAside]="!doneFor()" (aside)="receiptLater()" (closed)="done.set(null); doneFor.set(null); doneDining.set(false)" (saved)="saved($event)" />
    }
    @if (sharingTryout()) {
      <app-share-qr [url]="tryoutUrl" [title]="t('HomeHub Shopping')" [note]="t('Scan with a phone’s camera: the shopping list and Shop mode, free, kept on that phone, with no HomeHub needed.')" (closed)="sharingTryout.set(false)" />
    }
    @if (sheetFor(); as pid) {
      <app-item-sheet [productId]="pid" (closed)="sheetFor.set(null)" (changed)="load(); loadSpending()" />
    }
  `,
})
export class ShoppingComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);
  readonly store = inject(ShoppingStore);
  /** The try-out on GitHub Pages: the built-in Recipes and its own simple Kitchen (phone-kitchen), no family recipes or voice. */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;
  /** The try-out's QR code, to pass it on to someone without HomeHub. */
  readonly sharingTryout = signal(false);
  readonly tryoutUrl = TRYOUT_URL;
  /** The try-out's records, kept in the browser: the note on Spending (tryout-keeping.ts). */
  readonly keeping = inject(TRYOUT_KEEPING, { optional: true });
  /** HomeHub Shopping: what's been used, so its tips suggest only the rest (shopping-used.ts). */
  private readonly usedBy = inject(SHOPPING_USED, { optional: true });

  /** HomeHub Shopping's three steps, shown until the first trip of their own is saved, or Got it. */
  private readonly stepsDone = signal(this.readSteps());
  readonly steps = computed(() => !!this.keeping && this.keeping.ownTrips() === 0 && !this.stepsDone());
  stepsSeen(): void {
    try { localStorage.setItem(STEPS_KEY, '1'); } catch { /* this visit only */ }
    this.stepsDone.set(true);
  }
  private readSteps(): boolean { try { return localStorage.getItem(STEPS_KEY) === '1'; } catch { return false; } }

  /** The trip just saved (Done shopping), said first on Spending until the tab changes. */
  readonly justSaved = signal<SavedTrip | null>(null);
  savedLine(j: SavedTrip): string {
    const amount = money(j.totalCents);
    const first = j.store ? t('{shop}, {amount}.', { shop: j.store, amount }) : t('{amount}.', { amount });
    if (j.kind === 'dining') return first + ' ' + t('Kept as eating out, apart from groceries.');
    const off = j.off === 1 ? t('1 thing came off your list.') : j.off ? t('{n} things came off your list.', { n: j.off }) : '';
    const next = j.priced ? t('Next time, Shop mode shows what each thing cost.') : t('Next time, add prices in Shop mode or read the receipt, and they’re remembered.');
    return [first, off, next].filter(Boolean).join(' ');
  }
  scrollTop(): void { scrollTo({ top: 0 }); }

  /** Done shopping's "Going on to another shop?": the cart, asking which shop this was, to set it aside. */
  readonly asideNow = signal(false);
  receiptLater(): void {
    this.done.set(null);
    this.asideNow.set(true);
    this.cartOnly.set(true);
    this.shopping.set(true);
  }
  readonly ago = ago;
  readonly t = t;
  readonly pending = pendingText;

  readonly money = money;
  /** Shopping trips this month, not meals out. */
  groceryTrips(s: Spending): number { return s.trips.filter((t) => (t.kind ?? 'groceries') === 'groceries').length; }
  /** Online orders that aren't groceries, all shops together. */
  onlineCents(s: Spending): number { return (s.online ?? []).reduce((a, o) => a + o.cents, 0); }

  /** Import Amazon orders is open (amazon-import.component.ts). */
  readonly amazon = signal(false);
  amazonDone(said: string | null): void {
    this.amazon.set(false);
    if (!said) return;
    this.notice.set(said);
    this.loadSpending();
  }
  readonly monthName = monthName;
  readonly paceText = paceText;
  readonly dayName = dayName;
  readonly categoryName = CATEGORY_NAME;
  readonly thisMonth = today().slice(0, 7);
  readonly dayOfMonth = Number(today().slice(8, 10));
  readonly shiftMonth = shiftMonth;

  // ── Ideas that need nothing from the household (shopping-ideas.ts) ──
  /** Cheaper at…: the shop where what's still to get has cost less. */
  readonly cheaper = computed(() => cheaperAt(this.open()));
  readonly cheaperText = cheaperText;
  /** A finished month in a sentence, at the top of Spending. */
  readonly monthLine = computed(() => { const s = this.spending(); return s ? monthSentence(s, this.thisMonth, !this.tryout || s.thrownOut != null) : null; });
  lastMonthHad(s: Spending): boolean { return (s.months.find((m) => m.month === shiftMonth(s.month, -1))?.trips ?? 0) > 0; }

  /** Before the holidays: what was bought for it last year, offered once a year until added or put off. */
  private readonly holidayOffer = signal<{ key: string; id: HolidayId; inDays: number; names: string[] } | null>(null);
  readonly holiday = computed(() => {
    const h = this.holidayOffer();
    if (!h) return null;
    const on = new Set((this.view()?.items ?? []).map((i) => i.name.trim().toLowerCase()));
    const names = h.names.filter((n) => !on.has(n.toLowerCase()));
    return names.length ? { key: h.key, names, icon: HOLIDAY_ICON[h.id], text: holidayText(h.id, h.inDays, names) } : null;
  });
  private loadHoliday(): void {
    const a = holidayAhead(today());
    if (!a) return;
    const key = `homehub.shop.holiday.${a.holiday.id}.${a.holiday.day.slice(0, 4)}`;
    try { if (localStorage.getItem(key)) return; } catch { /* asked again next time */ }
    const months = holidayWindow(a.lastYear).months;
    forkJoin(months.map((m) => this.http.get<{ trips: PastTrip[] }>(`/api/shopping/spending?month=${m}`).pipe(catchError(() => of({ trips: [] as PastTrip[] })))))
      .subscribe((all) => {
        const names = holidayBuys(all.flatMap((x) => x.trips), a.lastYear, []);
        if (names.length) this.holidayOffer.set({ key, id: a.holiday.id, inDays: a.inDays, names });
      });
  }
  holidayDone(key: string): void {
    try { localStorage.setItem(key, '1'); } catch { /* this visit only */ }
    this.holidayOffer.set(null);
  }

  /**
   * HomeHub Shopping: Save a copy is offered on the List after 3 trips not saved anywhere else (Later waits for 3
   * more), or once a trip has gone unsaved for a week (Later waits a week).
   */
  private readonly savedLater = signal(this.readLater());
  readonly saveNudge = computed(() => {
    const k = this.keeping, n = k?.unsaved() ?? 0, later = this.savedLater();
    if (!k || !n) return 0;
    if (n >= 3 && (n >= later.n + 3 || n < later.n)) return n;
    const since = k.unsavedSince(), now = Date.now();
    return since && now - Date.parse(since) >= SAVE_WEEK_MS && now - later.at >= SAVE_WEEK_MS ? n : 0;
  });
  saveLater(n: number): void {
    const later = { n, at: Date.now() };
    try { localStorage.setItem(SAVE_LATER_KEY, JSON.stringify(later)); } catch { /* this visit only */ }
    this.savedLater.set(later);
  }
  /** Later's trips count and when; a number alone (before 2026-12-31) is the count. */
  private readLater(): { n: number; at: number } {
    try {
      const v = JSON.parse(localStorage.getItem(SAVE_LATER_KEY) ?? '0') as unknown;
      if (typeof v === 'number') return { n: v, at: 0 };
      const o = v as { n?: unknown; at?: unknown };
      return { n: Number(o?.n) || 0, at: Number(o?.at) || 0 };
    } catch { return { n: 0, at: 0 }; }
  }

  readonly tab = signal<Tab>(this.savedTab());
  /** The list as it is on this phone: works with no signal (shopping-store.ts). */
  readonly view = this.store.view;
  readonly spending = signal<Spending | null>(null);
  readonly month = signal(this.thisMonth);
  readonly error = signal<string | null>(null);
  readonly done = signal<'choose' | 'photos' | 'typed' | null>(null);
  readonly renaming = signal<number | null>(null);
  readonly openTrip = signal<number | null>(null);
  /** The item sheet, open for this product. */
  readonly sheetFor = signal<number | null>(null);
  readonly confirmDelete = signal<number | null>(null);
  typed = '';

  readonly open = computed(() => (this.view()?.items ?? []).filter((i) => !i.ticked));
  readonly inCart = computed(() => (this.view()?.items ?? []).filter((i) => i.ticked && !i.held));
  /** All but what's set aside at another shop: Shop mode's list and cart. */
  readonly current = computed(() => (this.view()?.items ?? []).filter((i) => !i.held));
  /** Carts set aside at a shop while going on to another, each waiting for its receipt (shopping-logic.ts). */
  readonly waiting = computed(() => waitingTrips(this.view()?.items ?? []));
  /** Done shopping for one of them (its key), or for the cart in hand (null). */
  readonly doneFor = signal<string | null>(null);
  readonly doneTrip = computed(() => this.waiting().find((w) => w.key === this.doneFor()) ?? null);
  readonly doneItems = computed(() => itemsForDone(this.view()?.items ?? [], this.doneTrip() ? this.doneFor() : null));
  readonly choosingTrip = signal(false);

  private offs: (() => void)[] = [];

  ngOnInit(): void {
    this.load();
    this.loadHoliday();
    // Opened from a list someone sent (Send list): offered, never added unasked.
    const shared = sharedNames(location.hash);
    if (shared) {
      this.sharedOffer = shared;
      this.setTab('list');
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    if (this.tab() === 'spending') this.loadSpending();
    this.store.onRecent = (r) => this.noteRecent(r);
    // Another phone, Chat or a voice speaker changed it: the list itself is the store's (shopping-store.ts).
    this.offs.push(this.socket.onShopping(() => { if (this.tab() === 'spending') this.loadSpending(); if (this.tab() === 'list') this.loadKitchen(); }));
    this.offs.push(this.socket.onReconnect(() => { if (this.tab() === 'spending') this.loadSpending(); }));
  }

  ngOnDestroy(): void { this.offs.forEach((off) => off()); this.store.onRecent = null; }

  private savedTab(): Tab {
    try {
      const asked = new URLSearchParams(location.search).get('tab');
      const t = asked ?? localStorage.getItem(TAB_KEY);
      return t === 'spending' || t === 'recipes' || t === 'kitchen' ? t : 'list';
    } catch { return 'list'; }
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    this.justSaved.set(null);
    if (t !== 'list') this.usedBy?.used(t);
    this.error.set(null);
    try { localStorage.setItem(TAB_KEY, t); } catch { /* private browsing */ }
    if (t === 'spending') this.loadSpending();
    if (t === 'list') this.loadKitchen();
  }

  load(): void { this.store.load(); this.loadKitchen(); }

  /** The Kitchen tab in a line on the List: tonight's first dinner idea and how many things to use soon. */
  private readonly kitchen = signal<{ dish: string | null; useSoon: number } | null>(null);
  readonly kitchenLine = computed(() => {
    const k = this.kitchen();
    if (!k || (!k.dish && !k.useSoon)) return null;
    const soon = this.tryout
      ? (k.useSoon === 1 ? t('1 to use first') : k.useSoon ? t('{n} to use first', { n: k.useSoon }) : '')
      : (k.useSoon === 1 ? t('1 to use soon') : k.useSoon ? t('{n} to use soon', { n: k.useSoon }) : '');
    return [k.dish ? t('Tonight: {dish}', { dish: k.dish }) : '', soon].filter(Boolean).join(' · ');
  });
  private loadKitchen(): void {
    // HomeHub Shopping: its own Kitchen's Use these first (demo-kitchen.ts), no dinner.
    if (this.tryout) {
      this.http.get<{ kitchen: { first?: boolean }[] }>('/api/shopping/phone-kitchen').pipe(catchError(() => of({ kitchen: [] })))
        .subscribe((k) => this.kitchen.set({ dish: null, useSoon: k.kitchen.filter((x) => x.first).length }));
      return;
    }
    const lang = uiLang();
    forkJoin({
      soon: this.http.get<{ items: { name: string }[] }>('/api/shopping/use-soon').pipe(catchError(() => of({ items: [] }))),
      dinner: this.http.get<{ ideas: Record<'en' | 'yue' | 'zh' | 'vi', string>[] }>('/api/shopping/dinner').pipe(catchError(() => of({ ideas: [] }))),
    }).subscribe(({ soon, dinner }) => this.kitchen.set({ dish: dinner.ideas[0]?.[lang === 'es' ? 'en' : lang] ?? null, useSoon: new Set(soon.items.map((i) => i.name.toLowerCase())).size }));
  }

  /** A shared list waiting for the list to load, so what's on it already isn't offered again. */
  private sharedOffer: string[] | null = null;
  private readonly offerShared = effect(() => {
    const v = this.view();
    if (!v || !this.sharedOffer) return;
    const on = new Set(v.items.map((i) => i.name.trim().toLowerCase()));
    const fresh = this.sharedOffer.filter((n) => !on.has(n.toLowerCase()));
    const already = this.sharedOffer.length - fresh.length;
    this.sharedOffer = null;
    if (fresh.length) this.splitOffer.set({ names: fresh, split: fresh, shared: true });
    else this.notice.set(t('Everything on the shared list is on yours already.'));
    if (fresh.length && already) this.notice.set(already === 1 ? t('1 on the shared list is on yours already.') : t('{n} on the shared list are on yours already.', { n: already }));
  });

  loadSpending(): void {
    this.http.get<Spending>(`/api/shopping/spending?month=${this.month()}`).subscribe({
      next: (s) => this.spending.set(s),
      error: () => this.error.set(t('Spending couldn’t be loaded.')),
    });
  }

  private fail = (e: unknown) => {
    this.error.set(this.store.offline() ? t('That needs HomeHub: try again when you’re back.') : (e as { error?: { error?: string } })?.error?.error ?? t('That didn’t work. Try again.'));
    this.load();
  };

  private readonly addBox = viewChild<ElementRef<HTMLInputElement>>('addBox');
  private readonly barEl = viewChild<ElementRef<HTMLElement>>('bar');
  /**
   * How much of the screen the bottom bar takes, as --hh-bar on the page, so what's at the end of the page (and the
   * try-out's words under it) can be scrolled clear of it however tall the bar turns out on a phone (2026-12-26).
   */
  private readonly barRoom = effect((onCleanup) => {
    const el = this.barEl()?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--hh-bar', `${Math.ceil(innerHeight - el.getBoundingClientRect().top)}px`);
    const watch = new ResizeObserver(set);
    watch.observe(el, { box: 'border-box' });
    addEventListener('resize', set);
    set();
    onCleanup(() => { watch.disconnect(); removeEventListener('resize', set); root.style.removeProperty('--hh-bar'); });
  });

  /** Several dictated with no commas: the split offered before adding (typedPlan). */
  readonly splitOffer = signal<{ names: string[]; split: string[] | null; shared?: boolean } | null>(null);

  /** Adds what's typed, then puts the cursor back in the box for the next one. */
  add(): void {
    const plan = typedPlan(this.typed, splitRun);
    if (!plan.names.length) return;
    if (plan.split) { this.splitOffer.set(plan); return; }
    this.addNames(plan.names);
  }

  addNames(names: string[]): void {
    this.error.set(null);
    this.splitOffer.set(null);
    this.addBox()?.nativeElement.focus();
    for (const n of names) this.store.add(n);
    this.typed = '';
  }

  /**
   * Send list (2026-12-21): the phone's share sheet (Messages, WhatsApp, email) with what's still to get, on one line
   * and as a link that opens it in the try-out, for anyone, with or without HomeHub. Copied where there's no share sheet.
   */
  async sendList(): Promise<void> {
    const names = this.open().map((i) => i.name);
    if (!names.length) return;
    this.usedBy?.used('send');
    const base = this.tryout ? new URL('.', document.baseURI).href : TRYOUT_URL;
    const text = shareText(names, shareLink(base, names));
    try {
      if (navigator.share) { await navigator.share({ title: t('Shopping list'), text }); return; }
    } catch (e) { if ((e as Error)?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); this.notice.set(t('Copied the list: paste it into a message.')); }
    catch { this.error.set(t('It couldn’t be shared from this browser.')); }
  }

  /** The month shown as a spreadsheet (.csv), for Excel, Numbers or Google Sheets. */
  downloadCsv(): void {
    const s = this.spending();
    if (!s) return;
    const file = new Blob(['\ufeff' + tripsCsv(s.trips as never)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = `homehub-spending-${this.month()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /** "Already got it?": something just added that was bought very recently. Added all the same; Remove undoes it. */
  readonly recent = signal<Recent[]>([]);
  private recentTimer: ReturnType<typeof setTimeout> | undefined;
  private noteRecent(r: Recent[] | undefined): void {
    clearTimeout(this.recentTimer);
    this.recent.set(r ?? []);
    if (r?.length) this.recentTimer = setTimeout(() => this.recent.set([]), 15_000);
  }
  boughtText = boughtText;
  removeRecent(r: Recent): void {
    this.recent.update((list) => list.filter((x) => x !== r));
    const item = this.view()?.items.find((i) => i.name.toLowerCase() === r.name.toLowerCase());
    if (item) this.remove(item);
  }

  notYet(productId: number): void {
    this.http.post<View>(`/api/shopping/products/${productId}/snooze`, {}).subscribe({ next: (v) => this.store.set(v), error: this.fail });
  }

  dontSuggest(productId: number): void {
    this.http.post<View>(`/api/shopping/products/${productId}/remind`, { remind: 'never' }).subscribe({ next: (v) => this.store.set(v), error: this.fail });
  }

  /** low: from Running low, so the list says why it's there. */
  addOne(name: string, low = false): void {
    this.store.add(name, low);
  }

  tick(i: ShoppingItem): void {
    // At once on screen, and kept with no signal: in the shop, a tap shouldn't wait for the network.
    this.store.change(i.id, { ticked: !i.ticked });
  }

  untickAll(): void {
    for (const i of this.inCart()) this.tick(i);
  }

  rename(i: ShoppingItem, name: string): void {
    if (this.renaming() !== i.id) return;
    this.renaming.set(null);
    const n = name.trim();
    if (!n || n === i.name) return;
    this.store.change(i.id, { name: n });
  }

  remove(i: ShoppingItem): void {
    this.store.remove(i.id);
  }

  meta(i: ShoppingItem): string {
    const by = i.addedBy === 'voice' ? t('by voice') : i.addedBy ?? '';
    if (i.ticked) return `${t('In the cart')}${i.tickedBy ? ` · ${i.tickedBy}` : ''}`;
    return [by, ago(i.addedAt), reasonText(i.reason)].filter(Boolean).join(' · ');
  }

  /** Shop mode: the list by aisle over the whole screen, while shopping. */
  readonly shopping = signal(false);

  /** How many and the price, typed in the cart in Shop mode: shown at once, saved for every phone. */
  /** The names still to get, for the scan panel to say one's on the list already. */
  readonly openNames = computed(() => (this.view()?.items ?? []).filter((i) => !i.ticked).map((i) => i.name));

  /**
   * From a scanned price tag (scan-tag.component.ts): added, unless it's on the list already, with its price as "your
   * price", or in Shop mode put in the cart. Kept on the phone with no signal, like any change.
   */
  addScanned(s: Scanned): void {
    const k = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
    const on = (this.store.view()?.items ?? []).find((i) => !i.ticked && k(i.name) === k(s.name));
    const id = on ? on.id : this.store.add(s.name);
    const change: ItemChange = { unit: s.unit, ...(s.priceCents !== null ? { priceCents: s.priceCents } : {}) };
    if (s.quantity !== null) change.quantity = s.quantity;
    if (s.cart) { change.ticked = true; change.quantity ??= 1; }
    this.store.change(id, change);
    if (s.photo) void keepTagPhoto(id, s.photo);
  }

  setCart(c: CartChange): void {
    const { id, ...change } = c;
    this.store.change(id, change);
  }

  /** Done shopping in Shop mode: saving the trip needs HomeHub, so with no signal the cart waits on the phone. */
  doneShopping(): void {
    this.shopping.set(false);
    if (this.store.offline()) this.error.set(t('Your cart is kept on this phone. Tap Done shopping when HomeHub can be reached, to save the trip.'));
    else if (this.waiting().length) this.choosingTrip.set(true);
    else { this.doneFor.set(null); this.openDone('choose'); }
  }
  /** Done shopping for a cart set aside at a shop (its key), or the cart in hand (null). */
  doneWith(key: string | null): void {
    this.choosingTrip.set(false);
    if (this.store.offline()) { this.error.set(t('Your cart is kept on this phone. Tap Done shopping when HomeHub can be reached, to save the trip.')); return; }
    this.doneFor.set(key);
    this.openDone('choose');
  }
  /** A set-aside cart put back in the cart in hand. */
  backInCart(w: WaitingTrip): void { for (const id of w.ids) this.store.change(id, { held: null }); }
  waitingDay(day: string): string { return day === today() ? t('today') : dayName(day); }
  /** What it came to, with tax; nothing when no price was typed for any of it. */
  waitingMoney(w: WaitingTrip): string {
    if (!w.cents) return '';
    return money(w.cents + (cartTax(w.cents, savedTaxRate()) ?? 0)) + (w.unpriced ? ' + ' + (w.unpriced === 1 ? t('1 without a price') : t('{n} without a price', { n: w.unpriced })) : '');
  }

  /** Import a saved list: a file from the shopping try-out's Save my list (shopping-import.ts). */
  readonly importing = signal(false);
  async importList(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set(null);
    const plan = readImport(await file.text());
    if (typeof plan === 'string') { this.error.set(plan); return; }
    if (!confirm(t('Add {what} from the file?', { what: importText(plan) }))) return;
    this.importing.set(true);
    try {
      if (plan.items.length) {
        const v = await firstValueFrom(this.http.post<View>('/api/shopping/items', { names: plan.items.map((i) => i.name) }));
        for (const i of plan.items) {
          const change = cartChange(i);
          const on = v.items.find((x) => x.name.toLowerCase() === i.name.toLowerCase());
          if (change && on) await firstValueFrom(this.http.patch<View>(`/api/shopping/items/${on.id}`, change));
        }
      }
      // Orders from Amazon's file go in by order number, so one already here isn't added twice.
      // A line taken back to the shop in HomeHub Shopping (returns-logic.ts) is already off the trip's total: leave it out.
      const trips = plan.trips.map((x) => ({ ...x, items: x.items.filter((i) => i.ret !== 'returned').map(({ ret: _, ...i }) => i) }));
      const orders = trips.filter((x) => x.orderRef);
      // The rest go in the same way: a trip already here (the same day, shop, total and lines) is left out, so the same
      // file twice adds them once.
      let added = 0, already = 0;
      for (const p of [orders, trips.filter((x) => !x.orderRef)]) {
        for (let i = 0; i < p.length; i += 400) {
          const r = await firstValueFrom(this.http.post<{ added: number; already: number }>(p === orders ? '/api/shopping/orders/import' : '/api/shopping/trips/import', p === orders ? { orders: p.slice(i, i + 400) } : { trips: p.slice(i, i + 400) }));
          added += r.added; already += r.already;
        }
      }
      const brought = importText({ items: plan.items, trips: plan.trips.slice(0, added) });
      const left = already === 1 ? t('1 trip') : t('{n} trips', { n: already });
      this.notice.set([brought ? t('Brought in {what}.', { what: brought }) : '', already ? t('Already here, so left out: {trips}.', { trips: left }) : ''].filter(Boolean).join(' '));
    } catch (err) {
      this.error.set((err as { error?: { error?: string } })?.error?.error ?? t('Some of it couldn’t be brought in. What was added is on the list.'));
    } finally {
      this.importing.set(false);
      this.load();
      this.loadSpending();
    }
  }
  readonly notice = signal<string | null>(null);

  openDone(start: 'choose' | 'photos' | 'typed'): void { this.error.set(null); this.doneDining.set(false); this.done.set(start); }

  /** Done shopping for a meal out: Dining out from the start (2026-12-28). */
  readonly doneDining = signal(false);
  /** 🍽 Add a meal out (Spending's eating-out line, and HomeHub Shopping's tip and Ask): a restaurant's bill. */
  addMeal(): void {
    if (this.tab() !== 'spending') this.setTab('spending');
    // Read the bill from a photo, or type what it came to: Done shopping's first step, as a meal out.
    this.openDone('choose');
    this.doneDining.set(true);
  }
  /**
   * Spending's eating-out line: while there are grocery trips but no meal out has ever been kept (in the months
   * shown), until ✕.
   */
  diningHint(s: Spending): boolean {
    return !this.diningHintHidden() && !s.dining?.trips && s.months.some((m) => m.trips > 0) && !s.months.some((m) => (m.diningCents ?? 0) > 0);
  }
  readonly diningHintHidden = signal(((): boolean => { try { return localStorage.getItem(DINING_HINT_KEY) === 'off'; } catch { return false; } })());
  hideDiningHint(): void { this.diningHintHidden.set(true); try { localStorage.setItem(DINING_HINT_KEY, 'off'); } catch { /* this visit only */ } }

  /**
   * After Done shopping: Spending, at the trip's own month (a receipt from last month is filed there) with the trip
   * open, so its items can be checked. The tab isn't remembered, so the page still opens on the list next time.
   */
  saved(trip: SavedTrip | null): void {
    this.done.set(null);
    this.doneDining.set(false);
    this.doneFor.set(null);
    forgetBudget();
    this.load();
    const m = trip?.day.slice(0, 7) ?? this.thisMonth;
    this.month.set(m <= this.thisMonth ? m : this.thisMonth);
    this.openTrip.set(trip?.id ?? null);
    this.confirmDelete.set(null);
    this.tab.set('spending');
    this.error.set(null);
    this.loadSpending();
    this.justSaved.set(trip);
    scrollTo({ top: 0 });
  }

  go(n: number): void { this.setMonth(shiftMonth(this.month(), n)); }

  setMonth(m: string): void {
    if (m > this.thisMonth) return;
    this.month.set(m);
    this.openTrip.set(null);
    this.loadSpending();
  }

  toggleTrip(id: number): void { this.confirmDelete.set(null); this.openTrip.set(this.openTrip() === id ? null : id); }

  deleteTrip(id: number): void {
    this.http.delete(`/api/shopping/trips/${id}`).subscribe({
      next: () => { this.confirmDelete.set(null); this.openTrip.set(null); this.loadSpending(); },
      error: () => this.error.set(t('The trip couldn’t be deleted.')),
    });
  }

  barHeight(s: Spending, cents: number): number {
    const top = Math.max(...s.months.map((m) => m.totalCents), 1);
    return Math.max(2, (cents / top) * 100);
  }

  share(cents: number, top: number): number { return top > 0 ? Math.max(2, (cents / top) * 100) : 0; }

  chartLabel(s: Spending): string {
    return t('Spending by month: {months}', { months: listJoin(s.months.map((m) => `${monthName(m.month)} ${money(m.totalCents)}`)) });
  }

  /** "Add 3 items?", or "…from a shared list?". */
  offerTitle(n: number, shared: boolean): string {
    if (shared) return n === 1 ? t('Add 1 item from a shared list?') : t('Add {n} items from a shared list?', { n });
    return n === 1 ? t('Add 1 item?') : t('Add {n} items?', { n });
  }

  /** What's before and after the estimate's amount, shown in bold between them. */
  estimateText(e: { priced: number; unpriced: number }): [string, string] {
    const one = e.priced === 1, m = e.unpriced;
    const s = m
      ? (one ? t('About {amount} for 1 item, from what it last cost; {m} with no price yet.', { amount: CUT, m })
             : t('About {amount} for {n} items, from what each last cost; {m} with no price yet.', { amount: CUT, n: e.priced, m }))
      : (one ? t('About {amount} for 1 item, from what it last cost.', { amount: CUT })
             : t('About {amount} for {n} items, from what each last cost.', { amount: CUT, n: e.priced }));
    return around(s);
  }

  /** The bar's "3 in the cart, 2 to get", around the bold number. */
  cartCount(): [string, string] {
    const m = this.open().length;
    return around(m ? t('{n} in the cart, {m} to get', { n: CUT, m }) : t('{n} in the cart', { n: CUT }));
  }

  /** The bar's count, tapped: the cart slides up over the list, as in Shop mode, to change how many and the price. */
  readonly cartOnly = signal(false);
  /** The bar's "· $21.51": the cart so far, with the sales tax when a rate is set on this phone (Shop mode's cart). */
  cartMoney(): string | null {
    const cents = cartSubtotal(this.view()?.items ?? []).cents;
    return cents > 0 ? money(cents + (cartTax(cents, savedTaxRate()) ?? 0)) : null;
  }
  showCart(): void { this.cartOnly.set(true); this.shopping.set(true); }

  /** "After shopping, tap Done shopping on the list…", around the bold button name. */
  afterShopping(): [string, string] {
    return around(t('After shopping, tap {button} on the list, or add a trip here.', { button: CUT }));
  }
}

/** Where a bold value goes in a sentence, so each language can put it where its words need it. */
const CUT = '\u0000';
function around(s: string): [string, string] {
  const i = s.indexOf(CUT);
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + CUT.length)];
}
