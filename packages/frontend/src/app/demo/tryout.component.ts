import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ShoppingComponent } from '../features/shopping/shopping.component';
import { exportFile, sampleState, emptyState } from './demo-home';
import { loadState, saveState } from './demo-api';

const WELCOMED_KEY = 'homehub.tryout.welcomed';
/** The Shopping page's own copy of the list (shopping-store.ts), so a fresh start doesn't flash the old one. */
const forgetPageCopy = () => { try { localStorage.removeItem('homehub.shopping.offline'); } catch { /* none */ } };
const SETUP_URL = 'https://github.com/foodisready/homehub/blob/main/docs/GETTING_STARTED.md';

/**
 * The shopping try-out on GitHub Pages (2026-12-20): HomeHub's real Shopping page (the list, Shop mode, the cart
 * with prices, Done shopping and Spending), answered in the browser by demo-api.ts. A first visit is offered a
 * sample list; Save my list writes a file HomeHub's Shopping page can import.
 */
@Component({
  selector: 'app-tryout',
  standalone: true,
  imports: [ShoppingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .top { display: flex; align-items: center; gap: 0.6rem; max-width: 720px; margin: 0 auto; padding: calc(0.7rem + env(safe-area-inset-top, 0px)) 1rem 0; }
    .top a.home { display: flex; align-items: center; gap: 0.45rem; color: var(--text); text-decoration: none; font-weight: 700; flex: 1; min-width: 0; }
    .top img { width: 1.6rem; height: 1.6rem; }
    .top small { color: var(--text-muted); font-weight: 500; }
    .more { position: relative; }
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
    .after { max-width: 720px; margin: -5rem auto 9rem; padding: 0 1rem; color: var(--text-muted); font-size: 0.88rem; line-height: 1.55; }
    .after a { color: var(--accent); }
  `],
  template: `
    <header class="top">
      <a class="home" href="../" aria-label="HomeHub: about it"><img src="icons/icon.svg" alt="" /><span>HomeHub <small>· shopping try-out</small></span></a>
      <div class="more">
        <button type="button" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()">⋯ More</button>
        @if (menu()) {
          <div class="menu" role="menu">
            <button type="button" role="menuitem" (click)="sample()">Try with a sample list</button>
            <button type="button" role="menuitem" (click)="save()">Save my list</button>
            <button type="button" role="menuitem" (click)="startOver()">Start over</button>
            <a role="menuitem" href="../">What is HomeHub?</a>
            <a role="menuitem" [href]="setupUrl" target="_blank" rel="noopener">Set up HomeHub at home</a>
          </div>
        }
      </div>
    </header>

    @if (!welcomed()) {
      <section class="welcome" aria-labelledby="welcome-h">
        <div>
          <h2 id="welcome-h">Try HomeHub’s shopping list</h2>
          <p>The same list and Shop mode HomeHub runs at home: go aisle by aisle, tick things into the cart, type what they cost (or snap the price tag 📷) and see the total. It’s kept only on this phone. Nothing is sent anywhere.</p>
          <div class="btns">
            <button type="button" class="btn-primary" (click)="sample()">Try with a sample list</button>
            <button type="button" class="btn-ghost" (click)="welcome()">Start my own</button>
          </div>
        </div>
      </section>
    }

    <app-shopping />

    <p class="after">With HomeHub at home, the whole family shares one list, by phone, Chat or voice, and it learns prices from your receipts.
      Tap <b>⋯ More → Save my list</b>, then <b>Import a saved list</b> on HomeHub’s Shopping page brings it in.
      <a [href]="setupUrl" target="_blank" rel="noopener">How to set up HomeHub</a></p>
  `,
})
export class TryoutComponent {
  readonly menu = signal(false);
  readonly welcomed = signal(this.wasWelcomed());
  readonly setupUrl = SETUP_URL;

  private wasWelcomed(): boolean {
    try { return localStorage.getItem(WELCOMED_KEY) === '1' || loadState().items.length > 0 || loadState().trips.length > 0; } catch { return true; }
  }

  welcome(): void {
    try { localStorage.setItem(WELCOMED_KEY, '1'); } catch { /* this visit only */ }
    this.welcomed.set(true);
  }

  /** A week's groceries and two earlier trips with prices, in place of what's here. */
  sample(): void {
    const s = loadState();
    if ((s.items.length || s.trips.some((t) => !t.sample)) && !confirm('Put a sample list in place of yours?')) { this.menu.set(false); return; }
    saveState(sampleState());
    forgetPageCopy();
    this.welcome();
    location.reload();
  }

  startOver(): void {
    this.menu.set(false);
    if (!confirm('Clear the list and the trips on this phone?')) return;
    saveState(emptyState());
    forgetPageCopy();
    location.reload();
  }

  /** The file HomeHub's Import a saved list reads. */
  save(): void {
    this.menu.set(false);
    const blob = new Blob([JSON.stringify(exportFile(loadState()), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `homehub-shopping-list-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}
