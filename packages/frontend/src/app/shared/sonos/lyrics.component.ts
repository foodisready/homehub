import { Component, ElementRef, NgZone, OnDestroy, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { unitsOf, type Line } from './lyrics-timing';

/** How often to ask again where in the song it is (and whether the song changed). */
const RESYNC_MS = 15_000;

interface LyricsNow {
  song: { title: string; artist: string | null; where: string; positionMs: number | null; playing: boolean };
  lyrics: { title: string; artist: string; synced: Line[] | null; plain: string | null; instrumental: boolean; source: string } | null;
  script: 'traditional' | 'original';
  convertible: boolean;
  at: number;
  now: number;
}

/**
 * The lyrics of what's playing on a Sonos group (`deviceId`) or on this person's Spotify (`spotify`), from
 * LRCLIB through HomeHub (backend lyrics/). Timed lyrics follow the song karaoke style: each character or word
 * fills as it's sung, from the lyrics' own word timing or an estimate, with the line kept in view. Drawn each
 * frame outside Angular, so only a new line updates the page. HomeHub never guesses words it can't find.
 */
@Component({
  selector: 'app-lyrics',
  standalone: true,
  styles: [`
    :host { display: block; --sung: var(--text); --unsung: color-mix(in srgb, var(--text-muted) 70%, transparent); --lit: #1ed760; }
    .box { margin-top: 0.6rem; border: 1px solid var(--border); border-radius: 14px; padding: 0.8rem 1rem 0.7rem; background: var(--bg); }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; }
    .who { min-width: 0; }
    .who b { display: block; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who span { display: block; font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .script { flex: none; display: inline-flex; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
    .script button { background: transparent; border: none; color: var(--text-muted); font-size: 0.75rem; padding: 0.2rem 0.65rem; cursor: pointer; }
    .script button.on { background: var(--surface, rgba(255,255,255,0.08)); color: var(--text); }
    .lines { position: relative; max-height: 24rem; overflow-y: auto; margin-top: 0.6rem; padding: 0 0.2rem; scrollbar-width: thin;
      -webkit-mask-image: linear-gradient(transparent 0, #000 1.5rem, #000 calc(100% - 2rem), transparent 100%);
              mask-image: linear-gradient(transparent 0, #000 1.5rem, #000 calc(100% - 2rem), transparent 100%); }
    .pad { height: 1.6rem; }
    .line { margin: 0; padding: 0.22rem 0; font-size: 1rem; line-height: 1.55; color: var(--unsung); transition: color 0.25s, transform 0.25s, opacity 0.25s; transform-origin: left center; }
    .line.past { color: color-mix(in srgb, var(--text) 55%, transparent); }
    .line.now { font-size: 1.12rem; font-weight: 650; color: var(--unsung); transform: translateX(0.15rem); }
    .line.gap { min-height: 0.9rem; }
    .u { --p: 0%; background: linear-gradient(90deg, var(--lit) 0%, var(--lit) var(--p), var(--unsung) calc(var(--p) + 6%), var(--unsung) 100%);
      -webkit-background-clip: text; background-clip: text; color: transparent; }
    .u.done { --p: 100%; }
    .plain { white-space: pre-wrap; font-size: 0.98rem; line-height: 1.6; margin: 0.6rem 0 0; }
    .note { font-size: 0.82rem; color: var(--text-muted); margin: 0.6rem 0 0; }
    .err { font-size: 0.82rem; color: var(--red); margin: 0.6rem 0 0; }
    .foot { font-size: 0.7rem; color: var(--text-muted); margin: 0.55rem 0 0; }
    @media (prefers-reduced-motion: reduce) { .line { transition: none; } }
  `],
  template: `
    <div class="box" aria-live="off">
      @if (data(); as d) {
        <div class="head">
          <div class="who">
            <b>{{ d.lyrics?.title ?? d.song.title }}</b>
            @if (d.lyrics?.artist ?? d.song.artist; as a) { <span>{{ a }}</span> }
          </div>
          @if (d.convertible) {
            <div class="script" role="group" aria-label="Characters">
              <button type="button" [class.on]="d.script === 'traditional'" (click)="setScript('traditional')" lang="zh-Hant">繁</button>
              <button type="button" [class.on]="d.script === 'original'" (click)="setScript('original')" lang="zh">原文</button>
            </div>
          }
        </div>
        @if (!d.lyrics) {
          <p class="note">No lyrics found for this song. HomeHub never guesses them.</p>
        } @else if (d.lyrics?.synced; as lines) {
          <div class="lines" #box>
            <div class="pad"></div>
            @for (l of lines; track $index) {
              <p class="line" [class.now]="$index === current()" [class.past]="$index < current()" [class.gap]="!l.text" [attr.data-i]="$index">
                @if ($index === current()) {
                  @for (u of units()[$index]; track $index) { <span class="u">{{ u.text }}</span> }
                } @else { {{ l.text }} }
              </p>
            }
            <div class="pad"></div>
          </div>
        } @else if (d.lyrics?.plain) {
          <p class="plain">{{ d.lyrics.plain }}</p>
        } @else {
          <p class="note">This one is instrumental: no words.</p>
        }
        @if (d.lyrics) {
          <p class="foot">Lyrics from {{ d.lyrics.source }}@if (d.lyrics.synced) { · {{ wordTimed() ? 'timed word by word' : 'word timing estimated' }}}</p>
        }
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
  private zone = inject(NgZone);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly deviceId = input<number | null>(null);
  readonly spotify = input(false);

  readonly data = signal<LyricsNow | null>(null);
  readonly error = signal('');
  readonly current = signal(-1);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private script?: 'traditional' | 'original';
  /** Where in the song it was at `base` (this device's clock), and whether it moves on. */
  private position: { ms: number; base: number; playing: boolean } | null = null;
  private frame = 0;
  private resync?: ReturnType<typeof setInterval>;
  private shownLine = -1;

  readonly units = computed(() => {
    const lines = this.data()?.lyrics?.synced ?? [];
    return lines.map((l, i) => unitsOf(l, lines[i + 1]?.at ?? null));
  });
  readonly wordTimed = computed(() => !!this.data()?.lyrics?.synced?.some((l) => l.words?.length));

  ngOnInit(): void {
    this.load();
    this.resync = setInterval(() => { if (document.visibilityState === 'visible') this.load(); }, RESYNC_MS);
    this.zone.runOutsideAngular(() => { const tick = () => { this.draw(); this.frame = requestAnimationFrame(tick); }; this.frame = requestAnimationFrame(tick); });
  }

  ngOnDestroy(): void { clearInterval(this.resync); cancelAnimationFrame(this.frame); }

  setScript(s: 'traditional' | 'original'): void { if (this.data()?.script !== s) { this.script = s; this.load(); } }

  private load(): void {
    const q = new URLSearchParams();
    if (this.spotify()) q.set('spotify', '1'); else if (this.deviceId() !== null) q.set('device', String(this.deviceId()));
    if (this.script) q.set('script', this.script);
    const sent = performance.now();
    this.http.get<LyricsNow>(`/api/lyrics/now?${q}`).subscribe({
      next: (d) => {
        const got = performance.now();
        // HomeHub's `at` and `now` are its own clock: count from when the answer came, less half the trip back.
        const ms = d.song.positionMs;
        this.position = ms === null ? null : { ms: ms + (d.song.playing ? d.now - d.at + (got - sent) / 2 : 0), base: got, playing: d.song.playing };
        const changed = this.data()?.song.title !== d.song.title || this.data()?.script !== d.script;
        this.data.set(d);
        this.error.set('');
        if (changed) { this.shownLine = -1; this.current.set(-1); }
      },
      error: (e: HttpErrorResponse) => { if (!this.data()) this.error.set(e.error?.error ?? 'Couldn’t get the lyrics. Try again.'); },
    });
  }

  /** Each frame: which line, and how far through each of its pieces; the page only updates on a new line. */
  private draw(): void {
    const lines = this.data()?.lyrics?.synced;
    const p = this.position;
    if (!lines || !p) return;
    const pos = p.ms + (p.playing ? performance.now() - p.base : 0);
    let i = -1;
    for (let k = 0; k < lines.length && lines[k].at <= pos; k++) i = k;
    if (i !== this.current()) this.zone.run(() => this.current.set(i));
    if (i < 0) return;
    const units = this.units()[i] ?? [];
    const spans = this.host.nativeElement.querySelectorAll<HTMLElement>('.line.now .u');
    spans.forEach((el, k) => {
      const u = units[k];
      if (!u) return;
      const f = pos <= u.start ? 0 : pos >= u.end ? 1 : (pos - u.start) / (u.end - u.start);
      el.style.setProperty('--p', `${(f * 100).toFixed(1)}%`);
    });
    if (i !== this.shownLine) { this.shownLine = i; this.scrollTo(i); }
  }

  /** The line being sung, a third of the way down, scrolling only the lyrics. */
  private scrollTo(i: number): void {
    const box = this.box()?.nativeElement;
    const el = box?.querySelector<HTMLElement>(`.line[data-i="${i}"]`);
    if (!box || !el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 3, behavior: reduce ? 'auto' : 'smooth' });
  }
}
