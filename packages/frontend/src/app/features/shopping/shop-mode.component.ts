import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { AISLE_ICON, aisleDone, aisleGroups, budgetText, toGoCents, cartItems, cartLine, cartQuantity, cartSubtotal, today, cartTax, parseTaxRate, savedTaxRate, saveTaxRate, cartUnit, CART_UNITS, lastIn, unitPriceText, lastPriceNote, lastPriceText, money, parseMoney, moneyInput, quantityText, stepQuantity, toGoText, priceVerdict, bookNote, parseDeal, dealText, aisleName, moveAisle, AISLE_ORDER, reasonText, unitWord, unitChoice, type CartUnit, type Category, type ShopItem } from './shopping-logic';
import { SHOPPING_TRYOUT, ShoppingStore, type ShoppingView } from './shopping-store';
import { warmReader } from './price-reader';
import { readTagPhoto } from './tag-reader';
import { ScanTagComponent, type Scanned } from './scan-tag.component';
import { CameraIconComponent } from '../../shared/camera-icon.component';
import { keepTagPhoto, loadTagPhotos, tagPhotoIds } from './tag-photos';
import { t } from '../../shared/ui-lang';
import { SHOPPING_USED } from './shopping-used';

/** A change to an item in the cart: how many, one's (or a pound's, ounce's or kilogram's) price, or which. */
export interface CartChange { id: number; quantity?: number; priceCents?: number | null; unit?: CartUnit; aisle?: Category; held?: { store: string; day: string } | null }

/** The trip's budget on this phone, in cents: set in Shop mode, forgotten once the trip is saved (forgetBudget). */
const BUDGET_KEY = 'homehub.shop.budget';
function loadBudget(): number | null {
  try { const c = Number(localStorage.getItem(BUDGET_KEY)); return Number.isInteger(c) && c > 0 ? c : null; } catch { return null; }
}
/** After Done shopping saves the trip: the next one starts without a budget. */
const TIP_KEY = 'hh-shop-price-tip';
function tipSeen(): boolean { try { return localStorage.getItem(TIP_KEY) === '1'; } catch { return false; } }
export function forgetBudget(): void { try { localStorage.removeItem(BUDGET_KEY); } catch { /* none */ } }

/** Long enough to notice a mis-tap while walking: 10 seconds, or until the next tap. */
const UNDO_MS = 10_000;

type WakeLockSentinel = { release(): Promise<void> };
type WakeLockNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> } };

/**
 * Shop mode (2026-12-19): the list over the whole screen while shopping, by part of the store in the order it's
 * usually walked (aisleGroups), each row one big tap to put it in the cart, with Undo for 10 seconds and how many
 * are in, and what each cost last time ($3.49/lb, $0.99 each). The cart opens as a sheet over the list (🛒 at the
 * bottom, or Add price under Undo), so the list keeps its place; in it, how many and the price can be typed
 * (saved on the item for every phone, and kept by a trip saved without a receipt), with the subtotal so far. The screen stays on while it's open (the Wake Lock API, where the browser has it). The phone's back
 * button closes it. With cartOnly, just the cart slides up over the Shopping page's list (its bar's "4 in the cart"),
 * and closing it goes back to that list.
 */
