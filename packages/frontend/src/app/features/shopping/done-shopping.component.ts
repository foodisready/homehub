import { SHOPPING_TRYOUT } from './shopping-store';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CATEGORY_NAME, cartCheck, cartSubtotal, cartTax, savedTaxRate, tillCheck, money, moneyInput, parseMoney, receiptCheck, today, type CartUnit, type Category, type LastPrice } from './shopping-logic';
import { shrink, type Photo } from './photo';
import { CloseXComponent } from '../../shared/close-x.component';
import { loadTagPhotos, tagPhotoIds } from './tag-photos';
import { t } from '../../shared/ui-lang';

export interface ShoppingItem {
  id: number; name: string; addedBy: string | null; addedAt: string; ticked: boolean; tickedBy: string | null;
  /** Why HomeHub put it there, in words: "for Beef pho", "running low"; null when someone typed or said it. */
  reason?: string | null;
  /** For Shop mode: the part of the store (backend family/aisles.ts) and what it last cost. */
  aisle?: Category | null;
  lastCents?: number | null;
  last?: LastPrice | null;
  /** In the cart, typed in the shop: how many, one's (or a pound's) price, and which. */
  cartQuantity?: number | null; cartPriceCents?: number | null; cartUnit?: CartUnit | null;
  tickedAt?: string | null;
  /** Set aside at a shop while going on to another, waiting for that shop's receipt (the Shopping page's Waiting for a receipt). */
  held?: { store: string; day: string } | null;
}

/** What the receipt said a line is (the backend's family/products.ts): kept while its name is as read. */
interface ProductHint { slug: string; yue: string | null; zh: string | null; vi: string | null; keepsDays: number | null }
interface Line {
  name: string; price: string; quantity: number | null; category: Category;
  /** As read, so a renamed line is matched by its new name instead. */
  readName?: string; readPrice?: string; product?: ProductHint | null; unit?: string | null; listItemId?: number | null;
  /** Going in the freezer as it's put away: meat is ticked when read. */
  frozen?: boolean;
  /** Far from what it usually costs: dearer, cheaper, or misread. */
  priceFlag?: { dir: 'up' | 'down'; pct: number } | null;
  /** Read on the phone, and its letters or price may be misread. */
  unsure?: boolean;
}
interface Draft {
  /** dining: a restaurant's bill (backend family/receipts.ts), kept for spending only. */
  kind?: 'groceries' | 'dining'; tipCents?: number | null;
  store: string | null; day: string | null; totalCents: number | null; taxCents: number | null;
  items: { name: string; priceCents: number; quantity: number | null; category: Category; listItemId: number | null; product: ProductHint | null; unit: string | null; priceFlag?: { dir: 'up' | 'down'; pct: number } | null }[];
  bought: number[];
}

/** A trip just saved (2026-12-28): what the Trip saved card says. off: things taken off the list. */
export interface SavedTrip { id: number; day: string; store: string | null; totalCents: number; kind: 'groceries' | 'dining'; off: number; priced: boolean }

type Step = 'choose' | 'typed' | 'photos' | 'reading' | 'review';

const MAX_PHOTOS = 4;


/**
 * Done shopping: what the trip cost, typed in or read from the receipt, and what comes off the list. A receipt is
 * read by Claude when HomeHub has it and can be reached, else on the phone itself (receipt-ocr.ts, receipt-text.ts:
 * the try-out, a HomeHub with no Claude, or no signal), and shown to check and fix before it's saved.
 */
