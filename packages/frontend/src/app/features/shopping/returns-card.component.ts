import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { t } from '../../shared/ui-lang';
import { money } from './shopping-logic';
import { RETURN_CHOICES, RETURN_URGENT_DAYS, returnIcs, returnSoonText, untilText, windowText, type ReturnLine, type ReturnsView } from './returns-logic';

/**
 * Can still return (2026-12-31, docs/RETURNS_PLAN.md), in HomeHub Shopping. On Spending: the once-per-shop question
 * (how long it gives), then each thing that could still go back with its last day, Returned, Keeping it and Add to
 * calendar, and the shops' answers to change. On the List (mode "soon"): one line when a last day is 2 days away or
 * less, which opens Spending. Hidden when there's nothing, or when HomeHub doesn't answer.
 */
@Component({
  selector: 'app-returns-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    section, .soon { margin: 0 0 1rem; padding: 0.85rem 0.95rem; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); line-height: 1.45; }
    .soon { display: block; width: 100%; margin: 0 0 0.8rem; border-color: #f59e0b; color: var(--text); font: inherit; font-size: 0.92rem; text-align: left; }
    h2 { margin: 0 0 0.3rem; font-size: 1rem; }
    .note { margin: 0 0 0.6rem; font-size: 0.82rem; color: var(--text-muted); }
    .row { display: flex; flex-wrap: wrap; gap: 0.45rem; }
    .row button { min-height: 2.5rem; padding: 0 0.85rem; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { padding: 0.6rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: none; padding-top: 0.2rem; }
    .what { display: block; font-weight: 600; }
    small { display: block; margin: 0.1rem 0 0.45rem; color: var(--text-muted); font-size: 0.82rem; }
    .urgent { color: #f59e0b; font-weight: 600; }
    .done { font-size: 0.88rem; color: var(--green); }
    .link { background: none; border: none; padding: 0.3rem 0; min-height: 2.25rem; color: var(--accent, var(--text-muted)); font: inherit; font-size: 0.85rem; text-decoration: underline; }
    label { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.35rem 0; font-size: 0.9rem; }
    select { min-height: 2.25rem; font: inherit; }
  `],
  template: `
    @if (mode() === 'soon') {
      @if (soon().length) {
        <button type="button" class="soon" (click)="open.emit()">↩ {{ soonText() }} <span aria-hidden="true">›</span></button>
      }
    } @else if (view(); as v) {
      @if (v.ask; as store) {
        <section role="group" [attr.aria-label]="t('Returns')">
          <h2>↩ {{ t('How long does {store} give for returns?', { store }) }}</h2>
          <p class="note">{{ t('Asked once for each shop, so HomeHub Shopping can say what can still go back. It’s on the receipt or the shop’s website.') }}</p>
          <div class="row">
            @for (n of choices; track n) { <button type="button" class="btn-ghost" (click)="setDays(store, n)">{{ windowText(n) }}</button> }
            <button type="button" class="btn-ghost" (click)="setDays(store, 0)">{{ t('Don’t track') }}</button>
          </div>
        </section>
      }
      @if (v.items.length || undone().length) {
        <section role="group" aria-labelledby="ret-h">
          <h2 id="ret-h">↩ {{ t('Can still return') }}</h2>
          <ul>
            @for (l of v.items; track l.tripId + '-' + l.index) {
              <li>
                <span class="what">{{ l.name }}</span>
                <small>{{ l.store }} · {{ money(l.priceCents) }} · <span [class.urgent]="l.daysLeft <= urgentDays">{{ untilText(l) }}</span></small>
                <div class="row">
                  <button type="button" class="btn-ghost" (click)="mark(l, 'returned')">{{ t('Returned') }}</button>
                  <button type="button" class="btn-ghost" (click)="mark(l, 'kept')">{{ t('Keeping it') }}</button>
                  <button type="button" class="btn-ghost" (click)="calendar(l)">📅 {{ t('Add to calendar') }}</button>
                </div>
              </li>
            }
            @for (u of undone(); track u.line.tripId + '-' + u.line.index) {
              <li class="done">✓ {{ u.done === 'returned' ? t('{name} returned: {price} off the trip.', { name: u.line.name, price: money(u.line.priceCents) }) : t('Keeping {name}.', { name: u.line.name }) }}
                <button type="button" class="link" (click)="mark(u.line, null)">{{ t('Undo') }}</button></li>
            }
          </ul>
        </section>
      }
      @if (v.windows.length) {
        <button type="button" class="link" (click)="changing.set(!changing())" [attr.aria-expanded]="changing()">{{ t('Return times for each shop') }}</button>
        @if (changing()) {
          <section>
            @for (w of v.windows; track w.store) {
              <label>{{ w.store }}
                <select [value]="w.days" (change)="setDays(w.store, +$any($event.target).value)">
                  @for (n of choices; track n) { <option [value]="n" [selected]="w.days === n">{{ windowText(n) }}</option> }
                  <option value="0" [selected]="w.days === 0">{{ t('Don’t track') }}</option>
                </select>
              </label>
            }
          </section>
        }
      }
    }
  `,
})
export class ReturnsCardComponent {
  private readonly http = inject(HttpClient);
  readonly t = t;
  readonly money = money;
  readonly untilText = untilText;
  readonly windowText = windowText;
  readonly choices = RETURN_CHOICES;
  readonly urgentDays = RETURN_URGENT_DAYS;

  /** "soon": the List's one line. */
  readonly mode = input<'all' | 'soon'>('all');
  /** Anything that changes when trips do (Spending's data), so the card looks again. */
  readonly reload = input<unknown>(null);
  readonly open = output<void>();
  /** A trip's total changed (Returned or its Undo). */
  readonly changed = output<void>();

  readonly view = signal<ReturnsView | null>(null);
  readonly changing = signal(false);
  /** Marked here since the card opened, so each can be undone. */
  readonly undone = signal<{ line: ReturnLine; done: 'returned' | 'kept' }[]>([]);
  readonly soon = computed(() => (this.view()?.items ?? []).filter((l) => l.daysLeft <= RETURN_URGENT_DAYS));
  readonly soonText = computed(() => returnSoonText(this.soon()));

  constructor() {
    effect(() => { this.reload(); untracked(() => this.load()); });
  }

  load(): void {
    this.http.get<ReturnsView>('/api/shopping/returns').subscribe({ next: (v) => this.view.set(v), error: () => this.view.set(null) });
  }

  setDays(store: string, days: number): void {
    this.http.put<ReturnsView>('/api/shopping/returns/window', { store, days }).subscribe({ next: (v) => this.view.set(v) });
  }

  mark(line: ReturnLine, done: 'returned' | 'kept' | null): void {
    const was = this.undone().find((u) => u.line.tripId === line.tripId && u.line.index === line.index);
    this.http.post<ReturnsView>('/api/shopping/returns/mark', { tripId: line.tripId, index: line.index, done }).subscribe({
      next: (v) => {
        this.view.set(v);
        this.undone.update((list) => [...list.filter((u) => u !== was), ...(done ? [{ line, done }] : [])]);
        if (done === 'returned' || was?.done === 'returned') this.changed.emit();
      },
    });
  }

  /** The last day in the phone's own calendar, with an alert the day before. */
  calendar(l: ReturnLine): void {
    const url = URL.createObjectURL(new Blob([returnIcs(l)], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `return-${l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
