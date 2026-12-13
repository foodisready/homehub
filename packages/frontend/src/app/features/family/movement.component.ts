import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { holdAwake } from '../../core/awake';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { RECIPE_LANG_KEY, RECIPE_LANGS, storedRecipeLang } from '../shopping/recipe-logic';
import { MovementFigureComponent } from './movement-figure.component';
import { MovementTimesComponent } from './movement-times.component';
import { BREATHS } from './movement-figure';
import { MovementVoice } from './movement-voice';
import { clock, poseOf, shownRoutines, stepsOf, ui, type Lang, type MovementData, type Routine, type Step, type UiWord } from './movement-logic';

/**
 * Tai chi and seated stretches, on the Family page: each routine with a figure doing its moves, to follow on this
 * screen (a full-screen player that goes from move to move by itself, and keeps the screen awake), or to have a voice
 * speaker lead it out loud (POST /api/family/movement/start). In English, Cantonese, Mandarin or Vietnamese. Below,
 * the tai chi times (movement-times.component.ts), when a speaker asks if someone would like to start.
 *
 * On the wall display (`wall`), the same, with the times only listed (changed on the Family page), kept fresh.
 */
@Component({
  selector: 'app-movement',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MovementFigureComponent, MovementTimesComponent, ToBodyDirective],
  template: `
    <div class="mv-langs" role="group" aria-label="Language">
      @for (l of langs; track l.id) {
        <button type="button" [class.on]="lang() === l.id" [attr.aria-pressed]="lang() === l.id" (click)="setLang(l.id)">{{ l.name }}</button>
      }
    </div>
    @if (data(); as d) {
      @if (d.now; as now) {
        <div class="mv-now" role="status">
          <span>{{ t('saying', { speaker: now.speaker ?? '' }) }} · {{ routineName(now.routine) }}</span>
          <button type="button" class="btn-secondary" (click)="stopSpeaker()">{{ t('stop') }}</button>
        </div>
      }
      <div class="mv-cards">
        @for (r of routines(); track r.id) {
          <article class="mv-card" [attr.lang]="tag()">
            <app-movement-figure [pose]="r.moves[1]?.pose ?? r.moves[0].pose" [label]="r.name[lang()]" [playing]="!playing() && !wall()" />
            <div class="mv-body">
              <h3>{{ r.name[lang()] }}</h3>
              <p class="mv-meta"><span class="mv-kind" [class.work]="r.kind === 'workout'">{{ r.kind === 'workout' ? t('workout') : t('gentle') }}</span> {{ r.seated ? t('seated') : t('standing') }} · {{ t('minutes', { n: r.minutes }) }} · {{ t('moves', { n: r.moves.length }) }}</p>
              <p class="mv-about">{{ r.about[lang()] }}</p>
              <div class="mv-actions">
                <button type="button" class="btn-primary" (click)="open(r)">▶ {{ t('follow') }}</button>
                @if (d.speakers.length) {
                  <span class="mv-speak">
                    <select [(ngModel)]="speaker" [attr.aria-label]="t('sayOn')">
                      @for (s of d.speakers; track s) { <option [value]="s">{{ s }}</option> }
                    </select>
                    <button type="button" class="btn-secondary" (click)="startSpeaker(r)" [title]="t('sayOn')">🔊 {{ t('start') }}</button>
                  </span>
                }
              </div>
            </div>
          </article>
        }
      </div>
      @if (!d.speakers.length) { <p class="mv-note">{{ t('noSpeaker') }}</p> }
      <app-movement-times [data]="d" [lang]="lang()" [wall]="wall()" (changed)="load()" />
      <p class="mv-note">{{ t('safety') }}</p>
    }

    @if (playing(); as r) {
      @let s = steps()[step()];
      <section class="mv-player" hhToBody [attr.lang]="tag()" aria-live="polite">
        <div class="mv-top">
          <button type="button" class="mv-round" (click)="close()" [attr.aria-label]="t('close')"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          <div class="mv-dots" aria-hidden="true">@for (x of steps(); track $index) { <span [class.on]="$index <= step()"></span> }</div>
          <button type="button" class="mv-round" [class.on]="sound()" (click)="toggleSound()" [attr.aria-pressed]="sound()" [attr.aria-label]="t('sound')" [title]="t('sound')">{{ sound() ? '🔊' : '🔈' }}</button>
          @if (sound()) {
            <button type="button" class="mv-round" [class.on]="breaths()" (click)="toggleBreaths()" [attr.aria-pressed]="breaths()" [attr.aria-label]="t('breaths')" [title]="t('breaths')">🌬️</button>
          }
        </div>
        <div class="mv-stage">
          <app-movement-figure [pose]="pose()" [playing]="!paused()" [turnable]="true" [label]="s.move ? s.move.name[lang()] : r.name[lang()]" (heading)="breathe($event)" />
          @if (s.move?.balance) { <span class="mv-chair">🪑 {{ t('chair') }}</span> }
        </div>
        <div class="mv-words">
          <p class="mv-label">
            @if (s.kind === 'move') { {{ t('moveOf', { n: s.n!, of: r.moves.length }) }} } @else if (s.kind === 'start') { {{ t('getReady') }} } @else if (s.kind === 'rest') { {{ t('rest') }} } @else { {{ t('done') }} }
          </p>
          @if (s.move) { <h2 class="mv-name">{{ s.move.name[lang()] }}</h2> }
          <p class="mv-cue">{{ s.text[lang()] }}</p>
          @if (steps()[step() + 1]?.move; as nx) { <p class="mv-next"><b>{{ t('upNext') }}:</b> {{ nx.name[lang()] }}</p> }
        </div>
        <div class="mv-controls">
          <button type="button" class="mv-round" (click)="go(-1)" [disabled]="step() === 0" [attr.aria-label]="t('back')">‹</button>
          @if (s.kind === 'end') {
            <button type="button" class="btn-primary mv-main" (click)="restart()">↻ {{ t('again') }}</button>
          } @else {
            <button type="button" class="mv-time" (click)="togglePause()" [attr.aria-label]="paused() ? t('play') : t('pause')">
              <svg viewBox="0 0 44 44" aria-hidden="true"><circle class="track" cx="22" cy="22" r="19" /><circle class="left" cx="22" cy="22" r="19" [attr.stroke-dasharray]="119.4" [attr.stroke-dashoffset]="119.4 * (1 - left() / s.seconds)" /></svg>
              <span>{{ paused() ? '▶' : phase() === 'cue' ? '🔊' : clockText() }}</span>
            </button>
          }
          <button type="button" class="mv-round" (click)="go(1)" [disabled]="step() >= steps().length - 1" [attr.aria-label]="t('next')">›</button>
        </div>
      </section>
    }
  `,
})
export class MovementComponent implements OnInit {
  private readonly http = inject(HttpClient);
  readonly langs = RECIPE_LANGS;
  readonly lang = signal<Lang>(storedRecipeLang());
  readonly tag = computed(() => RECIPE_LANGS.find((l) => l.id === this.lang())?.tag ?? 'en');
  readonly data = signal<MovementData | null>(null);
  readonly wall = input(false);
  speaker = '';

