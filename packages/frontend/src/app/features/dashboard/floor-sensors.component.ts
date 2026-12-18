import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { Mark } from './floor-sensors-logic';

/** How long a door or window may be open before the map shows it as left open. */
export const LEFT_OPEN_MIN = 10;

/**
 * The alarm's doors and windows on the floor map (docs/FLOOR_MAP.md), over the picture: a small grey mark where one
 * is closed, orange with "Open" where it's open, red once it's been open LEFT_OPEN_MIN minutes. Tap one for its name.
 */
@Component({
  selector: 'app-floor-sensors',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { position: absolute; inset: 0; pointer-events: none; }
    .s { position: absolute; transform: translate(-50%, -50%); pointer-events: auto; display: flex; flex-direction: column; align-items: center;
      gap: 0.15rem; background: none; border: 0; padding: 0; min-width: 32px; min-height: 32px; justify-content: center; }
    .up { flex-direction: column-reverse; }
    .m { width: 1.5rem; height: 1.5rem; border-radius: 6px; display: grid; place-items: center; background: rgba(71, 85, 105, 0.75);
      color: #fff; border: 2px solid rgba(255, 255, 255, 0.85); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); }
    .m svg { width: 0.95rem; height: 0.95rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .open .m { background: #f97316; }
    .left .m { background: #dc2626; animation: pulse 1.6s ease-in-out infinite; }
    .chosen .m { outline: 3px solid var(--accent); outline-offset: 2px; }
    .stale .m { background: #64748b; border-style: dashed; }
    .t { font-size: 0.68rem; font-weight: 700; line-height: 1.2; padding: 0.05rem 0.4rem; border-radius: 999px; white-space: nowrap;
      background: rgba(15, 23, 42, 0.85); color: #fff; }
    .open .t { background: #c2410c; }
    .left .t { background: #b91c1c; }
    .warn { position: absolute; top: -4px; right: -4px; width: 10px; height: 10px; border-radius: 50%; background: #facc15; border: 1px solid #0f172a; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 6px rgba(220, 38, 38, 0.25); } }
    @media (prefers-reduced-motion: reduce) { .left .m { animation: none; } }
  `],
  template: `
    @for (s of marks(); track s.sensorId) {
      <button type="button" class="s" [class.open]="s.open" [class.left]="s.open && s.openMin !== null && s.openMin >= leftMin"
              [class.up]="s.y > 0.8" [class.chosen]="chosen() === s.sensorId" [class.stale]="s.stale" [style.left.%]="s.x * 100" [style.top.%]="s.y * 100"
              [attr.aria-label]="label(s)" (click)="$event.stopPropagation(); tapped.emit(s.sensorId)">
        <span class="m">
          @if (s.kind === 'door') {
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M4 21h16M14 12h.01"/></svg>
          } @else {
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1"/><path d="M12 4v16M4 12h16"/></svg>
          }
          @if (s.lowBattery || s.bypassed) { <span class="warn" aria-hidden="true"></span> }
        </span>
        @if (s.open || named() === s.sensorId || chosen() === s.sensorId) {
          <span class="t">{{ s.open ? (named() === s.sensorId || chosen() === s.sensorId ? s.name + ' · ' : '') + openText(s) : s.name }}</span>
        }
      </button>
    }
  `,
})
export class FloorSensorsComponent {
  readonly marks = input.required<Mark[]>();
  /** The one tapped, whose name shows (or picked, while editing). */
  readonly named = input<string | null>(null);
  readonly chosen = input<string | null>(null);
  readonly tapped = output<string>();
  readonly leftMin = LEFT_OPEN_MIN;

  openText(s: Mark): string {
    if (s.openMin === null || s.openMin < LEFT_OPEN_MIN) return 'Open';
    return s.openMin < 60 ? `Open ${s.openMin} min` : `Open ${Math.floor(s.openMin / 60)} h`;
  }

  label(s: Mark): string {
    const state = s.stale ? 'no longer on the alarm' : s.open ? this.openText(s).toLowerCase() : 'closed';
    return `${s.name}, ${state}${s.bypassed ? ', bypassed' : ''}${s.lowBattery ? ', low battery' : ''}`;
  }
}
