import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import Hls from 'hls.js';
import { AuthService } from '../../core/auth/auth.service';
import { TalkButtonComponent, go2rtcTalk } from './talk-button.component';

const MAX_ZOOM = 5;
const DOUBLE_TAP_MS = 300;
/** While an arrow is held, how often HomeHub hears that it still is. Its safety stop waits 1.5 s. */
const TURN_REPEAT_MS = 500;
/** How long the picture must stop before live view says it's reconnecting. */
const STALL_MS = 2_000;
/** How long to try before saying the camera isn't coming through. */
const CONNECT_MS = 20_000;
/** A tap turns the camera this long: a small nudge. */
const MIN_TURN_MS = 250;

type Turn = 'left' | 'right' | 'up' | 'down';
const ARROW_KEYS: Record<string, Turn> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/**
 * Live video from one camera, in a full-screen dialog. The stream is HLS,
 * relayed by HomeHub from the camera bridge, so it works over HomeHub's own
 * address and sign-in.
 *
 * Zoom is digital, as in the Wyze app: pinch or double-tap on a phone,
 * scroll, double-click or + and − on a computer, and drag to look around
 * while zoomed. The browser's own video controls are replaced by HomeHub's,
 * since they would be magnified along with the picture.
 *
 * Pan cameras also get arrows to turn the camera itself: hold one (or an
 * arrow key) to keep turning, let go to stop; a tap is a small nudge.
 *
 * Hold to talk sends this device's microphone to the camera's speaker, on a
 * connection of its own (see talk-button.component.ts).
 */
type Orientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };
/** Sideways while full screen; quietly nothing where the browser doesn't allow it (iPhone, most computers). */
export function lockLandscape(): void { (screen.orientation as Orientation | undefined)?.lock?.('landscape').catch(() => undefined); }
export function unlockOrientation(): void { try { screen.orientation?.unlock(); } catch { /* not locked */ } }

