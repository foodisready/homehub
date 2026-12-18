import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CloseXComponent } from '../../shared/close-x.component';
import type { Person } from './body-logic';
import { FoodSizesComponent } from './body-food-sizes.component';
import { MealPhotoComponent } from './body-meal-photo.component';
import { SLEEP_HOURS, answerFor, choiceOf, fillDayName, fillGroups, foodsAnswer, gramsText, mealText, withHours, type FillDay, type FillItem, type Size, type Wellbeing } from './wellbeing-logic';

/**
 * Filling in a day by hand (docs/WELLBEING_PLAN.md, part 2): today, yesterday or the day before, with the same small
 * questions as the daily one, about that day. Tap a question to answer or change it; each answer saves as it's
 * tapped (foods with Done). What's filled in counts in "This week", and the daily question doesn't ask it again.
 */
@Component({
  selector: 'app-body-fill',
  standalone: true,
  imports: [CloseXComponent, FoodSizesComponent, MealPhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 480px; }
    .lead { color: var(--text-muted); font-size: 0.86rem; margin: 0.1rem 0 0.8rem; line-height: 1.45; }
    .tabs { display: flex; gap: 0.4rem; margin-bottom: 0.8rem; }
    .tabs button { flex: 1; min-height: 40px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-weight: 650; font-size: 0.86rem; }
    .tabs small { display: block; font-size: 0.7rem; font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
    h3 { margin: 0.9rem 0 0.15rem; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); font-weight: 650; }
    .tabs button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    li { border-top: 1px solid var(--border); }
    .row { width: 100%; display: flex; justify-content: space-between; gap: 0.75rem; align-items: center; min-height: 48px; padding: 0.4rem 0;
      background: none; border: 0; color: var(--text); text-align: left; font-size: 0.92rem; }
    .row span:last-child { color: var(--text-muted); font-size: 0.84rem; text-align: right; }
    .row .set { color: var(--accent); font-weight: 650; }
    .open { padding: 0.1rem 0 0.8rem; }
    .hint { margin: 0 0 0.55rem; font-size: 0.82rem; color: var(--text-muted); line-height: 1.4; }
    .hours-q { margin: 0.7rem 0 0.4rem; }
    .opts { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .opts button { min-height: 44px; min-width: 44px; padding: 0.3rem 0.8rem; border-radius: 999px; border: 1px solid var(--border);
      background: var(--bg); color: var(--text); font-weight: 650; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
    .opts .serving { display: block; font-size: 0.72rem; font-weight: 500; opacity: 0.75; margin: 0.05rem 0 0; }
    .opts:has(.serving) button { border-radius: 14px; text-align: left; padding-top: 0.4rem; padding-bottom: 0.4rem; }
    .opts button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    .foot { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.6rem; flex-wrap: wrap; }
    .done { min-height: 40px; padding: 0 1.1rem; border-radius: 999px; background: var(--accent); color: #fff; font-weight: 700; }
    .done:disabled { opacity: 0.45; }
    .plain { min-height: 36px; padding: 0 0.6rem; background: none; border: 0; color: var(--text-muted); font-size: 0.82rem; font-weight: 600; }
    .sum { font-size: 0.84rem; color: var(--text-muted); }
    .err { color: var(--red); font-size: 0.85rem; margin: 0.5rem 0 0; }
  `],
  template: `
    <div class="popup-overlay" (click)="closed.emit()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="fill-title" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <div class="form-head"><h2 id="fill-title">Fill in a day</h2></div>
        <p class="lead">Today and the two days before. Answer what you remember: each one counts in This week.</p>
        @if (data(); as d) {
          <div class="tabs" role="group" aria-label="Day">
            @for (day of d.days; track day) {
              <button type="button" [attr.aria-pressed]="day === d.day" (click)="load(day)">{{ name(day, d.days) }}@if (count(d, day); as c) {<small>{{ c.answered }} of {{ c.of }}</small>}</button>
            }
          </div>
          @for (g of groups(d.items); track g.title) {
          <h3>{{ g.title }}</h3>
          <ul>
            @for (it of g.items; track it.id) {
              <li>
                <button type="button" class="row" [attr.aria-expanded]="openId() === it.id" (click)="toggleOpen(it)">
                  <span>{{ it.text }}</span>
                  <span [class.set]="!!it.answer">{{ it.answer ? it.answerText : 'Add' }}</span>
                </button>
                @if (openId() === it.id) {
                  <div class="open">
                    @if (it.hint) { <p class="hint">{{ it.hint }}</p> }
                    @if (it.kind === 'foods') {
                      @if (it.topic === 'protein') {
                        <app-meal-photo [personId]="person().id" [choices]="it.choices" [picked]="picked()" [sizes]="sizes()" [canAddPlants]="!!vegItem(d)"
                          (changed)="picked.set($event.picked); sizes.set($event.sizes)" (addPlants)="addPlants(d, $event)" />
                      }
                      <div class="opts" role="group" [attr.aria-label]="it.text">
                        @for (c of it.choices; track c.key) {
                          <button type="button" [attr.aria-pressed]="picked().has(c.key)" (click)="pick(c.key)">{{ c.label }}@if (c.serving) {<small class="serving">{{ c.serving }}</small>}</button>
                        }
                      </div>
                      @if (it.topic === 'protein') {
                        <app-food-sizes [choices]="it.choices" [picked]="picked()" [chosen]="sizes()" (changed)="sizes.set($event)" />
                      }
                      <div class="foot">
                        <button type="button" class="done" [disabled]="!picked().size || busy()" (click)="save(it, foods())">Done</button>
                        <button type="button" class="plain" [disabled]="busy()" (click)="save(it, { none: true })">Not really</button>
                        @if (it.topic === 'protein') { <span class="sum">{{ grams(it) }}</span> }
                      </div>
                    } @else {
                      <div class="opts" role="group" [attr.aria-label]="it.text">
                        @for (c of it.choices; track c.key) {
                          <button type="button" [disabled]="busy()" [attr.aria-pressed]="chosen(it) === c.key" (click)="save(it, answer(it, c.key))">{{ c.label }}</button>
                        }
                      </div>
                      @if (it.kind === 'sleep' && it.answer) {
                        <p class="hint hours-q">About how many hours? If you know.</p>
                        <div class="opts" role="group" aria-label="Hours of sleep">
                          @for (o of hours; track o.h) {
                            <button type="button" [disabled]="busy()" [attr.aria-pressed]="it.answer['hours'] === o.h" (click)="save(it, withHours(it.answer, o.h))">{{ o.label }}</button>
                          }
                        </div>
                      }
                    }
                    @if (it.answer) { <div class="foot"><button type="button" class="plain" [disabled]="busy()" (click)="save(it, null)">Clear</button></div> }
                  </div>
                }
              </li>
            }
          </ul>
          }
        } @else if (!error()) {
          <p class="lead">Loading…</p>
        }
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      </div>
    </div>
  `,
})
export class BodyFillComponent implements OnInit {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  /** The day to open on. */
  readonly day = input.required<string>();
  readonly closed = output<void>();
  /** Something was filled in: the well-being with this week's ring as it is now. */
  readonly changed = output<Wellbeing>();

  readonly data = signal<FillDay | null>(null);
  readonly openId = signal<string | null>(null);
  readonly picked = signal<ReadonlySet<string>>(new Set());
  readonly sizes = signal<Partial<Record<string, Size>>>({});
  readonly busy = signal(false);
  readonly error = signal('');

  readonly name = fillDayName;

  ngOnInit(): void { this.load(this.day()); }

  load(day: string): void {
    this.error.set('');
    this.openId.set(null);
    this.http.get<FillDay>(`/api/body/people/${this.person().id}/wellbeing/days/${day}`).subscribe({
      next: (d) => this.data.set(d),
      error: (e) => this.error.set(e.error?.error ?? 'That didn’t load. Try again.'),
    });
  }

  toggleOpen(it: FillItem): void {
    const open = this.openId() === it.id ? null : it.id;
    this.openId.set(open);
    const foods = it.answer?.['foods'];
    this.picked.set(new Set(open && Array.isArray(foods) ? foods as string[] : []));
    this.sizes.set(open ? (it.answer?.['sizes'] as Partial<Record<string, Size>> | undefined) ?? {} : {});
  }

  pick(key: string): void {
    const next = new Set(this.picked());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.picked.set(next);
  }

  grams(it: FillItem): string { return mealText(gramsText(it.choices, this.picked(), this.sizes()), it.aim); }
  readonly groups = fillGroups<FillItem>;
  count(d: FillDay, day: string) { return d.counts?.find((c) => c.day === day); }
  foods() { return foodsAnswer(this.picked(), this.sizes()); }
  chosen(it: FillItem): string | null { return choiceOf(it.answer); }
  /** A tap's answer; a sleep answer keeps the hours already given. */
  answer(it: FillItem, key: string) {
    const a = answerFor(it.kind, key);
    return it.kind === 'sleep' && typeof it.answer?.['hours'] === 'number' ? { ...a, hours: it.answer['hours'] } : a;
  }
  readonly hours = SLEEP_HOURS;
  readonly withHours = withHours;

  vegItem(d: FillDay): FillItem | undefined { return d.items.find((i) => i.topic === 'veg'); }

  /** Fruit and veg from a meal photo, added to the day's count (up to its most). The meal stays open to finish. */
  addPlants(d: FillDay, n: number): void {
    const veg = this.vegItem(d);
    if (!veg) return;
    const had = typeof veg.answer?.['n'] === 'number' ? veg.answer['n'] as number : 0;
    const open = this.openId();
    this.save(veg, { n: Math.min(veg.max ?? 8, had + n) }, open);
  }

  save(it: FillItem, answer: Record<string, unknown> | null, keepOpen: string | null = null): void {
    const d = this.data();
    if (!d) return;
    this.busy.set(true);
    this.error.set('');
    this.http.put<{ day: FillDay; wellbeing: Wellbeing }>(`/api/body/people/${this.person().id}/wellbeing/days/${d.day}/${it.id}`, { answer }).subscribe({
      next: (r) => { this.busy.set(false); this.data.set(r.day); this.openId.set(keepOpen ?? (it.kind === 'sleep' && answer ? it.id : null)); this.changed.emit(r.wellbeing); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }
}
