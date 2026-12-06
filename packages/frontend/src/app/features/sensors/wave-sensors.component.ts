import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SocketService } from '../../core/socket/socket.service';
import type { Device } from '../../shared/models/device.model';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';

type Gesture = 'swipe_right' | 'swipe_left' | 'hold';
type Power = 'on' | 'off' | 'toggle';
type Action = { kind: 'device'; deviceId: number; power: Power } | { kind: 'scene'; sceneId: number } | null;

interface WaveSensor {
  id:            number;
  name:          string;
  host:          string;
  hasPassword:   boolean;
  status:        'connecting' | 'connected' | 'unreachable' | 'wrong-password';
  lastGesture:   Gesture | null;
  lastGestureAt: string | null;
  gestures:      Record<Gesture, Action>;
}

const GESTURES: { key: Gesture; label: string }[] = [
  { key: 'swipe_right', label: 'Swipe left to right' },
  { key: 'swipe_left',  label: 'Swipe right to left' },
  { key: 'hold',        label: 'Hold your hand over it' },
];

const STATUS: Record<WaveSensor['status'], string> = {
  connecting:       'Connecting…',
  connected:        'Connected',
  unreachable:      'Can’t reach it: check it has power and its address',
  'wrong-password': 'It refused the password',
};

/** How long a gesture just made stays highlighted. */
const JUST_MS = 4000;
const REFRESH_MS = 10_000;

/**
 * Wave sensors on the Sensors page (admins): what each gesture does, and the sensor's own
 * address and password. A gesture made over it shows here as it happens, for trying it out.
 */
