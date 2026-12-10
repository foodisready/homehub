import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { soundPieces, unitsOf, type Line, type Piece, type Unit } from './lyrics-timing';
import { speakLangOf, speakOnPhone } from './lyrics-speak';
import { SoundGuideComponent } from './sound-guide.component';
import { pinchedZoom } from '../../core/content-zoom';

/** How often to ask again where in the song it is (and whether the song changed). */
const RESYNC_MS = 15_000;
/** How long the line card takes to slide away, before it's gone. */
const SHEET_CLOSE_MS = 420;
/** Dragged down this far, the card closes. */
const DRAG_CLOSE_PX = 90;

type SoundKind = 'jyutping' | 'pinyin';
type Lang = 'en' | 'yue' | 'zh' | 'vi';

interface Sounds { kind: SoundKind; synced: (string | null)[][] | null; plain: (string | null)[][] | null }

interface LyricsNow {
  song: { title: string; artist: string | null; where: string; durationS?: number | null; positionMs: number | null; playing: boolean };
  lyrics: { title: string; artist: string; synced: Line[] | null; plain: string | null; instrumental: boolean; source: string } | null;
  script: 'traditional' | 'original';
  convertible: boolean;
  sounds: Sounds | null;
  soundsOffered: boolean;
  explain: boolean;
  /** A line can be played again on this person's own phone (their Spotify is playing there). */
  replay: boolean;
  languages: string[];
  at: number;
  now: number;
}

interface Explanation { translation: string; words: { text: string; sound: string | null; meaning: string }[]; note: string | null }

interface Sheet { i: number; lang: Lang; loading: boolean; error: string; result: Explanation | null }

/** A line as shown: its karaoke units, each in pieces with their sounds, and the whole line in pieces. */
interface Row { units: Unit[]; pieces: Piece[][]; whole: Piece[] }

/** The languages a line can be explained in, in HomeHub's order, named as each says itself. */
const LANG_ORDER: Lang[] = ['en', 'yue', 'zh', 'vi'];
const LANG_NAME: Record<Lang, string> = { en: 'English', yue: '粵語', zh: '普通话', vi: 'Tiếng Việt' };
const LANG_TAG: Record<Lang, string> = { en: 'en', yue: 'zh-Hant-HK', zh: 'zh-Hans', vi: 'vi' };

const SOUNDS_KEY = 'hh.lyrics.sounds';
const EXPLAIN_LANG_KEY = 'hh.lyrics.explainLang';
const ZOOM_KEY = 'hh.lyrics.zoom';
const HAN = /\p{Script=Han}/u;

const stored = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, v: string): void => { try { localStorage.setItem(key, v); } catch { /* this visit only */ } };

/**
 * The lyrics of what's playing on a Sonos group (`deviceId`) or on this person's Spotify (`spotify`), from
 * LRCLIB through HomeHub (backend lyrics/). Timed lyrics follow the song karaoke style: each character or word
 * fills as it's sung, from the lyrics' own word timing or an estimate, with the line kept in view. Chinese
 * lyrics can show how each character is said over it (粵拼 or 拼音), to sing along. With Claude, tapping a line
 * slides up a card with what it means, in the person's language. Drawn each frame outside Angular, so only a
 * new line updates the page. HomeHub never guesses words it can't find.
 */
