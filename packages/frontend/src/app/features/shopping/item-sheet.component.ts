import { ChangeDetectionStrategy, Component, ElementRef, HostListener, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { CATEGORY_NAME, dayName, daysAgoText, everyText, money, type Category } from './shopping-logic';
import { CloseXComponent } from '../../shared/close-x.component';
import { SHOPPING_TRYOUT } from './shopping-store';
import { t } from '../../shared/ui-lang';

interface Product {
  id: number; slug: string; name: string; yue: string | null; zh: string | null; vi: string | null;
  category: Category | null; keepsDays: number | null; remind: 'yes' | 'never'; fixed: boolean;
}
interface Prices {
  basis: 'lb' | 'item';
  last: { day: string; store: string | null; value: number };
  usual: { low: number; high: number; median: number } | null;
  stores: { store: string; low: number; high: number; median: number; times: number }[];
  recent: { day: string; value: number }[];
}
interface Sheet {
  product: Product; history: { trips: number; lastDay: string | null; lastStore: string | null }; prices: Prices | null;
  rhythm?: { every: number; since: number; steady: boolean } | null;
}

/**
 * An item the household buys, whatever each receipt calls it: its names in each language, its kind, how long it
 * keeps, and how often it's bought. Fixing it here sticks: receipts don't change it back. "Same as…" makes two
 * into one, when a receipt read one thing as two.
 */
@Component({
  selector: 'app-item-sheet',
  standalone: true,
  imports: [CloseXComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 460px; }
    .names { color: var(--text-muted); font-size: 0.92rem; margin: 0; overflow-wrap: anywhere; }
    .facts { margin: 1rem 0 0.4rem; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0.55rem 1rem; font-size: 0.92rem; }
    .facts dt { color: var(--text-muted); }
    .facts dd { margin: 0; overflow-wrap: anywhere; }
    .note { font-size: 0.8rem; color: var(--text-muted); margin: 0.6rem 0 0; line-height: 1.45; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7rem; }
    .grid > * { min-width: 0; }
    .wide { grid-column: 1 / -1; }
    label.f { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); }
    .days { display: flex; align-items: center; gap: 0.5rem; font-size: 0.9rem; color: var(--text); font-weight: 400; }
    .days input { width: 5rem; }
    h3 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 1.3rem 0 0.4rem; }
    .merge { display: flex; gap: 0.5rem; }
    .merge input { flex: 1; min-width: 0; }
    .confirm { margin-top: 0.6rem; padding: 0.6rem 0.8rem; border-radius: var(--radius); background: var(--bg); font-size: 0.88rem; line-height: 1.45; }
    .confirm div { display: flex; gap: 0.5rem; margin-top: 0.5rem; }
    .err { color: var(--red); font-size: 0.88rem; margin: 0.6rem 0 0; }
    .loading { color: var(--text-muted); padding: 1.5rem 0; }
    .remind { display: flex; gap: 0.55rem; align-items: center; font-size: 0.9rem; margin: 0.5rem 0 0; color: var(--text); }
    .remind input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); }
    .prices { margin: 0.9rem 0 0.2rem; padding: 0.8rem 0.9rem; border-radius: var(--radius); background: var(--bg); }
    .last { display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap; }
    .last strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; }
    .last span { color: var(--text-muted); font-size: 0.85rem; }
    .spark { display: block; width: 100%; height: 2.2rem; margin: 0.4rem 0 0.1rem; overflow: visible; }
    .spark polyline { fill: none; stroke: var(--accent); stroke-width: 1.6; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
    .spark circle { fill: var(--accent); }
    .usual { margin: 0.2rem 0 0; font-size: 0.88rem; color: var(--text-muted); }
    .stores { list-style: none; margin: 0.6rem 0 0; padding: 0; font-size: 0.86rem; }
    .stores li { display: grid; grid-template-columns: minmax(0, 1fr) auto 4.2rem; gap: 0.6rem; padding: 0.3rem 0; border-top: 1px solid var(--border); }
    .stores li span:first-child { overflow-wrap: anywhere; }
    .stores li span:nth-child(2) { font-variant-numeric: tabular-nums; }
    .stores small { color: var(--text-muted); text-align: right; }
    .stores li.best span:first-child::after { content: ' · ' attr(data-cheapest); color: var(--green); font-size: 0.78rem; }
    @media (max-width: 599px) { .grid { grid-template-columns: 1fr; } }
  `],
  template: `
    <div class="popup-overlay" (click)="close()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="item-title" tabindex="-1" #card (click)="$event.stopPropagation()">
        <app-close-x (closed)="close()" />
        <div class="form-head">
          <div>
            <h2 id="item-title">{{ sheet()?.product?.name ?? t('Item') }}</h2>
            @if (otherNames()) { <p class="names">{{ otherNames() }}</p> }
          </div>
        </div>

        @if (sheet(); as s) {
          @if (!editing()) {
            <dl class="facts">
              <dt>{{ t('Kind') }}</dt><dd>{{ s.product.category ? t(categoryName[s.product.category]) : t('Not known yet') }}</dd>
              @if (!tryout) { <dt>{{ t('Keeps') }}</dt><dd>{{ s.product.keepsDays ? (s.product.keepsDays === 1 ? t('About 1 day once bought') : t('About {n} days once bought', { n: s.product.keepsDays })) : t('It keeps') }}</dd> }
              <dt>{{ t('Bought') }}</dt><dd>{{ bought(s) }}</dd>
              @if (s.rhythm; as r) {
                <dt>{{ t('Rhythm') }}</dt><dd>{{ r.steady ? t('{every}, last {ago}', { every: everyText(r.every), ago: daysAgoText(r.since) }) : t('{every}, last {ago} (not steady enough to suggest)', { every: everyText(r.every), ago: daysAgoText(r.since) }) }}</dd>
              }
            </dl>
            <label class="remind">
              <input type="checkbox" [checked]="s.product.remind !== 'never'" (change)="setRemind($any($event.target).checked)" [disabled]="busy()" />
              {{ t('Suggest it when it’s running low') }}
            </label>
            @if (s.prices; as pr) {
              <div class="prices">
                <div class="last">
                  <strong>{{ price(pr.last.value, pr.basis) }}</strong>
                  <span>{{ pr.last.store ? t('last, {store}, {day}', { store: pr.last.store, day: dayName(pr.last.day) }) : t('last, {day}', { day: dayName(pr.last.day) }) }}</span>
                </div>
                @if (spark(pr); as sp) {
                  <svg class="spark" viewBox="0 0 120 30" preserveAspectRatio="none" role="img" [attr.aria-label]="t('Prices over the last year, from {low} to {high}', { low: price(sp.min, pr.basis), high: price(sp.max, pr.basis) })">
                    <polyline [attr.points]="sp.points" />
                    <circle [attr.cx]="sp.lastX" [attr.cy]="sp.lastY" r="2.2" />
                  </svg>
                }
                @if (pr.usual) { <p class="usual">{{ pr.usual.low !== pr.usual.high ? t('Usually {low} to {high}', { low: price(pr.usual.low, pr.basis), high: price(pr.usual.high, pr.basis) }) : t('Usually {price}', { price: price(pr.usual.low, pr.basis) }) }}</p> }
                @if (pr.stores.length > 1 || (pr.stores.length === 1 && pr.stores[0].times > 1)) {
                  <ul class="stores">
                    @for (st of pr.stores; track st.store; let first = $first) {
                      <li [class.best]="first && pr.stores.length > 1" [attr.data-cheapest]="t('cheapest')">
                        <span>{{ st.store }}</span>
                        <span>{{ price(st.low, pr.basis) }}{{ st.low !== st.high ? '–' + price(st.high, pr.basis) : '' }}</span>
                        <small>{{ st.times === 1 ? t('1 time') : t('{n} times', { n: st.times }) }}</small>
                      </li>
                    }
                  </ul>
                }
              </div>
            }
            <div class="form-foot">
              @if (!tryout) { <button type="button" class="btn-primary" (click)="edit()">{{ t('Edit') }}</button> }
              <button type="button" [class]="tryout ? 'btn-primary' : 'btn-ghost'" (click)="close()">{{ t('Close') }}</button>
            </div>
          } @else {
            <form (submit)="$event.preventDefault(); save()">
              <div class="grid">
                <label class="f wide">{{ t('Name') }}
                  <input #first [(ngModel)]="name" name="name" maxlength="80" autocomplete="off" required />
                </label>
                <label class="f">{{ t('Cantonese') }}
                  <input [(ngModel)]="yue" name="yue" maxlength="80" autocomplete="off" lang="zh-Hant" placeholder="牛奶" />
                </label>
                <label class="f">{{ t('Mandarin') }}
                  <input [(ngModel)]="zh" name="zh" maxlength="80" autocomplete="off" lang="zh-Hans" placeholder="牛奶" />
                </label>
                <label class="f">{{ t('Vietnamese') }}
                  <input [(ngModel)]="vi" name="vi" maxlength="80" autocomplete="off" lang="vi" placeholder="Sữa" />
                </label>
                <label class="f">{{ t('Kind') }}
                  <select [(ngModel)]="category" name="category">
                    <option [ngValue]="null">{{ t('Not set') }}</option>
                    @for (c of categories; track c) { <option [ngValue]="c">{{ t(categoryName[c]) }}</option> }
                  </select>
                </label>
                <label class="f wide">{{ t('Fresh food: keeps about') }}
                  <span class="days"><input [(ngModel)]="keeps" name="keeps" inputmode="numeric" placeholder="—" autocomplete="off" /> {{ t('days once bought') }}</span>
                </label>
              </div>
              <p class="note">{{ t('Leave the days empty for things that keep, such as rice or soap. Each name finds it when said or written in Chat, by voice, or on the list.') }}</p>

              <h3>{{ t('Same as another item?') }}</h3>
              <div class="merge">
                <input [(ngModel)]="mergeName" name="merge" list="all-items" [placeholder]="t('Choose an item')" autocomplete="off" [attr.aria-label]="t('The same as')" />
                <datalist id="all-items">@for (o of others(); track o.id) { <option [value]="o.name"></option> }</datalist>
                <button type="button" class="btn-ghost" (click)="askMerge()" [disabled]="!mergeName.trim()">{{ t('Make one') }}</button>
              </div>
              @if (mergeInto(); as into) {
                <div class="confirm" role="alert">
                  {{ t('Everything bought as {name} becomes {into}, and its names find {into}.', { name: s.product.name, into: into.name }) }}
                  <div>
                    <button type="button" class="btn-primary" (click)="merge(into.id)" [disabled]="busy()">{{ t('Make one') }}</button>
                    <button type="button" class="btn-ghost" (click)="mergeInto.set(null)">{{ t('Keep both') }}</button>
                  </div>
                </div>
              }

              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
              <div class="form-foot">
                <button type="submit" class="btn-primary" [disabled]="busy()">{{ busy() ? t('Saving…') : t('Save') }}</button>
                <button type="button" class="btn-ghost" (click)="editing.set(false)">{{ t('Cancel') }}</button>
              </div>
            </form>
          }
        } @else if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        } @else {
          <p class="loading">{{ t('Loading…') }}</p>
        }
      </div>
    </div>
  `,
})
export class ItemSheetComponent {
  private http = inject(HttpClient);
  /** The shopping try-out: the sheet is read-only (no other languages or merging there). */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;

  readonly productId = input.required<number>();
  readonly closed = output<void>();
  /** Saved or made one with another: what's shown elsewhere may have changed. */
  readonly changed = output<void>();

  readonly categories = Object.keys(CATEGORY_NAME) as Category[];
  readonly categoryName = CATEGORY_NAME;
  readonly t = t;

  readonly sheet = signal<Sheet | null>(null);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly all = signal<{ id: number; name: string }[]>([]);
  readonly mergeInto = signal<{ id: number; name: string } | null>(null);

  readonly others = computed(() => this.all().filter((o) => o.id !== this.sheet()?.product.id));
  /** Its Cantonese, Mandarin and Vietnamese names, each once. */
  readonly otherNames = computed(() => {
    const p = this.sheet()?.product;
    if (!p) return '';
    return [...new Set([p.yue, p.zh, p.vi].filter((n): n is string => !!n && n !== p.name))].join(' · ');
  });

  name = ''; yue = ''; zh = ''; vi = ''; keeps = ''; mergeName = '';
  category: Category | null = null;

  readonly card = viewChild<ElementRef<HTMLElement>>('card');
  readonly first = viewChild<ElementRef<HTMLInputElement>>('first');

  constructor() {
    afterNextRender(() => {
      this.card()?.nativeElement.focus();
      this.load();
    });
  }

  @HostListener('document:keydown.escape') onEscape(): void { this.close(); }

  close(): void { this.closed.emit(); }

  private load(): void {
    this.http.get<Sheet>(`/api/shopping/products/${this.productId()}`).subscribe({
      next: (s) => this.sheet.set(s),
      error: (e) => this.error.set(e?.error?.error ?? t('This item couldn’t be loaded.')),
    });
  }

  readonly dayName = dayName;

  /** "$3.29", or "$1.29/lb" for something weighed. */
  price(cents: number, basis: 'lb' | 'item'): string { return basis === 'lb' ? t('{price}/lb', { price: money(cents) }) : money(cents); }

  /** The last year's prices as a line, when there are a few. */
  spark(p: Prices): { points: string; min: number; max: number; lastX: number; lastY: number } | null {
    const v = p.recent.map((r) => r.value);
    if (v.length < 3) return null;
    const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
    const xy = v.map((n, i) => [(i / (v.length - 1)) * 120, 27 - ((n - min) / span) * 24] as const);
    const [lx, ly] = xy[xy.length - 1];
    return { points: xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '), min, max, lastX: lx, lastY: ly };
  }

  readonly everyText = everyText;
  readonly daysAgoText = daysAgoText;

  setRemind(on: boolean): void {
    this.busy.set(true);
    this.http.post(`/api/shopping/products/${this.sheet()!.product.id}/remind`, { remind: on ? 'yes' : 'never' }).subscribe({
      next: () => { this.busy.set(false); this.sheet.update((s) => s && { ...s, product: { ...s.product, remind: on ? 'yes' : 'never' } }); this.changed.emit(); },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? t('It couldn’t be changed. Try again.')); },
    });
  }

  bought(s: Sheet): string {
    const h = s.history;
    if (!h.trips || !h.lastDay) return t('Not yet|bought');
    const day = dayName(h.lastDay);
    if (h.trips === 1) return h.lastStore ? t('Once, last on {day} at {store}', { day, store: h.lastStore }) : t('Once, last on {day}', { day });
    return h.lastStore ? t('{n} times, last on {day} at {store}', { n: h.trips, day, store: h.lastStore }) : t('{n} times, last on {day}', { n: h.trips, day });
  }

  edit(): void {
    const p = this.sheet()!.product;
    this.name = p.name; this.yue = p.yue ?? ''; this.zh = p.zh ?? ''; this.vi = p.vi ?? '';
    this.category = p.category; this.keeps = p.keepsDays ? String(p.keepsDays) : '';
    this.mergeName = ''; this.mergeInto.set(null); this.error.set(null);
    this.editing.set(true);
    if (!this.all().length) this.http.get<{ products: { id: number; name: string }[] }>('/api/shopping/products').subscribe({ next: (r) => this.all.set(r.products) });
    setTimeout(() => this.first()?.nativeElement.focus(), 0);
  }

  save(): void {
    const keeps = this.keeps.trim();
    if (!this.name.trim()) { this.error.set(t('Give it a name.')); return; }
    if (keeps && !/^\d{1,3}$/.test(keeps)) { this.error.set(t('Keeps is a number of days, such as 5.')); return; }
    this.busy.set(true);
    this.error.set(null);
    this.http.patch<Sheet>(`/api/shopping/products/${this.sheet()!.product.id}`, {
      name: this.name.trim(), yue: this.yue.trim() || null, zh: this.zh.trim() || null, vi: this.vi.trim() || null,
      category: this.category, keepsDays: keeps ? Number(keeps) : null,
    }).subscribe({
      next: (s) => { this.busy.set(false); this.sheet.set(s); this.editing.set(false); this.changed.emit(); },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? t('It couldn’t be saved. Try again.')); },
    });
  }

  askMerge(): void {
    const want = this.mergeName.trim().toLowerCase();
    const into = this.others().find((o) => o.name.toLowerCase() === want);
    if (!into) { this.error.set(t('Choose an item from the list.')); return; }
    this.error.set(null);
    this.mergeInto.set(into);
  }

  merge(into: number): void {
    this.busy.set(true);
    this.http.post<Sheet>(`/api/shopping/products/${this.sheet()!.product.id}/merge`, { into }).subscribe({
      next: (s) => { this.busy.set(false); this.changed.emit(); this.sheet.set(s); this.editing.set(false); this.mergeInto.set(null); },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? t('They couldn’t be made one. Try again.')); },
    });
  }
}
