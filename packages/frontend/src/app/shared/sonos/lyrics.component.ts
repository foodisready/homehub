import { Component, ElementRef, OnDestroy, OnInit, computed, inject, input, signal, viewChildren } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';

interface Line { at: number; text: string }
interface LyricsNow {
  song: { title: string; artist: string | null; where: string; positionMs: number | null; playing: boolean };
  lyrics: { title: string; artist: string; synced: Line[] | null; plain: string | null; instrumental: boolean; source: string } | null;
  at: number;
}

/** How often to ask again where in the song it is (and whether it changed). */
const RESYNC_MS = 15_000;

/**
 * The lyrics of what's playing on a Sonos group (`deviceId`) or on this person's Spotify (`spotify`), from
 * LRCLIB through HomeHub (backend lyrics/). Timed lyrics follow the song: the line being sung is lit and kept
 * in view. Looked up only when opened; HomeHub never guesses words it can't find.
 */
@Component({
  selector: 'app-lyrics',
  standalone: true,
  styles: [`
    :host { display: block; }
    .box { margin-top: 0.6rem; border: 1px solid var(--border); border-radius: 12px; padding: 0.7rem 0.9rem; background: var(--bg); }
    .head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; }
    .head b { font-size: 0.9rem; }
    .head span { font-size: 0.75rem; color: var(--text-muted); }
    .lines { max-height: 22rem; overflow-y: auto; margin-top: 0.5rem; padding-right: 0.3rem; scroll-behavior: smooth; }
    .line { margin: 0; padding: 0.18rem 0; font-size: 0.98rem; line-height: 1.5; color: var(--text-muted); transition: color 0.2s; }
    .line.now { color: var(--text); font-weight: 600; }
    .line.gap { min-height: 0.8rem; }
    .plain { white-space: pre-wrap; font-size: 0.95rem; line-height: 1.55; margin: 0.5rem 0 0; }
    .note { font-size: 0.8rem; color: var(--text-muted); margin: 0.5rem 0 0; }
    .err { font-size: 0.8rem; color: var(--red); margin: 0.5rem 0 0; }
    .src { font-size: 0.7rem; color: var(--text-muted); margin: 0.6rem 0 0; }
  `],
  template: `
    <div class="box" aria-live="polite">
      @if (data(); as d) {
        <div class="head">
          <b>{{ d.song.title }}</b>
          @if (d.song.artist) { <span>{{ d.song.artist }}</span> }
        </div>
        @if (!d.lyrics) {
          <p class="note">No lyrics found for this song. HomeHub never guesses them.</p>
        } @else if (d.lyrics?.synced; as lines) {
          <div class="lines">
            @for (l of lines; track $index) {
              <p #line class="line" [class.now]="$index === current()" [class.gap]="!l.text">{{ l.text }}</p>
            }
          </div>
        } @else if (d.lyrics?.plain) {
          <p class="plain">{{ d.lyrics.plain }}</p>
        } @else {
          <p class="note">This one is instrumental: no words.</p>
        }
        @if (d.lyrics) { <p class="src">Lyrics from {{ d.lyrics.source }}</p> }
      } @else if (error()) {
        <p class="err">{{ error() }}</p>
      } @else {
        <p class="note">Looking for the lyrics…</p>
      }
    </div>
  `,
})
export class LyricsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  readonly deviceId = input<number | null>(null);
  readonly spotify = input(false);

  readonly data = signal<LyricsNow | null>(null);
  readonly error = signal('');
  private readonly now = signal(Date.now());
  private readonly lineEls = viewChildren<ElementRef<HTMLElement>>('line');
  private ticker?: ReturnType<typeof setInterval>;
  private resync?: ReturnType<typeof setInterval>;
  private lastShown = -1;

  /** The line being sung: where the song was when asked, counted on while it plays. */
  readonly current = computed(() => {
    const d = this.data();
    const lines = d?.lyrics?.synced;
    if (!d || !lines || d.song.positionMs === null) return -1;
    const pos = d.song.positionMs + (d.song.playing ? this.now() - d.at : 0);
    let i = -1;
    for (let k = 0; k < lines.length && lines[k].at <= pos; k++) i = k;
    return i;
  });

  ngOnInit(): void {
    this.load();
    this.ticker = setInterval(() => { this.now.set(Date.now()); this.follow(); }, 400);
    this.resync = setInterval(() => { if (document.visibilityState === 'visible') this.load(); }, RESYNC_MS);
  }

  ngOnDestroy(): void { clearInterval(this.ticker); clearInterval(this.resync); }

  private load(): void {
    const q = this.spotify() ? '?spotify=1' : this.deviceId() !== null ? `?device=${this.deviceId()}` : '';
    this.http.get<LyricsNow>(`/api/lyrics/now${q}`).subscribe({
      next: (d) => { this.data.set(d); this.error.set(''); this.now.set(Date.now()); },
      error: (e: HttpErrorResponse) => { if (!this.data()) this.error.set(e.error?.error ?? 'Couldn’t get the lyrics. Try again.'); },
    });
  }

  /** Keeps the line being sung in view, scrolling only the lyrics, not the page. */
  private follow(): void {
    const i = this.current();
    if (i === this.lastShown || i < 0) return;
    this.lastShown = i;
    const el = this.lineEls()[i]?.nativeElement;
    const box = el?.parentElement;
    if (el && box) box.scrollTop = el.offsetTop - box.offsetTop - box.clientHeight / 3;
  }
}