@Component({
  selector: 'app-lyrics',
  // A pinch on the lyrics sizes them, not the page (core/content-zoom.ts).
  host: { 'data-own-pinch': '' },
  standalone: true,
  imports: [NgTemplateOutlet, SoundGuideComponent],
  styles: [`
    :host { display: block; --unsung: color-mix(in srgb, var(--text-muted) 70%, transparent); --lit: #1ed760; }
    .zl { position: absolute; top: 0.5rem; left: 50%; transform: translateX(-50%); z-index: 2; background: rgba(15,23,42,.86); color: #fff; border-radius: 999px; padding: 0.2rem 0.7rem; font-size: 0.8rem; pointer-events: none; }
    .box { position: relative; margin-top: 0.6rem; border: 1px solid var(--border); border-radius: 14px; padding: 0.8rem 1rem 0.7rem; background: var(--bg); }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.6rem; }
    .who { flex: 1 1 8rem; min-width: 0; }
    .who b { display: block; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who span { display: block; font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tools { flex: 0 1 auto; min-width: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.35rem; }
    .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
    .seg button { background: transparent; border: none; color: var(--text-muted); font-size: 0.75rem; padding: 0.2rem 0.6rem; cursor: pointer; }
    .info { border: 1px solid var(--border); border-radius: 999px; background: transparent; color: var(--text-muted); font-size: 0.8rem; width: 1.6rem; height: 1.6rem; padding: 0; cursor: pointer; }
    .seg button.on { background: var(--surface, rgba(255,255,255,0.08)); color: var(--text); }
    .lines { position: relative; font-size: calc(var(--lz, 1) * 1rem); max-height: 24rem; overflow-y: auto; margin-top: 0.6rem; padding: 0 0.2rem; scrollbar-width: thin;
      -webkit-mask-image: linear-gradient(transparent 0, #000 1.5rem, #000 calc(100% - 2rem), transparent 100%);
              mask-image: linear-gradient(transparent 0, #000 1.5rem, #000 calc(100% - 2rem), transparent 100%); }
    .lines.with-sounds { max-height: 28rem; }
    .pad { height: 1.6rem; }
    .line { margin: 0; padding: 0.22rem 0.3rem; border-radius: 8px; font-size: 1em; line-height: 1.55; color: var(--unsung); transition: color 0.25s, transform 0.25s, background-color 0.2s; transform-origin: left center; }
    .line.past { color: color-mix(in srgb, var(--text) 55%, transparent); }
    .line.now { font-size: 1.12em; font-weight: 650; color: var(--unsung); transform: translateX(0.15rem); }
    .line.gap { min-height: 0.9rem; }
    .line.tap { cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .line.tap:hover { background: color-mix(in srgb, var(--text) 6%, transparent); }
    .line.tap:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .line.picked { background: color-mix(in srgb, var(--lit) 14%, transparent); }
    .plain-lines .line { color: var(--text); }
    .u { --p: 0%; background: linear-gradient(90deg, var(--lit) 0%, var(--lit) var(--p), var(--unsung) calc(var(--p) + 6%), var(--unsung) 100%);
      -webkit-background-clip: text; background-clip: text; color: transparent; }
    /* With sounds: each character over its sound, in a column; the fill runs through both. */
    .with-sounds .line { line-height: 1.25; padding-top: 0.3rem; padding-bottom: 0.3rem; }
    .ch { display: inline-flex; flex-direction: column; align-items: center; vertical-align: bottom; }
    .ch .s { font-size: 0.52em; line-height: 1.25; min-height: 1.25em; font-weight: 500; white-space: nowrap; padding: 0 0.1em; color: var(--text-muted); letter-spacing: 0.01em; }
    .ch .b { white-space: pre; }
    .line.past .ch .s { color: color-mix(in srgb, var(--text-muted) 75%, transparent); }
    .with-sounds .u { background: none; color: inherit; }
    .with-sounds .u .s, .with-sounds .u .b {
      background: linear-gradient(90deg, var(--lit) 0%, var(--lit) var(--p), var(--unsung) calc(var(--p) + 6%), var(--unsung) 100%);
      -webkit-background-clip: text; background-clip: text; color: transparent; }
    .note { font-size: 0.82rem; color: var(--text-muted); margin: 0.6rem 0 0; }
    .note.loading { display: flex; align-items: center; gap: 0.5rem; padding: 0.6rem 0; }
    .err { font-size: 0.82rem; color: var(--red); margin: 0.6rem 0 0; }
    .foot { font-size: 0.7rem; color: var(--text-muted); margin: 0.55rem 0 0; }

    /* ── The line card: slides up from the bottom ── */
    .sheet-root { position: fixed; inset: 0; z-index: 1100; visibility: hidden; pointer-events: none; --lit: #1ed760; --unsung: color-mix(in srgb, var(--text-muted) 70%, transparent); }
    .sheet-root.shown { visibility: visible; }
    .sheet-root.open { pointer-events: auto; }
    .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.42); opacity: 0; transition: opacity 0.32s ease;
      -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); }
    .open .scrim { opacity: 1; }
    .sheet { position: absolute; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 40rem; max-height: min(82vh, 40rem); overflow-y: auto; overscroll-behavior: contain;
      background: var(--surface); color: var(--text); border: 1px solid var(--border); border-bottom: none; border-radius: 22px 22px 0 0;
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.28); padding: 0 1.15rem calc(1rem + env(safe-area-inset-bottom));
      transform: translateY(105%); transition: transform 0.46s cubic-bezier(0.22, 1, 0.36, 1); will-change: transform; outline: none; }
    .open .sheet { transform: translateY(0); }
    .sheet.dragging { transition: none; }
    .grab { display: flex; justify-content: center; padding: 0.6rem 0 0.5rem; cursor: grab; touch-action: none; position: sticky; top: 0; background: var(--surface); z-index: 1; }
    .grab span { width: 2.6rem; height: 0.3rem; border-radius: 999px; background: color-mix(in srgb, var(--text-muted) 55%, transparent); }
    .sh-head { display: flex; align-items: center; gap: 0.5rem; }
    .nav { flex: none; width: 2rem; height: 2rem; border-radius: 50%; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 1.1rem; line-height: 1; cursor: pointer; }
    .nav:disabled { opacity: 0.3; cursor: default; }
    .sh-line { flex: 1; margin: 0; text-align: center; font-size: 1.3rem; font-weight: 650; line-height: 1.35; }
    .sh-line .ch .s { font-size: 0.52em; color: var(--lit); }
    .sh-song { margin: 0.35rem 0 0; text-align: center; font-size: 0.75rem; color: var(--text-muted); }
    .say { display: flex; justify-content: center; flex-wrap: wrap; gap: 0.4rem; margin: 0.65rem 0 0; }
    .say button { border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 999px; padding: 0.3rem 0.8rem; font-size: 0.8rem; cursor: pointer; }
    .say button.on { border-color: var(--lit); color: var(--lit); }
    .say button:disabled { opacity: 0.5; cursor: default; }
    .say-note { margin: 0.45rem 0 0; text-align: center; font-size: 0.78rem; color: var(--text-muted); }
    .words .wt { all: unset; cursor: pointer; font-size: 1.05rem; font-weight: 700; border-bottom: 1px dotted var(--text-muted); }
    .words .wt.on { color: var(--lit); }
    .langs { display: flex; justify-content: center; flex-wrap: wrap; gap: 0.35rem; margin: 0.8rem 0 0.2rem; }
    .langs button { border: 1px solid var(--border); background: transparent; color: var(--text-muted); border-radius: 999px; padding: 0.25rem 0.75rem; font-size: 0.8rem; cursor: pointer; transition: background-color 0.2s, color 0.2s, border-color 0.2s; }
    .langs button.on { background: var(--text); color: var(--bg); border-color: var(--text); }
    .sh-body { min-height: 7.5rem; padding: 0.8rem 0 0.2rem; }
    .tr { font-size: 1.12rem; line-height: 1.5; margin: 0 0 0.8rem; }
    .words { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 0.45rem; }
    .words li { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; column-gap: 0.9rem; align-items: baseline; padding: 0.5rem 0.7rem; border-radius: 12px; background: color-mix(in srgb, var(--text) 5%, transparent); }
    .words b { font-size: 1.05rem; }
    .words .ws { grid-column: 1; font-size: 0.72rem; color: var(--lit); }
    .words .wm { grid-column: 2; grid-row: 1 / span 2; font-size: 0.9rem; color: var(--text); }
    .aside { margin: 0.8rem 0 0; font-size: 0.86rem; line-height: 1.45; color: var(--text-muted); border-left: 3px solid var(--lit); padding: 0.1rem 0 0.1rem 0.6rem; }
    .rise { animation: rise 0.42s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(90ms + var(--i, 0) * 70ms); }
    @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
    .skel { height: 0.85rem; border-radius: 6px; margin: 0.55rem 0; background: linear-gradient(90deg, color-mix(in srgb, var(--text) 7%, transparent) 25%, color-mix(in srgb, var(--text) 15%, transparent) 50%, color-mix(in srgb, var(--text) 7%, transparent) 75%);
      background-size: 200% 100%; animation: shimmer 1.2s linear infinite; }
    @keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
    .sh-err { color: var(--red); font-size: 0.88rem; margin: 0.3rem 0 0.6rem; }
    .retry { border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 999px; padding: 0.3rem 0.9rem; cursor: pointer; }
    .sh-foot { margin: 0.6rem 0 0; text-align: center; font-size: 0.68rem; color: var(--text-muted); }
    @media (prefers-reduced-motion: reduce) {
      .line { transition: none; }
      .sheet, .scrim { transition-duration: 0.01s; }
      .rise, .skel { animation: none; }
    }
  `],
  template: `
    <ng-template #pieces let-ps let-sounds="sounds">
      @if (sounds) {
        @for (p of ps; track $index) { <span class="ch"><span class="s">{{ p.sound ?? '' }}</span><span class="b">{{ p.text }}</span></span> }
      } @else {
        @for (p of ps; track $index) {<ng-container>{{ p.text }}</ng-container>}
      }
    </ng-template>

    <div class="box" aria-live="off">
      @if (zoomLabel()) { <div class="zl" aria-hidden="true">{{ zoomLabel() }}%</div> }
      @if (switching()) {
        <!-- The song changed: the last song's lyrics go at once, and this shows until the new ones come. -->
        <p class="note loading" role="status"><span class="hh-spin" aria-hidden="true"></span>{{ song() ? 'Getting the lyrics for “' + song() + '”…' : 'Getting the next song’s lyrics…' }}</p>
      } @else if (data(); as d) {
        <div class="head">
          <div class="who">
            <b>{{ d.lyrics?.title ?? d.song.title }}</b>
            @if (d.lyrics?.artist ?? d.song.artist; as a) { <span>{{ a }}</span> }
          </div>
          <div class="tools">
            @if (d.soundsOffered) {
              <div class="seg" role="group" aria-label="How each character is said">
                <button type="button" [class.on]="d.sounds?.kind === 'jyutping'" (click)="setSounds('jyutping')" lang="zh-Hant-HK" title="Cantonese (Jyutping)">粵拼</button>
                <button type="button" [class.on]="d.sounds?.kind === 'pinyin'" (click)="setSounds('pinyin')" lang="zh" title="Mandarin (pinyin)">拼音</button>
                <button type="button" [class.on]="!d.sounds" (click)="setSounds('off')">Off</button>
              </div>
              <button type="button" class="info" (click)="openGuide()" aria-label="How the sounds and tones work" title="How the sounds and tones work">ⓘ</button>
            }
            @if (d.convertible) {
              <div class="seg" role="group" aria-label="Characters">
                <button type="button" [class.on]="d.script === 'traditional'" (click)="setScript('traditional')" lang="zh-Hant">繁</button>
                <button type="button" [class.on]="d.script === 'original'" (click)="setScript('original')" lang="zh">原文</button>
              </div>
            }
          </div>
        </div>
        @if (!d.lyrics) {
          <p class="note">No lyrics found for this song. HomeHub never guesses them.</p>
        } @else if (d.lyrics?.synced; as lines) {
          <div class="lines" [class.with-sounds]="!!d.sounds" [style.--lz]="lyricsZoom()" #box>
            <div class="pad"></div>
            @for (l of lines; track $index; let i = $index) {
              <p class="line" [class.now]="i === current()" [class.past]="i < current()" [class.gap]="!l.text" [class.tap]="d.explain && !!l.text"
                [class.picked]="sheet()?.i === i" [attr.data-i]="i" [attr.role]="d.explain && l.text ? 'button' : null"
                [attr.tabindex]="d.explain && l.text ? 0 : null" (click)="openLine(i)" (keydown.enter)="openLine(i)">
                @if (i === current()) {
                  @for (u of rows()[i].units; track $index; let k = $index) {
                    <span class="u"><ng-container *ngTemplateOutlet="pieces; context: { $implicit: rows()[i].pieces[k], sounds: !!d.sounds }" /></span>
                  }
                } @else {
                  <ng-container *ngTemplateOutlet="pieces; context: { $implicit: rows()[i].whole, sounds: !!d.sounds }" />
                }
              </p>
            }
            <div class="pad"></div>
          </div>
        } @else if (d.lyrics.plain) {
          <div class="lines plain-lines" [class.with-sounds]="!!d.sounds" [style.--lz]="lyricsZoom()">
            @for (row of plainRows(); track $index; let i = $index) {
              <p class="line" [class.gap]="!row.text" [class.tap]="d.explain && !!row.text" [class.picked]="sheet()?.i === i"
                [attr.role]="d.explain && row.text ? 'button' : null" [attr.tabindex]="d.explain && row.text ? 0 : null"
                (click)="openLine(i)" (keydown.enter)="openLine(i)">
                <ng-container *ngTemplateOutlet="pieces; context: { $implicit: row.pieces, sounds: !!d.sounds }" />
              </p>
            }
          </div>
        } @else {
          <p class="note">This one is instrumental: no words.</p>
        }
        @if (d.lyrics) {
          <p class="foot">Lyrics from {{ d.lyrics.source }}@if (d.lyrics.synced) { · {{ wordTimed() ? 'timed word by word' : 'word timing estimated' }}}@if (d.sounds) { · sounds worked out by HomeHub, mostly right}@if (d.explain && !d.lyrics.instrumental) { · tap a line for its meaning}</p>
        }
      } @else if (error()) {
        <p class="err">{{ error() }}</p>
      } @else {
        <p class="note loading" role="status"><span class="hh-spin" aria-hidden="true"></span>Looking for the lyrics…</p>
      }
    </div>

    <app-sound-guide #guide />

    <div class="sheet-root" #sheetRoot [class.shown]="!!sheet()" [class.open]="sheetOpen()">
      <div class="scrim" (click)="closeSheet()"></div>
      <section class="sheet" #sheetEl role="dialog" aria-modal="true" aria-label="What this line means" tabindex="-1"
        [class.dragging]="dragging()" [style.transform]="dragY() > 0 ? 'translateY(' + dragY() + 'px)' : null" (keydown.escape)="closeSheet()">
        <div class="grab" (pointerdown)="dragStart($event)" (dblclick)="closeSheet()"><span></span></div>
        @if (sheet(); as s) {
          <div class="sh-head rise" style="--i: -1">
            <button type="button" class="nav" (click)="step(-1)" [disabled]="nextLine(s.i, -1) < 0" aria-label="The line before">‹</button>
            <p class="sh-line" [class.with-sounds]="!!data()?.sounds">
              <ng-container *ngTemplateOutlet="pieces; context: { $implicit: linePieces(s.i), sounds: !!data()?.sounds }" />
            </p>
            <button type="button" class="nav" (click)="step(1)" [disabled]="nextLine(s.i, 1) < 0" aria-label="The line after">›</button>
          </div>
          <p class="sh-song rise" style="--i: -0.5">{{ data()?.lyrics?.title }}@if (data()?.lyrics?.artist; as a) { · {{ a }}}</p>
          @if (canSpeak || canReplay()) {
            <div class="say rise" style="--i: -0.25" role="group" aria-label="Hear this line">
              @if (canSpeak) {
                <button type="button" [class.on]="speaking() === 'line:1'" (click)="sayLine(s.i, 1)">{{ speaking() === 'line:1' ? '◼ Stop' : '🔊 Say it' }}</button>
                <button type="button" [class.on]="speaking() === 'line:slow'" (click)="sayLine(s.i, 0)">{{ speaking() === 'line:slow' ? '◼ Stop' : '🐢 Say it slowly' }}</button>
              }
              @if (canReplay()) {
                <button type="button" (click)="replay(s.i)" [disabled]="replaying()" [title]="'On ' + data()?.song?.where">▶ Sing it again</button>
              }
            </div>
          }
          @if (sayNote()) { <p class="say-note">{{ sayNote() }}</p> }
          <div class="langs rise" style="--i: 0" role="group" aria-label="Explain in">
            @for (l of langs(); track l) {
              <button type="button" [class.on]="s.lang === l" (click)="setLang(l)" [attr.lang]="langTag[l]">{{ langName[l] }}</button>
            }
          </div>
          <div class="sh-body" [attr.aria-busy]="s.loading" aria-live="polite">
            @if (s.loading) {
              <div class="skel" style="width: 92%"></div><div class="skel" style="width: 74%"></div>
              <div class="skel" style="width: 58%; margin-top: 1.1rem"></div><div class="skel" style="width: 66%"></div>
            } @else if (s.error) {
              <p class="sh-err rise">{{ s.error }}</p>
              <button type="button" class="retry rise" style="--i: 1" (click)="explain()">Try again</button>
            } @else if (s.result; as r) {
              <p class="tr rise" [attr.lang]="langTag[s.lang]">{{ r.translation }}</p>
              @if (r.words.length) {
                <ul class="words">
                  @for (w of r.words; track $index; let k = $index) {
                    <li class="rise" [style.--i]="k + 1">
                      @if (canSpeak) {
                        <button type="button" class="wt" [class.on]="speaking() === 'word:' + k" (click)="sayWord(s.i, w.text, k)" [attr.aria-label]="'Say ' + w.text">{{ w.text }}</button>
                      } @else { <b>{{ w.text }}</b> }
                      @if (w.sound) { <span class="ws">{{ w.sound }}</span> }
                      <span class="wm" [attr.lang]="langTag[s.lang]">{{ w.meaning }}</span>
                    </li>
                  }
                </ul>
              }
              @if (r.note) { <p class="aside rise" [style.--i]="r.words.length + 1" [attr.lang]="langTag[s.lang]">{{ r.note }}</p> }
            }
          </div>
          <p class="sh-foot">Explained by Claude, which can make mistakes.</p>
        }
      </section>
    </div>
  `,
})
export class LyricsComponent implements OnInit, AfterViewInit, OnDestroy {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly deviceId = input<number | null>(null);
  readonly spotify = input(false);
  /** Whether the card it's on shows it playing: paused or played there, the lyrics stop or go at once, not at the next resync. */
  readonly playing = input<boolean | null>(null);
  /** The song the card shows now: when it moves on, the last song's lyrics go at once (not at the next resync). */
  readonly song = input<string | null>(null);
  /** The song changed and its lyrics are on their way: nothing of the last song shows meanwhile. */
  readonly switching = signal(false);
  /** Asked for the next song once, at the end of this one. */
  private endAsked = false;
  private switchTries = 0;
  private retry?: ReturnType<typeof setTimeout>;

