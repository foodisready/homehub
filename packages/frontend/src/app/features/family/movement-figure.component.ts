import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { FRONT_CHAIR, MOVES, headingAt, joints, poseAt, seen, type Joints, type V3 } from './movement-figure';

type Part =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; far: boolean; halo?: boolean }
  | { kind: 'dot'; x: number; y: number; r: number; far: boolean }
  | { kind: 'body'; d: string }
  | { kind: 'head'; x: number; y: number; fx: number };

/**
 * A figure doing one tai chi move or stretch, slowly and over and over (movement-figure.ts). Paused, it holds still.
 * People who ask for less motion (the system setting) see it hold each key pose for a few seconds instead.
 *
 * Drawn in 3D (movement-figure-3d.ts, loaded only when a figure is shown), or flat with lines where a device can't
 * draw 3D. `turnable`: drag to turn it around, such as to follow it from behind as in a class; a double tap turns it
 * back. It only draws while it's on the screen.
 */
@Component({
  selector: 'app-movement-figure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mv-figure', '[class.turnable]': 'turnable() && mode() === "3d"' },
  template: `
    <canvas #canvas [hidden]="mode() !== '3d'" role="img" [attr.aria-label]="label()"
      (pointerdown)="grab($event)" (pointermove)="drag($event)" (pointerup)="release($event)" (pointercancel)="release($event)" (dblclick)="faceFront()"></canvas>
    @if (mode() === '2d') {
    <svg viewBox="-0.85 -1.92 1.7 2.02" role="img" [attr.aria-label]="label()">
      <ellipse class="floor" cx="0" cy="0.02" rx="0.55" ry="0.07" />
      @for (l of chair(); track $index) { <line class="chair" [attr.x1]="l.x1" [attr.y1]="l.y1" [attr.x2]="l.x2" [attr.y2]="l.y2" /> }
      @for (p of parts(); track $index) {
        @switch (p.kind) {
          @case ('line') { <line [class.far]="p.far" [class.halo]="p.halo" [attr.x1]="p.x1" [attr.y1]="p.y1" [attr.x2]="p.x2" [attr.y2]="p.y2" [attr.stroke-width]="p.w" /> }
          @case ('dot') { <circle class="hand" [class.far]="p.far" [attr.cx]="p.x" [attr.cy]="p.y" [attr.r]="p.r" /> }
          @case ('body') { <path class="body" [attr.d]="p.d" /> }
          @case ('head') {
            <circle class="head" [attr.cx]="p.x" [attr.cy]="p.y" r="0.1" />
            <circle class="face" [attr.cx]="p.fx" [attr.cy]="p.y + 0.004" r="0.02" />
          }
        }
      }
    </svg>
    }
  `,
})
export class MovementFigureComponent {
  readonly pose = input.required<string>();
  readonly playing = input(true);
  readonly label = input('');
  readonly turnable = input(false);
  /** '3d' once it can be drawn so (and while it's loading), '2d' where it can't. */
  readonly mode = signal<'3d' | '2d'>('3d');
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private fig: import('./movement-figure-3d').Figure3D | null = null;
  private onScreen = signal(true);
  private viewYaw = 0;
  private dragFrom: { x: number; yaw: number; id: number } | null = null;
  /** The side the chair to hold is on, kept while both feet are down. */
  private holdSide = -1;
  /** Each time the figure starts towards a key pose: which one, and how many loops it has done (for the breaths). */
  readonly heading = output<{ key: number; loop: number }>();
  private lastHeading = '';

  private readonly t = signal(0);
  private readonly reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private frame = 0;
  private last = 0;

  private readonly move = computed(() => MOVES[this.pose()] ?? MOVES['commencing']);
  private readonly j = computed<Joints>(() => {
    const m = this.move();
    // Less motion: each key pose held, one after another.
    const t = this.reduce ? Math.floor(this.t() / 3) * (m.loop / m.keys.length) : this.t();
    return joints(poseAt(m, t), m.seated);
  });