  readonly playing = signal<Routine | null>(null);
  /** On the wall display, only the gentle routines: the workout is for younger family, on their phones. */
  readonly routines = computed(() => shownRoutines(this.data()?.routines ?? [], this.wall()));
  readonly steps = computed(() => { const r = this.playing(); return r ? stepsOf(r) : []; });
  readonly step = signal(0);
  readonly left = signal(0);
  readonly paused = signal(false);
  readonly pose = computed(() => { const r = this.playing(); return r ? poseOf(r, this.steps()[this.step()]) : 'commencing'; });
  readonly clockText = computed(() => clock(this.left()));
  /** Read aloud, and breathing cues with it: remembered on this device. */
  readonly sound = signal(stored(SOUND_KEY, true));
  readonly breaths = signal(stored(BREATH_KEY, true));
  /** Saying a step's instructions (its timer waits), or the move being done. */
  readonly phase = signal<'cue' | 'move'>('move');
  private readonly voice = new MovementVoice(inject(HttpClient));

  constructor() {
    const timer = setInterval(() => this.tick(), 250);
    // On the wall all day: how today's tai chi time went, and a routine a speaker is leading, kept current.
    const fresh = setInterval(() => { if (this.wall() && !this.playing()) this.load(); }, 60_000);
    inject(DestroyRef).onDestroy(() => { clearInterval(timer); clearInterval(fresh); holdAwake('movement', false); this.voice.dispose(); });
    // Kept awake on a wall tablet while it's open and going.
    effect(() => holdAwake('movement', !!this.playing() && !this.paused()));
  }