@Component({
  selector: 'app-shop-mode',
  standalone: true,
  imports: [NgTemplateOutlet, ScanTagComponent, CameraIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.background]': "cartOnly() ? 'transparent' : null", '[style.--kb.px]': 'kb()', '[class.typing]': 'kb() > 0', '[style.--vvh.px]': 'vvh()', '(focusin)': 'showFocused($event)', '(focusout)': 'afterTyping()' },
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
    li.row { display: flex; align-items: center; background: var(--surface); }
    li.row .it { flex: 1; min-width: 0; }
    .pr { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 0.2rem; padding: 0.5rem 0.9rem 0.5rem 0; font-size: 0.9rem; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pr small { font-size: 0.68rem; color: var(--text-muted); }
    .pb { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 2.5rem; padding: 0 0.7rem 0 0.55rem; border-radius: 10px; border: 1px solid #3b82f6aa; background: #3b82f61f; color: inherit; font: inherit; font-weight: 650; }
    .pb app-camera-icon, .pb.none { color: #93c5fd; }
    .scrim { position: fixed; inset: 0; z-index: 2; background: rgba(0, 0, 0, 0.55); }
    .sheet { position: fixed; left: 0; right: 0; bottom: var(--kb, 0px); z-index: 3; max-height: min(86dvh, calc(var(--vvh, 100dvh) - 0.5rem)); display: flex; flex-direction: column; background: var(--bg);
      border-radius: 20px 20px 0 0; border-top: 1px solid var(--border); box-shadow: 0 -12px 40px rgba(0,0,0,0.5); transition: transform 0.18s; }
    .grab { flex: none; padding: 0.55rem 1rem 0.6rem; touch-action: none; }
    .grab::before { content: ''; display: block; width: 2.6rem; height: 5px; margin: 0 auto 0.55rem; border-radius: 3px; background: var(--border); }
    .grab h2 { margin: 0; color: var(--green); }
    .sheet .list { flex: 1; overflow-y: auto; padding: 0 1rem 0.5rem; }
    .sheet li { background: var(--surface); }
    .sheet .foot { position: sticky; bottom: 0; }
    /* Short of room (the keyboard up, big text): the sheet scrolls rather than squeezing its parts. */
    :host(.typing) .sheet { overflow-y: auto; } .sheet > .grab, .sheet > ul { flex-shrink: 0; }
    .totals { flex: none; padding: 0.6rem 1.25rem 0.4rem; border-top: 1px solid var(--border); background: var(--surface); font-variant-numeric: tabular-nums; }
    .tr { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 2rem; color: var(--text-muted); }
    .tr b { color: var(--text); font-weight: 600; }
    .tr.hero { color: var(--text); font-size: 1.15rem; font-weight: 700; } .tr.hero b { font-size: 1.6rem; font-weight: 800; }
    .tr.sum { margin-top: 0.3rem; padding-top: 0.35rem; border-top: 1px dashed var(--border); font-size: 1.35rem; } .tr.sum b { font-size: 2.3rem; line-height: 1.15; }
    .tr input { width: 4.2rem; margin: 0 0.3rem 0 0.6rem; padding: 0.3rem 0.5rem; text-align: right; }
    .rate { padding: 0.25rem 0; background: none; border: none; color: inherit; font: inherit; } .rate span, .rate.add { color: var(--accent); }
    .unpriced { margin: 0.15rem 0 0.1rem; font-size: 0.82rem; color: #f59e0b; }
    .carts { flex: 1; min-height: 3rem; display: flex; align-items: center; gap: 0.5rem; padding: 0 0.9rem; border-radius: 12px; background: color-mix(in srgb, var(--green) 16%, var(--bg));
      color: var(--text); font-weight: 700; font-size: 0.95rem; font-variant-numeric: tabular-nums; text-align: left; white-space: nowrap; }
    .carts .go { margin-left: auto; color: var(--text-muted); }
    .cl { display: flex; align-items: center; gap: 0.75rem; padding: 0.55rem 1rem 0.2rem 0.6rem; }
    .out { width: 2.6rem; height: 2.6rem; flex: none; padding: 0; background: transparent; display: grid; place-items: center; border-radius: 50%; }
    .cl .nm b { font-size: 1rem; }
    .lt { font-weight: 700; font-variant-numeric: tabular-nums; }
    .lt.none { font-weight: 500; color: var(--text-muted); font-size: 0.8rem; }
    .ed { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; padding: 0.15rem 1rem 0.7rem; }
    .qty { display: flex; align-items: center; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    .qty button { width: 2.4rem; height: 2.4rem; padding: 0; background: var(--bg); color: var(--text); font-size: 1.1rem; border-radius: 0; }
    .qty span { min-width: 2.2rem; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
    .unit { position: relative; display: grid; place-items: center; min-width: 2.4rem; height: 2.4rem; padding: 0 0.5rem; border-radius: 10px; background: var(--bg); color: var(--text-muted); font-size: 0.8rem; font-weight: 600; white-space: nowrap; }
    .unit select { position: absolute; inset: 0; opacity: 0; width: 100%; }
    .price { flex: 1; min-width: 3.5rem; display: flex; align-items: center; gap: 0.2rem; border: 1px solid var(--border); border-radius: 10px; padding: 0 0.6rem; background: var(--bg); }
    .price input { width: 100%; min-width: 0; height: 2.3rem; border: 0; padding: 0; background: transparent; color: var(--text); font: inherit; font-size: max(1rem, 16px); font-variant-numeric: tabular-nums; }
    .check { width: 1.6rem; height: 1.6rem; flex: none; border-radius: 50%; background: var(--green); display: grid; place-items: center; }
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
    @media (max-width: 340px), (max-height: 600px) {
      :host { display: block; overflow-y: auto; }
      .body { overflow: visible; }
      .head { padding-top: calc(0.5rem + env(safe-area-inset-top, 0px)); }
      li.row { flex-wrap: wrap; }
      li.row .it { flex-basis: 100%; }
      .it { padding: 0.6rem 0.8rem; gap: 0.2rem 0.7rem; }
      .pr { flex: 1 1 0; min-width: 0; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 0.2rem 0.5rem; margin: -0.3rem 0 0 3.25rem; padding: 0 0.8rem 0.6rem 0; white-space: normal; }
      .pr small { text-align: left; white-space: normal; }
      .nm b { overflow-wrap: anywhere; }
      .price { flex-basis: 6rem; min-width: 6rem; }
      .sheet { overflow-y: auto; }
      .sheet .list { flex: none; overflow: visible; }
      .foot button { padding: 0 0.8rem; }
      .carts { white-space: normal; }
      .lt { white-space: nowrap; }
      .foot > span { display: none; }
      .foot > button:last-child { margin-left: auto; }
      .ed { padding: 0.15rem 0.6rem 0.7rem; }
    }
  `],
  template: `
    @if (!cartOnly()) {
    <div class="head">
      <div class="row1">
        <button type="button" class="back" (click)="leave()" [attr.aria-label]="t('Back to the list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
        <div>
          <h1 aria-live="polite">{{ items().length ? t('{n} of {total} in the cart', { n: inCart().length, total: items().length }) : t('Shopping') }}</h1>
          @if (items().length || awake()) { <div class="sub">{{ items().length ? toGo() || t('Shopping') : '' }}{{ awake() ? (items().length ? ' · ' : '') + t('screen on') : '' }}</div> }
          @if (budget(); as b) {
            <button type="button" class="sub" (click)="editBudget.set(true)" [style.color]="budgetLine()!.ok ? null : '#f59e0b'"
              style="background:none;border:none;padding:0;font:inherit;text-align:left;display:block" [attr.aria-label]="t('Change the budget')">💰 {{ budgetLine()!.text }}</button>
          } @else if (!editBudget()) {
            <button type="button" class="sub" (click)="editBudget.set(true)" style="background:none;border:none;padding:0;font:inherit;color:var(--accent);display:block">＋ {{ t('Set a budget') }}</button>
          }
          @if (editBudget()) {
            <form (submit)="$event.preventDefault(); setBudget(budgetBox.value)" style="display:flex;gap:0.4rem;align-items:center;margin-top:0.35rem">
              <label style="display:flex;align-items:center;gap:0.2rem;padding:0 0.6rem;border:1px solid var(--border);border-radius:8px;min-height:2.3rem">$<input #budgetBox inputmode="decimal" autocomplete="off"
                [value]="budget() ? moneyIn(budget()!) : ''" placeholder="80" [attr.aria-label]="t('Budget for this trip')" style="width:4.5rem;border:none;background:none;padding:0;font-size:1rem" /></label>
              <button type="submit" class="btn-primary" style="min-height:2.3rem;padding:0 0.9rem">{{ t('Set') }}</button>
              @if (budget()) { <button type="button" class="btn-ghost" style="min-height:2.3rem;padding:0 0.8rem" (click)="setBudget('')">{{ t('No budget') }}</button> }
              <button type="button" class="btn-ghost" style="min-height:2.3rem;padding:0 0.8rem" (click)="editBudget.set(false)" [attr.aria-label]="t('Cancel')">✕</button>
            </form>
          }
          <div class="sub" style="margin-top:0.2rem"><app-scan-tag variant="line" [inShop]="true" [canRead]="canRead()" [offline]="offline()" [listNames]="listNames()" (scanned)="scanned.emit($event)" /></div>
          @if (tryout) { <a class="sub" href="tags.html" target="_blank" rel="noopener" style="display:block;margin-top:0.35rem;color:var(--accent);text-decoration:none">{{ t('🏷 Practice price tags') }}</a> }
          @if (offline()) { <div class="sub" role="status">📵 {{ waiting() ? t('Offline · kept on this phone, {n} to send', { n: waiting() }) : t('Offline · kept on this phone') }}</div> }
        </div>
      </div>
      <div class="meter" aria-hidden="true"><span [style.width.%]="items().length ? (inCart().length / items().length) * 100 : 0"></span></div>
    </div>

    <div class="body">
      @if (asideNote(); as n) { <p role="status" style="margin:0 0 0.75rem;padding:0.6rem 0.8rem;border-radius:10px;background:color-mix(in srgb, var(--green) 14%, var(--bg));font-size:0.88rem;line-height:1.45">✓ {{ n }}</p> }
      @if (!items().length) {
        <div class="all">
          <div class="big" aria-hidden="true">🛒</div>
          <strong>{{ t('Shopping without a list') }}</strong>
          <p>{{ t('Type each thing below as it goes in the cart, or scan its price tag above, and the cart adds up as you go.') }}</p>
        </div>
      } @else if (!groups().length) {
        <div class="all">
          <div class="big" aria-hidden="true">🛒</div>
          <strong>{{ t('Everything’s in the cart') }}</strong>
          <p>{{ t('Done shopping saves the trip. With the receipt, HomeHub keeps the prices.') }}</p>
        </div>
      }
      @if (groups().length && showTip()) {
        <div role="note" style="display:flex;align-items:flex-start;gap:0.5rem;margin:0.6rem 0 0.2rem;padding:0.6rem 0.4rem 0.6rem 0.8rem;border-radius:12px;font-size:0.85rem;line-height:1.4;background:color-mix(in srgb,var(--accent) 12%,var(--surface));border:1px solid color-mix(in srgb,var(--accent) 40%,transparent)"><p style="flex:1;margin:0">💡 {{ t('Tap a name to put it in the cart. Tap its price first to change it or scan the tag.') }}</p>
          <button type="button" (click)="hideTip()" [attr.aria-label]="t('Close')" style="flex:none;width:2.2rem;height:2.2rem;margin:-0.3rem 0;padding:0;background:none;border:none;color:var(--text-muted)">✕</button></div>
      }
      @for (g of groups(); track g.aisle) {
        <section [attr.aria-label]="g.name">
          <h2><span>{{ g.icon }} {{ g.name }}</span><span class="n">{{ g.left.length === g.all ? g.all : t('{n} left', { n: g.left.length }) }}</span></h2>
          @if (g.aisle === 'other') { <p style="margin:-0.2rem 0 0.4rem;font-size:0.78rem;color:var(--text-muted)">{{ t('Somewhere else in your store? Tap its price, then') }} <b>{{ t('In') }}</b>{{ t(', to move it there for next time too.') }}</p> }
          <ul>
            @for (i of g.left; track i.id) {
              <li class="row">
                <button type="button" class="it" (click)="put(i)" [attr.aria-label]="t('Put {name} in the cart', { name: i.name })">
                  <span class="ring" aria-hidden="true"></span>
                  <span class="nm"><b>{{ i.name }}</b>@if (i.reason) {<small>{{ reasonText(i.reason) }}</small>}</span>
                </button>
                <span class="pr">
                  <button type="button" class="pb" [class.none]="i.cartPriceCents == null && !i.last" (click)="openPrice(i, $event)" [attr.aria-label]="t('Check or scan the price of {name}', { name: i.name })">
                    <app-camera-icon />
                    @if (i.cartPriceCents != null) { {{ dealText(i) || unitPrice(i.cartPriceCents, unit(i)) }} }
                    @else if (i.last; as l) { {{ priceText(l) }} }
                    @else { {{ t('Price') }} }
                  </button>
                  @if (i.cartPriceCents != null) { <small>{{ t('your price') }}</small> }
                  @else if (i.last; as l) { <small>{{ priceNote(l) }}</small> }
                </span>
              </li>
            }
          </ul>
        </section>
      }
      <!-- Something not on the list, or no list at all (2026-12-30): typed, it goes straight in the cart, its price box open. -->
      <form (submit)="$event.preventDefault(); addToCart(extraBox)" style="display:flex;gap:0.4rem;margin:1rem 0 0.25rem">
        <input #extraBox autocomplete="off" enterkeyhint="done" [placeholder]="items().length ? t('Not on the list? Type it') : t('What went in the cart?')"
          [attr.aria-label]="t('Something to put in the cart')" style="flex:1;min-width:0;min-height:2.75rem" />
        <button type="submit" class="btn-primary" style="flex:none;min-height:2.75rem;padding:0 0.9rem">{{ t('Put in cart') }}</button>
      </form>
      @if (groups().length > 1) {
        <button type="button" (click)="openOrder()" style="display:block;margin:1rem auto 0.5rem;min-height:40px;padding:0 1rem;border-radius:999px;border:1px dashed var(--border);background:none;color:var(--accent);font-size:0.85rem;font-weight:650">↕ {{ order() ? t('Your store’s order') : t('Your store’s order: set it') }}</button>
      }
    </div>

    @if (ordering(); as o) {
      <div class="scrim" (click)="ordering.set(null)" aria-hidden="true"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="order-h">
        <div class="grab">
          <h2 id="order-h" style="color:var(--text)"><span style="text-transform:none;font-size:1.05rem;letter-spacing:0">{{ t('Your store’s order') }}</span></h2>
          <div class="sub">{{ t('Put the parts in the order you walk your store. Shop mode lists them this way on every phone.') }}</div>
        </div>
        <ol style="list-style:none;margin:0 1rem 0.6rem;padding:0;max-height:52vh;overflow:auto">
          @for (a of o; track a; let first = $first, last = $last) {
            <li style="display:flex;align-items:center;gap:0.5rem;padding:0.35rem 0;border-top:1px solid var(--border)">
              <span style="flex:1">{{ icons[a] }} {{ aisleName(a) }}</span>
              <button type="button" class="btn-ghost" style="width:2.6rem;min-height:2.4rem;padding:0" [disabled]="first" (click)="ordering.set(moveAisle(o, a, -1))" [attr.aria-label]="t('Move {aisle} up', { aisle: aisleName(a) })">↑</button>
              <button type="button" class="btn-ghost" style="width:2.6rem;min-height:2.4rem;padding:0" [disabled]="last" (click)="ordering.set(moveAisle(o, a, 1))" [attr.aria-label]="t('Move {aisle} down', { aisle: aisleName(a) })">↓</button>
            </li>
          }
        </ol>
        @if (orderError()) { <p role="alert" style="margin:0 1rem 0.5rem;color:var(--red);font-size:0.85rem">{{ orderError() }}</p> }
        <div class="foot">
          <button type="button" class="btn-primary" style="flex:1" (click)="saveOrder(o)">{{ t('Save') }}</button>
          @if (order()) { <button type="button" class="btn-ghost" (click)="saveOrder(null)">{{ t('Usual order') }}</button> }
          <button type="button" class="btn-ghost" (click)="ordering.set(null)">{{ t('Cancel') }}</button>
        </div>
      </section>
    }

    @if (undoFor(); as u) {
      <div class="toast" role="status"><span>{{ u.text }}</span><span style="display: flex">
        <button type="button" (click)="openCart(u.item.id)" style="display:inline-flex;align-items:center;gap:0.3rem"><app-camera-icon style="font-size:0.85em" />{{ t('Add price') }}</button><button type="button" (click)="undo()">{{ t('Undo') }}</button></span></div>
    }

    <div class="foot">
      @if (inCart().length) {
        <button type="button" class="carts" (click)="openCart()" [attr.aria-label]="t('See the cart: {n} in it, {amount} so far', { n: inCart().length, amount: money(sub().cents) })">
          🛒 {{ inCart().length }} · {{ money(sub().cents + (tax() ?? 0)) }}<span class="go" aria-hidden="true">›</span>
        </button>
      } @else {
        <span>{{ items().length ? t('{n} to get. Tap a row as it goes in the cart.', { n: left() }) : t('Nothing in the cart yet') }}</span>
      }
      <button type="button" [class.btn-primary]="!left()" [class.btn-ghost]="!!left()" (click)="done.emit()">{{ t('Done shopping') }}</button>
    </div>
    }

    @if (cartOpen() && inCart().length) {
      <div class="scrim" (click)="closeCart()" aria-hidden="true"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="cart-h" [style.transform]="drag() > 0 ? 'translateY(' + drag() + 'px)' : null">
        <div class="grab" (touchstart)="dragStart($event)" (touchmove)="dragMove($event)" (touchend)="dragEnd()" (touchcancel)="drag.set(0)">
          <h2 id="cart-h"><span>🛒 {{ t('In the cart') }} · {{ inCart().length }}</span></h2>
        </div>
        <div class="list">
            <ul>
              @for (i of inCart(); track i.id) {
                <li>
                  <div class="cl">
                    <button type="button" class="out" (click)="takeOut(i)" [attr.aria-label]="t('Take {name} out of the cart', { name: i.name })">
                      <span class="check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
                    </button>
                    <span class="nm"><b>{{ i.name }}</b></span>
                    @if (tagPhotoIds().has(i.id)) { <button type="button" (click)="seeTag(i.id, i.name)" [attr.aria-label]="t('See the price tag you took for {name}', { name: i.name })" style="flex:none;min-height:36px;padding:0 0.55rem;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.8rem;font-weight:600">🏷️ {{ t('Tag') }}</button> }
                    @if (line(i); as c) { <span class="lt">{{ money(c) }}</span> } @else { <span class="lt none">{{ t('no price') }}</span> }
                  </div>
                  <ng-container *ngTemplateOutlet="ed; context: { $implicit: i }" />
                </li>
              }
            </ul>
        </div>
        <div class="totals" aria-live="polite">
          <div class="tr" [class.hero]="tax() === null && !taxEditing()"><span>{{ t('Subtotal') }}</span><b>{{ money(sub().cents) }}</b></div>
          @if (taxEditing()) {
            <div class="tr">
              <label>{{ t('Sales tax') }}
                <input #taxBox type="text" inputmode="decimal" autocomplete="off" placeholder="0" [value]="taxTyped" (input)="setTaxRate(taxBox.value)" (keydown.enter)="taxBox.blur()" (blur)="taxEditing.set(false)" [attr.aria-label]="t('Sales tax, in percent')" />%
              </label>
              <b>{{ tax() !== null ? money(tax()!) : '' }}</b>
            </div>
          } @else if (tax() !== null) {
            <div class="tr"><button type="button" class="rate" (click)="addTax()" [attr.aria-label]="t('Change the sales tax, {rate}%', { rate: taxRate()! })">{{ t('Sales tax') }} {{ taxRate() }}% <span aria-hidden="true">✎</span></button><b>{{ money(tax()!) }}</b></div>
          }
          @if (tax() !== null) {
            <div class="tr hero sum"><span>{{ t('Total') }}</span><b>{{ money(sub().cents + tax()!) }}</b></div>
          } @else if (!taxEditing()) {
            <button type="button" class="rate add" (click)="addTax()">+ {{ t('Add sales tax') }}</button>
          }
          @if (asideOpen()) {
            <form class="aside" (submit)="$event.preventDefault(); setAside(shopBox.value)" style="margin:0.5rem 0 0.2rem;padding:0.7rem 0 0.2rem;border-top:1px solid var(--border)">
              <label style="display:block;font-size:0.9rem;color:var(--text)">{{ t('Which shop is this?') }}
                <input #shopBox list="aside-shops" autocomplete="off" maxlength="80" [placeholder]="t('e.g. {name}', { name: 'Kroger' })" style="display:block;width:100%;margin-top:0.35rem" />
              </label>
              <datalist id="aside-shops">@for (s of stores(); track s) { <option [value]="s"></option> }</datalist>
              @if (stores().length) {
                <div style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-top:0.5rem">
                  @for (s of stores().slice(0, 4); track s) { <button type="button" (click)="shopBox.value = s" style="min-height:34px;padding:0 0.75rem;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.82rem">{{ s }}</button> }
                </div>
              }
              <p style="margin:0.5rem 0;font-size:0.8rem;color:var(--text-muted)">{{ t('What’s in the cart is kept as bought there, waiting for its receipt, and the cart is empty for the next shop.') }}</p>
              <div style="display:flex;gap:0.5rem">
                <button type="submit" class="btn-primary" style="min-height:42px;padding:0 1rem">{{ t('Set this cart aside') }}</button>
                <button type="button" class="btn-ghost" style="min-height:42px;padding:0 1rem" (click)="asideOpen.set(false)">{{ t('Cancel') }}</button>
              </div>
            </form>
          } @else {
            <button type="button" class="rate add" (click)="asideOpen.set(true)">🏪 {{ t('Done at this shop? Go on to the next') }}</button>
          }
          @if (sub().unpriced) { <p class="unpriced">⚠ {{ sub().unpriced === 1 ? t('1 without a price isn’t counted') : t('{n} without a price aren’t counted', { n: sub().unpriced }) }}</p> }
        </div>
        <div class="foot">
          <button type="button" class="carts" (click)="closeCart()">{{ t('Back to the list') }}</button>
          <button type="button" [class.btn-primary]="!left()" [class.btn-ghost]="!!left()" (click)="done.emit()">{{ t('Done shopping') }}</button>
        </div>
      </section>
    }

    @if (priceItem(); as i) {
      <div class="scrim" (click)="closePrice()" aria-hidden="true"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="price-h">
        <div class="grab">
          <h2 id="price-h" style="color:var(--text)"><span style="text-transform:none;font-size:1.05rem;letter-spacing:0">{{ cap(i.name) }}</span><span class="n" style="font-size:1rem">{{ line(i) !== null ? money(line(i)!) : '' }}</span></h2>
          @if (i.last; as l) { <div class="sub">{{ priceText(l) }} {{ priceNote(l) }}@if (bookNote(i); as b) {<br />{{ b }}}</div> }
          <label class="sub" style="display:flex;align-items:center;gap:0.4rem;margin-top:0.3rem">{{ t('In') }}
            <select [attr.aria-label]="t('Part of the store {name} is in', { name: i.name })" (change)="moveTo(i, $any($event.target).value)"
              style="min-height:2.2rem;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);font:inherit;padding:0 0.4rem">
              @for (a of allAisles; track a) { <option [value]="a" [selected]="a === (i.aisle ?? 'other')">{{ icons[a] }} {{ aisleName(a) }}</option> }
            </select>
          </label>
        </div>
        <ul style="margin:0 1rem 0.5rem"><li style="padding-top:0.6rem"><ng-container *ngTemplateOutlet="ed; context: { $implicit: i }" /></li></ul>
        <div class="foot">
          <button type="button" class="btn-primary" style="flex:1" (click)="putFromPrice(i)">{{ t('Put in cart') }}</button>
          <button type="button" class="btn-ghost" (click)="closePrice()">{{ t('Not now') }}</button>
        </div>
      </section>
    }

    <ng-template #ed let-i>
                  <div class="ed">
                    <div class="qty" role="group" [attr.aria-label]="t('How many {name}', { name: i.name })">
                      <button type="button" (pointerdown)="$event.preventDefault()" (click)="qty(i, -1)" [attr.aria-label]="lastOne(i) && i.ticked ? t('Back on the list: {name}', { name: i.name }) : t('One less {name}', { name: i.name })">−</button>
                      <span>{{ qtyText(i) }}</span>
                      <button type="button" (pointerdown)="$event.preventDefault()" (click)="qty(i, 1)" [attr.aria-label]="t('One more {name}', { name: i.name })">+</button>
                    </div>
                    <label class="unit">{{ isDeal(i) || dealFor() === i.id ? t('{n} for', { n: qtyText(i) }) : unitWord(unit(i)) }} ▾<select [attr.aria-label]="t('Price of {name} is for', { name: i.name })" (change)="pickUnit(i, $any($event.target))">
                      @for (u of units; track u) { <option [value]="u" [selected]="u === unit(i) && !isDeal(i) && dealFor() !== i.id">{{ unitChoice(u) }}</option> }
                      @if (canBeForAll(i)) { <option value="for" [selected]="isDeal(i) || dealFor() === i.id">{{ t('{n} for…', { n: qtyText(i) }) }}</option> }
                    </select></label>
                    <label class="price">$<input [id]="'price-' + i.id" inputmode="decimal" autocomplete="off" [value]="priceIn(i)" [placeholder]="pricePlaceholder(i)"
                      (change)="setPrice(i, $any($event.target).value)" (keydown.enter)="$any($event.target).blur()"
                      [attr.aria-label]="unit(i) === 'each' ? t('Price of one {name}', { name: i.name }) : t('Price per {unit} of {name}', { unit: unitWord(unit(i)), name: i.name })" /></label>
                    <button type="button" class="unit" (click)="snap(i)" [disabled]="reading() === i.id" [attr.aria-label]="t('Take a photo of the price of {name}', { name: i.name })">@if (reading() === i.id) { … } @else { <app-camera-icon /> }</button>
                  </div>
                  @if (dealLine(i); as d) { <p style="margin:0;padding:0 1rem 0.5rem;font-size:0.8rem;color:var(--text-muted)">{{ d }}</p> }
                  @else if (canBeForAll(i) && dealFor() !== i.id) {
                    <button type="button" (pointerdown)="$event.preventDefault()" (click)="forAll(i)"
                      style="margin:0 1rem 0.55rem;min-height:36px;padding:0 0.8rem;border-radius:999px;border:1px dashed var(--border);background:none;color:var(--accent);font-size:0.8rem;font-weight:650">{{ t('Price is for all {n}', { n: qtyText(i) }) }}</button>
                  }
                                    @if (verdict(i); as v) { <p role="status" [style.color]="v.good ? 'var(--green)' : '#f59e0b'" style="margin:0;padding:0 1rem 0.5rem;font-size:0.8rem">{{ v.text }}</p> }
                  @if (tagNote()?.id === i.id) { <p class="tag-note" role="status" style="margin:0;padding:0 1rem 0.6rem;font-size:0.78rem;color:var(--text-muted)">{{ tagNote()!.text }}</p> }
    </ng-template>
    <input #tagFile type="file" accept="image/*" capture="environment" hidden (change)="readTag($event)" />
  `,
})
export class ShopModeComponent implements OnInit, OnDestroy {
  readonly t = t;
  readonly reasonText = reasonText;
  readonly unitWord = unitWord;
  readonly unitChoice = unitChoice;
  readonly items = input.required<readonly ShopItem[]>();
  /** Whether Claude can read a price from a photo (the HomeHub plan or the household's own key). */
  readonly canRead = input(false);
  /** HomeHub can't be reached: everything still works, kept on the phone (shopping-store.ts), but a price photo needs it. */
  readonly offline = input(false);
  /** Changes made here not sent yet. */
  readonly waiting = input(0);
  /** Only the cart, opened from the Shopping page's bar: closing it closes this too. */
  readonly cartOnly = input(false);
  /** Opened from Done shopping's "Going on to another shop?": the cart, asking which shop this was. */
  readonly aside = input(false);
  private readonly usedBy = inject(SHOPPING_USED, { optional: true });
  readonly tick = output<ShopItem>();
  readonly cart = output<CartChange>();
  readonly closed = output<void>();
  readonly done = output<void>();
  /** Something not on the list, from its price tag: added, priced, and in the cart (scan-tag.component.ts). */
  readonly scanned = output<Scanned>();
  readonly listNames = computed(() => this.items().map((i) => i.name));

  /** The household's store's order of its parts, when set; null for the usual one. */
  readonly order = input<Category[] | null>(null);
  readonly groups = computed(() => aisleGroups(this.items(), this.order()));
  readonly inCart = computed(() => cartItems(this.items()));
  readonly left = computed(() => this.items().length - this.inCart().length);
  readonly toGo = computed(() => toGoText(this.items()));
  /** A budget for this trip, kept on this phone until the trip's saved (budgetText). */
  readonly budget = signal<number | null>(loadBudget());
  readonly editBudget = signal(false);
  readonly budgetLine = computed(() => { const b = this.budget(); return b === null ? null : budgetText(b, cartSubtotal(this.items()).cents, toGoCents(this.items())); });
  readonly moneyIn = moneyInput;
  setBudget(typed: string): void {
    const t = typed.trim(), c = t ? parseMoney(t) : null;
    if (t && (c === null || c <= 0)) return;
    this.budget.set(c);
    if (c !== null) this.usedBy?.used('budget');
    try { if (c === null) localStorage.removeItem(BUDGET_KEY); else localStorage.setItem(BUDGET_KEY, String(c)); } catch { /* this visit only */ }
    this.editBudget.set(false);
  }
  readonly sub = computed(() => cartSubtotal(this.items()));
  /** The household's shops, for "Which shop is this?" when setting the cart aside. */
  readonly stores = input<readonly string[]>([]);
  readonly asideOpen = signal(false);
  /** "Kroger's cart is set aside…", shown a while in Shop mode after. */
  readonly asideNote = signal<string | null>(null);
  /**
   * Done at this shop, going on to another: what's in the cart is set aside as bought there today, waiting for its
   * receipt (Done shopping, later), and the cart is empty for the next shop.
   */
  setAside(typed: string): void {
    const store = typed.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!store) return;
    const items = this.inCart(), day = today(), cents = this.sub().cents;
    for (const i of items) this.cart.emit({ id: i.id, held: { store, day } });
    this.asideOpen.set(false);
    this.usedBy?.used('aside');
    this.asideNote.set(t('{shop}’s cart is set aside: {n} items, {amount}. Read its receipt later with Done shopping.', { shop: store, n: items.length, amount: money(cents) }));
    setTimeout(() => this.asideNote.set(null), 8000);
    this.closeCart();
  }
  /** The sales tax rate, in percent, kept on this phone for the next trip; with it, the cart shows the tax and the total. */
  readonly taxRate = signal(savedTaxRate());
  readonly taxEditing = signal(false);
  readonly tax = computed(() => cartTax(this.sub().cents, this.taxRate()));
  /** What's in the rate box: set once, so typing "8." isn't put back to "8" as it's typed. */
  taxTyped = String(savedTaxRate() ?? '');
  addTax(): void {
    this.taxEditing.set(true);
    setTimeout(() => (document.querySelector('.totals input') as HTMLInputElement | null)?.focus(), 0);
  }
  setTaxRate(typed: string): void {
    this.taxTyped = typed;
    const r = parseTaxRate(typed);
    if (r === null && typed.trim() && !/^0*\.?0*$/.test(typed.trim())) return;
    this.taxRate.set(r);
    if (r === null) this.taxEditing.set(true);
    saveTaxRate(r);
  }
  readonly priceText = lastPriceText;
  readonly bookNote = bookNote;
  /** Is the price typed a good one? (priceVerdict) */
  verdict(i: ShopItem) { return i.cartPriceCents == null ? null : priceVerdict(i, this.unit(i), i.cartPriceCents); }
  readonly priceNote = lastPriceNote;
  readonly line = cartLine;
  readonly unit = cartUnit;
  readonly undoFor = signal<{ item: ShopItem; text: string } | null>(null);
  readonly awake = signal(false);
  readonly money = money;
  readonly units = CART_UNITS;
  /** The item whose price photo is being read, and what came of it. */
  readonly reading = signal<number | null>(null);
  readonly tagNote = signal<{ id: number; text: string } | null>(null);
  readonly tagFile = viewChild<ElementRef<HTMLInputElement>>('tagFile');
  private http = inject(HttpClient);
  private store = inject(ShoppingStore);
  /** In HomeHub Shopping (the try-out): a link to the practice price tags under the scan line. */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;

  // ── Moving a thing to another part of the store, and the store's own order (2026-12-21) ──
  readonly aisleName = aisleName;
  readonly moveAisle = moveAisle;
  readonly allAisles = AISLE_ORDER;
  readonly icons = AISLE_ICON;
  /** "In": this thing is in that part of the store, here and on every list after (kept for its name). Works with no signal. */
  moveTo(i: ShopItem, aisle: string): void {
    if (!AISLE_ORDER.includes(aisle as Category) || aisle === (i.aisle ?? 'other')) return;
    this.cart.emit({ id: i.id, aisle: aisle as Category });
  }
  /** The order being changed, while its sheet is open. */
  readonly ordering = signal<Category[] | null>(null);
  readonly orderError = signal('');
  openOrder(): void { this.orderError.set(''); this.ordering.set([...(this.order() ?? AISLE_ORDER)]); }
  /** Saves the store's order (null: the usual one), for every phone. Needs HomeHub (or the try-out's stand-in). */
  saveOrder(order: Category[] | null): void {
    this.orderError.set('');
    this.http.put<ShoppingView>('/api/shopping/aisle-order', { order }).subscribe({
      next: (v) => { this.store.set(v); this.ordering.set(null); },
      error: () => this.orderError.set(this.offline() ? t('That needs HomeHub: try again when you’re back.') : t('It couldn’t be saved. Try again.')),
    });
  }
  private snapFor: ShopItem | null = null;

  private lock: WakeLockSentinel | null = null;
  private undoTimer: ReturnType<typeof setTimeout> | undefined;
  private leaving = false;
  private readonly onVisible = () => { if (document.visibilityState === 'visible') void this.keepAwake(); };
  /** The phone's back button closes the cart first, then Shop mode. */
  private readonly onBack = () => {
    if (this.skipPop) { this.skipPop = false; return; }
    if (document.querySelector('[data-tag-photo]')) return;
    if (this.priceFor() !== null) { this.priceFor.set(null); return; }
    if (this.cartOpen() && !this.cartOnly()) { this.cartOpen.set(false); return; }
    this.leaving = true; this.closed.emit();
  };
  private skipPop = false;
  private dragFrom: number | null = null;

  /** The cart, as a sheet over the list: the list stays where it was. */
  readonly cartOpen = signal(false);
  /** The item whose price panel is open (price first, before it goes in the cart). */
  readonly priceFor = signal<number | null>(null);
  readonly priceItem = computed(() => this.items().find((x) => x.id === this.priceFor() && !x.ticked) ?? null);
  readonly unitPrice = unitPriceText;
  /** How far the sheet is pulled down, in px, while being swiped. */
  readonly drag = signal(0);

  /**
   * How much of the screen the keyboard covers, and how tall what's left is (the visual viewport). An open sheet sits
   * above the keyboard, so a price being typed stays in sight; iPhones otherwise leave fixed things under it.
   */
  readonly kb = signal(0);
  readonly vvh = signal<number | null>(null);
  private readonly onViewport = () => {
    const v = window.visualViewport;
    if (!v) return;
    // Only while typing, and not pinch-zoomed in (which shrinks the visual viewport too): otherwise as before.
    const typing = !!document.activeElement?.matches('input, select, textarea') && v.scale < 1.01;
    const kb = typing ? Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)) : 0;
    const rose = kb > 0 && this.kb() === 0;
    this.kb.set(kb);
    this.vvh.set(kb ? Math.round(v.height) : null);
    // The keyboard came up after the tap: bring the box being typed in clear of the sheet's buttons now.
    if (rose) this.clearOfButtons(document.activeElement as HTMLElement, 120);
  };

  /** Typing ended: the sheet goes back down as the keyboard does. */
  afterTyping(): void { setTimeout(this.onViewport, 50); }

  /** A box tapped in a sheet: scrolled into sight once the keyboard is up. */
  showFocused(e: FocusEvent): void {
    const el = e.target as HTMLElement | null;
    this.clearOfButtons(el, 350);
  }

  /** Within its sheet, just clear of the sheet's buttons (the page's own scrolling goes by the whole screen, keyboard and all). */
  private clearOfButtons(el: HTMLElement | null, afterMs: number): void {
    const sheet = el?.matches?.('input, select') ? el.closest<HTMLElement>('.sheet') : null;
    if (!el || !sheet) return;
    setTimeout(() => {
      const box = el.getBoundingClientRect(), foot = sheet.querySelector(':scope > .foot')?.getBoundingClientRect();
      const below = box.bottom + 8 - (foot ? foot.top : sheet.getBoundingClientRect().bottom);
      if (below > 0) sheet.scrollTop += below;
    }, afterMs);
  }

  ngOnInit(): void {
    window.visualViewport?.addEventListener('resize', this.onViewport);
    window.visualViewport?.addEventListener('scroll', this.onViewport);
    void loadTagPhotos();
    if (this.cartOnly()) this.cartOpen.set(true);
    if (this.aside()) { this.cartOpen.set(true); this.asideOpen.set(true); }
    if (!this.cartOnly()) this.usedBy?.used('shop');
    else void this.keepAwake();
    // The phone's own price reader, fetched once with a signal, for 📷 where there's none.
    // With no Claude to read receipts (the try-out, or a HomeHub without it), the phone's receipt reader too, for the till.
    this.warmTimer = setTimeout(() => { warmReader(); if (!this.canRead()) void import('./receipt-ocr').then((m) => m.warmReceiptReader(), () => undefined); }, 3000);
    document.addEventListener('visibilitychange', this.onVisible);
    // The phone's back button leaves Shop mode, not the Shopping page.
    history.pushState({ shopMode: true }, '');
    addEventListener('popstate', this.onBack);
  }

  private warmTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnDestroy(): void {
    window.visualViewport?.removeEventListener('resize', this.onViewport);
    window.visualViewport?.removeEventListener('scroll', this.onViewport);
    clearTimeout(this.warmTimer);
    clearTimeout(this.undoTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    removeEventListener('popstate', this.onBack);
    void this.lock?.release().catch(() => undefined);
    this.lock = null;
    if (!this.leaving && (history.state?.shopMode || history.state?.shopCart)) history.go(history.state?.shopCart ? -2 : -1);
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
    this.undoFor.set({ item: i, text: `${t('{name} in the cart', { name: this.cap(i.name) })}${finished ? ' · ' + finished : ''}` });
    this.undoTimer = setTimeout(() => this.undoFor.set(null), UNDO_MS);
  }

  /** The tip over the list, until the first price is tapped or it's closed (kept on the phone, 2026-12-26). */
  readonly showTip = signal(!tipSeen());
  hideTip(): void {
    if (!this.showTip()) return;
    this.showTip.set(false);
    try { localStorage.setItem(TIP_KEY, '1'); } catch { /* this visit only */ }
  }
  /** Price first: the price panel for one still on the list, to type or photograph its price, then Put in cart or Not now. */
  openPrice(i: ShopItem, e: Event): void {
    e.stopPropagation();
    this.hideTip();
    this.tagNote.set(null);
    if (this.priceFor() === null && !this.cartOpen()) history.pushState({ shopCart: true }, '');
    this.priceFor.set(i.id);
    setTimeout(() => (document.getElementById(`price-${i.id}`) as HTMLInputElement | null)?.focus(), 60);
  }
  closePrice(): void {
    if (this.priceFor() === null) return;
    this.priceFor.set(null);
    if (history.state?.shopCart) { this.skipPop = true; history.back(); }
  }
  putFromPrice(i: ShopItem): void {
    // A price still being typed is kept first (its box's change), then it goes in.
    (document.activeElement as HTMLElement | null)?.blur();
    setTimeout(() => { this.closePrice(); this.put(i); }, 0);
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

  /** A typed name waiting to show up in the cart, to open its price box once it does. */
  private priceNext: string | null = null;
  private readonly openTyped = effect(() => {
    const cart = this.inCart(), k = this.priceNext, hit = k && cart.find((i) => i.name.trim().toLowerCase() === k);
    if (hit) { this.priceNext = null; untracked(() => this.openCart(hit.id)); }
  });

  /** Something not on the list, typed in Shop mode: added and put in the cart (the Shopping page does it), then priced. */
  addToCart(box: HTMLInputElement): void {
    const name = box.value.trim();
    if (!name) return;
    box.value = '';
    this.priceNext = name.toLowerCase();
    this.scanned.emit({ name, priceCents: null, unit: 'each', quantity: null, cart: true });
  }

  /** Opens the cart; with an item, at its price box ("Add price" under Undo). */
  openCart(focusId?: number): void {
    if (!this.cartOpen()) { this.cartOpen.set(true); history.pushState({ shopCart: true }, ''); }
    if (focusId !== undefined) {
      clearTimeout(this.undoTimer);
      this.undoFor.set(null);
      setTimeout(() => {
        const el = document.getElementById(`price-${focusId}`) as HTMLInputElement | null;
        el?.scrollIntoView({ block: 'center' });
        el?.focus();
      }, 60);
    }
  }

  closeCart(): void {
    if (this.cartOnly()) { this.closed.emit(); return; }
    if (!this.cartOpen()) return;
    this.cartOpen.set(false);
    this.drag.set(0);
    if (history.state?.shopCart) { this.skipPop = true; history.back(); }
  }

  dragStart(e: TouchEvent): void { this.dragFrom = e.touches[0].clientY; }
  dragMove(e: TouchEvent): void { if (this.dragFrom !== null) this.drag.set(Math.max(0, e.touches[0].clientY - this.dragFrom)); }
  dragEnd(): void {
    this.dragFrom = null;
    if (this.drag() > 90) this.closeCart(); else this.drag.set(0);
  }

  takeOut(i: ShopItem): void {
    if (this.undoFor()?.item.id === i.id) { clearTimeout(this.undoTimer); this.undoFor.set(null); }
    // The last one out of the cart: the sheet closes, with nothing left in it.
    if (this.inCart().length === 1) this.closeCart();
    this.tick.emit(i);
  }

  qtyText(i: ShopItem): string { return quantityText(cartQuantity(i)); }
  lastOne(i: ShopItem): boolean { return stepQuantity(i, -1) === 0; }
  qty(i: ShopItem, dir: 1 | -1): void {
    const quantity = stepQuantity(i, dir);
    // Down to none: back on the list, keeping what it was (one, and its price) for when it goes in again.
    if (quantity === 0) { if (i.ticked) this.takeOut(i); return; }
    // − / + keep the keypad up (pointerdown kept from the button); a price being typed counts at once.
    const box = document.activeElement as HTMLInputElement | null;
    // As shown already (a deal's 66.67¢ shows as 0.67) isn't a new price.
    const typed = box?.id === `price-${i.id}` && box.value.trim() && box.value.trim() !== this.priceIn(i) ? parseMoney(box.value) : null;
    // A deal's box is what all of them cost, for as many as there were when it was typed.
    const one = typed !== null && this.isDeal(i) ? Math.round((typed / (i.cartQuantity ?? 1)) * 100) / 100 : typed;
    this.cart.emit({ id: i.id, quantity, unit: cartUnit(i), ...(one !== null && one !== i.cartPriceCents ? { priceCents: one } : {}) });
  }
  setUnit(i: ShopItem, unit: CartUnit): void {
    if (!CART_UNITS.includes(unit) || unit === cartUnit(i)) return;
    const q = cartQuantity(i);
    this.cart.emit({ id: i.id, unit, quantity: unit === 'each' ? Math.max(1, Math.round(q)) : q });
  }

  /** A photo of the shelf tag or the scale's sticker: Claude reads the price, and its unit, into the cart. */
  snap(i: ShopItem): void {
    this.tagNote.set(null);
    this.snapFor = i;
    this.tagFile()?.nativeElement.click();
  }
  /** Read by Claude or on the phone (tag-reader.ts). */
  async readTag(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement, file = input.files?.[0], i = this.snapFor;
    input.value = '';
    if (!file || !i) return;
    // Kept with the item, on this phone, to show at the till if it rings up more than the tag said.
    void keepTagPhoto(i.id, file);
    this.reading.set(i.id);
    const got = await readTagPhoto(file, { canRead: this.canRead(), offline: this.offline(), http: this.http, note: (text) => this.tagNote.set({ id: i.id, text }) });
    this.usedBy?.used('scan');
    if ('error' in got) { this.reading.set(null); this.tagNote.set({ id: i.id, text: got.error }); return; }
    this.gotTag(i, got);
  }

  private gotTag(i: ShopItem, tag: { priceCents: number; unit: CartUnit; quantity: number | null }): void {
    this.reading.set(null);
    this.cart.emit({ id: i.id, priceCents: tag.priceCents, unit: tag.unit, quantity: tag.quantity ?? (tag.unit === 'each' ? Math.max(1, Math.round(cartQuantity(i))) : cartQuantity(i)) });
    const price = unitPriceText(tag.priceCents, tag.unit);
    this.tagNote.set({ id: i.id, text: tag.quantity
      ? t('Read {price} · {n} {unit} from the photo. Check it.', { price, n: tag.quantity, unit: unitWord(tag.unit) })
      : t('Read {price} from the photo. Check it.', { price }) });
  }

  /** "lime" as "Lime", as the list shows it. */
  cap(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }

  /** The price box: one's price, or for a deal ("5 for…") what all of them cost. */
  priceIn(i: ShopItem): string {
    if (i.cartPriceCents == null) return '';
    return moneyInput(this.isDeal(i) ? Math.round(i.cartPriceCents * (i.cartQuantity ?? 1)) : i.cartPriceCents);
  }
  /** Last time's price for one (or a pound, ounce or kilogram), as a hint to type over. */
  pricePlaceholder(i: ShopItem): string {
    const c = lastIn(i.last, cartUnit(i));
    return c === null ? '0.00' : t('last {price}', { price: moneyInput(c) });
  }
  readonly dealText = dealText;
  readonly tagPhotoIds = tagPhotoIds;
  /** The price tag, full screen (tag-photo-view.ts, loaded the first time). */
  seeTag(id: number, name: string): void { void import('./tag-photo-view').then((m) => m.openTagPhoto(id, name)); }
  /** "5 for…" chosen with no price yet: the next price typed is for all of them. */
  readonly dealFor = signal<number | null>(null);
  /** Items priced as a deal on this phone ("5 for $1.00" when one's price is a whole cent, $0.20). */
  readonly deals = signal<ReadonlySet<number>>(loadDeals());
  isDeal(i: ShopItem): boolean { return !!dealText(i) || (this.deals().has(i.id) && this.canBeForAll(i) && i.cartPriceCents != null); }
  dealLine(i: ShopItem): string {
    return dealText(i) || (this.isDeal(i) ? t('{n} for {total}', { n: i.cartQuantity ?? 1, total: money(Math.round(i.cartPriceCents! * (i.cartQuantity ?? 1))) }) : '');
  }
  private markDeal(id: number, on: boolean): void {
    const next = new Set(this.deals());
    if (on) next.add(id); else next.delete(id);
    this.deals.set(next);
    saveDeals(next);
  }
  /** The each / lb / oz / kg list, with "5 for…" when there are several: a deal's price is for all of them. */
  pickUnit(i: ShopItem, sel: HTMLSelectElement): void {
    if (sel.value !== 'for') { this.dealFor.set(null); this.markDeal(i.id, false); this.setUnit(i, sel.value as CartUnit); return; }
    if (this.isDeal(i)) return;
    const box = document.getElementById(`price-${i.id}`) as HTMLInputElement | null;
    if (box?.value.trim()) { this.forAll(i); return; }
    this.dealFor.set(i.id);
    this.tagNote.set({ id: i.id, text: t('Type what all {n} cost.', { n: this.qtyText(i) }) });
    box?.focus();
  }
  /** Several of one, each: the price typed may be for all of them ("3 for $2"). */
  canBeForAll(i: ShopItem): boolean { const q = i.cartQuantity ?? 1; return cartUnit(i) === 'each' && Number.isInteger(q) && q >= 2; }
  /** "Price is for all 3": the price in the box (still being typed, or kept) is the line's, so one's is a third of it. */
  forAll(i: ShopItem): void {
    const box = document.getElementById(`price-${i.id}`) as HTMLInputElement | null;
    // What's in the box, typed now or kept, taken as all of them.
    const total = box?.value.trim() && box.value.trim() !== this.priceIn(i) ? parseMoney(box.value) : i.cartPriceCents;
    const q = i.cartQuantity ?? 1;
    if (total == null || total <= 0) { this.tagNote.set({ id: i.id, text: t('Type what all {n} cost, then tap it.', { n: q }) }); box?.focus(); return; }
    this.cart.emit({ id: i.id, quantity: q, unit: 'each', priceCents: Math.round((total / q) * 100) / 100 });
    this.markDeal(i.id, true);
    this.dealFor.set(null);
    this.tagNote.set(null);
  }
  setPrice(i: ShopItem, typed: string): void {
    // A deal typed in ("3/2", "3 for $2"): how many, and one's price so the line is the deal's total.
    const deal = parseDeal(typed);
    if (deal) { this.cart.emit({ id: i.id, quantity: deal.count, unit: 'each', priceCents: deal.eachCents }); this.markDeal(i.id, true); return; }
    const t = typed.trim();
    // "5 for…" chosen, or already a deal: what's typed is what all of them cost.
    if ((this.dealFor() === i.id || this.isDeal(i)) && t) {
      const all = parseMoney(t), q = i.cartQuantity ?? 1;
      if (all !== null && all > 0) { this.cart.emit({ id: i.id, quantity: q, unit: 'each', priceCents: Math.round((all / q) * 100) / 100 }); this.markDeal(i.id, true); this.dealFor.set(null); this.tagNote.set(null); return; }
    }
    if (t && t === this.priceIn(i)) return;
    const c = t ? parseMoney(t) : null;
    if (t && c === null) return;
    this.cart.emit({ id: i.id, priceCents: c, unit: cartUnit(i) });
  }
}

const DEALS_KEY = 'homehub.shop.deals';
function loadDeals(): ReadonlySet<number> {
  try { return new Set((JSON.parse(localStorage.getItem(DEALS_KEY) ?? '[]') as number[]).filter(Number.isInteger)); } catch { return new Set(); }
}
function saveDeals(ids: ReadonlySet<number>): void {
  try { localStorage.setItem(DEALS_KEY, JSON.stringify([...ids].slice(-200))); } catch { /* private browsing */ }
}
