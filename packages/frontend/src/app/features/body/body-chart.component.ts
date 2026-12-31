import { ChangeDetectionStrategy, Component, computed, input, model, output, signal } from '@angular/core';
import {
  CHART_RANGES, axisFor, chartPoints, chartReadings, dayText, inRange, inUnit, pathOf, weighsBothTimes, weightText,
  type ChartPoint, type ChartRange, type Reading, type Unit, type WeighTime,
} from './body-logic';

const W = 320;
const H = 140;
/** Room for the axis labels around the plot, in the viewBox's units. */
const PAD = { left: 34, right: 30, top: 10, bottom: 22 };
const RANGE_KEY = 'homehub.body.range';
const TIME_KEY = 'homehub.body.time';

/** Mornings or evenings, as this phone or tablet last chose; mornings at first. */
export function savedWeighTime(): WeighTime {
  try { return localStorage.getItem(TIME_KEY) === 'evening' ? 'evening' : 'morning'; } catch { return 'morning'; }
}

/**
 * Weight over time, with body fat on a second axis when asked: inline SVG, no chart library. The ranges are
 * the last month, three months, year, or everything. Someone who weighs in mornings and evenings both gets
 * Mornings | Evenings, which the weigh-in list's averages follow too.
 */
@Component({
  selector: 'app-body-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.6rem; }
    .seg { display: inline-flex; gap: 0.15rem; padding: 0.18rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); }
    .seg button { min-width: 2.75rem; min-height: 34px; padding: 0 0.6rem; border-radius: 999px; background: transparent; color: var(--text-muted); font-weight: 600; font-size: 0.8rem; }
    .seg button[aria-pressed="true"] { background: var(--surface); color: var(--text); box-shadow: inset 0 0 0 1px var(--border); }
    .fat { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 34px; padding: 0 0.75rem; border-radius: 999px; border: 1px solid var(--border);
      background: transparent; color: var(--text-muted); font-size: 0.8rem; font-weight: 600; }
    .fat i { width: 0.7rem; height: 0.18rem; border-radius: 2px; background: #f59e0b; opacity: 0.45; }
    .fat[aria-pressed="true"] { color: var(--text); border-color: #f59e0b; }
    .fat[aria-pressed="true"] i { opacity: 1; }
    svg { display: block; width: 100%; height: auto; overflow: visible; touch-action: pan-y; }
    .grid line { stroke: var(--border); stroke-width: 0.6; opacity: 0.45; }
    .lab { fill: var(--text-muted); font-size: 9px; font-variant-numeric: tabular-nums; }
    .lab.r { fill: #f59e0b; }
    .w { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .area { fill: url(#bodyFill); }
    .f { fill: none; stroke: #f59e0b; stroke-width: 1.4; stroke-dasharray: 3 3; stroke-linejoin: round; opacity: 0.85; }
    .dot { fill: var(--accent); }
    .last { fill: var(--accent); stroke: var(--surface); stroke-width: 2; }
    .pick line { stroke: var(--text-muted); stroke-width: 0.8; stroke-dasharray: 2 2; }
    .pick circle { fill: var(--text); stroke: var(--accent); stroke-width: 2; }
    .chosen line { stroke: var(--accent); stroke-width: 1; opacity: 0.7; }
    .chosen circle { fill: var(--surface); stroke: var(--accent); stroke-width: 2.5; }
    svg.tappable { cursor: pointer; }
    .tip { display: flex; justify-content: space-between; gap: 0.5rem; font-size: 0.8rem; color: var(--text-muted); min-height: 1.3rem; margin-top: 0.3rem; font-variant-numeric: tabular-nums; }
    .tip strong { color: var(--text); font-weight: 600; }
    .few { font-size: 0.85rem; color: var(--text-muted); padding: 1.6rem 0.5rem; text-align: center; }
  `],
  template: `
    <div class="bar">
      <div class="seg" role="group" aria-label="How far back">
        @for (r of ranges; track r.key) {
          <button type="button" [attr.aria-pressed]="range() === r.key" (click)="setRange(r.key)">{{ r.key }}</button>
        }
      </div>
      @if (bothTimes()) {
        <div class="seg" role="group" aria-label="Which weigh-ins">
          <button type="button" [attr.aria-pressed]="time() === 'morning'" (click)="setTime('morning')">Mornings</button>
          <button type="button" [attr.aria-pressed]="time() === 'evening'" (click)="setTime('evening')">Evenings</button>
        </div>
      }
      @if (hasFat()) {
        <button type="button" class="fat" [attr.aria-pressed]="showFat()" (click)="showFat.set(!showFat())"><i></i>Body fat</button>
      }
    </div>

    @if (shown().length < 2) {
      <p class="few">{{ shown().length ? 'One weigh-in so far in this range. The line starts with the next.' : 'No weigh-ins in this range.' }}</p>
    } @else {
      <svg [attr.viewBox]="'0 0 ' + width + ' ' + height" role="img" [attr.aria-label]="label()"
           class="tappable" (pointermove)="hover($event)" (pointerdown)="hover($event)" (pointerleave)="picked.set(null)" (click)="choose($event)">
        <defs>
          <linearGradient id="bodyFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style="stop-color: var(--accent); stop-opacity: 0.22" />
            <stop offset="1" style="stop-color: var(--accent); stop-opacity: 0" />
          </linearGradient>
        </defs>
        <g [attr.transform]="'translate(' + pad.left + ',' + pad.top + ')'">
          <g class="grid">
            @for (t of weightAxis().ticks; track t) {
              <line x1="0" [attr.x2]="plotW" [attr.y1]="yOf(t)" [attr.y2]="yOf(t)" />
            }
          </g>
          @for (t of weightAxis().ticks; track t) {
            <text class="lab" x="-6" [attr.y]="yOf(t) + 3" text-anchor="end">{{ tickText(t) }}</text>
          }
          @if (showFat() && fatAxis(); as fa) {
            @for (t of fa.ticks; track t) {
              <text class="lab r" [attr.x]="plotW + 6" [attr.y]="plotH - ((t - fa.min) / (fa.max - fa.min)) * plotH + 3">{{ t }}%</text>
            }
          }
          @for (x of xLabels(); track x.x) {
            <text class="lab" [attr.x]="x.x" [attr.y]="plotH + 15" [attr.text-anchor]="x.anchor">{{ x.text }}</text>
          }
          <path class="area" [attr.d]="areaPath()" />
          <path class="w" [attr.d]="weightPath()" />
          @if (showFat()) { <path class="f" [attr.d]="fatPath()" /> }
          @if (weightPoints().length <= 40) {
            @for (p of weightPoints(); track p.at) { <circle class="dot" [attr.cx]="p.x" [attr.cy]="p.y" r="1.8" /> }
          }
          @if (lastPoint(); as p) { <circle class="last" [attr.cx]="p.x" [attr.cy]="p.y" r="4" /> }
          @if (chosenPoint(); as p) {
            <g class="chosen">
              <line [attr.x1]="p.x" [attr.x2]="p.x" y1="0" [attr.y2]="plotH" />
              <circle [attr.cx]="p.x" [attr.cy]="p.y" r="5" />
            </g>
          }
          @if (picked(); as p) {
            <g class="pick">
              <line [attr.x1]="p.x" [attr.x2]="p.x" y1="0" [attr.y2]="plotH" />
              <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4" />
            </g>
          }
        </g>
      </svg>
      <div class="tip" aria-live="polite">
        @if (picked(); as p) {
          <span>{{ day(p.at) }}</span>
          <span><strong>{{ weight(p.value) }}</strong>@if (fatAt(p.at); as f) { · {{ f }}% fat }</span>
        } @else {
          <span>{{ first() }} – now{{ only() ? (only() === 'morning' ? ', mornings' : ', evenings') : '' }}</span>
          <span>Tap the line to see that day</span>
        }
      </div>
    }
  `,
})
export class BodyChartComponent {
  readonly readings = input.required<Reading[]>();
  readonly unit = input.required<Unit>();
  /** The weigh-in the page is showing, if not the latest: marked on the line. */
  readonly selectedAt = input<string | null>(null);
  /** A tap on the line: the weigh-in nearest it, by id, for the page to show. */
  readonly chosen = output<number>();
  /** Mornings or evenings, for someone who weighs in at both: shared with the weigh-in list. */
  readonly time = model<WeighTime>('morning');

  readonly ranges = CHART_RANGES;
  readonly width = W;
  readonly height = H;
  readonly pad = PAD;
  readonly plotW = W - PAD.left - PAD.right;
  readonly plotH = H - PAD.top - PAD.bottom;

  readonly range = signal<ChartRange>(this.savedRange());
  readonly showFat = signal(false);
  readonly picked = signal<ChartPoint | null>(null);

  private readonly drawn = computed(() => {
    const days = CHART_RANGES.find((r) => r.key === this.range())!.days;
    return chartReadings(inRange(this.readings(), days), this.time());
  });
  readonly shown = computed(() => this.drawn().readings);
  /** Weighing in mornings and evenings: the line is one of them. */
  readonly only = computed(() => this.drawn().only);
  /** Over all the weigh-ins, not the range, so the switch doesn't come and go with 1M / 3M. */
  readonly bothTimes = computed(() => weighsBothTimes(this.readings()));
  private readonly span = computed(() => {
    const rs = this.shown();
    const days = CHART_RANGES.find((r) => r.key === this.range())!.days;
    const to = Date.now();
    const from = days ? to - days * 86_400_000 : (rs.length ? Date.parse(rs[0].at) : to - 86_400_000);
    return { from, to };
  });
  readonly hasFat = computed(() => this.readings().some((r) => r.metrics?.bodyFatPct != null));

  /** The weight axis, in the person's unit. */
  readonly weightAxis = computed(() => axisFor(this.shown().map((r) => inUnit(r.weightKg, this.unit())), this.unit() === 'lb' ? 4 : 2));
  readonly fatAxis = computed(() => {
    const v = this.shown().map((r) => r.metrics?.bodyFatPct).filter((x): x is number => x != null);
    return v.length ? axisFor(v, 4) : null;
  });

  readonly weightPoints = computed(() => {
    const { from, to } = this.span();
    return chartPoints(this.shown(), (r) => inUnit(r.weightKg, this.unit()), this.weightAxis(), from, to, this.plotW, this.plotH);
  });
  readonly weightPath = computed(() => pathOf(this.weightPoints()));
  readonly areaPath = computed(() => {
    const p = this.weightPoints();
    return p.length ? `${pathOf(p)} L${p[p.length - 1].x},${this.plotH} L${p[0].x},${this.plotH} Z` : '';
  });
  readonly fatPath = computed(() => {
    const fa = this.fatAxis();
    if (!fa) return '';
    const { from, to } = this.span();
    return pathOf(chartPoints(this.shown(), (r) => r.metrics?.bodyFatPct ?? null, fa, from, to, this.plotW, this.plotH));
  });
  readonly lastPoint = computed(() => this.weightPoints().at(-1) ?? null);
  readonly chosenPoint = computed(() => { const at = this.selectedAt(); return at ? this.weightPoints().find((p) => p.at === at) ?? null : null; });

  /** Dates under the plot: the start, the middle and the end. */
  readonly xLabels = computed(() => {
    const { from, to } = this.span();
    const fmt = (t: number) => {
      const d = new Date(t);
      const long = to - from > 400 * 86_400_000;
      return d.toLocaleDateString('en-US', long ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' });
    };
    return [
      { x: 0, text: fmt(from), anchor: 'start' },
      { x: this.plotW / 2, text: fmt((from + to) / 2), anchor: 'middle' },
      { x: this.plotW, text: fmt(to), anchor: 'end' },
    ];
  });

  readonly label = computed(() => {
    const rs = this.shown();
    if (rs.length < 2) return 'Weight';
    const u = this.unit();
    return `Weight from ${weightText(rs[0].weightKg, u)} on ${dayText(rs[0].at)} to ${weightText(rs[rs.length - 1].weightKg, u)} on ${dayText(rs[rs.length - 1].at)}`;
  });
  readonly first = computed(() => { const r = this.shown()[0]; return r ? dayText(r.at) : ''; });

  yOf(v: number): number {
    const a = this.weightAxis();
    return this.plotH - ((v - a.min) / (a.max - a.min)) * this.plotH;
  }
  tickText(t: number): string { return Number.isInteger(t) ? String(t) : t.toFixed(1); }
  weight(v: number): string { return `${v.toFixed(1)} ${this.unit()}`; }
  day(at: string): string { return dayText(at); }
  fatAt(at: string): string | null {
    const f = this.shown().find((r) => r.at === at)?.metrics?.bodyFatPct;
    return f == null ? null : f.toFixed(1);
  }

  setRange(r: ChartRange): void {
    this.range.set(r);
    this.picked.set(null);
    try { localStorage.setItem(RANGE_KEY, r); } catch { /* private mode */ }
  }

  setTime(t: WeighTime): void {
    this.time.set(t);
    this.picked.set(null);
    try { localStorage.setItem(TIME_KEY, t); } catch { /* private mode */ }
  }

  /** The weigh-in nearest the finger or pointer. */
  hover(e: PointerEvent): void { this.picked.set(this.nearest(e)); }

  /** A tap or click: the whole page shows that weigh-in. */
  choose(e: MouseEvent): void {
    const p = this.nearest(e);
    const r = p && this.shown().find((x) => x.at === p.at);
    if (r) this.chosen.emit(r.id);
  }

  private nearest(e: MouseEvent): ChartPoint | null {
    const svg = e.currentTarget as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W - PAD.left;
    let best: ChartPoint | null = null;
    for (const p of this.weightPoints()) if (!best || Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    return best;
  }

  private savedRange(): ChartRange {
    try {
      const r = localStorage.getItem(RANGE_KEY);
      if (CHART_RANGES.some((x) => x.key === r)) return r as ChartRange;
    } catch { /* private mode */ }
    return '3M';
  }
}
