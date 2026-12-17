import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { SIZES, sizeGrams, type Choice, type Size } from './wellbeing-logic';

/**
 * How much of each protein food picked: a little, the usual serving, or a lot (½, 1 or 1½ servings). Under the food
 * buttons on today's question and in Fill in a day, one line per food picked; normal unless changed.
 */
@Component({
  selector: 'app-food-sizes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin-top: 0.7rem; }
    p { margin: 0 0 0.35rem; font-size: 0.82rem; color: var(--text-muted); }
    .line { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.2rem 0; }
    .name { font-size: 0.88rem; font-weight: 600; }
    .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; flex-shrink: 0; }
    .seg button { min-height: 44px; padding: 0.2rem 0.65rem; line-height: 1.15; background: var(--bg); color: var(--text); border: 0; font-size: 0.82rem; font-weight: 650; }
    .seg button + button { border-left: 1px solid var(--border); }
    .seg button[aria-pressed="true"] { background: var(--accent); color: #fff; }
    .seg small { display: block; font-size: 0.72rem; font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
  `],
  template: `
    @if (lines().length) {
      <p>How much? One serving unless you change it.</p>
      @for (c of lines(); track c.key) {
        <div class="line">
          <span class="name">{{ c.label }}</span>
          <span class="seg" role="group" [attr.aria-label]="'How much ' + c.label">
            @for (s of sizes; track s.key) {
              <button type="button" [attr.aria-pressed]="(chosen()[c.key] ?? 'normal') === s.key" (click)="set(c.key, s.key)">{{ s.label }}@if (c.grams) {<small>{{ grams(c, s.key) }} g</small>}</button>
            }
          </span>
        </div>
      }
    }
  `,
})
export class FoodSizesComponent {
  readonly choices = input.required<Choice[]>();
  readonly picked = input.required<ReadonlySet<string>>();
  readonly chosen = input.required<Partial<Record<string, Size>>>();
  readonly changed = output<Partial<Record<string, Size>>>();

  readonly sizes = SIZES;
  readonly lines = computed(() => this.choices().filter((c) => this.picked().has(c.key)));

  grams(c: Choice, size: Size | 'normal'): number { return sizeGrams(c.grams ?? 0, size); }

  set(key: string, size: Size | 'normal'): void {
    const next = { ...this.chosen() };
    if (size === 'normal') delete next[key]; else next[key] = size;
    this.changed.emit(next);
  }
}
