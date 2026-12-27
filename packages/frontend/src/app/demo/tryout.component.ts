import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { ShoppingComponent } from '../features/shopping/shopping.component';
import { sampleState, emptyState, stateFromPlan } from './demo-home';
import { changed, loadState, markSaved, saveState } from './demo-store';
import { TryoutTourComponent } from './tryout-tour.component';
import { TryoutKeepingService } from './tryout-keeping';
import { importText, readImport } from '../features/shopping/shopping-import';
import { TRYOUT_URL } from '../features/shopping/shopping-logic';
import { ShareQrComponent } from '../shared/share-qr.component';
import { SHOPPING_LANGS, saveUiLang, t, uiLang, type UiLang } from '../shared/ui-lang';

const WELCOMED_KEY = 'homehub.tryout.welcomed';
/** Show me around after the sample list is put in (the page reloads in between). */
const TOUR_KEY = 'homehub.tryout.tour';
/** Why HomeHub? was shown, after the fifth trip of their own. */
const WHY_KEY = 'homehub.tryout.why';
/** Trips of their own before Why HomeHub? is said. */
const WHY_AFTER = 5;
/** The Shopping page's own copy of the list (shopping-store.ts), so a fresh start doesn't flash the old one. */
const forgetPageCopy = () => { try { localStorage.removeItem('homehub.shopping.offline'); } catch { /* none */ } };
/** What 🔊 Listen says: about 45 seconds. */
const LISTEN_TEXT = 'This is HomeHub’s shopping list, and you can use it right now, on this phone. Make your list by typing, or by talking to your phone’s keyboard. In the store, tap Start shopping: your list is sorted aisle by aisle. Tap each thing as it goes in your cart, and type its price, or take a photo of the price tag. You’ll see your total before you reach the till, and if you set a budget, how much is left. At the till, type the receipt’s total, and it tells you if something doesn’t match, so you can ask before you leave. Or take a photo of the receipt: your phone reads what you bought and what it cost. Next time, it shows what each thing cost last time. Everything stays on your phone, and it works with no signal. Save a copy now and then, so you don’t lose it. To see it in action, tap More, then Show me around. And when you set up HomeHub at home, the whole family shares one list.';

/** Needs a free GitHub account; it warns not to paste anything private, since it's public. */
const FEEDBACK_URL = 'https://github.com/foodisready/homehub/issues/new?template=shopping-feedback.yml';
const SETUP_URL = 'https://github.com/foodisready/homehub/blob/main/docs/GETTING_STARTED.md';

/**
 * The shopping try-out on GitHub Pages (2026-12-20): HomeHub's real Shopping page (the list, Shop mode, the cart
 * with prices, Done shopping and Spending), answered in the browser by demo-api.ts. A first visit is offered a
 * sample list; Save my list writes a file HomeHub's Shopping page can import.
 */
