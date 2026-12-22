import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SocketService } from '../../core/socket/socket.service';
import { freezerAgeText, type FreezerItem } from './shopping-logic';
import { t } from '../../shared/ui-lang';

/**
 * What's in the freezer (the backend's family/use-soon.ts freezer()), a line a product, the longest in first:
 * "Pork belly ×2 · frozen 6 days ago". Take out moves the one in there longest back to Use soon for a couple of days; Used
 * takes it off. Three months in, it says to use it next. On the Shopping page and in the Dashboard's Kitchen card.
 */
@Component({
  selector: 'app-freezer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.embedded]': 'embedded()' },
  styles: [`
    :host { display: block; }
    :host(.embedded) .box { margin: 0; padding: 0 0 0.2rem; border: none; background: none; }
    .box { margin: 0.9rem 0 0; padding: 0.75rem 0.9rem 0.45rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent); }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.25rem; font-weight: 600; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; padding: 0.45rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: none; }
    .what { flex: 1 1 10rem; min-width: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .count { font-weight: 600; color: var(--text-muted); }
    .when { display: block; font-size: 0.8rem; color: var(--text-muted); }
    .when.long { color: #f59e0b; }
    .acts { display: flex; gap: 0.35rem; }
    .acts button { font-size: 0.82rem; padding: 0.4rem 0.7rem; min-height: 36px; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text); }
    .hint { font-size: 0.84rem; color: var(--text-muted); margin: 0.2rem 0 0.3rem; }
    .undo { font-size: 0.85rem; color: var(--text-muted); padding: 0.4rem 0 0.2rem; display: flex; gap: 0.6rem; align-items: center; }
    .undo button { background: none; border: none; color: var(--accent); padding: 0.2rem; font-size: 0.85rem; }
  `],
  template: `
    @if (items().length || undone() || !embedded()) {
      <section class="box" [attr.aria-labelledby]="embedded() ? null : 'freezer-title'">
        @if (!embedded()) { <h2 id="freezer-title">{{ t('In the freezer') }}</h2> }
        @if (items().length) {
          <ul>
            @for (f of items(); track f.productId) {
              <li>
                <div class="what">
                  <span class="name">{{ f.name }}</span>@if (f.count > 1) { <span class="count"> ×{{ f.count }}</span> }
                  <span class="when" [class.long]="f.long">{{ age(f.days) }}{{ f.long ? ' · ' + t('use it next') : '' }}</span>
                </div>
                <div class="acts">
                  <button type="button" (click)="mark(f, 'thawed')" [attr.aria-label]="t('Take {name} out of the freezer', { name: f.name })">{{ t('Take out') }}</button>
                  <button type="button" (click)="mark(f, 'used')" [attr.aria-label]="t('Used {name}', { name: f.name })">{{ t('Used') }}</button>
                </div>
              </li>
            }
          </ul>
        } @else if (!undone()) {
          <p class="hint">{{ t('Nothing is marked as in the freezer. Tap Freezer on Use soon, or tell HomeHub “the pork belly is in the freezer”.') }}</p>
        }
        @if (undone(); as u) {
          <div class="undo" role="status">{{ u.done === 'used' ? t('{name}: used.', { name: u.name }) : t('{name}: taken out, use it in 2 days.', { name: u.name }) }} <button type="button" (click)="undo()">{{ t('Undo') }}</button></div>
        }
      </section>
    }
  `,
})
export class FreezerComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);

  /** Inside the Dashboard's Kitchen card: no frame or heading of its own, and nothing when it's empty. */
  readonly embedded = input(false);
  readonly items = signal<FreezerItem[]>([]);
  readonly undone = signal<{ id: number; name: string; done: 'used' | 'thawed' } | null>(null);
  readonly t = t;
  readonly age = freezerAgeText;

  private offs: (() => void)[] = [];
  private undoTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.load();
    this.offs.push(this.socket.onShopping(() => this.load()), this.socket.onReconnect(() => this.load()));
  }

  ngOnDestroy(): void {
    this.offs.forEach((off) => off());
    clearTimeout(this.undoTimer);
  }

  private load(): void {
    this.http.get<{ freezer: FreezerItem[] }>('/api/shopping/freezer').subscribe({ next: (r) => this.items.set(r.freezer), error: () => undefined });
  }

  /** The one in there longest. */
  mark(f: FreezerItem, done: 'used' | 'thawed'): void {
    const id = f.ids[0];
    this.undone.set({ id, name: f.name, done });
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => this.undone.set(null), 8000);
    this.http.post<{ freezer: FreezerItem[] }>(`/api/shopping/fresh/${id}`, { done }).subscribe({ next: (r) => this.items.set(r.freezer), error: () => this.load() });
  }

  /** Back in the freezer, from the day it first went in. */
  undo(): void {
    const u = this.undone();
    if (!u) return;
    this.undone.set(null);
    clearTimeout(this.undoTimer);
    this.http.post<{ freezer: FreezerItem[] }>(`/api/shopping/fresh/${u.id}`, { done: 'frozen' }).subscribe({ next: (r) => this.items.set(r.freezer), error: () => this.load() });
  }
}
