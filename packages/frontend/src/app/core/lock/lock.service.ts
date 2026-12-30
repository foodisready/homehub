import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { awakeHeld } from '../awake';

const SETTINGS_KEY = 'homehub.lock';
const LOCKED_KEY = 'homehub.lock.locked';
/** When this screen was last in use, for "lock after being away" across closing the app. */
const SEEN_KEY = 'homehub.lock.seen';
/** Whether the login last checked here has a PIN, so a phone opened with no HomeHub still locks (fails closed). */
const PIN_KEY = 'homehub.lock.pin';
interface KnownPin { user: number; set: boolean; length: number }

/**
 * Whether this screen locks itself, and after how many minutes: without a touch (a wall tablet),
 * or, with `away`, after being closed or in the background that long (a phone; 0 is right away).
 */
export interface LockSettings { auto: boolean; idleMinutes: number; away?: boolean }

function loadSettings(): LockSettings {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (v && typeof v.auto === 'boolean' && Number.isFinite(v.idleMinutes)) return { auto: v.auto, idleMinutes: v.idleMinutes, away: v.away === true };
  } catch { /* the default */ }
  return { auto: false, idleMinutes: 5 };
}
const store = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* this visit only */ }
};

/**
 * Locking a shared screen, such as the wall tablet: by hand, or after some minutes without a
 * touch, or on a phone after being away from it; a PIN opens it again. The PIN is the login's, checked by HomeHub (/api/lock); whether
 * this screen locks itself, and after how long, is this browser's own choice. Locked stays locked
 * through a reload. Signing out (the lock screen's way out for a forgotten PIN) unlocks.
 */