@Component({
  selector: 'app-tryout',
  standalone: true,
  imports: [ShoppingComponent, ShareQrComponent, TryoutTourComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .top { display: flex; align-items: center; gap: 0.6rem; max-width: 720px; margin: 0 auto; padding: calc(0.7rem + env(safe-area-inset-top, 0px)) 1rem 0; }
    .top a.home { display: flex; align-items: center; gap: 0.45rem; color: var(--text); text-decoration: none; font-weight: 700; flex: 1 0 auto; }
    @media (max-width: 420px) { .top { gap: 0.4rem; } .top .listen, .top .more > button { padding: 0 0.6rem; } }
    /* Large text or zoom (about 260 wide): the name on its own row, the buttons under it on the right. */
    @media (max-width: 340px) { .top { flex-wrap: wrap; } .top a.home { flex-basis: 100%; } .top a.home + * { margin-left: auto; } }
    .top img { width: 1.6rem; height: 1.6rem; }
    .top small { color: var(--text-muted); font-weight: 500; }
    .more { position: relative; }
    .listen { min-height: 2.4rem; padding: 0 0.85rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: var(--text); font-size: 0.85rem; white-space: nowrap; }
    .listen[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
    .more > button { min-height: 2.4rem; padding: 0 0.9rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: var(--text); font-size: 0.85rem; }
    .menu { position: absolute; right: 0; top: calc(100% + 0.35rem); z-index: 30; min-width: 14rem; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 0.3rem; box-shadow: 0 12px 30px rgba(0,0,0,0.45); }
    .menu button, .menu a { display: block; width: 100%; text-align: left; padding: 0.7rem 0.8rem; border-radius: 8px; background: none; border: none; color: var(--text); font-size: 0.95rem; text-decoration: none; }
    .menu button:hover, .menu a:hover { background: var(--bg); }
    .welcome { max-width: 720px; margin: 0.8rem auto 0; padding: 0 1rem; }
    .welcome > div { padding: 1rem 1.1rem; border-radius: var(--radius, 14px); background: var(--surface); border: 1px solid var(--border); line-height: 1.5; }
    .welcome h2 { margin: 0 0 0.3rem; font-size: 1.1rem; }
    .welcome p { margin: 0 0 0.8rem; color: var(--text-muted); font-size: 0.92rem; }
    .welcome .btns { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .welcome .btns button { min-height: 2.8rem; padding: 0 1.1rem; }
    .welcome ul { list-style: none; margin: 0 0 0.9rem; padding: 0; display: grid; gap: 0.35rem; }
    .welcome li { display: flex; gap: 0.55rem; align-items: baseline; font-size: 0.95rem; }
    .welcome li span { width: 1.4rem; flex: none; text-align: center; }
    .welcome .small { margin: 0.7rem 0 0; font-size: 0.8rem; }
    .welcome .link { background: none; border: none; padding: 0; color: var(--accent); font: inherit; text-decoration: underline; min-height: 0; }
    .after { max-width: 720px; margin: -5rem auto max(9rem, calc(var(--hh-bar, 0px) + 1.5rem)); padding: 0 1rem; color: var(--text-muted); font-size: 0.88rem; line-height: 1.55; }
    .after a { color: var(--accent); }
    .langs .menu { min-width: 11rem; }
    .lang-row { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0 0 0.8rem; }
    .lang-row button { min-height: 2.2rem; padding: 0 0.75rem; border-radius: 999px; background: none; border: 1px solid var(--border); color: var(--text-muted); font-size: 0.85rem; }
    .lang-row button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); font-weight: 650; }
  `],
  template: `
    <header class="top">
      <a class="home" href="../" [attr.aria-label]="t('HomeHub: about it')"><img src="icons/icon.svg" alt="" /><span style="display:flex;flex-direction:column;line-height:1.15">HomeHub <small>{{ t('Shopping') }}</small></span></a>
      @if (canSpeak) {
        <button type="button" class="listen" (click)="listen()" [attr.aria-pressed]="speaking()" [attr.aria-label]="speaking() ? t('Stop') : t('Listen to what this does')">{{ speaking() ? t('■ Stop') : t('🔊 Listen') }}</button>
      }
      <div class="more langs">
        <button type="button" class="listen" (click)="langMenu.set(!langMenu())" [attr.aria-expanded]="langMenu()" [attr.aria-label]="t('Language') + ': ' + langName">🌐 {{ langShort }}</button>
        @if (langMenu()) {
          <div class="menu" role="menu">
            @for (l of langs; track l.id) {
              <button type="button" role="menuitemradio" [attr.aria-checked]="l.id === lang" [attr.lang]="l.speech" (click)="setLang(l.id)">{{ l.id === lang ? '✓ ' : '' }}{{ l.name }}</button>
            }
          </div>
        }
      </div>
      <div class="more">
        <button type="button" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()">{{ t('⋯ More') }}</button>
        @if (menu()) {
          <div class="menu" role="menu">
            <button type="button" role="menuitem" (click)="showMe()">{{ t('▶ Show me around (20 seconds)') }}</button>
            <button type="button" role="menuitem" (click)="sample()">{{ t('Try with a sample list') }}</button>
            <button type="button" role="menuitem" (click)="save()">{{ t('Save a copy') }}</button>
            <button type="button" role="menuitem" (click)="openBox.click()">{{ t('Open a saved copy') }}</button>
            <button type="button" role="menuitem" (click)="startOver()">{{ t('Start over') }}</button>
            <button type="button" role="menuitem" (click)="menu.set(false); sharing.set(true)">{{ t('Share with a friend (QR code)') }}</button>
            <a role="menuitem" href="tags.html">{{ t('🏷 Price tags to practise scanning') }}</a>
            <a role="menuitem" href="../">{{ t('What is HomeHub?') }}</a>
            <a role="menuitem" [href]="setupUrl" target="_blank" rel="noopener">{{ t('Set up HomeHub at home') }}</a>
            <a role="menuitem" [href]="feedbackUrl" target="_blank" rel="noopener">{{ t('💬 Send feedback') }}</a>
            <a role="menuitem" [href]="donateUrl" target="_blank" rel="noopener">{{ t('♥ Support HomeHub') }}</a>
          </div>
        }
      </div>
    </header>

    @if (!welcomed()) {
      <section class="welcome" aria-labelledby="welcome-h">
        <div>
          <div class="lang-row" role="group" [attr.aria-label]="t('Language')">
            @for (l of langs; track l.id) {
              <button type="button" [attr.lang]="l.speech" [attr.aria-pressed]="l.id === lang" (click)="setLang(l.id)">{{ l.name }}</button>
            }
          </div>
          <h2 id="welcome-h">{{ t('A shopping list that does the sums') }}</h2>
          <ul>
            <li><span aria-hidden="true">🧮</span>{{ t('Know your total before the till') }}</li>
            <li><span aria-hidden="true">✓</span>{{ t('Catch checkout mistakes') }}</li>
            <li><span aria-hidden="true">🏷️</span>{{ t('Know a good price when you see one') }}</li>
            <li><span aria-hidden="true">📵</span>{{ t('Works with no signal') }}</li>
            <li><span aria-hidden="true">🔒</span>{{ t('Private: kept on your phone, nothing sent anywhere') }}</li>
          </ul>
          <div class="btns">
            <button type="button" class="btn-primary" (click)="showMe()">{{ t('▶ Show me (20 seconds)') }}</button>
            <button type="button" class="btn-ghost" (click)="welcome()">{{ t('Start my own list') }}</button>
          </div>
          <p class="small">{{ t('Free, nothing to sign up for.') }} <button type="button" class="link" (click)="sample()">{{ t('Or try a sample list on your own') }}</button></p>
          <p class="small"><a class="link" href="tags.html">{{ t('🏷 No shop nearby? Practise 📷 on sample price tags') }}</a></p>
        </div>
      </section>
    }

    @if (why()) {
      <section class="welcome" aria-labelledby="why-h">
        <div>
          <h2 id="why-h">{{ t('{n} trips kept. Why HomeHub?', { n: ownTrips() }) }}</h2>
          <p>{{ t('With HomeHub at home, you also get:') }}</p>
          <ul style="margin:0.4rem 0 0.6rem;padding-left:0;list-style:none;display:grid;gap:0.45rem;line-height:1.45">
            <li><span aria-hidden="true">🥬 </span><b>{{ t('HomeHub’s Kitchen tab does more: it knows how long each thing keeps, tells you on the speakers before something spoils, and suggests tonight’s dinner from what you have.') }}</b></li>
            <li><span aria-hidden="true">👨‍👩‍👧 </span>{{ t('One list for the whole family, by phone, Chat or voice.') }}</li>
            <li><span aria-hidden="true">🧾 </span>{{ t('Claude reads receipts, writing out their short names.') }}</li>
            <li><span aria-hidden="true">♥ </span>{{ t('Family recipes from a photo of a recipe card, in every language.') }}</li>
          </ul>
          <p>{{ t('It runs on a small box in your home, free and open source.') }}</p>
          <div class="btns">
            <a class="btn-primary" [href]="setupUrl" target="_blank" rel="noopener" (click)="whySeen()" style="display:inline-flex;align-items:center;min-height:2.8rem;padding:0 1.1rem;text-decoration:none;border-radius:var(--radius)">{{ t('How to set it up') }}</a>
            <button type="button" class="btn-ghost" (click)="whySeen()">{{ t('Not now') }}</button>
          </div>
        </div>
      </section>
    }

    @if (touring()) { <app-tryout-tour (closed)="touring.set(false)" (ownList)="ownList()" /> }

    @if (sharing()) {
      <app-share-qr [url]="shareUrl" [title]="t('Try HomeHub’s shopping list')" [note]="t('Scan with a phone’s camera to open it. Free, nothing to sign up for, and the list stays on that phone.')" (closed)="sharing.set(false)" />
    }
    <input #openBox type="file" accept=".json,application/json" hidden (change)="open($event)" />
    @if (note()) { <p role="status" style="max-width:720px;margin:0.6rem auto 0;padding:0 1rem;color:var(--green);font-size:0.9rem">{{ note() }}</p> }

    <app-shopping />

    <p class="after">{{ t('With HomeHub at home, the whole family shares one list, and its Kitchen tab tells you what to use up and what to cook tonight.') }}
      {{ t('To bring this list in, tap ⋯ More → Save a copy here, then Import a saved list on HomeHub’s Shopping page.') }}
      <a [href]="setupUrl" target="_blank" rel="noopener">{{ t('How to set up HomeHub') }}</a>
      <span style="display:block;margin-top:0.8rem">{{ t('HomeHub Shopping and HomeHub are free and open source. If it’s useful to you, a donation helps keep it going (any amount from $3, through Stripe; it doesn’t buy anything extra).') }}
      <a [href]="donateUrl" target="_blank" rel="noopener">{{ t('Donate') }}</a></span></p>
  `,
})
export class TryoutComponent {
  /** The menu closes on a tap anywhere outside it, or Escape. */
  @HostListener('document:pointerdown', ['$event'])
  outside(e: Event): void {
    const at = e.target as Element | null;
    if (this.menu() && !at?.closest?.('.more:not(.langs)')) this.menu.set(false);
    if (this.langMenu() && !at?.closest?.('.langs')) this.langMenu.set(false);
  }
  @HostListener('document:keydown.escape')
  escape(): void { this.menu.set(false); this.langMenu.set(false); }

  readonly t = t;
  readonly menu = signal(false);
  /** The language on screen (shared/ui-lang.ts): chosen here, kept on this phone; the page reloads in it. */
  readonly langMenu = signal(false);
  readonly langs = SHOPPING_LANGS;
  readonly lang = uiLang();
  readonly langShort = SHOPPING_LANGS.find((l) => l.id === this.lang)!.short;
  readonly langName = SHOPPING_LANGS.find((l) => l.id === this.lang)!.name;
  setLang(l: UiLang): void {
    this.langMenu.set(false);
    if (l === this.lang) return;
    saveUiLang(l);
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    location.reload();
  }
  /** The QR code to pass the try-out on (ShareQrComponent). */
  readonly sharing = signal(false);
  readonly shareUrl = TRYOUT_URL;
  /** What's wrong, missing or confusing: a public form on GitHub (.github/ISSUE_TEMPLATE/shopping-feedback.yml). */
  readonly feedbackUrl = FEEDBACK_URL;
  /** The same donation link as HomeHub's Settings and the README (Stripe). */
  readonly donateUrl = 'https://buy.stripe.com/aFabIUfbD70fgk7fmY2B200';

  /** 🔊 Listen: what the try-out does, said by the phone's own voice (the Web Speech API; nothing to download). */
  readonly canSpeak = typeof speechSynthesis !== 'undefined';
  readonly speaking = signal(false);
  listen(): void {
    if (this.speaking()) { speechSynthesis.cancel(); this.speaking.set(false); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t(LISTEN_TEXT));
    // The phone's own voice for the language on screen: Cantonese (zh-HK), Mandarin (zh-CN) or Vietnamese.
    const want = SHOPPING_LANGS.find((l) => l.id === this.lang)!.speech.toLowerCase(), base = want.slice(0, 2);
    const norm = (x: string) => x.toLowerCase().replace('_', '-');
    const exact = speechSynthesis.getVoices().filter((v) => norm(v.lang) === want);
    const near = this.lang === 'yue' ? speechSynthesis.getVoices().filter((v) => /yue|zh-hk|cantonese/i.test(norm(v.lang) + ' ' + v.name))
      : speechSynthesis.getVoices().filter((v) => norm(v.lang).startsWith(base));
    const voices = exact.length ? exact : near;
    u.voice = voices.find((v) => /natural|google|samantha|neural|premium|enhanced/i.test(v.name)) ?? voices[0] ?? null;
    u.lang = u.voice?.lang ?? want;
    u.rate = 1;
    u.onend = u.onerror = () => this.speaking.set(false);
    this.speaking.set(true);
    speechSynthesis.speak(u);
  }
  readonly welcomed = signal(this.wasWelcomed());

  /** Show me around: on the sample list, so put that in first (the page reloads), then the tour. */
  readonly touring = signal(this.tourNext());
  private tourNext(): boolean {
    try { const t = sessionStorage.getItem(TOUR_KEY) === '1'; sessionStorage.removeItem(TOUR_KEY); return t; } catch { return false; }
  }
  showMe(): void {
    this.menu.set(false);
    try { sessionStorage.setItem(TOUR_KEY, '1'); } catch { /* the tour starts without the reload */ }
    if (!this.sample()) try { sessionStorage.removeItem(TOUR_KEY); } catch { /* none */ }
  }
  /** Start my own list, from the tour's last card: the sample cleared, no question asked (it was only the sample). */
  ownList(): void {
    this.touring.set(false);
    void saveState(emptyState()).then(() => { forgetPageCopy(); location.reload(); });
  }

  /** Trips of the visitor's own (not the sample's). */
  readonly ownTrips = computed(() => { changed(); return loadState().trips.filter((t) => !t.sample).length; });
  private readonly whyDone = signal(this.seen(WHY_KEY));
  /** After the fifth trip: what HomeHub at home would add, said once. */
  readonly why = computed(() => !this.whyDone() && this.ownTrips() >= WHY_AFTER);
  whySeen(): void {
    try { localStorage.setItem(WHY_KEY, '1'); } catch { /* this visit only */ }
    this.whyDone.set(true);
  }
  private seen(key: string): boolean {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  }
  readonly setupUrl = SETUP_URL;

  private wasWelcomed(): boolean {
    try { return localStorage.getItem(WELCOMED_KEY) === '1' || loadState().items.length > 0 || loadState().trips.length > 0; } catch { return true; }
  }

  welcome(): void {
    try { localStorage.setItem(WELCOMED_KEY, '1'); } catch { /* this visit only */ }
    this.welcomed.set(true);
  }

  /** A week's groceries and four earlier trips with prices, in place of what's here. False when they'd rather keep theirs. */
  sample(): boolean {
    const s = loadState();
    if ((s.items.length || s.trips.some((t) => !t.sample)) && !confirm(t('Put a sample list in place of yours?'))) { this.menu.set(false); return false; }
    this.welcome();
    void saveState(sampleState()).then(() => { forgetPageCopy(); location.reload(); });
    return true;
  }

  startOver(): void {
    this.menu.set(false);
    if (!confirm(t('Clear the list and the trips on this phone?'))) return;
    void saveState(emptyState()).then(() => { forgetPageCopy(); location.reload(); });
  }

  private keeping = inject(TryoutKeepingService);
  readonly note = signal<string | null>(null);

  /** The file HomeHub's Import a saved list reads, and Open a saved copy here. */
  save(): void {
    this.menu.set(false);
    void this.keeping.save();
  }

  /** Open a saved copy: on a new phone, or after the browser cleared it. */
  async open(e: Event): Promise<void> {
    this.menu.set(false);
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const plan = readImport(await file.text());
    if (typeof plan === 'string') { alert(plan); return; }
    const s = loadState();
    if ((s.items.length || s.trips.some((t) => !t.sample)) && !confirm(t('Put the copy ({what}) in place of what’s on this phone?', { what: importText(plan) }))) return;
    this.welcome();
    await saveState(stateFromPlan(plan));
    await markSaved();
    forgetPageCopy();
    location.reload();
  }
}
