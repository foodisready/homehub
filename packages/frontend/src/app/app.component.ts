import { BodyQuickAction } from './features/body/body-quick';
import { WallReturnService } from './core/wall-return.service';
import { AfterViewInit, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { NavigationEnd, NavigationStart, Router, RouterLink, RouterOutlet } from '@angular/router';
import { AppNavComponent } from './core/nav/app-nav.component';
import { AuthService } from './core/auth/auth.service';
import { AutomationsService } from './core/services/automations.service';
import { AppUpdateService } from './core/services/app-update.service';
import { ReadOnlyNotice } from './core/services/read-only-notice.service';
import { AiWarmupService } from './core/services/ai-warmup.service';
import { LockScreenComponent } from './core/lock/lock-screen.component';
import { watchKeyboard } from './core/keyboard';
import { watchContentZoom } from './core/content-zoom';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, AppNavComponent, LockScreenComponent],
  styles: [`
    /* Room for the phone tab bar, so it never covers the end of a page. */
    @media (max-width: 899px) {
      .tab-space { padding-bottom: calc(3.6rem + env(safe-area-inset-bottom, 0px)); }
    }
    /* The wall display keeps its own size; a pinch there does nothing. */
    .no-zoom { zoom: 1 !important; }
    .zoom-pill { position: fixed; top: calc(0.8rem + env(safe-area-inset-top, 0px)); left: 50%; transform: translateX(-50%); z-index: 1200;
      background: rgba(15, 23, 42, 0.86); color: #fff; border-radius: 999px; padding: 0.3rem 0.85rem; font-size: 0.85rem; font-variant-numeric: tabular-nums;
      pointer-events: none; animation: zoom-pill 0.15s ease-out; }
    @keyframes zoom-pill { from { opacity: 0; } }
    .paused {
      display: flex; align-items: center; justify-content: center; gap: 0.4rem 0.75rem; flex-wrap: wrap;
      padding: 0.55rem 1rem; font-size: 0.85rem; text-align: center;
      background: #78350f; color: #fef3c7; border-bottom: 1px solid #b45309;
    }
    .paused button {
      background: #fef3c7; color: #78350f; border: none; border-radius: 6px;
      padding: 0.25rem 0.7rem; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    }
    .paused button:disabled { opacity: 0.6; cursor: default; }
    .paused a { color: inherit; font-weight: 600; }
    .standby { background: #1e3a5f; color: #dbeafe; border-bottom-color: #2563eb; }
    .conflict { background: #7f1d1d; color: #fee2e2; border-bottom-color: #dc2626; }
    .warming { background: #1e3a5f; color: #dbeafe; border-bottom-color: #2563eb; }
    .warming .progress { font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0.85; }
    .ready { background: #14532d; color: #dcfce7; border-bottom-color: #16a34a; }
  `],
  template: `
    @if (!wall()) {
    <app-nav />
    @if (auth.offline() && !onShopping()) {
      <div class="paused standby" role="status">
        <span><strong>Can’t reach HomeHub.</strong> The shopping list still works on this phone, and is sent when HomeHub can be reached.</span>
        <a routerLink="/shopping">Shopping</a>
      </div>
    }
    @if (auth.isLoggedIn() && automations.role(); as r) {
      @if (r.role !== 'active') {
        <div class="paused standby" role="status">
          <span>
            <strong>This HomeHub is a {{ r.role === 'dev' ? 'development' : 'backup' }} server.</strong>
            Schedules, motion lights, timers, water shutoff, voice and cameras run on the active HomeHub{{ r.other ? ', at ' + r.other.address : '' }}.
            @if (r.role === 'backup') { It's read-only: make changes there, and they're copied here every hour. You can still switch devices on and off. }
          </span>
          @if (isAdmin()) { <a routerLink="/settings" [queryParams]="{ section: 'preferences' }">Change</a> }
        </div>
      } @else if (r.other) {
        <div class="paused conflict" role="alert">
          <span>
            <strong>Another HomeHub, at {{ r.other.address }}, is also acting as the active one.</strong>
            Both may be running your schedules. Set one of them to Backup in Settings → Preferences → This server.
          </span>
        </div>
      }
    }
    @if (auth.isLoggedIn() && automations.paused() && automations.role()?.role !== 'dev' && automations.role()?.role !== 'backup') {
      <div class="paused" role="status">
        <span><strong>Automations are paused on this HomeHub.</strong> Schedules, motion rules and timers won't run.</span>
        @if (isAdmin()) {
          <button type="button" (click)="resume()" [disabled]="resuming()">{{ resuming() ? 'Resuming…' : 'Resume' }}</button>
        }
      </div>
    }
    @if (auth.isLoggedIn()) {
      @if (warmup.voiceStarting()) {
        <div class="paused warming" role="status" aria-live="polite">
          <span>
            <strong>Voice is starting.</strong>
            Speakers will answer in about a minute. Everything else works now.
          </span>
          <span class="progress">{{ warmup.status()!.voice!.loading ? 'Loading speech' : 'Finding speakers' }} · {{ warmup.voiceElapsed() }}</span>
        </div>
      } @else if (warmup.voiceMissing()) {
        <div class="paused" role="alert">
          <span>
            <strong>No speaker has reconnected.</strong>
            Voice commands won't be heard until one does. Check that the speaker is on and connected to Wi-Fi.
            @if (isAdmin()) { <a routerLink="/health">Health</a> shows which one and why. }
          </span>
          <button type="button" (click)="warmup.dismissVoiceMissing()">OK</button>
        </div>
      } @else if (warmup.voiceJustReady()) {
        <div class="paused ready" role="status" aria-live="polite">
          <span><strong>Voice is ready.</strong> Speakers are listening again.</span>
        </div>
      } @else if (warmup.loading()) {
        <div class="paused warming" role="status" aria-live="polite">
          <span>
            <strong>HomeHub is getting its AI ready.</strong>
            Lights, scenes, schedules and voice work now. Chat replies may be slow until it's done, usually a few minutes.
          </span>
          <span class="progress">Step {{ warmup.status()!.step }} of {{ warmup.status()!.steps }} · {{ warmup.elapsed() }}</span>
        </div>
      } @else if (warmup.justReady()) {
        <div class="paused ready" role="status" aria-live="polite">
          <span><strong>HomeHub's AI is ready.</strong> Chat is back to full speed.</span>
        </div>
      } @else if (warmup.failed()) {
        <div class="paused conflict" role="alert">
          <span>
            <strong>HomeHub's AI didn't start.</strong>
            Lights, scenes, schedules and voice still work, but Chat may not answer.
            @if (isAdmin()) { <a routerLink="/health">Health</a> has details. }
          </span>
          <button type="button" (click)="warmup.dismissFailure()">OK</button>
        </div>
      }
    }
    @if (notice.message()) {
      <div class="paused standby" role="alert">
        <span>{{ notice.message() }}</span>
        <button type="button" (click)="notice.message.set('')">OK</button>
      </div>
    }
    }
    <!-- The wall display has the screen to itself: no menus or banners. -->
    <!-- The page itself: a pinch zooms this, never the menus (core/content-zoom.ts). -->
    <div #content [class.tab-space]="auth.isLoggedIn() && !wall()" [class.no-zoom]="wall()">
      <router-outlet />
    </div>
    @if (zoomShown(); as z) { <div class="zoom-pill" aria-hidden="true">{{ z }}%</div> }
    <!-- Over everything while a shared screen is locked (Wall display → ⋯ → Lock with a PIN). -->
    <app-lock-screen />
  `,
})
export class AppComponent implements AfterViewInit {
  readonly auth = inject(AuthService);
  readonly automations = inject(AutomationsService);
  readonly notice = inject(ReadOnlyNotice);
  readonly warmup = inject(AiWarmupService);
  readonly isAdmin = computed(() => this.auth.user()?.role === 'admin');
  readonly resuming = signal(false);
  /** How big the page is, shown while it's pinched and a moment after. */
  readonly zoomShown = signal<number | null>(null);
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  private zoomHide?: ReturnType<typeof setTimeout>;
  private readonly router = inject(Router);
  readonly wall = toSignal(this.router.events.pipe(
    filter((e): e is NavigationEnd => e instanceof NavigationEnd),
    map((e) => e.urlAfterRedirects.split('?')[0] === '/wall'),
  ), { initialValue: location.pathname === '/wall' });
  /** The Shopping page says itself that it's working with no signal. */
  readonly onShopping = toSignal(this.router.events.pipe(
    filter((e): e is NavigationEnd => e instanceof NavigationEnd),
    map((e) => e.urlAfterRedirects.split('?')[0] === '/shopping'),
  ), { initialValue: location.pathname === '/shopping' });