  readonly data = signal<LyricsNow | null>(null);
  readonly error = signal('');
  readonly current = signal(-1);
  readonly sheet = signal<Sheet | null>(null);
  readonly sheetOpen = signal(false);
  readonly dragY = signal(0);
  readonly dragging = signal(false);
  /** What this phone is saying now ('line:1', 'line:slow', 'word:<k>'), or null. */
  readonly speaking = signal<string | null>(null);
  /** How big the lyrics are (1 to 2), pinched on them; each device keeps its own. */
  readonly lyricsZoom = signal(Math.min(2, Math.max(1, Number(stored(ZOOM_KEY)) || 1)));
  /** Shown while they're pinched, and a moment after. */
  readonly zoomLabel = signal<number | null>(null);
  readonly sayNote = signal('');
  readonly replaying = signal(false);
  /** This phone or browser can speak (the voice is its own: nothing plays in the house). */
  readonly canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  readonly langName = LANG_NAME;
  readonly langTag = LANG_TAG;
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly guide = viewChild.required<SoundGuideComponent>('guide');
  private readonly sheetRoot = viewChild.required<ElementRef<HTMLElement>>('sheetRoot');
  private readonly sheetEl = viewChild.required<ElementRef<HTMLElement>>('sheetEl');
  private script?: 'traditional' | 'original';
  private sounds: SoundKind | 'off' | undefined = (['jyutping', 'pinyin', 'off'] as const).find((k) => k === stored(SOUNDS_KEY));
  /** Where in the song it was at `base` (this device's clock), and whether it moves on. */
  private position: { ms: number; base: number; playing: boolean } | null = null;
  private frame = 0;
  private resync?: ReturnType<typeof setInterval>;
  private closing?: ReturnType<typeof setTimeout>;
  private shownLine = -1;
  /** Lines already explained: [song, line, language] → the answer. */
  private explained = new Map<string, Explanation>();

