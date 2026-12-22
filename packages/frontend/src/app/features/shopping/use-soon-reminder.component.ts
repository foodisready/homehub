import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

interface Reminder { on: boolean; at: string; lang: 'en' | 'yue' | 'zh' | 'vi' | null }

/**
 * The afternoon use-soon reminder on the voice speakers: off unless turned on here. Said once a day at its time,
 * only when something is due that day, and not in Away mode (the backend's family/use-soon.ts).
 */
import { t } from '../../shared/ui-lang';
import { locale } from './shopping-logic';

@Component({
  selector: 'app-use-soon-reminder',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin-top: 1rem; font-size: 0.85rem; color: var(--text-muted); }
    .line { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .line button { background: none; border: none; color: var(--accent); padding: 0.3rem 0; font-size: 0.85rem; }
    form { margin-top: 0.5rem; padding: 0.7rem 0.8rem; border-radius: var(--radius); background: var(--bg); display: grid; gap: 0.6rem; }
    label { display: flex; gap: 0.5rem; align-items: center; color: var(--text); }
    label.check input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); }
    .row { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    .row label { flex-direction: column; align-items: flex-start; gap: 0.2rem; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); }
    .foot { display: flex; gap: 0.5rem; }
    .err { color: var(--red); margin: 0; }
  `],
  template: `
    @if (r(); as cur) {
      <div class="line">
        <span>{{ t('Fresh-food reminder on the speakers:') }} <strong>{{ cur.on ? t('at {time}', { time: clock(cur.at) }) : t('off') }}</strong></span>
        @if (!editing()) { <button type="button" (click)="edit()">{{ cur.on ? t('Change') : t('Set up') }}</button> }
      </div>
      @if (editing()) {
        <form (submit)="$event.preventDefault(); save()">
          <label class="check"><input type="checkbox" [(ngModel)]="on" name="on" /> {{ t('Say what needs using up, on the voice speakers') }}</label>
          <div class="row">
            <label>{{ t('At') }} <input type="time" [(ngModel)]="at" name="at" required /></label>
            <label>{{ t('In|language') }}
              <select [(ngModel)]="lang" name="lang">
                <option [ngValue]="null">{{ t('The household’s language') }}</option>
                <option ngValue="en">English</option>
                <option ngValue="yue">{{ t('Cantonese') }}</option>
                <option ngValue="zh">{{ t('Mandarin') }}</option>
                <option ngValue="vi">{{ t('Vietnamese') }}</option>
              </select>
            </label>
          </div>
          <span>{{ t('Once a day, only when something should be used that day, and not in Away mode.') }}</span>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="foot">
            <button type="submit" class="btn-primary">{{ t('Save') }}</button>
            <button type="button" class="btn-ghost" (click)="editing.set(false)">{{ t('Cancel') }}</button>
          </div>
        </form>
      }
    }
  `,
})
export class UseSoonReminderComponent implements OnInit {
  private http = inject(HttpClient);
  readonly r = signal<Reminder | null>(null);
  readonly editing = signal(false);
  readonly t = t;
  readonly error = signal<string | null>(null);
  on = false;
  at = '16:00';
  lang: Reminder['lang'] = null;

  ngOnInit(): void {
    this.http.get<Reminder>('/api/shopping/reminder').subscribe({ next: (r) => this.r.set(r), error: () => undefined });
  }

  /** "4:00 PM" from "16:00". */
  clock(at: string): string {
    const [h, m] = at.split(':').map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  }

  edit(): void {
    const r = this.r()!;
    // Opened to set it up or change it: on, unless unticked here.
    this.on = true; this.at = r.at; this.lang = r.lang; this.error.set(null);
    this.editing.set(true);
  }

  save(): void {
    this.http.put<Reminder>('/api/shopping/reminder', { on: this.on, at: this.at, lang: this.lang }).subscribe({
      next: (r) => { this.r.set(r); this.editing.set(false); },
      error: (e) => this.error.set(e?.error?.error ?? t('It couldn’t be saved. Try again.')),
    });
  }
}
