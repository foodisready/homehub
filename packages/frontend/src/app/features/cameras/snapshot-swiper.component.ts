import { Component, ElementRef, NgZone, OnDestroy, afterNextRender, afterRenderEffect, inject, input, output, untracked, viewChild } from '@angular/core';
import { type ShotView, NO_ZOOM, TAP_ZOOM, cssOf, panBy, settled, zoomAt } from './snapshot-zoom';

/** How long the slide to the next picture, or back, takes. */
const SLIDE_MS = 250;
/** Two taps this close together are a double tap. */
const DOUBLE_TAP_MS = 300;

/**
 * One snapshot, with the newer one to its left and the older one to its
 * right, ready to swipe between like a phone's photo viewer.
 *
 * The finger is followed outside Angular, by moving the strip of three
 * pictures directly on each animation frame: running change detection for
 * every touch movement makes the swipe stutter on a phone.
 *
 * Two fingers zoom into the picture, and a double tap zooms in where it was tapped
 * (or back out); zoomed, one finger moves around the picture instead of swiping. On a
 * computer: double-click, a trackpad pinch, and drag. The next picture starts at 1×.
 */
@Component({
  selector: 'app-snapshot-swiper',
  standalone: true,
  // Its pinch is its own, not the page's.
  host: { 'data-own-pinch': '' },
  styles: [`
    :host { display: block; position: relative; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: #0b1220; touch-action: none; user-select: none; -webkit-user-select: none; }
    .track { display: flex; width: 300%; height: 100%; transform: translate3d(-33.3333%, 0, 0); will-change: transform; }
    .slide { flex: 0 0 33.3333%; height: 100%; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 0.85rem; }
    img { display: block; width: 100%; height: 100%; object-fit: contain; -webkit-user-drag: none; pointer-events: none; transform-origin: 0 0; }
    :host(.zoomed) { cursor: grab; }
  `],
  template: `
    <div class="track" #track>
      <div class="slide" aria-hidden="true">@if (prev(); as url) { <img [src]="url" alt="" /> } @else if (canPrev()) { Loading… }</div>
      <div class="slide cur">@if (current(); as url) { <img [src]="url" [alt]="alt()" /> } @else { Loading… }</div>
      <div class="slide" aria-hidden="true">@if (next(); as url) { <img [src]="url" alt="" /> } @else if (canNext()) { Loading… }</div>
    </div>
  `,
})
export class SnapshotSwiperComponent implements OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

  /** Picture URLs: the one showing, the newer one (left) and the older one (right). */
  readonly current = input<string | null>(null);
  readonly prev = input<string | null>(null);
  readonly next = input<string | null>(null);
  /** Whether there's a picture that way, loaded or not. */
  readonly canPrev = input(false);
  readonly canNext = input(false);
  readonly alt = input('');
  /** Swiped: -1 to the newer picture, 1 to the older one. */
  readonly step = output<-1 | 1>();

  private start: { x: number; y: number; t: number; width: number; horizontal: boolean | null } | null = null;
  private dx = 0;
  private frame = 0;
  /** Slid to a neighbour and waiting for it to become the current picture. */
  private sliding = false;
  private slideTimer?: ReturnType<typeof setTimeout>;
  private readonly cleanup: (() => void)[] = [];

  // Zoom, on the picture showing.
  private view: ShotView = NO_ZOOM;
  private pinch: { d: number; x: number; y: number } | null = null;
  /** One finger (or the mouse) moving a zoomed picture: where it was last. */
  private pan: { x: number; y: number } | null = null;
  /** A touch that may be a tap, and the tap before it. */
  private tap: { x: number; y: number; t: number } | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;
  private lastTouchAt = 0;

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.listen()));
    // Once the neighbour has become the current picture, centre the strip
    // again, without animating, in the same frame: no jump is seen.
    afterRenderEffect(() => {
      this.current();
      untracked(() => {
        if (this.sliding) this.centre();
        // Each picture starts at 1×.
        this.pinch = null;
        this.pan = null;
        this.show(NO_ZOOM);
      });
    });
  }

  private listen(): void {
    const el = this.host.nativeElement;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, passive: boolean) => {
      el.addEventListener(type, fn as EventListener, { passive });
      this.cleanup.push(() => el.removeEventListener(type, fn as EventListener));
    };
    on('touchstart', (e) => this.onStart(e), true);
    // Not passive, so a sideways swipe can stop the page scrolling.
    on('touchmove', (e) => this.onMove(e), false);
    on('touchend', (e) => this.onEnd(e), true);
    on('touchcancel', (e) => this.onEnd(e, true), true);
    on('dblclick', (e) => this.onDoubleClick(e), true);
    // Not passive, so a trackpad pinch zooms the picture, not the page.
    on('wheel', (e) => this.onWheel(e), false);
    on('pointerdown', (e) => this.onMouseDown(e), true);
    on('pointermove', (e) => this.onMouseMove(e), true);
    on('pointerup', () => { this.pan = null; }, true);
    on('pointercancel', () => { this.pan = null; }, true);
  }

  // ── Where things are ─────────────────────────────────────────

  /** How much the page around it is zoomed (HomeHub's page pinch): touches are in screen px. */
  private pageZoom(): number {
    return (this.host.nativeElement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
  }

  /** A point on the screen, in the frame's own px from its top-left corner. */
  private local(x: number, y: number): { x: number; y: number } {
    const r = this.host.nativeElement.getBoundingClientRect();
    const k = this.pageZoom();
    return { x: (x - r.left) / k, y: (y - r.top) / k };
  }

  private size(): { w: number; h: number } {
    const el = this.host.nativeElement;
    return { w: el.clientWidth, h: el.clientHeight };
  }

  private twoFingers(t: TouchList): { d: number; x: number; y: number } {
    const a = this.local(t[0].clientX, t[0].clientY);
    const b = this.local(t[1].clientX, t[1].clientY);
    return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  // ── Zoom ─────────────────────────────────────────────────────

  /** Shows the picture zoomed as `v`: at once, or eased (a double tap, or settling after a pinch). */
  private show(v: ShotView, eased = false): void {
    this.view = v;
    this.host.nativeElement.classList.toggle('zoomed', v.s > 1);
    const img = this.host.nativeElement.querySelector<HTMLElement>('.slide.cur img');
    if (!img) return;
    img.style.transition = eased ? 'transform 200ms ease-out' : 'none';
    img.style.transform = cssOf(v);
  }

  private render(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.show(this.view); });
  }

  /** In to TAP_ZOOM where it was tapped, or back out. */
  private toggleZoom(x: number, y: number): void {
    const { w, h } = this.size();
    this.show(this.view.s > 1 ? NO_ZOOM : zoomAt(NO_ZOOM, TAP_ZOOM, x, y, w, h), true);
  }

  private onDoubleClick(e: MouseEvent): void {
    // A phone's double tap is handled from its touches already.
    if (performance.now() - this.lastTouchAt < 1000 || !this.current()) return;
    const p = this.local(e.clientX, e.clientY);
    this.toggleZoom(p.x, p.y);
  }

  private onWheel(e: WheelEvent): void {
    // Only a trackpad pinch (a wheel with ctrlKey); scrolling is left alone.
    if (!e.ctrlKey || !this.current() || this.sliding) return;
    e.preventDefault();
    const p = this.local(e.clientX, e.clientY);
    const { w, h } = this.size();
    this.view = zoomAt(this.view, this.view.s * Math.exp(-e.deltaY * 0.01), p.x, p.y, w, h);
    this.render();
  }

  private onMouseDown(e: PointerEvent): void {
    if (e.pointerType !== 'mouse' || this.view.s <= 1) return;
    this.pan = this.local(e.clientX, e.clientY);
    this.host.nativeElement.setPointerCapture?.(e.pointerId);
  }

  private onMouseMove(e: PointerEvent): void {
    if (e.pointerType !== 'mouse' || !this.pan) return;
    const p = this.local(e.clientX, e.clientY);
    const { w, h } = this.size();
    this.view = panBy(this.view, p.x - this.pan.x, p.y - this.pan.y, w, h);
    this.pan = p;
    this.render();
  }

  // ── Touch ────────────────────────────────────────────────────

  private onStart(e: TouchEvent): void {
    this.lastTouchAt = performance.now();
    // Mid-slide: let it finish.
    if (this.sliding) { this.start = null; this.pinch = null; this.pan = null; this.tap = null; return; }
    if (e.touches.length >= 2) {
      // Two fingers: zoom. A swipe already started goes back.
      if (this.start?.horizontal) this.animate(0, this.start.width);
      this.start = null;
      this.pan = null;
      this.tap = null;
      this.lastTap = null;
      this.pinch = e.touches.length === 2 && this.current() ? this.twoFingers(e.touches) : null;
      return;
    }
    const t = e.touches[0];
    const p = this.local(t.clientX, t.clientY);
    this.tap = { ...p, t: e.timeStamp };
    if (this.view.s > 1) {
      // Zoomed: one finger moves around the picture.
      this.start = null;
      this.pan = p;
      return;
    }
    this.start = { x: t.clientX, y: t.clientY, t: e.timeStamp, width: this.host.nativeElement.clientWidth, horizontal: null };
    this.dx = 0;
    this.track().nativeElement.style.transition = 'none';
  }

  private onMove(e: TouchEvent): void {
    if (this.tap && e.touches.length === 1) {
      const p = this.local(e.touches[0].clientX, e.touches[0].clientY);
      if (Math.hypot(p.x - this.tap.x, p.y - this.tap.y) > 10) this.tap = null;
    }
    if (this.pinch && e.touches.length === 2) {
      e.preventDefault();
      const now = this.twoFingers(e.touches);
      const { w, h } = this.size();
      // Follow the fingers: move with their midpoint, and zoom by how far apart they've gone.
      const moved = { s: this.view.s, x: this.view.x + now.x - this.pinch.x, y: this.view.y + now.y - this.pinch.y };
      this.view = zoomAt(moved, this.view.s * (now.d / this.pinch.d), now.x, now.y, w, h);
      this.pinch = now;
      this.render();
      return;
    }
    if (this.pan && e.touches.length === 1) {
      e.preventDefault();
      const p = this.local(e.touches[0].clientX, e.touches[0].clientY);
      const { w, h } = this.size();
      this.view = panBy(this.view, p.x - this.pan.x, p.y - this.pan.y, w, h);
      this.pan = p;
      this.render();
      return;
    }
    const s = this.start;
    if (!s || e.touches.length !== 1) return;
    // Touches are in screen px; the strip moves in the page's, which differ when the page is zoomed.
    const k = this.pageZoom();
    const dx = (e.touches[0].clientX - s.x) / k;
    const dy = (e.touches[0].clientY - s.y) / k;
    // Decide once, after a little movement, whether this is a sideways swipe.
    if (s.horizontal === null && Math.abs(dx) + Math.abs(dy) > 8) s.horizontal = Math.abs(dx) > Math.abs(dy);
    if (!s.horizontal) return;
    e.preventDefault();
    // Resist at either end, where there's no picture to move to.
    const open = dx < 0 ? this.canNext() : this.canPrev();
    this.dx = open ? dx : dx / 3;
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.place(this.dx, s.width); });
  }

  private onEnd(e: TouchEvent, cancel = false): void {
    this.lastTouchAt = performance.now();
    if (this.pinch) {
      if (e.touches.length >= 2) return;
      this.pinch = null;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      const { w, h } = this.size();
      this.show(settled(this.view, w, h), true);
      // A finger still down carries on moving the picture.
      const t = e.touches[0];
      this.pan = t && this.view.s > 1 ? this.local(t.clientX, t.clientY) : null;
      return;
    }
    if (this.pan && e.touches.length === 0) this.pan = null;
    this.checkTap(e, cancel);
    const s = this.start;
    this.start = null;
    if (!s || !s.horizontal) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const dx = this.dx;
    const dir: -1 | 1 = dx < 0 ? 1 : -1;
    const open = dir === 1 ? this.canNext() : this.canPrev();
    // Far enough, or a quick flick.
    const flick = Math.abs(dx) > 30 && Math.abs(dx) / Math.max(1, (performance.now() - s.t)) > 0.4;
    if (!cancel && open && (Math.abs(dx) > s.width * 0.2 || flick)) {
      this.sliding = true;
      this.animate(-dir * s.width, s.width);
      clearTimeout(this.slideTimer);
      this.slideTimer = setTimeout(() => {
        this.zone.run(() => this.step.emit(dir));
        // If the picture didn't change (an older page failed to load), come back.
        this.slideTimer = setTimeout(() => { if (this.sliding) this.centre(true); }, 3000);
      }, SLIDE_MS);
    } else {
      this.animate(0, s.width);
    }
  }

  /** A second tap soon after the first, near it: zoom in there, or back out. */
  private checkTap(e: TouchEvent, cancel: boolean): void {
    const tap = this.tap;
    this.tap = null;
    if (!tap || cancel || e.touches.length > 0 || e.timeStamp - tap.t > DOUBLE_TAP_MS || !this.current()) { this.lastTap = null; return; }
    const last = this.lastTap;
    if (last && tap.t - last.t < DOUBLE_TAP_MS * 1.5 && Math.hypot(tap.x - last.x, tap.y - last.y) < 30) {
      this.lastTap = null;
      this.toggleZoom(tap.x, tap.y);
    } else {
      this.lastTap = tap;
    }
  }

  /** Moves the strip `dx` px from centre. */
  private place(dx: number, width: number): void {
    this.track().nativeElement.style.transform = `translate3d(${-width + dx}px, 0, 0)`;
  }

  private animate(dx: number, width: number): void {
    const el = this.track().nativeElement;
    el.style.transition = `transform ${SLIDE_MS}ms ease-out`;
    this.place(dx, width);
  }

  /** Back to the middle picture: at once after a slide, or animated when it came to nothing. */
  private centre(animated = false): void {
    this.sliding = false;
    clearTimeout(this.slideTimer);
    const el = this.track().nativeElement;
    el.style.transition = animated ? `transform ${SLIDE_MS}ms ease-out` : 'none';
    el.style.transform = '';
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.slideTimer);
    for (const off of this.cleanup) off();
  }
}
