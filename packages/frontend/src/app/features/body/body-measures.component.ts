import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  COMPARE_WITH, MEASURES, RANGE_WORDS, compareReading, heightText, measureGuide, measureText, rangeBar, rangeLabel, rangeOf, shortChange, sparkline, whenText,
  type CompareWith, type MeasureKey, type Person, type Range, type Reading, type Solidity,
} from './body-logic';

const COMPARE_KEY = 'homehub.body.compare';

/**
 * A weigh-in's 13 measures on the Body page, in one list: each with its value and how it moved since the weigh-in
 * before, about a week before or about a month before (the person picks, remembered on this device). Green is
 * the better way (less fat, more muscle), amber the other; weight is neither. A coloured dot says how solid each
 * is (measured, a formula, an estimate or a rough one). Tapping one opens its month as a small line, its usual
 * range where there is one (or what a good number is, where there is none), and what it is.
 */
@Component({
  selector: 'app-body-measures',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .card { padding: 0.95rem 1rem 0.4rem; margin-bottom: 0.9rem; border-radius: 14px; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.3rem; }
    h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0; font-weight: 600; }
    .seg { display: flex; padding: 3px; border-radius: 999px; background: var(--bg); }
    .seg button { min-height: 34px; padding: 0 0.8rem; border-radius: 999px; background: none; color: var(--text-muted); font-size: 0.8rem; font-weight: 650; }
    .seg button[aria-pressed="true"] { background: var(--accent); color: #fff; }
    .since { font-size: 0.8rem; color: var(--text-muted); margin: 0 0 0.2rem; }
    .note { font-size: 0.85rem; color: var(--text-muted); line-height: 1.5; padding: 0.75rem 0.9rem; border-radius: 12px; background: var(--bg); margin: 0 0 0.9rem; }

    ul { list-style: none; margin: 0; padding: 0; }
    li + li { border-top: 1px solid var(--border); }
    .m { width: 100%; display: grid; grid-template-columns: 0.75rem minmax(0, 1fr) auto 3.9rem; align-items: center; gap: 0.5rem; min-height: 48px;
      padding: 0.2rem 0; background: none; color: var(--text); text-align: left; font-size: 0.95rem; border-radius: 0; }
    .m .l { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .m .v { font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
    .m .c { font-size: 0.82rem; font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; color: var(--text-muted); }
    .m .c.good { color: #4ade80; }
    .m .c.bad { color: #fbbf24; }
    .dot { width: 8px; height: 8px; border-radius: 50%; }
    .dot.Measured { background: #4ade80; } .dot.Formula { background: #60a5fa; } .dot.Estimate { background: #a78bfa; } .dot.Rough { background: #fbbf24; }
    .sol.Measured { color: #86efac; } .sol.Formula { color: #93c5fd; } .sol.Estimate { color: #c4b5fd; } .sol.Rough { color: #fcd34d; }

    .open { padding: 0 0 0.8rem 1.25rem; }
    .spark { display: block; width: 100%; height: 52px; overflow: visible; }
    .spark polyline { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
    .spark circle { fill: var(--surface); stroke: var(--text); stroke-width: 2; vector-effect: non-scaling-stroke; }
    .ends { display: flex; justify-content: space-between; font-size: 0.72rem; color: var(--text-muted); margin-top: 0.15rem; }
    .rbar { position: relative; height: 6px; border-radius: 3px; background: var(--bg); margin: 0.7rem 0 0.3rem; }
    .rbar .band { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: color-mix(in srgb, var(--green) 45%, transparent); }
    .rbar .mark { position: absolute; top: -4px; width: 4px; height: 14px; margin-left: -2px; border-radius: 2px; background: var(--text); box-shadow: 0 0 0 2px var(--surface); }
    .r { display: flex; justify-content: space-between; gap: 0.4rem; font-size: 0.75rem; color: var(--text-muted); }
    .r.out { color: #fbbf24; }
    .guide { font-size: 0.84rem; line-height: 1.45; margin: 0.6rem 0 0; }
    .about { font-size: 0.84rem; color: var(--text-muted); line-height: 1.45; margin: 0.55rem 0 0; }
    .about b { font-weight: 650; }

    .key { display: flex; flex-wrap: wrap; gap: 0.25rem 0.9rem; padding: 0.6rem 0 0.5rem; border-top: 1px solid var(--border); font-size: 0.74rem; color: var(--text-muted); }
    .key span { display: inline-flex; align-items: center; gap: 0.35rem; }
    .fine { font-size: 0.78rem; color: var(--text-muted); line-height: 1.5; margin: 0 0 0.5rem; }
  `],
  template: `
    @let p = person();
    @let r = latest();
    @if (r.metrics?.bodyFatPct == null) {
      <p class="note">{{ before() ? 'This' : 'The last' }} weigh-in has weight only: the scale needs bare, dry feet on its metal pads to measure body fat.</p>
    }
    <section class="card" aria-labelledby="measures-title">
      <div class="top">
        <h2 id="measures-title">Measures</h2>
        <div class="seg" role="group" aria-label="Compare with">
          @for (c of compares; track c.key) {
            <button type="button" [attr.aria-pressed]="mode() === c.key" (click)="setMode(c.key)" [attr.aria-label]="'Compare with ' + c.words">{{ c.label }}</button>
          }
        </div>
      </div>
      <p class="since">{{ since() }}</p>
      <ul>
        @for (m of rows(); track m.key) {
          <li>
            <button type="button" class="m" [attr.aria-expanded]="open() === m.key" (click)="open.set(open() === m.key ? null : m.key)"
                    [attr.aria-label]="m.label + ' ' + m.value + (m.change ? ', ' + m.change.text + ' since ' + sinceWords() : '')">
              <span class="dot" [class]="m.solidity" aria-hidden="true"></span>
              <span class="l">{{ m.label }}</span>
              <span class="v">{{ m.value }}</span>
              <span class="c" [class.good]="m.change?.better === true" [class.bad]="m.change?.better === false">{{ m.change?.text ?? '–' }}</span>
            </button>
            @if (open() === m.key) {
              <div class="open">
                @if (spark(m.key); as s) {
                  <svg class="spark" viewBox="0 0 300 48" preserveAspectRatio="none" role="img" [attr.aria-label]="m.label + ' over the month to ' + s.to">
                    <polyline [attr.points]="s.points" />
                    <circle [attr.cx]="s.x" [attr.cy]="s.y" r="4" />
                  </svg>
                  <div class="ends"><span>{{ s.from }}</span><span>{{ s.to }}</span></div>
                }
                @if (range(m.key, p); as rg) {
                  @if (bar(m.key, r, rg); as b) {
                    <div class="rbar" role="img" [attr.aria-label]="words(b.where) + ': ' + rangeText(m.key, rg, p)">
                      <span class="band" [style.left.%]="b.start" [style.width.%]="b.end - b.start"></span>
                      <span class="mark" [style.left.%]="b.marker"></span>
                    </div>
                    <div class="r" [class.out]="b.where !== 'within'"><span>{{ words(b.where) }}</span><span>{{ rangeText(m.key, rg, p) }}</span></div>
                  }
                } @else if (guide(m.key, r, p); as g) {
                  <p class="guide">{{ g }}</p>
                }
                <p class="about"><b class="sol" [class]="m.solidity">{{ m.solidity }}.</b> {{ m.about }}</p>
              </div>
            }
          </li>
        }
      </ul>
      <div class="key" aria-hidden="true">
        @for (s of solidities; track s) { <span><span class="dot" [class]="s"></span>{{ s }}</span> }
      </div>
      <p class="fine">Worked out from {{ p.name }}’s profile: {{ p.sex === 'female' ? 'female' : 'male' }}, {{ p.age }}, {{ height(p) }}{{ p.athlete ? ', athlete' : '' }}.
        Only weight is measured directly. The rest are estimates that won’t match the Renpho app exactly; they’re best for seeing how things move over weeks.</p>
    </section>
  `,
})
export class BodyMeasuresComponent {
  readonly person = input.required<Person>();
  /** The weigh-in shown: the latest, or one picked. */
  readonly latest = input.required<Reading>();
  /** All of the person's weigh-ins, oldest first, for comparing and the month's line. */
  readonly readings = input<readonly Reading[]>([]);
  /** Showing an earlier weigh-in. */
  readonly before = input(false);

  readonly compares = COMPARE_WITH;
  readonly solidities: Solidity[] = ['Measured', 'Formula', 'Estimate', 'Rough'];
  readonly open = signal<MeasureKey | null>(null);
  readonly mode = signal<CompareWith>(this.savedMode());

  readonly against = computed(() => compareReading(this.readings(), this.latest().id, this.mode()));
  readonly rows = computed(() => {
    const r = this.latest();
    const then = this.against();
    const unit = this.person().unit;
    return MEASURES.map((m) => ({ ...m, value: measureText(m.key, r, unit), change: then ? shortChange(m.key, r, then, unit) : null }));
  });
  /** "Since yesterday, 7:02 am": lower case for the words that start a sentence. */
  readonly sinceWords = computed(() => {
    const t = this.against();
    return t ? whenText(t.at).replace(/^(This|Last|Yesterday|Tonight)/, (w) => w.toLowerCase()) : '';
  });
  readonly since = computed(() => this.against() ? `Change since ${this.sinceWords()}` : 'Nothing earlier to compare with');

  setMode(m: CompareWith): void {
    this.mode.set(m);
    try { localStorage.setItem(COMPARE_KEY, m); } catch { /* private mode */ }
  }
  private savedMode(): CompareWith {
    try { const v = localStorage.getItem(COMPARE_KEY); return v === 'week' || v === 'month' ? v : 'last'; } catch { return 'last'; }
  }

  spark(key: MeasureKey) { return sparkline(this.readings(), key, this.latest().id); }
  range(key: MeasureKey, p: Person): Range | null { return rangeOf(key, p.ranges); }
  rangeText(key: MeasureKey, rg: Range, p: Person): string { return rangeLabel(key, rg, p.unit); }
  guide(key: MeasureKey, r: Reading, p: Person): string | null { return measureGuide(key, r, p); }
  bar(key: MeasureKey, r: Reading, rg: Range) {
    const v = key === 'weight' ? r.weightKg : r.metrics?.[key];
    return v == null ? null : rangeBar(v, rg);
  }
  words(where: 'below' | 'within' | 'above'): string { return RANGE_WORDS[where]; }
  height(p: Person): string { return heightText(p.heightCm, p.unit); }
}
