import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { LyricsComponent } from './lyrics.component';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { SonosArtComponent } from './sonos-art.component';
import { SpotifyBrowseComponent } from './spotify-browse.component';
import { SpotifyLikeComponent } from './spotify-like.component';

interface Speaker { id: string; name: string; type: string; active: boolean; volume: number | null }
interface Speakers {
  speakers: Speaker[];
  now: { deviceId: string; playing: boolean; item: { title: string; artist: string | null; art: string | null; uri?: string } | null; leftMs?: number } | null;
  /** Music HomeHub started on a speaker that Spotify hasn't said is playing yet. */
  started?: { deviceId: string; at: string };
}

/** Spotify is asked less often than the Sonos speakers: it limits how often it's asked. */
const REFRESH_MS = 10000;
const STEP = 5;

/**
 * On the Music page: the home's Google and Echo speakers (and TVs) in the signed-in person's own
 * Spotify. Choose one, then music for it; play, pause, skip and volume. Spotify plays it, so it needs
 * their Spotify connected, with Premium, and a speaker shows only while Spotify knows of it.
 */
@Component({
  selector: 'app-spotify-speakers',
  standalone: true,
  imports: [RouterLink, SonosArtComponent, SpotifyBrowseComponent, LyricsComponent, SpotifyLikeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; margin-top: 1rem; }
    .group { display: flex; flex-direction: column; gap: 0.8rem; }
    .head { display: flex; justify-content: space-between; gap: 0.5rem; align-items: baseline; }
    .head h2 { font-size: 1rem; font-weight: 650; margin: 0; }
    .state { font-size: 0.75rem; color: var(--text-muted); white-space: nowrap; }
    .state.on { color: #b9f6cf; }
    .head-right { display: flex; align-items: center; gap: 0.5rem; }
    .redo { width: 2rem; height: 2rem; padding: 0; border-radius: 50%; display: grid; place-items: center; background: var(--bg); border: 1px solid var(--border); color: var(--text-muted); }
    .redo svg { width: 1rem; height: 1rem; }
    .redo.spin svg { animation: redo-spin 0.9s linear infinite; }
    @keyframes redo-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .redo.spin svg { animation: none; } }
    .now { display: flex; align-items: center; gap: 0.85rem; min-width: 0; }
    .now app-sonos-art { width: 4.5rem; height: 4.5rem; border-radius: 8px; }
    .track { min-width: 0; }
    .track b, .track span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .track b { font-size: 1.05rem; font-weight: 600; }
    .track span { font-size: 0.82rem; color: var(--text-muted); }
    .track .waiting { white-space: normal; }
    .track .waiting .hh-spin { display: inline-block; vertical-align: -0.15em; margin-right: 0.4rem; }
    .row { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .round { width: 2.6rem; height: 2.6rem; padding: 0; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 50%; display: grid; place-items: center; }
    .round.main { width: 3rem; height: 3rem; background: var(--green); border-color: var(--green); color: #04140c; }
    .round svg { width: 1.1rem; height: 1.1rem; }
    .label { font-size: 0.8rem; color: var(--text-muted); margin: 0 0 0.35rem; }
    .vol { display: flex; align-items: center; gap: 0.5rem; }
    .vol .name { flex: 1; min-width: 0; font-size: 0.88rem; }
    .vol .value { min-width: 2rem; text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; }
    .step { width: 2.2rem; height: 2.2rem; padding: 0; font-size: 1.1rem; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 50%; }
    .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .chip { font-size: 0.82rem; padding: 0.4rem 0.75rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); color: var(--text-muted); }
    .chip[aria-pressed="true"] { border-color: #1ed760; color: #b9f6cf; background: color-mix(in srgb, #1ed760 12%, var(--bg)); }
    .pick-toggle { align-self: flex-start; font-size: 0.85rem; padding: 0.45rem 0.9rem; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius); }
    button:disabled { opacity: 0.5; }
    .note { font-size: 0.78rem; color: var(--text-muted); margin: 0; line-height: 1.4; }
    .err { color: #fbbf24; }
  `],
  template: `
    @if (connected() === 'not-connected') {
      <p class="note">To play on your Google and Echo speakers here too, <a routerLink="/settings" [queryParams]="{ section: 'spotify' }">connect Spotify in Settings</a>.</p>
    } @else if (connected() === 'connected') {
      <section class="card group" aria-labelledby="sp-speakers">
        <div class="head">
          <h2 id="sp-speakers">Google &amp; Echo speakers</h2>
          <span class="head-right">
            @if (chosen(); as c) { <span class="state" [class.on]="playingHere()">{{ playingHere() ? 'Playing' : nowHere() ? 'Paused' : 'Through Spotify' }}</span> }
            <button class="redo" type="button" [disabled]="busy()" (click)="wake()" [class.spin]="waking()"
                    aria-label="Ask Spotify again" title="Ask Spotify again. With nothing playing, it also wakes the chosen speaker, without playing anything: try it when the Spotify app shows speakers as Unavailable.">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
            </button>
          </span>
        </div>
        @if (list(); as l) {
          @if (!l.speakers.length) {
            <p class="note">None of your Google or Echo speakers is available to Spotify right now. {{ GOOGLE_HINT }}</p>
          } @else {
            <div>
              <p class="label" id="sp-on">Play on</p>
              <div class="chips" role="group" aria-labelledby="sp-on">
                @for (d of l.speakers; track d.id) {
                  <button class="chip" type="button" [attr.aria-pressed]="chosen()?.id === d.id" (click)="pick(d.id)">{{ label(d) }}</button>
                }
              </div>
            </div>
            <p class="note">{{ GOOGLE_HINT }}</p>
            @if (chosen(); as c) {
              <div class="now">
                <app-sonos-art [deviceId]="0" [art]="nowHere()?.item?.art" />
                <div class="track">
                  @if (nowHere()?.item; as i) { <b>{{ i.title }}</b> @if (i.artist) { <span>{{ i.artist }}</span> } }
                  @else if (startedHere()) { <span class="waiting"><span class="hh-spin" aria-hidden="true"></span>Started on {{ label(c) }}. Waiting for Spotify to say it’s playing…</span> }
                  @else { <span>Nothing playing on {{ label(c) }}</span> }
                </div>
              </div>
              @if (startedHere() && !nowHere()) {
                <p class="note" role="status">Spotify sometimes loses track of a Google speaker. If the music is playing, pause and play it once on {{ label(c) }} or in the Spotify app, and the buttons and lyrics come back.</p>
              }
              @if (nowHere()) {
                <div class="row">
                  <button class="round" type="button" [disabled]="busy()" (click)="control('previous')" aria-label="Previous">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
                  </button>
                  <button class="round main" type="button" [disabled]="busy()" (click)="control(playingHere() ? 'pause' : 'resume')" [attr.aria-label]="playingHere() ? 'Pause' : 'Play'">
                    @if (playingHere()) { <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg> }
                    @else { <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg> }
                  </button>
                  <button class="round" type="button" [disabled]="busy()" (click)="control('next')" aria-label="Next">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
                  </button>
                  <!-- ♡: the song into this person's Liked songs, as on a Sonos speaker's card -->
                  <app-spotify-like [uri]="nowHere()?.item?.uri" />
                </div>
              }
              @if (c.volume !== null) {
                <div class="vol">
                  <span class="name">Volume</span>
                  <button class="step" type="button" [disabled]="busy()" (click)="volume(c, -STEP)" [attr.aria-label]="c.name + ' quieter'">−</button>
                  <span class="value">{{ c.volume }}</span>
                  <button class="step" type="button" [disabled]="busy()" (click)="volume(c, STEP)" [attr.aria-label]="c.name + ' louder'">+</button>
                </div>
              }
              <button class="pick-toggle" type="button" [attr.aria-expanded]="choosing()" (click)="choosing.set(!choosing())">{{ choosing() ? 'Close' : 'Choose music' }}</button>
              @if (choosing()) { <app-spotify-browse [deviceId]="0" [busy]="busy()" (play)="play($event)" /> }
              @if (nowHere()?.item) {
                <button class="pick-toggle" type="button" [attr.aria-expanded]="showLyrics()" (click)="showLyrics.set(!showLyrics())">{{ showLyrics() ? 'Hide lyrics' : 'Lyrics' }}</button>
                @if (showLyrics()) { <app-lyrics [spotify]="true" [playing]="playingHere()" [song]="nowHere()?.item?.title ?? null" /> }
              }
            }
          }
        } @else if (!error()) {
          <p class="note">Asking Spotify for your speakers…</p>
        }
        @if (wakeNote()) { <p class="note" role="status">{{ wakeNote() }}</p> }
        @if (error()) { <p class="note err" role="alert">{{ error() }}</p> }
        <p class="note">Your own Spotify plays these, so what you play shows in your Spotify app, and it needs Premium. Shuffle, the queue and grouping rooms are for Sonos speakers only.</p>
      </section>
    }
  `,
})
export class SpotifySpeakersComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly STEP = STEP;
  readonly GOOGLE_HINT = 'Don’t see a Google speaker or display? Open Spotify on your phone at home, on the home Wi-Fi, and tap the speaker icon (Connect to a device): Spotify then knows of it for a while, and it shows here. Echo speakers are always here.';

  /** Spotify's name; "Everywhere" is the group of Echos the Alexa app makes. */
  label(d: Speaker): string {
    return d.type === 'Speaker' && d.name === 'Everywhere' ? 'Everywhere (Alexa group)' : d.name;
  }

  /** Whether this person's Spotify is connected; 'none' when Spotify isn't set up here at all. */
  readonly connected = signal<'connected' | 'not-connected' | 'none' | null>(null);
  readonly list = signal<Speakers | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly choosing = signal(false);
  readonly showLyrics = signal(false);
  readonly waking = signal(false);
  readonly wakeNote = signal('');
  /** The speaker chosen on this page; until then, the one playing, else the first. */
  private readonly picked = signal<string | null>(null);

  readonly chosen = computed(() => {
    const l = this.list();
    if (!l?.speakers.length) return null;
    const want = this.picked() ?? l.now?.deviceId;
    return l.speakers.find((d) => d.id === want) ?? l.speakers[0];
  });
  readonly nowHere = computed(() => {
    const n = this.list()?.now;
    return n && n.deviceId === this.chosen()?.id ? n : null;
  });
  readonly playingHere = computed(() => !!this.nowHere()?.playing);
  /** HomeHub started music on the chosen speaker, and Spotify hasn't said it's playing there yet. */
  readonly startedHere = computed(() => {
    const s = this.list()?.started;
    return !!s && s.deviceId === this.chosen()?.id && !this.nowHere();
  });

  ngOnInit(): void {
    this.http.get<{ setUp: boolean; connected: boolean }>('/api/spotify').subscribe({
      next: (s) => {
        this.connected.set(s.connected ? 'connected' : s.setUp ? 'not-connected' : 'none');
        if (!s.connected) return;
        this.refresh();
        const timer = setInterval(() => { if (document.visibilityState === 'visible' && !this.busy()) this.refresh(); }, REFRESH_MS);
        this.destroyRef.onDestroy(() => { clearInterval(timer); clearTimeout(this.songEnds); });
      },
      error: () => this.connected.set('none'),
    });
  }

  /** Asks again just after the song playing ends, so the next one's title shows at once (not up to 10 s later). */
  private songEnds?: ReturnType<typeof setTimeout>;
  private shown(l: Speakers): void {
    this.list.set(l);
    clearTimeout(this.songEnds);
    const left = l.now?.playing ? l.now.leftMs : undefined;
    if (left !== undefined && left < REFRESH_MS) this.songEnds = setTimeout(() => this.refresh(), left + 1200);
  }

  refresh(): void {
    this.http.get<Speakers>('/api/spotify/speakers').subscribe({
      next: (l) => { this.shown(l); if (this.error().startsWith('Couldn’t ask')) this.error.set(''); },
      error: (e: HttpErrorResponse) => this.error.set(e.error?.error ?? 'Couldn’t ask Spotify for your speakers. Trying again shortly.'),
    });
  }

  /** ↻: the list again now and, with nothing playing, Spotify moved to the chosen speaker without playing. */
  wake(): void {
    const d = this.chosen();
    this.error.set(''); this.wakeNote.set('');
    if (!d) { this.refresh(); return; }
    this.waking.set(true);
    this.http.post<Speakers & { woke: boolean; held?: boolean }>(`/api/spotify/speakers/${encodeURIComponent(d.id)}/wake`, {}).subscribe({
      next: (l) => {
        this.waking.set(false);
        this.list.set(l);
        this.wakeNote.set(l.woke
          ? `Spotify is now on ${this.label(d)}, paused. If the Spotify app showed speakers as Unavailable, they should be back.`
          : l.held ? 'Asked Spotify again. Music was just started here, so nothing was moved: that could stop it.'
          : 'Asked Spotify again. Something is playing, so nothing was moved.');
        setTimeout(() => this.refresh(), 2000);
      },
      error: (e: HttpErrorResponse) => { this.waking.set(false); this.error.set(e.error?.error ?? 'Spotify didn’t answer. Try again.'); this.refresh(); },
    });
  }

  pick(id: string): void {
    this.picked.set(id);
    this.error.set('');
  }

  play(uri: string): void {
    const d = this.chosen();
    if (!d) return;
    this.send(this.http.post<Speakers>(`/api/spotify/speakers/${encodeURIComponent(d.id)}/play`, { uri }), () => this.choosing.set(false));
  }

  control(op: 'resume' | 'pause' | 'next' | 'previous'): void {
    const d = this.chosen();
    if (d) this.send(this.http.post<Speakers>(`/api/spotify/speakers/${encodeURIComponent(d.id)}/control`, { op }));
  }

  volume(d: Speaker, by: number): void {
    const level = Math.max(0, Math.min(100, (d.volume ?? 0) + by));
    this.send(this.http.post<Speakers>(`/api/spotify/speakers/${encodeURIComponent(d.id)}/control`, { op: 'volume', level }));
  }

  private send(req: Observable<Speakers>, done?: () => void): void {
    this.busy.set(true);
    this.error.set('');
    req.subscribe({
      next: (l) => {
        this.busy.set(false);
        this.shown(l);
        done?.();
        // Spotify takes a moment, sometimes a few seconds, to say what it's now playing.
        setTimeout(() => this.refresh(), 1500);
        setTimeout(() => this.refresh(), 4000);
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(e.error?.error ?? 'Spotify didn’t do that. Try again.');
        this.refresh();
      },
    });
  }
}
