import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { ShelfArrowsDirective } from './shelf-arrows.directive';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SonosArtComponent } from './sonos-art.component';
import { CloseXComponent } from '../close-x.component';

interface Item { uri: string; kind: 'track' | 'album' | 'playlist'; title: string; note: string | null; art: string | null; album?: { uri: string; title: string } }
interface OwnPlaylist { uri: string; title: string; art: string | null }
interface Results { tracks: Item[]; albums: Item[]; playlists: Item[] }
interface Page { items: Item[]; total: number; offset: number }
type Shelf = 'recent' | 'playlists' | 'liked' | 'albums';

const SHELVES: { key: Shelf; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'playlists', label: 'Your playlists' },
  { key: 'liked', label: 'Liked songs' },
  { key: 'albums', label: 'Saved albums' },
];

/**
 * Spotify in Choose music, for someone who connected their Spotify: search (songs, albums,
 * playlists), what they played lately (stations and mixes included), and their playlists, liked songs and saved albums. Choosing one asks the picker to
 * play its Spotify address on the speaker.
 */
@Component({
  selector: 'app-spotify-browse',
  standalone: true,
  imports: [CloseXComponent, FormsModule, RouterLink, SonosArtComponent, NgTemplateOutlet, ShelfArrowsDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; }
    h4 { margin: 0.5rem 0 0.1rem; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    h5 { margin: 0.35rem 0 0; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); }
    .search { display: flex; gap: 0.4rem; }
    .search input { flex: 1; min-width: 0; font-size: 0.88rem; }
    .search button { font-size: 0.85rem; padding: 0.45rem 0.9rem; }
    .shelf { display: flex; gap: 0.6rem; overflow-x: auto; scroll-snap-type: x proximity; padding: 0.15rem 0 0.4rem; overscroll-behavior-x: contain; }
    .tile { flex: none; width: 6.4rem; scroll-snap-align: start; position: relative; }
    .pick { width: 100%; display: flex; flex-direction: column; gap: 0.3rem; padding: 0; text-align: left; background: none; border: 0; color: var(--text); }
    .save { position: absolute; top: 0.3rem; right: 0.3rem; width: 2rem; height: 2rem; border-radius: 50%; padding: 0; font-size: 1.1rem; line-height: 1;
      display: grid; place-items: center; background: rgba(0, 0, 0, 0.62); color: #fff; border: 1px solid rgba(255, 255, 255, 0.55); touch-action: manipulation; }
    .save.done { background: #1ed760; border-color: #1ed760; color: #04210f; opacity: 1; }
    .ok { color: #b9f6cf; }
    .choices { display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 0.9rem; }
    .choices button { display: flex; flex-direction: column; align-items: flex-start; gap: 0.15rem; text-align: left; padding: 0.75rem 0.9rem;
      border-radius: 12px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-weight: 600; }
    .choices button small { font-weight: 400; color: var(--text-muted); font-size: 0.78rem; }
    .choices button.done { border-color: #1ed760; }
    .tile app-sonos-art { width: 6.4rem; height: 6.4rem; border-radius: 8px; }
    .tile b { font-size: 0.8rem; font-weight: 500; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .tile small { font-size: 0.7rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .more { flex: none; align-self: center; font-size: 0.78rem; padding: 0.4rem 0.7rem; background: var(--bg); border: 1px solid var(--border); color: var(--text-muted); border-radius: var(--radius); }
    .tabs { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .tabs button { font-size: 0.8rem; padding: 0.35rem 0.7rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); color: var(--text-muted); }
    .tabs button[aria-pressed="true"] { border-color: #1ed760; color: #b9f6cf; }
    button:disabled { opacity: 0.5; }
    .note { font-size: 0.78rem; color: var(--text-muted); margin: 0; line-height: 1.4; }
    .err { color: #fbbf24; }
    .again { align-self: flex-start; color: #b9f6cf; border-color: #1ed760; }
  `],
  template: `
    <h4>Spotify</h4>
    @if (connected() === false) {
      <p class="note">To search Spotify and play your playlists here, <a routerLink="/settings" [queryParams]="{ section: 'spotify' }">connect Spotify in Settings</a>.</p>
    } @else if (connected()) {
      <form class="search" role="search" (submit)="search($event)">
        <input type="search" name="q" [(ngModel)]="query" placeholder="Search Spotify" aria-label="Search Spotify" autocomplete="off" enterkeyhint="search" />
        <button type="submit" [disabled]="searching() || !query.trim()">Search</button>
      </form>
      @if (results(); as r) {
        @if (!r.tracks.length && !r.albums.length && !r.playlists.length) { <p class="note">Nothing found on Spotify.</p> }
        @if (r.tracks.length) { <h5>Songs</h5> <div class="shelf" appShelfArrows role="list" aria-label="Songs">@for (i of r.tracks; track i.uri) { <ng-container *ngTemplateOutlet="tile; context: { $implicit: i, saveable: true }" /> }</div> }
        @if (r.albums.length) { <h5>Albums</h5> <div class="shelf" appShelfArrows role="list" aria-label="Albums">@for (i of r.albums; track i.uri) { <ng-container *ngTemplateOutlet="tile; context: { $implicit: i, saveable: true }" /> }</div> }
        @if (r.playlists.length) { <h5>Playlists</h5> <div class="shelf" appShelfArrows role="list" aria-label="Playlists">@for (i of r.playlists; track i.uri) { <ng-container *ngTemplateOutlet="tile; context: { $implicit: i, saveable: true }" /> }</div> }
      }
      <div class="tabs" role="group" aria-label="Your Spotify">
        @for (s of shelves; track s.key) { <button type="button" [attr.aria-pressed]="shelf() === s.key" (click)="openShelf(s.key)">{{ s.label }}</button> }
      </div>
      @if (shelf(); as key) {
        @if (page(); as p) {
          @if (!p.items.length) { <p class="note">Nothing here yet.</p> }
          <div class="shelf" appShelfArrows role="list" [attr.aria-label]="label(key)">
            @for (i of p.items; track i.uri) { <ng-container *ngTemplateOutlet="tile; context: { $implicit: i, saveable: key === 'recent' }" /> }
            @if (p.offset + 50 < p.total) { <button class="more" type="button" (click)="loadShelf(key, p.offset + 50)">Next 50 ›</button> }
          </div>
          @if (p.offset > 0) { <button class="more" type="button" (click)="loadShelf(key, p.offset - 50)">‹ Previous 50</button> }
        } @else { <p class="note">Reading your Spotify…</p> }
      }
    }
    @if (savedNote()) { <p class="note ok" role="status">{{ savedNote() }}</p> }
    @if (error()) { <p class="note err" role="alert">{{ error() }}</p> }
    @if (reconnect()) {
      @if (https) {
        <button class="more again" type="button" [disabled]="signingIn()" (click)="signInAgain()">Connect Spotify again</button>
      } @else {
        <p class="note">Spotify only signs in on HomeHub’s secure address: open HomeHub from its address starting with https:// (the Tailscale one), then try again.</p>
      }
    }

    @if (choosing(); as c) {
      <div class="hh-scrim" (click)="choosing.set(null)">
        <div class="hh-sheet" role="dialog" aria-modal="true" aria-labelledby="sp-save" (click)="$event.stopPropagation()">
          <app-close-x (closed)="choosing.set(null)" />
          <h3 id="sp-save">“{{ c.title }}”</h3>
          @if (!lists()) {
            <div class="choices">
              <button type="button" [class.done]="saved().has(c.uri)" [disabled]="saved().has(c.uri) || !!saving()" (click)="save(c)">
                {{ saved().has(c.uri) ? '✓ Liked' : 'Like this song' }}<small>Adds it to Liked songs</small></button>
              @if (c.album; as al) {
                <button type="button" [class.done]="saved().has(al.uri)" [disabled]="saved().has(al.uri) || !!saving()" (click)="save({ uri: al.uri, kind: 'album', title: al.title, note: null, art: null })">
                  {{ saved().has(al.uri) ? '✓ Album saved' : 'Save its album' }}<small>“{{ al.title }}”, to Saved albums</small></button>
              }
              <button type="button" [disabled]="!!saving()" (click)="openLists()">Add to a playlist…<small>One of your own playlists</small></button>
            </div>
          } @else if (lists() === 'loading') {
            <p>Reading your playlists…</p>
          } @else {
            @let ls = $any(lists());
            @if (!ls.length) { <p>You have no playlists of your own to add to. Make one in the Spotify app.</p> }
            <div class="choices">
              @for (pl of ls; track pl.uri) {
                <button type="button" [class.done]="added().has(pl.uri)" [disabled]="added().has(pl.uri) || !!saving()" (click)="addTo(c, pl)">
                  {{ added().has(pl.uri) ? '✓ ' : '' }}{{ pl.title }}</button>
              }
            </div>
          }
          @if (error()) { <p class="note err" role="alert">{{ error() }}</p> }
          @if (reconnect() && https) { <div class="choices"><button type="button" [disabled]="signingIn()" (click)="signInAgain()">Connect Spotify again</button></div> }
          <div class="hh-acts"><button type="button" (click)="lists() ? lists.set(null) : choosing.set(null)">{{ lists() ? 'Back' : 'Done' }}</button></div>
        </div>
      </div>
    }

    <ng-template #tile let-i let-saveable="saveable">
      <div class="tile" role="listitem">
        <button class="pick" type="button" [disabled]="busy()" (click)="play.emit(i.uri)" [attr.aria-label]="'Play ' + i.title + (i.note ? ', ' + i.note : '')">
          <app-sonos-art [deviceId]="deviceId()" [art]="i.art" />
          <b>{{ i.title }}</b><small>{{ i.note ?? '' }}</small>
        </button>
        @if (saveable) {
          @let done = saved().has(i.uri);
          <button class="save" type="button" [class.done]="done" [disabled]="done || saving() === i.uri" (click)="i.kind === 'track' ? choose(i) : save(i)"
                  [attr.aria-label]="(done ? 'Saved to your Spotify: ' : i.kind === 'track' ? 'Save or add to a playlist: ' : 'Save to your Spotify: ') + i.title">{{ done ? '✓' : '+' }}</button>
        }
      </div>
    </ng-template>
  `,
})
export class SpotifyBrowseComponent implements OnInit {
  private readonly http = inject(HttpClient);
  readonly deviceId = input.required<number>();
  /** The picker is starting something: tiles wait. */
  readonly busy = input(false);
  /** A Spotify address to play. */
  readonly play = output<string>();

  readonly connected = signal<boolean | null>(null);
  readonly results = signal<Results | null>(null);
  readonly searching = signal(false);
  readonly shelf = signal<Shelf | null>(null);
  readonly page = signal<Page | null>(null);
  readonly error = signal('');
  /** Signed in before HomeHub asked Spotify for something more (Recent): signing in again fixes it. */
  readonly reconnect = signal(false);
  readonly signingIn = signal(false);
  /** Saved to their Spotify library while this was open, by address. */
  readonly saved = signal<ReadonlySet<string>>(new Set());
  readonly saving = signal<string | null>(null);
  readonly savedNote = signal('');
  /** A song whose + was tapped: like it, save its album, or add it to a playlist. */
  readonly choosing = signal<Item | null>(null);
  readonly lists = signal<OwnPlaylist[] | 'loading' | null>(null);
  /** Playlists the song being chosen for was added to. */
  readonly added = signal<ReadonlySet<string>>(new Set());
  readonly https = location.protocol === 'https:' || location.hostname === '127.0.0.1';
  readonly shelves = SHELVES;
  query = '';

  ngOnInit(): void {
    this.http.get<{ connected: boolean }>('/api/spotify').subscribe({
      next: (s) => this.connected.set(s.connected),
      error: () => this.connected.set(false),
    });
  }

  label(key: Shelf): string { return SHELVES.find((s) => s.key === key)!.label; }

  search(e: Event): void {
    e.preventDefault();
    const q = this.query.trim();
    if (!q) return;
    this.searching.set(true); this.error.set('');
    this.http.get<Results>('/api/spotify/search', { params: { q } }).subscribe({
      next: (r) => { this.searching.set(false); this.results.set(r); },
      error: (err: HttpErrorResponse) => { this.searching.set(false); this.fail(err); },
    });
  }

  openShelf(key: Shelf): void {
    if (this.shelf() === key) { this.shelf.set(null); return; }
    this.shelf.set(key);
    this.loadShelf(key, 0);
  }

  /** Straight to Spotify's sign-in: it replaces the old one, and Spotify brings them back to Music. */
  signInAgain(): void {
    this.signingIn.set(true);
    this.http.post<{ url: string }>('/api/spotify/sign-in', { origin: location.origin }).subscribe({
      next: ({ url }) => { location.href = url; },
      error: (err: HttpErrorResponse) => { this.signingIn.set(false); this.fail(err); },
    });
  }

  choose(i: Item): void {
    this.error.set(''); this.reconnect.set(false); this.savedNote.set('');
    this.lists.set(null); this.added.set(new Set());
    this.choosing.set(i);
  }

  openLists(): void {
    this.error.set(''); this.reconnect.set(false);
    this.lists.set('loading');
    this.http.get<OwnPlaylist[]>('/api/spotify/own-playlists').subscribe({
      next: (l) => this.lists.set(l),
      error: (err: HttpErrorResponse) => { this.lists.set(null); this.fail(err); },
    });
  }

  addTo(song: Item, pl: OwnPlaylist): void {
    this.saving.set(song.uri); this.error.set(''); this.reconnect.set(false);
    this.http.post<{ added: true }>('/api/spotify/playlist-add', { playlist: pl.uri, uri: song.uri }).subscribe({
      next: () => {
        this.saving.set(null);
        this.added.update((s) => new Set(s).add(pl.uri));
        this.savedNote.set(`Added “${song.title}” to ${pl.title}.`);
      },
      error: (err: HttpErrorResponse) => { this.saving.set(null); this.fail(err); },
    });
  }

  /** Into their Spotify library, as Spotify's + does: a song to Liked songs, an album or a playlist to theirs. */
  save(i: Item): void {
    this.saving.set(i.uri); this.error.set(''); this.reconnect.set(false); this.savedNote.set('');
    this.http.post<{ saved: true }>('/api/spotify/save', { uri: i.uri }).subscribe({
      next: () => {
        this.saving.set(null);
        this.saved.update((s) => new Set(s).add(i.uri));
        const where = i.kind === 'track' ? 'Liked songs' : i.kind === 'album' ? 'Saved albums' : 'Your playlists';
        this.savedNote.set(`Saved “${i.title}” to ${where}.`);
      },
      error: (err: HttpErrorResponse) => { this.saving.set(null); this.fail(err); },
    });
  }

  loadShelf(key: Shelf, offset: number): void {
    this.page.set(null); this.error.set(''); this.reconnect.set(false);
    this.http.get<Page>(`/api/spotify/library/${key}`, { params: { offset } }).subscribe({
      next: (p) => { if (this.shelf() === key) this.page.set(p); },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }

  private fail(err: HttpErrorResponse): void {
    if (err.error?.code === 'NOT_CONNECTED') this.connected.set(false);
    this.reconnect.set(err.error?.code === 'RECONNECT');
    this.error.set(err.error?.error ?? 'Spotify didn’t answer. Try again.');
  }
}
