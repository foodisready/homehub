import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { clockText, dayInMonthText, historyGroups, isMorning, weightText, type HistoryGroup, type Person, type Reading, type Unit, type WeighTime } from './body-logic';

/**
 * The Body page's weigh-in list, folded: the last 8 weeks by week, the last 12 months by month, older by year
 * (historyGroups). A week opens to its weigh-ins by day, a month to a row per day (Morning and Evening columns
 * when both are weighed), a year to its months. Tapping a weigh-in shows it at the top of the page.
 */
@Component({
  selector: 'app-body-history',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .card { padding: 1.05rem 1.15rem; margin-bottom: 0.9rem; border-radius: 14px; }
    .card h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.7rem; font-weight: 600; }
    .tap-hint { font-size: 0.8rem; color: var(--text-muted); margin: -0.35rem 0 0.5rem; }

    .weeks { list-style: none; margin: 0; padding: 0; }
    .wk + .wk { border-top: 1px solid var(--border); }
    .wk-head { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto 1rem; align-items: center; gap: 0.6rem; min-height: 56px;
      padding: 0.35rem 0; background: none; border-radius: 0; color: var(--text); text-align: left; }
    .wk-head .wl { font-weight: 650; font-size: 0.95rem; }
    .wk-head .wl small, .wk-head .wa small { display: block; font-weight: 400; color: var(--text-muted); font-size: 0.78rem; margin-top: 0.1rem; }
    .wk-head .wa { text-align: right; font-weight: 650; font-variant-numeric: tabular-nums; }
    .wk-head .chev { width: 1rem; height: 1rem; fill: none; stroke: var(--text-muted); stroke-width: 2; transition: transform 0.15s; }
    .wk-head[aria-expanded="true"] .chev { transform: rotate(180deg); }
    .wk-in { list-style: none; margin: 0 0 0.4rem; padding: 0 0 0 0.6rem; border-left: 2px solid var(--border); }
    .wk-in .wk + .wk { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .wk-in .wk-head { min-height: 50px; }
    .wk-in .wk-head .wl { font-size: 0.9rem; }
    .dr { display: grid; grid-template-columns: 3.6rem minmax(0, 1fr) auto; align-items: center; gap: 0.4rem; min-height: 52px; padding: 0.2rem 0; }
    .dr.two { grid-template-columns: 3.6rem minmax(0, 1fr) minmax(0, 1fr) auto; }
    .dr.cols { min-height: 0; padding: 0.3rem 0 0.1rem; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); font-weight: 600; }
    .dr.cols span:empty { visibility: hidden; }
    .dr .more-gap { width: 44px; }
    .dr + .dr, .dr-acts + .dr { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .dr .dl { font-size: 0.85rem; font-weight: 600; }
    .dr .chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    .dr .chips button { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 40px; padding: 0 0.65rem; border-radius: 999px; line-height: 1; white-space: nowrap;
      background: var(--bg); border: 1px solid transparent; color: var(--text); font-weight: 650; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
    .dr .chips button small { color: var(--text-muted); font-weight: 400; font-size: 0.75rem; }
    .dr .chips button[aria-pressed="true"] { border-color: color-mix(in srgb, var(--accent) 60%, transparent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
    .dr-acts { padding: 0 0 0.6rem; }
    .dr-acts div { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; padding-top: 0.4rem; font-size: 0.85rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .dr-acts button { min-height: 40px; padding: 0 1rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .dr-acts button.del { color: #f87171; }
    .hist { list-style: none; margin: 0 0 0.4rem; padding: 0 0 0 0.6rem; border-left: 2px solid var(--border); }
    .h + .h { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .h.newday + .h.newday, .h + .h.newday { border-top-color: var(--border); }
    .h-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.25rem; min-height: 52px; }
    .pick { display: grid; grid-template-columns: 6.6rem minmax(0, 1fr); align-items: center; gap: 0.5rem; min-height: 48px; padding: 0.2rem 0.5rem;
      margin-left: -0.5rem; background: none; border-radius: 10px; color: var(--text); text-align: left; font-size: 0.95rem; }
    .pick:hover { background: var(--bg); }
    .pick[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
    .h-row .t { color: var(--text-muted); font-size: 0.82rem; font-variant-numeric: tabular-nums; line-height: 1.3; }
    .h-row .t b { display: block; color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .h-row .wt { font-weight: 650; font-variant-numeric: tabular-nums; }
    .h-row .wt small { color: var(--text-muted); font-weight: 400; margin-left: 0.45rem; font-size: 0.82rem; }
    .more-btn { width: 44px; height: 44px; padding: 0; border-radius: 50%; background: transparent; color: var(--text-muted); font-size: 1.2rem; line-height: 1; }
    .more-btn:hover { background: var(--bg); color: var(--text); }
    .acts { display: flex; gap: 0.5rem; justify-content: flex-end; padding: 0 0 0.6rem; }
    .acts button { min-height: 40px; padding: 0 1rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .acts button.del { color: #f87171; }
  `],
  template: `
    @let p = person();
    <section class="card" aria-label="Weigh-ins">
      <h2>Weigh-ins</h2>
      @if (readings().length > 1) { <p class="tap-hint">Tap a weigh-in to see it: the date bar at the top says which one is shown.</p> }
      <ul class="weeks">
        @for (g of groups(); track g.key) {
          <ng-container [ngTemplateOutlet]="groupTpl" [ngTemplateOutletContext]="{ $implicit: g, p: p }" />
        }
      </ul>

      <ng-template #chip let-r let-d="d" let-p="p" let-time="time">
        <button type="button" [attr.aria-pressed]="shownId() === r.id" (click)="pick(r.id)"
                [attr.aria-label]="'Show ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)">{{ num(r.weightKg, p.unit) }}@if (time) {<small>{{ clock(r.at) }}</small>}</button>
      </ng-template>

      <ng-template #groupTpl let-g let-p="p">
        @let isOpen = groupOpen(g.key);
        <li class="wk">
          <button type="button" class="wk-head" [attr.aria-expanded]="isOpen" (click)="toggleGroup(g.key)" [attr.aria-label]="groupLabel(g, p.unit)">
            <span class="wl">{{ g.label }}<small>{{ count(g.readings.length) }}</small></span>
            <span class="wa">{{ weight(g.avgKg, p.unit) }}<small>{{ avgWord(g) }}@if (g.avgFatPct != null) {{{ avgWord(g) ? ' · ' : '' }}{{ g.avgFatPct.toFixed(1) }}% fat}</small></span>
            <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          @if (isOpen) {
            @if (g.kind === 'year') {
              <ul class="wk-in">
                @for (m of g.months; track m.key) {
                  <ng-container [ngTemplateOutlet]="groupTpl" [ngTemplateOutletContext]="{ $implicit: m, p: p }" />
                }
              </ul>
            } @else if (g.kind === 'month') {
              @let two = bothTimes(g);
              <ul class="hist">
                @if (two) { <li class="dr two cols" aria-hidden="true"><span></span><span>Morning</span><span>Evening</span><span class="more-gap"></span></li> }
                @for (d of g.days; track d.day) {
                  <li class="dr" [class.two]="two">
                    <span class="dl">{{ dayInMonth(d.readings[0].at) }}</span>
                    @if (two) {
                      <span class="chips">@for (r of part(d.readings, true); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: false }" /> }</span>
                      <span class="chips">@for (r of part(d.readings, false); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: false }" /> }</span>
                    } @else {
                      <span class="chips">@for (r of d.readings.slice().reverse(); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: true }" /> }</span>
                    }
                    @if (p.canEdit) {
                      <button type="button" class="more-btn" [attr.aria-expanded]="actingDay() === g.key + d.day" [attr.aria-label]="'Options for ' + d.day"
                              (click)="actingDay.set(actingDay() === g.key + d.day ? null : g.key + d.day)">⋯</button>
                    } @else { <span class="more-gap"></span> }
                  </li>
                  @if (actingDay() === g.key + d.day) {
                    <li class="dr-acts">
                      @for (r of d.readings.slice().reverse(); track r.id) {
                        <div><span>{{ clock(r.at) }} · {{ weight(r.weightKg, p.unit) }}</span>
                          <button type="button" (click)="act(r, 'notMe')">Not {{ p.id === meId() ? 'me' : p.name }}</button>
                          <button type="button" class="del" (click)="act(r, 'remove')">Delete</button></div>
                      }
                    </li>
                  }
                }
              </ul>
            } @else {
              <ul class="hist">
                @for (d of g.days; track d.day) {
                  @for (r of d.readings; track r.id; let first = $first) {
                    <li class="h" [class.newday]="first">
                      <div class="h-row">
                        <button type="button" class="pick" [attr.aria-pressed]="shownId() === r.id" (click)="pick(r.id)"
                                [attr.aria-label]="'Show ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)">
                          <span class="t">@if (first) {<b>{{ d.day }}</b>}{{ clock(r.at) }}</span>
                          <span class="wt">{{ weight(r.weightKg, p.unit) }}@if (r.metrics?.bodyFatPct != null) {<small>{{ r.metrics!.bodyFatPct!.toFixed(1) }}% fat</small>}</span>
                        </button>
                        @if (p.canEdit) {
                          <button type="button" class="more-btn" [attr.aria-expanded]="acting() === r.id" [attr.aria-label]="'Options for ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)"
                                  (click)="acting.set(acting() === r.id ? null : r.id)">⋯</button>
                        }
                      </div>
                      @if (acting() === r.id) {
                        <div class="acts">
                          <button type="button" (click)="act(r, 'notMe')">Not {{ p.id === meId() ? 'me' : p.name }}</button>
                          <button type="button" class="del" (click)="act(r, 'remove')">Delete</button>
                        </div>
                      }
                    </li>
                  }
                }
              </ul>
            }
          }
        </li>
      </ng-template>
    </section>
  `,
})
export class BodyHistoryComponent {
  readonly person = input.required<Person>();
  readonly readings = input.required<Reading[]>();
  /** The signed-in person's own profile, for "Not me". */
  readonly meId = input<number | null>(null);
  /** The weigh-in shown at the top of the page: highlighted here. */
  readonly shownId = input<number | null>(null);
  /** Mornings or evenings (the chart's switch): which the averages are of, for someone who weighs in at both. */
  readonly time = input<WeighTime>('morning');
  readonly picked = output<number>();
  readonly notMe = output<Reading>();
  readonly removed = output<Reading>();

  readonly acting = signal<number | null>(null);
  /** The day whose weigh-ins' options are open, in a month's rows. */
  readonly actingDay = signal<string | null>(null);
  /** Rows opened or closed by hand; the others follow the default (only the newest open). */
  readonly groupToggles = signal<ReadonlyMap<string, boolean>>(new Map());
  readonly groups = computed(() => historyGroups(this.readings(), new Date(), this.time()));

  constructor() {
    // Another person: their own rows, folded as at first.
    effect(() => { this.person().id; untracked(() => { this.groupToggles.set(new Map()); this.acting.set(null); this.actingDay.set(null); }); });
    // A weigh-in picked (here or on the chart): open the rows it's folded in, so it shows highlighted.
    effect(() => {
      const id = this.shownId();
      untracked(() => {
        if (id == null) return;
        const has = (g: HistoryGroup) => g.readings.some((r) => r.id === id);
        const g = this.groups().find(has);
        for (const k of [g?.key, g?.months.find(has)?.key]) if (k && !this.groupOpen(k)) this.toggleGroup(k);
      });
    });
  }

  pick(id: number): void { this.acting.set(null); this.actingDay.set(null); this.picked.emit(id); }
  act(r: Reading, what: 'notMe' | 'remove'): void {
    this.acting.set(null);
    this.actingDay.set(null);
    (what === 'notMe' ? this.notMe : this.removed).emit(r);
  }

  groupOpen(key: string): boolean {
    return this.groupToggles().get(key) ?? key === this.groups()[0]?.key;
  }
  toggleGroup(key: string): void {
    const m = new Map(this.groupToggles());
    m.set(key, !this.groupOpen(key));
    this.groupToggles.set(m);
  }

  weight(kg: number, unit: Unit): string { return weightText(kg, unit); }
  num(kg: number, unit: Unit): string { return weightText(kg, unit).split(' ')[0]; }
  clock(at: string): string { return clockText(new Date(at)); }
  /** Under a row's weight: "average", "morning average", "evening average", or nothing for a single weigh-in. */
  avgWord(g: HistoryGroup): string { return g.readings.length < 2 ? '' : g.averageOf ? `${g.averageOf} average` : 'average'; }
  groupLabel(g: HistoryGroup, unit: Unit): string {
    const fat = g.avgFatPct != null ? `, ${g.avgFatPct.toFixed(1)}% body fat` : '';
    return `${g.label}: ${this.count(g.readings.length)}, ${this.avgWord(g) || 'weight'} ${this.weight(g.avgKg, unit)}${fat}`;
  }
  /** A month with mornings and evenings both: its days show them in two columns. */
  bothTimes(g: HistoryGroup): boolean { const m = g.readings.filter((r) => isMorning(r.at)).length; return m > 0 && m < g.readings.length; }
  /** A day's mornings or evenings, earliest first. */
  part(rs: Reading[], morning: boolean): Reading[] { return rs.filter((r) => isMorning(r.at) === morning).reverse(); }
  dayInMonth(at: string): string { return dayInMonthText(at); }
  count(n: number): string { return `${n} weigh-in${n === 1 ? '' : 's'}`; }
}