  private readonly onSong = effect(() => {
    const song = this.song();
    untracked(() => {
      const had = this.data()?.song.title;
      if (song && had && song !== had) this.nextSong();
    });
  });

  /** The song moved on: hide the last one's lyrics and ask for the new ones now. */
  private nextSong(): void {
    if (!this.switching()) { this.switching.set(true); this.switchTries = 0; this.closeSheet(); this.stopSaying(); }
    this.load();
  }

  private readonly onPlaying = effect(() => {
    const playing = this.playing();
    untracked(() => {
      const p = this.position;
      if (playing === null || !p || p.playing === playing) return;
      // Stopped where it is now; HomeHub's answer then puts it exactly where the speaker is.
      if (!playing) this.position = { ms: p.ms + performance.now() - p.base, base: performance.now(), playing: false };
      this.load();
    });
  });

  readonly rows = computed<Row[]>(() => {
    const d = this.data();
    const lines = d?.lyrics?.synced ?? [];
    return lines.map((l, i) => {
      const units = unitsOf(l, lines[i + 1]?.at ?? null);
      const sounds = d?.sounds?.synced?.[i] ?? null;
      return { units, pieces: soundPieces(units.map((u) => u.text), l.text, sounds), whole: soundPieces([l.text], l.text, sounds)[0] };
    });
  });
  readonly plainRows = computed(() => {
    const d = this.data();
    return (d?.lyrics?.synced ? [] : d?.lyrics?.plain?.split('\n') ?? []).map((text, i) => ({ text, pieces: soundPieces([text], text, d?.sounds?.plain?.[i] ?? null)[0] }));
  });
  readonly wordTimed = computed(() => !!this.data()?.lyrics?.synced?.some((l) => l.words?.length));
  /** The lines a person can tap, synced or not. */
  private readonly lineTexts = computed(() => {
    const l = this.data()?.lyrics;
    return l?.synced ? l.synced.map((x) => x.text) : l?.plain?.split('\n') ?? [];
  });
  /** Played again on the person's own phone, a timed line only. */
  readonly canReplay = computed(() => !!this.data()?.replay && !!this.data()?.lyrics?.synced);
  readonly langs = computed<Lang[]>(() => {
    const have = this.data()?.languages ?? ['en'];
    return LANG_ORDER.filter((l) => l === 'en' || have.includes(l));
  });

