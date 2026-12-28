import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { t } from '../../shared/ui-lang';

/**
 * HomeHub Shopping's three steps (2026-12-28): make the list, Start shopping in the store, Done shopping at the till,
 * and how several shops work. On the List until the first trip of their own is saved; in place of "The list is
 * empty" when it is, else under the list with Got it.
 */
@Component({
  selector: 'app-how-it-works',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    section { margin: 1rem 0 0; padding: 0.95rem 1rem; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border); line-height: 1.5; }
    h2 { margin: 0 0 0.5rem; font-size: 1.02rem; }
    ol { list-style: none; counter-reset: s; margin: 0; padding: 0; display: grid; gap: 0.55rem; font-size: 0.92rem; }
    li { display: flex; gap: 0.6rem; }
    li::before { counter-increment: s; content: counter(s); flex: none; width: 1.45rem; height: 1.45rem; margin-top: 0.05rem; border-radius: 50%; background: var(--accent); color: #fff; font-size: 0.78rem; font-weight: 700; display: grid; place-items: center; }
    p { margin: 0.7rem 0 0; font-size: 0.85rem; color: var(--text-muted); }
    button { margin-top: 0.7rem; min-height: 2.6rem; }
  `],
  template: `
    <section aria-labelledby="how-h">
      <h2 id="how-h">{{ empty() ? t('The list is empty. Here’s how it works:') : t('How it works') }}</h2>
      <ol>
        <li><span>{{ t('Make your list: type what you need above, or talk to your phone’s keyboard.') }}</span></li>
        <li><span>{{ t('In the store, tap Start shopping. Tap each thing as it goes in the cart, and add its price: type it, or scan the shelf tag.') }}</span></li>
        <li><span>{{ t('At the till, tap Done shopping. Type the total, or take a photo of the receipt: it checks your cart, saves the trip, and remembers the prices for next time.') }}</span></li>
      </ol>
      <p>🏪 {{ t('Several shops? At each one, tap Done shopping, then Read this receipt later. Read each receipt at home.') }}</p>
      @if (!empty()) { <button type="button" class="btn-ghost" (click)="seen.emit()">{{ t('Got it') }}</button> }
    </section>
  `,
})
export class HowItWorksComponent {
  readonly t = t;
  readonly empty = input(false);
  readonly seen = output<void>();
}

/** ✓ Trip saved (2026-12-28): the first thing on Spending after Done shopping, until the tab changes. */
@Component({
  selector: 'app-trip-saved',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    section { margin: 0 0 1rem; padding: 0.95rem 1rem; border-radius: var(--radius); border: 1px solid var(--green); background: color-mix(in srgb, var(--green) 10%, var(--surface)); line-height: 1.5; }
    h2 { margin: 0 0 0.4rem; font-size: 1.05rem; color: var(--green); }
    p { margin: 0 0 0.75rem; font-size: 0.95rem; }
    button { min-height: 2.75rem; padding: 0 1.1rem; }
  `],
  template: `
    <section role="status" aria-labelledby="saved-h">
      <h2 id="saved-h">✓ {{ t('Trip saved') }}</h2>
      <p>{{ line() }}</p>
      <button type="button" class="btn-primary" (click)="back.emit()">{{ t('Back to the list') }}</button>
    </section>
  `,
})
export class TripSavedComponent {
  readonly t = t;
  readonly line = input.required<string>();
  readonly back = output<void>();
}

/**
 * Eating out, on Spending (2026-12-28): while there are grocery trips but no meal out yet, one line says a restaurant's
 * bill can be kept too, apart from groceries, with a button straight to it; it goes after the first meal out, or ✕.
 */
@Component({
  selector: 'app-dining-hint',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    p { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.6rem; margin: 0.6rem 0 0.2rem; padding: 0.6rem 0.75rem; border-radius: 12px;
      border: 1px dashed var(--border); font-size: 0.88rem; line-height: 1.45; color: var(--text-muted); }
    span { flex: 1 1 14rem; }
    .go { min-height: 2.5rem; padding: 0 0.9rem; }
    .x { min-height: 2.5rem; min-width: 2.5rem; background: none; border: none; color: var(--text-muted); font-size: 1rem; }
  `],
  template: `
    <p role="note">
      <span>🍽 {{ t('Eating out too? Keep a restaurant’s bill here: it’s added up on its own line, apart from groceries.') }}</span>
      <button type="button" class="btn-ghost go" (click)="add.emit()">{{ t('🍽 Add a meal out') }}</button>
      <button type="button" class="x" [attr.aria-label]="t('Hide')" (click)="hide.emit()">✕</button>
    </p>
  `,
})
export class DiningHintComponent {
  readonly t = t;
  readonly add = output<void>();
  readonly hide = output<void>();
}