  constructor() {
    inject(AppUpdateService).start();
    inject(WallReturnService).start();
    watchKeyboard();
    this.topOfEachPage();
    this.shortcutLaunches();
    this.keepShoppingForNoSignal();
  }

  /**
   * Loads the Shopping page's files a little after opening, so the service worker (public/sw.js) keeps them
   * and Shop mode opens in a store with no signal even if Shopping wasn't opened since the last update.
   */
  private keepShoppingForNoSignal(): void {
    setTimeout(() => {
      if (this.auth.isLoggedIn() && !this.wall() && navigator.onLine) void import('./features/shopping/shopping.component').catch(() => undefined);
    }, 8000);
  }

  /**
   * The app icon's shortcuts (manifest.webmanifest) in a HomeHub window that's already open: the manifest's
   * launch_handler focuses it instead of loading the link, so the link comes here. /body?do=water adds a glass of
   * water; /body?do=meal opens Log a meal (BodyQuickAction).
   */
  private shortcutLaunches(): void {
    const quick = inject(BodyQuickAction);
    const queue = (window as unknown as { launchQueue?: { setConsumer(f: (p: { targetURL?: string }) => void): void } }).launchQueue;
    queue?.setConsumer((p) => {
      if (!p.targetURL) return;
      const url = new URL(p.targetURL);
      if (url.origin !== location.origin) return;
      if (url.pathname === '/body' && quick.fromLink(url.search)) {
        if (location.pathname !== '/body') void this.router.navigateByUrl('/body');
      } else if (url.pathname !== '/' && url.pathname + url.search !== location.pathname + location.search) {
        void this.router.navigateByUrl(url.pathname + url.search);
      }
    });
  }

  ngAfterViewInit(): void {
    watchContentZoom(this.content().nativeElement, (z, live) => {
      clearTimeout(this.zoomHide);
      this.zoomShown.set(Math.round(z * 100));
      if (!live) this.zoomHide = setTimeout(() => this.zoomShown.set(null), 900);
    });
  }

  /**
   * A new page opens at its top, so its back link and heading are in view: the browser would keep
   * the last page's scroll, such as opening the Call for help page from far down Family. Back and
   * Forward keep the browser's own place, and a change to only the ?query (a Settings section
   * opening) stays where it is.
   */
  private topOfEachPage(): void {
    let back = false;
    let path = location.pathname;
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) back = e.navigationTrigger === 'popstate';
      if (!(e instanceof NavigationEnd)) return;
      const next = e.urlAfterRedirects.split(/[?#]/)[0];
      if (next !== path && !back) window.scrollTo(0, 0);
      path = next;
    });
  }

  resume(): void {
    this.resuming.set(true);
    this.automations.setPaused(false).subscribe({
      next: () => this.resuming.set(false),
      error: () => this.resuming.set(false),
    });
  }
}
