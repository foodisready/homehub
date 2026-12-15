import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

/** A speaker as Settings → Voice control has it from the bridge: its name and wake words. */
export interface RecordingSpeaker { name: string; connected: boolean; wakeWords?: { id: string; name: string; on: boolean }[] }

interface Clip { file: string; at: number; wake: string; who: string; seconds: number; peak: number }
interface Session { speaker: string; wake: string; who: string; want: number; count: number; state: 'starting' | 'listening' | 'done' | 'stopped' | 'failed'; message: string }
interface Summary {
  count: number; wakeWords: Record<string, Record<string, number>>; counts: number[];
  session: Session | null; recent: Clip[];
  /** The speakers that can record now: connected, and able to listen without a wake word. */
  speakers: string[];
}

const POLL_MS = 2_000;

/**
 * Settings → Voice control → Record a wake word: a speaker beeps, someone says the wake word, it beeps
 * for the next, and keeps each one, through its own microphone, for retraining the wake word. The voice
 * bridge records and keeps them (wake_recordings.py); here they're started, heard, deleted and downloaded.
 */
@Component({
  selector: 'app-wake-recordings',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (summary(); as s) {
      <section class="rec" aria-labelledby="rec-title">
        <h3 id="rec-title">Record a wake word</h3>
        <p class="hint">A wake word learns best from your own voices, through the speaker's own microphone. The speaker beeps,
          you say the wake word once, and it beeps again for the next. Stand where you usually do, and change it up: louder,
          softer, quicker, closer, across the room. Each person in the family can record their own. Kept on this HomeHub only,
          until you delete them.</p>

        @if (active(); as a) {
          <p class="now" role="status">
            Recording <b>{{ a.wake }}</b> on {{ a.speaker }}{{ a.who ? ' by ' + a.who : '' }}: <b>{{ a.count }} of {{ a.want }}</b>.
            {{ a.state === 'starting' ? 'It beeps in a moment.' : 'Say it once after each beep.' }}
          </p>
          <button class="btn-sm" type="button" [disabled]="busy() || stopping()" (click)="stop()">{{ stopping() ? 'Stopping after this one…' : 'Stop' }}</button>
        } @else if (!s.speakers.length) {
          <p class="hint">No speaker can record now: one has to be connected, with the speaker's app from late 2025 or newer.</p>
        } @else {
          <div class="form">
            @if (s.speakers.length > 1) {
              <label><span class="label">Speaker</span>
                <select [(ngModel)]="speaker" (ngModelChange)="pickWake()">
                  @for (n of s.speakers; track n) { <option [value]="n">{{ n }}</option> }
                </select>
              </label>
            }
            <label><span class="label">Wake word</span>
              <select [(ngModel)]="wake">
                @for (w of wakeChoices(); track w) { <option [value]="w">{{ w }}</option> }
              </select>
            </label>
            <label><span class="label">Who's speaking</span>
              <input type="text" maxlength="30" [(ngModel)]="who" placeholder="Mum, Jeff…" autocomplete="off" />
            </label>
            <label><span class="label">How many</span>
              <select [(ngModel)]="count">
                @for (n of s.counts; track n) { <option [ngValue]="n">{{ n }}</option> }
              </select>
            </label>
          </div>
          <button class="btn-sm" type="button" [disabled]="busy() || !wake" (click)="start()">{{ busy() ? 'Starting…' : 'Start recording' }}</button>
        }

        <p class="hint">{{ countText(s) }}</p>
        @if (s.recent.length) {
          <ul class="clips" aria-label="The newest recordings">
            @for (c of s.recent.slice(0, shown()); track c.file) {
              <li>
                <button class="btn-sm" type="button" (click)="play(c)" [attr.aria-label]="(playing() === c.file ? 'Stop ' : 'Hear ') + c.wake + ' at ' + time(c)">{{ playing() === c.file ? '■' : '▶' }}</button>
                <span class="clip"><span class="name">{{ c.wake }}</span> · {{ c.who || 'someone' }} · {{ time(c) }}@if (c.peak < 0.03) { · <span class="warn">very quiet</span> }@if (c.peak > 0.98) { · <span class="warn">too loud</span> }</span>
                <button class="btn-sm" type="button" [disabled]="busy()" (click)="remove(c)" [attr.aria-label]="'Delete ' + c.wake + ' at ' + time(c)">✕</button>
              </li>
            }
          </ul>
          @if (s.recent.length > shown()) { <button class="btn-sm" type="button" (click)="shown.set(shown() + 10)">Show more</button> }
        }
        @if (s.count) {
          <div class="row">
            <button class="btn-sm" type="button" [disabled]="busy()" (click)="download()">Download ({{ s.count }})</button>
            <button class="btn-sm" type="button" [disabled]="busy() || !!active()" (click)="removeAll()">Delete all</button>
          </div>
        }
        @if (message()) { <p class="msg" [class.ok]="!failed()" [class.err]="failed()" role="status">{{ message() }}</p> }
      </section>
    }
  `,
  styles: [`
    .rec { margin:0.9rem 0 0; padding:0.75rem 0 0; border-top:1px solid var(--border); }
    h3 { margin:0 0 0.3rem; font-size:0.95rem; }
    .hint { font-size:0.8rem; color:var(--text-muted); margin:0.2rem 0 0.5rem; }
    .now { font-size:0.9rem; margin:0.2rem 0 0.5rem; }
    .form { display:flex; flex-wrap:wrap; gap:0.5rem 0.9rem; margin:0.2rem 0 0.6rem; }
    .form label { display:flex; flex-direction:column; gap:0.2rem; font-size:0.85rem; }
    .label { font-size:0.75rem; color:var(--text-muted); }
    input[type=text] { width:9rem; }
    .clips { list-style:none; margin:0.2rem 0 0.5rem; padding:0; }
    .clips li { display:flex; align-items:center; gap:0.5rem; padding:0.35rem 0; border-top:1px solid var(--border); font-size:0.8rem; }
    .clip { flex:1; min-width:0; }
    .name { font-weight:600; }
    .warn { color:var(--warning, #b45309); }
    .row { display:flex; gap:0.5rem; flex-wrap:wrap; }
    .msg { font-size:0.8rem; margin:0.4rem 0 0; }
    .msg.ok { color:var(--success, #15803d); }
    .msg.err { color:var(--danger, #b91c1c); }
  `],
})
export class WakeRecordingsComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);

  /** The bridge's speakers, for their wake words. */
  readonly speakers = input<RecordingSpeaker[] | null>(null);

  readonly summary = signal<Summary | null>(null);
  readonly busy = signal(false);
  readonly stopping = signal(false);
  readonly message = signal('');
  readonly failed = signal(false);
  readonly shown = signal(10);
  readonly playing = signal<string | null>(null);

  speaker = '';
  wake = '';
  who = '';
  count = 50;

  readonly active = computed(() => {
    const s = this.summary()?.session;
    return s && (s.state === 'starting' || s.state === 'listening') ? s : null;
  });

  /** The chosen speaker's wake words, those on first. A method: the speaker chosen is a plain field. */
  wakeChoices(): string[] {
    const able = this.summary()?.speakers ?? [];
    const name = this.speaker || able[0] || '';
    const sp = (this.speakers() ?? []).find((x) => x.name === name);
    const words = [...(sp?.wakeWords ?? [])].sort((a, b) => Number(b.on) - Number(a.on)).map((w) => w.name);
    return words.length ? words : Object.keys(this.summary()?.wakeWords ?? {});
  }

  private timer?: ReturnType<typeof setTimeout>;
  private audio?: HTMLAudioElement;
  private audioUrl?: string;
  private lastState = '';

  ngOnInit(): void { this.load(); }

  ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.stopPlaying();
  }

  private load(): void {
    this.http.get<Summary>('/api/nlp/voice/wake-recordings').subscribe({
      next: (s) => {
        this.summary.set(s);
        if (!this.speaker || !s.speakers.includes(this.speaker)) this.speaker = s.speakers[0] ?? '';
        if (!this.wake) this.pickWake();
        if (s.counts?.length && !s.counts.includes(this.count)) this.count = s.counts[s.counts.length - 1];
        const state = s.session?.state ?? '';
        // Says how a session ended, once.
        if (this.lastState && this.lastState !== state && s.session && !this.active()) {
          this.stopping.set(false);
          this.failed.set(s.session.state === 'failed');
          this.message.set(s.session.state === 'done' ? `Done: ${s.session.count} recorded.` : (s.session.message || `Stopped: ${s.session.count} recorded.`));
        }
        this.lastState = this.active() ? state : '';
        if (this.active()) this.poll();
      },
      // An older bridge, or voice control off: no card.
      error: () => this.summary.set(null),
    });
  }

  private poll(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(), POLL_MS);
  }

  pickWake(): void {
    const words = this.wakeChoices();
    if (!words.includes(this.wake)) this.wake = words[0] ?? '';
  }

  start(): void {
    this.busy.set(true);
    this.message.set('');
    this.http.post<{ session: Session }>('/api/nlp/voice/wake-recordings/start', { speaker: this.speaker, wake: this.wake, who: this.who.trim(), count: this.count }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.failed.set(false);
        this.summary.update((s) => (s ? { ...s, session: r.session } : s));
        this.lastState = r.session.state;
        this.poll();
      },
      error: (err) => { this.busy.set(false); this.failed.set(true); this.message.set(err?.error?.error ?? "Couldn't start. Try again."); this.load(); },
    });
  }

  stop(): void {
    this.stopping.set(true);
    this.http.post('/api/nlp/voice/wake-recordings/stop', {}).subscribe({
      next: () => this.poll(),
      error: (err) => { this.stopping.set(false); this.failed.set(true); this.message.set(err?.error?.error ?? "Couldn't stop it. Try again."); },
    });
  }

  time(c: Clip): string {
    return new Date(c.at * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  /** "38 recorded: 老友記 by Mum 20, Jeff 18." */
  countText(s: Summary): string {
    if (!s.count) return 'None recorded yet.';
    const parts = Object.entries(s.wakeWords).map(([w, per]) =>
      `${w} by ${Object.entries(per).sort((a, b) => b[1] - a[1]).map(([who, n]) => `${who || 'someone'} ${n}`).join(', ')}`);
    return `${s.count} recorded: ${parts.join('; ')}. Download them for the training notebook, then delete them.`;
  }

  play(c: Clip): void {
    const again = this.playing() === c.file;
    this.stopPlaying();
    if (again) return;
    this.playing.set(c.file);
    this.http.get('/api/nlp/voice/wake-recordings/clip', { params: { file: c.file }, responseType: 'blob' }).subscribe({
      next: (blob) => {
        if (this.playing() !== c.file) return;
        this.audioUrl = URL.createObjectURL(blob);
        this.audio = new Audio(this.audioUrl);
        this.audio.onended = () => this.stopPlaying();
        this.audio.play().catch(() => { this.stopPlaying(); this.failed.set(true); this.message.set('This browser didn’t play it. Check it isn’t muted, then try again.'); });
      },
      error: () => { this.stopPlaying(); this.failed.set(true); this.message.set("Couldn't play it. Try again."); this.load(); },
    });
  }

  private stopPlaying(): void {
    this.audio?.pause();
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audio = undefined;
    this.audioUrl = undefined;
    this.playing.set(null);
  }

  remove(c: Clip): void {
    if (this.playing() === c.file) this.stopPlaying();
    this.busy.set(true);
    this.http.delete('/api/nlp/voice/wake-recordings/clip', { params: { file: c.file } }).subscribe({
      next: () => { this.busy.set(false); this.failed.set(false); this.message.set('Deleted.'); this.load(); },
      error: (err) => { this.busy.set(false); this.failed.set(true); this.message.set(err?.error?.error ?? "Couldn't delete it. Try again."); this.load(); },
    });
  }

  download(): void {
    this.busy.set(true);
    this.http.get('/api/nlp/voice/wake-recordings.zip', { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.busy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `wake-recordings-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => { this.busy.set(false); this.failed.set(true); this.message.set("Couldn't download them. Try again."); },
    });
  }

  removeAll(): void {
    if (!confirm('Delete every wake word recording?')) return;
    this.busy.set(true);
    this.http.delete<{ deleted: number }>('/api/nlp/voice/wake-recordings').subscribe({
      next: (r) => { this.busy.set(false); this.failed.set(false); this.message.set(`Deleted ${r.deleted}.`); this.load(); },
      error: (err) => { this.busy.set(false); this.failed.set(true); this.message.set(err?.error?.error ?? "Couldn't delete them. Try again."); },
    });
  }
}
