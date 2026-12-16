import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import {
  MEASURES, RANGE_WORDS, againstText, heightText, measureChange, measureText, rangeBar,
  type MeasureKey, type Person, type Range, type Reading, type Unit,
} from './body-logic';

const ALL_KEY = 'homehub.body.allMeasures';

interface Tile { key: MeasureKey; label: string; range?: keyof Person['ranges'] }
const TILES: Tile[] = [
  { key: 'bodyFatPct', label: 'Body fat', range: 'bodyFatPct' },
  { key: 'muscleKg', label: 'Muscle mass' },
  { key: 'waterPct', label: 'Body water', range: 'waterPct' },
  { key: 'bmi', label: 'BMI', range: 'bmi' },
];

/**
 * A weigh-in's measures on the Body page: four key ones as tiles, with their usual range and how they moved in
 * a month, then all 13, each saying how solid it is (measured, a formula, an estimate or a rough one).
 */
@Component({
  selector: 'app-body-measures',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .card { padding: 1.05rem 1.15rem; margin-bottom: 0.9rem; border-radius: 14px; }
    .card h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.7rem; font-weight: 600; }
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; margin-bottom: 0.9rem; }
    .tile { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 0.85rem 0.9rem 0.8rem; min-width: 0; }
    .tile .l { font-size: 0.78rem; color: var(--text-muted); font-weight: 600; }
    .tile .v { font-size: 1.45rem; font-weight: 700; font-variant-numeric: tabular-nums; margin: 0.1rem 0 0.35rem; white-space: nowrap; }
    .rbar { position: relative; height: 6px; border-radius: 3px; background: var(--bg); margin: 0.35rem 0 0.3rem; }
    .rbar .band { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: color-mix(in srgb, var(--green) 45%, transparent); }
    .rbar .mark { position: absolute; top: -4px; width: 4px; height: 14px; margin-left: -2px; border-radius: 2px; background: var(--text); box-shadow: 0 0 0 2px var(--surface); }
    .tile .r { display: flex; justify-content: space-between; gap: 0.4rem; font-size: 0.72rem; color: var(--text-muted); line-height: 1.35; }
    .tile .r span:last-child { font-variant-numeric: tabular-nums; }
    .tile .r.out { color: #fbbf24; }
    .tile .c { font-size: 0.72rem; color: var(--text-muted); margin-top: 0.25rem; }

    .note { font-size: 0.85rem; color: var(--text-muted); line-height: 1.5; padding: 0.75rem 0.9rem; border-radius: 12px; background: var(--bg); margin: 0 0 0.9rem; }

    .measures { list-style: none; margin: 0; padding: 0; }
    .measures li { border-top: 1px solid var(--border); }
    .measures li:first-child { border-top: none; }
    .m { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 0.6rem; min-height: 48px;
      padding: 0.35rem 0; background: none; color: var(--text); text-align: left; font-size: 0.95rem; border-radius: 0; }
    .m .v { font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; }
    .m .chev { width: 0.9rem; height: 0.9rem; fill: none; stroke: var(--text-muted); stroke-width: 2; transition: transform 0.15s; }
    .m[aria-expanded="true"] .chev { transform: rotate(180deg); }
    .badge { display: inline-block; margin-left: 0.45rem; padding: 0.05rem 0.45rem; border-radius: 999px; font-size: 0.66rem; font-weight: 700; letter-spacing: 0.02em; vertical-align: 0.1em; }
    .badge.Measured { background: color-mix(in srgb, var(--green) 22%, transparent); color: #86efac; }
    .badge.Formula { background: color-mix(in srgb, var(--accent) 25%, transparent); color: #93c5fd; }
    .badge.Estimate { background: color-mix(in srgb, #a78bfa 22%, transparent); color: #c4b5fd; }
    .badge.Rough { background: color-mix(in srgb, #f59e0b 20%, transparent); color: #fcd34d; }
    .about { font-size: 0.84rem; color: var(--text-muted); line-height: 1.45; margin: -0.1rem 0 0.7rem; }
    .about b { color: var(--text); font-weight: 600; }
    .fold { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0; min-height: 44px;
      background: none; border-radius: 0; color: var(--text); text-align: left; }
    .fold h2 { margin: 0; }
    .fold .sub { display: block; font-size: 0.85rem; color: var(--text-muted); margin-top: 0.2rem; }
    .fold .chev { flex: none; width: 1rem; height: 1rem; fill: none; stroke: var(--text-muted); stroke-width: 2; transition: transform 0.15s; }
    .fold[aria-expanded="true"] .chev { transform: rotate(180deg); }
    .fold[aria-expanded="true"] { margin-bottom: 0.5rem; }
    .fine { font-size: 0.78rem; color: var(--text-muted); line-height: 1.5; margin: 0.8rem 0 0; }

  `],
  template: `
    @let p = person();
    @if (latest().metrics; as mt) {
      @if (mt.bodyFatPct == null) {
        <p class="note">{{ before() ? 'This' : 'The last' }} weigh-in has weight only: the scale needs bare, dry feet on its metal pads to measure body fat.</p>
      }
      <div class="tiles">
        @for (t of tiles; track t.key) {
          <div class="tile">
            <div class="l">{{ t.label }}</div>
            <div class="v">{{ measure(t.key, latest(), p.unit) }}</div>
            @if (t.range && rangeOf(p, t.range); as rg) {
              @if (bar(t.key, latest(), rg); as b) {
                <div class="rbar" role="img" [attr.aria-label]="words(b.where) + ': ' + rg[0] + ' to ' + rg[1]">
                  <span class="band" [style.left.%]="b.start" [style.width.%]="b.end - b.start"></span>
                  <span class="mark" [style.left.%]="b.marker"></span>
                </div>
                <div class="r" [class.out]="b.where !== 'within'"><span>{{ short(b.where) }}</span><span>{{ rg[0] }}–{{ rg[1] }}{{ t.key === 'bmi' ? '' : '%' }}</span></div>
              }
            }
            @if (monthAgo(); as m) {
              @if (tileChange(t.key, latest(), m, p.unit); as c) { <div class="c">{{ against(c) }}</div> }
            }
          </div>
        }
      </div>
    }

    <section class="card" aria-label="All measures">
      <button type="button" class="fold" [attr.aria-expanded]="allOpen()" aria-controls="body-all-measures" (click)="toggleAll()">
        <span><h2>All 13 measures</h2>@if (!allOpen()) {<span class="sub">Fat-free weight, protein, bone, resting calories, metabolic age and more</span>}</span>
        <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      @if (allOpen()) {
      <ul class="measures" id="body-all-measures">
        @for (m of measures; track m.key) {
          <li>
            <button type="button" class="m" [attr.aria-expanded]="open() === m.key" (click)="open.set(open() === m.key ? null : m.key)">
              <span>{{ m.label }}<span [class]="'badge ' + m.solidity">{{ m.solidity }}</span></span>
              <span class="v">{{ measure(m.key, latest(), p.unit) }}</span>
              <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            @if (open() === m.key) { <p class="about">{{ m.about }}</p> }
          </li>
        }
      </ul>
      <p class="fine">Worked out from {{ p.name }}’s profile: {{ p.sex === 'female' ? 'female' : 'male' }}, {{ p.age }}, {{ height(p) }}{{ p.athlete ? ', athlete' : '' }}.
        Only weight is measured directly. The rest are estimates that won’t match the Renpho app exactly; they’re best for seeing how things move over weeks.</p>
      }
    </section>
  `,
})
export class BodyMeasuresComponent {
  readonly person = input.required<Person>();
  readonly latest = input.required<Reading>();
  /** The weigh-in about a month before, for how each tile moved. */
  readonly monthAgo = input<Reading | null>(null);
  /** Showing an earlier weigh-in: "than a month before" it, not "ago". */
  readonly before = input(false);

  readonly tiles = TILES;
  readonly measures = MEASURES;
  readonly open = signal<MeasureKey | null>(null);
  /** The list of all 13, folded until opened; remembered on this device. */
  readonly allOpen = signal(this.saved());

  toggleAll(): void {
    this.allOpen.set(!this.allOpen());
    try { localStorage.setItem(ALL_KEY, this.allOpen() ? '1' : '0'); } catch { /* private mode */ }
  }
  private saved(): boolean { try { return localStorage.getItem(ALL_KEY) === '1'; } catch { return false; } }

  measure(key: MeasureKey, r: Reading, unit: Unit): string { return measureText(key, r, unit); }
  tileChange(key: MeasureKey, now: Reading, then: Reading, unit: Unit): string | null { return measureChange(key, now, then, unit); }
  rangeOf(p: Person, key: keyof Person['ranges']): Range { return p.ranges[key]; }
  bar(key: MeasureKey, r: Reading, rg: Range) {
    const v = key === 'weight' ? r.weightKg : r.metrics?.[key];
    return v == null ? null : rangeBar(v, rg);
  }
  words(where: 'below' | 'within' | 'above'): string { return RANGE_WORDS[where]; }
  short(where: 'below' | 'within' | 'above'): string { return where === 'within' ? 'In range' : where === 'below' ? 'Below range' : 'Above range'; }
  against(change: string): string { return againstText(change, this.before() ? 'a month before' : 'a month ago'); }
  height(p: Person): string { return heightText(p.heightCm, p.unit); }
}
