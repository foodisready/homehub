import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SocketService } from '../../core/socket/socket.service';
import { RecipeSheetComponent } from './recipe-sheet.component';
import { RecipeBookComponent } from './recipe-book.component';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { t, uiLang, type HomeHubLang } from '../../shared/ui-lang';

/** A dish that uses what's in the kitchen (the backend's family/dinner.ts). */
interface Idea {
  id: string; en: string; yue: string; zh: string; vi: string;
  uses: { productId: number; name: string; daysLeft: number | null; frozen?: boolean }[];
  missing: string[];
  /** Of what it needs, what's on the shopping list already. */
  onList: string[];
  /** Times the family made it lately; a favourite once made often. */
  made: number;
  favourite: boolean;
  /** Today's "We made it", to undo. */
  madeToday: number | null;
}

/**
 * Tonight's dinner: two or three everyday dishes that use what's in the kitchen, what needs eating first above
 * all, from HomeHub's own recipe book. What a dish still needs goes on the list in one tap. Shows only with an idea.
 * "We made it" teaches it what the family likes: those come first, marked ♥.
 */
@Component({
  selector: 'app-dinner-ideas',
  standalone: true,
  imports: [RecipeSheetComponent, RecipeBookComponent, ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.embedded]': 'embedded()' },
  styles: [`
    :host { display: block; }
    :host(.embedded) .dinner { margin: 0; padding: 0 0 0.2rem; border: none; background: none; }
    .dinner { margin: 0.9rem 0 0; padding: 0.75rem 0.9rem 0.45rem; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg-card, transparent); }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.25rem; font-weight: 600; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { padding: 0.45rem 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: none; }
    .dish { all: unset; display: block; font-weight: 600; overflow-wrap: anywhere; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .dish:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
    .recipe { display: inline-flex; align-items: center; gap: 0.25rem; margin-left: 0.15rem; padding: 0.12rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 650; vertical-align: 0.1em;
      color: #fbbf24; background: color-mix(in srgb, #f59e0b 16%, transparent); border: 1px solid color-mix(in srgb, #f59e0b 45%, transparent); white-space: nowrap; }
    .other { font-weight: 400; color: var(--text-muted); }
    .uses, .needs { display: block; font-size: 0.8rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .uses b, .uses .soon { color: #f59e0b; font-weight: 500; }
    .needs button { background: none; border: none; color: var(--accent); padding: 0.2rem 0.3rem; font-size: 0.8rem; }
    .added { color: var(--green); }
    .fav { color: #e11d48; font-size: 0.78rem; font-weight: 500; white-space: nowrap; }
    .made { display: flex; align-items: center; gap: 0.4rem; margin-top: 0.15rem; font-size: 0.8rem; }
    .made button { min-height: 32px; padding: 0.2rem 0.6rem; border-radius: 6px; border: 1px solid var(--border); background: none; color: var(--text); font-size: 0.8rem; }
    .made .done { color: var(--green); }
    .made .undo { border: none; color: var(--accent); padding: 0.2rem 0.3rem; }
    .head { display: flex; align-items: center; gap: 0.6rem; }
    .head h2 { flex: 1; }
    .all { border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 999px; padding: 0.35rem 0.85rem; font-size: 0.85rem; min-height: 36px; cursor: pointer; white-space: nowrap; }
    .none { margin: 0.3rem 0 0.4rem; color: var(--text-muted); font-size: 0.9rem; }
    /* On the kitchen's wall display: read from a step away. */
    .on-wall .dish { font-size: 1.12rem; }
    .on-wall .uses, .on-wall .needs, .on-wall .made { font-size: 0.92rem; }
    .on-wall li { padding: 0.65rem 0; }
    .book { position: fixed; inset: 0; z-index: 1100; display: flex; flex-direction: column; background: var(--bg); animation: up 0.3s cubic-bezier(0.22, 1, 0.36, 1) both; }
    @keyframes up { from { transform: translateY(30px); opacity: 0; } to { transform: none; opacity: 1; } }
    .book-head { display: flex; align-items: center; gap: 0.6rem; padding: 1rem 1.1rem 0.4rem; }
    .book-head h2 { flex: 1; margin: 0; font-size: 1.35rem; text-transform: none; letter-spacing: 0; color: var(--text); }
    .book-x { width: 2.6rem; height: 2.6rem; border-radius: 50%; border: 1px solid var(--border); background: transparent; color: var(--text); display: grid; place-items: center; padding: 0; cursor: pointer; }
    .book-body { flex: 1; overflow-y: auto; padding: 0.3rem 1.1rem 1.5rem; overscroll-behavior: contain; }
  `],
  template: `
    @if (ideas().length || wall()) {
      <section class="dinner" [class.on-wall]="wall()" [attr.aria-labelledby]="embedded() ? null : 'dinner-title'">
        @if (!embedded()) {
          <div class="head"><h2 id="dinner-title">{{ t('Tonight’s dinner?') }}</h2>
            @if (wall()) { <button type="button" class="all" (click)="bookOpen.set(true)">📖 {{ t('All recipes') }} ›</button> }</div>
        }
        @if (!ideas().length) { <p class="none">{{ t('Nothing in the kitchen to suggest from tonight. Browse all the recipes instead.') }}</p> }
        <ul>
          @for (d of ideas(); track d.id) {
            <li>
              <button type="button" class="dish" (click)="openRecipe.set(d.id)" [attr.aria-label]="t('Recipe for {name}', { name: d[lang] })">@if (lang === 'en') { {{ d.en }} <span class="other" lang="zh-Hant">· {{ d.yue }}</span> <span class="other" lang="vi">· {{ d.vi }}</span>} @else { {{ d[lang] }} <span class="other" lang="en">· {{ d.en }}</span>}
                @if (d.id.startsWith('own-')) { <span class="fav"> ♥ {{ t('family recipe') }}</span> }
                @else if (d.favourite) { <span class="fav" [title]="t('Made {n} times lately', { n: d.made })"> ♥ {{ t('family favourite') }}</span> }
                <span class="recipe" aria-hidden="true">📖 {{ t('Recipe') }}</span></button>
              <span class="uses">{{ t('Uses') }}
                @if (lang === 'en') {
                @for (u of d.uses; track u.productId; let last = $last) {
                  @if (u.daysLeft !== null && u.daysLeft <= 2) { <b>{{ lower(u.name) }}</b> } @else { {{ lower(u.name) }} }@if (u.frozen && !wall()) { ({{ t('from the freezer') }})}{{ last ? '' : ', ' }}
                }
                } @else {
                  <!-- Another language: its own list mark (、 in Chinese), with no space before it. -->
                  @for (u of d.uses; track u.productId; let last = $last) {<span [class.soon]="u.daysLeft !== null && u.daysLeft <= 2">{{ lower(u.name) }}</span>@if (u.frozen) {<span>（{{ t('from the freezer') }}）</span>}{{ last ? '' : sep }}}
                }
              </span>
              @if (d.missing.length) {
                <span class="needs">{{ t('Needs') }}
                  @for (m of d.missing; track m; let last = $last) {
                    {{ m }}@if (d.onList.includes(m) || added().has(d.id)) { <span class="added"> ({{ t('on the list') }})</span> }{{ last ? '' : sep }}
                  }
                  @if (!added().has(d.id) && toAdd(d).length) { <button type="button" (click)="addMissing(d)">{{ t('Add to list') }}</button> }
                </span>
              }
              <span class="made">
                @if (d.madeToday !== null) {
                  <span class="done" role="status">✓ {{ t('Made today') }}</span>
                  <button type="button" class="undo" (click)="undoMade(d)" [disabled]="busy()">{{ t('Undo') }}</button>
                } @else {
                  <button type="button" (click)="made(d)" [disabled]="busy()" [attr.aria-label]="t('We made {name}', { name: d[lang] })">{{ t('We made it') }}</button>
                }
              </span>
            </li>
          }
        </ul>
      </section>
    }
    <app-recipe-sheet [recipeId]="openRecipe()" [favourite]="openFavourite()" (closed)="openRecipe.set(null)" (madeChange)="madeFromRecipe($event)" (reopen)="openRecipe.set($event)" />
    @if (bookOpen()) {
      <div class="book" hhToBody role="dialog" aria-modal="true" [attr.aria-label]="t('Recipes')">
        <div class="book-head"><h2>📖 {{ t('Recipes') }}</h2><button type="button" class="book-x" (click)="bookOpen.set(false)" [attr.aria-label]="t('Close')">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="book-body"><app-recipe-book [canAdd]="false" /></div>
      </div>
    }
  `,
})
export class DinnerIdeasComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);
  /** Inside the Dashboard's Kitchen card: no frame or heading of its own. */
  readonly embedded = input(false);
  /** On the wall display: always shown, with All recipes to browse the book (no adding: that's for phones). */
  readonly wall = input(false);
  readonly bookOpen = signal(false);
  readonly t = t;
  /** The dish named in the language on screen first (the person's own, never on the wall display). */
  /** Dinner ideas come in HomeHub's four languages; Spanish (HomeHub Shopping's only) shows the English. */
  readonly lang: HomeHubLang = uiLang() === 'es' ? 'en' : uiLang() as HomeHubLang;
  /** Between names: ", ", or 、 in Chinese. */
  readonly sep = this.lang === 'yue' || this.lang === 'zh' ? '、' : ', ';
  readonly ideas = signal<Idea[]>([]);
  readonly added = signal<Set<string>>(new Set());
  readonly busy = signal(false);
  /** The dish whose recipe is open. */
  readonly openRecipe = signal<string | null>(null);
  readonly openFavourite = computed(() => this.ideas().find((d) => d.id === this.openRecipe())?.favourite ?? false);
  private offs: (() => void)[] = [];

  ngOnInit(): void {
    this.load();
    this.offs.push(this.socket.onShopping(() => this.load()), this.socket.onReconnect(() => this.load()));
  }

  ngOnDestroy(): void { this.offs.forEach((off) => off()); }

  private load(): void {
    this.http.get<{ ideas: Idea[] }>('/api/shopping/dinner').subscribe({ next: (r) => this.ideas.set(r.ideas), error: () => undefined });
  }

  /** "tofu", "Ground pork" as "ground pork": names in English letters in lower case, others as they are. */
  lower(name: string): string { return /^[\x00-\x7f]+$/.test(name) ? name.toLowerCase() : name; }

  /** "We made it": the dishes made often come first. The change comes back as shopping:changed. */
  made(d: Idea): void {
    this.busy.set(true);
    this.http.post<{ id: number }>(`/api/shopping/dinner/${encodeURIComponent(d.id)}/made`, {}).subscribe({
      next: (r) => { this.busy.set(false); this.ideas.update((all) => all.map((x) => (x.id === d.id ? { ...x, madeToday: r.id } : x))); },
      error: () => this.busy.set(false),
    });
  }

  undoMade(d: Idea): void {
    if (d.madeToday === null) return;
    this.busy.set(true);
    this.http.delete(`/api/shopping/dinner/made/${d.madeToday}`).subscribe({
      next: () => { this.busy.set(false); this.ideas.update((all) => all.map((x) => (x.id === d.id ? { ...x, madeToday: null } : x))); },
      error: () => { this.busy.set(false); this.load(); },
    });
  }

  /** "We made it" from the recipe card, kept here too. */
  madeFromRecipe(e: { id: string; madeToday: number | null }): void {
    this.ideas.update((all) => all.map((x) => (x.id === e.id ? { ...x, madeToday: e.madeToday } : x)));
  }

  /** What it needs that isn't on the list yet. */
  toAdd(d: Idea): string[] { return d.missing.filter((m) => !d.onList.includes(m)); }

  /** Added with the dish, so the list says what it's for ("for Beef pho"). */
  addMissing(d: Idea): void {
    this.http.post('/api/shopping/items', { names: this.toAdd(d), dish: d.id }).subscribe({
      next: () => this.added.update((s) => new Set(s).add(d.id)),
      error: () => undefined,
    });
  }
}
