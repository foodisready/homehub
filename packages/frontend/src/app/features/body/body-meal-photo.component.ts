import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { shrink } from '../shopping/photo';
import {
  SHARES, SIZES, addedTo, withUsual, foodsAnswer, fromPhoto, reviewFoods, reviewRows, rowAmount,
  type Choice, type FillDay, type UsualMeal, type MealReading, type ReviewRow, type Size, type Topic, type Wellbeing,
} from './wellbeing-logic';

/**
 * A meal from a photo (docs/WELLBEING_PLAN.md, part 2), above the protein foods on today's question and in Fill in a
 * day. Claude says what's on the whole plate; the person says how much of it they ate; then one summary of everything
 * that will be saved: each protein food at a size (A little, Normal, A lot, with its grams), and the fruit and veg and
 * drinks for the day the meal is on (where that day asks about them; drinks whole, a drink is one person's), each with
 * − and +. Any line can be changed or unticked, and one Save saves the meal and adds the rest, each to what the day
 * has. Nothing is saved before Save; "Change the foods" puts the foods on the buttons below to finish by hand.
 */
@Component({
  selector: 'app-meal-photo',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin: 0 0 0.75rem; }
    .take { display: inline-flex; align-items: center; gap: 0.45rem; min-height: 44px; padding: 0 0.95rem; border-radius: 999px;
      border: 1px dashed var(--border); background: transparent; color: var(--accent); font-weight: 650; font-size: 0.88rem; }
    .take svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .box { border: 1px solid var(--border); border-radius: 12px; padding: 0.7rem 0.8rem; }
    .dish { margin: 0; font-weight: 700; font-size: 0.95rem; }
    .seen, .note { margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--text-muted); line-height: 1.4; }
    .ask { margin: 0.7rem 0 0.35rem; font-size: 0.86rem; font-weight: 650; }
    .opts, .seg { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    button.o { min-height: 44px; padding: 0 0.85rem; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-weight: 650; font-size: 0.86rem; }
    button.o[aria-pressed=true] { background: var(--accent); border-color: var(--accent); color: #fff; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { padding: 0.45rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: 0; }
    label { display: flex; align-items: center; gap: 0.6rem; min-height: 40px; font-size: 0.9rem; }
    label input { width: 20px; height: 20px; accent-color: var(--accent); flex: none; margin: 0; }
    label b { font-weight: 650; }
    label small { color: var(--text-muted); font-size: 0.82rem; }
    .off b, .off small { color: var(--text-muted); text-decoration: line-through; }
    .seg, .step { margin: 0.2rem 0 0 1.85rem; }
    .seg button.o { min-height: 40px; padding: 0 0.7rem; font-size: 0.82rem; }
    .step { display: inline-flex; align-items: center; gap: 0.2rem; }
    .step button { width: 44px; height: 40px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 1.15rem; font-weight: 700; }
    .step output { min-width: 2.2rem; text-align: center; font-weight: 700; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.6rem; }
    .save { min-height: 44px; padding: 0 1.4rem; border-radius: 999px; border: 0; background: var(--accent); color: #fff; font-weight: 700; font-size: 0.92rem; }
    .plain { min-height: 40px; padding: 0 0.6rem; background: none; border: 0; color: var(--accent); font-size: 0.84rem; font-weight: 650; }
    .usual { display: flex; flex-direction: column; gap: 0.4rem; margin-bottom: 0.55rem; }
    .usual button { min-height: 48px; padding: 0.35rem 0.95rem; border-radius: 14px; border: 1px solid var(--accent); background: transparent;
      color: var(--text); font-weight: 650; font-size: 0.9rem; text-align: left; }
    .usual span { display: block; font-size: 0.7rem; font-weight: 600; color: var(--accent); text-transform: uppercase; letter-spacing: 0.05em; }
    .privacy { margin: 0.35rem 0 0; font-size: 0.74rem; color: var(--text-muted); }
    .err { color: var(--red); font-size: 0.85rem; margin: 0.4rem 0 0; }
    .file { display: none; }
    .say { display: flex; gap: 0.4rem; margin-top: 0.55rem; }
    .say input { flex: 1; min-width: 0; min-height: 44px; padding: 0 0.8rem; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 0.9rem; }
    .say button { min-height: 44px; padding: 0 0.95rem; border-radius: 999px; border: 1px solid var(--accent); background: transparent; color: var(--accent); font-weight: 650; font-size: 0.86rem; }
  `],
  template: `
    @switch (step()) {
      @case ('idle') {
        @if (usual().length && !note()) {
          <div class="usual" role="group" aria-label="Your usual">
            @for (u of usual(); track u.text) {
              <button type="button" (click)="useUsual(u)"><span>Your usual</span>{{ u.text }} · about {{ u.grams }} g</button>
            }
          </div>
        }
        <button type="button" class="take" (click)="picker.click()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
          {{ note() ? 'Add another from a photo' : 'Fill in from a photo' }}
        </button>
        <form class="say" (submit)="$event.preventDefault(); describe()">
          <input [(ngModel)]="typed" name="typed" maxlength="200" autocomplete="off" enterkeyhint="go"
            placeholder="Or describe it: pho, half a bowl" aria-label="Or describe what you had" />
          <button type="submit" [disabled]="!typed.trim()">Read it</button>
        </form>
        @if (note(); as n) {
          <p class="note" aria-live="polite">{{ n }}</p>
        } @else {
          <p class="privacy">Or tap the foods below. A photo, or what you write, goes to Claude to be read, and isn’t kept.</p>
        }
      }
      @case ('reading') {
        <div class="box" aria-live="polite"><p class="dish">{{ described() ? 'Reading it…' : 'Looking at your plate…' }}</p></div>
      }
      @default {
        @if (reading(); as r) {
          <div class="box">
            <p class="dish">{{ r.dish }}</p>
            @if (r.seen) { <p class="seen">{{ r.seen }}</p> }
            @if (r.by === 'words') { <p class="seen">Read with HomeHub’s own food words, one usual serving of each: check the sizes.</p> }
            @if (!described()) {
              <p class="ask">How much of it did you {{ r.foods.length || r.veg + r.fruit ? 'eat' : 'have' }}?</p>
              <div class="opts" role="group" aria-label="How much of it did you eat?">
                @for (s of shares; track s.v) { <button type="button" class="o" [attr.aria-pressed]="share() === s.v" (click)="pickShare(r, s.v)">{{ s.label }}</button> }
              </div>
            }
            @if (step() === 'review') {
              @if (rows().length) {
                <p class="ask">Check it, change anything, then Save:</p>
                <ul>
                  @for (row of rows(); track row.key) {
                    <li>
                      <label [class.off]="!row.on">
                        <input type="checkbox" [checked]="row.on" (change)="set(row.key, { on: !row.on })" />
                        <span><b>{{ row.label }}</b> · <small>{{ amount(row) }}</small></span>
                      </label>
                      @if (row.on) {
                        @if (row.food) {
                          <div class="seg" role="group" [attr.aria-label]="'How much ' + row.label">
                            @for (z of sizeOpts; track z.key) {
                              <button type="button" class="o" [attr.aria-pressed]="row.size === z.key" (click)="set(row.key, { size: z.key })">{{ z.label }}</button>
                            }
                          </div>
                        } @else {
                          <div class="step" role="group" [attr.aria-label]="row.label">
                            <button type="button" [attr.aria-label]="'One less ' + row.label" [disabled]="row.n! <= 1" (click)="set(row.key, { n: row.n! - 1 })">−</button>
                            <output>{{ row.n }}</output>
                            <button type="button" [attr.aria-label]="'One more ' + row.label" [disabled]="row.n! >= row.max!" (click)="set(row.key, { n: row.n! + 1 })">+</button>
                          </div>
                        }
                      }
                    </li>
                  }
                </ul>
                <div class="row">
                  <button type="button" class="save" [disabled]="busy() || !anyOn()" (click)="save()">Save</button>
                  @if (hasFoods()) { <button type="button" class="plain" [disabled]="busy()" (click)="byHand()">Change the foods below</button> }
                </div>
              } @else {
                <p class="note">Nothing in it to count for your goal.</p>
              }
            }
            <div class="row"><button type="button" class="plain" [disabled]="busy()" (click)="reset()">Not right: tap the foods instead</button></div>
          </div>
        }
      }
    }
    @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
    <input #picker class="file" type="file" accept="image/*" capture="environment" (change)="take($event)" />
  `,
})
export class MealPhotoComponent {
  private http = inject(HttpClient);

  readonly personId = input.required<number>();
  /** The day the meal is on, where its fruit and veg and drinks are added. */
  readonly day = input.required<string>();
  readonly choices = input.required<Choice[]>();
  readonly picked = input.required<ReadonlySet<string>>();
  readonly sizes = input.required<Partial<Record<string, Size>>>();
  /** What the person usually has at this meal, to fill in with one tap. */
  readonly usual = input<UsualMeal[]>([]);
  /** The foods put on the buttons below, to finish by hand ("Change the foods below"). */
  readonly changed = output<{ picked: Set<string>; sizes: Partial<Record<string, Size>> }>();
  /** A count was added to the day. */
  readonly saved = output<{ day: FillDay; wellbeing: Wellbeing }>();
  /** Save: the meal's answer, for the card to send as Done would. */
  readonly saveMeal = output<Record<string, unknown>>();
  /** What was added to the day ("Added from the photo: water 1 glass."), for the card to keep showing once it closes. */
  readonly noted = output<string>();

  readonly step = signal<'idle' | 'reading' | 'read' | 'review'>('idle');
  /** What's typed in "Or describe it". */
  typed = '';
  /** The meal as described, once read: kept with the meal when it's saved. '' for a photo. */
  readonly described = signal('');
  readonly reading = signal<MealReading | null>(null);
  readonly share = signal<number | null>(null);
  readonly rows = signal<ReviewRow[]>([]);
  readonly note = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly shares = SHARES;
  readonly sizeOpts = SIZES;
  readonly amount = rowAmount;
  /** The day's questions and answers: which counts it asks about, and what's there to add to. */
  private items: FillDay['items'] = [];

  private base(): string { return `/api/body/people/${this.personId()}/wellbeing/days/${this.day()}`; }

  async take(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.described.set('');
    this.error.set('');
    this.note.set('');
    this.step.set('reading');
    let photo;
    try { photo = await shrink(f); } catch { this.step.set('idle'); this.error.set('That photo couldn’t be opened. Try another.'); return; }
    // The day's counts load while Claude looks; without them, the meal alone can still be saved.
    const day = firstValueFrom(this.http.get<FillDay>(this.base())).then((d) => d.items, () => [] as FillDay['items']);
    try {
      const r = await firstValueFrom(this.http.post<MealReading>(`/api/body/people/${this.personId()}/wellbeing/meal-photo`, { photos: [{ data: photo.data, type: photo.type }] }));
      this.items = await day;
      this.reading.set(r);
      this.share.set(null);
      this.step.set('read');
    } catch (err) {
      this.step.set('idle');
      this.error.set((err as { error?: { error?: string } }).error?.error ?? 'The photo couldn’t be read. Tap the foods instead.');
    }
  }

  /**
   * "Or describe it" (2026-12-21): a meal the foods to tap don't fit, in words. Read as a photo is (by Claude, or
   * HomeHub's own food words without it), of what the person had, so it goes straight to the summary to check.
   */
  async describe(): Promise<void> {
    const text = this.typed.replace(/\s+/g, ' ').trim();
    if (!text) return;
    this.error.set('');
    this.note.set('');
    this.described.set(text);
    this.step.set('reading');
    const day = firstValueFrom(this.http.get<FillDay>(this.base())).then((d) => d.items, () => [] as FillDay['items']);
    try {
      const r = await firstValueFrom(this.http.post<MealReading>(`/api/body/people/${this.personId()}/wellbeing/meal-text`, { text }));
      this.items = await day;
      this.reading.set(r);
      this.typed = '';
      this.pickShare(r, 1);
    } catch (err) {
      this.described.set('');
      this.step.set('idle');
      this.error.set((err as { error?: { error?: string } }).error?.error ?? 'It couldn’t be read. Tap the foods instead.');
    }
  }

  /** The share eaten: the summary starts from it (and starts again if it's changed). */
  pickShare(r: MealReading, share: number): void {
    this.share.set(share);
    const filled = fromPhoto(this.choices(), this.picked(), this.sizes(), r, share);
    this.rows.set(reviewRows(this.choices(), filled, r, share, new Set<Topic>(this.items.map((i) => i.topic))));
    this.step.set('review');
  }

  set(key: string, change: Partial<ReviewRow>): void { this.rows.set(this.rows().map((r) => (r.key === key ? { ...r, ...change } : r))); }
  anyOn(): boolean { return this.rows().some((r) => r.on); }
  hasFoods(): boolean { return this.rows().some((r) => r.food); }

  /** Adds the ticked counts to the day, then saves the meal through the card (which closes it). */
  async save(): Promise<void> {
    if (!(await this.addCounts())) return;
    const { picked, sizes } = reviewFoods(this.rows());
    const note = this.described();
    this.done();
    if (picked.size) this.saveMeal.emit({ ...foodsAnswer(picked, sizes), ...(note ? { note: note.slice(0, 120) } : {}) });
  }

  /** Adds the ticked counts, and puts the ticked foods on the buttons below to change and Done. */
  async byHand(): Promise<void> {
    if (!(await this.addCounts())) return;
    this.changed.emit(reviewFoods(this.rows()));
    this.done();
  }

  /** Each ticked count added to what the day has (up to its most). False if one didn't save; those saved stay unticked. */
  private async addCounts(): Promise<boolean> {
    this.busy.set(true);
    this.error.set('');
    const added: string[] = [];
    const say = () => {
      const n = added.length ? `Added from the ${this.described() ? 'meal' : 'photo'}: ${added.join(', ')}.` : '';
      this.note.set(n);
      if (n) this.noted.emit(n);
    };
    try {
      for (const row of this.rows().filter((r) => r.topic && r.on)) {
        const item = this.items.find((i) => i.topic === row.topic);
        if (!item) continue;
        const r = await firstValueFrom(this.http.put<{ day: FillDay; wellbeing: Wellbeing }>(`${this.base()}/${item.id}`, { answer: { n: addedTo(item, row.n!) } }));
        this.items = r.day.items;
        this.set(row.key, { on: false });
        added.push(`${row.label.toLowerCase()} ${rowAmount({ ...row, detail: undefined })}`);
        this.saved.emit(r);
      }
      say();
      return true;
    } catch (e) {
      this.error.set((e as { error?: { error?: string } }).error?.error ?? 'That didn’t save. Try again.');
      say();
      return false;
    } finally { this.busy.set(false); }
  }

  private done(): void { this.reading.set(null); this.share.set(null); this.rows.set([]); this.described.set(''); this.step.set('idle'); }

  /** A usual meal onto the buttons below, to check and Done. */
  useUsual(u: UsualMeal): void {
    this.changed.emit(withUsual(this.picked(), this.sizes(), u));
    this.note.set(`Your usual is filled in below (${u.text}): change anything, then save it.`);
  }

  reset(): void { this.note.set(''); this.done(); }
}