  readonly parts = computed<Part[]>(() => {
    const j = this.j();
    const line = (a: V3, b: V3, w: number, far = false): Part => { const p = seen(a), q = seen(b); return { kind: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y, w, far }; };
    const dot = (a: V3, r: number, far = false): Part => { const p = seen(a); return { kind: 'dot', x: p.x, y: p.y, r, far }; };
    const pt = (a: V3) => { const p = seen(a); return `${p.x.toFixed(4)} ${p.y.toFixed(4)}`; };
    // A foot points forward from the ankle, and lies flat once it's on the floor.
    const toe = (f: V3): V3 => [f[0], Math.max(0, f[1] - 0.02), f[2] + 0.13];
    const side = (s: 'l' | 'r', far: boolean): { leg: Part[]; arm: Part[] } => s === 'l'
      ? { leg: [line(j.lHip, j.lKnee, 0.1, far), line(j.lKnee, j.lFoot, 0.085, far), line(j.lFoot, toe(j.lFoot), 0.07, far)],
          arm: [line(j.lShoulder, j.lElbow, 0.078, far), line(j.lElbow, j.lHand, 0.066, far), dot(j.lHand, 0.042, far)] }
      : { leg: [line(j.rHip, j.rKnee, 0.1, far), line(j.rKnee, j.rFoot, 0.085, far), line(j.rFoot, toe(j.rFoot), 0.07, far)],
          arm: [line(j.rShoulder, j.rElbow, 0.078, far), line(j.rElbow, j.rHand, 0.066, far), dot(j.rHand, 0.042, far)] };
    // The side further from us is drawn first, and paler.
    const leftFar = seen(j.lShoulder).depth < seen(j.rShoulder).depth;
    const far = side(leftFar ? 'l' : 'r', true), near = side(leftFar ? 'r' : 'l', false);
    const h = seen(j.head);
    const r = (j.look * Math.PI) / 180;
    const nose = seen([j.head[0] + Math.sin(r) * 0.075, j.head[1], j.head[2] + Math.cos(r) * 0.075]);
    // The body: shoulders to hips, as one rounded shape, with the neck.
    const body: Part = { kind: 'body', d: `M ${pt(j.lShoulder)} L ${pt(j.rShoulder)} L ${pt(j.rHip)} L ${pt(j.lHip)} Z` };
    // The near arm, often in front of the body, with a thin outline so it doesn't disappear into it.
    const halo = near.arm.filter((p): p is Extract<Part, { kind: 'line' }> => p.kind === 'line').map((p) => ({ ...p, w: p.w + 0.04, halo: true }));
    return [...far.leg, ...far.arm, ...near.leg, line(j.neck, j.head, 0.07), body, { kind: 'head', x: h.x, y: h.y, fx: nose.x }, ...halo, ...near.arm];
  });

  /** A chair to sit on, or to hold for a balance move, on the side of the lower hand. */
  readonly chair = computed(() => {
    const m = this.move(), j = this.j();
    if (!m.seated && !m.chair) return [];
    const L = (a: V3, b: V3) => { const p = seen(a), q = seen(b); return { x1: p.x, y1: p.y, x2: q.x, y2: q.y }; };
    if (m.chair === 'front') {
      const f = m.keys[0].facing ?? 0, at = (v: V3): V3 => { const r = (f * Math.PI) / 180; return [v[0] * Math.cos(r) + v[2] * Math.sin(r), v[1], -v[0] * Math.sin(r) + v[2] * Math.cos(r)]; };
      const z = FRONT_CHAIR, w = 0.22, top = 0.9;
      return [L(at([-w, top, z]), at([w, top, z])), L(at([-w, top, z]), at([-w, 0, z])), L(at([w, top, z]), at([w, 0, z])),
        L(at([-w, 0.46, z]), at([-w, 0.46, z + 0.4])), L(at([w, 0.46, z]), at([w, 0.46, z + 0.4])), L(at([w, 0.46, z + 0.4]), at([w, 0, z + 0.4]))];
    }
    if (m.seated || m.chair === 'seat') {
      const y = 0.46, b = -0.24, f = 0.16, w = 0.22;
      return [L([-w, y, f], [w, y, f]), L([-w, y, b], [w, y, b]), L([-w, y, f], [-w, 0, f]), L([w, y, f], [w, 0, f]),
        L([-w, y, b], [-w, 0, b]), L([w, y, b], [w, 0, b]), L([-w, y, b], [-w, 0.95, b]), L([w, y, b], [w, 0.95, b]), L([-w, 0.95, b], [w, 0.95, b])];
    }
    const x = (j.lHand[1] < j.rHand[1] ? 1 : -1) * 0.42, top = 0.88, d = 0.18;
    return [L([x, top, -d], [x, top, d]), L([x, top, -d], [x, 0, -d]), L([x, top, d], [x, 0, d]), L([x, 0.46, -d], [x + Math.sign(x) * 0.36, 0.46, -d]),
      L([x, 0.46, d], [x + Math.sign(x) * 0.36, 0.46, d]), L([x + Math.sign(x) * 0.36, 0.46, -d], [x + Math.sign(x) * 0.36, 0, -d])];
  });

