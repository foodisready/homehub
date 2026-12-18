import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { shrink } from '../shopping/photo';
import { SHARES, fromPhoto, photoPlants, type Choice, type MealReading, type Size } from './wellbeing-logic';

/**
 * A meal from a photo (docs/WELLBEING_PLAN.md, part 2), under the protein foods on today's question and in Fill in a
 * day: Claude says what's on the whole plate, the person says how much of it they ate, and the foods and sizes are
 * filled in for them to check and Done. Fruit and veg on the plate is said too, and in Fill in a day can be added.
 */
@Component({
  selector: 'app-meal-photo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin: 0 0 0.75rem; }
    .take { display: inline-flex; align-items: center; gap: 0.45rem; min-height: 44px; padding: 0 0.95rem; border-radius: 999px;
      border: 1px dashed var(--border); background: transparent; color: var(--accent); font-weight: 650; font-size: 0.88rem; }
    .take svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .box { border: 1px solid var(--border); border-radius: 12px; padding: 0.7rem 0.8rem; }
    .dish { margin: 0; font-weight: 700; font-size: 0.95rem; }
    .seen, .note { margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--text-muted); line-height: 1.4; }
    .ask { margin: 0.65rem 0 0.35rem; font-size: 0.86rem; font-weight: 650; }
    .opts { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .opts button { min-height: 44px; padding: 0 0.85rem; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-weight: 650; font-size: 0.88rem; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.55rem; }
    .plain { min-height: 36px; padding: 0 0.6rem; background: none; border: 0; color: var(--accent); font-size: 0.84rem; font-weight: 650; }
    .privacy { margin: 0.35rem 0 0; font-size: 0.74rem; color: var(--text-muted); }
    .err { color: var(--red); font-size: 0.85rem; margin: 0.4rem 0 0; }
    input { display: none; }
  `],
  template: `
    @switch (step()) {
      @case ('idle') {
        <button type="button" class="take" (click)="picker.click()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
          {{ filled() ? 'Add another dish from a photo' : 'Fill in from a photo' }}
        </button>
        @if (filled(); as f) {
          <p class="note">{{ f }}</p>
        } @else {
          <p class="privacy">Or tap the foods below. The photo goes to Claude to be read, and isn’t kept.</p>
        }
      }
      @case ('reading') {
        <div class="box" aria-live="polite"><p class="dish">Looking at your plate…</p></div>
      }
      @case ('read') {
        @if (reading(); as r) {
          <div class="box">
            <p class="dish">{{ r.dish }}</p>
            @if (r.seen) { <p class="seen">{{ r.seen }}</p> }
            @if (r.foods.length) {
              <p class="ask">How much of it did you eat?</p>
              <div class="opts" role="group" aria-label="How much of it did you eat?">
                @for (s of shares; track s.v) { <button type="button" (click)="use(r, s.v)">{{ s.label }}</button> }
              </div>
            } @else {
              <p class="note">No protein foods seen in it.@if (r.veg + r.fruit) { Fruit and veg: about {{ r.veg + r.fruit }} servings on the plate.}</p>
            }
            <div class="row"><button type="button" class="plain" (click)="reset()">{{ r.foods.length ? 'Not right: tap the foods instead' : 'OK' }}</button></div>
          </div>
        }
      }
    }
    @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
    @if (plants(); as n) {
      @if (canAddPlants()) {
        <div class="row"><button type="button" class="plain" (click)="addPlants.emit(n); plants.set(0)">Add {{ n }} to fruit and veg</button></div>
      }
    }
    <input #picker type="file" accept="image/*" capture="environment" (change)="take($event)" />
  `,
})
export class MealPhotoComponent {
  private http = inject(HttpClient);

  readonly personId = input.required<number>();
  readonly choices = input.required<Choice[]>();
  readonly picked = input.required<ReadonlySet<string>>();
  readonly sizes = input.required<Partial<Record<string, Size>>>();
  /** Fill in a day: fruit and veg from the photo can be added to that day's count. */
  readonly canAddPlants = input(false);
  readonly changed = output<{ picked: Set<string>; sizes: Partial<Record<string, Size>> }>();
  readonly addPlants = output<number>();

  readonly step = signal<'idle' | 'reading' | 'read'>('idle');
  readonly reading = signal<MealReading | null>(null);
  readonly filled = signal('');
  readonly plants = signal(0);
  readonly error = signal('');
  readonly shares = SHARES;

  async take(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.error.set('');
    this.step.set('reading');
    let photo;
    try { photo = await shrink(f); } catch { this.step.set('idle'); this.error.set('That photo couldn’t be opened. Try another.'); return; }
    this.http.post<MealReading>(`/api/body/people/${this.personId()}/wellbeing/meal-photo`, { photos: [{ data: photo.data, type: photo.type }] }).subscribe({
      next: (r) => { this.reading.set(r); this.step.set('read'); },
      error: (err) => { this.step.set('idle'); this.error.set(err.error?.error ?? 'The photo couldn’t be read. Tap the foods instead.'); },
    });
  }

  use(r: MealReading, share: number): void {
    this.changed.emit(fromPhoto(this.choices(), this.picked(), this.sizes(), r, share));
    const n = photoPlants(r, share);
    this.plants.set(n);
    const plants = n ? ` About ${n} serving${n === 1 ? '' : 's'} of fruit and veg too${this.canAddPlants() ? '.' : ': count them when you’re asked about fruit and veg.'}` : '';
    this.filled.set(`Filled in from the photo: check the foods and how much below, then Done.${plants}`);
    this.reading.set(null);
    this.step.set('idle');
  }

  reset(): void { this.reading.set(null); this.step.set('idle'); }
}