@Component({
  selector: 'app-wave-sensors',
  standalone: true,
  imports: [DatePipe, FormsModule, SecretInputDirective],
  styles: [`
    .title { font-size: 1.1rem; font-weight: 700; margin: 2rem 0 0.25rem; }
    .sub { color: var(--text-muted); font-size: 0.85rem; margin-bottom: 0.75rem; }
    .card { display: flex; flex-direction: column; gap: 0.7rem; padding: 1rem; margin-bottom: 0.75rem;
      border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
    .head { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .head input { flex: 1 1 10rem; min-width: 0; width: auto; font-weight: 600; }
    .state { font-size: 0.8rem; color: var(--text-muted); }
    .state.ok { color: #4ade80; }
    .state.warn { color: #fbbf24; }
    .last { font-size: 0.85rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .last.just { color: #4ade80; font-weight: 600; }
    .gesture { display: grid; gap: 0.35rem; }
    .gesture .name { font-size: 0.85rem; font-weight: 600; }
    .gesture.just .name { color: #4ade80; }
    .pick { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .pick select { flex: 1 1 11rem; min-width: 0; }
    .pick select.power { flex: 0 1 9rem; }
    select { font-family: inherit; font-size: 1rem; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.9rem; }
    details summary { cursor: pointer; font-size: 0.85rem; color: var(--text-muted); }
    .fields { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.5rem; }
    .fields input { flex: 1 1 10rem; min-width: 0; width: auto; }
    .row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .err { color: #f87171; font-size: 0.85rem; }
    .add { width: 100%; border: 1px dashed var(--border); border-radius: 16px; padding: 0.8rem; background: none; color: var(--accent); font-weight: 600; }
    .btn-remove { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.7rem; font-size: 0.8rem; }
  `],
  template: `
    <h2 class="title">Wave sensors</h2>
    <p class="sub">Wave a hand over the sensor to switch a light or run a scene. Choose what each gesture does; try one and it shows here.</p>

    @for (s of sensors(); track s.id) {
      <div class="card">
        <div class="head">
          <input [ngModel]="s.name" (change)="rename(s, $any($event.target).value)" aria-label="Sensor name" />
          <span class="state" [class.ok]="s.status === 'connected'" [class.warn]="s.status === 'unreachable' || s.status === 'wrong-password'">{{ statusText(s) }}</span>
        </div>
        <span class="last" [class.just]="isJust(s)">
          @if (s.lastGesture && s.lastGestureAt) {
            Last gesture: {{ gestureName(s.lastGesture) }}, {{ s.lastGestureAt | date: 'short' }}
          } @else {
            No gestures yet: wave over it to try it.
          }
        </span>

        @for (g of gestures; track g.key) {
          <div class="gesture" [class.just]="isJust(s) && s.lastGesture === g.key">
            <span class="name">{{ g.label }}</span>
            <div class="pick">
              <!-- Each option says whether it's chosen: the lights load after the sensor, and a [value] on
                   the select set before its option exists shows "Does nothing" (2026-12-06). -->
              <select (change)="setTarget(s, g.key, $any($event.target).value)" [attr.aria-label]="g.label + ': what it does'">
                <option value="" [selected]="!s.gestures[g.key]">Does nothing</option>
                <optgroup label="Lights and devices">
                  @for (d of devices(); track d.id) { <option [value]="'d:' + d.id" [selected]="targetOf(s.gestures[g.key]) === 'd:' + d.id">{{ d.alias }}</option> }
                </optgroup>
                @if (scenes().length) {
                  <optgroup label="Scenes">
                    @for (sc of scenes(); track sc.id) { <option [value]="'s:' + sc.id" [selected]="targetOf(s.gestures[g.key]) === 's:' + sc.id">Run {{ sc.name }}</option> }
                  </optgroup>
                }
              </select>
              @if (s.gestures[g.key]?.kind === 'device') {
                <select class="power" (change)="setPower(s, g.key, $any($event.target).value)" [attr.aria-label]="g.label + ': on or off'">
                  <option value="on" [selected]="powerOf(s.gestures[g.key]) === 'on'">Turn on</option>
                  <option value="off" [selected]="powerOf(s.gestures[g.key]) === 'off'">Turn off</option>
                  <option value="toggle" [selected]="powerOf(s.gestures[g.key]) === 'toggle'">On or off</option>
                </select>
              }
            </div>
          </div>
        }

        <details>
          <summary>Sensor address and password</summary>
          <div class="fields">
            <input [(ngModel)]="edit[s.id].host" placeholder="Address, like 192.168.1.50" autocomplete="off" />
            <input [(ngModel)]="edit[s.id].password" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
                   [placeholder]="s.hasPassword ? 'Password saved' : 'Sensor password'" />
          </div>
          <div class="row" style="margin-top: 0.5rem">
            <button class="btn-primary" type="button" (click)="saveConnection(s)">Save</button>
            <button class="btn-remove" type="button" (click)="remove(s)">Remove sensor</button>
          </div>
        </details>
        @if (errors()[s.id]) { <span class="err">{{ errors()[s.id] }}</span> }
      </div>
    }

    @if (adding()) {
      <div class="card">
        <input [(ngModel)]="newName" placeholder="Name, like Kitchen island" autocomplete="off" />
        <input [(ngModel)]="newHost" placeholder="Address, like 192.168.1.50" autocomplete="off" />
        <input [(ngModel)]="newPassword" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
               placeholder="Sensor password" />
        @if (addError()) { <span class="err">{{ addError() }}</span> }
        <div class="row">
          <button class="btn-primary" type="button" [disabled]="!newName.trim() || !newHost.trim() || !newPassword.trim()" (click)="add()">Add</button>
          <button class="btn-remove" type="button" (click)="adding.set(false)">Cancel</button>
        </div>
      </div>
    } @else {
      <button type="button" class="add" (click)="adding.set(true)">+ Add wave sensor</button>
    }
  `,
})
export class WaveSensorsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);

  readonly gestures = GESTURES;
  readonly sensors = signal<WaveSensor[]>([]);
  private readonly allDevices = signal<Device[]>([]);
  readonly devices = computed(() => this.allDevices().filter((d) => !d.isProtected).sort((a, b) => a.alias.localeCompare(b.alias)));
  readonly scenes = signal<{ id: number; name: string }[]>([]);
  readonly errors = signal<Record<number, string>>({});
  readonly adding = signal(false);
  readonly addError = signal('');
  /** The address and password boxes of each sensor, as typed. */
  edit: Record<number, { host: string; password: string }> = {};
  newName = '';
  newHost = '';
  newPassword = '';
  /** Ticks so a gesture's highlight goes after a few seconds. */
  private readonly now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  private offWave?: () => void;

  ngOnInit(): void {
    this.load();
    this.http.get<Device[]>('/api/devices').subscribe((d) => this.allDevices.set(d));
    this.http.get<{ id: number; name: string }[]>('/api/scenes').subscribe({ next: (s) => this.scenes.set(s.map(({ id, name }) => ({ id, name }))), error: () => undefined });
    this.offWave = this.socket.onWave((e) => {
      this.sensors.update((list) => list.map((s) => s.id === e.sensorId ? { ...s, lastGesture: e.gesture as Gesture, lastGestureAt: e.at, status: 'connected' } : s));
      this.now.set(Date.now());
    });
    // The connection status changes on HomeHub's side, so look again now and then.
    let ticks = 0;
    this.timer = setInterval(() => { this.now.set(Date.now()); if (++ticks % (REFRESH_MS / 1000) === 0) this.load(); }, 1000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.offWave?.();
  }

  private load(): void {
    this.http.get<WaveSensor[]>('/api/wave').subscribe((list) => {
      for (const s of list) this.edit[s.id] ??= { host: s.host, password: '' };
      this.sensors.set(list);
    });
  }

  private replace(s: WaveSensor): void {
    this.sensors.update((list) => list.map((x) => (x.id === s.id ? s : x)));
    this.errors.update((e) => ({ ...e, [s.id]: '' }));
  }

  private failed(id: number, err: { error?: { error?: string } }): void {
    this.errors.update((e) => ({ ...e, [id]: err.error?.error ?? 'That didn’t work. Try again.' }));
  }

  statusText(s: WaveSensor): string { return STATUS[s.status]; }
  gestureName(g: Gesture): string { return GESTURES.find((x) => x.key === g)?.label.toLowerCase() ?? g; }
  isJust(s: WaveSensor): boolean { return !!s.lastGestureAt && this.now() - Date.parse(s.lastGestureAt) < JUST_MS; }

  targetOf(a: Action): string { return !a ? '' : a.kind === 'device' ? `d:${a.deviceId}` : `s:${a.sceneId}`; }
  powerOf(a: Action): Power { return a?.kind === 'device' ? a.power : 'toggle'; }

  setTarget(s: WaveSensor, g: Gesture, value: string): void {
    const [kind, id] = [value.slice(0, 1), Number(value.slice(2))];
    // A new light starts as "on or off", which suits most; a light kept keeps its choice.
    const was = s.gestures[g];
    const body = kind === 'd' ? { deviceId: id, power: was?.kind === 'device' ? was.power : 'toggle' } : kind === 's' ? { sceneId: id } : {};
    this.http.put<WaveSensor>(`/api/wave/${s.id}/gestures/${g}`, body).subscribe({ next: (x) => this.replace(x), error: (e) => { this.failed(s.id, e); this.load(); } });
  }

  setPower(s: WaveSensor, g: Gesture, power: Power): void {
    const a = s.gestures[g];
    if (a?.kind !== 'device') return;
    this.http.put<WaveSensor>(`/api/wave/${s.id}/gestures/${g}`, { deviceId: a.deviceId, power }).subscribe({ next: (x) => this.replace(x), error: (e) => this.failed(s.id, e) });
  }

  rename(s: WaveSensor, name: string): void {
    if (!name.trim() || name.trim() === s.name) return;
    this.http.patch<WaveSensor>(`/api/wave/${s.id}`, { name }).subscribe({ next: (x) => this.replace(x), error: (e) => this.failed(s.id, e) });
  }

  saveConnection(s: WaveSensor): void {
    const e = this.edit[s.id];
    this.http.patch<WaveSensor>(`/api/wave/${s.id}`, { host: e.host, password: e.password }).subscribe({
      next: (x) => { e.password = ''; this.replace(x); },
      error: (err) => this.failed(s.id, err),
    });
  }

  remove(s: WaveSensor): void {
    if (!confirm(`Remove ${s.name}? Its gestures stop doing anything.`)) return;
    this.http.delete(`/api/wave/${s.id}`).subscribe(() => this.load());
  }

  add(): void {
    this.addError.set('');
    this.http.post<WaveSensor>('/api/wave', { name: this.newName, host: this.newHost, password: this.newPassword }).subscribe({
      next: () => { this.newName = this.newHost = this.newPassword = ''; this.adding.set(false); this.load(); },
      error: (e) => this.addError.set(e.error?.error ?? 'That didn’t work. Try again.'),
    });
  }
}
