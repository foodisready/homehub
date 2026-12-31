import { ChangeDetectionStrategy, Component, HostListener, output } from '@angular/core';
import { CloseXComponent } from '../shared/close-x.component';
import { t, uiLang } from '../shared/ui-lang';
import { backupCounts, type Backup } from './backups';
import { backups } from './demo-store';

const LOCALE: Record<string, string> = { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN', es: 'es-US' };

/**
 * ⋯ More → Backups (2026-12-31): the last 3 backups on this phone (backups.ts), each with Bring back. Picking one
 * asks first; the page then reloads with it.
 */
@Component({
  selector: 'app-tryout-backups',
  standalone: true,
  imports: [CloseXComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .backdrop { position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 1rem; background: rgba(0, 0, 0, 0.6); }
    .panel { position: relative; width: 100%; max-width: 360px; padding: 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius, 14px); }
    h2 { font-size: 1.1rem; font-weight: 700; margin: 0 2rem 0.35rem 0; }
    .note { font-size: 0.85rem; color: var(--text-muted); margin: 0 0 0.9rem; line-height: 1.45; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; gap: 0.6rem; padding: 0.65rem 0; border-top: 1px solid var(--border); }
    .what { flex: 1; min-width: 0; }
    .what strong { display: block; }
    .what small { color: var(--text-muted); font-size: 0.82rem; }
    li button { flex: none; min-height: 2.5rem; padding: 0 0.9rem; }
  `],
  template: `
    <div class="backdrop" (click)="closed.emit()">
      <div class="panel" role="dialog" aria-modal="true" [attr.aria-label]="t('Backups')" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <h2>{{ t('Backups') }}</h2>
        <p class="note">{{ t('Made on this phone once a week, and before a saved copy or Start over replaces what’s here. The last 3 are kept. They go if the browser’s data is cleared, so Save a copy now and then too.') }}</p>
        @if (list().length) {
          <ul>
            @for (b of list(); track b.at) {
              <li>
                <span class="what"><strong>{{ day(b) }}</strong><small>{{ counts(b) }}</small></span>
                <button type="button" class="btn-ghost" (click)="picked.emit(b)">{{ t('Bring back') }}</button>
              </li>
            }
          </ul>
        } @else {
          <p class="note" style="margin:0">{{ t('None yet. The first is made once there’s something on the list or a trip saved, then once a week.') }}</p>
        }
      </div>
    </div>
  `,
})
export class TryoutBackupsComponent {
  readonly closed = output<void>();
  readonly picked = output<Backup>();
  readonly list = backups;
  readonly t = t;

  @HostListener('document:keydown.escape') onEscape(): void { this.closed.emit(); }

  day(b: Backup): string {
    return new Date(b.at).toLocaleDateString(LOCALE[uiLang()] ?? 'en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  counts(b: Backup): string {
    const c = backupCounts(b);
    const items = c.items === 1 ? t('1 on the list') : t('{n} on the list', { n: c.items });
    const trips = c.trips === 1 ? t('1 trip') : t('{n} trips', { n: c.trips });
    return `${items} · ${trips}`;
  }
}
