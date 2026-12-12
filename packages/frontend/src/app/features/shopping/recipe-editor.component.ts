import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { shrink, type Photo } from './photo';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { RECIPE_LANGS, RECIPE_LANG_KEY, storedRecipeLang, ui, type Cuisine, type RecipeLang, type UiWord } from './recipe-logic';

/** A family recipe in one language, as the backend's family/recipes/own.ts checks it. */
interface Draft {
  lang: RecipeLang; name: string; label: string | null; cuisine: Cuisine;
  serves: number; prepMin: number; cookMin: number;
  ingredients: { name: string; amount: string; match: string | null; pantry: boolean; optional: boolean }[];
  steps: { text: string; min: number | null }[];
  tip: string | null; original: string | null;
}

type Step = 'choose' | 'photos' | 'typed' | 'reading' | 'form' | 'saving';
const MAX_PHOTOS = 4;
const KINDS: Cuisine[] = ['chinese', 'vietnamese', 'american', 'other'];

const blank = (lang: RecipeLang): Draft => ({
  lang, name: '', label: null, cuisine: 'other', serves: 4, prepMin: 15, cookMin: 20,
  ingredients: [{ name: '', amount: '', match: null, pantry: false, optional: false }],
  steps: [{ text: '', min: null }], tip: null, original: null,
});

/**
 * Adding a family recipe, or changing one: from a photo or pasted text read by Claude, or filled in; then checked
 * here and saved, written by Claude in the other three languages (backend family/recipes/own.ts). In the language
 * it's written in, its words too: an elder adding one in 粵語 reads 材料 and 做法.
 */
