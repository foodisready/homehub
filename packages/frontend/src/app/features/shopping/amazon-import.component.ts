import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { CloseXComponent } from '../../shared/close-x.component';
import { t } from '../../shared/ui-lang';
import { money, monthName } from './shopping-logic';
import { SHOPPING_TRYOUT } from './shopping-store';
import { readOrderFile, withGroceries, type ImportOrder, type ReadOrders } from './amazon-orders';

/** Sent in parts this size (the endpoint takes up to 500). */
const PART = 400;

/**
 * Import Amazon orders, from Spending (docs/ONLINE_PURCHASES_PLAN.md, 2026-12-24): how to get Amazon's order history,
 * picking the file, and what it holds before anything is saved: the orders, the months they're in, and the food and
 * drink that will count as groceries, each of which can be unticked. Save sends them; orders already here are left out.
 */
@Component({
  selector: 'app-amazon-import',
  standalone: true,
  imports: [CloseXComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 480px; }
    .lead { color: var(--text-muted); font-size: 0.88rem; line-height: 1.5; margin: 0.2rem 0 0.9rem; }
    ol { margin: 0 0 1rem; padding-left: 1.2rem; font-size: 0.9rem; line-height: 1.55; }
    .sum { display: grid; grid-template-columns: 1fr auto; gap: 0.35rem 1rem; font-size: 0.92rem; margin: 0 0 0.9rem; }
    .sum b { font-variant-numeric: tabular-nums; text-align: right; }
    details { border-top: 1px solid var(--border); padding: 0.55rem 0; font-size: 0.88rem; }
    summary { cursor: pointer; font-weight: 600; min-height: 36px; display: flex; align-items: center; }
    label { display: flex; gap: 0.6rem; align-items: center; padding: 0.3rem 0; }
    label input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); flex: none; }
    label span { flex: 1; }
    .months { list-style: none; margin: 0.3rem 0 0; padding: 0; }
    .months li { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.2rem 0; color: var(--text-muted); }
    .fine { font-size: 0.8rem; color: var(--text-muted); margin: 0.6rem 0 0; line-height: 1.45; }
    .err { color: var(--red); font-size: 0.88rem; margin: 0 0 0.8rem; }
  `],
  template: `
    <div class="popup-overlay" (click)="close()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="amazon-title" (click)="$event.stopPropagation()">
        <app-close-x (closed)="close()" />
        <div class="form-head"><h2 id="amazon-title">📦 {{ t('Import Amazon orders') }}</h2></div>
        @if (read(); as r) {
          <p class="lead">{{ r.count === 1 ? t('1 order, {from} to {to}.', { from: monthName(r.from.slice(0, 7)), to: monthName(r.to.slice(0, 7)) }) : t('{n} orders, {from} to {to}.', { n: r.count, from: monthName(r.from.slice(0, 7)), to: monthName(r.to.slice(0, 7)) }) }}</p>
          <div class="sum">
            <span>{{ t('Online orders, at Amazon') }}</span><b>{{ money(totals().online) }}</b>
            <span>{{ t('Food and drink, counted as groceries') }}</span><b>{{ money(totals().groceries) }}</b>
          </div>
          @if (food().length) {
            <details>
              <summary>{{ food().length === 1 ? t('1 thing counted as groceries') : t('{n} things counted as groceries', { n: food().length }) }}</summary>
              <p class="fine">{{ t('Untick anything that isn’t food or drink: it counts as an online order instead.') }}</p>
              @for (f of food(); track f.key) {
                <label><input type="checkbox" [checked]="!notFood().has(f.key)" (change)="toggle(f.key)" /><span>{{ f.name }}</span>{{ money(f.cents) }}</label>
              }
            </details>
          }
          <details>
            <summary>{{ t('By month') }}</summary>
            <ul class="months">
              @for (m of months(); track m.month) { <li><span>{{ monthName(m.month) }}</span><span>{{ money(m.cents) }}</span></li> }
            </ul>
          </details>
          <p class="fine">{{ t('Orders already here are left out, so the same file can be brought in again.') }}
            @if (r.cancelled) { {{ r.cancelled === 1 ? t('1 cancelled order left out.') : t('{n} cancelled orders left out.', { n: r.cancelled }) }} }</p>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="form-foot">
            <button class="btn-primary" type="button" [disabled]="saving()" (click)="save()">{{ saving() ? t('Bringing it in…') : t('Save') }}</button>
            <button class="btn-ghost" type="button" (click)="close()">{{ t('Cancel') }}</button>
          </div>
        } @else {
          <p class="lead">{{ t('See what you bought on Amazon beside groceries and eating out. Food and drink count as groceries; the rest as Amazon orders.') }}</p>
          <ol>
            <li>{{ t('On Amazon, open Account → Request your data, and ask for Your Orders.') }}</li>
            <li>{{ t('Amazon emails a link within a few days. Download the file.') }}</li>
            <li>{{ t('Pick it here: the zip, or the Retail.OrderHistory file inside.') }}</li>
          </ol>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="form-foot">
            <button class="btn-primary" type="button" [disabled]="reading()" (click)="box.click()">{{ reading() ? t('Reading…') : t('Pick the file') }}</button>
            <button class="btn-ghost" type="button" (click)="close()">{{ t('Cancel') }}</button>
          </div>
          <input #box type="file" accept=".zip,.csv,application/zip,text/csv" hidden (change)="pick($event)" />
          <p class="fine">{{ tryout ? t('The file is read in this browser and kept here; it isn’t sent anywhere.') : t('The file is read on this phone and kept in HomeHub at home; it isn’t sent anywhere else.') }}</p>
        }
      </div>
    </div>
  `,
})
export class AmazonImportComponent {
  private http = inject(HttpClient);
  /** Closed: what was brought in, said on the page, or null when nothing was. */
  readonly done = output<string | null>();
  /** In HomeHub Shopping (the try-out), with no HomeHub: kept in the browser. */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;

  readonly t = t;
  readonly money = money;
  readonly monthName = monthName;
  readonly read = signal<ReadOrders | null>(null);
  readonly reading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  /** Lines unticked as not food: `${orderRef}|${name}`. */
  readonly notFood = signal<ReadonlySet<string>>(new Set());

  /** The orders as they'd be saved, with what was unticked moved to the online order. */
  readonly orders = computed<ImportOrder[]>(() => { const r = this.read(); return r ? withGroceries(r.orders, this.notFood()) : []; });
  readonly totals = computed(() => {
    const sum = (k: ImportOrder['kind']) => this.orders().filter((o) => o.kind === k).reduce((s, o) => s + o.totalCents, 0);
    return { online: sum('online'), groceries: sum('groceries') };
  });
  /** Each line read as food, the newest first, whether ticked or not. */
  readonly food = computed(() => (this.read()?.orders ?? []).filter((o) => o.kind === 'groceries').flatMap((o) =>
    o.items.map((i) => ({ key: `${o.orderRef}|${i.name}`, name: i.name, cents: i.priceCents, day: o.day }))).sort((a, b) => b.day.localeCompare(a.day)));
  readonly months = computed(() => {
    const m = new Map<string, number>();
    for (const o of this.orders()) m.set(o.day.slice(0, 7), (m.get(o.day.slice(0, 7)) ?? 0) + o.totalCents);
    return [...m].sort((a, b) => b[0].localeCompare(a[0])).map(([month, cents]) => ({ month, cents }));
  });

  async pick(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set('');
    this.reading.set(true);
    const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await readOrderFile(file, today);
    this.reading.set(false);
    if (typeof r === 'string') {
      this.error.set(r === 'no-orders' ? t('That file has no orders to bring in.')
        : r === 'unreadable' ? t('That file couldn’t be read. Pick the zip Amazon sent, or the Retail.OrderHistory file inside it.')
        : t('That isn’t Amazon’s order history. Pick the zip Amazon sent, or the Retail.OrderHistory file inside it.'));
      return;
    }
    this.notFood.set(new Set());
    this.read.set(r);
  }

  toggle(key: string): void {
    const s = new Set(this.notFood());
    if (s.has(key)) s.delete(key); else s.add(key);
    this.notFood.set(s);
  }

  async save(): Promise<void> {
    const all = this.orders();
    this.saving.set(true);
    this.error.set('');
    let added = 0, already = 0;
    try {
      for (let i = 0; i < all.length; i += PART) {
        const r = await firstValueFrom(this.http.post<{ added: number; already: number }>('/api/shopping/orders/import', { orders: all.slice(i, i + PART) }));
        added += r.added; already += r.already;
      }
      // An order can be two parts (its groceries and the rest), so it's said without a count.
      this.done.emit(added ? t('Amazon orders brought in.') + (already ? ' ' + t('Those already here were left out.') : '') : t('Those Amazon orders were already here.'));
    } catch (err) {
      this.error.set((err as { error?: { error?: string } })?.error?.error ?? t('Some of it couldn’t be brought in. Try again: what was saved isn’t added twice.'));
      this.saving.set(false);
    }
  }

  close(): void { if (!this.saving()) this.done.emit(null); }
}
