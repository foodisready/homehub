import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SocketService } from '../../core/socket/socket.service';
import type { Device } from '../../shared/models/device.model';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';

type Gesture = 'swipe_right' | 'swipe_left' | 'hold' | 'push';
type Power = 'on' | 'off' | 'toggle';
/** Lights and devices switched together, and a scene run: either or both (several since 2026-12-10). */
type Action = { deviceIds: number[]; power: Power; sceneId: number | null } | null;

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
  // Only the time-of-flight sensor (homehub-wave-tof.yaml) says it; the first kind never does (2027-01-02).
  { key: 'push',        label: 'Push toward it and back' },
];

/** A wave sensor on the home network not added yet (GET /api/wave/found). */
interface FoundWave { name: string; address: string; mac: string | null }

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
    .chosen { display: flex; flex-direction: column; gap: 0.35rem; }
    .device { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.75rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); }
    .device .alias { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
    .btn-x { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.6rem; font-size: 0.8rem; line-height: 1; }
    .none { font-size: 0.8rem; color: var(--text-muted); }
    select { font-family: inherit; font-size: 1rem; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.9rem; }
    details summary { cursor: pointer; font-size: 0.85rem; color: var(--text-muted); }
    .fields { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.5rem; }
    .fields input { flex: 1 1 10rem; min-width: 0; width: auto; }
    .row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .err { color: #f87171; font-size: 0.85rem; }
    .add { width: 100%; border: 1px dashed var(--border); border-radius: 16px; padding: 0.8rem; background: none; color: var(--accent); font-weight: 600; }
    .found { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; padding: 0.7rem 1rem; margin-bottom: 0.5rem; border: 1px solid var(--accent); border-radius: 16px; }
    .found .what { flex: 1 1 12rem; min-width: 0; overflow-wrap: anywhere; }
    .found .where { display: block; font-size: 0.8rem; color: var(--text-muted); }
    .btn-remove { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.7rem; font-size: 0.8rem; }
  `],
  template: `
    <h2 class="title">Wave sensors</h2>
    <p class="sub">Wave a hand over the sensor to switch lights or run a scene. Choose what each gesture does: one or more lights or devices, a scene, or both. Try one and it shows here.</p>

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
            @if (s.gestures[g.key]?.deviceIds?.length) {
              <div class="chosen" role="group" [attr.aria-label]="g.label + ': lights and devices'">
                @for (id of s.gestures[g.key]!.deviceIds; track id) {
                  <div class="device">
                    <span class="alias">{{ aliasOf(id) }}</span>
                    <button class="btn-x" type="button" [attr.aria-label]="'Remove ' + aliasOf(id) + ' from ' + g.label" title="Remove" (click)="removeDevice(s, g.key, id)">✕</button>
                  </div>
                }
              </div>
            }
            <div class="pick">
              @if (unchosen(s, g.key).length) {
                <select (change)="addDevice(s, g.key, $event)" [attr.aria-label]="g.label + ': add a light or device'">
                  <option value="" selected disabled>{{ s.gestures[g.key]?.deviceIds?.length ? 'Add another light or device…' : 'Choose a light or device…' }}</option>
                  @for (d of unchosen(s, g.key); track d.id) { <option [value]="d.id">{{ d.alias }}</option> }
                </select>
              }
              @if (s.gestures[g.key]?.deviceIds?.length) {
                <select class="power" (change)="setPower(s, g.key, $any($event.target).value)" [attr.aria-label]="g.label + ': on or off'">
                  <option value="on" [selected]="powerOf(s.gestures[g.key]) === 'on'">Turn on</option>
                  <option value="off" [selected]="powerOf(s.gestures[g.key]) === 'off'">Turn off</option>
                  <option value="toggle" [selected]="powerOf(s.gestures[g.key]) === 'toggle'">On or off</option>
                </select>
              }
            </div>
            @if (scenes().length) {
              <!-- Each option says whether it's chosen: the scenes load after the sensor (2026-12-06). -->
              <select (change)="setScene(s, g.key, $any($event.target).value)" [attr.aria-label]="g.label + ': scene'">
                <option value="" [selected]="!s.gestures[g.key]?.sceneId">{{ s.gestures[g.key]?.deviceIds?.length ? 'And no scene' : 'No scene' }}</option>
                @for (sc of scenes(); track sc.id) { <option [value]="sc.id" [selected]="s.gestures[g.key]?.sceneId === sc.id">{{ s.gestures[g.key]?.deviceIds?.length ? 'And run ' : 'Run ' }}{{ sc.name }}</option> }
              </select>
            }
            @if (!s.gestures[g.key]) { <span class="none">Does nothing</span> }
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

    @if (!adding()) {
      @for (w of found(); track w.name) {
        <div class="found">
          <span class="what">Found on your network: {{ w.name }}<span class="where">{{ w.address }}</span></span>
          <button class="btn-primary" type="button" (click)="addFound(w)">Add</button>
        </div>
      }
    }

    @if (adding()) {
      <div class="card">
        <input [(ngModel)]="newName" placeholder="Name, like Kitchen island" autocomplete="off" />
        <input [(ngModel)]="newHost" placeholder="Address, like 192.168.1.50" autocomplete="off" />
        @if (newFound) { <span class="sub">The password is the one set for the sensor’s web page (web_password) when it was built.</span> }
        <input [(ngModel)]="newPassword" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
               placeholder="Sensor password" />
        @if (addError()) { <span class="err">{{ addError() }}</span> }
        <div class="row">
          <button class="btn-primary" type="button" [disabled]="!newName.trim() || !newHost.trim() || !newPassword.trim()" (click)="add()">Add</button>
          <button class="btn-remove" type="button" (click)="adding.set(false); newFound = false">Cancel</button>
        </div>
      </div>
    } @else {
      <button type="button" class="add" (click)="newFound = false; adding.set(true)">+ Add wave sensor</button>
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
  /** Sensors on the network not added yet, for "Found on your network · Add". */
  readonly found = signal<FoundWave[]>([]);
  /** The sensor being added was found on the network (its address filled in). */
  newFound = false;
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
    this.http.get<FoundWave[]>('/api/wave/found').subscribe({ next: (f) => this.found.set(f), error: () => undefined });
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

  powerOf(a: Action): Power { return a?.power ?? 'toggle'; }
  aliasOf(id: number): string { return this.allDevices().find((d) => d.id === id)?.alias ?? 'A device'; }
  /** The lights and devices not chosen for this gesture yet. */
  unchosen(s: WaveSensor, g: Gesture): Device[] {
    const chosen = new Set(s.gestures[g]?.deviceIds ?? []);
    return this.devices().filter((d) => !chosen.has(d.id));
  }

  private save(s: WaveSensor, g: Gesture, change: Partial<NonNullable<Action>>): void {
    const was = s.gestures[g];
    // A first device starts as "on or off", which suits most; devices kept keep their choice.
    const body = { deviceIds: was?.deviceIds ?? [], power: was?.power ?? 'toggle', sceneId: was?.sceneId ?? null, ...change };
    this.http.put<WaveSensor>(`/api/wave/${s.id}/gestures/${g}`, body).subscribe({ next: (x) => this.replace(x), error: (e) => { this.failed(s.id, e); this.load(); } });
  }

  addDevice(s: WaveSensor, g: Gesture, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const id = Number(select.value);
    select.value = '';
    if (id) this.save(s, g, { deviceIds: [...(s.gestures[g]?.deviceIds ?? []), id] });
  }

  removeDevice(s: WaveSensor, g: Gesture, id: number): void {
    this.save(s, g, { deviceIds: (s.gestures[g]?.deviceIds ?? []).filter((x) => x !== id) });
  }

  setPower(s: WaveSensor, g: Gesture, power: Power): void { this.save(s, g, { power }); }

  setScene(s: WaveSensor, g: Gesture, value: string): void { this.save(s, g, { sceneId: value ? Number(value) : null }); }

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

  /** Add, for a sensor found on the network: its address filled in and a name to change; only its password to type. */
  addFound(w: FoundWave): void {
    const names = new Set(this.sensors().map((s) => s.name));
    let name = 'Wave sensor', n = 2;
    while (names.has(name)) name = `Wave sensor ${n++}`;
    this.newName = name;
    this.newHost = w.address;
    this.newPassword = '';
    this.newFound = true;
    this.addError.set('');
    this.adding.set(true);
  }

  add(): void {
    this.addError.set('');
    this.http.post<WaveSensor>('/api/wave', { name: this.newName, host: this.newHost, password: this.newPassword }).subscribe({
      next: () => { this.newName = this.newHost = this.newPassword = ''; this.newFound = false; this.adding.set(false); this.load(); },
      error: (e) => this.addError.set(e.error?.error ?? 'That didn’t work. Try again.'),
    });
  }
}