@Component({
  selector: 'app-recipe-editor',
  standalone: true,
  hostDirectives: [ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="re-root" (keydown.escape)="cancel()">
      <div class="re-scrim" (click)="cancel()"></div>
      <section class="re-sheet" role="dialog" aria-modal="true" [attr.aria-label]="title()" [attr.lang]="tag()">
        <header class="re-head">
          <h2>{{ title() }}</h2>
          <button type="button" class="re-x" (click)="cancel()" [attr.aria-label]="t('cancel')">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>
        <div class="re-body">
          @if (step() !== 'saving' && step() !== 'reading') {
            <div class="re-langs" role="group" [attr.aria-label]="t('writtenIn')">
              <span>{{ t('writtenIn') }}</span>
              @for (l of langs; track l.id) {
                <button type="button" [attr.aria-pressed]="lang() === l.id" [attr.lang]="l.tag" (click)="setLang(l.id)">{{ l.name }}</button>
              }
            </div>
          }
          @switch (step()) {
            @case ('choose') {
              <div class="re-ways">
                <button type="button" class="re-way" (click)="step.set('photos')" [disabled]="!canRead()">
                  <span class="re-ico">📷</span><b>{{ t('fromPhoto') }}</b><small>{{ canRead() ? t('fromPhotoSub') : t('needsClaude') }}</small></button>
                <button type="button" class="re-way" (click)="step.set('typed')" [disabled]="!canRead()">
                  <span class="re-ico">✍️</span><b>{{ t('typeIt') }}</b><small>{{ canRead() ? t('typeItSub') : t('needsClaude') }}</small></button>
                <button type="button" class="re-way" (click)="fillIn()">
                  <span class="re-ico">📝</span><b>{{ t('fillIn') }}</b><small>{{ t('fillInSub') }}</small></button>
              </div>
              @if (canRead()) { <p class="re-note">{{ t('privacy') }}</p> }
            }
            @case ('photos') {
              <div class="re-photos">
                @for (p of photos(); track p.url; let i = $index) {
                  <div class="re-photo"><img [src]="p.url" alt="" /><button type="button" (click)="removePhoto(i)" [attr.aria-label]="t('delete')">✕</button></div>
                }
              </div>
              @if (photos().length < maxPhotos) {
                <label class="re-pick">{{ photos().length ? t('addAnother') : t('addPhoto') }}
                  <input type="file" accept="image/*" multiple (change)="addPhotos($event)" hidden /></label>
              }
              <p class="re-note">{{ t('privacy') }}</p>
              <div class="re-actions">
                <button type="button" class="re-ghost" (click)="step.set('choose')">‹</button>
                <button type="button" class="re-primary" (click)="read()" [disabled]="!photos().length || preparing()">{{ t('readIt') }}</button>
              </div>
            }
            @case ('typed') {
              <textarea class="re-paste" rows="10" [value]="typed()" (input)="typed.set($any($event.target).value)" [placeholder]="t('pasteHere')" maxlength="8000"></textarea>
              <p class="re-note">{{ t('privacy') }}</p>
              <div class="re-actions">
                <button type="button" class="re-ghost" (click)="step.set('choose')">‹</button>
                <button type="button" class="re-primary" (click)="read()" [disabled]="!typed().trim()">{{ t('readIt') }}</button>
              </div>
            }
            @case ('reading') { <p class="re-wait"><span class="re-spin" aria-hidden="true"></span>{{ t('reading') }}</p> }
            @case ('saving') { <p class="re-wait"><span class="re-spin" aria-hidden="true"></span>{{ canRead() ? t('saving') : t('savingPlain') }}</p> }
            @case ('form') {
              @if (d(); as v) {
                @if (fromClaude()) { <p class="re-check">⚠️ {{ t('checkIt') }}</p> }
                <label class="re-f"><span>{{ t('dishName') }}</span><input [value]="v.name" (input)="set('name', val($event))" maxlength="80" /></label>
                <label class="re-f"><span>{{ t('whose') }}</span><input [value]="v.label ?? ''" (input)="set('label', val($event) || null)" maxlength="40" /></label>
                <div class="re-row3">
                  <label class="re-f"><span>{{ t('servesLabel') }}</span><input type="number" min="1" max="20" inputmode="numeric" [value]="v.serves" (input)="set('serves', num($event))" /></label>
                  <label class="re-f"><span>{{ t('prepLabel') }}</span><input type="number" min="0" inputmode="numeric" [value]="v.prepMin" (input)="set('prepMin', num($event))" /></label>
                  <label class="re-f"><span>{{ t('cookLabel') }}</span><input type="number" min="0" inputmode="numeric" [value]="v.cookMin" (input)="set('cookMin', num($event))" /></label>
                </div>
                <div class="re-kinds" role="group" [attr.aria-label]="t('kind')">
                  @for (k of kinds; track k) { <button type="button" [attr.aria-pressed]="v.cuisine === k" (click)="set('cuisine', k)">{{ t(k) }}</button> }
                </div>

                <h3>{{ t('ingredients') }}</h3>
                @for (i of v.ingredients; track $index; let n = $index) {
                  <div class="re-ing">
                    <input class="re-iname" [value]="i.name" (input)="setIng(n, 'name', val($event))" [placeholder]="t('ingredientName')" maxlength="120" />
                    <input class="re-iamt" [value]="i.amount" (input)="setIng(n, 'amount', val($event))" [placeholder]="t('amount')" maxlength="60" />
                    <button type="button" class="re-chip" [attr.aria-pressed]="i.pantry" (click)="setIng(n, 'pantry', !i.pantry)" [title]="t('pantryShort')">🧂</button>
                    <button type="button" class="re-del" (click)="dropIng(n)" [attr.aria-label]="t('delete')" [disabled]="v.ingredients.length === 1">✕</button>
                  </div>
                }
                <button type="button" class="re-add" (click)="addIng()">{{ t('addIngredient') }}</button>

                <h3>{{ t('steps') }}</h3>
                @for (s of v.steps; track $index; let n = $index) {
                  <div class="re-step">
                    <span class="re-num">{{ n + 1 }}</span>
                    <textarea rows="2" [value]="s.text" (input)="setStep(n, 'text', val($event))" maxlength="700"></textarea>
                    <div class="re-stepside">
                      <input type="number" min="0" inputmode="numeric" [value]="s.min ?? ''" (input)="setStep(n, 'min', num($event) || null)" [attr.aria-label]="t('timerMin')" placeholder="⏱" />
                      <button type="button" class="re-del" (click)="dropStep(n)" [attr.aria-label]="t('delete')" [disabled]="v.steps.length === 1">✕</button>
                    </div>
                  </div>
                }
                <p class="re-hint">⏱ = {{ t('timerMin') }}</p>
                <button type="button" class="re-add" (click)="addStep()">{{ t('addStep') }}</button>

                <label class="re-f"><span>{{ t('tipLabel') }}</span><textarea rows="2" [value]="v.tip ?? ''" (input)="set('tip', val($event) || null)" maxlength="500"></textarea></label>
                @if (v.original) {
                  <details class="re-orig"><summary>{{ t('original') }}</summary><pre>{{ v.original }}</pre></details>
                }
              }
            }
          }
          @if (error()) { <p class="re-err" role="alert">{{ error() }}</p> }
        </div>
        @if (step() === 'form') {
          <footer class="re-foot">
            @if (recipeId()) { <button type="button" class="re-danger" (click)="remove()">{{ t('delete') }}</button> }
            <span class="re-grow"></span>
            <button type="button" class="re-ghost" (click)="cancel()">{{ t('cancel') }}</button>
            <button type="button" class="re-primary" (click)="save()">{{ t('save') }}</button>
          </footer>
        }
      </section>
    </div>
  `,
})
export class RecipeEditorComponent {
  private http = inject(HttpClient);

  /** The family recipe to change; null to add one. */
  readonly recipeId = input<string | null>(null);
  readonly canRead = input(false);
  readonly closed = output<void>();
  /** Kept: its id, to open it. Null when deleted. */
  readonly saved = output<string | null>();

  readonly langs = RECIPE_LANGS;
  readonly kinds = KINDS;
  readonly maxPhotos = MAX_PHOTOS;
  readonly lang = signal<RecipeLang>(storedRecipeLang());
  readonly step = signal<Step>('choose');
  readonly photos = signal<Photo[]>([]);
  readonly typed = signal('');
  readonly preparing = signal(false);
  readonly d = signal<Draft | null>(null);
  readonly fromClaude = signal(false);
  readonly error = signal('');

  constructor() {
    // Changing one: its draft, in the language it was written in.
    effect(() => {
      const id = this.recipeId();
      if (!id) return;
      untracked(() => {
        this.step.set('reading');
        this.http.get<{ draft: Draft }>(`/api/shopping/recipes/${encodeURIComponent(id)}/draft`).subscribe({
          next: (r) => { this.d.set(r.draft); this.lang.set(r.draft.lang); this.step.set('form'); },
          error: (e: HttpErrorResponse) => { this.error.set(e.error?.error ?? 'It couldn’t be opened.'); this.step.set('form'); },
        });
      });
    });
  }

  tag(): string { return RECIPE_LANGS.find((l) => l.id === this.lang())!.tag; }
  t(word: UiWord): string { return ui(word, this.lang()); }
  title(): string { return this.t(this.recipeId() ? 'editRecipe' : 'addRecipe'); }
  val(e: Event): string { return (e.target as HTMLInputElement).value; }
  num(e: Event): number { const n = Number((e.target as HTMLInputElement).value); return Number.isFinite(n) ? n : 0; }

  /** The language it's written in; changing an existing one asks for its draft in that language. */
  setLang(l: RecipeLang): void {
    this.lang.set(l);
    try { localStorage.setItem(RECIPE_LANG_KEY, l); } catch { /* this visit only */ }
    const id = this.recipeId();
    if (id && this.step() === 'form') {
      this.http.get<{ draft: Draft }>(`/api/shopping/recipes/${encodeURIComponent(id)}/draft?lang=${l}`).subscribe({ next: (r) => this.d.set(r.draft) });
    } else {
      this.d.update((x) => (x ? { ...x, lang: l } : x));
    }
  }

  fillIn(): void { this.d.set(blank(this.lang())); this.fromClaude.set(false); this.step.set('form'); }

  async addPhotos(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])].slice(0, MAX_PHOTOS - this.photos().length);
    input.value = '';
    this.preparing.set(true);
    try {
      for (const f of files) { const p = await shrink(f); this.photos.update((all) => [...all, p]); }
    } catch { this.error.set('A photo couldn’t be prepared. Try another.'); }
    this.preparing.set(false);
  }

  removePhoto(i: number): void { this.photos.update((all) => all.filter((_, k) => k !== i)); }

  read(): void {
    const was = this.step();
    this.error.set('');
    this.step.set('reading');
    const body = was === 'photos' ? { lang: this.lang(), photos: this.photos().map((p) => ({ data: p.data, type: p.type })) } : { lang: this.lang(), text: this.typed() };
    this.http.post<{ draft: Draft }>('/api/shopping/recipes/read', body).subscribe({
      next: (r) => { this.d.set(r.draft); this.fromClaude.set(true); this.step.set('form'); },
      error: (e: HttpErrorResponse) => { this.error.set(e.error?.error ?? 'The recipe couldn’t be read. Try again.'); this.step.set(was); },
    });
  }

  set<K extends keyof Draft>(k: K, v: Draft[K]): void { this.d.update((x) => (x ? { ...x, [k]: v } : x)); }
  setIng(n: number, k: 'name' | 'amount' | 'pantry', v: string | boolean): void {
    this.d.update((x) => (x ? { ...x, ingredients: x.ingredients.map((i, j) => (j === n ? { ...i, [k]: v, ...(k === 'pantry' && v ? { match: null } : {}) } : i)) } : x));
  }
  addIng(): void { this.d.update((x) => (x ? { ...x, ingredients: [...x.ingredients, { name: '', amount: '', match: null, pantry: false, optional: false }] } : x)); }
  dropIng(n: number): void { this.d.update((x) => (x ? { ...x, ingredients: x.ingredients.filter((_, j) => j !== n) } : x)); }
  setStep(n: number, k: 'text' | 'min', v: string | number | null): void {
    this.d.update((x) => (x ? { ...x, steps: x.steps.map((s, j) => (j === n ? { ...s, [k]: v } : s)) } : x));
  }
  addStep(): void { this.d.update((x) => (x ? { ...x, steps: [...x.steps, { text: '', min: null }] } : x)); }
  dropStep(n: number): void { this.d.update((x) => (x ? { ...x, steps: x.steps.filter((_, j) => j !== n) } : x)); }

  save(): void {
    const draft = this.d();
    if (!draft) return;
    this.error.set('');
    this.step.set('saving');
    const id = this.recipeId();
    const req = id ? this.http.put<{ id: string }>(`/api/shopping/recipes/${encodeURIComponent(id)}`, { draft: { ...draft, lang: this.lang() } })
      : this.http.post<{ id: string }>('/api/shopping/recipes', { draft: { ...draft, lang: this.lang() } });
    req.subscribe({
      next: (r) => this.saved.emit(r.id),
      error: (e: HttpErrorResponse) => { this.error.set(e.error?.error ?? 'It couldn’t be saved. Try again.'); this.step.set('form'); },
    });
  }

  remove(): void {
    const id = this.recipeId();
    if (!id || !confirm(this.t('deleteSure'))) return;
    this.http.delete(`/api/shopping/recipes/${encodeURIComponent(id)}`).subscribe({
      next: () => this.saved.emit(null),
      error: (e: HttpErrorResponse) => this.error.set(e.error?.error ?? 'It couldn’t be deleted.'),
    });
  }

  cancel(): void { if (this.step() !== 'saving') this.closed.emit(); }
}
