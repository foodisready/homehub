import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal, viewChild } from '@angular/core';
import { ShoppingComponent } from '../features/shopping/shopping.component';
import { sampleState, emptyState, stateFromPlan } from './demo-home';
import { bringBack, changed, loadState, markSaved, saveState, takeBackup } from './demo-store';
import { TryoutBackupsComponent } from './tryout-backups.component';
import type { Backup } from './backups';
import { TryoutTourComponent } from './tryout-tour.component';
import { TryoutChatComponent } from './tryout-chat.component';
import type { ChatButton } from './chat-help';
import { TryoutKeepingService } from './tryout-keeping';
import { TryoutTipComponent, TryoutTipsService, type TipAction } from './tryout-tip.component';
import { importText, readImport } from '../features/shopping/shopping-import';
import { TRYOUT_URL } from '../features/shopping/shopping-logic';
import { ShareQrComponent } from '../shared/share-qr.component';
import { SHOPPING_LANGS, saveUiLang, t, uiLang, type UiLang } from '../shared/ui-lang';
import { SHOPPING_VERSION } from './version';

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
/**
 * HomeHub Shopping's own feedback address (2026-12-27): Send feedback opens the phone's email app with it, the GitHub
 * form beside it. Empty until the address is made; Send feedback then goes straight to GitHub, as before.
 */
const FEEDBACK_EMAIL = 'homehub2628@gmail.com';
const SETUP_URL = 'https://github.com/foodisready/homehub/blob/main/docs/GETTING_STARTED.md';

/**
 * The shopping try-out on GitHub Pages (2026-12-20): HomeHub's real Shopping page (the list, Shop mode, the cart
 * with prices, Done shopping and Spending), answered in the browser by demo-api.ts. A first visit is offered a
 * sample list; Save my list writes a file HomeHub's Shopping page can import.
 */