  ngOnInit(): void { this.load(); }

  load(): void {
    this.http.get<MovementData>('/api/family/movement').subscribe({
      next: (d) => { this.data.set(d); if (!this.speaker || !d.speakers.includes(this.speaker)) this.speaker = d.speakers[0] ?? ''; },
      error: () => this.data.set(null),
    });
  }

  t(word: UiWord, values: Record<string, string | number> = {}): string { return ui(word, this.lang(), values); }
  routineName(id: string): string { return this.data()?.routines.find((r) => r.id === id)?.name[this.lang()] ?? ''; }

  setLang(l: Lang): void {
    this.lang.set(l);
    try { localStorage.setItem(RECIPE_LANG_KEY, l); } catch { /* private browsing */ }
  }

  open(r: Routine): void {
    // On the tap itself, so a phone lets the player speak.
    if (this.sound()) this.voice.unlock();
    this.playing.set(r); this.paused.set(false); this.goTo(0);
  }
  close(): void { this.voice.stop(); this.playing.set(null); }
  restart(): void { this.paused.set(false); this.goTo(0); }
  go(d: number): void { this.goTo(Math.min(this.steps().length - 1, Math.max(0, this.step() + d))); }

  togglePause(): void {
    const p = !this.paused();
    this.paused.set(p);
    if (p) this.voice.pause(); else this.voice.resume();
  }

  toggleSound(): void {
    const on = !this.sound();
    this.sound.set(on);
    keep(SOUND_KEY, on);
    if (on) { this.voice.unlock(); this.goTo(this.step()); } else { this.voice.stop(); this.phase.set('move'); }
  }

  toggleBreaths(): void { const on = !this.breaths(); this.breaths.set(on); keep(BREATH_KEY, on); }

  /** The figure starts towards a key pose: its breath, said softly, in the first two loops of a move. */
  breathe(h: { key: number; loop: number }): void {
    const r = this.playing(), s = this.steps()[this.step()];
    if (!r || !s?.move || !this.sound() || !this.breaths() || this.paused() || this.phase() !== 'move' || h.loop > 1 || this.voice.busy) return;
    const b = BREATHS[s.move.pose]?.[h.key];
    if (b) void this.voice.say(r.id, b, this.lang(), this.t(b === 'in' ? 'breatheIn' : 'breatheOut'));
  }

  private goTo(i: number): void {
    const r = this.playing(), s = this.steps()[i];
    this.step.set(i);
    this.left.set(s?.seconds ?? 0);
    this.voice.stop();
    if (!r || !s || !this.sound()) { this.phase.set('move'); return; }
    // The instructions first, then the move's timer.
    this.phase.set('cue');
    const lang = this.lang();
    const words = s.move ? `${s.move.name[lang]}。${s.text[lang]}` : s.text[lang];
    void this.voice.say(r.id, stepId(s), lang, words, () => { if (this.step() === i) this.phase.set('move'); });
    const next = this.steps()[i + 1];
    if (next) this.voice.prefetch(r.id, stepId(next), lang);
    if (s.move) { this.voice.prefetch(r.id, 'in', lang); this.voice.prefetch(r.id, 'out', lang); }
  }

  private tick(): void {
    if (!this.playing() || this.paused() || this.phase() !== 'move') return;
    const s = this.steps()[this.step()];
    if (!s || !s.seconds) return;
    const left = this.left() - 0.25;
    if (left > 0) { this.left.set(left); return; }
    this.go(1);
  }

  startSpeaker(r: Routine): void {
    if (!this.speaker) return;
    this.http.post('/api/family/movement/start', { routine: r.id, lang: this.lang(), speaker: this.speaker }).subscribe({
      next: () => this.load(),
    });
  }

  stopSpeaker(): void {
    this.http.post('/api/family/movement/stop', {}).subscribe({ next: () => this.load() });
  }
}

const SOUND_KEY = 'hh.movement.sound';
const BREATH_KEY = 'hh.movement.breaths';
function stored(key: string, fallback: boolean): boolean {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v === 'on'; } catch { return fallback; }
}
function keep(key: string, on: boolean): void {
  try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* private browsing */ }
}
/** A step's name for its sound: 'start', 'rest', 'end', or its move's id. */
const stepId = (s: Step): string => (s.move ? s.move.id : s.kind);
