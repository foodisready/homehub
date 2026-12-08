import { ChangeDetectionStrategy, Component, ElementRef, HostListener, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { CATEGORY_NAME, dayName, type Category } from './shopping-logic';

interface Product {
  id: number; slug: string; name: string; yue: string | null; zh: string | null; vi: string | null;
  category: Category | null; keepsDays: number | null; remind: 'yes' | 'never'; fixed: boolean;
}
interface Sheet { product: Product; history: { trips: number; lastDay: string | null; lastStore: string | null } }

/**
 * An item the household buys, whatever each receipt calls it: its names in each language, its kind, how long it
 * keeps, and how often it's bought. Fixing it here sticks: receipts don't change it back. "Same as…" makes two
 * into one, when a receipt read one thing as two.
 */
@Component({
  selector: 'app-item-sheet',
  standalone: true,
  imports: [FormsModule],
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
    @media (max-width: 599px) { .grid { grid-template-columns: 1fr; } }
  `],
  template: `
    <div class="popup-overlay" (click)="close()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="item-title" tabindex="-1" #card (click)="$event.stopPropagation()">
        <div class="form-head">
          <div>
            <h2 id="item-title">{{ sheet()?.product?.name ?? 'Item' }}</h2>
            @if (otherNames()) { <p class="names">{{ otherNames() }}</p> }
          </div>
          <button type="button" class="close" (click)="close()" aria-label="Close">✕</button>
        </div>

        @if (sheet(); as s) {
          @if (!editing()) {
            <dl class="facts">
              <dt>Kind</dt><dd>{{ s.product.category ? categoryName[s.product.category] : 'Not known yet' }}</dd>
              <dt>Keeps</dt><dd>{{ s.product.keepsDays ? 'About ' + s.product.keepsDays + ' day' + (s.product.keepsDays === 1 ? '' : 's') + ' once bought' : 'It keeps' }}</dd>
              <dt>Bought</dt><dd>{{ bought(s) }}</dd>
            </dl>
            <div class="form-foot">
              <button type="button" class="btn-primary" (click)="edit()">Edit</button>
              <button type="button" class="btn-ghost" (click)="close()">Close</button>
            </div>
          } @else {
            <form (submit)="$event.preventDefault(); save()">
              <div class="grid">
                <label class="f wide">Name
                  <input #first [(ngModel)]="name" name="name" maxlength="80" autocomplete="off" required />
                </label>
                <label class="f">Cantonese
                  <input [(ngModel)]="yue" name="yue" maxlength="80" autocomplete="off" lang="zh-Hant" placeholder="牛奶" />
                </label>
                <label class="f">Mandarin
                  <input [(ngModel)]="zh" name="zh" maxlength="80" autocomplete="off" lang="zh-Hans" placeholder="牛奶" />
                </label>
                <label class="f">Vietnamese
                  <input [(ngModel)]="vi" name="vi" maxlength="80" autocomplete="off" lang="vi" placeholder="Sữa" />
                </label>
                <label class="f">Kind
                  <select [(ngModel)]="category" name="category">
                    <option [ngValue]="null">Not set</option>
                    @for (c of categories; track c) { <option [ngValue]="c">{{ categoryName[c] }}</option> }
                  </select>
                </label>
                <label class="f wide">Fresh food: keeps about
                  <span class="days"><input [(ngModel)]="keeps" name="keeps" inputmode="numeric" placeholder="—" autocomplete="off" /> days once bought</span>
                </label>
              </div>
              <p class="note">Leave the days empty for things that keep, such as rice or soap. Each name finds it when said or written in Chat, by voice, or on the list.</p>

              <h3>Same as another item?</h3>
              <div class="merge">
                <input [(ngModel)]="mergeName" name="merge" list="all-items" placeholder="Choose an item" autocomplete="off" aria-label="The same as" />
                <datalist id="all-items">@for (o of others(); track o.id) { <option [value]="o.name"></option> }</datalist>
                <button type="button" class="btn-ghost" (click)="askMerge()" [disabled]="!mergeName.trim()">Make one</button>
              </div>
              @if (mergeInto(); as into) {
                <div class="confirm" role="alert">
                  Everything bought as {{ s.product.name }} becomes {{ into.name }}, and its names find {{ into.name }}.
                  <div>
                    <button type="button" class="btn-primary" (click)="merge(into.id)" [disabled]="busy()">Make one</button>
                    <button type="button" class="btn-ghost" (click)="mergeInto.set(null)">Keep both</button>
                  </div>
                </div>
              }

              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
              <div class="form-foot">
                <button type="submit" class="btn-primary" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
                <button type="button" class="btn-ghost" (click)="editing.set(false)">Cancel</button>
              </div>
            </form>
          }
        } @else if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        } @else {
          <p class="loading">Loading…</p>
        }
      </div>
    </div>
  `,
})
export class ItemSheetComponent {
  private http = inject(HttpClient);

  readonly productId = input.required<number>();
  readonly closed = output<void>();
  /** Saved or made one with another: what's shown elsewhere may have changed. */
  readonly changed = output<void>();

  readonly categories = Object.keys(CATEGORY_NAME) as Category[];
  readonly categoryName = CATEGORY_NAME;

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
      error: (e) => this.error.set(e?.error?.error ?? 'This item couldn’t be loaded.'),
    });
  }

  bought(s: Sheet): string {
    const h = s.history;
    if (!h.trips || !h.lastDay) return 'Not yet';
    return `${h.trips === 1 ? 'Once' : `${h.trips} times`}, last on ${dayName(h.lastDay)}${h.lastStore ? ` at ${h.lastStore}` : ''}`;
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
    if (!this.name.trim()) { this.error.set('Give it a name.'); return; }
    if (keeps && !/^\d{1,3}$/.test(keeps)) { this.error.set('Keeps is a number of days, such as 5.'); return; }
    this.busy.set(true);
    this.error.set(null);
    this.http.patch<Sheet>(`/api/shopping/products/${this.sheet()!.product.id}`, {
      name: this.name.trim(), yue: this.yue.trim() || null, zh: this.zh.trim() || null, vi: this.vi.trim() || null,
      category: this.category, keepsDays: keeps ? Number(keeps) : null,
    }).subscribe({
      next: (s) => { this.busy.set(false); this.sheet.set(s); this.editing.set(false); this.changed.emit(); },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? 'It couldn’t be saved. Try again.'); },
    });
  }

  askMerge(): void {
    const want = this.mergeName.trim().toLowerCase();
    const into = this.others().find((o) => o.name.toLowerCase() === want);
    if (!into) { this.error.set('Choose an item from the list.'); return; }
    this.error.set(null);
    this.mergeInto.set(into);
  }

  merge(into: number): void {
    this.busy.set(true);
    this.http.post<Sheet>(`/api/shopping/products/${this.sheet()!.product.id}/merge`, { into }).subscribe({
      next: (s) => { this.busy.set(false); this.changed.emit(); this.sheet.set(s); this.editing.set(false); this.mergeInto.set(null); },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? 'They couldn’t be made one. Try again.'); },
    });
  }
}
