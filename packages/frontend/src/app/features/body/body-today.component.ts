import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Person } from './body-logic';
import { waterOf, type FillDay, type Target, type Today, type Wellbeing } from './wellbeing-logic';

/**
 * Logging as it happens (docs/WELLBEING_PLAN.md, part 2), above today's question: **Log a meal** (a photo or the
 * foods, for the meal it is now) and the glasses of water drunk today with **+1**, so nothing has to be remembered
 * for the next day's question. Both save to today as Fill in a day does, and the daily question doesn't ask them again.
 */
@Component({
  selector: 'app-body-today',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1rem; padding: 0.75rem 1rem; margin-bottom: 0.9rem; }
    .meal { display: inline-flex; align-items: center; gap: 0.45rem; min-height: 48px; padding: 0 1.05rem; border-radius: 999px;
      border: 0; background: var(--accent); color: #fff; font-weight: 700; font-size: 0.92rem; }
    .meal svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    .water { display: flex; align-items: center; gap: 0.55rem; margin-left: auto; }
    .count { display: flex; flex-direction: column; line-height: 1.15; text-align: right; }
    .count span { font-size: 0.74rem; color: var(--text-muted); }
    .count b { font-size: 1.05rem; font-variant-numeric: tabular-nums; }
    .count small { font-size: 0.78rem; font-weight: 500; color: var(--text-muted); }
    .plus { min-height: 48px; padding: 0 0.95rem; border-radius: 999px; border: 1px solid var(--accent); background: transparent; color: var(--accent); font-weight: 700; font-size: 0.9rem; }
    .undo { min-height: 40px; padding: 0 0.4rem; background: none; border: 0; color: var(--text-muted); font-size: 0.8rem; font-weight: 600; text-decoration: underline; }
    .err { flex-basis: 100%; color: var(--red); font-size: 0.82rem; margin: 0; }
  `],
  template: `
    <section class="card bar" aria-label="Today">
      @if (canLogMeal()) {
        <button type="button" class="meal" (click)="logMeal.emit()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
          Log a meal
        </button>
      }
      @if (today().water; as w) {
        <div class="water">
          <div class="count" aria-live="polite"><span>Water today</span><b>{{ w.n }} <small>{{ of(w.n) }}</small></b></div>
          @if (undoTo() !== null) { <button type="button" class="undo" [disabled]="busy()" (click)="undo()">Undo</button> }
          <button type="button" class="plus" [disabled]="busy() || w.n >= w.max" (click)="addGlass(w.n)" aria-label="Add a glass of water">+1 glass</button>
        </div>
      }
      @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
    </section>
  `,
})
export class BodyTodayComponent {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  readonly today = input.required<Today>();
  readonly waterTarget = input<Target | undefined>();
  readonly canLogMeal = input(true);
  readonly changed = output<Wellbeing>();
  readonly logMeal = output<void>();

  readonly busy = signal(false);
  readonly error = signal('');
  /** What +1 can be taken back to: the count before (null: there was no answer). */
  readonly undoTo = signal<number | null | 'none'>(null);

  of(n: number): string { return waterOf(n, this.waterTarget()); }

  /** One more glass today (from the app icon's shortcut too). */
  addGlass(had = this.today().water?.n ?? 0): void {
    const w = this.today().water;
    if (!w || had >= w.max) return;
    this.put({ n: had + 1 }, had === 0 ? 'none' : had);
  }

  undo(): void {
    const to = this.undoTo();
    if (to === null) return;
    this.put(to === 'none' ? null : { n: to }, null);
  }

  private put(answer: { n: number } | null, undoTo: number | null | 'none'): void {
    this.busy.set(true);
    this.error.set('');
    this.http.put<{ day: FillDay; wellbeing: Wellbeing }>(`/api/body/people/${this.person().id}/wellbeing/days/${this.today().day}/water`, { answer }).subscribe({
      next: (r) => { this.busy.set(false); this.undoTo.set(undoTo); this.changed.emit(r.wellbeing); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }
}
