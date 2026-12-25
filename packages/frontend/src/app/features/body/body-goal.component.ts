import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { BodyGoalSheetComponent } from './body-goal-sheet.component';
import { BodyQuestionComponent } from './body-question.component';
import { BodyRingComponent } from './body-ring.component';
import { BodyFillComponent } from './body-fill.component';
import { BodyLogMealComponent } from './body-log-meal.component';
import { BodyTodayComponent } from './body-today.component';
import { BodyQuickAction } from './body-quick';
import { weightText, type Person } from './body-logic';
import { GOAL_TEXT, TARGET_TITLE, sinceText, targetText, unitWord, whyText, type Goal, type Progress, type Target, type TargetKey, type Wellbeing } from './wellbeing-logic';

const LATER_KEY = 'homehub.body.goalLater.';

/**
 * A person's well-being goal on the Body page (docs/WELLBEING_PLAN.md, part 1): what they picked and the targets
 * worked out from it, each with why, and a number of their own when their doctor gave one. With no goal yet,
 * whoever may set one is asked what they'd like help with. Nothing shows for anyone else.
 */
@Component({
  selector: 'app-body-goal',
  standalone: true,
  imports: [BodyTodayComponent, BodyLogMealComponent, FormsModule, BodyGoalSheetComponent, BodyQuestionComponent, BodyRingComponent, BodyFillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .card { padding: 1.05rem 1.15rem; margin-bottom: 0.9rem; border-radius: 14px; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.55rem; }
    .link { min-height: 36px; padding: 0 0.8rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--accent); font-weight: 650; font-size: 0.82rem; }
    .ask { margin: 0 0 0.7rem; font-size: 1.05rem; font-weight: 650; }
    .chips { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem; }
    .chips button { min-height: 48px; padding: 0.4rem 0.7rem; border-radius: 12px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-weight: 600; font-size: 0.84rem; text-align: left; line-height: 1.25; }
    .name { font-size: 1.08rem; font-weight: 700; margin-bottom: 0.75rem; }
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
    .tile:last-child:nth-child(odd) { grid-column: 1 / -1; }
    .tile { padding: 0.65rem 0.75rem; border-radius: 12px; background: var(--bg); }
    .tile span { display: block; font-size: 0.72rem; color: var(--text-muted); font-weight: 600; }
    .tile b { display: block; font-size: 1.15rem; font-variant-numeric: tabular-nums; margin: 0.1rem 0; }
    .tile small { display: block; font-size: 0.74rem; color: var(--text-muted); line-height: 1.3; }
    .tile.doc b { font-size: 0.95rem; color: #d97706; }
    .tile button { margin-top: 0.3rem; padding: 0; background: none; color: var(--accent); font-weight: 650; font-size: 0.8rem; min-height: 32px; }
    details { margin-top: 0.7rem; border-top: 1px solid var(--border); padding-top: 0.55rem; }
    summary { cursor: pointer; font-size: 0.88rem; font-weight: 600; min-height: 36px; display: flex; align-items: center; justify-content: space-between; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    summary::after { content: '›'; font-size: 1.2rem; color: var(--text-muted); transition: transform .15s; }
    details[open] > summary::after { transform: rotate(90deg); }
    ul { list-style: none; margin: 0.35rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.6rem; }
    li { font-size: 0.86rem; line-height: 1.45; }
    li .row { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 600; }
    li p { margin: 0.1rem 0 0; color: var(--text-muted); }
    li .own { display: flex; gap: 0.4rem; align-items: center; margin-top: 0.35rem; flex-wrap: wrap; }
    li .own input { width: 6rem; }
    li a { font-size: 0.82rem; }
    .also { margin: 0.1rem 0 0; font-size: 0.78rem; color: var(--text-muted); }
    .logged { margin: -0.4rem 0 0.8rem; font-size: 0.84rem; color: var(--text-muted); }
    .fine { margin: 0.75rem 0 0; font-size: 0.75rem; color: var(--text-muted); }
    .err { color: var(--red); font-size: 0.82rem; }
  `],
  template: `
    @if (w(); as w) {
      @if (w.goal; as g) {
        @if (w.today; as t) {
          <app-body-today [person]="person()" [today]="t" [waterTarget]="waterTarget()" [canLogMeal]="canLogMeal()" (changed)="update($event)" (logMeal)="logging.set(true)" />
          @if (loggedNote(); as n) { <p class="logged" aria-live="polite">Saved. {{ n }}</p> }
          <app-body-question [person]="person()" [today]="t" (answered)="update($event)" />
        }
        <section class="card" aria-label="Goal">
          <div class="top">
            <h2>Goal</h2>
            @if (w.canEdit) { <button type="button" class="link" (click)="open(null)">Change</button> }
          </div>
          <div class="name">{{ text[g.goal].icon }} {{ text[g.goal].label }}</div>
          <div class="tiles">
            @for (t of main(); track t.key) {
              @let x = say(t);
              <div class="tile" [class.doc]="t.basis.kind === 'ask-doctor'"><span>{{ title[t.key] }}</span><b>{{ x.big }}</b>
                @if (t.basis.kind === 'ask-doctor' && w.canEdit) { <button type="button" (click)="editOwn(t)">Enter their number</button> }
                @else { <small>{{ x.small }}</small> }
              </div>
            }
          </div>
          @if (w.week; as wk) { <app-body-ring [week]="wk" [canFill]="w.canEdit" (fill)="filling.set($event)" /> }
          @if (also().length) {
            <details open>
              <summary>Also good for you</summary>
              <p class="also">Counted on the Today card too, whatever the goal.</p>
              <ul>
                @for (t of also(); track t.key) {
                  @let x = say(t);
                  <li><div class="row"><span>{{ title[t.key] }}</span><span>{{ x.big }} {{ x.small }}</span></div></li>
                }
              </ul>
            </details>
          }
          <details [open]="whyOpen()" (toggle)="whyOpen.set($any($event.target).open)">
            <summary>Why these numbers?</summary>
            <ul>
              @for (t of w.targets; track t.key) {
                <li>
                  <div class="row"><span>{{ title[t.key] }}</span></div>
                  <p>{{ why(t) }}</p>
                  @if (w.canEdit && (t.key === 'protein' || t.key === 'water' || t.basis.kind === 'own')) {
                    @if (editing() === t.key) {
                      <form class="own" (ngSubmit)="saveOwn(t)">
                        <input id="goal-own" type="number" name="own" [(ngModel)]="ownValue" inputmode="decimal" min="1" [attr.aria-label]="title[t.key] + ' in ' + unitWord(t.unit, 2)" />
                        <span>{{ unitWord(t.unit, 2) }} {{ t.per === 'day' ? 'a day' : 'a week' }}</span>
                        <button type="submit" class="link">Save</button>
                        <button type="button" class="link" (click)="editing.set(null)">Cancel</button>
                      </form>
                    } @else if (t.basis.kind === 'own') {
                      <a href="" (click)="$event.preventDefault(); clearOwn(t.key)">Use HomeHub’s number</a>
                    } @else {
                      <a href="" (click)="$event.preventDefault(); editOwn(t)">{{ t.basis.kind === 'ask-doctor' ? 'Enter your doctor’s number' : 'My doctor gave me a different number' }}</a>
                    }
                  }
                </li>
              }
            </ul>
            @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          </details>
          <p class="fine">{{ since(g.started) }} · Food grams are estimates · General guidance, not medical advice.</p>
        </section>
      } @else if (w.canEdit && w.choices.length) {
        @if (later()) {
          <section class="card top" aria-label="Goal">
            <h2>Goal</h2>
            <button type="button" class="link" (click)="open(null)">🎯 Set a goal</button>
          </section>
        } @else {
          <section class="card" aria-label="Set a goal">
            <div class="top"><h2>Goal</h2><button type="button" class="link" (click)="putOff()">Not now</button></div>
            <p class="ask">What would you like help with{{ mine() ? '' : ' for ' + person().name }}?</p>
            <div class="chips">
              @for (c of w.choices; track c) { <button type="button" (click)="open(c)">{{ text[c].icon }} {{ text[c].label }}</button> }
            </div>
            <p class="fine">Pick what matters most: water, sleep, moving and fruit and veg are counted for everyone anyway. General guidance, not medical advice.</p>
          </section>
        }
      }
    }
    @if (theirs()) {
      <section class="card" aria-label="Goal">
        <h2>Goal</h2>
        <p class="fine">{{ person().name }} sets their own goal when they sign in. If they share it with admins, it shows here.</p>
      </section>
    }
    @if (logging() && w()?.today; as t) {
      <app-body-log-meal [person]="person()" [day]="t.day" (closed)="logging.set(false)" (changed)="update($event)" (logged)="loggedNote.set($event)" />
    }
    @if (filling(); as day) {
      <app-body-fill [person]="person()" [day]="day" (closed)="filling.set(null)" (changed)="update($event)" />
    }
    @if (sheet(); as sh) {
      <app-body-goal-sheet [person]="person()" [wellbeing]="sh.w" [picked]="sh.goal" [mine]="mine()" (closed)="sheet.set(null)" (saved)="sheet.set(null); w.set($event)" />
    }
  `,
})
export class BodyGoalComponent {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  /** The person is the signed-in account's own. */
  readonly mine = input(false);

  readonly w = signal<Wellbeing | null>(null);
  /** Today's progress on each target, for the Today card at the top of the Body page (body.component.ts); null while loading. */
  readonly progress = output<Progress[] | null>();
  private readonly sendProgress = effect(() => { const w = this.w(); this.progress.emit(w?.goal && w.personId === this.person().id ? w.today?.progress ?? null : null); });
  readonly sheet = signal<{ w: Wellbeing; goal: Goal | null } | null>(null);
  /** "Fill in a day" is open on this day. */
  readonly filling = signal<string | null>(null);
  /** "Log a meal" is open. */
  readonly logging = signal(false);
  /** The meal just logged, said above today's question. */
  readonly loggedNote = signal('');
  private readonly todayBar = viewChild(BodyTodayComponent);
  private readonly quick = inject(BodyQuickAction);
  /** Water today against this target; none under a doctor's limit. */
  readonly waterTarget = computed(() => this.w()?.targets.find((t) => t.key === 'water' && t.basis.kind !== 'ask-doctor'));
  /** Meals are logged where the goal asks about protein (no doctor's limit on it, not a child). */
  readonly canLogMeal = computed(() => !!this.w()?.targets.some((t) => t.key === 'protein' && t.basis.kind !== 'ask-doctor' && t.lo));
  readonly editing = signal<TargetKey | null>(null);
  readonly later = signal(false);
  /** "Why these numbers?" is open (it opens to enter a doctor's number). */
  readonly whyOpen = signal(false);
  readonly error = signal('');
  /** The well-being has been asked for this person (found or not). */
  readonly loaded = signal(false);
  /**
   * Someone else's profile, linked to their own account, with no goal shown: it's theirs to set (and to share), so
   * an admin gets a line saying so rather than an empty space.
   */
  readonly theirs = computed(() => {
    const w = this.w();
    return this.loaded() && !this.mine() && this.person().userId !== null && (!w || (!w.goal && !w.canEdit));
  });
  ownValue: number | null = null;

  readonly text = GOAL_TEXT;
  readonly title = TARGET_TITLE;
  readonly unitWord = unitWord;
  /** The goal as the Today card names it ("⚡ More energy"), and whether whoever's looking may change it. */
  readonly goalName = computed(() => { const g = this.w()?.goal?.goal; return g ? `${GOAL_TEXT[g].icon} ${GOAL_TEXT[g].label}` : null; });
  readonly canChange = computed(() => !!this.w()?.canEdit);
  readonly main = computed(() => this.w()?.targets.filter((t) => t.main) ?? []);
  readonly also = computed(() => this.w()?.targets.filter((t) => !t.main) ?? []);

  constructor() {
    // A new Person object comes with every Body reload (a weigh-in, a change on another device): targets follow.
    effect(() => {
      const p = this.person();
      this.later.set(this.readLater(p.id));
      this.loaded.set(false);
      this.http.get<Wellbeing>(`/api/body/people/${p.id}/wellbeing`).subscribe({
        next: (w) => { if (this.person().id === p.id) { this.w.set(w); this.loaded.set(true); } },
        error: () => { if (this.person().id === p.id) { this.w.set(null); this.loaded.set(true); } },
      });
    });
  }

  update(w: Wellbeing): void { this.w.set(w); }

  /** An app icon shortcut's ask, once the person's own well-being is here: a glass of water, or Log a meal. */
  private readonly takeQuick = effect(() => {
    const want = this.quick.pending();
    const w = this.w();
    if (!want || !this.mine() || !w?.today || !this.loaded()) return;
    this.quick.pending.set(null);
    if (want === 'meal' && this.canLogMeal()) this.logging.set(true);
    // The bar is drawn with today: add once it's there.
    if (want === 'water') setTimeout(() => this.todayBar()?.addGlass());
  });

  open(goal: Goal | null): void {
    const w = this.w();
    if (w) this.sheet.set({ w, goal });
  }

  say(t: Target) { return targetText(t, this.person().unit); }
  why(t: Target): string { return whyText(t, (kg) => weightText(kg, this.person().unit)); }
  since(day: string): string { return sinceText(day); }

  editOwn(t: Target): void {
    this.error.set('');
    this.ownValue = t.basis.kind === 'own' ? t.lo : null;
    this.editing.set(t.key);
    this.whyOpen.set(true);
    // The box is further down, inside "Why these numbers?": go to it.
    setTimeout(() => document.getElementById('goal-own')?.focus());
  }

  saveOwn(t: Target): void {
    if (!this.ownValue || this.ownValue <= 0) return this.error.set('Enter a number.');
    this.patch({ overrides: { [t.key]: Number(this.ownValue) } });
  }

  clearOwn(key: TargetKey): void { this.patch({ overrides: { [key]: null } }); }

  private patch(body: object): void {
    this.http.patch<Wellbeing>(`/api/body/people/${this.person().id}/wellbeing`, body).subscribe({
      next: (w) => { this.w.set(w); this.editing.set(null); this.error.set(''); },
      error: (e) => this.error.set(e.error?.error ?? 'That didn’t save. Try again.'),
    });
  }

  putOff(): void {
    this.later.set(true);
    try { localStorage.setItem(LATER_KEY + this.person().id, '1'); } catch { /* private mode */ }
  }

  private readLater(id: number): boolean {
    try { return localStorage.getItem(LATER_KEY + id) === '1'; } catch { return false; }
  }
}
