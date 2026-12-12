import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SocketService } from '../../core/socket/socket.service';
import { RecipeSheetComponent } from './recipe-sheet.component';
import { RecipeEditorComponent } from './recipe-editor.component';
import {
  RECIPE_LANGS, dishLook, duration, recipeOrder, recipeScore, storedRecipeLang, ui,
  type RecipeLang, type RecipeSummary, type UiWord,
} from './recipe-logic';

type Kind = 'all' | 'family' | RecipeSummary['cuisine'];
const KINDS: Kind[] = ['all', 'family', 'chinese', 'vietnamese', 'american'];

/**
 * The whole recipe book, on the Shopping page's Recipes tab: every dish HomeHub knows, found by any name or
 * ingredient in any language ("牛肉", "gà"), what you have for it first. Tap one for its card (recipe-sheet).
 * In the language last chosen on a recipe.
 */
@Component({
  selector: 'app-recipe-book',
  standalone: true,
  imports: [RecipeSheetComponent, RecipeEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .find { width: 100%; box-sizing: border-box; margin: 0.2rem 0 0.7rem; padding: 0.7rem 0.9rem; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 1rem; }
    .kinds { display: flex; gap: 0.4rem; overflow-x: auto; padding-bottom: 0.2rem; margin-bottom: 0.8rem; scrollbar-width: none; }
    .kinds button { flex: none; border: 1px solid var(--border); background: transparent; color: var(--text-muted); border-radius: 999px; padding: 0.4rem 0.9rem; font-size: 0.88rem; min-height: 36px; cursor: pointer; }
    .kinds button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 650; }
    .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 0.7rem; }
    .card { all: unset; box-sizing: border-box; display: flex; flex-direction: column; width: 100%; height: 100%; border-radius: 16px; overflow: hidden; background: var(--surface); cursor: pointer; -webkit-tap-highlight-color: transparent; transition: transform 0.15s; }
    .card:active { transform: scale(0.97); }
    .card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .pic { position: relative; height: 5.6rem; display: grid; place-items: center; font-size: 2.9rem; background: radial-gradient(120% 100% at 50% 0%, var(--to) 0%, var(--from) 100%); }
    .pic span { filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.35)); }
    .badge { position: absolute; top: 0.45rem; right: 0.45rem; padding: 0.12rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 750; background: rgba(0, 0, 0, 0.4); color: #fff; }
    .badge.full { background: #16a34a; }
    .badge.soon { background: #f59e0b; color: #1c1003; }
    .txt { padding: 0.55rem 0.7rem 0.7rem; display: flex; flex-direction: column; gap: 0.15rem; flex: 1; }
    .txt b { font-size: 0.98rem; line-height: 1.3; overflow-wrap: anywhere; }
    .txt small { font-size: 0.75rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .txt .min { margin-top: auto; padding-top: 0.25rem; }
    .none, .loading { text-align: center; color: var(--text-muted); padding: 2rem 1rem; }
  `],
  template: `
    <div [attr.lang]="tag()">
      <input class="find" type="search" [value]="typed()" (input)="typed.set($any($event.target).value)" [placeholder]="t('search')" [attr.aria-label]="t('recipes')" enterkeyhint="search" />
      <div class="kinds" role="group" [attr.aria-label]="t('recipes')">
        @for (k of kinds; track k) {
          @if (k !== 'family' || hasOwn()) {
            <button type="button" [attr.aria-pressed]="kind() === k" (click)="kind.set(k)">{{ k === 'family' ? '♥ ' + t(k) : t(k) }}</button>
          }
        }
      </div>
      @if (recipes() === null) {
        <p class="loading">…</p>
      } @else if (!shown().length && typed().trim()) {
        <p class="none">{{ t('noMatch') }}</p>
      } @else {
        <ul class="grid">
          @if (canAdd() && !typed().trim() && (kind() === 'all' || kind() === 'family')) {
            <li><button type="button" class="add-tile" (click)="editing.set({ id: null })"><span aria-hidden="true">👵🏻</span><b>{{ t('addRecipe') }}</b></button></li>
          }
          @for (r of shown(); track r.id) {
            @let look = lookOf(r);
            <li>
              <button type="button" class="card" (click)="open.set(r.id)" [style.--from]="look.from" [style.--to]="look.to">
                <span class="pic"><span aria-hidden="true">{{ look.emoji }}</span>
                  @if (r.own) { <span class="ownlabel">♥ {{ r.own.label || t('familyRecipe') }}</span> }
                  @if (r.of) {
                    <span class="badge" [class.full]="r.have === r.of" [class.soon]="r.useSoon && r.have < r.of" [attr.aria-label]="t('have', { n: r.have, of: r.of })">
                      {{ r.useSoon ? '⏳ ' : r.have === r.of ? '✓ ' : '' }}{{ r.have }}/{{ r.of }}</span>
                  }
                </span>
                <span class="txt">
                  <b>{{ r.names[lang()] }}</b>
                  <small>{{ other(r) }}</small>
                  <small class="min">⏱ {{ dur(r.minutes) }}</small>
                </span>
              </button>
            </li>
          }
        </ul>
      }
    </div>
    <app-recipe-sheet [recipeId]="open()" [canEdit]="canAdd() && canEdit(open())" (closed)="closed()" (edit)="editing.set({ id: $event })" (reopen)="open.set($event)" />
    @if (editing(); as e) {
      <app-recipe-editor [recipeId]="e.id" [canRead]="canRead()" (closed)="editing.set(null)" (saved)="saved($event)" />
    }
  `,
})
export class RecipeBookComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);

  readonly kinds = KINDS;
  readonly recipes = signal<RecipeSummary[] | null>(null);
  readonly typed = signal('');
  readonly kind = signal<Kind>('all');
  readonly open = signal<string | null>(null);
  /** Adding and changing family recipes: on phones, not on the shared wall display. */
  readonly canAdd = input(true);
  /** The family recipe being added (id null) or changed. */
  readonly editing = signal<{ id: string | null } | null>(null);
  readonly canRead = signal(false);
  private me: number | null = null;
  private admin = false;
  readonly hasOwn = computed(() => (this.recipes() ?? []).some((r) => r.own));
  readonly lang = signal<RecipeLang>(storedRecipeLang());
  readonly tag = computed(() => RECIPE_LANGS.find((l) => l.id === this.lang())!.tag);
  readonly shown = computed(() => (this.recipes() ?? [])
    .filter((r) => this.kind() === 'all' || (this.kind() === 'family' ? !!r.own : r.cuisine === this.kind()))
    .map((r) => ({ r, score: recipeScore(r, this.typed()) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || recipeOrder(a.r, b.r))
    .map((x) => x.r));
  private offs: (() => void)[] = [];

  ngOnInit(): void {
    this.load();
    this.offs.push(this.socket.onShopping(() => this.load()), this.socket.onReconnect(() => this.load()));
  }

  ngOnDestroy(): void { this.offs.forEach((off) => off()); }

  private load(): void {
    this.http.get<{ recipes: RecipeSummary[]; canRead: boolean; me: number; admin: boolean }>('/api/shopping/recipes').subscribe({
      next: (r) => { this.recipes.set(r.recipes); this.canRead.set(r.canRead); this.me = r.me; this.admin = r.admin; },
      error: () => this.recipes.set(this.recipes() ?? []),
    });
  }

  /** A family recipe this person may change: their own, or any for an administrator. */
  canEdit(id: string | null): boolean {
    const r = id ? (this.recipes() ?? []).find((x) => x.id === id) : null;
    return !!r?.own && (this.admin || (r.own.addedBy !== null && r.own.addedBy === this.me));
  }

  /** Kept: shown at once; deleted: the card closes. */
  saved(id: string | null): void {
    this.editing.set(null);
    this.open.set(null);
    this.lang.set(storedRecipeLang());
    this.load();
    if (id) setTimeout(() => this.open.set(id), 450);
  }

  /** The card closed: its language may have changed, and what's on the list. */
  closed(): void { this.open.set(null); this.lang.set(storedRecipeLang()); }

  t(word: UiWord, values: Record<string, string | number> = {}): string { return ui(word, this.lang(), values); }
  dur(min: number): string { return duration(min, this.lang()); }
  lookOf(r: RecipeSummary) { return dishLook(r.id, r.names.en, r.cuisine); }
  /** Its name in one other language: English under Chinese or Vietnamese, Cantonese under English. */
  other(r: RecipeSummary): string { return this.lang() === 'en' ? r.names.yue : r.names.en; }
}
