import { InjectionToken, type Signal } from '@angular/core';

/**
 * How the shopping try-out keeps the visitor's records (src/app/demo/tryout-keeping.ts), for the note on its Spending
 * page: kept in this browser only, what isn't saved anywhere else, and Save a copy. Not provided in HomeHub itself.
 */
export interface TryoutKeeping {
  /** Trips of the visitor's own not in any saved copy. */
  unsaved: Signal<number>;
  /** Trips of the visitor's own (not the sample's): the three steps show until the first. */
  ownTrips: Signal<number>;
  /** When a copy was last saved; null when never. */
  lastSaved: Signal<string | null>;
  /** Since when trips have gone unsaved (the last copy, or the oldest unsaved trip's day); null when all are saved. */
  unsavedSince: Signal<string | null>;
  /** On an iPhone or iPad, not added to the Home Screen: Safari clears a site's data after 7 days without a visit. */
  iphoneTip: boolean;
  /** The browser offers Install (Android, Chrome on a computer). */
  canInstall: Signal<boolean>;
  install(): void;
  /** Saves a copy to a file: the phone's share sheet (Drive, Files, email) where it can, else a download. */
  save(): Promise<void>;
}

export const TRYOUT_KEEPING = new InjectionToken<TryoutKeeping>('tryout keeping');
