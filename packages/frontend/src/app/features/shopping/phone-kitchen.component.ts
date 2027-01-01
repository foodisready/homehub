import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { boughtText, locale } from './shopping-logic';
import { t } from '../../shared/ui-lang';

/** As demo/demo-kitchen.ts sends it (GET /api/shopping/phone-kitchen). */
interface Thing { keys: string[]; name: string; aisle: string; day: string; count: number; thawed: boolean; first?: boolean }
interface View { kitchen: Thing[]; freezer: Thing[] }
type Done = 'used' | 'frozen' | 'wasted' | 'out';
interface Mark { key: string; done: Done | null; at?: string }

const SETUP_URL = 'https://github.com/foodisready/homehub/blob/main/docs/GETTING_STARTED.md';
const UNDO_MS = 8000;

/**
 * HomeHub Shopping's Kitchen tab (2026-12-26): what's in the kitchen, from the trips saved on this phone, and the
 * freezer, each marked with a tap. Nothing is said aloud and nothing guesses how long a thing keeps: it says when it
 * was bought. Its answers come from demo/demo-kitchen.ts. HomeHub's own Kitchen tab (Use soon, In the freezer,
 * Tonight's dinner) is a different set of parts; this one ends by saying what that one adds.
 */
@Component({
  selector: 'app-phone-kitchen',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .box { margin: 0.9rem 0 0; padding: 0.75rem 0.9rem 0.45rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent); }
    .box.fresh { border-left: 3px solid var(--green); }
    .box.first { border-left: 3px solid #f59e0b; }
    .box.cold { border-left: 3px solid #60a5fa; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; }
    .head .n { font-size: 0.8rem; color: var(--text-muted); }
    .hint { font-size: 0.82rem; color: var(--text-muted); margin: 0.25rem 0 0.35rem; line-height: 1.45; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; padding: 0.5rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: none; }
    .what { flex: 1 1 9rem; min-width: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .name::first-letter { text-transform: uppercase; }
    .count { font-weight: 600; color: var(--text-muted); }
    .when { display: block; font-size: 0.8rem; color: var(--text-muted); }
    .when.old { color: #f59e0b; }
    .acts { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .acts button { font-size: 0.82rem; padding: 0.4rem 0.7rem; min-height: 38px; border-radius: 8px; border: 1px solid var(--border); background: transparent; color: var(--text); white-space: nowrap; }
    .acts .used { border-color: var(--green); color: var(--green); }
    .acts .out { border-color: #60a5fa; color: #93c5fd; }
    .undo { position: sticky; bottom: calc(var(--hh-bar, 0px) + 0.5rem); margin: 0.8rem 0 0; display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.55rem 0.5rem 0.55rem 0.9rem;
      border-radius: 12px; background: var(--text); color: var(--bg); font-size: 0.88rem; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
    .undo button { background: none; border: none; color: var(--accent); font-weight: 700; padding: 0.35rem 0.6rem; min-height: 36px; }
    .empty { margin: 0.9rem 0 0; padding: 1.4rem 1.1rem; border-radius: var(--radius); border: 1px dashed var(--border); text-align: center; color: var(--text-muted); font-size: 0.9rem; line-height: 1.55; }
    .empty .big { font-size: 2rem; display: block; margin-bottom: 0.3rem; }
    .empty b { color: var(--text); }
    .more { margin: 1.4rem 0 0.4rem; padding: 0.95rem 1rem; border-radius: var(--radius); background: color-mix(in srgb, var(--accent) 10%, var(--surface)); border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
    .more h3 { margin: 0 0 0.45rem; font-size: 0.98rem; }
    .more ul li { border: none; padding: 0.2rem 0; font-size: 0.88rem; line-height: 1.45; flex-wrap: nowrap; align-items: flex-start; }
    .more a { display: inline-block; margin-top: 0.5rem; color: var(--accent); font-weight: 650; font-size: 0.9rem; text-decoration: none; }
  `],
  template: `
    @if (view(); as v) {
      @if (!v.kitchen.length && !v.freezer.length) {
        <div class="empty">
          <span class="big" aria-hidden="true">🥬</span>
          <b>{{ t('Nothing in the kitchen yet.') }}</b><br />
          {{ t('After Done shopping, the fresh food you bought shows here. Tap Used, Freezer or Thrown out as it goes, and Recipes know what you have.') }}
        </div>
      }
      @if (firstOf(v).length) {
        <section class="box first" aria-labelledby="pk-first">
          <div class="head"><h2 id="pk-first">⏳ {{ t('Use these first') }}</h2><span class="n">{{ firstOf(v).length }}</span></div>
          <p class="hint">{{ t('The oldest fresh food from your trips: meat and fish after 3 days, the rest after 6.') }}</p>
          <ul>@for (g of firstOf(v); track g.keys[0]) { <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" /> }</ul>
        </section>
      }
      @if (restOf(v).length) {
        <section class="box fresh" aria-labelledby="pk-kitchen">
          <div class="head"><h2 id="pk-kitchen">{{ t('In the kitchen') }}</h2><span class="n">{{ restOf(v).length }}</span></div>
          <p class="hint">{{ t('Fresh food from your trips in the last two weeks. Tap what happened to it.') }}</p>
          <ul>@for (g of restOf(v); track g.keys[0]) { <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" /> }</ul>
        </section>
      }
      <ng-template #row let-g>
        <li>
          <div class="what">
            <span class="name">{{ g.name }}</span>@if (g.count > 1) { <span class="count"> ×{{ g.count }}</span> }
            <span class="when" [class.old]="g.first">{{ g.thawed ? t('out of the freezer') : bought(g.day) }}</span>
          </div>
          <div class="acts">
            <button type="button" class="used" (click)="mark(g, 'used')" [attr.aria-label]="t('Used {name}', { name: g.name })">{{ t('Used') }}</button>
            @if (!g.thawed) { <button type="button" (click)="mark(g, 'frozen')" [attr.aria-label]="t('{name} is in the freezer', { name: g.name })">{{ t('Freezer') }}</button> }
            <button type="button" (click)="mark(g, 'wasted')" [attr.aria-label]="t('Threw out {name}', { name: g.name })">{{ t('Thrown out') }}</button>
          </div>
        </li>
      </ng-template>
      @if (v.freezer.length) {
        <section class="box cold" aria-labelledby="pk-freezer">
          <div class="head"><h2 id="pk-freezer">🧊 {{ t('In the freezer') }}</h2><span class="n">{{ v.freezer.length }}</span></div>
          <ul>
            @for (g of v.freezer; track g.keys[0]) {
              <li>
                <div class="what">
                  <span class="name">{{ g.name }}</span>@if (g.count > 1) { <span class="count"> ×{{ g.count }}</span> }
                  <span class="when">{{ t('in the freezer since {day}', { day: dayText(g.day) }) }}</span>
                </div>
                <div class="acts">
                  <button type="button" class="out" (click)="mark(g, 'out')" [attr.aria-label]="t('Take {name} out of the freezer', { name: g.name })">{{ t('Take out') }}</button>
                  <button type="button" (click)="mark(g, 'wasted')" [attr.aria-label]="t('Threw out {name}', { name: g.name })">{{ t('Thrown out') }}</button>
                </div>
              </li>
            }
          </ul>
        </section>
      }
      @if (undone(); as u) {
        <div class="undo" role="status"><span>{{ doneText(u.done, u.name) }}</span><button type="button" (click)="undo()">{{ t('Undo') }}</button></div>
      }
    }
    @if (error()) { <p class="hint" role="alert">{{ error() }}</p> }

    <aside class="more" aria-labelledby="pk-more">
      <h3 id="pk-more">🏠 {{ t('HomeHub’s Kitchen tab does more') }}</h3>
      <ul>
        <li><span aria-hidden="true">⏳&nbsp;</span><span>{{ t('Knows how long each thing keeps, and what to use first.') }}</span></li>
        <li><span aria-hidden="true">🔊&nbsp;</span><span>{{ t('Tells you on the speakers before something spoils.') }}</span></li>
        <li><span aria-hidden="true">🍲&nbsp;</span><span>{{ t('Suggests tonight’s dinner from what you have.') }}</span></li>
        <li><span aria-hidden="true">👨‍👩‍👧&nbsp;</span><span>{{ t('Kept for the whole family, from everyone’s receipts.') }}</span></li>
      </ul>
      <a [href]="setupUrl" target="_blank" rel="noopener">{{ t('How to set up HomeHub') }} ›</a>
    </aside>
  `,
})
export class PhoneKitchenComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  readonly view = signal<View | null>(null);
  readonly error = signal('');
  readonly undone = signal<{ name: string; done: Done; before: Mark[] } | null>(null);
  readonly setupUrl = SETUP_URL;
  readonly t = t;
  private undoTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.http.get<View>('/api/shopping/phone-kitchen').subscribe({ next: (v) => this.view.set(v), error: () => this.view.set({ kitchen: [], freezer: [] }) });
  }

  ngOnDestroy(): void { clearTimeout(this.undoTimer); }

  firstOf(v: View): Thing[] { return v.kitchen.filter((g) => g.first); }
  restOf(v: View): Thing[] { return v.kitchen.filter((g) => !g.first); }
  bought(day: string): string { return boughtText(day); }
  dayText(day: string): string {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
  }

  doneText(done: Done, name: string): string {
    return done === 'used' ? t('{name}: used.', { name }) : done === 'frozen' ? t('{name}: in the freezer.', { name })
      : done === 'out' ? t('{name}: taken out of the freezer.', { name }) : t('{name}: thrown out.', { name });
  }

  /** Marks a row (every trip it stands for); Undo puts back exactly what each was. */
  mark(g: Thing, done: Done): void {
    this.send(g.keys.map((key) => ({ key, done })), (before) => {
      clearTimeout(this.undoTimer);
      this.undone.set({ name: g.name, done, before });
      this.undoTimer = setTimeout(() => this.undone.set(null), UNDO_MS);
    });
  }

  undo(): void {
    const u = this.undone();
    if (!u) return;
    clearTimeout(this.undoTimer);
    this.undone.set(null);
    this.send(u.before, () => undefined);
  }

  private send(marks: Mark[], then: (before: Mark[]) => void): void {
    this.error.set('');
    this.http.post<View & { before: Mark[] }>('/api/shopping/phone-kitchen/marks', { marks }).subscribe({
      next: (r) => { this.view.set({ kitchen: r.kitchen, freezer: r.freezer }); then(r.before); },
      error: () => this.error.set(t('It couldn’t be saved. Try again.')),
    });
  }
}
