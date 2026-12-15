import { Component, OnInit, OnDestroy, signal, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth/auth.service';
import { SensorService } from '../../core/services/sensor.service';
import { FirmwareService } from '../../core/services/firmware.service';
import { SocketService } from '../../core/socket/socket.service';
import type { Sensor, FirmwareRelease } from '../../shared/models/sensor.model';
import { MotionRulesComponent } from './motion-rules.component';
import { WaveSensorsComponent } from './wave-sensors.component';
import { BleRelaysComponent } from './ble-relays.component';
import { SettingsTilesComponent, type SettingsTile } from '../settings/settings-tiles.component';

@Component({
  selector: 'app-sensors',
  standalone: true,
  imports: [FormsModule, MotionRulesComponent, WaveSensorsComponent, BleRelaysComponent, SettingsTilesComponent],
  styles: [`
    .topbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 1.5rem; }
    .topbar h1 { font-size: 1.4rem; font-weight: 700; }
    .back-link { color: var(--text-muted); font-size: 0.9rem; }
    .back-link:hover { color: var(--text); }

    .sensor-list { display: flex; flex-direction: column; gap: 0.75rem; }
    .sensor-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 1rem; border: 1px solid var(--border);
      border-radius: 8px; background: var(--surface);
      text-decoration: none; color: var(--text);
    }
    .sensor-row:hover { border-color: var(--accent); }
    .sensor-info { display: flex; flex-direction: column; gap: 0.2rem; }
    .sensor-alias { font-weight: 600; }
    .sensor-key { font-size: 0.8rem; color: var(--text-muted); }
    .sensor-meta { font-size: 0.8rem; color: var(--text-muted); }
    .badges { display: flex; gap: 0.4rem; align-items: center; }
    .badge {
      font-size: 0.7rem; padding: 0.2rem 0.55rem; border-radius: 999px;
      background: var(--surface); border: 1px solid var(--border); color: var(--text-muted);
    }
    .badge.flowing { background: #1e40af; border-color: #1e40af; color: #fff; }
    .badge.snoozed { background: #92400e; border-color: #92400e; color: #fff; }
    .badge.stale   { background: #6b1d1d; border-color: #6b1d1d; color: #fff; }
    .badge.update  { background: #1e40af; border-color: #1e40af; color: #fff; }
    .badge.no-meter{ background: #b45309; border-color: #b45309; color: #fff; }
    .empty { text-align: center; padding: 3rem 1rem; color: var(--text-muted); }
    .loading { color: var(--text-muted); padding: 2rem 0; text-align: center; }

    .btn { font-size: 0.85rem; padding: 0.4rem 0.85rem; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; }
    .btn:hover { border-color: var(--accent); }
    .btn.primary { background: var(--accent); color: #fff; border-color: var(--accent); }

    .create-form {
      background: var(--surface); border: 1px solid var(--border); border-radius: 8px;
      padding: 1rem; margin-bottom: 1rem;
      display: flex; flex-direction: column; gap: 0.5rem;
    }
    .create-form input {
      background: var(--surface); border: 1px solid var(--border); color: var(--text);
      padding: 0.4rem 0.6rem; border-radius: 6px;
    }
    .create-form .row { display: flex; gap: 0.5rem; align-items: center; }
    .err-msg { color: #f87171; font-size: 0.85rem; }
  `],
  template: `
    <div class="page">
      @if (!paging()) {
      <div class="topbar hh-sticky">
        <div style="display:flex;align-items:center;gap:1rem">
          <h1>Sensors</h1>
        </div>
        <button class="btn primary" (click)="createOpen.set(!createOpen())">
          {{ createOpen() ? 'Cancel' : '+ Add sensor' }}
        </button>
      </div>

      @if (createOpen()) {
        <div class="create-form">
          <label style="font-size:0.85rem;color:var(--text-muted)">Sensor ID — burn this into the ESP32 NVS</label>
          <input [(ngModel)]="newSensorId" placeholder="e.g. auraflow-mainline-01" autocomplete="off" />
          <label style="font-size:0.85rem;color:var(--text-muted)">Display name</label>
          <input [(ngModel)]="newAlias" placeholder="e.g. Main line" autocomplete="off" />
          <div class="row">
            <button class="btn primary" (click)="createSensor()"
                    [disabled]="!newSensorId.trim() || !newAlias.trim() || creating()">
              {{ creating() ? 'Creating…' : 'Create' }}
            </button>
            @if (createErr()) { <span class="err-msg">{{ createErr() }}</span> }
          </div>
        </div>
      }

      @if (loading()) {
        <div class="loading">Loading…</div>
      } @else if (sensors().length === 0) {
        <div class="empty">
          No sensors registered yet.
          <p>Click <strong>+ Add sensor</strong> above to register your first AuraFlow device.</p>
        </div>
      } @else {
        <app-settings-tiles [tiles]="tiles()" [searchable]="false" (open)="openSensor($event)" />
      }
      }

      @if (auth.user()?.role === 'admin') {
        <app-motion-rules (paging)="paging.set($event)" />
        @if (!paging()) { <app-wave-sensors /> <app-ble-relays /> }
      }
    </div>
  `,
})
export class SensorsComponent implements OnInit, OnDestroy {
  private svc      = inject(SensorService);
  private firmware = inject(FirmwareService);
  private socket   = inject(SocketService);
  readonly auth    = inject(AuthService);

  private router = inject(Router);
  /** A motion light is open as its own page: the rest of the page steps aside. */
  readonly paging = signal(false);

  /** Each sensor as a tile, with what it's doing and a Look badge when it needs attention. */
  readonly tiles = computed<SettingsTile[]>(() => this.sensors().map((s) => {
    const stale = this.isStale(s);
    const update = this.updateAvailableFor(s);
    const status = stale ? `Not reporting · last seen ${this.ago(s.lastSeenAt)}`
      : !s.lastSeenAt ? 'Never reported'
      : s.lastMeterReachable === false ? 'Online, but the flow meter isn\'t answering'
      : s.pendingState === 'flowing' ? 'Water flowing now'
      : s.snoozedUntil && this.isFuture(s.snoozedUntil) ? 'Alerts snoozed'
      : `No flow · seen ${this.ago(s.lastSeenAt)}`;
    return {
      key: String(s.id), name: s.alias, group: 'Water flow', icon: 'drop', hue: '#5aa9ff',
      status: update && !stale ? `${status} · update v${update}` : status,
      look: stale || s.lastMeterReachable === false || !s.lastSeenAt,
      words: `${s.sensorId} ${s.type}`,
    } satisfies SettingsTile;
  }));

  openSensor(key: string): void { void this.router.navigate(['/sensors', Number(key)]); }

  /** "5 min ago", from the server's UTC time. */
  private ago(at: string | null): string {
    if (!at) return 'never';
    const t = Date.parse(at.includes('T') ? at : at.replace(' ', 'T') + 'Z');
    const mins = Math.round((Date.now() - t) / 60_000);
    if (!Number.isFinite(mins)) return 'a while ago';
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 48 ? `${h} h ago` : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  loading  = signal(true);
  sensors  = signal<Sensor[]>([]);
  /* target → latest version. The firmware list endpoint returns rows
   * sorted DESC by uploaded_at, so the first row per target wins. */
  private latestByTarget = signal<Map<string, string>>(new Map());

  createOpen   = signal(false);
  creating     = signal(false);
  createErr    = signal('');
  newSensorId  = '';
  newAlias     = '';

  private offReading?: () => void;

  ngOnInit(): void {
    this.svc.list().subscribe({
      next: (s) => { this.sensors.set(s); this.loading.set(false); },
      error: () => this.loading.set(false),
    });

    this.firmware.list().subscribe({
      next: (releases) => this.latestByTarget.set(buildLatestMap(releases)),
      error: () => { /* non-admin still sees the list endpoint, but be tolerant */ },
    });

    // Refresh last-seen-at as readings come in for any sensor.
    this.socket.connect();
    this.offReading = this.socket.onSensorReading((ev) => {
      this.sensors.update((list) => list.map((s) =>
        s.id === ev.id ? { ...s, lastSeenAt: ev.recordedAt } : s,
      ));
    });
  }

  ngOnDestroy(): void {
    this.offReading?.();
  }

  isFuture(iso: string): boolean {
    return new Date(iso.replace(' ', 'T') + 'Z').getTime() > Date.now();
  }

  isStale(s: Sensor): boolean {
    return !!s.staleSince;
  }

  /** Returns the latest available version string when a newer release
   *  exists than what's running on the device, otherwise null. The
   *  template's `@if (...; as latest)` handles the null branch. We can't
   *  guess the target for sensors that have never reported (firmwareVersion
   *  null) — there's nothing to compare against, so no badge. */
  updateAvailableFor(s: Sensor): string | null {
    if (!s.firmwareVersion) return null;
    // Single-target world for now. When multi-product lands, derive
    // target from sensor.config or sensor.type instead.
    const latest = this.latestByTarget().get('auraflow-mainline');
    if (!latest) return null;
    return latest === s.firmwareVersion ? null : latest;
  }

  createSensor(): void {
    if (!this.newSensorId.trim() || !this.newAlias.trim()) return;
    this.creating.set(true);
    this.createErr.set('');
    this.svc.create({
      sensorId: this.newSensorId.trim(),
      alias:    this.newAlias.trim(),
      type:     'flow',
    }).subscribe({
      next: () => {
        this.newSensorId = '';
        this.newAlias    = '';
        this.creating.set(false);
        this.createOpen.set(false);
        this.svc.list().subscribe((s) => this.sensors.set(s));
      },
      error: (err) => {
        this.creating.set(false);
        const code = err?.error?.code;
        this.createErr.set(
          code === 'CONFLICT'   ? 'A sensor with that ID already exists.'
          : code === 'FORBIDDEN' ? 'Admin access required to create a sensor.'
          : err?.error?.error    ?? 'Create failed.'
        );
      },
    });
  }
}

/** First entry per target wins — the API sorts the full list by uploaded_at
 *  DESC, so iterating in order means the latest gets in first and later
 *  (older) duplicates are skipped. */
function buildLatestMap(releases: FirmwareRelease[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of releases) {
    if (!m.has(r.target)) m.set(r.target, r.version);
  }
  return m;
}
