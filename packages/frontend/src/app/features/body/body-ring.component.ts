import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TOPIC_TITLE, WEEK_LETTERS, fillableInWeek, ringText, type Ring } from './wellbeing-logic';

/**
 * This week's ring in the goal card (docs/WELLBEING_PLAN.md, part 2): a dot for each day something was answered,
 * Monday to Sunday, then each topic answered this week with its dots (filled: on target) and a count. A day with
 * no answer is grey, never red, and nothing resets. Today and the two days before can be filled in by hand: tap
 * their dot, or "Fill in a day".
 */
@Component({
  selector: 'app-body-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin-top: 0.8rem; border-top: 1px solid var(--border); padding-top: 0.65rem; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.45rem; }
    h3 { margin: 0; font-size: 0.88rem; font-weight: 600; }
    .days { display: flex; gap: 0.3rem; }
    .day { width: 1.45rem; height: 1.45rem; border-radius: 50%; display: grid; place-items: center; font-size: 0.66rem; font-weight: 700;
      background: var(--bg); color: var(--text-muted); border: 1px solid var(--border); }
    .day.on { background: var(--accent); border-color: var(--accent); color: #fff; }
    .day.later { opacity: 0.45; }
    button.day { padding: 0; cursor: pointer; }
    .fill { margin-top: 0.55rem; min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--accent); font-weight: 650; }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
    li { display: grid; grid-template-columns: 1fr auto auto; gap: 0.6rem; align-items: center; font-size: 0.86rem; }
    .dots { display: flex; gap: 0.2rem; }
    .dot { width: 0.6rem; height: 0.6rem; border-radius: 50%; border: 1.5px solid var(--accent); }
    .dot.met { background: var(--accent); }
    .dot.na { border-color: var(--text-muted); background: var(--text-muted); opacity: 0.5; }
    .n { font-variant-numeric: tabular-nums; color: var(--text-muted); font-weight: 600; min-width: 4.5rem; text-align: right; }
    .none { margin: 0; font-size: 0.84rem; color: var(--text-muted); }
  `],
  template: `
    <div class="head">
      <h3>This week</h3>
      <div class="days" role="group" [attr.aria-label]="daysLabel()">
        @for (d of week().days; track d.day; let i = $index) {
          @if (canFill() && fillable().includes(d.day)) {
            <button type="button" class="day" [class.on]="d.answered" [attr.aria-label]="'Fill in ' + d.day" (click)="fill.emit(d.day)">{{ letters[i] }}</button>
          } @else {
            <span class="day" [class.on]="d.answered" [class.later]="d.answered === null">{{ letters[i] }}</span>
          }
        }
      </div>
    </div>
    @if (week().rows.length) {
      <ul>
        @for (r of week().rows; track r.topic) {
          <li>
            <span>{{ title[r.topic] }}</span>
            <span class="dots" aria-hidden="true">
              @for (m of r.marks; track $index) { <span class="dot" [class.met]="m === true" [class.na]="m === null"></span> }
            </span>
            <span class="n">{{ text(r) }}</span>
          </li>
        }
      </ul>
    } @else {
      <p class="none">Answer today’s question to start this week’s ring.</p>
    }
    @if (canFill() && fillable().length) { <button type="button" class="fill" (click)="fill.emit(fillable()[0])">Fill in a day</button> }
  `,
})
export class BodyRingComponent {
  readonly week = input.required<Ring>();
  /** Whoever's looking may answer (the ring only shows for them now, but say so). */
  readonly canFill = input(true);
  /** A day to fill in was tapped. */
  readonly fill = output<string>();
  readonly fillable = computed(() => fillableInWeek(this.week()));
  readonly title = TOPIC_TITLE;
  readonly letters = WEEK_LETTERS;
  readonly text = ringText;
  readonly daysLabel = computed(() => {
    const n = this.week().days.filter((d) => d.answered).length;
    return `Answered on ${n} ${n === 1 ? 'day' : 'days'} this week`;
  });
}
