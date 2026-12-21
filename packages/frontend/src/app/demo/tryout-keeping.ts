import { Injectable, computed, signal } from '@angular/core';
import type { TryoutKeeping } from '../features/shopping/tryout-keeping';
import { exportFile } from './demo-home';
import { changed, loadState, markSaved, savedCopy, unsavedTrips } from './demo-store';
import { t } from '../shared/ui-lang';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * Keeping the try-out's records (2026-12-21): Save a copy through the phone's share sheet (so it can go to Google
 * Drive, iCloud Files or email) or a download, what isn't saved yet, and the ways to keep the browser from clearing it.
 */
@Injectable({ providedIn: 'root' })
export class TryoutKeepingService implements TryoutKeeping {
  readonly unsaved = computed(() => { changed(); savedCopy(); return unsavedTrips(); });
  readonly lastSaved = computed(() => savedCopy()?.at ?? null);
  readonly iphoneTip = /iPhone|iPad|iPod/.test(navigator.userAgent)
    && !(navigator as Navigator & { standalone?: boolean }).standalone && !matchMedia('(display-mode: standalone)').matches;
  private prompt: InstallPrompt | null = null;
  readonly canInstall = signal(false);

  constructor() {
    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this.prompt = e as InstallPrompt; this.canInstall.set(true); });
    addEventListener('appinstalled', () => { this.prompt = null; this.canInstall.set(false); });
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
