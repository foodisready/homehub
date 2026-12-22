import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { SocketService } from '../../core/socket/socket.service';
import { boughtText, groupFresh, leftText, type FreshGroup, type FreshItem } from './shopping-logic';
import { t } from '../../shared/ui-lang';

type Done = 'used' | 'wasted' | 'frozen';

/**
 * Use soon: fresh food bought on a trip, due within two days, the same thing bought together in one row ("Pork
 * belly ×3"), with Used, Freezer and Thrown out. Freezer puts it in the freezer from the day it was bought, past
 * its best or not, and "All the meat is in the freezer" does it for every meat row at once. What's taken out of
 * the freezer comes back here for a couple of days. On the Shopping page and the Dashboard; shows only when
 * something is due. A change on any phone shows on every one.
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
    .count { font-weight: 600; color: var(--text-muted); }
    .all { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; flex-wrap: wrap; padding: 0.15rem 0 0.5rem; font-size: 0.84rem; color: var(--text-muted); }
    .all button { min-height: 40px; padding: 0.35rem 0.85rem; border-radius: 999px; border: 1px solid var(--accent); background: transparent; color: var(--accent); font-weight: 600; font-size: 0.84rem; }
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
            <h2 id="use-title">{{ t('Use soon') }}</h2>
            @if (link()) { <a routerLink="/shopping">{{ t('Shopping') }}</a> }
          </div>
        }
        @if (meat().length > 1) {
          <div class="all">
            <span>{{ t('Did the meat go in the freezer when you got home?') }}</span>
            <button type="button" (click)="freezeMeat()">{{ t('All the meat is in the freezer') }}</button>
          </div>
        }
        <ul>
          @for (g of groups(); track g.key) {
            <li>
              <div class="what">
                <span class="name">{{ g.name }}</span>@if (g.count > 1) { <span class="count"> ×{{ g.count }}</span> }
                <span class="when" [class.due]="g.daysLeft <= 0">{{ g.thawed ? t('out of the freezer') : boughtText(g.day) }} · {{ leftText(g.daysLeft) }}</span>
                @if (g.freezable && !g.thawed && g.daysLeft <= 1 && g.daysLeft >= 0) { <span class="freeze">{{ t('Freeze it today and it keeps for months.') }}</span> }
              </div>
              <div class="acts">
                <button type="button" class="used" (click)="mark(g, 'used')" [attr.aria-label]="t('Used {name}', { name: g.name })">{{ t('Used') }}</button>
                @if (!g.thawed) { <button type="button" (click)="mark(g, 'frozen')" [attr.aria-label]="t('{name} is in the freezer', { name: g.name + (g.count > 1 ? ' ×' + g.count : '') })">{{ t('Freezer') }}</button> }
                <button type="button" (click)="mark(g, 'wasted')" [attr.aria-label]="t('Threw out {name}', { name: g.name })">{{ t('Thrown out') }}</button>
              </div>
            </li>
          }
        </ul>
        @if (undone(); as u) {
          <div class="undo" role="status">{{ u.done === 'used' ? t('{name}: used.', { name: u.name }) : u.done === 'frozen' ? t('{name}: in the freezer.', { name: u.name }) : t('{name}: thrown out.', { name: u.name }) }} <button type="button" (click)="undo()">{{ t('Undo') }}</button></div>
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
  readonly groups = computed(() => groupFresh(this.items()));
  /** Meat rows not yet frozen, for "All the meat is in the freezer". */
  readonly meat = computed(() => this.groups().filter((g) => g.freezable && !g.thawed));
  /** What Undo puts back: each id to fresh (null), or to taken out of the freezer ('thawed'). */
  readonly undone = signal<{ name: string; done: Done; back: { id: number; to: 'thawed' | null }[] } | null>(null);
  readonly boughtText = (day: string) => boughtText(day);
  readonly leftText = leftText;
  readonly t = t;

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

  /** Used and Thrown out are for one of a row; Freezer is for the whole row, bought and put away together. */
  mark(g: FreshGroup, done: Done): void {
    const ids = done === 'frozen' ? g.ids : [g.ids[0]];
    const to = g.thawed ? 'thawed' as const : null;
    this.items.update((list) => list.filter((x) => !ids.includes(x.id)));
    this.remember(g.count > 1 && done === 'frozen' ? `${g.name} ×${g.count}` : g.name, done, ids.map((id) => ({ id, to })));
    const req = done === 'frozen'
      ? this.http.post<{ items: FreshItem[] }>('/api/shopping/fresh/freeze', { ids })
      : this.http.post<{ items: FreshItem[] }>(`/api/shopping/fresh/${ids[0]}`, { done });
    req.subscribe({ next: (r) => this.items.set(r.items), error: () => this.load() });
  }

  freezeMeat(): void {
    const rows = this.meat();
    const ids = rows.flatMap((g) => g.ids);
    this.items.update((list) => list.filter((x) => !ids.includes(x.id)));
    this.remember(t('All the meat'), 'frozen', ids.map((id) => ({ id, to: null })));
    this.http.post<{ items: FreshItem[] }>('/api/shopping/fresh/freeze', { ids }).subscribe({ next: (r) => this.items.set(r.items), error: () => this.load() });
  }

  private remember(name: string, done: Done, back: { id: number; to: 'thawed' | null }[]): void {
    this.undone.set({ name, done, back });
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => this.undone.set(null), 8000);
  }

  undo(): void {
    const u = this.undone();
    if (!u) return;
    this.undone.set(null);
    clearTimeout(this.undoTimer);
    let left = u.back.length;
    for (const b of u.back) {
      this.http.post<{ items: FreshItem[] }>(`/api/shopping/fresh/${b.id}`, { done: b.to }).subscribe({
        next: (r) => { if (--left === 0) this.items.set(r.items); },
        error: () => this.load(),
      });
    }
  }
}
