import { Injectable, computed, signal } from '@angular/core';
import type { TryoutKeeping } from '../features/shopping/tryout-keeping';
import { exportFile } from './demo-home';
import { changed, loadState, markSaved, savedCopy, unsavedSince, unsavedTrips } from './demo-store';
import { t } from '../shared/ui-lang';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * How to keep HomeHub Shopping on this phone (2026-12-27): `safari` on an iPhone or iPad (Share → Add to Home Screen,
 * or Safari erases it after 7 days unopened), `ios-browser` for Chrome, Firefox or Edge there (their Share has it too),
 * `in-app` inside a messaging or social app's own browser (WeChat, Zalo…: what's kept there may not stay, and it
 * can't be added), `install` where the browser offers Install (Android). Null once it's on the Home Screen.
 */
export type HomeTip = 'safari' | 'ios-browser' | 'in-app' | 'install';
/** Apps whose own browser a shared link opens in, by what their user agent says. */
const IN_APP: [RegExp, string][] = [
  [/MicroMessenger/i, 'WeChat'], [/Zalo/i, 'Zalo'], [/WhatsApp/i, 'WhatsApp'], [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/Instagram/, 'Instagram'], [/\bLine\//, 'LINE'], [/musical_ly|TikTok|BytedanceWebview/i, 'TikTok'], [/Snapchat/, 'Snapchat'],
];
const DAYS_KEY = 'homehub.tryout.days';
const TIP_KEY = 'homehub.tryout.hometip';
const LATER_DAYS = 14;
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Keeping the try-out's records (2026-12-21): Save a copy through the phone's share sheet (so it can go to Google
 * Drive, iCloud Files or email) or a download, what isn't saved yet, and the ways to keep the browser from clearing it.
 */
@Injectable({ providedIn: 'root' })
export class TryoutKeepingService implements TryoutKeeping {
  readonly unsaved = computed(() => { changed(); savedCopy(); return unsavedTrips(); });
  readonly lastSaved = computed(() => savedCopy()?.at ?? null);
  readonly unsavedSince = computed(() => { changed(); savedCopy(); return unsavedSince(); });
  readonly ownTrips = computed(() => { changed(); return loadState().trips.filter((x) => !x.sample).length; });
  readonly iphoneTip = /iPhone|iPad|iPod/.test(navigator.userAgent)
    && !(navigator as Navigator & { standalone?: boolean }).standalone && !matchMedia('(display-mode: standalone)').matches;
  private prompt: InstallPrompt | null = null;
  readonly canInstall = signal(false);

  private readonly onHomeScreen = !!(navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
  /** The app whose own browser this is (WeChat, Zalo…), or null. */
  readonly inApp = IN_APP.find(([re]) => re.test(navigator.userAgent))?.[1] ?? null;
  private readonly ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  /** Days this phone has opened it (up to three): the Home Screen card waits for a second day, or a trip. */
  readonly visitDays: number;
  private readonly later = signal(this.readLater());
  /** Which way to keep it on this phone, if any (HomeTip); the card says it when `later` has passed. */
  readonly homeTip = computed<HomeTip | null>(() => {
    if (this.onHomeScreen || this.later()) return null;
    if (this.inApp) return 'in-app';
    if (this.ios) return /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent) ? 'ios-browser' : 'safari';
    return this.canInstall() ? 'install' : null;
  });

  constructor() {
    this.visitDays = this.countDay();
    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this.prompt = e as InstallPrompt; this.canInstall.set(true); });
    addEventListener('appinstalled', () => { this.prompt = null; this.canInstall.set(false); });
  }

  /** Not now: the card comes back in two weeks. */
  homeTipLater(): void {
    const until = dayOf(new Date(Date.now() + LATER_DAYS * 86_400_000));
    try { localStorage.setItem(TIP_KEY, until); } catch { /* this visit only */ }
    this.later.set(true);
  }

  private readLater(): boolean {
    try { const until = localStorage.getItem(TIP_KEY); return !!until && until > dayOf(new Date()); } catch { return false; }
  }

  private countDay(): number {
    try {
      const today = dayOf(new Date()), had = (JSON.parse(localStorage.getItem(DAYS_KEY) ?? '[]') as unknown[]).filter((d): d is string => typeof d === 'string');
      const days = had.includes(today) ? had : [...had, today].slice(-3);
      localStorage.setItem(DAYS_KEY, JSON.stringify(days));
      return days.length;
    } catch { return 1; }
  }

  install(): void {
    const p = this.prompt;
    if (!p) return;
    void p.prompt();
    void p.userChoice.then(() => { this.prompt = null; this.canInstall.set(false); });
  }

  async save(): Promise<void> {
    const name = `homehub-shopping-${new Date().toISOString().slice(0, 10)}.json`;
    const text = JSON.stringify(exportFile(loadState()), null, 1);
    const file = new File([text], name, { type: 'application/json' });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: t('HomeHub shopping copy') });
        markSaved();
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;   // closed without saving
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    markSaved();
  }
}
