import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { t } from './ui-lang';

/**
 * The ✕ in a popup's top-right corner. Put it first inside the part of the popup that scrolls: it stays
 * in that corner while the rest scrolls under it, so closing never means scrolling to Cancel at the
 * bottom. It takes no room of its own (the bar is zero height), and the line after it leaves space for it.
 */
@Component({
  selector: 'app-close-x',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'hh-xbar' },
  template: `
    <button type="button" class="hh-x" [attr.aria-label]="label()" [disabled]="disabled()" (click)="$event.stopPropagation(); closed.emit()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  `,
})
export class CloseXComponent {
  readonly label = input(t('Close'));
  readonly disabled = input(false);
  readonly closed = output<void>();
}
