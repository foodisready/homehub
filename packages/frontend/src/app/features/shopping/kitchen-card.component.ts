import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { SocketService } from '../../core/socket/socket.service';
import { DinnerIdeasComponent } from './dinner-ideas.component';
import { RunningLowComponent, type DueItem } from './running-low.component';
import { UseSoonCardComponent } from './use-soon-card.component';
import { FreezerComponent } from './freezer.component';
import { dinnerText, freezerText, runningLowText, useSoonText } from './shopping-logic';

type Part = 'use' | 'freezer' | 'low' | 'dinner';

/**
 * The Dashboard's Kitchen card: Use soon, Running low and Tonight's dinner, one line each, only the parts that have
 * something, and gone when none do. A line opens to the full list under it (the Shopping page's own pieces, without
 * their frames); Running low adds all with one tap. Running low here is only what's at or past its usual gap
 * (family/restock.ts runningOut). Not on the wall display.
 */
@Component({
  selector: 'app-kitchen-card',
  standalone: true,
  imports: [RouterLink, UseSoonCardComponent, FreezerComponent, RunningLowComponent, DinnerIdeasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .kitchen { margin: 0.9rem 0 0; padding: 0.6rem 0.9rem 0.35rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent); }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.15rem; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .head a { font-size: 0.8rem; color: var(--accent); }
    .part { border-top: 1px solid var(--border); }
    .head + .part { border-top: none; }
    .row { display: flex; align-items: center; gap: 0.4rem; min-height: 2.75rem; }
    .toggle { flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 0.6rem; padding: 0.45rem 0; border: none; background: none; color: var(--text); font: inherit; text-align: left; }
    .label { flex: 0 0 6.2rem; font-size: 0.82rem; color: var(--text-muted); }
    .sum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sum.due { color: #f59e0b; }
    .sum.done { color: var(--green); }
    .chev { color: var(--text-muted); transition: transform 0.15s; }
    .open .chev { transform: rotate(90deg); }
    .add { font-size: 0.82rem; padding: 0.35rem 0.75rem; min-height: 36px; border-radius: 6px; border: 1px solid var(--accent); background: transparent; color: var(--accent); white-space: nowrap; }
    .more { padding: 0 0 0.3rem; }
  `],
  template: `
    @if (useSoon().length || freezer().length || low().length || lowAdded() || dinner().length || open()) {
      <section class="kitchen" aria-labelledby="kitchen-title">
        <div class="head">
          <h2 id="kitchen-title">Kitchen</h2>
          <a routerLink="/shopping" [queryParams]="{ tab: 'kitchen' }">Shopping ›</a>
        </div>
        @if (useSoon().length || open() === 'use') {
          <div class="part" [class.open]="open() === 'use'">
            <div class="row">
              <button type="button" class="toggle" (click)="toggle('use')" [attr.aria-expanded]="open() === 'use'" aria-controls="kitchen-use">
                <span class="label">Use soon</span>
                <span class="sum" [class.due]="dueToday()">{{ useText() || 'Nothing else to use up.' }}</span>
                <span class="chev" aria-hidden="true">›</span>
              </button>
            </div>
            @if (open() === 'use') { <app-use-soon-card id="kitchen-use" class="more" [embedded]="true" /> }
          </div>
        }
        @if (freezer().length || open() === 'freezer') {
          <div class="part" [class.open]="open() === 'freezer'">
            <div class="row">
              <button type="button" class="toggle" (click)="toggle('freezer')" [attr.aria-expanded]="open() === 'freezer'" aria-controls="kitchen-freezer">
                <span class="label">Freezer</span>
                <span class="sum">{{ freezerSum() || 'Nothing else in the freezer.' }}</span>
                <span class="chev" aria-hidden="true">›</span>
              </button>
            </div>
            @if (open() === 'freezer') { <app-freezer id="kitchen-freezer" class="more" [embedded]="true" /> }
          </div>
        }
        @if (low().length || lowAdded() || open() === 'low') {
          <div class="part" [class.open]="open() === 'low'">
            <div class="row">
              <button type="button" class="toggle" (click)="toggle('low')" [attr.aria-expanded]="open() === 'low'" aria-controls="kitchen-low">
                <span class="label">Running low</span>
                @if (lowAdded()) { <span class="sum done" role="status">Added to the list.</span> }
                @else { <span class="sum">{{ lowText() || 'Nothing else is running low.' }}</span> }
                <span class="chev" aria-hidden="true">›</span>
              </button>
              @if (low().length && !lowAdded()) {
                <button type="button" class="add" (click)="addAll()" [attr.aria-label]="'Add to the list: ' + lowAll()">Add</button>
              }
            </div>
            @if (open() === 'low' && low().length) {
              <app-running-low id="kitchen-low" class="more" [embedded]="true" [due]="low()"
                (add)="post('/api/shopping/items', { names: [$event], low: true })" (open)="router.navigate(['/shopping'])"
                (notYet)="post('/api/shopping/products/' + $event + '/snooze', {})"
                (dontSuggest)="post('/api/shopping/products/' + $event + '/remind', { remind: 'never' })" />
            }
          </div>
        }
        @if (dinner().length || open() === 'dinner') {
          <div class="part" [class.open]="open() === 'dinner'">
            <div class="row">
              <button type="button" class="toggle" (click)="toggle('dinner')" [attr.aria-expanded]="open() === 'dinner'" aria-controls="kitchen-dinner">
                <span class="label">Dinner</span>
                <span class="sum">{{ dinnerSum() || 'No ideas right now.' }}</span>
                <span class="chev" aria-hidden="true">›</span>
              </button>
            </div>
            @if (open() === 'dinner') { <app-dinner-ideas id="kitchen-dinner" class="more" [embedded]="true" /> }
          </div>
        }
      </section>
    }
  `,
})
export class KitchenCardComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);
  readonly router = inject(Router);

  readonly useSoon = signal<{ name: string; daysLeft: number }[]>([]);
  readonly freezer = signal<{ name: string; count: number }[]>([]);
  readonly low = signal<DueItem[]>([]);
  readonly dinner = signal<string[]>([]);
  /** The line opened to its full list; one at a time. Kept open while it empties, so Undo stays in reach. */
  readonly open = signal<Part | null>(null);
  readonly lowAdded = signal(false);

  readonly useText = computed(() => useSoonText(this.useSoon()));
  readonly dueToday = computed(() => this.useSoon().some((i) => i.daysLeft <= 0));
  readonly lowText = computed(() => runningLowText(this.low().map((i) => i.name)));
  readonly lowAll = computed(() => this.low().map((i) => i.name).join(', '));
  readonly dinnerSum = computed(() => dinnerText(this.dinner()));
  readonly freezerSum = computed(() => freezerText(this.freezer()));

  private offs: (() => void)[] = [];
  private addedTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.load();
    this.offs.push(this.socket.onShopping(() => this.load()), this.socket.onReconnect(() => this.load()));
  }

  ngOnDestroy(): void {
    this.offs.forEach((off) => off());
    clearTimeout(this.addedTimer);
  }

  /** Each part is a nudge: one that can't be loaded just doesn't show. */
  private load(): void {
    this.http.get<{ items: { name: string; daysLeft: number }[]; freezer?: { name: string; count: number }[] }>('/api/shopping/use-soon')
      .subscribe({ next: (r) => { this.useSoon.set(r.items); this.freezer.set(r.freezer ?? []); }, error: () => undefined });
    this.http.get<{ items: DueItem[] }>('/api/shopping/running-low').subscribe({ next: (r) => this.low.set(r.items), error: () => undefined });
    this.http.get<{ ideas: { en: string }[] }>('/api/shopping/dinner').subscribe({ next: (r) => this.dinner.set(r.ideas.map((d) => d.en)), error: () => undefined });
  }

  toggle(part: Part): void { this.open.update((o) => (o === part ? null : part)); }

  addAll(): void {
    const names = this.low().map((i) => i.name);
    this.http.post('/api/shopping/items', { names, low: true }).subscribe({
      next: () => {
        // On the list now, so no longer running low: the line says so, then goes.
        this.low.set([]);
        if (this.open() === 'low') this.open.set(null);
        this.lowAdded.set(true);
        clearTimeout(this.addedTimer);
        this.addedTimer = setTimeout(() => this.lowAdded.set(false), 3000);
      },
      error: () => undefined,
    });
  }

  /** Running low's own buttons when opened: ＋, Not yet and Don't suggest. The change comes back as shopping:changed. */
  post(url: string, body: unknown): void {
    this.http.post(url, body).subscribe({ error: () => this.load() });
  }
}
