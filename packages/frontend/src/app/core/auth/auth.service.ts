import { Injectable, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap, map } from 'rxjs';
import { type AuthUser } from '../../shared/models/user.model';
import { ChatHistory } from '../../features/chat/chat-history';
import { useUiLang } from '../../shared/app-ui-lang';
import { forgetTagPhotos } from '../../features/shopping/tag-photos';

const API = '/api';
/** Who's signed in on this phone, so the app still opens with no signal (Shop mode in a store). No token or password. */
const SIGNED_IN_KEY = 'homehub.signedIn';
/** The Shopping page's own copy of the list (features/shopping/shopping-store.ts), forgotten on Sign out. */
const SHOPPING_KEY = 'homehub.shopping.offline';
/** How often to try HomeHub again while the app opened without it. */
const RETRY_MS = 20_000;

/** HomeHub couldn't be reached (no signal, or the box is down), as opposed to saying no. */
export function unreachableError(err: unknown): boolean {
  const s = (err as { status?: unknown })?.status;
  return s === 0 || s === 502 || s === 503 || s === 504;
}

const remember = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* this visit only */ }
};

interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

interface RefreshResponse {
  accessToken: string;
  user: AuthUser;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly _token = signal<string | null>(null);
  private readonly _user  = signal<AuthUser | null>(null);

  readonly accessToken = this._token.asReadonly();
  readonly user        = this._user.asReadonly();
  readonly isLoggedIn  = computed(() => this._user() !== null);
  /** Opened without HomeHub: signed in as last time on this phone, with no token until it's reached. */
  readonly offline = signal(false);
  private retry: ReturnType<typeof setInterval> | null = null;

  constructor(private http: HttpClient, private chat: ChatHistory) {}

  login(username: string, password: string): Observable<AuthUser> {
    return this.http.post<LoginResponse>(`${API}/auth/login`, { username, password }).pipe(
      tap((res) => {
        this.signedIn(res.accessToken, res.user);
      }),
      map((res) => res.user),
    );
  }

  /** True until HomeHub has its first admin account. */
  setupNeeded(): Observable<boolean> {
    return this.http.get<{ needed: boolean }>(`${API}/auth/setup`).pipe(map((r) => r.needed));
  }

  /** Create the first admin account, then sign in as it. */
  setup(username: string, password: string): Observable<AuthUser> {
    return this.http.post<LoginResponse>(`${API}/auth/setup`, { username, password }).pipe(
      tap((res) => {
        this.signedIn(res.accessToken, res.user);
      }),
      map((res) => res.user),
    );
  }

  /** Make a family login from an invite code, then sign in as it. */
  join(code: string, username: string, password: string): Observable<AuthUser> {
    return this.http.post<LoginResponse>(`${API}/auth/join`, { code, username, password }).pipe(
      tap((res) => {
        this.signedIn(res.accessToken, res.user);
      }),
      map((res) => res.user),
    );
  }

  /** After Settings changed the language of someone's own Shopping page: kept for the next time the app opens offline. */
  setUiLang(lang: NonNullable<AuthUser['uiLang']>): void {
    const u = this._user();
    if (!u) return;
    const next = { ...u, uiLang: lang };
    this._user.set(next);
    remember(SIGNED_IN_KEY, JSON.stringify(next));
  }

  logout(): void {
    this.http.post(`${API}/auth/logout`, {}).subscribe();
    remember(SHOPPING_KEY, null);
    // Price-tag photos kept as proof (tag-photos.ts) are this household's: gone with the sign-out too.
    forgetTagPhotos();
    this.clear();
  }

  private signedIn(token: string, user: AuthUser): void {
    this._token.set(token);
    this._user.set(user);
    remember(SIGNED_IN_KEY, JSON.stringify(user));
    void useUiLang(user.uiLang);
    this.offline.set(false);
    if (this.retry) { clearInterval(this.retry); this.retry = null; }
  }

  /**
   * HomeHub can't be reached as the app opens: signed in as last time on this phone, if anyone was, so the
   * Shopping page opens with its own copy of the list. Tries HomeHub again every so often and when the phone
   * is back online, then calls back. Not on a wall display: it waits for HomeHub as it always has.
   */
  openWithoutHomeHub(back: () => void): boolean {
    let user: AuthUser | null = null;
    try { user = JSON.parse(localStorage.getItem(SIGNED_IN_KEY) ?? 'null'); } catch { /* none */ }
    if (!user || typeof user.id !== 'number' || typeof user.name !== 'string') return false;
    this._user.set(user);
    void useUiLang(user.uiLang);
    this.offline.set(true);
    const again = () => {
      if (!this.offline() || document.visibilityState === 'hidden') return;
      this.refresh().subscribe({ next: () => back(), error: (e) => { if (!unreachableError(e)) { this.clear(); location.assign('/login'); } } });
    };
    this.retry = setInterval(again, RETRY_MS);
    addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return true;
  }

  refresh(): Observable<string> {
    return this.http.post<RefreshResponse>(`${API}/auth/refresh`, {}, { withCredentials: true }).pipe(
      tap((res) => this.signedIn(res.accessToken, res.user)),
      map((res) => res.accessToken),
    );
  }

  /** Clear local state without calling the server (used on unrecoverable 401). */
  clear(): void {
    this._token.set(null);
    this._user.set(null);
    this.offline.set(false);
    remember(SIGNED_IN_KEY, null);
    this.chat.forget();
    void useUiLang('en');
  }
}