  constructor() {
    const tick = (now: number) => {
      if (this.last) this.t.update((v) => v + Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
      const h = headingAt(untracked(this.move), untracked(this.t));
      const key = `${h.key}/${h.loop}`;
      if (key !== this.lastHeading) { this.lastHeading = key; this.heading.emit(h); }
      this.frame = requestAnimationFrame(tick);
    };
    effect(() => {
      cancelAnimationFrame(this.frame);
      this.last = 0;
      if (this.playing() && this.onScreen() && typeof requestAnimationFrame === 'function') this.frame = requestAnimationFrame(tick);
    });
    // A new move starts from its first pose.
    effect(() => { this.pose(); this.t.set(0); this.lastHeading = ''; });
    // Drawn in 3D each time the pose changes.
    effect(() => {
      const j = this.j(), m = this.move();
      if (this.mode() !== '3d') return;
      this.draw3d(j, m);
    });

    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let resize: ResizeObserver | null = null, visible: IntersectionObserver | null = null;
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'function') {
        visible = new IntersectionObserver((e) => this.onScreen.set(e.some((x) => x.isIntersecting)));
        visible.observe(host);
      }
      void import('./movement-figure-3d').then(({ Figure3D, VIEW_YAW, canDraw3D }) => {
        const c = this.canvas()?.nativeElement;
        if (!c || !canDraw3D()) { this.mode.set('2d'); return; }
        this.fig = new Figure3D(c);
        this.viewYaw = VIEW_YAW;
        this.fig.resize();
        if (typeof ResizeObserver === 'function') { resize = new ResizeObserver(() => { this.fig?.resize(); this.draw3d(untracked(this.j), untracked(this.move)); }); resize.observe(c); }
        this.draw3d(untracked(this.j), untracked(this.move));
      }).catch(() => this.mode.set('2d'));
    });
    inject(DestroyRef).onDestroy(() => { cancelAnimationFrame(this.frame); resize?.disconnect(); visible?.disconnect(); this.fig?.dispose(); this.fig = null; });
  }

  private draw3d(j: Joints, m: (typeof MOVES)[string]): void {
    if (!this.fig) return;
    // The chair to hold is beside the standing leg.
    if (m.chairSide) this.holdSide = m.chairSide;
    else if (m.chair === true) { if (j.lFoot[1] > j.rFoot[1] + 0.03) this.holdSide = -1; else if (j.rFoot[1] > j.lFoot[1] + 0.03) this.holdSide = 1; }
    const front = m.chair === 'front' ? { z: FRONT_CHAIR, facing: m.keys[0].facing ?? 0 } : null;
    try { this.fig.draw(j, { seated: !!m.seated || m.chair === 'seat', holdX: m.chair === true ? this.holdSide * 0.3 : null, front }); } catch { this.mode.set('2d'); }
  }

  grab(e: PointerEvent): void {
    if (!this.turnable() || !this.fig) return;
    this.dragFrom = { x: e.clientX, yaw: this.viewYaw, id: e.pointerId };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  drag(e: PointerEvent): void {
    if (!this.dragFrom || e.pointerId !== this.dragFrom.id || !this.fig) return;
    const w = (e.target as Element).clientWidth || 300;
    this.viewYaw = this.dragFrom.yaw - ((e.clientX - this.dragFrom.x) / w) * 200;
    this.fig.setViewYaw(this.viewYaw);
  }

  release(e: PointerEvent): void { if (this.dragFrom?.id === e.pointerId) this.dragFrom = null; }

  faceFront(): void {
    if (!this.turnable() || !this.fig) return;
    void import('./movement-figure-3d').then(({ VIEW_YAW }) => { this.viewYaw = VIEW_YAW; this.fig?.setViewYaw(VIEW_YAW); });
  }
}