  ngOnInit(): void {
    this.load();
    if (this.canSpeak) window.speechSynthesis.getVoices(); // so the phone has its voices ready by the first tap
    this.resync = setInterval(() => { if (document.visibilityState === 'visible') this.load(); }, RESYNC_MS);
    this.zone.runOutsideAngular(() => { const tick = () => { this.draw(); this.frame = requestAnimationFrame(tick); }; this.frame = requestAnimationFrame(tick); });
  }

  /** The card lives at the end of the page, so nothing around the lyrics can clip or cover it. */
  ngAfterViewInit(): void {
    document.body.appendChild(this.sheetRoot().nativeElement);
    this.watchPinch();
  }

  /** Two fingers on the lyrics make them bigger or smaller; one finger still scrolls them. */
  private watchPinch(): void {
    const el = this.host.nativeElement;
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let pinch: { d0: number; z0: number } | null = null;
    let hide: ReturnType<typeof setTimeout> | undefined;
    el.addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 ? { d0: spread(e.touches), z0: this.lyricsZoom() } : null; }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return;
      const z = pinchedZoom(pinch.z0, pinch.d0, spread(e.touches), 2);
      if (z === this.lyricsZoom()) return;
      this.zone.run(() => { clearTimeout(hide); this.lyricsZoom.set(z); this.zoomLabel.set(Math.round(z * 100)); });
      // The line being sung stays in view as the lines grow.
      if (this.shownLine >= 0) requestAnimationFrame(() => this.scrollTo(this.shownLine, true));
    }, { passive: true });
    const end = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      pinch = null;
      store(ZOOM_KEY, String(this.lyricsZoom()));
      this.zone.run(() => { clearTimeout(hide); hide = setTimeout(() => this.zoomLabel.set(null), 900); });
    };
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
  }

  ngOnDestroy(): void {
    clearInterval(this.resync); clearTimeout(this.closing); clearTimeout(this.retry); cancelAnimationFrame(this.frame);
    this.endDrag();
    this.stopSaying();
    this.sheetRoot().nativeElement.remove();
  }

  setScript(s: 'traditional' | 'original'): void { if (this.data()?.script !== s) { this.script = s; this.load(); } }

  setSounds(k: SoundKind | 'off'): void {
    if ((this.data()?.sounds?.kind ?? 'off') === k) return;
    this.sounds = k;
    store(SOUNDS_KEY, k);
    this.load();
  }

  private load(): void {
    const q = new URLSearchParams();
    if (this.spotify()) q.set('spotify', '1'); else if (this.deviceId() !== null) q.set('device', String(this.deviceId()));
    if (this.script) q.set('script', this.script);
    if (this.sounds) q.set('sounds', this.sounds);
    const sent = performance.now();
    this.http.get<LyricsNow>(`/api/lyrics/now?${q}`).subscribe({
      next: (d) => {
        const got = performance.now();
        const before = this.data();
        if (this.switching() && before) {
          // Still the song that ended (HomeHub hasn't seen the change yet): ask again shortly, a few times.
          const end = before.song.durationS ? before.song.durationS * 1000 : null;
          const same = d.song.title === before.song.title && end !== null && (d.song.positionMs ?? 0) > end - 5000;
          const wanted = this.song();
          const notYet = same || (!!wanted && d.song.title !== wanted && d.song.title === before.song.title);
          if (notYet && ++this.switchTries < 8) { clearTimeout(this.retry); this.retry = setTimeout(() => this.load(), 2000); return; }
        }
        this.switching.set(false);
        this.endAsked = false;
        // HomeHub's `at` and `now` are its own clock: count from when the answer came, less half the trip back.
        const ms = d.song.positionMs;
        this.position = ms === null ? null : { ms: ms + (d.song.playing ? d.now - d.at + (got - sent) / 2 : 0), base: got, playing: d.song.playing };
        const was = this.data();
        const newSong = was?.song.title !== d.song.title;
        const changed = newSong || was?.script !== d.script || was?.sounds?.kind !== d.sounds?.kind;
        this.data.set(d);
        this.error.set('');
        if (changed) { this.shownLine = -1; this.current.set(-1); }
        if (newSong && was) this.closeSheet();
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
    // Past the end of the song: the next one has started, so its lyrics are asked for now.
    const dur = this.data()?.song.durationS;
    if (p.playing && dur && pos > dur * 1000 + 800 && !this.endAsked && !this.switching()) {
      this.endAsked = true;
      this.zone.run(() => this.nextSong());
      return;
    }
    let i = -1;
    for (let k = 0; k < lines.length && lines[k].at <= pos; k++) i = k;
    if (i !== this.current()) this.zone.run(() => this.current.set(i));
    if (i < 0) return;
    const units = this.rows()[i]?.units ?? [];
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
  private scrollTo(i: number, now = false): void {
    const box = this.box()?.nativeElement;
    const el = box?.querySelector<HTMLElement>(`.line[data-i="${i}"]`);
    if (!box || !el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 3, behavior: reduce || now ? 'auto' : 'smooth' });
  }

  /** What the sounds mean: the tones of the sounds shown, else of the household's Chinese. */
  openGuide(): void {
    const d = this.data();
    const langs = d?.languages ?? [];
    this.guide().open(d?.sounds?.kind ?? (langs.includes('zh') && !langs.includes('yue') ? 'pinyin' : 'jyutping'));
  }

  // ── The line card ──────────────────────────────────────────────

  /** A line as shown in the card, with its sounds when they're on. */
  linePieces(i: number): Piece[] {
    const d = this.data();
    const text = this.lineTexts()[i] ?? '';
    return soundPieces([text], text, (d?.lyrics?.synced ? d?.sounds?.synced?.[i] : d?.sounds?.plain?.[i]) ?? null)[0];
  }

  /** The next line with words, before (-1) or after (1); -1 when there's none. */
  nextLine(i: number, dir: 1 | -1): number {
    const lines = this.lineTexts();
    for (let k = i + dir; k >= 0 && k < lines.length; k += dir) if (lines[k].trim()) return k;
    return -1;
  }

  openLine(i: number): void {
    const d = this.data();
    if (!d?.explain || !this.lineTexts()[i]?.trim()) return;
    clearTimeout(this.closing);
    const lang = this.sheet()?.lang ?? this.defaultLang(this.lineTexts()[i]);
    const opening = !this.sheet();
    this.stopSaying();
    this.sheet.set({ i, lang, loading: true, error: '', result: null });
    this.explain();
    if (opening) {
      // Shown first, then slid up on the next frame, so the slide runs from below the screen.
      requestAnimationFrame(() => requestAnimationFrame(() => { this.sheetOpen.set(true); this.sheetEl().nativeElement.focus({ preventScroll: true }); }));
    }
  }

  step(dir: 1 | -1): void {
    const s = this.sheet();
    const k = s ? this.nextLine(s.i, dir) : -1;
    if (s && k >= 0) { this.stopSaying(); this.sheet.set({ ...s, i: k, loading: true, error: '', result: null }); this.explain(); }
  }

  setLang(lang: Lang): void {
    const s = this.sheet();
    if (!s || s.lang === lang) return;
    store(EXPLAIN_LANG_KEY, lang);
    this.sheet.set({ ...s, lang, loading: true, error: '', result: null });
    this.explain();
  }

  closeSheet(): void {
    if (!this.sheet()) return;
    this.sheetOpen.set(false);
    this.stopSaying();
    this.dragY.set(0);
    clearTimeout(this.closing);
    this.closing = setTimeout(() => { if (!this.sheetOpen()) this.sheet.set(null); }, SHEET_CLOSE_MS);
  }

  /** Explained in the person's language before; else English for a Chinese song, the household's own language for others. */
  private defaultLang(line: string): Lang {
    const kept = stored(EXPLAIN_LANG_KEY) as Lang | null;
    const langs = this.langs();
    if (kept && langs.includes(kept)) return kept;
    return HAN.test(line) ? 'en' : langs.find((l) => l !== 'en') ?? 'en';
  }

  explain(): void {
    const s = this.sheet();
    const d = this.data();
    if (!s || !d?.lyrics) return;
    const lines = this.lineTexts();
    const line = lines[s.i];
    const key = JSON.stringify([d.lyrics.title, d.lyrics.artist, line, s.lang, d.sounds?.kind ?? null]);
    const had = this.explained.get(key);
    if (had) { this.sheet.set({ ...s, loading: false, error: '', result: had }); return; }
    if (!s.loading) this.sheet.set({ ...s, loading: true, error: '', result: null });
    // Which line of what's playing where: HomeHub takes the words from the song's own lyrics.
    this.http.post<Explanation>('/api/lyrics/explain', {
      ...(this.spotify() ? { spotify: true } : this.deviceId() !== null ? { device: this.deviceId() } : {}),
      script: d.script, title: d.lyrics.title, index: s.i, lang: s.lang, sounds: d.sounds?.kind ?? null,
    }).subscribe({
      next: (r) => {
        this.explained.set(key, r);
        const now = this.sheet();
        // Only if the card still shows that line, in that language.
        if (now && now.i === s.i && now.lang === s.lang) this.sheet.set({ ...now, loading: false, error: '', result: r });
      },
      error: (e: HttpErrorResponse) => {
        const now = this.sheet();
        if (now && now.i === s.i && now.lang === s.lang) this.sheet.set({ ...now, loading: false, error: e.error?.error ?? 'Couldn’t explain that line. Try again.', result: null });
      },
    });
  }

  // ── Hearing the line, on this device only ──────────────────────

  /** How line i is said: as the sounds shown over it, else as the household speaks. */
  private speakLang(i: number) {
    const d = this.data();
    return speakLangOf(this.lineTexts()[i] ?? '', d?.sounds?.kind ?? null, d?.languages ?? []);
  }

  /** Line i in this phone's own voice; `rate` 0 says it slowly. Tapped again, it stops. */
  sayLine(i: number, rate: 0 | 1): void {
    this.say(this.lineTexts()[i] ?? '', this.speakLang(i), rate ? 0.95 : 0.6, rate ? 'line:1' : 'line:slow');
  }

  sayWord(i: number, word: string, k: number): void { this.say(word, this.speakLang(i), 0.8, `word:${k}`); }

  /** Said at once, inside the tap (lyrics-speak.ts speakOnPhone); tapped again, it stops. */
  private say(text: string, lang: ReturnType<typeof speakLangOf>, rate: number, key: string): void {
    if (!this.canSpeak || !text.trim()) return;
    const again = this.speaking() === key;
    this.stopSaying();
    if (again) return;
    this.speaking.set(key);
    speakOnPhone(text, lang, rate,
      () => this.zone.run(() => { if (this.speaking() === key) this.speaking.set(null); }),
      (why) => this.zone.run(() => this.sayNote.set(why)));
  }

  private stopSaying(): void {
    if (this.speaking() && this.canSpeak) window.speechSynthesis.cancel();
    this.speaking.set(null);
    this.sayNote.set('');
  }

  /** The song itself, back to line i, on the person's own phone (HomeHub checks it's a phone, never a speaker). */
  replay(i: number): void {
    const d = this.data();
    const s = this.sheet();
    if (!d?.lyrics || !s || this.replaying()) return;
    this.stopSaying();
    this.replaying.set(true);
    this.http.post<{ positionMs: number }>('/api/lyrics/replay', { title: d.lyrics.title, index: i, script: d.script, lang: s.lang }).subscribe({
      next: (r) => {
        this.replaying.set(false);
        // Follow on from there at once; the next look agrees where it is.
        this.position = { ms: r.positionMs, base: performance.now(), playing: true };
        setTimeout(() => this.load(), 1500);
      },
      error: (e: HttpErrorResponse) => { this.replaying.set(false); this.sayNote.set(e.error?.error ?? 'Couldn’t play that line again. Try again.'); },
    });
  }

  // Dragging the card down by its handle closes it; a short drag springs back.
  private dragFrom = 0;
  private readonly onMove = (e: PointerEvent) => this.dragY.set(Math.max(0, e.clientY - this.dragFrom));
  private readonly onUp = () => {
    const far = this.dragY() > DRAG_CLOSE_PX;
    this.endDrag();
    if (far) this.closeSheet(); else this.dragY.set(0);
  };

  dragStart(e: PointerEvent): void {
    this.dragFrom = e.clientY;
    this.dragging.set(true);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  private endDrag(): void {
    this.dragging.set(false);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
  }
}
