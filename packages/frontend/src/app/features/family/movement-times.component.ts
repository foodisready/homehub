import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import {
  WEEK_ORDER, WEEKDAY_NAMES, daysIn, nextTime, todayLine, ui, type Lang, type MovementData, type MovementTime, type UiWord, type VoiceLang,
} from './movement-logic';

/** Languages as listed everywhere in HomeHub: English, then Cantonese, Mandarin and Vietnamese, each in its own words. */
const LANGUAGE_NAMES: Record<VoiceLang, string> = { en: 'English', yue: '粵語', zh: '普通话', vi: 'Tiếng Việt' };
const ORDER: VoiceLang[] = ['en', 'yue', 'zh', 'vi'];

/**
 * Tai chi times (backend family/movement/times.ts), in the tai chi section: a speaker asks someone at a set time if
 * they'd like to start, and leads the routine on a yes. Listed with how today's went, and added, changed, turned off
 * or deleted here. On the wall display (`wall`) only listed, with the next one: changes are made on the Family page.
 */
@Component({
  selector: 'app-movement-times',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    @if (wall()) {
      @if (next(); as n) {
        <p class="mt-next">⏰ {{ t('nextTime', { when: whenText(n.at) }) }} · {{ n.time.name ? n.time.name + ' · ' : '' }}{{ routineName(n.time.routine) }} · {{ n.time.speaker }}</p>
      }
      @for (x of todayLines(); track x.id) { <p class="mt-today">{{ x.text }}</p> }
    } @else {
      <h3 class="mt-head">{{ t('times') }}</h3>
      <p class="mt-about">{{ t('timesAbout') }}</p>
      @if (times().length) {
        <ul class="mt-list">
          @for (x of times(); track x.id) {
            <li [class.off]="!x.enabled">
              <span class="mt-when">{{ clock(x.at) }}<small>{{ days(x.days) }}</small></span>
              <span class="mt-what">
                {{ x.name ? x.name + ' · ' : '' }}{{ routineName(x.routine) }}
                <small>{{ x.speaker }} · {{ langName(x.lang) }}{{ x.enabled ? '' : ' · ' + t('off') }}</small>
                @if (line(x); as l) { <small class="mt-status">{{ l }}</small> }
              </span>
              <span class="mt-acts">
                <button type="button" (click)="toggle(x)">{{ x.enabled ? t('turnOff') : t('turnOn') }}</button>
                <button type="button" (click)="edit(x)">{{ t('edit') }}</button>
              </span>
            </li>
          }
        </ul>
      } @else if (!formOpen()) {
        <p class="mt-empty">{{ t('noTimes') }}</p>
      }

      @if (formOpen()) {
        <form class="mt-form" (submit)="$event.preventDefault(); save()">
          <label class="mt-f wide">{{ t('who') }}
            <input [(ngModel)]="name" name="name" maxlength="40" [placeholder]="t('whoExample')" />
          </label>
          <label class="mt-f">{{ t('at') }}
            <input type="time" [(ngModel)]="at" name="at" required />
          </label>
          <label class="mt-f">{{ t('routine') }}
            <select [(ngModel)]="routine" name="routine">
              @for (r of data().routines; track r.id) { <option [value]="r.id">{{ r.name[lang()] }}</option> }
            </select>
          </label>
          <label class="mt-f">{{ t('speakerIs') }}
            <select [(ngModel)]="speaker" name="speaker">
              @for (s of speakerChoices(); track s) { <option [value]="s">{{ s }}</option> }
            </select>
          </label>
          <label class="mt-f">{{ t('language') }}
            <select [(ngModel)]="language" name="language">
              @for (l of languages(); track l) { <option [value]="l">{{ langName(l) }}</option> }
            </select>
          </label>
          <div class="mt-days wide" role="group" [attr.aria-label]="t('days')">
            @for (d of order; track d) {
              <button type="button" class="mt-day" [attr.aria-pressed]="dayList().includes(d)" (click)="toggleDay(d)">{{ dayName(d) }}</button>
            }
          </div>
          @if (error()) { <p class="mt-err wide" role="alert">{{ error() }}</p> }
          <div class="mt-foot wide">
            <button type="submit" class="btn-primary" [disabled]="saving() || !at || !speaker || !dayList().length">{{ editing() ? t('save') : t('addTime') }}</button>
            <button type="button" class="btn-secondary" (click)="close()">{{ t('cancel') }}</button>
            @if (editing()) {
              <button type="button" class="mt-del" (click)="remove()">{{ confirmDelete() ? t('sure') : t('remove') }}</button>
            }
          </div>
        </form>
      } @else if (speakerChoices().length) {
        <button type="button" class="btn-secondary mt-add" (click)="add()">＋ {{ t('addTime') }}</button>
      }
    }
  `,
})
export class MovementTimesComponent {
  private readonly http = inject(HttpClient);
  readonly data = input.required<MovementData>();
  readonly lang = input.required<Lang>();
  readonly wall = input(false);
  readonly changed = output<void>();

  readonly order = WEEK_ORDER;
  readonly times = computed(() => this.data().times ?? []);
  readonly languages = computed(() => ORDER.filter((l) => (this.data().languages ?? ['en']).includes(l)));
  /** The connected speakers, and the one this time is on even if it isn't connected now. */
  readonly speakerChoices = computed(() => {
    const e = this.editing();
    const s = [...this.data().speakers];
    return e && !s.includes(e.speaker) ? [e.speaker, ...s] : s;
  });
  readonly next = computed(() => nextTime(this.times(), new Date()));
  readonly todayLines = computed(() => this.times().flatMap((x) => { const text = this.line(x); return text ? [{ id: x.id, text: `${x.name ? x.name + '：' : ''}${text}` }] : []; }));

  readonly formOpen = signal(false);
  readonly editing = signal<MovementTime | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly confirmDelete = signal(false);
  readonly dayList = signal<number[]>([0, 1, 2, 3, 4, 5, 6]);
  name = '';
  at = '08:30';
  routine = 'tai-chi-8';
  speaker = '';
  language: VoiceLang = 'en';

  t(word: UiWord, values: Record<string, string | number> = {}): string { return ui(word, this.lang(), values); }
  days(d: number[]): string { return daysIn(d, this.lang()); }
  dayName(d: number): string { return WEEKDAY_NAMES[this.lang()][d]; }
  langName(l: VoiceLang): string { return LANGUAGE_NAMES[l]; }
  routineName(id: string): string { return this.data().routines.find((r) => r.id === id)?.name[this.lang()] ?? id; }
  clock(hhmm: string): string {
    const [h, m] = hhmm.split(':').map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString(this.tag(), { hour: 'numeric', minute: '2-digit' });
  }
  line(x: MovementTime): string | null {
    return todayLine(x, this.lang(), (iso) => new Date(iso).toLocaleTimeString(this.tag(), { hour: 'numeric', minute: '2-digit' }));
  }
  whenText(d: Date): string {
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const time = d.toLocaleTimeString(this.tag(), { hour: 'numeric', minute: '2-digit' });
    return sameDay ? time : `${d.toLocaleDateString(this.tag(), { weekday: 'short' })} ${time}`;
  }
  private tag(): string { return ({ en: 'en', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi' } as const)[this.lang()]; }

  add(): void {
    this.editing.set(null);
    this.name = ''; this.at = '08:30'; this.routine = this.data().routines[0]?.id ?? 'tai-chi-8';
    this.speaker = this.data().speakers[0] ?? '';
    const l = this.lang() as VoiceLang;
    this.language = this.languages().includes(l) ? l : this.languages()[0] ?? 'en';
    this.dayList.set([0, 1, 2, 3, 4, 5, 6]);
    this.error.set(''); this.confirmDelete.set(false); this.formOpen.set(true);
  }

  edit(x: MovementTime): void {
    this.editing.set(x);
    this.name = x.name ?? ''; this.at = x.at; this.routine = x.routine; this.speaker = x.speaker; this.language = x.lang;
    this.dayList.set([...x.days]);
    this.error.set(''); this.confirmDelete.set(false); this.formOpen.set(true);
  }

  close(): void { this.formOpen.set(false); this.editing.set(null); this.error.set(''); }

  toggleDay(d: number): void {
    this.dayList.update((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d]));
  }

  save(): void {
    const e = this.editing();
    const body = { name: this.name.trim(), at: this.at, days: this.dayList(), routine: this.routine, speaker: this.speaker, lang: this.language };
    this.saving.set(true); this.error.set('');
    const req = e ? this.http.put<MovementTime>(`/api/family/movement/times/${e.id}`, body) : this.http.post<MovementTime>('/api/family/movement/times', body);
    req.subscribe({
      next: () => { this.saving.set(false); this.close(); this.changed.emit(); },
      error: (err: HttpErrorResponse) => { this.saving.set(false); this.error.set(err.error?.error ?? 'Couldn’t save it'); },
    });
  }

  toggle(x: MovementTime): void {
    this.http.put(`/api/family/movement/times/${x.id}`, { enabled: !x.enabled }).subscribe({ next: () => this.changed.emit() });
  }

  remove(): void {
    const e = this.editing();
    if (!e) return;
    if (!this.confirmDelete()) { this.confirmDelete.set(true); return; }
    this.http.delete(`/api/family/movement/times/${e.id}`).subscribe({ next: () => { this.close(); this.changed.emit(); } });
  }
}
