import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Person } from './body-logic';
import { FoodSizesComponent } from './body-food-sizes.component';
import { MealPhotoComponent } from './body-meal-photo.component';
import { ACTIVITY_MINUTES, SLEEP_HOURS, activityAnswer, activityAsking, answerFor, toggleActivity, type ActivityPicks, foodsAnswer, gramsText, mealText, withHours, type Answered, type Question, type Size, type Today, type Wellbeing } from './wellbeing-logic';

/**
 * Today's question on the Body page (docs/WELLBEING_PLAN.md, part 2): one tap to answer, foods tapped then Done,
 * "Skip today" to stop. After an answer it shows what HomeHub made of it, and "One more?" for the next (three a day
 * at most). Never a form: one question at a time.
 */
@Component({
  selector: 'app-body-question',
  standalone: true,
  imports: [FoodSizesComponent, MealPhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .card { padding: 1rem 1.15rem; margin-bottom: 0.9rem; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--border)); }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .skip { min-height: 36px; padding: 0 0.6rem; background: none; color: var(--text-muted); font-size: 0.82rem; font-weight: 600; }
    .q { margin: 0.35rem 0 0.75rem; font-size: 1.12rem; font-weight: 700; line-height: 1.35; }
    .q.with-hint { margin-bottom: 0.25rem; }
    .hint { margin: 0 0 0.75rem; font-size: 0.84rem; color: var(--text-muted); line-height: 1.4; }
    .opts { display: flex; flex-wrap: wrap; gap: 0.45rem; }
    .opts button { min-height: 48px; min-width: 48px; padding: 0.35rem 0.85rem; border-radius: 999px; border: 1px solid var(--border);
      background: var(--bg); color: var(--text); font-weight: 650; font-size: 0.92rem; }
    .opts .serving { display: block; font-size: 0.72rem; font-weight: 500; opacity: 0.75; margin: 0.05rem 0 0; }
    .opts:has(.serving) button { border-radius: 14px; text-align: left; padding-top: 0.4rem; padding-bottom: 0.4rem; }
    .opts button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    .opts small { font-weight: 500; opacity: 0.75; margin-left: 0.25rem; }
    .num button { min-width: 48px; padding: 0 0.5rem; font-variant-numeric: tabular-nums; }
    .foot { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.75rem; flex-wrap: wrap; }
    .done { min-height: 44px; padding: 0 1.2rem; border-radius: 999px; background: var(--accent); color: #fff; font-weight: 700; }
    .done:disabled { opacity: 0.45; }
    .sum { font-size: 0.86rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .said { margin: 0.35rem 0 0; font-size: 0.98rem; line-height: 1.45; }
    .said b { font-weight: 700; }
    .more { margin-top: 0.7rem; min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--accent); font-weight: 650; }
    .hours-q { margin: 0.75rem 0 0.4rem; font-size: 0.86rem; color: var(--text-muted); }
    .err { color: var(--red); font-size: 0.85rem; margin: 0.5rem 0 0; }
  `],
  template: `
    @if (q(); as q) {
      <section class="card" aria-label="Today's question">
        <div class="top"><h2>Today’s question</h2><button type="button" class="skip" (click)="skip(q)" [disabled]="busy()">Skip today</button></div>
        @if (q.activity; as act) {
          <p class="q with-hint">{{ act.text }}</p>
          <p class="hint">{{ act.hint }}</p>
          <div class="opts" role="group" [attr.aria-label]="act.text">
            @for (c of act.choices; track c.key) {
              <button type="button" [attr.aria-pressed]="c.key in acts()" (click)="tapActivity(act, c.key)">{{ c.label }}@if (acts()[c.key]) {<small>{{ minutesText(acts()[c.key]!) }}</small>}</button>
            }
            <button type="button" [attr.aria-pressed]="rest()" (click)="tapRest()">{{ act.rest }}</button>
          </div>
          @if (asking(); as a) {
            <p class="hours-q">{{ a.ask }}</p>
            <div class="opts num" role="group" [attr.aria-label]="a.ask">
              @for (n of minutes; track n) {
                <button type="button" (click)="setMinutes(a.key, n)">{{ minutesText(n) }}</button>
              }
            </div>
          }
          <div class="foot">
            <button type="button" class="done" [disabled]="(!rest() && !activityReady()) || busy()" (click)="sendActivity(q)">Done</button>
          </div>
        } @else {
        <p class="q" [class.with-hint]="!!q.hint">{{ q.text }}</p>
        @if (q.hint) { <p class="hint">{{ q.hint }}</p> }
        @if (q.kind === 'foods') {
          @if (q.topic === 'protein') {
            @for (id of [q.id]; track id) {
              <app-meal-photo [personId]="person().id" [usual]="q.usual ?? []" [day]="q.day" [choices]="q.choices" [picked]="picked()" [sizes]="sizes()"
                (changed)="picked.set($event.picked); sizes.set($event.sizes)" (saved)="answered.emit($event.wellbeing)" (saveMeal)="send(q, $event)" (noted)="photoNote.set($event)" />
            }
          }
          <div class="opts" role="group" [attr.aria-label]="q.text">
            @for (c of q.choices; track c.key) {
              <button type="button" [attr.aria-pressed]="picked().has(c.key)" (click)="toggle(c.key)">{{ c.label }}@if (c.serving) {<small class="serving">{{ c.serving }}</small>}</button>
            }
          </div>
          @if (q.topic === 'protein') {
            <app-food-sizes [choices]="q.choices" [picked]="picked()" [chosen]="sizes()" (changed)="sizes.set($event)" />
          }
          <div class="foot">
            <button type="button" class="done" [disabled]="!picked().size || busy()" (click)="send(q, foods())">Done</button>
            <button type="button" class="skip" [disabled]="busy()" (click)="send(q, { none: true })">Not really</button>
            <span class="sum" aria-live="polite">{{ grams() }}</span>
          </div>
        } @else {
          <div class="opts" [class.num]="q.kind === 'count' || q.kind === 'minutes'" role="group" [attr.aria-label]="q.text">
            @for (c of q.choices; track c.key) {
              <button type="button" [disabled]="busy()" (click)="send(q, answer(q, c.key))">{{ c.label }}@if (q.kind === 'minutes' && c.key !== '0') {<small>min</small>}</button>
            }
          </div>
        }
        }
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      </section>
    } @else if (last(); as a) {
      <section class="card" aria-label="Today's question">
        <h2>Today’s question</h2>
        <p class="said" aria-live="polite"><b>{{ a.answer }}.</b> {{ a.reply }}</p>
        @if (photoNote() && a.topic === 'protein') { <p class="hint">{{ photoNote() }}</p> }
        @if (a.topic === 'sleep') {
          <p class="hours-q">About how many hours? If you know.</p>
          <div class="opts num" role="group" aria-label="Hours of sleep">
            @for (o of hours; track o.h) {
              <button type="button" [disabled]="busy()" [attr.aria-pressed]="a.value['hours'] === o.h" (click)="addHours(a, o.h)">{{ o.label }}</button>
            }
          </div>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
        }
        @if (today().question) { <button type="button" class="more" (click)="more.set(true); photoNote.set('')">One more?</button> }
        @if (today().skipped) { <button type="button" class="more" [disabled]="busy()" (click)="unskip()">Ask me after all</button> }
      </section>
    } @else if (today().skipped) {
      <section class="card" aria-label="Today's question">
        <h2>Today’s question</h2>
        <p class="said">Skipped for today.</p>
        <button type="button" class="more" [disabled]="busy()" (click)="unskip()">Ask me after all</button>
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      </section>
    }
  `,
})
export class BodyQuestionComponent {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  readonly today = input.required<Today>();
  readonly answered = output<Wellbeing>();

  readonly picked = signal<ReadonlySet<string>>(new Set());
  readonly sizes = signal<Partial<Record<string, Size>>>({});
  readonly busy = signal(false);
  readonly error = signal('');
  /** "One more?" was tapped: the next question shows instead of the last answer. */
  readonly more = signal(false);
  /** "What did you do yesterday?": things tapped, with their minutes; or a rest day. */
  readonly acts = signal<ActivityPicks>({});
  readonly rest = signal(false);
  readonly minutes = ACTIVITY_MINUTES;
  readonly asking = computed(() => {
    const act = this.q()?.activity;
    return act ? activityAsking(this.acts(), act) : null;
  });
  readonly activityReady = computed(() => activityAnswer(this.acts()) !== null);
  /** Fruit and veg and drinks a meal photo added to the day, said under the meal's answer. */
  readonly photoNote = signal('');

  /** The question to show: the first of the day, or the next once "One more?" is tapped. */
  readonly q = computed(() => {
    const t = this.today();
    return t.question && (!t.answered.length || this.more()) ? t.question : null;
  });
  readonly last = computed(() => this.today().answered.at(-1) ?? null);
  readonly grams = computed(() => {
    const q = this.q();
    return q?.topic === 'protein' ? mealText(gramsText(q.choices, this.picked(), this.sizes()), q.aim) : '';
  });

  toggle(key: string): void {
    const next = new Set(this.picked());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.picked.set(next);
  }

  tapActivity(act: NonNullable<Question['activity']>, key: string): void {
    this.rest.set(false);
    this.acts.set(toggleActivity(this.acts(), act, key));
  }
  tapRest(): void { this.rest.set(!this.rest()); this.acts.set({}); }
  setMinutes(key: string, n: number): void { this.acts.set({ ...this.acts(), [key]: n }); }
  minutesText(n: number): string { return n >= 90 ? '90+ min' : `${n} min`; }
  sendActivity(q: Question): void {
    const a = this.rest() ? {} : activityAnswer(this.acts());
    if (a) this.send(q, { activity: a });
  }

  answer(q: Question, key: string) { return answerFor(q.kind, key); }
  foods() { return foodsAnswer(this.picked(), this.sizes()); }

  skip(q: Question): void { this.send(q, { skipped: true }); }

  readonly hours = SLEEP_HOURS;

  /** Hours added to a sleep answer just given (answering again changes it); the same again takes them off. */
  addHours(a: Answered, h: number): void {
    this.post(a.questionId, withHours(a.value, h), false);
  }

  /** Takes back "Skip today". */
  unskip(): void {
    this.busy.set(true);
    this.error.set('');
    this.http.delete<Wellbeing>(`/api/body/people/${this.person().id}/wellbeing/skip`).subscribe({
      next: (w) => { this.busy.set(false); this.more.set(true); this.answered.emit(w); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t work. Try again.'); },
    });
  }

  send(q: Question, answer: Record<string, unknown>): void { this.post(q.id, answer, true); }

  private post(questionId: string, answer: Record<string, unknown>, fresh: boolean): void {
    this.busy.set(true);
    this.error.set('');
    const via = new URLSearchParams(location.search).has('ask') ? 'push' : 'app';
    this.http.post<Wellbeing>(`/api/body/people/${this.person().id}/wellbeing/answers`, { questionId, answer, via }).subscribe({
      next: (w) => { this.busy.set(false); if (fresh) { this.picked.set(new Set()); this.sizes.set({}); this.acts.set({}); this.rest.set(false); this.more.set(false); } this.answered.emit(w); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }
}
