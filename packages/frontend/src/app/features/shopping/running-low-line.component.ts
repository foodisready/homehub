import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { SocketService } from '../../core/socket/socket.service';
import { runningLowText, unseen } from './shopping-logic';

interface Out { productId: number; name: string; every: number; since: number }

/** What this phone hid with ×: shown again only when something else runs out. */
const HIDDEN_KEY = 'homehub.runningLow.hidden';

/**
 * Running low on the Dashboard: one quiet line, only for what's at or past its usual gap (the backend's
 * family/restock.ts runningOut), "Running low · Jasmine rice, eggs and 2 more" with Add (all of them) and ×.
 * Not yet, Don't suggest and each item are on the Shopping page, which the names open.
 */
@Component({
  selector: 'app-running-low-line',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .line { margin: 0.9rem 0 0; padding: 0.35rem 0.35rem 0.35rem 0.9rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent);
      display: flex; align-items: center; gap: 0.5rem; min-height: 2.9rem; }
    .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); font-weight: 600; white-space: nowrap; }
    .names { flex: 1 1 auto; min-width: 0; color: var(--text); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .add { font-size: 0.82rem; padding: 0.4rem 0.75rem; min-height: 36px; border-radius: 6px; border: 1px solid var(--accent); background: transparent; color: var(--accent); white-space: nowrap; }
    .hide { width: 2.25rem; height: 2.25rem; padding: 0; border: none; border-radius: 50%; background: none; color: var(--text-muted); font-size: 1.1rem; line-height: 1; }
    .done { flex: 1 1 auto; color: var(--green); font-size: 0.9rem; }
  `],
  template: `
    @if (added()) {
      <div class="line" role="status"><span class="label">Running low</span><span class="done">Added to the list.</span></div>
    } @else if (shown().length) {
      <div class="line">
        <span class="label" id="low-line">Running low</span>
        <a class="names" routerLink="/shopping" aria-describedby="low-line" [attr.title]="all()">{{ text() }}</a>
        <button type="button" class="add" (click)="add()" [attr.aria-label]="'Add to the list: ' + all()">Add</button>
        <button type="button" class="hide" (click)="hide()" aria-label="Hide until something else runs low">×</button>
      </div>
    }
  `,
})
export class RunningLowLineComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);
  readonly items = signal<Out[]>([]);
  readonly hidden = signal<number[]>(loadHidden());
  readonly added = signal(false);
  /** Nothing shows once × hid them all, until something new runs low. */
  readonly shown = computed(() => (unseen(this.items().map((i) => i.productId), this.hidden()) ? this.items() : []));
  readonly text = computed(() => runningLowText(this.shown().map((i) => i.name)));
  readonly all = computed(() => this.shown().map((i) => i.name).join(', '));
  private offs: (() => void)[] = [];
  private doneTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.load();
    this.offs.push(this.socket.onShopping(() => this.load()), this.socket.onReconnect(() => this.load()));
  }

  ngOnDestroy(): void {
    this.offs.forEach((off) => off());
    clearTimeout(this.doneTimer);
  }

  private load(): void {
    // A nudge: nothing shows when it can't be loaded.
    this.http.get<{ items: Out[] }>('/api/shopping/running-low').subscribe({ next: (r) => this.items.set(r.items), error: () => undefined });
  }

  add(): void {
    const names = this.shown().map((i) => i.name);
    this.http.post('/api/shopping/items', { names }).subscribe({
      next: () => {
        // On the list now, so they're no longer running low; the line goes after a moment.
        this.added.set(true);
        this.items.set([]);
        clearTimeout(this.doneTimer);
        this.doneTimer = setTimeout(() => this.added.set(false), 3000);
      },
      error: () => undefined,
    });
  }

  hide(): void {
    const ids = this.items().map((i) => i.productId);
    this.hidden.set(ids);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids)); } catch { /* hidden for this visit */ }
  }
}

function loadHidden(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
  } catch { return []; }
}
