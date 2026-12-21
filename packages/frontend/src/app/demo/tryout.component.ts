import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { ShoppingComponent } from '../features/shopping/shopping.component';
import { sampleState, emptyState, stateFromPlan } from './demo-home';
import { changed, loadState, markSaved, saveState } from './demo-store';
import { TryoutTourComponent } from './tryout-tour.component';
import { TryoutKeepingService } from './tryout-keeping';
import { importText, readImport } from '../features/shopping/shopping-import';
import { TRYOUT_URL } from '../features/shopping/shopping-logic';
import { ShareQrComponent } from '../shared/share-qr.component';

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
const LISTEN_TEXT = 'This is HomeHub’s shopping list, and you can use it right now, on this phone. '
  + 'Make your list by typing, or by talking to your phone’s keyboard. In the store, tap Start shopping: your list is sorted aisle by aisle. '
  + 'Tap each thing as it goes in your cart, and type its price, or take a photo of the price tag. '
  + 'You’ll see your total before you reach the till, and if you set a budget, how much is left. '
  + 'At the till, type the receipt’s total, and it tells you if something doesn’t match, so you can ask before you leave. '
  + 'Next time, it shows what each thing cost last time. '
  + 'Everything stays on your phone, and it works with no signal. Save a copy now and then, so you don’t lose it. '
  + 'To see it in action, tap More, then Show me around. '
  + 'And when you set up HomeHub at home, the whole family shares one list, and a photo of the receipt fills everything in.';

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
    .top a.home { display: flex; align-items: center; gap: 0.45rem; color: var(--text); text-decoration: none; font-weight: 700; flex: 1; min-width: 0; }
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
    .after { max-width: 720px; margin: -5rem auto 9rem; padding: 0 1rem; color: var(--text-muted); font-size: 0.88rem; line-height: 1.55; }
    .after a { color: var(--accent); }
  `],
  template: `
    <header class="top">
      <a class="home" href="../" aria-label="HomeHub: about it"><img src="icons/icon.svg" alt="" /><span style="display:flex;flex-direction:column;line-height:1.15">HomeHub <small>shopping try-out</small></span></a>
      @if (canSpeak) {
        <button type="button" class="listen" (click)="listen()" [attr.aria-pressed]="speaking()" [attr.aria-label]="speaking() ? 'Stop' : 'Listen to what this does'">{{ speaking() ? '■ Stop' : '🔊 Listen' }}</button>
      }
      <div class="more">
        <button type="button" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()">⋯ More</button>
        @if (menu()) {
          <div class="menu" role="menu">
            <button type="button" role="menuitem" (click)="showMe()">▶ Show me around (20 seconds)</button>
            <button type="button" role="menuitem" (click)="sample()">Try with a sample list</button>
            <button type="button" role="menuitem" (click)="save()">Save a copy</button>
            <button type="button" role="menuitem" (click)="openBox.click()">Open a saved copy</button>
            <button type="button" role="menuitem" (click)="startOver()">Start over</button>
            <button type="button" role="menuitem" (click)="menu.set(false); sharing.set(true)">Share with a friend (QR code)</button>
            <a role="menuitem" href="../">What is HomeHub?</a>
            <a role="menuitem" [href]="setupUrl" target="_blank" rel="noopener">Set up HomeHub at home</a>
            <a role="menuitem" [href]="donateUrl" target="_blank" rel="noopener">♥ Support HomeHub</a>
          </div>
        }
      </div>
    </header>

    @if (!welcomed()) {
      <section class="welcome" aria-labelledby="welcome-h">
        <div>
          <h2 id="welcome-h">A shopping list that does the sums</h2>
          <ul>
            <li><span aria-hidden="true">🧮</span>Know your total before the till</li>
            <li><span aria-hidden="true">✓</span>Catch checkout mistakes</li>
            <li><span aria-hidden="true">🏷️</span>Know a good price when you see one</li>
            <li><span aria-hidden="true">📵</span>Works with no signal</li>
            <li><span aria-hidden="true">🔒</span>Private: kept on your phone, nothing sent anywhere</li>
          </ul>
          <div class="btns">
            <button type="button" class="btn-primary" (click)="showMe()">▶ Show me (20 seconds)</button>
            <button type="button" class="btn-ghost" (click)="welcome()">Start my own list</button>
          </div>
          <p class="small">Free, nothing to sign up for. Or <button type="button" class="link" (click)="sample()">try a sample list</button> on your own.</p>
        </div>
      </section>
    }

    @if (why()) {
      <section class="welcome" aria-labelledby="why-h">
        <div>
          <h2 id="why-h">{{ ownTrips() }} trips kept. Why HomeHub?</h2>
          <p>With HomeHub at home, a photo of the receipt fills all of this in, the whole family shares one list (by phone, Chat or voice), and it reminds you what to use up before it spoils. It runs on a small box in your home, free and open source.</p>
          <div class="btns">
            <a class="btn-primary" [href]="setupUrl" target="_blank" rel="noopener" (click)="whySeen()" style="display:inline-flex;align-items:center;min-height:2.8rem;padding:0 1.1rem;text-decoration:none;border-radius:var(--radius)">How to set it up</a>
            <button type="button" class="btn-ghost" (click)="whySeen()">Not now</button>
          </div>
        </div>
      </section>
    }

    @if (touring()) { <app-tryout-tour (closed)="touring.set(false)" (ownList)="ownList()" /> }

    @if (sharing()) {
      <app-share-qr [url]="shareUrl" title="Try HomeHub’s shopping list" note="Scan with a phone’s camera to open it. Free, nothing to sign up for, and the list stays on that phone." (closed)="sharing.set(false)" />
    }
    <input #openBox type="file" accept=".json,application/json" hidden (change)="open($event)" />
    @if (note()) { <p role="status" style="max-width:720px;margin:0.6rem auto 0;padding:0 1rem;color:var(--green);font-size:0.9rem">{{ note() }}</p> }

    <app-shopping />

    <p class="after">With HomeHub at home, the whole family shares one list, by phone, Chat or voice, and it learns prices from your receipts.
      Tap <b>⋯ More → Save a copy</b>, then <b>Import a saved list</b> on HomeHub’s Shopping page brings it in.
      <a [href]="setupUrl" target="_blank" rel="noopener">How to set up HomeHub</a>
      <span style="display:block;margin-top:0.8rem">This try-out and HomeHub are free and open source. If it’s useful to you,
      <a [href]="donateUrl" target="_blank" rel="noopener">a donation</a> helps keep it going (any amount from $3, through Stripe; it doesn’t buy anything extra).</span></p>
  `,
})
export class TryoutComponent {
  /** The menu closes on a tap anywhere outside it, or Escape. */
  @HostListener('document:pointerdown', ['$event'])
  outside(e: Event): void {
    if (this.menu() && !(e.target as Element | null)?.closest?.('.more')) this.menu.set(false);
  }
  @HostListener('document:keydown.escape')
  escape(): void { this.menu.set(false); }

  readonly menu = signal(false);
  /** The QR code to pass the try-out on (ShareQrComponent). */
  readonly sharing = signal(false);
  readonly shareUrl = TRYOUT_URL;
  /** The same donation link as HomeHub's Settings and the README (Stripe). */
  readonly donateUrl = 'https://buy.stripe.com/aFabIUfbD70fgk7fmY2B200';

  /** 🔊 Listen: what the try-out does, said by the phone's own voice (the Web Speech API; nothing to download). */
  readonly canSpeak = typeof speechSynthesis !== 'undefined';
  readonly speaking = signal(false);
  listen(): void {
    if (this.speaking()) { speechSynthesis.cancel(); this.speaking.set(false); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(LISTEN_TEXT);
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
    u.voice = voices.find((v) => /natural|google|samantha|neural/i.test(v.name) && v.lang.toLowerCase() === 'en-us') ?? voices.find((v) => v.lang.toLowerCase() === 'en-us') ?? voices[0] ?? null;
    u.lang = u.voice?.lang ?? 'en-US';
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
    if ((s.items.length || s.trips.some((t) => !t.sample)) && !confirm('Put a sample list in place of yours?')) { this.menu.set(false); return false; }
    this.welcome();
    void saveState(sampleState()).then(() => { forgetPageCopy(); location.reload(); });
    return true;
  }

  startOver(): void {
    this.menu.set(false);
    if (!confirm('Clear the list and the trips on this phone?')) return;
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
    if ((s.items.length || s.trips.some((t) => !t.sample)) && !confirm(`Put the copy (${importText(plan)}) in place of what’s on this phone?`)) return;
    this.welcome();
    await saveState(stateFromPlan(plan));
    await markSaved();
    forgetPageCopy();
    location.reload();
  }
}