@Component({
  selector: 'app-tryout',
  standalone: true,
  imports: [ShoppingComponent, ShareQrComponent, TryoutTourComponent, TryoutChatComponent, TryoutTipComponent, TryoutBackupsComponent],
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
    .welcome .steps { list-style: none; counter-reset: step; margin: 0 0 0.9rem; padding: 0; display: grid; gap: 0.4rem; font-size: 0.92rem; }
    .welcome .steps li::before { counter-increment: step; content: counter(step); flex: none; width: 1.4rem; height: 1.4rem; border-radius: 50%; background: var(--accent); color: #fff; font-size: 0.78rem; font-weight: 700; display: grid; place-items: center; }
    .welcome .small { margin: 0.7rem 0 0; font-size: 0.8rem; }
    .welcome .link { background: none; border: none; padding: 0; color: var(--accent); font: inherit; text-decoration: underline; min-height: 0; }
    .after { max-width: 720px; margin: -5rem auto max(9rem, calc(var(--hh-bar, 0px) + 1.5rem)); padding: 0 1rem; color: var(--text-muted); font-size: 0.88rem; line-height: 1.55; }
    .after a { color: var(--accent); }
    .langs .menu { min-width: 11rem; }
    .lang-row { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0 0 0.8rem; }
    .lang-row button { min-height: 2.2rem; padding: 0 0.75rem; border-radius: 999px; background: none; border: 1px solid var(--border); color: var(--text-muted); font-size: 0.85rem; }
    .lang-row button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); font-weight: 650; }
    /* 💬 Ask, beside the Shopping page's title (kept at the top on a phone), so it never covers the list. */
    .ask { margin-left: auto; min-height: 2.4rem; padding: 0 0.95rem 0 0.8rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--accent);
      color: var(--text); font-size: 0.9rem; font-weight: 650; white-space: nowrap; }
  `],
  template: `
    <header class="top">
      <a class="home" href="../" [attr.aria-label]="t('HomeHub: about it')"><img src="icons/icon.svg" alt="" /><span style="display:flex;flex-direction:column;line-height:1.15">HomeHub <small>{{ t('Shopping') }}</small></span></a>
      @if (canSpeak) {
        <button type="button" class="listen" (click)="listen()" [attr.aria-pressed]="speaking()" [attr.aria-label]="speaking() ? t('Stop') : t('Listen to what this does')">{{ speaking() ? t('■ Stop') : t('🔊 Listen') }}</button>
      }
      <div class="more langs">
        <button type="button" class="listen" (click)="langMenu.set(!langMenu()); tips.used('lang')" [attr.aria-expanded]="langMenu()" [attr.aria-label]="t('Language') + ': ' + langName">🌐 {{ langShort }}</button>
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
            <button type="button" role="menuitem" (click)="showMe()">{{ t('▶ Show me around') }}</button>
            <button type="button" role="menuitem" (click)="sample()">{{ t('Try with a sample list') }}</button>
            <button type="button" role="menuitem" (click)="save()">{{ t('Save a copy') }}</button>
            <button type="button" role="menuitem" (click)="openBox.click()">{{ t('Open a saved copy') }}</button>
            <button type="button" role="menuitem" (click)="menu.set(false); backingUp.set(true)">{{ t('Backups') }}</button>
            <button type="button" role="menuitem" (click)="startOver()">{{ t('Start over') }}</button>
            <button type="button" role="menuitem" (click)="menu.set(false); share()">{{ t('Share with a friend (QR code)') }}</button>
            @if (tips.off()) { <button type="button" role="menuitem" (click)="menu.set(false); tips.again()">{{ t('Show tips again') }}</button> }
            <a role="menuitem" href="tags.html">{{ t('🏷 Price tags to practice scanning') }}</a>
            <a role="menuitem" href="../">{{ t('What is HomeHub?') }}</a>
            <a role="menuitem" [href]="setupUrl" target="_blank" rel="noopener">{{ t('Set up HomeHub at home') }}</a>
            @if (feedbackEmail) { <button type="button" role="menuitem" (click)="openFeedback()">{{ t('💬 Send feedback') }}</button> }
            @else { <a role="menuitem" [href]="feedbackUrl" target="_blank" rel="noopener">{{ t('💬 Send feedback') }}</a> }
            <a role="menuitem" [href]="donateUrl" target="_blank" rel="noopener">{{ t('♥ Support HomeHub') }}</a>
            <p style="margin:0.3rem 0 0;padding:0.5rem 0.8rem 0.3rem;border-top:1px solid var(--border);font-size:0.78rem;color:var(--text-muted)">HomeHub Shopping {{ version }}</p>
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
            <li><span aria-hidden="true">🍽</span>{{ t('See what goes on groceries and on eating out') }}</li>
            <li><span aria-hidden="true">📵</span>{{ t('Works with no signal') }}</li>
            <li><span aria-hidden="true">🔒</span>{{ t('Private: kept on your phone, nothing sent anywhere') }}</li>
          </ul>
          <div class="btns">
            <button type="button" class="btn-primary" (click)="showMe()">{{ t('▶ Show me') }}</button>
            <button type="button" class="btn-ghost" (click)="welcome()">{{ t('Start my own list') }}</button>
          </div>
          <p class="small">{{ t('Free, nothing to sign up for.') }} <button type="button" class="link" (click)="sample()">{{ t('Or try a sample list on your own') }}</button></p>
          <p class="small"><a class="link" href="tags.html">{{ t('🏷 No shop nearby? Practice 📷 on sample price tags') }}</a></p>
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

    @if (feedback()) {
      <section class="welcome" aria-labelledby="fb-h">
        <div>
          <h2 id="fb-h">{{ t('💬 Send feedback') }}</h2>
          <p>{{ t('What’s wrong, missing or confusing? A line or two is plenty, and a screenshot helps.') }}</p>
          <div class="btns">
            <a class="btn-primary" [href]="mailUrl()" (click)="feedback.set(false)" style="display:inline-flex;align-items:center;min-height:2.8rem;padding:0 1.1rem;text-decoration:none;border-radius:var(--radius)">{{ t('✉️ Email it') }}</a>
            <button type="button" class="btn-ghost" (click)="feedback.set(false)">{{ t('Close') }}</button>
          </div>
          <p class="small">{{ t('Your list isn’t sent: only what you write. Or use') }} <a class="link" [href]="feedbackUrl" target="_blank" rel="noopener">{{ t('GitHub (public, needs an account)') }}</a>.</p>
        </div>
      </section>
    }

    @if (homeCard(); as kind) {
      <section class="welcome" aria-labelledby="home-h">
        <div>
          @if (kind === 'in-app') {
            <h2 id="home-h">{{ t('Open it in your phone’s browser') }}</h2>
            <p>{{ t('This page is open inside {app}, and what you keep here may not stay. Open it in Safari or Chrome and keep it there.', { app: keeping.inApp ?? '' }) }}</p>
            <ol class="steps">
              <li>{{ t('Tap ⋯ at the top, then Open in browser. Or copy the address and paste it there.') }}</li>
              @if (hasOwn()) { <li>{{ t('Your list doesn’t move by itself: Save a copy here, then ⋯ More → Open a saved copy there.') }}</li> }
            </ol>
            <div class="btns">
              <button type="button" class="btn-primary" (click)="copyAddress()">{{ copied() ? t('Copied') : t('Copy the address') }}</button>
              @if (hasOwn()) { <button type="button" class="btn-ghost" (click)="save()">{{ t('Save a copy') }}</button> }
              <button type="button" class="btn-ghost" (click)="keeping.homeTipLater()">{{ t('Not now') }}</button>
            </div>
          } @else {
            <h2 id="home-h">{{ t('Keep it on your Home Screen') }}</h2>
            @if (kind === 'install') {
              <p>{{ t('It opens like an app, with one tap, and works with no signal.') }}</p>
            } @else {
              <p>{{ t('On an iPhone, what’s kept here is erased if it isn’t opened for 7 days. On the Home Screen it stays, and opens like an app.') }}</p>
              <ol class="steps">
                <li>{{ kind === 'safari' ? t('Tap Share ⬆︎ in Safari (under ⋯ if you don’t see it).') : t('Tap Share ⬆︎ by the address bar.') }}</li>
                <li>{{ t('Tap Add to Home Screen (scroll down if it isn’t there), then Add.') }}</li>
                <li>{{ t('Open it from its icon from then on. If your list isn’t there, use ⋯ More → Open a saved copy.') }}</li>
              </ol>
            }
            <div class="btns">
              @if (kind === 'install') { <button type="button" class="btn-primary" (click)="keeping.install()">{{ t('Add to home screen') }}</button> }
              @else if (hasOwn()) { <button type="button" class="btn-primary" (click)="save()">{{ t('Save a copy first') }}</button> }
              <button type="button" class="btn-ghost" (click)="keeping.homeTipLater()">{{ t('Not now') }}</button>
            </div>
          }
        </div>
      </section>
    }

    @if (touring()) { <app-tryout-tour (closed)="touring.set(false)" (ownList)="ownList()" /> }

    @if (backingUp()) { @defer { <app-tryout-backups (closed)="backingUp.set(false)" (picked)="restore($event)" /> } }
    @if (sharing()) {
      <app-share-qr [url]="shareUrl" [title]="t('Try HomeHub’s shopping list')" [note]="t('Scan with a phone’s camera to open it. Free, nothing to sign up for, and the list stays on that phone.')" (closed)="sharing.set(false)" />
    }
    <input #openBox type="file" accept=".json,application/json" hidden (change)="open($event)" />
    @if (note()) { <p role="status" style="max-width:720px;margin:0.6rem auto 0;padding:0 1rem;color:var(--green);font-size:0.9rem">{{ note() }}</p> }

    <app-shopping>
      <button shopping-head type="button" class="ask" (click)="openChat()" [attr.aria-label]="t('Ask a question about your shopping, or how to use it')">💬 {{ t('Ask|button') }}</button>
      @if (!homeCard() && !why() && !touring()) { <app-tryout-tip shopping-tip (act)="tipAct($event)" /> }
    </app-shopping>

    @defer (when chat()) {
      @if (chat()) { <app-tryout-chat (closed)="chat.set(false)" (act)="chatAct($event)" /> }
    }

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
  /** ⋯ More → Backups open. */
  readonly backingUp = signal(false);
  readonly shareUrl = TRYOUT_URL;
  /** What's wrong, missing or confusing: a public form on GitHub (.github/ISSUE_TEMPLATE/shopping-feedback.yml). */
  readonly feedbackUrl = FEEDBACK_URL;
  /** HomeHub Shopping's feedback address; empty until there is one (Send feedback goes to GitHub). */
  readonly feedbackEmail = FEEDBACK_EMAIL;
  readonly version = SHOPPING_VERSION;
  readonly feedback = signal(false);
  openFeedback(): void { this.menu.set(false); this.feedback.set(true); scrollTo({ top: 0 }); }
  /** The email, ready to write: two questions to answer, and which language and phone, to help put it right. */
  mailUrl(): string {
    const ua = navigator.userAgent;
    const phone = /iPad/.test(ua) ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'computer';
    const body = `${t('What were you trying to do?')}\n\n\n${t('What happened?')}\n\n\n— HomeHub Shopping ${SHOPPING_VERSION} · ${this.langName} · ${phone}${this.keeping.inApp ? ` (${this.keeping.inApp})` : ''}`;
    return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(t('HomeHub Shopping feedback'))}&body=${encodeURIComponent(body)}`;
  }

  /**
   * Keep it on your Home Screen (2026-12-27, TryoutKeepingService.homeTip): from the second day it's opened, or after
   * a trip of their own; inside an app's own browser (WeChat, Zalo…) straight away, since what's kept there may not stay.
   */
  readonly homeCard = computed(() => {
    const kind = this.keeping.homeTip();
    if (!kind || !this.welcomed() || this.why() || this.touring() || this.feedback() || this.shown()?.justSaved()) return null;
    return kind === 'in-app' || this.keeping.visitDays >= 2 || this.ownTrips() > 0 ? kind : null;
  });
  /** Something of their own to bring along: a list or a trip. */
  readonly hasOwn = computed(() => { changed(); const s = loadState(); return s.trips.some((x) => !x.sample) || s.items.length > 0; });
  readonly copied = signal(false);
  copyAddress(): void {
    void navigator.clipboard?.writeText(location.href).then(() => { this.copied.set(true); setTimeout(() => this.copied.set(false), 2500); });
  }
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
    void takeBackup().then(() => saveState(emptyState())).then(() => { forgetPageCopy(); location.reload(); });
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
    void takeBackup().then(() => saveState(sampleState())).then(() => { forgetPageCopy(); location.reload(); });
    return true;
  }

  startOver(): void {
    this.menu.set(false);
    if (!confirm(t('Clear the list and the trips on this phone?'))) return;
    void takeBackup().then(() => saveState(emptyState())).then(() => { forgetPageCopy(); location.reload(); });
  }

  readonly keeping = inject(TryoutKeepingService);
  /** What's been used, and the tip under the list (tryout-tip.component.ts). */
  readonly tips = inject(TryoutTipsService);
  openChat(): void { this.chat.set(true); this.tips.used('ask'); }
  share(): void { this.sharing.set(true); this.tips.used('share'); }
  /** A tip's button: the part it's about. */
  tipAct(a: TipAction): void {
    if (a.startsWith('tab:')) { this.page().setTab(a.slice(4) as 'kitchen' | 'recipes'); scrollTo({ top: 0 }); return; }
    switch (a) {
      case 'tags': location.href = 'tags.html'; break;
      case 'ask': this.openChat(); break;
      case 'send': void this.page().sendList(); break;
      case 'lang': scrollTo({ top: 0 }); this.langMenu.set(true); this.tips.used('lang'); break;
      case 'share': this.share(); break;
      case 'dining': this.page().addMeal(); scrollTo({ top: 0 }); break;
    }
  }
  readonly note = signal<string | null>(null);

  /** 💬 Ask (tryout-chat.component.ts, loaded the first time it opens): answered on the phone, nothing sent. */
  readonly chat = signal(false);
  private readonly page = viewChild.required(ShoppingComponent);
  /** The same, for what's shown before it's there: the Home Screen card waits while Trip saved is said. */
  private readonly shown = viewChild(ShoppingComponent);
  /** A button under an answer: the part it's about. */
  chatAct(b: ChatButton): void {
    const a = b.do;
    // Added from Ask: on the list as if typed (ShoppingStore), and Ask stays open to say so.
    if (a === 'add') { for (const n of b.names ?? []) this.page().addOne(n); return; }
    if (a === 'setup') { window.open(SETUP_URL, '_blank', 'noopener'); return; }
    this.chat.set(false);
    if (a.startsWith('tab:')) { this.page().setTab(a.slice(4) as 'list' | 'kitchen' | 'spending' | 'recipes'); scrollTo({ top: 0 }); return; }
    switch (a) {
      case 'save': this.save(); break;
      case 'backups': this.backingUp.set(true); break;
      case 'open': this.openBox()?.nativeElement.click(); break;
      case 'tags': location.href = 'tags.html'; break;
      case 'tour': this.showMe(); break;
      case 'sample': this.sample(); break;
      case 'feedback': this.openFeedback(); break;
      case 'share': this.share(); break;
      case 'dining': this.page().addMeal(); scrollTo({ top: 0 }); break;
    }
  }
  private readonly openBox = viewChild<{ nativeElement: HTMLInputElement }>('openBox');

  /** The file HomeHub's Import a saved list reads, and Open a saved copy here. */
  save(): void {
    this.menu.set(false);
    this.tips.used('save');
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
    await takeBackup();
    await saveState(stateFromPlan(plan));
    await markSaved();
    forgetPageCopy();
    location.reload();
  }

  /** Bring back a backup: asked first; what's here now is backed up before it's replaced. */
  async restore(b: Backup): Promise<void> {
    const day = new Date(b.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    if (!confirm(t('Put the backup from {day} in place of what’s on this phone? What’s here now is backed up first.', { day }))) return;
    this.backingUp.set(false);
    await bringBack(b);
    forgetPageCopy();
    location.reload();
  }
}
