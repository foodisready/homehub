import { ChangeDetectionStrategy, Component, HostListener, computed, input, output, signal } from '@angular/core';
import qrcode from 'qrcode-generator';
import { CloseXComponent } from './close-x.component';
import { t } from './ui-lang';

const QUIET_ZONE = 4;   // blank modules around the code, which scanners need

/**
 * A page to pass on, as a QR code to scan from this screen, its address to copy, and Share (2026-12-21): the shopping
 * try-out, from its own ⋯ More and from HomeHub's Shopping page, so someone without HomeHub can try it from a phone
 * held up to theirs. Nothing is sent anywhere to make the code.
 */
@Component({
  selector: 'app-share-qr',
  standalone: true,
  imports: [CloseXComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .backdrop { position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 1rem; background: rgba(0, 0, 0, 0.6); }
    .panel { position: relative; width: 100%; max-width: 330px; padding: 1.25rem; text-align: center; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius, 14px); }
    h2 { font-size: 1.1rem; font-weight: 700; margin: 0 2rem 0.35rem; }
    .note { font-size: 0.85rem; color: var(--text-muted); margin: 0 0 0.8rem; line-height: 1.45; }
    .qr { display: block; width: 100%; background: #fff; border-radius: 6px; }
    .url { display: block; font-size: 0.8rem; overflow-wrap: anywhere; margin-top: 0.7rem; user-select: all; color: var(--text-muted); }
    .acts { display: flex; gap: 0.5rem; justify-content: center; margin-top: 0.8rem; flex-wrap: wrap; }
    .done { font-size: 0.8rem; color: var(--green); min-height: 1.1em; margin: 0.4rem 0 0; }
  `],
  template: `
    <div class="backdrop" (click)="closed.emit()">
      <div class="panel" role="dialog" aria-modal="true" [attr.aria-label]="title()" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <h2>{{ title() }}</h2>
        @if (note()) { <p class="note">{{ note() }}</p> }
        <svg class="qr" [attr.viewBox]="viewBox()" role="img" [attr.aria-label]="t('QR code for {url}', { url: url() })"><path [attr.d]="path()" fill="#000" /></svg>
        <span class="url">{{ url() }}</span>
        <div class="acts">
          @if (canShare) { <button type="button" class="btn-primary" (click)="share()">{{ t('Share…') }}</button> }
          <button type="button" [class]="canShare ? 'btn-ghost' : 'btn-primary'" (click)="copy()">{{ t('Copy the address') }}</button>
        </div>
        <p class="done" role="status">{{ said() }}</p>
      </div>
    </div>
  `,
})
export class ShareQrComponent {
  readonly url = input.required<string>();
  readonly title = input(t('Share'));
  readonly note = input('');
  readonly closed = output<void>();
  readonly said = signal('');
  readonly t = t;
  readonly canShare = typeof navigator !== 'undefined' && !!navigator.share;

  @HostListener('document:keydown.escape') onEscape(): void { this.closed.emit(); }

  private readonly code = computed(() => { const qr = qrcode(0, 'M'); qr.addData(this.url()); qr.make(); return qr; });
  readonly viewBox = computed(() => { const n = this.code().getModuleCount() + QUIET_ZONE * 2; return `0 0 ${n} ${n}`; });
  readonly path = computed(() => {
    const c = this.code(), n = c.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (c.isDark(r, k)) d += `M${k + QUIET_ZONE} ${r + QUIET_ZONE}h1v1h-1z`;
    return d;
  });

  async share(): Promise<void> {
    try { await navigator.share({ title: this.title(), text: this.note() || this.title(), url: this.url() }); }
    catch { /* closed, or not allowed */ }
  }

  async copy(): Promise<void> {
    try { await navigator.clipboard.writeText(this.url()); this.said.set(t('Copied')); }
    catch { this.said.set(t('Press and hold the address to copy it')); }
    setTimeout(() => this.said.set(''), 2500);
  }
}
