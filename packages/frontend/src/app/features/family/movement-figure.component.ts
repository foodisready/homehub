import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { MOVES, headingAt, joints, poseAt, seen, type Joints, type V3 } from './movement-figure';

type Part =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; far: boolean; halo?: boolean }
  | { kind: 'dot'; x: number; y: number; r: number; far: boolean }
  | { kind: 'body'; d: string }
  | { kind: 'head'; x: number; y: number; fx: number };

/**
 * A figure doing one tai chi move or stretch, slowly and over and over (movement-figure.ts). Paused, it holds still.
 * People who ask for less motion (the system setting) see it hold each key pose for a few seconds instead.
 */
@Component({
  selector: 'app-movement-figure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mv-figure' },
  template: `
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
  `,
})
export class MovementFigureComponent {
  readonly pose = input.required<string>();
  readonly playing = input(true);
  readonly label = input('');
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
    if (m.seated) {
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
      if (this.playing() && typeof requestAnimationFrame === 'function') this.frame = requestAnimationFrame(tick);
    });
    // A new move starts from its first pose.
    effect(() => { this.pose(); this.t.set(0); this.lastHeading = ''; });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
  }
}
