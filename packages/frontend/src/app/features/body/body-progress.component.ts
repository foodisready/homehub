import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { progressHeading, progressRows, progressSummary, type Progress } from './wellbeing-logic';

/**
 * Today (2026-12-21), at the top of the Body page: each of the person's own targets and how far today has gone
 * (protein from the meals logged, water, last night's sleep, fruit and veg), or this week for a weekly one (moving,
 * strength, balance), with a bar and how many are reached. Only the targets their goal has; logging is just below
 * (Log a meal, +1 water) and in the daily question. From body/daily.ts progressFor. With a weigh-in from an earlier
 * day on the date bar, that day's instead (2026-12-24: GET …/wellbeing/progress/:day). Under the rows, the goal and
 * Change goal, so it's found without scrolling to the Goal card (2026-12-24).
 */
@Component({
  selector: 'app-body-progress',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .card { padding: 0.85rem 1rem 0.95rem; margin-bottom: 0.9rem; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.55rem; }
    h2 { margin: 0; font-size: 1rem; }
    .head span { font-size: 0.8rem; color: var(--text-muted); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
    li { display: grid; grid-template-columns: 1.6rem 1fr auto; column-gap: 0.55rem; row-gap: 0.25rem; align-items: center; }
    .icon { grid-row: span 2; font-size: 1.25rem; text-align: center; }
    .t { font-weight: 650; font-size: 0.9rem; }
    .n { font-size: 0.85rem; font-variant-numeric: tabular-nums; text-align: right; }
    .n small { display: block; font-size: 0.72rem; color: var(--text-muted); }
    .bar { grid-column: 2 / 4; height: 7px; border-radius: 4px; background: var(--border); overflow: hidden; }
    .bar span { display: block; height: 100%; border-radius: 4px; background: var(--accent); }
    li.done .bar span { background: var(--green); }
    li.done .n { color: var(--green); }
    .card.loading ul { opacity: 0.45; }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.7rem; padding-top: 0.5rem; border-top: 1px solid var(--border); font-size: 0.8rem; color: var(--text-muted); }
    .foot button { min-height: 36px; padding: 0 0.8rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--accent); font-weight: 650; font-size: 0.8rem; flex: none; }
  `],
  template: `
    @if (rows().length) {
      <section class="card" [class.loading]="loading()" aria-labelledby="today-progress-h" [attr.aria-busy]="loading()">
        <div class="head"><h2 id="today-progress-h">{{ heading() }}</h2><span>{{ summary() }}</span></div>
        <ul>
          @for (r of rows(); track r.key) {
            <li [class.done]="r.done" [attr.aria-label]="r.title + ': ' + r.text + ', ' + r.when">
              <span class="icon" aria-hidden="true">{{ r.icon }}</span>
              <span class="t">{{ r.title }}</span>
              <span class="n">{{ r.done ? '✓ ' : '' }}{{ r.text }}<small>{{ r.when }}</small></span>
              @if (r.part !== null) { <div class="bar" aria-hidden="true"><span [style.width.%]="r.part * 100"></span></div> }
            </li>
          }
        </ul>
        @if (goal(); as g) {
          <div class="foot"><span>Goal: {{ g }}</span>
            @if (canChange()) { <button type="button" (click)="changeGoal.emit()">Change goal</button> }
          </div>
        }
      </section>
    }
  `,
})
export class BodyProgressComponent {
  readonly items = input.required<readonly Progress[]>();
  /** An earlier day (YYYY-MM-DD), when the date bar shows a weigh-in from before today; null for today. */
  readonly day = input<string | null>(null);
  /** That day's numbers are on their way: today's are shown dimmed meanwhile. */
  readonly loading = input(false);
  /** The goal these targets come from ("⚡ More energy"), said under them. */
  readonly goal = input<string | null>(null);
  /** Whoever's looking may change the goal: Change goal opens the goal sheet (2026-12-24). */
  readonly canChange = input(false);
  readonly changeGoal = output<void>();
  readonly heading = computed(() => progressHeading(this.day()));
  readonly rows = computed(() => progressRows(this.items(), !!this.day()));
  readonly summary = computed(() => progressSummary(this.rows()));
}
