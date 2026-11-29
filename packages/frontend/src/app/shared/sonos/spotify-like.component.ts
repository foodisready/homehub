import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';

/** What's known for each song this visit, so the Music page's refreshes don't ask Spotify again. */
const known = new Map<string, boolean>();
/** This person hasn't connected Spotify (or it isn't set up here): no ♡ until the page is opened again. */
let unavailable = false;

/**
 * ♡ beside what's playing: one tap adds the Spotify song to this person's Liked songs, as the Spotify
 * app's ♡ does. Filled when it's liked already. Only for a Spotify song, and only for someone who has
 * connected Spotify. It never takes a song out of Liked songs: that's done in the Spotify app.
 */
@Component({
  selector: 'app-spotify-like',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: contents; }
    button { width: 2.6rem; height: 2.6rem; padding: 0; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 50%; display: grid; place-items: center; }
    button.liked { color: var(--green); border-color: var(--green); }
    button:disabled { opacity: 0.6; }
    svg { width: 1.15rem; height: 1.15rem; }
    .note { font-size: 0.78rem; color: var(--text-muted); }
    .note.err { color: #fbbf24; }
  `],
  template: `
    @if (uri() && shown()) {
      <button type="button" [class.liked]="liked()" [disabled]="busy()" (click)="like()" [attr.aria-pressed]="liked()"
              [attr.aria-label]="liked() ? 'In your Liked songs' : 'Add to Liked songs'" [title]="liked() ? 'In your Liked songs' : 'Add to Liked songs'">
        <svg viewBox="0 0 24 24" [attr.fill]="liked() ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
        </svg>
      </button>
      @if (note(); as n) {
        <span class="note" [class.err]="n.err" role="status">{{ n.text }}
          @if (n.reconnect) { <a routerLink="/settings" [queryParams]="{ section: 'spotify' }">Settings → Spotify</a> }
        </span>
      }
    }
  `,
})
export class SpotifyLikeComponent {
  private readonly http = inject(HttpClient);
  /** The Spotify song playing (spotify:track:…), or nothing. */
  readonly uri = input<string | null | undefined>(null);
  readonly liked = signal(false);
  readonly busy = signal(false);
  readonly shown = signal(!unavailable);
  readonly note = signal<{ text: string; err: boolean; reconnect?: boolean } | null>(null);

  constructor() {
    effect(() => {
      const uri = this.uri();
      this.note.set(null);
      this.liked.set(!!uri && known.get(uri) === true);
      if (!uri || unavailable || known.has(uri)) return;
      this.http.get<{ saved: boolean }>('/api/spotify/saved', { params: { uri } }).subscribe({
        next: (r) => { known.set(uri, r.saved); if (this.uri() === uri) this.liked.set(r.saved); },
        error: (e: HttpErrorResponse) => this.failed(e, false),
      });
    });
  }

  like(): void {
    const uri = this.uri();
    if (!uri) return;
    if (this.liked()) { this.note.set({ text: 'It’s in your Liked songs. To take it out, use the Spotify app.', err: false }); return; }
    this.busy.set(true);
    this.note.set(null);
    this.http.post<{ saved: true }>('/api/spotify/save', { uri }).subscribe({
      next: () => {
        known.set(uri, true);
        this.busy.set(false);
        if (this.uri() === uri) { this.liked.set(true); this.note.set({ text: 'Added to your Liked songs.', err: false }); }
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.failed(e, true); },
    });
  }

  private failed(e: HttpErrorResponse, tapped: boolean): void {
    const code = e.error?.code;
    // Not connected to Spotify, or Spotify isn't set up on this HomeHub: no ♡ for this person.
    if (code === 'NOT_CONNECTED' || code === 'NOT_SET_UP') { unavailable = true; this.shown.set(false); return; }
    if (code === 'RECONNECT') { this.note.set({ text: 'Spotify needs you to sign in again:', err: true, reconnect: true }); return; }
    // Checking whether it's liked failed quietly: the ♡ still works.
    if (tapped) this.note.set({ text: e.error?.error ?? 'Spotify didn’t answer. Try again.', err: true });
  }
}
