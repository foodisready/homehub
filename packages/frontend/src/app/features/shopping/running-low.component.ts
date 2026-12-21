import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { daysAgoText, everyText } from './shopping-logic';
import { t } from '../../shared/ui-lang';

/** Something bought at a steady pace and about due again (the backend's family/restock.ts). */
export interface DueItem { productId: number; name: string; every: number; since: number }

/**
 * "Running low?" at the top of the list: "Rice, every ~3 weeks · 22 days ago", with ＋ to add it, and under ⋯
 * Not yet (not again for half its rhythm) and Don't suggest. Tapping the name opens its item sheet.
 */
@Component({
  selector: 'app-running-low',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.embedded]': 'embedded()' },
  styles: [`
    :host(.embedded) .low { margin: 0; padding: 0 0 0.2rem; border: none; background: none; }
    :host { display: block; } .low { margin: 0.9rem 0 0; padding: 0.7rem 0.9rem 0.4rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent); }
    .low h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.3rem; font-weight: 600; }
    .low ul { list-style: none; margin: 0; padding: 0; }
    .low li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; grid-template-areas: 'name more add' 'when more add'; column-gap: 0.4rem; align-items: center; padding: 0.4rem 0; border-top: 1px solid var(--border); }
    .low li:first-child { border-top: none; }
    .low-name { grid-area: name; background: none; border: none; padding: 0; color: var(--text); font: inherit; font-weight: 600; text-align: left; overflow-wrap: anywhere; }
    .low-when { grid-area: when; font-size: 0.8rem; color: var(--text-muted); }
    .low-more { grid-area: more; width: 2.5rem; height: 2.5rem; padding: 0; border-radius: 50%; background: transparent; color: var(--text-muted); font-size: 1.1rem; }
    .low-acts { grid-area: more; display: flex; gap: 0.3rem; flex-wrap: wrap; justify-content: flex-end; }
    .low-acts button { font-size: 0.78rem; padding: 0.35rem 0.6rem; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text-muted); }
    .low-add { grid-area: add; width: 2.6rem; height: 2.6rem; padding: 0; border-radius: 50%; background: var(--accent); color: #fff; font-size: 1.2rem; line-height: 1; }
    .cap { display: inline-block; }
    .cap::first-letter { text-transform: uppercase; }
  `],
  template: `
    <section class="low" [attr.aria-labelledby]="embedded() ? null : 'low-title'">
      @if (!embedded()) { <h2 id="low-title">{{ t('Running low?') }}</h2> }
      <ul>
        @for (d of due(); track d.productId) {
          <li>
            <button type="button" class="low-name cap" (click)="open.emit(d.productId)" [attr.aria-label]="t('About {name}', { name: d.name })">{{ d.name }}</button>
            <span class="low-when">{{ everyText(d.every) }} · {{ daysAgoText(d.since) }}</span>
            @if (menu() === d.productId) {
              <span class="low-acts">
                <button type="button" (click)="menu.set(null); notYet.emit(d.productId)">{{ t('Not yet') }}</button>
                <button type="button" (click)="menu.set(null); dontSuggest.emit(d.productId)">{{ t('Don’t suggest') }}</button>
              </span>
            } @else {
              <button type="button" class="low-more" (click)="menu.set(d.productId)" [attr.aria-label]="t('More for {name}', { name: d.name })">⋯</button>
            }
            <button type="button" class="low-add" (click)="add.emit(d.name)" [attr.aria-label]="t('Add {name}', { name: d.name })">＋</button>
          </li>
        }
      </ul>
    </section>
  `,
})
export class RunningLowComponent {
  readonly due = input.required<DueItem[]>();
  /** Inside the Dashboard's Kitchen card: no frame or heading of its own. */
  readonly embedded = input(false);
  readonly add = output<string>();
  readonly open = output<number>();
  readonly notYet = output<number>();
  readonly dontSuggest = output<number>();
  /** The row showing Not yet and Don't suggest. */
  readonly menu = signal<number | null>(null);
  readonly everyText = everyText;
  readonly daysAgoText = daysAgoText;
  readonly t = t;
}
