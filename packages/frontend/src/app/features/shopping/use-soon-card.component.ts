import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { SocketService } from '../../core/socket/socket.service';
import { boughtText, leftText } from './shopping-logic';

/** Fresh food to eat first (the backend's family/use-soon.ts). */
interface FreshItem { id: number; productId: number; name: string; day: string; keepsDays: number; daysLeft: number; freezable?: boolean }

/**
 * Use soon: fresh food bought on a trip, due within two days, with Used and Thrown out. On the Shopping page and
 * the Dashboard; shows only when something is due. A change on any phone shows on every one.
 */
@Component({
  selector: 'app-use-soon-card',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.embedded]': 'embedded()' },
  styles: [`
    :host { display: block; }
    :host(.embedded) .use { margin: 0; padding: 0 0 0.2rem; border: none; background: none; }
    .use { margin: 0.9rem 0 0; padding: 0.75rem 0.9rem 0.45rem; border-radius: var(--radius); border: 1px solid var(--border); border-left: 3px solid #f59e0b; background: var(--bg-card, transparent); }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.25rem; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .head a { font-size: 0.8rem; color: var(--accent); }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; padding: 0.45rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: none; }
    .what { flex: 1 1 10rem; min-width: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .name::first-letter { text-transform: uppercase; }
    .when { display: block; font-size: 0.8rem; color: var(--text-muted); }
    .when.due { color: #f59e0b; }
    .freeze { display: block; font-size: 0.78rem; color: var(--accent); }
    .acts { display: flex; gap: 0.35rem; }
    .acts button { font-size: 0.82rem; padding: 0.4rem 0.7rem; min-height: 36px; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text); }
    .acts .used { border-color: var(--green); color: var(--green); }
    .undo { font-size: 0.85rem; color: var(--text-muted); padding: 0.4rem 0 0.2rem; display: flex; gap: 0.6rem; align-items: center; }
    .undo button { background: none; border: none; color: var(--accent); padding: 0.2rem; font-size: 0.85rem; }
  `],
  template: `
    @if (items().length || undone()) {
      <section class="use" [attr.aria-labelledby]="embedded() ? null : 'use-title'">
        @if (!embedded()) {
          <div class="head">
            <h2 id="use-title">Use soon</h2>
            @if (link()) { <a routerLink="/shopping">Shopping</a> }
          </div>
        }
        <ul>
          @for (f of items(); track f.id) {
            <li>
              <div class="what">
                <span class="name">{{ f.name }}</span>
                <span class="when" [class.due]="f.daysLeft <= 0">{{ boughtText(f.day) }} · {{ leftText(f.daysLeft) }}</span>
                @if (f.freezable && f.daysLeft <= 1 && f.daysLeft >= 0) { <span class="freeze">Freeze it today and it keeps for months.</span> }
              </div>
              <div class="acts">
                <button type="button" class="used" (click)="mark(f, 'used')" [attr.aria-label]="'Used ' + f.name">Used</button>
                @if (f.freezable && f.daysLeft >= 0) { <button type="button" (click)="mark(f, 'frozen')" [attr.aria-label]="'Froze ' + f.name">Froze it</button> }
                <button type="button" (click)="mark(f, 'wasted')" [attr.aria-label]="'Threw out ' + f.name">Thrown out</button>
              </div>
            </li>
          }
        </ul>
        @if (undone(); as u) {
          <div class="undo" role="status">{{ u.name }}: {{ u.done === 'used' ? 'used' : u.done === 'frozen' ? 'frozen' : 'thrown out' }}. <button type="button" (click)="undo()">Undo</button></div>
        }
      </section>
    }
  `,
})
export class UseSoonCardComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);

  /** On the Dashboard: a link to the Shopping page. */
  readonly link = input(false);
  /** Inside the Dashboard's Kitchen card: no frame or heading of its own. */
  readonly embedded = input(false);
  readonly items = signal<FreshItem[]>([]);
  readonly undone = signal<{ id: number; name: string; done: 'used' | 'wasted' | 'frozen' } | null>(null);
  readonly boughtText = (day: string) => boughtText(day);
  readonly leftText = leftText;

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
    // Not shown when it can't be loaded: the card is a nudge, nothing depends on it.
    this.http.get<{ items: FreshItem[] }>('/api/shopping/use-soon').subscribe({ next: (r) => this.items.set(r.items), error: () => undefined });
  }

  mark(f: FreshItem, done: 'used' | 'wasted' | 'frozen'): void {
    this.items.update((list) => list.filter((x) => x.id !== f.id));
    this.undone.set({ id: f.id, name: f.name, done });
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => this.undone.set(null), 8000);
    this.http.post<{ items: FreshItem[] }>(`/api/shopping/fresh/${f.id}`, { done }).subscribe({ next: (r) => this.items.set(r.items), error: () => this.load() });
  }

  undo(): void {
    const u = this.undone();
    if (!u) return;
    this.undone.set(null);
    clearTimeout(this.undoTimer);
    this.http.post<{ items: FreshItem[] }>(`/api/shopping/fresh/${u.id}`, { done: null }).subscribe({ next: (r) => this.items.set(r.items), error: () => this.load() });
  }
}