@Component({
  selector: 'app-done-shopping',
  standalone: true,
  imports: [CloseXComponent, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 620px; }
    .sub { color: var(--text-muted); font-size: 0.88rem; margin: 0 0 0.9rem; line-height: 1.45; }
    .ways { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin: 0.5rem 0 0.25rem; }
    .way { display: flex; flex-direction: column; align-items: flex-start; gap: 0.3rem; text-align: left; padding: 1rem; border-radius: var(--radius);
      border: 1px solid var(--border); background: var(--bg); color: var(--text); min-height: 7rem; }
    .way:hover:not(:disabled) { border-color: var(--accent); }
    .way strong { font-size: 1rem; }
    .way span { font-size: 0.82rem; color: var(--text-muted); line-height: 1.4; }
    .way svg { width: 26px; height: 26px; fill: none; stroke: var(--accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .way:disabled svg { stroke: var(--text-muted); }
    .needs { font-size: 0.82rem; color: var(--text-muted); margin: 0.6rem 0 0; }
    .later { display: flex; align-items: center; gap: 0.5rem; width: 100%; min-height: 2.9rem; margin: 0.75rem 0 0; padding: 0.55rem 0.9rem; border-radius: var(--radius); background: none;
      border: 1px dashed var(--border); color: var(--text); font-size: 0.88rem; text-align: left; line-height: 1.35; }
    .later b { color: var(--accent); }
    .grid { display: grid; grid-template-columns: 1fr 9rem; gap: 0.75rem; }
    .grid .wide { grid-column: 1 / -1; }
    .grid > * { min-width: 0; }
    .money { position: relative; }
    .money input { padding-left: 1.6rem; font-variant-numeric: tabular-nums; }
    .money::before { content: '$'; position: absolute; left: 0.7rem; bottom: 0.62rem; color: var(--text-muted); font-size: 1rem; }
    label.f { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); }
    label.check { display: flex; gap: 0.55rem; align-items: center; font-size: 0.9rem; padding: 0.35rem 0; color: var(--text); }
    label.check input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); flex: none; }
    h3 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 1.2rem 0 0.4rem; }
    .photos { display: flex; gap: 0.6rem; flex-wrap: wrap; margin: 0.3rem 0 0.8rem; }
    .thumb { position: relative; width: 5.5rem; height: 7.5rem; border-radius: 8px; overflow: hidden; border: 1px solid var(--border); background: var(--bg); }
    .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .thumb button { position: absolute; top: 0.25rem; right: 0.25rem; width: 1.6rem; height: 1.6rem; padding: 0; border-radius: 50%; background: rgba(15,23,42,0.85); color: #fff; font-size: 0.9rem; line-height: 1; }
    .thumb .n { position: absolute; bottom: 0.2rem; left: 0.35rem; font-size: 0.72rem; color: #fff; text-shadow: 0 1px 2px #000; }
    .add-photo { width: 5.5rem; height: 7.5rem; border-radius: 8px; border: 1px dashed var(--border); background: transparent; color: var(--text-muted);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.3rem; font-size: 0.78rem; padding: 0.3rem; }
    .add-photo svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    input[type=file] { display: none; }
    .tips { font-size: 0.82rem; color: var(--text-muted); margin: 0; padding-left: 1.1rem; line-height: 1.6; }
    .reading { display: flex; flex-direction: column; align-items: center; gap: 0.8rem; padding: 2.2rem 0 1.6rem; text-align: center; }
    .spinner { width: 2.2rem; height: 2.2rem; border-radius: 50%; border: 3px solid var(--border); border-top-color: var(--accent); animation: spin 0.9s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
    .lines { display: flex; flex-direction: column; gap: 0.4rem; }
    .line { display: grid; grid-template-columns: minmax(0, 1fr) 6.2rem 8.6rem 2rem; gap: 0.4rem; align-items: center; }
    .line input, .line select { min-width: 0; width: 100%; font-size: 0.9rem; padding: 0.45rem 0.55rem; }
    .line .money input { padding-left: 1.35rem; }
    .line .money::before { left: 0.55rem; bottom: 0.5rem; font-size: 0.9rem; }
    .flag { grid-column: 1 / -1; font-size: 0.76rem; color: var(--green); margin: -0.15rem 0 0.15rem 0.2rem; }
    .flag.up, .flag.unsure { color: #f59e0b; }
    .x { width: 2rem; height: 2rem; padding: 0; border-radius: 50%; background: transparent; color: var(--text-muted); font-size: 1.1rem; }
    .x:hover { background: var(--bg); color: var(--text); }
    .link { background: none; border: none; color: var(--accent); padding: 0.35rem 0; font-size: 0.88rem; }
    .sum { margin-top: 0.8rem; padding: 0.6rem 0.8rem; border-radius: var(--radius); background: var(--bg); font-size: 0.88rem; line-height: 1.45; }
    .sum.warn { border-left: 3px solid #f59e0b; }
    .sum.ok { border-left: 3px solid var(--green); }
    .err { color: var(--red); font-size: 0.88rem; margin: 0.6rem 0 0; }
    .privacy { font-size: 0.78rem; color: var(--text-muted); margin: 0.8rem 0 0; line-height: 1.45; }
    .privacy a { color: var(--accent); }
    input[type=date] { color-scheme: dark; }
    .kind { display: inline-flex; border: 1px solid var(--border); border-radius: 999px; padding: 0.15rem; gap: 0.15rem; margin: 0 0 0.8rem; }
    .kind button { border: none; background: transparent; color: var(--text-muted); border-radius: 999px; padding: 0.35rem 0.9rem; font-size: 0.86rem; min-height: 2rem; }
    .kind button.on { background: var(--accent); color: #fff; }
    .cap { display: inline-block; }
    .cap::first-letter { text-transform: uppercase; }
    @media (max-width: 599px) {
      .ways { grid-template-columns: 1fr; }
      .way { min-height: 0; }
      .grid { grid-template-columns: minmax(0, 1fr) minmax(0, 8rem); }
      .line { grid-template-columns: minmax(0, 1fr) 5.6rem 2rem; }
      .line select { grid-column: 1 / 3; grid-row: 2; }
      .line { padding-bottom: 0.5rem; border-bottom: 1px solid var(--border); }
    }
  `],
  template: `
    <div class="popup-overlay" (click)="close()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="done-title" tabindex="-1" #card (click)="$event.stopPropagation()">
        <app-close-x (closed)="close()" />
        <div class="form-head">
          <div>
            <h2 id="done-title">{{ title() }}</h2>
          </div>
        </div>

        @switch (step()) {
          @case ('choose') {
            @if (dining()) {
              <p class="sub">{{ t('Keep what the meal cost: it’s added up on Spending on its own line, apart from groceries. Nothing goes on the list, the prices or the kitchen.') }}</p>
            } @else {
              <p class="sub">{{ tickedIds().length ? t('Record what it cost, and take what you bought off the list.') : t('Record what it cost.') }}
                {{ t('The trip adds up on Spending, and its prices show next time you shop.') }}</p>
            }
            <div class="ways">
              <button type="button" class="way" (click)="pickPhotos()" [disabled]="!canRead() && !phoneCanRead">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/></svg>
                <strong>{{ t('Read the receipt') }}</strong>
                <span>{{ dining() ? t('Take a photo of the bill: the restaurant, total, tax and tip are filled in for you to check.') : t('Take a photo: the shop, total and every item are filled in for you to check.') }}</span>
              </button>
              <button type="button" class="way" (click)="step.set('typed')">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h7M17 14v6M14 17h6"/></svg>
                <strong>{{ t('Type the total') }}</strong>
                <span>{{ dining() ? t('Just the restaurant and what it came to.') : t('Just the shop and what it cost.') }}</span>
              </button>
            </div>
            @if (canSetAside() && tickedIds().length && !dining()) {
              <button type="button" class="later" (click)="aside.emit()"><span aria-hidden="true">🏪</span><span>{{ t('Going on to another shop?') }} <b>{{ t('Read this receipt later') }}</b></span></button>
            }
            @if (!phoneCanRead && !canRead()) {
              <p class="needs">{{ t('This phone’s browser can’t read receipts. Type the total instead.') }}</p>
            } @else if (tryout) {
              <p class="needs">{{ t('Read on this phone, so the photo isn’t sent anywhere. With HomeHub at home, Claude can read receipts instead, writing out their short names.') }}</p>
            } @else if (!canRead()) {
              <p class="needs">{{ t('Read on this phone, so the photo isn’t sent anywhere. Claude reads them better, writing out their short names: it needs the HomeHub plan or your own Claude key, in') }}
                <a routerLink="/settings" (click)="close()">Settings → AI for Chat and voice</a>.</p>
            }
          }

          @case ('typed') {
            <form (submit)="$event.preventDefault(); saveTyped()">
              <div class="kind" role="group" [attr.aria-label]="t('What kind of receipt')">
                <button type="button" [class.on]="kind() === 'groceries'" [attr.aria-pressed]="kind() === 'groceries'" (click)="kind.set('groceries')">🛒 {{ t('Groceries') }}</button>
                <button type="button" [class.on]="kind() === 'dining'" [attr.aria-pressed]="kind() === 'dining'" (click)="kind.set('dining')">🍽 {{ t('Dining out') }}</button>
              </div>
              <div class="grid">
                <label class="f">{{ kind() === 'dining' ? t('Restaurant') : t('Shop') }}
                  <input [(ngModel)]="store" name="store" [attr.list]="kind() === 'dining' ? null : 'shops'" maxlength="60" [placeholder]="t('e.g. {name}', { name: kind() === 'dining' ? 'Pho 24' : 'Kroger' })" autocomplete="off" #first />
                  <datalist id="shops">@for (s of stores(); track s) { <option [value]="s"></option> }</datalist>
                </label>
                <label class="f">{{ t('Total') }}
                  <span class="money"><input [(ngModel)]="total" (ngModelChange)="totalTyped = true" name="total" inputmode="decimal" placeholder="0.00" autocomplete="off" /></span>
                </label>
                <label class="f">{{ t('Day') }}
                  <input type="date" [(ngModel)]="day" name="day" [max]="todayIs" />
                </label>
              </div>
              @if (kind() === 'groceries' && till(); as tc) {
                <p role="status" [style.color]="tc.ok ? 'var(--green)' : 'var(--amber, #f59e0b)'" style="margin:0.5rem 0 0;font-size:0.88rem;line-height:1.45">{{ tc.text }}</p>
              }
              @if (kind() === 'dining') {
                <p class="sub">{{ t('Kept for spending, apart from groceries. Nothing is added to prices, the kitchen or the list.') }}</p>
              } @else if (tickedIds().length) {
                <label class="check"><input type="checkbox" [(ngModel)]="clearTicked" name="clear" /> {{ tickedIds().length === 1 ? t('Take the 1 item in the cart off the list') : t('Take the {n} items in the cart off the list', { n: tickedIds().length }) }}</label>
              }
              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
              <div class="form-foot">
                <button type="submit" class="btn-primary" [disabled]="saving()">{{ saving() ? t('Saving…') : t('Save') }}</button>
                <button type="button" class="btn-ghost" (click)="back()">{{ t('Back') }}</button>
              </div>
            </form>
          }

          @case ('photos') {
            <p class="sub">{{ t('Lay the receipt flat in good light, close enough that it fills the photo from side to side. For a long one, take two or three photos from the top down, each overlapping the last a little.') }}</p>
            <div class="photos">
              @for (p of photos(); track p.url; let i = $index) {
                <div class="thumb">
                  <img [src]="p.url" [alt]="t('Photo {n} of the receipt', { n: i + 1 })" />
                  <span class="n">{{ i + 1 }}</span>
                  <button type="button" (click)="removePhoto(i)" [attr.aria-label]="t('Remove photo {n}', { n: i + 1 })">✕</button>
                </div>
              }
              @if (photos().length < maxPhotos) {
                <button type="button" class="add-photo" (click)="openCamera()">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                  {{ photos().length ? t('Add another') : t('Take a photo') }}
                </button>
              }
            </div>
            <input #file type="file" accept="image/*" capture="environment" multiple (change)="addPhotos($event)" />
            @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
            @if (byClaude()) {
              <p class="privacy">{{ t('The photos go to Claude to be read, and aren’t kept. Only the shop, day, amounts and items are saved, here on your HomeHub.') }}
                <a [href]="privacyUrl()" target="_blank" rel="noopener">{{ t('Privacy') }}</a></p>
            } @else {
              <p class="privacy">{{ t('Read on this phone: the photos aren’t sent anywhere or kept.') }}</p>
            }
            <div class="form-foot">
              <button type="button" class="btn-primary" (click)="read()" [disabled]="!photos().length || preparing()">{{ preparing() ? t('Preparing…') : t('Read receipt') }}</button>
              <button type="button" class="btn-ghost" (click)="back()">{{ t('Back') }}</button>
            </div>
          }

          @case ('reading') {
            <div class="reading" role="status" aria-live="polite">
              <div class="spinner" aria-hidden="true"></div>
              <strong>{{ t('Reading the receipt…') }}</strong>
              @if (byClaude()) {
                <span class="sub">{{ t('Usually 10 to 20 seconds; a long receipt can take a minute.') }}</span>
              } @else {
                <span class="sub">{{ phoneNote() }}</span>
              }
            </div>
          }

          @case ('review') {
            <form (submit)="$event.preventDefault(); saveReceipt()">
              <p class="sub">{{ t('Check what was read, and fix anything that’s wrong before saving.') }}
                @if (readOnPhone() && unsureCount()) { {{ t('Lines marked ⚠ may be misread.') }} }</p>
              <div class="kind" role="group" [attr.aria-label]="t('What kind of receipt')">
                <button type="button" [class.on]="kind() === 'groceries'" [attr.aria-pressed]="kind() === 'groceries'" (click)="kind.set('groceries')">🛒 {{ t('Groceries') }}</button>
                <button type="button" [class.on]="kind() === 'dining'" [attr.aria-pressed]="kind() === 'dining'" (click)="kind.set('dining')">🍽 {{ t('Dining out') }}</button>
              </div>
              <div class="grid">
                <label class="f">{{ kind() === 'dining' ? t('Restaurant') : t('Shop') }}
                  <input [(ngModel)]="store" name="store" [attr.list]="kind() === 'dining' ? null : 'shops2'" maxlength="60" autocomplete="off" />
                  <datalist id="shops2">@for (s of stores(); track s) { <option [value]="s"></option> }</datalist>
                </label>
                <label class="f">{{ t('Day') }}
                  <input type="date" [(ngModel)]="day" name="day" [max]="todayIs" />
                </label>
                <label class="f">{{ t('Total') }}
                  <span class="money"><input [(ngModel)]="total" name="total" inputmode="decimal" autocomplete="off" (ngModelChange)="touch()" /></span>
                </label>
                <label class="f">{{ t('Tax') }}
                  <span class="money"><input [(ngModel)]="tax" name="tax" inputmode="decimal" autocomplete="off" placeholder="0.00" (ngModelChange)="touch()" /></span>
                </label>
                @if (kind() === 'dining') {
                  <label class="f">{{ t('Tip') }}
                    <span class="money"><input [(ngModel)]="tip" name="tip" inputmode="decimal" autocomplete="off" placeholder="0.00" /></span>
                  </label>
                }
              </div>

              @if (kind() === 'dining') {
                <p class="sub">{{ t('A meal out: kept for spending, apart from groceries. The dishes aren’t added to prices, the kitchen or the list.') }}</p>
              } @else {
              @if (kind() === 'groceries' && (cart().checked || cart().issues.length)) {
                @if (cart().issues.length) {
                  <div class="sum warn" role="status"><b>{{ t('Check with the cashier:') }}</b>
                    @for (c of cart().issues; track c.id) { <br /><span class="cap">{{ c.name }}</span>: {{ c.text }}@if (tagPhotoIds().has(c.id)) { <button type="button" (click)="seeTag(c.id, c.name)" [attr.aria-label]="t('See the price tag you took for {name}', { name: c.name })" style="margin-left:0.4rem;min-height:32px;padding:0 0.55rem;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.8rem;font-weight:600">🏷️ {{ t('Tag') }}</button> } }
                  </div>
                } @else {
                  <div class="sum ok">✓ {{ cart().checked === 1 ? t('Matches your cart: 1 price checked.') : t('Matches your cart: {n} prices checked.', { n: cart().checked }) }}</div>
                }
              }
              <h3>{{ lines().length === 1 ? t('1 item') : t('{n} items', { n: lines().length }) }}</h3>
              <div class="lines">
                @for (l of lines(); track $index; let i = $index) {
                  <div class="line">
                    <input [(ngModel)]="l.name" [name]="'n' + i" maxlength="80" [attr.aria-label]="t('Item {n}', { n: i + 1 })" />
                    <span class="money"><input [(ngModel)]="l.price" [name]="'p' + i" inputmode="decimal" [attr.aria-label]="t('Price of {name}', { name: l.name })" (ngModelChange)="touch()" /></span>
                    <select [(ngModel)]="l.category" [name]="'c' + i" [attr.aria-label]="t('Kind of {name}', { name: l.name })">
                      @for (c of categories; track c) { <option [value]="c">{{ t(categoryName[c]) }}</option> }
                    </select>
                    <button type="button" class="x" (click)="removeLine(i)" [attr.aria-label]="t('Remove {name}', { name: l.name })">×</button>
                    @if (l.unsure && l.price === l.readPrice && l.name === l.readName) {
                      <span class="flag unsure">⚠ {{ t('Check this line against the receipt: it may be misread.') }}</span>
                    } @else if (l.priceFlag && l.price === l.readPrice) {
                      <span class="flag" [class.up]="l.priceFlag.dir === 'up'">{{ l.priceFlag.dir === 'up' ? t('↑ {pct}% more than usual, or misread?', { pct: l.priceFlag.pct }) : t('↓ {pct}% less than usual', { pct: l.priceFlag.pct }) }}</span>
                    }
                  </div>
                }
              </div>
              <button type="button" class="link" (click)="addLine()">+ {{ t('Add an item') }}</button>

              @if (sumCheck(); as c) {
                @if (c.off === null) {
                  <div class="sum">{{ t('Items and tax come to {sum}. Enter the receipt’s total to check it.', { sum: money(c.sum) }) }}</div>
                } @else if (c.off === 0) {
                  <div class="sum ok">{{ t('Items and tax add up to the total, {sum}.', { sum: money(c.sum) }) }}</div>
                } @else {
                  <div class="sum warn">{{ c.off > 0
                    ? t('Items and tax come to {sum}, but the total is {total}, {diff} more. A line may have been cut off or misread: check against the receipt.', { sum: money(c.sum), total: money(totalCents() ?? 0), diff: money(c.off) })
                    : t('Items and tax come to {sum}, but the total is {total}, {diff} less. A line may have been read twice or misread: check against the receipt.', { sum: money(c.sum), total: money(totalCents() ?? 0), diff: money(-c.off) }) }}</div>
                }
              }

              @if (freezable().length) {
                <h3>{{ t('Going in the freezer') }}</h3>
                <p class="sub">{{ t('Ticked ones won’t show in Use soon. HomeHub keeps them under In the freezer until they’re taken out.') }}</p>
                @for (l of freezable(); track l) {
                  <label class="check"><input type="checkbox" [checked]="!!l.frozen" (change)="toggleFrozen(l)" /> <span class="cap">{{ l.name }}</span></label>
                }
              }

              @if (listItems().length) {
                <h3>{{ t('Take off the shopping list') }}</h3>
                @for (i of listItems(); track i.id) {
                  <label class="check"><input type="checkbox" [checked]="clearIds().has(i.id)" (change)="toggleClear(i.id)" /> <span class="cap">{{ i.name }}</span></label>
                }
              }
              }
              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
              <div class="form-foot">
                <button type="submit" class="btn-primary" [disabled]="saving()">{{ saving() ? t('Saving…') : t('Save') }}</button>
                <button type="button" class="btn-ghost" (click)="close()">{{ t('Cancel') }}</button>
              </div>
            </form>
          }
        }
      </div>
    </div>
  `,
})
export class DoneShoppingComponent {
  /** The try-out on GitHub Pages: no receipts, and no Settings to point to. */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;
  private http = inject(HttpClient);

  /** A cart set aside at a shop (the Shopping page's Waiting for a receipt): its shop and day, to start with. */
  readonly shop = input('');
  readonly onDay = input('');
  readonly listItems = input.required<ShoppingItem[]>();
  readonly stores = input<string[]>([]);
  readonly canRead = input(false);
  /** No connection to HomeHub: a receipt is read on the phone, not by Claude. */
  readonly offline = input(false);
  readonly privacyUrl = input<string>('');
  /** Straight to the photos (Spending → Add a receipt). */
  readonly start = input<'choose' | 'photos' | 'typed'>('choose');
  /** A meal out (Spending → 🍽 Add a meal out, 2026-12-28): Dining out from the start, and kept so after a photo is read. */
  readonly dining = input(false);
  /** The cart in hand (not one set aside): it can be set aside at this shop, its receipt read later (2026-12-28). */
  readonly canSetAside = input(false);
  readonly aside = output<void>();
  readonly closed = output<void>();
  /** The trip just saved, so Spending can show it in its own month. */
  readonly saved = output<SavedTrip | null>();

  readonly categories = Object.keys(CATEGORY_NAME) as Category[];
  readonly categoryName = CATEGORY_NAME;
  readonly t = t;
  readonly money = money;
  readonly maxPhotos = MAX_PHOTOS;
  readonly todayIs = today();

  /** This browser can run the phone's own receipt reader. */
  readonly phoneCanRead = typeof WebAssembly === 'object' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function';
  /** Claude reads this receipt (HomeHub has it and can be reached), not the phone. */
  readonly byClaude = computed(() => this.canRead() && !this.offline() && !this.phoneFallback());
  /** Claude couldn't be reached, so the phone read it instead. */
  private readonly phoneFallback = signal(false);
  /** The receipt now shown was read on the phone. */
  readonly readOnPhone = signal(false);
  /** How far the phone's reader has got, for the screen. */
  readonly phoneNote = signal('');
  readonly unsureCount = computed(() => this.lines().filter((l) => l.unsure).length);

  readonly step = signal<Step>('choose');
  readonly photos = signal<Photo[]>([]);
  readonly preparing = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly lines = signal<Line[]>([]);
  readonly clearIds = signal<Set<number>>(new Set());
  /** Bumped when an amount is typed, so the sum check is worked out again. */
  private readonly edits = signal(0);

  /** Groceries, or a meal out (kept for spending only). Read from the receipt; can be switched. */
  readonly kind = signal<'groceries' | 'dining'>('groceries');
  store = '';
  total = '';
  tax = '';
  tip = '';
  day = today();
  clearTicked = true;
  /** The total was typed over (the receipt's), not just started at the cart's. */
  totalTyped = false;

  /** The receipt's total against the cart's, once it's typed and the cart had prices (tillCheck). */
  till(): { text: string; ok: boolean } | null {
    if (!this.totalTyped) return null;
    const cart = cartSubtotal(this.listItems());
    const typed = parseMoney(this.total);
    if (typed === null || cart.cents <= 0) return null;
    return tillCheck(cart.cents + (cartTax(cart.cents, savedTaxRate()) ?? 0), typed, this.listItems().filter((i) => i.ticked && i.cartPriceCents == null).map((i) => i.name));
  }

  readonly card = viewChild<ElementRef<HTMLElement>>('card');
  /** Only there on the photos step. */
  readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('file');
  private injector = inject(Injector);
  readonly first = viewChild<ElementRef<HTMLInputElement>>('first');

  readonly tickedIds = computed(() => this.listItems().filter((i) => i.ticked).map((i) => i.id));
  readonly title = computed(() => ({ choose: this.dining() ? t('🍽 A meal out') : t('Done shopping'), typed: t('What did it cost?'), photos: t('Photos of the receipt'), reading: t('Reading the receipt'), review: t('Check the receipt') })[this.step()]);
  /** The receipt against the prices typed in the shop (Shop mode's cart): only what differs. */
  /** Price-tag photos taken in Shop mode, shown beside a line charged differently (tag-photos.ts). */
  readonly tagPhotoIds = tagPhotoIds;
  /** The price tag, full screen (tag-photo-view.ts, loaded the first time). */
  seeTag(id: number, name: string): void { void import('./tag-photo-view').then((m) => m.openTagPhoto(id, name)); }
  readonly cart = computed(() => {
    this.edits();
    return cartCheck(this.listItems(), this.lines().map((l) => ({ name: l.name, priceCents: parseMoney(l.price, true), quantity: l.quantity, unit: l.unit ?? null, listItemId: l.listItemId ?? null })));
  });
  readonly sumCheck = computed(() => {
    this.edits();
    this.lines();
    return receiptCheck(this.lines().map((l) => parseMoney(l.price, true)), parseMoney(this.tax), this.totalCents());
  });

  constructor() {
    // Typing the total: it starts at what the cart added up to in the shop (Shop mode), to change to the receipt's.
    effect(() => {
      // With the sales tax rate typed in the cart, the total with the tax.
      const sum = cartSubtotal(this.listItems()).cents, tax = cartTax(sum, savedTaxRate());
      if (this.step() === 'typed' && !this.total && sum > 0) {
        this.total = moneyInput(sum + (tax ?? 0));
      }
    });
    void loadTagPhotos();
    afterNextRender(() => {
      // For a cart set aside at a shop: its shop and day, until a receipt says otherwise.
      if (this.shop() && !this.store) this.store = this.shop();
      if (this.onDay()) this.day = this.onDay();
      if (this.dining()) this.kind.set('dining');
      const s = this.start();
      const reads = this.canRead() || this.phoneCanRead;
      if (s === 'photos' && reads) this.pickPhotos();
      else if (s === 'typed' || (s === 'photos' && !reads)) this.step.set('typed');
      this.card()?.nativeElement.focus();
      setTimeout(() => this.first()?.nativeElement.focus(), 0);
    });
  }

  @HostListener('document:keydown.escape') onEscape(): void { if (this.step() !== 'reading') this.close(); }

  totalCents(): number | null { return parseMoney(this.total); }
  touch(): void { this.edits.update((n) => n + 1); }

  close(): void { this.closed.emit(); }

  back(): void {
    this.error.set(null);
    this.step.set('choose');
  }

  pickPhotos(): void {
    this.error.set(null);
    this.step.set('photos');
    // The camera straight away, when there's no photo yet: once the photos step is on screen.
    if (!this.photos().length) afterNextRender(() => this.fileInput()?.nativeElement.click(), { injector: this.injector });
  }

  async addPhotos(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])].slice(0, MAX_PHOTOS - this.photos().length);
    input.value = '';
    if (!files.length) return;
    this.preparing.set(true);
    this.error.set(null);
    try {
      // The photo as taken is kept too: the phone's reader wants every pixel, Claude only the small copy.
      const shrunk = await Promise.all(files.map(async (f) => ({ ...(await shrink(f)), file: f })));
      this.photos.update((p) => [...p, ...shrunk]);
    } catch {
      this.error.set(t('A photo couldn’t be opened. Try taking it again.'));
    } finally {
      this.preparing.set(false);
    }
  }

  openCamera(): void { this.fileInput()?.nativeElement.click(); }

  removePhoto(i: number): void { this.photos.update((p) => p.filter((_, n) => n !== i)); }

  read(): void {
    this.error.set(null);
    if (!this.byClaude()) { void this.readOnThisPhone(); return; }
    this.step.set('reading');
    this.http.post<Draft>('/api/shopping/receipt', { photos: this.photos().map((p) => ({ data: p.data, type: p.type })) }).subscribe({
      next: (d) => {
        this.readOnPhone.set(false);
        this.store = d.store ?? '';
        this.day = d.day ?? today();
        this.total = moneyInput(d.totalCents);
        this.tax = moneyInput(d.taxCents);
        this.kind.set(d.kind === 'dining' || this.dining() ? 'dining' : 'groceries');
        this.tip = moneyInput(d.tipCents ?? null);
        this.lines.set(d.items.map((i) => ({
          name: i.name, price: moneyInput(i.priceCents), quantity: i.quantity, category: i.category, frozen: i.category === 'meat',
          readName: i.name, readPrice: moneyInput(i.priceCents), product: i.product ?? null, unit: i.unit ?? null, listItemId: i.listItemId, priceFlag: i.priceFlag ?? null,
        })));
        // What the receipt shows was bought, and what's already in the cart.
        this.clearIds.set(new Set([...d.bought, ...this.tickedIds()]));
        this.step.set('review');
      },
      error: (e) => {
        // No connection to HomeHub: the phone reads it.
        if (e?.status === 0 && this.phoneCanRead) { this.phoneFallback.set(true); void this.readOnThisPhone(); return; }
        this.error.set(e?.error?.error ?? t('The receipt couldn’t be read. Try again, or type the total.'));
        this.step.set('photos');
      },
    });
  }

  /** The receipt read on this phone (receipt-ocr.ts), photo by photo, made into the same lines to check. */
  private async readOnThisPhone(): Promise<void> {
    this.step.set('reading');
    this.phoneNote.set(t('On this phone it takes about 10 seconds a photo.'));
    const photos = this.photos();
    try {
      const [{ readReceiptPhoto }, { joinPhotos, readReceipt, rowsOf }] = await Promise.all([import('./receipt-ocr'), import('./receipt-text')]);
      const rows = [];
      for (const [n, p] of photos.entries()) {
        const of = photos.length > 1 ? t('Photo {n} of {total}', { n: n + 1, total: photos.length }) + ': ' : '';
        const lines = await readReceiptPhoto(p.file ?? await (await fetch(p.url)).blob(), (s) => this.phoneNote.set(of + (
          s.stage === 'loading' ? t('Getting the receipt reader ready, the first time only… {n}%', { n: s.done })
          : s.stage === 'finding' ? t('Finding the lines…')
          : t('Reading line {n} of {total}…', { n: Math.min(s.done + 1, s.of), total: s.of }))));
        rows.push(rowsOf(lines));
      }
      const r = readReceipt(joinPhotos(rows), { list: this.listItems().map((i) => ({ id: i.id, name: i.name })), stores: this.stores() });
      if (!r.items.length && r.totalCents === null) {
        this.error.set(t('Nothing could be read from the photo. Try again in brighter light, with the receipt flat and filling the photo, or type the total.'));
        this.step.set('photos');
        return;
      }
      this.readOnPhone.set(true);
      this.store = r.store ?? '';
      this.day = r.day ?? today();
      this.total = moneyInput(r.totalCents);
      this.tax = moneyInput(r.taxCents);
      this.tip = moneyInput(r.tipCents);
      this.kind.set(this.dining() ? 'dining' : r.kind);
      this.lines.set(r.items.map((i) => ({
        name: i.name, price: moneyInput(i.priceCents), quantity: i.quantity, category: i.category, frozen: i.category === 'meat',
        readName: i.name, readPrice: moneyInput(i.priceCents), product: null, unit: i.unit, listItemId: i.listItemId, unsure: i.unsure,
      })));
      this.clearIds.set(new Set([...r.bought, ...this.tickedIds()]));
      this.step.set('review');
    } catch {
      this.error.set(navigator.onLine
        ? t('The receipt couldn’t be read on this phone. Try again, or type the total.')
        : t('The receipt reader isn’t on this phone yet: read one receipt with a signal first. Type the total for now.'));
      this.step.set('photos');
    }
  }

  addLine(): void { this.lines.update((l) => [...l, { name: '', price: '', quantity: null, category: 'other' }]); }
  removeLine(i: number): void { this.lines.update((l) => l.filter((_, n) => n !== i)); }
  /** Meat lines, and any other line ticked: the freezer question. */
  freezable(): Line[] { return this.lines().filter((l) => l.name.trim() && (l.category === 'meat' || l.frozen)); }
  toggleFrozen(l: Line): void { l.frozen = !l.frozen; this.lines.update((x) => [...x]); }
  toggleClear(id: number): void {
    this.clearIds.update((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  saveTyped(): void {
    const totalCents = this.totalCents();
    if (totalCents === null) { this.error.set(t('Enter the total, such as 42.50.')); return; }
    if (!this.day) { this.error.set(t('Choose the day.')); return; }
    if (this.kind() === 'dining') { this.post({ day: this.day, store: this.store.trim() || null, totalCents, source: 'typed', kind: 'dining' }); return; }
    this.post({ day: this.day, store: this.store.trim() || null, totalCents, source: 'typed', bought: this.clearTicked ? this.tickedIds() : [] });
  }

  saveReceipt(): void {
    const totalCents = this.totalCents();
    if (totalCents === null) { this.error.set(t('Enter the receipt’s total, such as 42.50.')); return; }
    if (!this.day) { this.error.set(t('Choose the day.')); return; }
    const tax = this.tax.trim() ? parseMoney(this.tax) : null;
    if (this.tax.trim() && tax === null) { this.error.set(t('The tax isn’t an amount.')); return; }
    if (this.kind() === 'dining') {
      const tip = this.tip.trim() ? parseMoney(this.tip) : null;
      if (this.tip.trim() && tip === null) { this.error.set(t('The tip isn’t an amount.')); return; }
      this.post({ day: this.day, store: this.store.trim() || null, totalCents, taxCents: tax, tipCents: tip, source: 'receipt', kind: 'dining' });
      return;
    }
    const items = [];
    for (const l of this.lines()) {
      if (!l.name.trim() && !l.price.trim()) continue;
      const priceCents = parseMoney(l.price, true);
      if (!l.name.trim()) { this.error.set(t('Each item needs a name.')); return; }
      if (priceCents === null) { this.error.set(t('{name}’s price isn’t an amount.', { name: l.name })); return; }
      const name = l.name.trim();
      // A line renamed in the check is a different thing: found by its new name.
      const asRead = name === l.readName?.trim();
      items.push({ name, priceCents, quantity: l.quantity, category: l.category, unit: l.unit ?? null,
        product: asRead ? l.product ?? null : null, listItemId: l.listItemId ?? null, frozen: !!l.frozen });
    }
    this.post({ day: this.day, store: this.store.trim() || null, totalCents, taxCents: tax, source: 'receipt', items, bought: [...this.clearIds()] });
  }

  /** What was saved, for the Trip saved card: the shop, total, what came off the list and whether it has prices. */
  private what(trip: { id: number; day: string }, body: Record<string, unknown>): SavedTrip {
    const bought = (body['bought'] as number[] | undefined) ?? [];
    const items = (body['items'] as { priceCents: number | null }[] | undefined) ?? [];
    const priced = items.some((i) => (i.priceCents ?? 0) > 0)
      || this.listItems().some((i) => bought.includes(i.id) && (i.cartPriceCents ?? 0) > 0);
    return { id: trip.id, day: trip.day, store: (body['store'] as string | null) ?? null, totalCents: body['totalCents'] as number,
      kind: body['kind'] === 'dining' ? 'dining' : 'groceries', off: bought.length, priced };
  }

  private post(body: Record<string, unknown>): void {
    this.saving.set(true);
    this.error.set(null);
    this.http.post<{ trip?: { id: number; day: string } }>('/api/shopping/trips', body).subscribe({
      next: (r) => { this.saving.set(false); this.saved.emit(r?.trip ? this.what(r.trip, body) : null); },
      error: (e) => { this.saving.set(false); this.error.set(e?.error?.error ?? t('It couldn’t be saved. Try again.')); },
    });
  }
}
