import { Injectable, signal } from '@angular/core';

/**
 * What an app icon shortcut asked for (/body?do=water, /body?do=meal): a glass of water added, or Log a meal opened,
 * on the signed-in person's own Body page. Set by the Body page from its link (and by the app when an open window
 * is reused); taken by the goal card once today's well-being has loaded.
 */
@Injectable({ providedIn: 'root' })
export class BodyQuickAction {
  readonly pending = signal<'water' | 'meal' | null>(null);

  /** Reads ?do= from a link; true when it asked for something. */
  fromLink(search: string): boolean {
    const d = new URLSearchParams(search).get('do');
    if (d !== 'water' && d !== 'meal') return false;
    this.pending.set(d);
    return true;
  }
}