@Component({
  selector: 'app-live-view',
  standalone: true,
  imports: [NgTemplateOutlet, TalkButtonComponent],
  styles: [`
    .backdrop {
      position: fixed; inset: 0; z-index: 60; background: rgba(0, 0, 0, 0.88);
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: max(1rem, env(safe-area-inset-top, 0px)) 1rem max(1rem, env(safe-area-inset-bottom, 0px));
    }
    /* Wide enough to fill the screen, but never taller than it: a phone turned sideways is short. */
    .frame { width: min(100%, 1100px, calc((100dvh - 6rem) * 16 / 9)); }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 0.6rem; color: #fff; }
    .title { font-weight: 700; }
    .live { font-size: 0.72rem; font-weight: 700; color: #fff; background: var(--red); border-radius: 4px; padding: 0.05rem 0.4rem; margin-left: 0.5rem; }
    .close { background: rgba(255, 255, 255, 0.12); color: #fff; padding: 0.4rem 0.9rem; }
    .video-wrap {
      position: relative; background: #000; border-radius: 10px; overflow: hidden; aspect-ratio: 16 / 9;
      touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .video-wrap.zoomed { cursor: grab; }
    .video-wrap.dragging { cursor: grabbing; }
    .video-wrap:fullscreen { aspect-ratio: auto; width: 100vw; height: 100vh; border-radius: 0; }
    .stage { width: 100%; height: 100%; transform-origin: 0 0; will-change: transform; }
    video { width: 100%; height: 100%; display: block; background: #000; object-fit: contain; pointer-events: none; }
    .status {
      position: absolute; inset: 0; display: flex; flex-direction: column; gap: 0.6rem; align-items: center; justify-content: center;
      color: #cbd5e1; font-size: 0.9rem; text-align: center; padding: 1rem; pointer-events: none;
    }
    .status button { pointer-events: auto; }
    .controls {
      position: absolute; right: 0.5rem; bottom: 0.5rem; display: flex; gap: 0.35rem; align-items: center;
    }
    .controls button {
      min-width: 2.25rem; height: 2.25rem; padding: 0 0.6rem; border-radius: 999px; font-size: 0.95rem; font-weight: 700;
      background: rgba(15, 23, 42, 0.72); color: #fff; border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .controls button:disabled { opacity: 0.4; }
    .pad {
      position: absolute; left: 0.5rem; bottom: 0.5rem; display: grid; gap: 0.2rem;
      grid-template-columns: repeat(3, 2.5rem); grid-template-rows: repeat(3, 2.5rem);
      grid-template-areas: ". up ." "left . right" ". down .";
    }
    .pad button {
      width: 2.5rem; height: 2.5rem; padding: 0; border-radius: 999px; font-size: 1rem; line-height: 1;
      background: rgba(15, 23, 42, 0.72); color: #fff; border: 1px solid rgba(255, 255, 255, 0.25);
      touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    }
    .pad button.on { background: var(--accent, #3b82f6); border-color: transparent; }
    /* A phone held upright: the arrows go under the picture, where there's room, and are bigger. */
    .pad.below { display: none; position: static; margin: 0.9rem auto 0; width: max-content;
      grid-template-columns: repeat(3, 3.25rem); grid-template-rows: repeat(3, 3.25rem); gap: 0.35rem; }
    .pad.below button { width: 3.25rem; height: 3.25rem; font-size: 1.2rem; background: rgba(255, 255, 255, 0.12); }
    @media (max-width: 700px) and (orientation: portrait) {
      .pad.below { display: grid; }
      .video-wrap:not(:fullscreen) .pad.over { display: none; }
    }
    /* Full screen on a phone that stays upright (it couldn't be turned sideways): the picture is a band across the
       middle, so the buttons go just under it rather than in the screen's far corners. */
    @media (orientation: portrait) {
      .video-wrap:fullscreen .controls { bottom: auto; top: calc(50% + 28.125vw + 0.75rem); right: 0.75rem; }
      .video-wrap:fullscreen .pad.over { bottom: auto; top: calc(50% + 28.125vw + 4rem); left: 50%; transform: translateX(-50%);
        grid-template-columns: repeat(3, 3.25rem); grid-template-rows: repeat(3, 3.25rem); gap: 0.35rem; }
      .video-wrap:fullscreen .pad.over button { width: 3.25rem; height: 3.25rem; font-size: 1.2rem; }
    }
    .turn-error {
      position: absolute; left: 0.5rem; right: 0.5rem; top: 0.5rem; text-align: center; pointer-events: none;
      color: #fff; font-size: 0.8rem; background: rgba(127, 29, 29, 0.85); border-radius: 6px; padding: 0.3rem 0.5rem;
    }
    .level { font-size: 0.75rem; color: #fff; background: rgba(15, 23, 42, 0.72); border-radius: 999px; padding: 0.2rem 0.55rem; }
  `],
  template: `
    <div class="backdrop" (click)="closed.emit()">
      <div class="frame" (click)="$event.stopPropagation()" role="dialog" [attr.aria-label]="'Live view, ' + name()">
        <div class="bar">
          <span><span class="title">{{ name() }}</span>@if (playing()) {<span class="live">LIVE</span>}</span>
          <button class="close" type="button" (click)="closed.emit()">Close</button>
        </div>
        <div #wrap class="video-wrap" data-own-pinch [class.zoomed]="zoom() > 1" [class.dragging]="dragging()"
             (pointerdown)="onPointerDown($event)" (pointermove)="onPointerMove($event)"
             (pointerup)="onPointerUp($event)" (pointercancel)="onPointerUp($event)" (lostpointercapture)="onPointerUp($event)"
             (dblclick)="onDoubleClick($event)">
          <div class="stage" [style.transform]="transform()">
            <video #video playsinline muted autoplay></video>
          </div>
          @if (!playing()) {
            <div class="status">
              <span>{{ status() }}</span>
              @if (needsTap()) { <button class="close" type="button" (pointerdown)="$event.stopPropagation()" (click)="play()">Play</button> }
              @if (failed()) { <button class="close" type="button" (pointerdown)="$event.stopPropagation()" (click)="tryAgain()">Try again</button> }
            </div>
          }
          @if (canPan()) {
            <div class="pad over" role="group" aria-label="Turn the camera" (pointerdown)="$event.stopPropagation()" (dblclick)="$event.stopPropagation()">
              <ng-container [ngTemplateOutlet]="arrows" />
            </div>
          }
          @if (turnError()) { <div class="turn-error" role="alert">{{ turnError() }}</div> }
          <div class="controls" (pointerdown)="$event.stopPropagation()" (dblclick)="$event.stopPropagation()">
            @if (zoom() > 1) { <span class="level">{{ zoom().toFixed(1) }}×</span> }
            <button type="button" (click)="zoomBy(1 / 1.5)" [disabled]="zoom() <= 1" aria-label="Zoom out">−</button>
            <button type="button" (click)="zoomBy(1.5)" [disabled]="zoom() >= maxZoom" aria-label="Zoom in">+</button>
            @if (zoom() > 1) { <button type="button" (click)="resetZoom()" aria-label="Reset zoom">1×</button> }
            <button type="button" (click)="toggleSound()" [attr.aria-label]="muted() ? 'Turn sound on' : 'Turn sound off'">{{ muted() ? '🔇' : '🔊' }}</button>
            <button type="button" (click)="toggleFullscreen()" [attr.aria-label]="full() ? 'Leave full screen' : 'Full screen'">{{ full() ? '✕' : '⛶' }}</button>
          </div>
        </div>
        @if (canPan()) {
          <div class="pad below" role="group" aria-label="Turn the camera">
            <ng-container [ngTemplateOutlet]="arrows" />
          </div>
        }
        <app-talk-button [target]="talkTarget()" (talking)="onTalking($event)" />
      </div>
    </div>
    <ng-template #arrows>
      @for (t of turns; track t.action) {
        <button type="button" [style.grid-area]="t.action" [class.on]="turning() === t.action" [attr.aria-label]="t.label"
                (pointerdown)="startTurn(t.action, $event)" (pointerup)="endTurn()" (pointercancel)="endTurn()"
                (lostpointercapture)="endTurn()" (contextmenu)="$event.preventDefault()"
                (keydown.enter)="nudge(t.action)" (keydown.space)="$event.preventDefault(); nudge(t.action)">{{ t.symbol }}</button>
      }
    </ng-template>
  `,
})
export class LiveViewComponent implements AfterViewInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);

  /** A Wyze camera's device id. */
  readonly deviceId = input<number | null>(null);
  /** Where the camera's hls/ and ptz are, for cameras that aren't Wyze devices, such as /api/ip-cameras/3. */
  readonly apiBase = input<string | null>(null);
  private base(): string { return this.apiBase() ?? `/api/cameras/${this.deviceId()}`; }
  readonly name = input('');
  /** A Pan camera, which HomeHub can turn. */
  readonly canPan = input(false);
  /** Why live video is unlikely to work, such as the camera being on another network. Shown if it doesn't. */
  readonly problem = input<string | null>(null);
  readonly closed = output<void>();

  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly wrap = viewChild.required<ElementRef<HTMLDivElement>>('wrap');
  readonly playing = signal(false);
  readonly status = signal('Connecting…');
  /** It gave up: Try again starts over. */
  readonly failed = signal(false);
  private connectTimer?: ReturnType<typeof setTimeout>;
  readonly needsTap = signal(false);
  readonly muted = signal(true);
  /** The picture is full screen (the icon becomes ✕, to leave it). */
  readonly full = signal(false);
  readonly maxZoom = MAX_ZOOM;

  // Zoom: the picture is scaled by `zoom` and moved by (x, y) pixels, from its top-left corner.
  readonly zoom = signal(1);
  private x = 0;
  private y = 0;
  readonly transform = signal('none');
  readonly dragging = signal(false);
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch: { distance: number; midX: number; midY: number } | null = null;
  private lastTap: { at: number; x: number; y: number } | null = null;
  private moved = false;
  /** Touch screens also fire dblclick after a double tap, which is already handled. */
  private lastPointerType = 'mouse';

  // Turning a Pan camera.
  readonly turns: { action: Turn; symbol: string; label: string }[] = [
    { action: 'up', symbol: '▲', label: 'Turn up' }, { action: 'left', symbol: '◀', label: 'Turn left' },
    { action: 'right', symbol: '▶', label: 'Turn right' }, { action: 'down', symbol: '▼', label: 'Turn down' },
  ];
  readonly turning = signal<Turn | null>(null);
  readonly turnError = signal<string | null>(null);
  private turnStartedAt = 0;
  private turnRepeat?: ReturnType<typeof setInterval>;
  private pendingStop?: ReturnType<typeof setTimeout>;
  /** Commands go one after another, so a stop can't overtake the move before it. */
  private sending: Promise<void> = Promise.resolve();
  private inFlight = 0;
  private turnErrorTimer?: ReturnType<typeof setTimeout>;
  private readonly onBlur = () => this.endTurn(true);
  private readonly onHidden = () => { if (document.hidden) this.endTurn(true); };

  private hls?: Hls;
  private stallTimer?: ReturnType<typeof setTimeout>;

  private showPlaying(): void {
    clearTimeout(this.stallTimer);
    clearTimeout(this.connectTimer);
    this.failed.set(false);
    this.playing.set(true);
    this.needsTap.set(false);
  }
  private retries = 0;
  private readonly onWheel = (e: WheelEvent) => this.wheel(e);
  private readonly onFullscreen = () => {
    this.full.set(!!document.fullscreenElement);
    this.pointers.clear();
    this.pinch = null;
    this.dragging.set(false);
    this.resetZoom();
    if (!document.fullscreenElement) unlockOrientation();
  };

  ngAfterViewInit(): void {
    const el = this.video().nativeElement;
    // The template's `muted` attribute doesn't mute a video Angular creates; browsers only autoplay muted video.
    el.muted = true;
    el.addEventListener('playing', () => this.showPlaying());
    // Live video plays close to its newest segment, so "waiting" fires between
    // segments while the picture keeps moving: only a picture that stops for a
    // moment counts as stalled.
    el.addEventListener('timeupdate', () => { if (!el.paused) this.showPlaying(); });
    el.addEventListener('waiting', () => {
      clearTimeout(this.stallTimer);
      const at = el.currentTime;
      this.stallTimer = setTimeout(() => { if (el.currentTime === at) this.playing.set(false); }, STALL_MS);
    });
    // Not passive, so scrolling over the video zooms it instead of scrolling the page.
    this.wrap().nativeElement.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('fullscreenchange', this.onFullscreen);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onHidden);

    this.start();
  }

  /** Stops trying, and says so, with Try again. */
  private giveUp(why: string): void {
    clearTimeout(this.connectTimer);
    this.hls?.destroy();
    this.hls = undefined;
    this.playing.set(false);
    this.needsTap.set(false);
    this.status.set(why);
    this.failed.set(true);
  }

  tryAgain(): void {
    this.retries = 0;
    this.failed.set(false);
    this.start();
  }

  private start(): void {
    const el = this.video().nativeElement;
    const src = `${this.base()}/hls/index.m3u8`;
    this.status.set(`Connecting to ${this.name() || 'the camera'}…`);
    if (!Hls.isSupported()) {
      // Safari on iPhone plays HLS itself, without hls.js, but can't send the sign-in token.
      this.status.set('This browser can\'t play live video. Try Chrome, Safari or Firefox.');
      return;
    }
    this.hls = new Hls({
      lowLatencyMode: true,
      backBufferLength: 10,
      xhrSetup: (xhr) => {
        const token = this.auth.accessToken();
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      },
    });
    this.hls.on(Hls.Events.ERROR, (_e, data) => {
      if (!data.fatal) return;
      const code = (data.response as { code?: number } | undefined)?.code;
      if (code === 401 && this.retries++ < 2) {
        // The sign-in token expired while watching: get a new one and carry on.
        this.auth.refresh().subscribe({ next: () => this.hls?.startLoad(), error: () => this.status.set('Sign in again to watch.') });
        return;
      }
      // A camera on another network won't come through by retrying: say why soon.
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && this.retries++ < (this.problem() ? 1 : 5)) {
        this.status.set('Reconnecting…');
        setTimeout(() => this.hls?.startLoad(), 2000);
        return;
      }
      this.giveUp(this.problem() ?? (code === 404 ? 'No live video from this camera. It may be off, on another network, or still connecting.' : 'Live video stopped.'));
    });
    this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
      this.retries = 0;
      this.play();
    });
    this.hls.loadSource(src);
    this.hls.attachMedia(el);
    // A camera that doesn't answer can leave it connecting for a long while: say so instead.
    clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => {
      if (this.playing() || this.needsTap()) return;
      this.giveUp(this.problem() ?? `${this.name() || 'The camera'} isn’t sending video. It may be busy, or its Wi-Fi weak.`);
    }, CONNECT_MS);
  }

  play(): void {
    this.video().nativeElement.play().then(() => this.needsTap.set(false)).catch(() => {
      this.status.set('Tap Play to start.');
      this.needsTap.set(true);
    });
  }

  /** Talking through the camera: offers go to its talk endpoint, beside hls/. */
  readonly talkTarget = computed(() => {
    const url = `${this.base()}/talk`;
    return go2rtcTalk(async (offer) => (await firstValueFrom(this.http.post<{ answer: string }>(url, { offer }))).answer);
  });
  private mutedBeforeTalking: boolean | null = null;

  /** The camera's sound is off while talking, as on a walkie-talkie, so the camera doesn't hear itself. */
  onTalking(on: boolean): void {
    const el = this.video().nativeElement;
    if (on) {
      this.mutedBeforeTalking ??= el.muted;
      el.muted = true;
    } else if (this.mutedBeforeTalking !== null) {
      el.muted = this.mutedBeforeTalking;
      this.mutedBeforeTalking = null;
    }
    this.muted.set(el.muted);
  }

  toggleSound(): void {
    const el = this.video().nativeElement;
    el.muted = !el.muted;
    this.muted.set(el.muted);
    if (el.paused) this.play();
  }

  toggleFullscreen(): void {
    const wrap = this.wrap().nativeElement;
    const video = this.video().nativeElement as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (document.fullscreenElement) {
      unlockOrientation();
      document.exitFullscreen().catch(() => undefined);
      return;
    }
    // A phone held upright turns the picture sideways to fill the screen, where the browser allows it (Android).
    if (wrap.requestFullscreen) wrap.requestFullscreen().then(lockLandscape, () => video.webkitEnterFullscreen?.());
    else video.webkitEnterFullscreen?.();   // iPhone: only the video itself can go full screen
  }

  // ── Turning ───────────────────────────────────────────────────

  private send(action: Turn | 'stop'): Promise<void> {
    this.inFlight++;
    const run = async () => {
      try {
        await firstValueFrom(this.http.post(`${this.base()}/ptz`, { action }));
      } catch (err) {
        const e = err as HttpErrorResponse;
        if (action !== 'stop') this.endTurn(true, false);
        this.showTurnError(e.error?.error ?? 'The camera didn\'t turn.');
      } finally {
        this.inFlight--;
      }
    };
    this.sending = this.sending.then(run, run);
    return this.sending;
  }

  private showTurnError(msg: string): void {
    this.turnError.set(msg);
    clearTimeout(this.turnErrorTimer);
    this.turnErrorTimer = setTimeout(() => this.turnError.set(null), 5000);
  }

  /** Starts turning, until endTurn. */
  startTurn(action: Turn, e?: PointerEvent): void {
    if (e) {
      e.preventDefault();
      (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
    }
    clearTimeout(this.pendingStop);
    this.pendingStop = undefined;
    if (this.turning() === action) return;
    clearInterval(this.turnRepeat);
    this.turning.set(action);
    this.turnStartedAt = Date.now();
    this.turnError.set(null);
    this.send(action);
    // Still held: a repeat, unless the last one hasn't been answered yet.
    this.turnRepeat = setInterval(() => { if (this.inFlight === 0) this.send(action); }, TURN_REPEAT_MS);
  }

  /** Stops turning: at once, or after a tap's worth of turning. */
  endTurn(now = false, sendStop = true): void {
    if (!this.turning()) return;
    clearInterval(this.turnRepeat);
    this.turning.set(null);
    if (!sendStop) return;
    const wait = now ? 0 : Math.max(0, MIN_TURN_MS - (Date.now() - this.turnStartedAt));
    clearTimeout(this.pendingStop);
    if (wait === 0) { this.send('stop'); return; }
    this.pendingStop = setTimeout(() => { this.pendingStop = undefined; this.send('stop'); }, wait);
  }

  /** A keyboard press of an on-screen arrow: a small nudge. */
  nudge(action: Turn): void {
    this.startTurn(action);
    this.endTurn();
  }

  // ── Zoom ──────────────────────────────────────────────────────

  /** Zooms to `scale`, keeping the point (px, py) of the frame where it is. */
  private zoomTo(scale: number, px: number, py: number): void {
    const next = scale < 1.05 ? 1 : Math.min(MAX_ZOOM, scale);
    const s = this.zoom();
    // The picture point under (px, py) stays under it.
    this.x = px - ((px - this.x) / s) * next;
    this.y = py - ((py - this.y) / s) * next;
    this.zoom.set(next);
    this.apply();
  }

  /** Keeps the picture covering the frame, then shows it. */
  private apply(): void {
    const { width, height } = this.wrap().nativeElement.getBoundingClientRect();
    const s = this.zoom();
    this.x = Math.min(0, Math.max(width * (1 - s), this.x));
    this.y = Math.min(0, Math.max(height * (1 - s), this.y));
    if (s === 1) { this.x = 0; this.y = 0; }
    this.transform.set(s === 1 ? 'none' : `translate(${this.x}px, ${this.y}px) scale(${s})`);
  }

  zoomBy(factor: number): void {
    const { width, height } = this.wrap().nativeElement.getBoundingClientRect();
    this.zoomTo(this.zoom() * factor, width / 2, height / 2);
  }

  resetZoom(): void {
    this.zoom.set(1);
    this.apply();
  }

  private point(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.wrap().nativeElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const p = this.point(e);
    // A trackpad pinch arrives as a wheel with ctrlKey and small steps.
    const step = e.ctrlKey ? 0.01 : 0.0015;
    this.zoomTo(this.zoom() * Math.exp(-e.deltaY * step), p.x, p.y);
  }

  onPointerDown(e: PointerEvent): void {
    this.lastPointerType = e.pointerType;
    this.wrap().nativeElement.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, this.point(e));
    this.moved = false;
    if (this.pointers.size === 2) this.pinch = this.pinchOf();
    this.dragging.set(this.zoom() > 1 && this.pointers.size === 1);
  }

  onPointerMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const now = this.point(e);
    this.pointers.set(e.pointerId, now);
    if (Math.hypot(now.x - prev.x, now.y - prev.y) > 2) this.moved = true;
    if (this.pointers.size === 2 && this.pinch) {
      const next = this.pinchOf();
      // Follow the fingers: move with their midpoint, and zoom by how far apart they've gone.
      this.x += next.midX - this.pinch.midX;
      this.y += next.midY - this.pinch.midY;
      this.zoomTo(this.zoom() * (next.distance / this.pinch.distance), next.midX, next.midY);
      this.pinch = next;
    } else if (this.pointers.size === 1 && this.zoom() > 1) {
      this.x += now.x - prev.x;
      this.y += now.y - prev.y;
      this.apply();
    }
  }

  onPointerUp(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    this.dragging.set(false);
    // A double tap on a touch screen; a mouse gets dblclick instead.
    if (e.pointerType !== 'mouse' && p && !this.moved && this.pointers.size === 0) {
      const t = Date.now();
      if (this.lastTap && t - this.lastTap.at < DOUBLE_TAP_MS && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 30) {
        this.lastTap = null;
        this.toggleZoomAt(p.x, p.y);
      } else {
        this.lastTap = { at: t, x: p.x, y: p.y };
      }
    }
  }

  onDoubleClick(e: MouseEvent): void {
    if (this.lastPointerType !== 'mouse') return;
    const p = this.point(e);
    this.toggleZoomAt(p.x, p.y);
  }

  private toggleZoomAt(x: number, y: number): void {
    if (this.zoom() > 1) this.resetZoom();
    else this.zoomTo(2.5, x, y);
  }

  private pinchOf(): { distance: number; midX: number; midY: number } {
    const [a, b] = [...this.pointers.values()];
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    const turn = this.canPan() ? ARROW_KEYS[e.key] : undefined;
    if (turn) {
      e.preventDefault();
      if (!e.repeat) this.startTurn(turn);
      return;
    }
    if (e.key === 'Escape') this.closed.emit();
    else if (e.key === '+' || e.key === '=') this.zoomBy(1.5);
    else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.5);
    else if (e.key === '0') this.resetZoom();
  }

  @HostListener('document:keyup', ['$event'])
  onKeyUp(e: KeyboardEvent): void {
    const turn = this.canPan() ? ARROW_KEYS[e.key] : undefined;
    if (turn && this.turning() === turn) this.endTurn();
  }

  ngOnDestroy(): void {
    clearTimeout(this.stallTimer);
    clearTimeout(this.connectTimer);
    if (this.pendingStop) { clearTimeout(this.pendingStop); this.send('stop'); }
    this.endTurn(true);
    clearTimeout(this.turnErrorTimer);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onHidden);
    this.wrap().nativeElement.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
    this.hls?.destroy();
  }
}
