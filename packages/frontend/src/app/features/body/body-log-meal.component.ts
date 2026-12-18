import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CloseXComponent } from '../../shared/close-x.component';
import type { Person } from './body-logic';
import { FoodSizesComponent } from './body-food-sizes.component';
import { MealPhotoComponent } from './body-meal-photo.component';
import { MEALS, foodsAnswer, gramsText, mealNow, mealText, type FillDay, type FillItem, type Size, type Wellbeing } from './wellbeing-logic';

/**
 * Log a meal (docs/WELLBEING_PLAN.md, part 2): today's breakfast, lunch or dinner as it's eaten, the one it probably
 * is now picked. A photo (read by Claude, checked and saved in one go, with its fruit and veg and drinks) or the
 * foods tapped; a meal already logged is added to. Saved to today as Fill in a day does.
 */
@Component({
  selector: 'app-body-log-meal',
  standalone: true,
  imports: [CloseXComponent, FoodSizesComponent, MealPhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 480px; }
    .tabs { display: flex; gap: 0.4rem; margin: 0.2rem 0 0.8rem; }
    .tabs button { flex: 1; min-height: 44px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-weight: 650; font-size: 0.88rem; }
    .tabs small { display: block; font-size: 0.7rem; font-weight: 500; opacity: 0.8; }
    .tabs button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    .had { margin: 0 0 0.7rem; font-size: 0.84rem; color: var(--text-muted); }
    .opts { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .opts button { min-height: 44px; padding: 0.4rem 0.8rem; border-radius: 14px; border: 1px solid var(--border); text-align: left;
      background: var(--bg); color: var(--text); font-weight: 650; font-size: 0.88rem; }
    .opts .serving { display: block; font-size: 0.72rem; font-weight: 500; opacity: 0.75; margin: 0.05rem 0 0; }
    .opts button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    .foot { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.7rem; flex-wrap: wrap; }
    .done { min-height: 44px; padding: 0 1.2rem; border-radius: 999px; border: 0; background: var(--accent); color: #fff; font-weight: 700; }
    .done:disabled { opacity: 0.45; }
    .sum { font-size: 0.84rem; color: var(--text-muted); }
    .lead { color: var(--text-muted); font-size: 0.86rem; }
    .err { color: var(--red); font-size: 0.85rem; margin: 0.5rem 0 0; }
  `],
  template: `
    <div class="popup-overlay" (click)="closed.emit()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="log-title" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <div class="form-head"><h2 id="log-title">Log a meal</h2></div>
        @if (data(); as d) {
          @if (item(d); as it) {
            <div class="tabs" role="group" aria-label="Which meal">
              @for (m of meals(d); track m.id) {
                <button type="button" [attr.aria-pressed]="m.id === mealId()" (click)="pickMeal(d, m.id)">{{ m.label }}@if (isLogged(d, m.id)) {<small>logged</small>}</button>
              }
            </div>
            @if (it.answer) { <p class="had">Logged: {{ it.answerText }}. Anything you add goes with it.</p> }
            @for (id of [it.id]; track id) {
              <app-meal-photo [personId]="person().id" [usual]="it.usual ?? []" [day]="d.day" [choices]="it.choices" [picked]="picked()" [sizes]="sizes()"
                (changed)="picked.set($event.picked); sizes.set($event.sizes)" (saved)="data.set($event.day); changed.emit($event.wellbeing)" (saveMeal)="save(it, $event)" />
            }
            <div class="opts" role="group" [attr.aria-label]="it.text">
              @for (c of it.choices; track c.key) {
                <button type="button" [attr.aria-pressed]="picked().has(c.key)" (click)="pick(c.key)">{{ c.label }}@if (c.serving) {<small class="serving">{{ c.serving }}</small>}</button>
              }
            </div>
            <app-food-sizes [choices]="it.choices" [picked]="picked()" [chosen]="sizes()" (changed)="sizes.set($event)" />
            <div class="foot">
              <button type="button" class="done" [disabled]="!picked().size || busy()" (click)="save(it, foods())">Save</button>
              <span class="sum" aria-live="polite">{{ grams(it) }}</span>
            </div>
          } @else {
            <p class="lead">Your goal doesn’t ask about meals.</p>
          }
        } @else if (!error()) {
          <p class="lead">Loading…</p>
        }
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      </div>
    </div>
  `,
})
export class BodyLogMealComponent implements OnInit {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  /** Home's today. */
  readonly day = input.required<string>();
  readonly closed = output<void>();
  readonly changed = output<Wellbeing>();
  /** Saved: "Lunch: Eggs, Fish · about 30 g", for the page to say. */
  readonly logged = output<string>();

  readonly data = signal<FillDay | null>(null);
  readonly mealId = signal(mealNow(new Date()));
  readonly picked = signal<ReadonlySet<string>>(new Set());
  readonly sizes = signal<Partial<Record<string, Size>>>({});
  readonly busy = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    this.http.get<FillDay>(`/api/body/people/${this.person().id}/wellbeing/days/${this.day()}`).subscribe({
      next: (d) => { this.data.set(d); this.pickMeal(d, this.mealId()); },
      error: (e) => this.error.set(e.error?.error ?? 'That didn’t load. Try again.'),
    });
  }

  meals(d: FillDay) { return MEALS.filter((m) => d.items.some((i) => i.id === m.id)); }
  item(d: FillDay): FillItem | undefined { return d.items.find((i) => i.id === this.mealId()) ?? d.items.find((i) => i.topic === 'protein'); }
  isLogged(d: FillDay, id: string): boolean { return !!d.items.find((i) => i.id === id)?.answer; }

  /** A meal's foods so far, to add to ("Not really" starts empty). */
  pickMeal(d: FillDay, id: string): void {
    const it = d.items.find((i) => i.id === id) ?? d.items.find((i) => i.topic === 'protein');
    if (!it) return;
    this.mealId.set(it.id);
    const foods = it.answer?.['foods'];
    this.picked.set(new Set(Array.isArray(foods) ? foods as string[] : []));
    this.sizes.set((it.answer?.['sizes'] as Partial<Record<string, Size>> | undefined) ?? {});
  }

  pick(key: string): void {
    const next = new Set(this.picked());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.picked.set(next);
  }

  foods() { return foodsAnswer(this.picked(), this.sizes()); }
  grams(it: FillItem): string { return mealText(gramsText(it.choices, this.picked(), this.sizes()), it.aim); }

  save(it: FillItem, answer: Record<string, unknown>): void {
    this.busy.set(true);
    this.error.set('');
    this.http.put<{ day: FillDay; wellbeing: Wellbeing }>(`/api/body/people/${this.person().id}/wellbeing/days/${this.day()}/${it.id}`, { answer }).subscribe({
      next: (r) => {
        this.busy.set(false);
        const saved = r.day.items.find((i) => i.id === it.id);
        const meal = MEALS.find((m) => m.id === it.id)?.label ?? 'Meal';
        this.changed.emit(r.wellbeing);
        this.logged.emit(`${meal}: ${saved?.answerText ?? ''}`);
        this.closed.emit();
      },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }
}
