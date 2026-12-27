import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SHOPPING_TRYOUT } from './shopping-store';
import { speakOnPhone } from '../../shared/sonos/lyrics-speak';
import { holdAwake } from '../../core/awake';
import { ToBodyDirective } from '../../shared/to-body.directive';
import {
  RECIPE_LANGS, clock, dishLook, duration, haveCount, startLang, ui, watchUrl,
  type Cuisine, type HaveState, type RecipeLang, type UiWord, type Words,
} from './recipe-logic';

/** GET /api/shopping/dinner/:id/recipe (backend family/recipes). */
interface Ingredient extends Words { amount: Words; match?: string; pantry?: boolean; optional?: boolean; have: HaveState; daysLeft: number | null }
interface Step extends Words { min?: number }
interface RecipeView {
  id: string;
  names: Words;
  cuisine: Cuisine;
  card: { serves: number; prepMin: number; cookMin: number; steps: Step[]; tip?: Words };
  ingredients: Ingredient[];
  wikibooks: { title: string; url: string } | null;
  own: { label: string | null; addedBy: number | null; sourceLang: string; original: string | null } | null;
  madeToday: number | null;
}

/** A step's timer, kept by its recipe and step ("steamed-fish:2"), so another recipe opened doesn't show it. */
interface Timer { end: number; total: number; rang: boolean; recipe: string; step: number; name: Words }

const LANG_KEY = 'hh.recipe.lang';
const CLOSE_MS = 380;
const DRAG_CLOSE_PX = 90;
const SWIPE_PX = 60;
/** A timer that's rung stays on screen this long, then goes. */
const RUNG_KEPT_MS = 5 * 60_000;

const stored = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* this visit only */ } };

/**
 * How to make a dinner idea, slid up over the page: the dish in big, its names in the four languages, what you
 * have for it and what to buy (one tap to the list), then the steps, each with a timer where it waits. "Start
 * cooking" shows one step at a time in large type, keeps the screen on, reads a step aloud on this phone (never the
 * house's speakers), and swipes to the next. The card's words follow the language chosen: 材料, Nguyên liệu.
 * Recipes are HomeHub's own (backend family/recipes); a dish Wikibooks also has links there.
 */