@Injectable({ providedIn: 'root' })
export class LockService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  /** The login has a PIN. Null until known. */
  readonly pinSet = signal<boolean | null>(null);
  /** How many digits it has, so the pad knows when it's complete. */
  readonly pinLength = signal(4);
  readonly settings = signal(loadSettings());
  private readonly _locked = signal(this.readLocked());
  readonly locked = computed(() => this._locked() && this.auth.isLoggedIn() && this.pinSet() !== false);

  /** The login, by id: unchanged by each token refresh. */
  private readonly userId = computed(() => this.auth.user()?.id ?? null);
  private lastTouch = Date.now();
  private started = false;

  constructor() {
    // Each sign-in, and when HomeHub is reached again after opening without it: does this login have a PIN? Signing out unlocks.
    effect(() => {
      const user = this.userId();
      const offline = this.auth.offline();
      if (user === null) { this.pinSet.set(null); this.setLocked(false); return; }
      untracked(() => {
        if (offline) this.withoutHomeHub(user);
        else this.refresh();
      });
    });
  }

  private readLocked(): boolean {
    try { return localStorage.getItem(LOCKED_KEY) === '1'; } catch { return false; }
  }

  private setLocked(v: boolean): void {
    this._locked.set(v);
    store(LOCKED_KEY, v ? '1' : null);
  }

  refresh(): void {
    this.http.get<{ set: boolean; length: number | null }>('/api/lock').subscribe({ next: (r) => {
        this.pinSet.set(r.set);
        this.pinLength.set(r.length ?? 4);
        this.rememberPin(r.set, r.length ?? 4);
        // No PIN: a lock left over from before means nothing, and mustn't come back with a new PIN.
        if (!r.set) this.setLocked(false);
        // Opening the app: away long enough since it was last used locks it.
        else this.checkAway();
      }, error: () => undefined });
  }

  /**
   * Opened with no HomeHub to ask: the PIN as last known for this login on this phone, so the away lock still
   * works; not known and this phone locks when away, it stays locked until HomeHub answers.
   */
  private withoutHomeHub(user: number): void {
    let known: KnownPin | null = null;
    try { known = JSON.parse(localStorage.getItem(PIN_KEY) ?? 'null'); } catch { /* unknown */ }
    // A screen already locked stays locked whatever was kept: only HomeHub can say there's no PIN now.
    if (known && known.user === user && !(this._locked() && !known.set)) {
      this.pinSet.set(known.set);
      this.pinLength.set(known.length || 4);
      this.checkAway();
    } else if (this.settings().auto && this.settings().away) {
      this.setLocked(true);
    }
  }

  /** Kept in step with every change to the PIN, for opening with no HomeHub (withoutHomeHub). */
  private rememberPin(set: boolean, length: number): void {
    const id = this.auth.user()?.id;
    if (id !== undefined) store(PIN_KEY, JSON.stringify({ user: id, set, length } satisfies KnownPin));
  }

  /** Watches for touches, and locks after the idle time when this screen locks itself. Once per app. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const touched = () => { this.lastTouch = Date.now(); };
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, touched, { passive: true, capture: true });
    // A phone: leaving notes the time; coming back after long enough locks.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.seen();
      else this.checkAway();
    });
    window.addEventListener('pagehide', () => this.seen());
    setInterval(() => {
      const s = this.settings();
      // In use: keep "last seen" fresh, so an app closed without notice is timed from about now.
      if (document.visibilityState === 'visible' && !this._locked()) this.seen();
      if (!s.auto || s.away || !this.pinSet() || this._locked() || !this.auth.isLoggedIn()) return;
      // A wall tablet cooked from (core/awake.ts): not locked by itself while hands are busy, up to an hour untouched.
      if (awakeHeld()) return;
      if (Date.now() - this.lastTouch >= s.idleMinutes * 60_000) this.lockNow();
    }, 10_000);
  }

  private seen(): void {
    // Not while it's unknown whether there's a PIN: being away still counts once HomeHub says.
    if (!this._locked() && this.pinSet() !== null) store(SEEN_KEY, String(Date.now()));
  }

  /** Locks a phone that's been away (closed or in the background) for its minutes or more. */
  private checkAway(): void {
    const s = this.settings();
    if (!s.auto || !s.away || !this.pinSet() || this._locked() || !this.auth.isLoggedIn()) return;
    let last = 0;
    try { last = Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { /* unknown: treated as away */ }
    if (!last || Date.now() - last >= s.idleMinutes * 60_000) this.lockNow();
    else this.seen();
  }

  lockNow(): void {
    this.cancelAsk();
    if (this.pinSet()) this.setLocked(true);
  }

  /** What the PIN is being asked for, when it's asked before doing something rather than to unlock. */
  readonly asking = signal<string | null>(null);
  private then: (() => void) | null = null;

  /**
   * Asks for the PIN before doing something, such as leaving the wall display, on the lock screen
   * with a Cancel. With no PIN on this login it just does it. Cancelling leaves the screen as it was.
   */
  askPin(what: string, then: () => void): void {
    if (!this.pinSet()) { then(); return; }
    this.then = then;
    this.asking.set(what);
    this.setLocked(true);
  }

  cancelAsk(): void {
    if (this.asking() === null) return;
    this.then = null;
    this.asking.set(null);
    this.setLocked(false);
  }

  unlock(pin: string): Observable<unknown> {
    return this.http.post('/api/lock/check', { pin }).pipe(tap(() => {
      this.lastTouch = Date.now();
      this.setLocked(false);
      const then = this.then;
      this.then = null;
      this.asking.set(null);
      then?.();
    }));
  }

  saveSettings(s: LockSettings): void {
    this.settings.set(s);
    store(SETTINGS_KEY, JSON.stringify(s));
    this.lastTouch = Date.now();
    this.seen();
  }

  /** Changing one needs the PIN now, or the account's password when it's forgotten. */
  setPin(pin: string, current?: string, password?: string): Observable<unknown> {
    return this.http.put('/api/lock', { pin, current, password }).pipe(tap(() => {
      const first = !this.pinSet();
      this.pinSet.set(true);
      this.pinLength.set(pin.length);
      this.rememberPin(true, pin.length);
      this.setLocked(false);
      // A new PIN on this screen: lock itself after 5 minutes, unless already chosen.
      if (first && !this.settings().auto) this.saveSettings({ ...this.settings(), auto: true, idleMinutes: this.settings().idleMinutes || 5 });
    }));
  }

  removePin(current: string, password?: string): Observable<unknown> {
    return this.http.request('DELETE', '/api/lock', { body: { current, password } }).pipe(tap(() => { this.pinSet.set(false); this.rememberPin(false, 4); this.setLocked(false); }));
  }
}
