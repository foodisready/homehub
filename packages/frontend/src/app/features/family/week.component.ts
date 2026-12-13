import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { WEEKDAYS, askedLine, clockOf, morningText, personLine, type NoteSettings, type Week } from './week-logic';

/**
 * This week, on the Family page: for each person with a daily check-in, when they were up each morning, their usual
 * time, and a run of late mornings called out; the reminders answered and the tai chi done. Admins can have it sent
 * to the family once a week. Read from what HomeHub already keeps (backend family/week.ts).
 */
@Component({
  selector: 'app-family-week',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styles: [`
    .person + .person { margin-top: 1.1rem; padding-top: 1rem; border-top: 1px solid var(--border); }
    .person h3 { margin: 0; font-size: 1rem; }
    .days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.35rem; margin: 0.6rem 0; }
    .day { border-radius: 8px; background: var(--bg); padding: 0.4rem 0.2rem; text-align: center; font-size: 0.78rem; line-height: 1.3; }
    .day b { display: block; font-weight: 600; color: var(--text-muted); font-size: 0.72rem; }
    .day.late { background: rgba(245, 158, 11, 0.18); }
    .day.none { background: rgba(239, 68, 68, 0.15); }
    .day.off { opacity: 0.55; }
    .line { font-size: 0.9rem; margin: 0.3rem 0 0; }
    .line.warn { color: #b45309; font-weight: 600; }
    :host-context(.dark) .line.warn, :host-context([data-theme='dark']) .line.warn { color: #fbbf24; }
    .muted { color: var(--text-muted); font-size: 0.86rem; }
    ul { margin: 0.3rem 0 0; padding-left: 1.1rem; font-size: 0.9rem; line-height: 1.6; }
    h4 { margin: 1.1rem 0 0.2rem; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
    .wk-note { margin-top: 1.1rem; padding-top: 0.9rem; border-top: 1px solid var(--border); font-size: 0.9rem; }
    .wk-note .tick { display: flex; align-items: center; gap: 0.55rem; margin: 0; font-weight: 600; }
    .wk-note .tick input { width: 1.15rem; height: 1.15rem; margin: 0; flex: none; }
    .wk-note .when { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.6rem; }
    .wk-note .when select, .wk-note .when input { width: auto; min-height: 36px; margin: 0; }
    .wk-note .when label { display: inline-flex; align-items: center; gap: 0.4rem; margin: 0; }
    .wk-note .when button { min-height: 36px; margin-left: auto; }
  `],
  template: `
    @if (week(); as w) {
      @for (p of w.people; track p.checkinId) {
        <div class="person">
          <h3>{{ p.name }}</h3>
          <div class="days" role="list" [attr.aria-label]="'Mornings this week for ' + p.name">
            @for (m of p.mornings; track m.day) {
              @let t = morning(m);
              <div role="listitem" [class]="'day ' + t.tone" [title]="m.what ?? ''"><b>{{ weekday(m.weekday) }}</b>{{ t.text }}</div>
            }
          </div>
          @let l = line(p);
          <p [class]="'line ' + l.tone">{{ l.text }}</p>
          @if (asked(p); as a) { <p class="line muted">{{ a }}</p> }
        </div>
      } @empty {
        <p class="muted">Set up a daily check-in above, and this shows when each person was up each morning, and anything different about the week.</p>
      }
      @if (w.movement.length) {
        <h4>Tai chi</h4>
        <ul>@for (t of w.movement; track t.id) { <li>{{ t.name ? t.name + ': ' : '' }}{{ t.routineName }}, done on {{ t.done }} of {{ t.asked }} days</li> }</ul>
      }
      @if (w.reminders.length) {
        <h4>Reminders that ask back</h4>
        <ul>@for (r of w.reminders; track r.id) { <li>“{{ r.text }}”: yes on {{ r.yes }} of {{ r.asked }} days{{ r.noAnswer ? ', no answer on ' + r.noAnswer : '' }}</li> }</ul>
      }
      @if (w.sos) { <p class="line warn">Calls for help this week: {{ w.sos }}</p> }
      @if (admin() && w.people.length) {
        <div class="wk-note">
          <label class="tick"><input type="checkbox" [ngModel]="w.note.enabled" (ngModelChange)="save({ enabled: $event })" /> Send this to the family each week</label>
          <div class="when">
            <select [ngModel]="w.note.day" (ngModelChange)="save({ day: +$event })" aria-label="Day">
              @for (d of weekdays; track $index) { <option [value]="$index">{{ d }}s</option> }
            </select>
            <label>at <input type="time" [ngModel]="w.note.at" (ngModelChange)="$event && save({ at: $event })" /></label>
            <button type="button" class="btn-ghost" (click)="send()" [disabled]="sending()">Send it now</button>
          </div>
          @if (result()) { <p class="muted" aria-live="polite" style="margin:0.4rem 0 0">{{ result() }}</p> }
        </div>
        <p class="muted" style="margin-top:0.4rem">It goes to the same phones and email as the check-in alerts{{ w.note.enabled ? ', ' + weekdays[w.note.day] + 's at ' + clock(w.note.at) : '' }}.</p>
      }
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
})
export class FamilyWeekComponent {
  private readonly http = inject(HttpClient);
  readonly admin = input(false);
  readonly week = signal<Week | null>(null);
  readonly sending = signal(false);
  readonly result = signal('');
  readonly weekdays = WEEKDAYS;
  readonly morning = morningText;
  readonly line = personLine;
  readonly asked = askedLine;
  readonly clock = clockOf;

  constructor() { this.load(); }

  weekday(d: number): string { return WEEKDAYS[d].slice(0, 3); }

  load(): void {
    this.http.get<Week>('/api/family/week').subscribe({ next: (w) => this.week.set(w) });
  }

  save(change: Partial<NoteSettings>): void {
    this.http.put<NoteSettings>('/api/family/week/note', change).subscribe({
      next: (note) => this.week.update((w) => (w ? { ...w, note } : w)),
      error: () => this.result.set('Couldn’t save that'),
    });
  }

  send(): void {
    this.sending.set(true); this.result.set('');
    this.http.post<{ sent: boolean }>('/api/family/week/note/send', {}).subscribe({
      next: (r) => { this.sending.set(false); this.result.set(r.sent ? 'Sent' : 'Nothing to send yet'); },
      error: () => { this.sending.set(false); this.result.set('Couldn’t send it'); },
    });
  }
}