@Component({
  selector: 'app-recipe-sheet',
  standalone: true,
  // Covering the screen wherever it's opened from, even inside the wall display's enlarged rooms.
  hostDirectives: [ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,

  template: `
    @if (pill(); as p) {
      <button type="button" class="timer-pill" [class.rang]="p.rang" (click)="pillTap(p)" [attr.lang]="tag()" aria-live="polite">⏱ {{ pillText(p) }}</button>
    }
    <div class="root" [class.shown]="shown()" [class.open]="open()" (keydown.escape)="cooking() ? cooking.set(false) : close()">
      <div class="scrim" (click)="close()"></div>
      <article #sheet class="sheet" role="dialog" aria-modal="true" tabindex="-1" [class.dragging]="dragY() > 0" [style.transform]="dragY() > 0 ? 'translateY(' + dragY() + 'px)' : null"
               [attr.aria-label]="view() ? name(view()!.names) : 'Recipe'" [style.--from]="look().from" [style.--to]="look().to">
        @if (view(); as v) {
          <div class="scroll">
            <header class="hero">
              <div class="grab" (pointerdown)="dragStart($event)"><span></span></div>
              <button type="button" class="x" (click)="close()" [attr.aria-label]="t('close')"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
              <div class="emoji" aria-hidden="true">{{ look().emoji }}</div>
              <h2 [attr.lang]="tag()">{{ name(v.names) }}</h2>
              <p class="others">{{ otherNames(v.names) }}</p>
              <div class="pills">
                <span class="pill">⏱ {{ dur(v.card.prepMin + v.card.cookMin) }}</span>
                <span class="pill">👥 {{ t('serves', { n: v.card.serves }) }}</span>
                @if (v.own) { <span class="pill fav">♥ {{ v.own.label || t('familyRecipe') }}</span> }
                @else if (favourite()) { <span class="pill fav">♥ {{ t('favourite') }}</span> }
              </div>
            </header>
            <div class="body" [attr.lang]="tag()">
              <div class="langs" role="group" aria-label="Language">
                @for (l of langs; track l.id) {
                  <button type="button" [attr.aria-pressed]="lang() === l.id" [attr.lang]="l.tag" (click)="setLang(l.id)">{{ l.name }}</button>
                }
              </div>

              @if (have().of) {
              <div class="have">
                <div class="ring" [style.--p]="have().of ? (have().have / have().of) * 100 : 100"><span>{{ have().have }}/{{ have().of }}</span></div>
                <div class="have-text">
                  <b>{{ have().have === have().of ? t('haveAll') : t('have', { n: have().have, of: have().of }) }}</b>
                  <small>{{ t('prepCook', { prep: dur(v.card.prepMin), cook: dur(v.card.cookMin) }) }}</small>
                </div>
                @if (added()) { <span class="add done" role="status">✓ {{ t('added') }}</span> }
                @else if (toBuy().length) { <button type="button" class="add" (click)="addMissing()" [disabled]="busy()">+ {{ t('addMissing', { n: toBuy().length }) }}</button> }
              </div>
              }

              <h3>{{ t('ingredients') }}</h3>
              @if (tryout && bought().length) { <p class="pantry" style="margin-top:-0.3rem">{{ t('tapHave') }}</p> }
              <ul class="ings">
                @for (i of bought(); track $index) {
                  <li [class]="stateClass(i)" [attr.role]="tryout && (i.have === 'need' || i.have === 'kitchen') ? 'checkbox' : null"
                      [attr.aria-checked]="tryout && (i.have === 'need' || i.have === 'kitchen') ? i.have === 'kitchen' : null"
                      [attr.tabindex]="tryout && (i.have === 'need' || i.have === 'kitchen') ? 0 : null" (click)="atHome(i)" (keydown.enter)="atHome(i)" (keydown.space)="$event.preventDefault(); atHome(i)">
                    <span class="dot" aria-hidden="true"></span>
                    <span class="nm">{{ i[lang()] }}@if (i.optional) { <span class="opt"> ({{ t('optional') }})</span> }
                      <small>{{ stateText(i) }}</small></span>
                    <span class="amt">{{ i.amount[lang()] }}</span>
                  </li>
                }
              </ul>
              @if (pantry().length) {
                <p class="pantry"><b>{{ t('pantry') }}:&nbsp;</b>@for (i of pantry(); track $index; let last = $last) { <span>{{ i[lang()] }}</span>@if (i.amount[lang()]) { <span class="pamt"> {{ i.amount[lang()] }}</span> }@if (!last) { <span> · </span> } }</p>
              }

              <h3>{{ t('steps') }}</h3>
              <ol class="steps">
                @for (s of v.card.steps; track $index; let i = $index) {
                  <li class="step" [class.done]="doneSteps().has(i)" tabindex="0" role="checkbox" [attr.aria-checked]="doneSteps().has(i)"
                      (click)="toggleStep(i)" (keydown.enter)="toggleStep(i)" (keydown.space)="$event.preventDefault(); toggleStep(i)">
                    <span class="num" aria-hidden="true">{{ doneSteps().has(i) ? '✓' : i + 1 }}</span>
                    <div>
                      <p>{{ s[lang()] }}</p>
                      @if (s.min) {
                        <button type="button" class="timer" [class.running]="running(i)" [class.rang]="timerOf(i)?.rang"
                                (click)="$event.stopPropagation(); timerTap(i, s.min)">⏱ {{ timerText(i, s.min) }}</button>
                      }
                    </div>
                  </li>
                }
              </ol>

              @if (v.card.tip; as tip) {
                <div class="tip"><b>💡 {{ t('tip') }}</b><p>{{ tip[lang()] }}</p></div>
              }
              @if (v.own?.original; as orig) {
                <details class="orig"><summary>{{ t('original') }}</summary><pre>{{ orig }}</pre></details>
              }
              <div class="links">
                @if (canEdit()) { <button type="button" class="editbtn" (click)="edit.emit(v.id)">✎ {{ t('edit') }}</button> }
                <a [href]="watch()" target="_blank" rel="noopener">▶ {{ t('watch') }} ↗</a>
                @if (v.wikibooks; as w) { <a [href]="w.url" target="_blank" rel="noopener" lang="en">📖 {{ t('wikibooks') }} ↗</a> }
              </div>
              @if (v.wikibooks; as w) {
                <p class="credit" lang="en">“{{ w.title }}” on Wikibooks Cookbook, by its contributors, under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</p>
              }
            </div>
          </div>
          <div class="bar" [attr.lang]="tag()">
            <button type="button" class="go" (click)="startCooking()">▶ {{ t('start') }}</button>
            @if (!tryout) {
            <button type="button" class="made" [class.on]="v.madeToday !== null" (click)="toggleMade()" [disabled]="busy()">
              {{ v.madeToday !== null ? '✓ ' + t('madeToday') : t('madeIt') }}</button>
            }
          </div>

          @if (cooking()) {
            <section class="rc-cook" [attr.lang]="tag()" (pointerdown)="swipeStart($event)" (pointerup)="swipeEnd($event)" aria-live="polite">
              <div class="rc-top">
                <button type="button" class="rc-round" (click)="cooking.set(false)" [attr.aria-label]="t('close')"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
                <div class="rc-dots" aria-hidden="true">@for (s of v.card.steps; track $index) { <span [class.on]="$index <= step()"></span> }</div>
                <button type="button" class="rc-round" [class.on]="peek()" (click)="peek.set(!peek())" [attr.aria-label]="t('ingredientsPeek')" [attr.aria-pressed]="peek()">🥢</button>
                <button type="button" class="rc-round" [class.on]="speaking()" (click)="readStep()" [attr.aria-label]="t('read')">🔊</button>
              </div>
              @if (otherTimers().length) {
                <div class="rc-timers">
                  @for (o of otherTimers(); track o.i) {
                    <button type="button" class="timer" [class.running]="!o.rang" [class.rang]="o.rang" (click)="step.set(o.i)">{{ t('stepN', { n: o.i + 1 }) }} · ⏱ {{ timerText(o.i, 0) }}</button>
                  }
                </div>
              }
              @if (peek()) {
                <div class="rc-peek">@for (i of v.ingredients; track $index) { <div><span>{{ i[lang()] }}</span><span>{{ i.amount[lang()] }}</span></div> }</div>
              }
              @if (step() < v.card.steps.length) {
                @let s = v.card.steps[step()];
                <div class="rc-main">
                  <p class="rc-label">{{ t('stepOf', { n: step() + 1, of: v.card.steps.length }) }}</p>
                  @for (k of [step()]; track k) { <p class="rc-text">{{ s[lang()] }}</p> }
                  @if (s.min) {
                    <button type="button" class="timer rc-timer" [class.running]="running(step())" [class.rang]="timerOf(step())?.rang"
                            (click)="timerTap(step(), s.min)">⏱ {{ timerText(step(), s.min) }}</button>
                  }
                  @if (v.card.steps[step() + 1]; as nx) { <p class="rc-upnext"><b>{{ t('next') }}:</b> {{ nx[lang()] }}</p> }
                </div>
              } @else {
                <div class="rc-main rc-finish">
                  <div class="emoji" aria-hidden="true">{{ look().emoji }}</div>
                  <p>{{ t('enjoy') }}</p>
                </div>
              }
              @if (sayNote()) { <p class="note">{{ sayNote() }}</p> }
              <div class="rc-bar">
                <button type="button" class="rc-prev" (click)="go(-1)" [disabled]="step() === 0">‹ {{ t('back') }}</button>
                @if (step() < v.card.steps.length) {
                  <button type="button" class="rc-next" (click)="go(1)">{{ step() === v.card.steps.length - 1 ? t('done') : t('next') }} ›</button>
                } @else {
                  <button type="button" class="rc-next" (click)="finish()" [disabled]="busy()">{{ tryout ? t('done') : v.madeToday !== null ? '✓ ' + t('madeToday') : '✓ ' + t('madeIt') }}</button>
                }
              </div>
            </section>
          }
        } @else if (error()) {
          <p class="err">{{ error() }}</p>
        } @else {
          <p class="loading">…</p>
        }
      </article>
    </div>
  `,
})
export class RecipeSheetComponent implements OnDestroy {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  /** HomeHub Shopping: no kitchen to know what's home, so a tap on an ingredient says you have it; no We made it. */
  readonly tryout = inject(SHOPPING_TRYOUT, { optional: true }) ?? false;

  /** The dish to show; null when closed. */
  readonly recipeId = input<string | null>(null);
  readonly favourite = input(false);
  /** A family recipe this person may change: Edit, which the parent opens. */
  readonly canEdit = input(false);
  readonly edit = output<string>();
  readonly closed = output<void>();
  /** The timer pill tapped with the card closed: open this recipe again. */
  readonly reopen = output<string>();
  /** "We made it" (or undone) from the card: the id of today's, or null. */
  readonly madeChange = output<{ id: string; madeToday: number | null }>();

  readonly langs = RECIPE_LANGS;
  readonly lang = signal<RecipeLang>(startLang(stored(LANG_KEY), typeof navigator === 'undefined' ? [] : navigator.languages ?? []));
  readonly view = signal<RecipeView | null>(null);
  readonly error = signal('');
  readonly shown = signal(false);
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly added = signal(false);
  readonly doneSteps = signal<Set<number>>(new Set());
  readonly timers = signal<Record<string, Timer>>({});
  readonly now = signal(Date.now());
  readonly cooking = signal(false);
  readonly step = signal(0);
  readonly peek = signal(false);
  readonly speaking = signal(false);
  readonly sayNote = signal('');
  readonly dragY = signal(0);

  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  private tick: ReturnType<typeof setInterval> | null = null;
  private closing: ReturnType<typeof setTimeout> | null = null;
  private wake: { release(): Promise<void> } | null = null;
  private audio: AudioContext | null = null;
  private swipeX: number | null = null;

  readonly tag = computed(() => RECIPE_LANGS.find((l) => l.id === this.lang())!.tag);
  readonly look = computed(() => { const v = this.view(); return v ? dishLook(v.id, v.names.en, v.cuisine) : dishLook('', ''); });
  readonly bought = computed(() => (this.view()?.ingredients ?? []).filter((i) => i.have !== 'pantry'));
  readonly pantry = computed(() => (this.view()?.ingredients ?? []).filter((i) => i.have === 'pantry'));
  readonly have = computed(() => haveCount(this.view()?.ingredients ?? []));
  readonly toBuy = computed(() => this.bought().filter((i) => i.have === 'need' && !i.optional));
  /** Timers going on other steps than the one shown while cooking: the fish still steaming while the sauce is mixed. */
  readonly otherTimers = computed(() => Object.values(this.timers()).filter((t) => t.recipe === this.view()?.id && t.step !== this.step()).map((t) => ({ i: t.step, rang: t.rang })));
  /** The timer to show when the card is closed: the one going soonest, or one that's rung. */
  readonly pill = computed(() => {
    if (this.shown()) return null;
    const all = Object.values(this.timers());
    return all.find((t) => t.rang) ?? all.sort((a, b) => a.end - b.end)[0] ?? null;
  });
  readonly watch = computed(() => { const v = this.view(); return v ? watchUrl(v.names, this.lang()) : ''; });

  private static made = 0;
  private readonly holdKey = `recipe-sheet-${++RecipeSheetComponent.made}`;

  constructor() {
    // A recipe open, or a timer going: a wall tablet stays awake and unlocked (core/awake.ts).
    effect(() => holdAwake(this.holdKey, this.shown() || Object.keys(this.timers()).length > 0));
    // A dish asked for: loaded, then slid up. Closed: slid down, then hidden.
    effect(() => {
      const id = this.recipeId();
      untracked(() => (id ? this.show(id) : this.hide()));
    });
  }

  ngOnDestroy(): void {
    this.stopTick();
    holdAwake(this.holdKey, false);
    this.releaseWake();
    document.body.style.removeProperty('overflow');
    if (this.closing) clearTimeout(this.closing);
  }

  t(word: UiWord, values: Record<string, string | number> = {}): string { return ui(word, this.lang(), values); }
  dur(min: number): string { return duration(min, this.lang()); }
  name(n: Words): string { return n[this.lang()]; }
  otherNames(n: Words): string { return RECIPE_LANGS.filter((l) => l.id !== this.lang()).map((l) => n[l.id]).filter((x, i, all) => x !== n[this.lang()] && all.indexOf(x) === i).join(' · '); }

  setLang(l: RecipeLang): void { this.lang.set(l); store(LANG_KEY, l); this.sayNote.set(''); }

  /** HomeHub Shopping: an ingredient to buy is at home after all, or not (this card only). */
  atHome(i: Ingredient): void {
    if (!this.tryout || (i.have !== 'need' && i.have !== 'kitchen')) return;
    this.view.update((v) => (v ? { ...v, ingredients: v.ingredients.map((x) => (x === i ? { ...x, have: (i.have === 'need' ? 'kitchen' : 'need') as HaveState } : x)) } : v));
  }

  stateClass(i: Ingredient): string {
    if ((i.have === 'need' && i.optional) || i.have === 'plain') return 'extra';
    return i.have === 'kitchen' && i.daysLeft !== null && i.daysLeft <= 2 ? 'soon' : i.have;
  }

  stateText(i: Ingredient): string {
    if (i.have === 'kitchen') return i.daysLeft !== null && i.daysLeft <= 2 ? `${this.t('useSoon')}` : this.t('kitchen');
    if (i.have === 'list') return this.t('list');
    if (i.have === 'plain') return '';
    return i.optional ? '' : this.t('need');
  }

  // ── Open and close ──

  private show(id: string): void {
    if (this.closing) { clearTimeout(this.closing); this.closing = null; }
    if (this.view()?.id !== id) {
      this.view.set(null);
      this.doneSteps.set(new Set());
      this.added.set(false);
      this.cooking.set(false);
      this.step.set(0);
    }
    this.error.set('');
    // In the language last chosen, here or in the editor.
    this.lang.set(startLang(stored(LANG_KEY), typeof navigator === 'undefined' ? [] : navigator.languages ?? []));
    this.load(id);
    this.shown.set(true);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => requestAnimationFrame(() => { this.open.set(true); this.sheet()?.nativeElement.focus({ preventScroll: true }); }));
  }

  private hide(): void {
    if (!this.shown()) return;
    this.open.set(false);
    this.cooking.set(false);
    this.releaseWake();
    this.stopSaying();
    document.body.style.removeProperty('overflow');
    this.closing = setTimeout(() => { this.shown.set(false); this.dragY.set(0); this.closing = null; }, CLOSE_MS);
  }

  close(): void { this.closed.emit(); }

  private load(id: string): void {
    this.http.get<RecipeView>(`/api/shopping/dinner/${encodeURIComponent(id)}/recipe`).subscribe({
      next: (v) => { if (this.recipeId() === id) this.view.set(v); },
      error: () => this.error.set('This recipe couldn’t be opened. Try again in a moment.'),
    });
  }

  // Dragging the handle down closes it, as the lyrics card.
  dragStart(e: PointerEvent): void {
    const y0 = e.clientY;
    const el = e.target as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const move = (m: PointerEvent) => this.dragY.set(Math.max(0, m.clientY - y0));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (this.dragY() > DRAG_CLOSE_PX) this.close(); else this.dragY.set(0);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  // ── What's still to buy ──

  addMissing(): void {
    const v = this.view();
    const names = this.toBuy().map((i) => i.en.toLowerCase());
    if (!v || !names.length) return;
    this.busy.set(true);
    this.http.post('/api/shopping/items', { names, dish: v.id }).subscribe({
      next: () => { this.busy.set(false); this.added.set(true); this.load(v.id); },
      error: () => this.busy.set(false),
    });
  }

  // ── Steps and timers ──

  toggleStep(i: number): void {
    this.doneSteps.update((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  }

  private key(i: number): string { return `${this.view()?.id ?? ''}:${i}`; }
  timerOf(i: number): Timer | undefined { return this.timers()[this.key(i)]; }
  running(i: number): boolean { const t = this.timerOf(i); return !!t && !t.rang; }

  timerText(i: number, min: number): string {
    const t = this.timerOf(i);
    if (!t) return this.t('timer', { t: this.dur(min) });
    if (t.rang) return this.t('timeUp');
    return clock(t.end - this.now());
  }

  /** Tapped: started; tapped while running or rung: stopped. */
  timerTap(i: number, min: number): void {
    this.unlockSound();
    const v = this.view();
    if (!v) return;
    const k = this.key(i);
    if (this.timers()[k]) { this.stopTimer(k); return; }
    this.timers.update((all) => ({ ...all, [k]: { end: Date.now() + min * 60_000, total: min, rang: false, recipe: v.id, step: i, name: v.names } }));
    this.startTick();
  }

  stopTimer(k: string): void {
    this.timers.update((all) => { const n = { ...all }; delete n[k]; return n; });
    if (!Object.keys(this.timers()).length) this.stopTick();
  }

  /** The closed card's timer pill: tapped, its recipe opens again (or, rung, it's done with). */
  pillTap(t: Timer): void {
    if (t.rang) { this.stopTimer(`${t.recipe}:${t.step}`); return; }
    this.reopen.emit(t.recipe);
  }

  /** Words for the pill: the step, and the dish in the language chosen. */
  pillText(t: Timer): string {
    return `${t.name[this.lang()]} · ${this.t('stepN', { n: t.step + 1 })} · ${t.rang ? this.t('timeUp') : clock(t.end - this.now())}`;
  }

  private startTick(): void {
    if (this.tick) return;
    this.zone.runOutsideAngular(() => {
      this.tick = setInterval(() => this.zone.run(() => this.onTick()), 500);
    });
  }

  private stopTick(): void { if (this.tick) { clearInterval(this.tick); this.tick = null; } }

  private onTick(): void {
    const now = Date.now();
    this.now.set(now);
    // Rung and left: cleared after a few minutes, so it doesn't keep a wall tablet awake (core/awake.ts).
    const stale = Object.entries(this.timers()).filter(([, t]) => t.rang && now - t.end > RUNG_KEPT_MS);
    if (stale.length) this.timers.update((all) => { const n = { ...all }; for (const [k] of stale) delete n[k]; return n; });
    const due = Object.entries(this.timers()).filter(([, t]) => !t.rang && t.end <= now);
    if (due.length) {
      this.timers.update((all) => { const n = { ...all }; for (const [k] of due) n[k] = { ...n[k], rang: true }; return n; });
      this.ring();
    }
    if (!Object.keys(this.timers()).length) this.stopTick();
  }

  /** On this phone only: a buzz and three short beeps. */
  private ring(): void {
    try { navigator.vibrate?.([400, 160, 400, 160, 400]); } catch { /* no buzz */ }
    const a = this.audio;
    if (!a) return;
    try {
      for (let k = 0; k < 3; k++) {
        const o = a.createOscillator(), g = a.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        const at = a.currentTime + k * 0.35;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
        o.connect(g).connect(a.destination);
        o.start(at); o.stop(at + 0.27);
      }
    } catch { /* no sound */ }
  }

  /** Phones only play sound a tap allowed: the timer's own tap. */
  private unlockSound(): void {
    try {
      const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!this.audio && Ctx) this.audio = new Ctx();
      void this.audio?.resume();
    } catch { /* no sound */ }
  }

  // ── Cooking, a step at a time ──

  startCooking(): void {
    const firstLeft = (this.view()?.card.steps ?? []).findIndex((_, i) => !this.doneSteps().has(i));
    this.step.set(firstLeft < 0 ? 0 : firstLeft);
    this.peek.set(false);
    this.cooking.set(true);
    void this.keepAwake();
  }

  go(by: 1 | -1): void {
    const n = this.view()?.card.steps.length ?? 0;
    const at = this.step();
    if (by === 1 && at < n) this.doneSteps.update((s) => new Set(s).add(at));
    this.step.set(Math.min(n, Math.max(0, at + by)));
    this.stopSaying();
  }

  swipeStart(e: PointerEvent): void { this.swipeX = e.clientX; }
  swipeEnd(e: PointerEvent): void {
    if (this.swipeX === null) return;
    const dx = e.clientX - this.swipeX;
    this.swipeX = null;
    if ((e.target as HTMLElement).closest('button')) return;
    if (dx <= -SWIPE_PX) this.go(1);
    else if (dx >= SWIPE_PX && this.step() > 0) this.go(-1);
  }

  readStep(): void {
    const v = this.view();
    if (!v || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (this.speaking()) { this.stopSaying(); return; }
    const s = v.card.steps[this.step()];
    const text = s ? s[this.lang()] : this.t('enjoy');
    this.speaking.set(true);
    this.sayNote.set('');
    speakOnPhone(text, this.lang(), 0.9,
      () => this.zone.run(() => this.speaking.set(false)),
      (why) => this.zone.run(() => this.sayNote.set(why)));
  }

  private stopSaying(): void {
    if (this.speaking() && typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    this.speaking.set(false);
  }

  private async keepAwake(): Promise<void> {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wl && !this.wake) this.wake = await wl.request('screen');
    } catch { /* the screen may sleep */ }
  }

  private releaseWake(): void { void this.wake?.release().catch(() => undefined); this.wake = null; }

  finish(): void {
    if (this.view()?.madeToday === null && !this.tryout) this.toggleMade();
    this.cooking.set(false);
    this.releaseWake();
  }

  // ── We made it ──

  toggleMade(): void {
    const v = this.view();
    if (!v) return;
    this.busy.set(true);
    const done = (madeToday: number | null) => {
      this.busy.set(false);
      this.view.update((x) => (x ? { ...x, madeToday } : x));
      this.madeChange.emit({ id: v.id, madeToday });
    };
    if (v.madeToday === null) {
      this.http.post<{ id: number }>(`/api/shopping/dinner/${encodeURIComponent(v.id)}/made`, {}).subscribe({ next: (r) => done(r.id), error: () => this.busy.set(false) });
    } else {
      this.http.delete(`/api/shopping/dinner/made/${v.madeToday}`).subscribe({ next: () => done(null), error: () => this.busy.set(false) });
    }
  }
}
