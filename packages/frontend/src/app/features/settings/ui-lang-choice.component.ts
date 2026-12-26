import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/auth/auth.service';
import { UI_LANGS, type HomeHubLang } from '../../shared/ui-lang';

/**
 * The language of a person's Shopping page, Shop mode and Done shopping (2026-12-21): English, 廣東話, 普通话 or
 * Tiếng Việt, kept on their login (PUT /api/users/:id/ui-lang), so it follows them to any phone. Their own: the app
 * reloads in it. The rest of HomeHub stays in English for now; a wall display always does.
 */
@Component({
  selector: 'app-ui-lang-choice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .langs { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    button { padding: 0.4rem 0.75rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: inherit; font: inherit; font-size: 0.88rem; cursor: pointer; }
    button[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); font-weight: 650; }
    .err { color: var(--red); font-size: 0.82rem; margin: 0.35rem 0 0; }
  `],
  template: `
    <div class="langs" role="group" [attr.aria-label]="label()">
      @for (l of langs; track l.id) {
        <button type="button" [attr.lang]="l.speech" [attr.aria-pressed]="value() === l.id" [disabled]="busy()" (click)="choose(l.id)">{{ l.name }}</button>
      }
    </div>
    @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
  `,
})
export class UiLangChoiceComponent {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  readonly userId = input.required<number>();
  readonly value = input<HomeHubLang>('en');
  readonly label = input('Language of the Shopping page');
  readonly changed = output<HomeHubLang>();
  readonly langs = UI_LANGS;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  choose(lang: HomeHubLang): void {
    if (lang === this.value()) return;
    this.busy.set(true);
    this.error.set(null);
    this.http.put<{ uiLang: HomeHubLang }>(`/api/users/${this.userId()}/ui-lang`, { lang }).subscribe({
      next: () => {
        this.busy.set(false);
        this.changed.emit(lang);
        // Your own: open again in it, so every screen that has it starts in it.
        if (this.auth.user()?.id === this.userId()) { this.auth.setUiLang(lang); location.reload(); }
      },
      error: (e) => { this.busy.set(false); this.error.set(e?.error?.error ?? 'Couldn’t change it. Try again.'); },
    });
  }
}
