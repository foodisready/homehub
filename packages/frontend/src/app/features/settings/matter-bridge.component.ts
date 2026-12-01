import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import qrcode from 'qrcode-generator';

type Kind = 'light' | 'plug';
type Block = 'garage' | 'camera' | 'protected' | 'matter' | 'unsupported';

interface SharedDevice { id: number; alias: string; shared: boolean; kind: Kind; guessedKind: Kind; block: Block | null; unnamed: boolean; appName: string | null }
interface BridgeView {
  enabled: boolean;
  running: boolean;
  error: string | null;
  pairing: { qr: string; manual: string } | null;
  apps: { index: number; name: string }[];
  devices: SharedDevice[];
}

type App = 'apple' | 'google' | 'alexa';

const STEPS: Record<App, { label: string; steps: string[] }> = {
  apple: {
    label: 'Apple Home',
    steps: [
      'Open the <b>Home</b> app, select <b>+</b>, then <b>Add Accessory</b>.',
      'Scan the code. When it says <b>Uncertified Accessory</b>, select <b>Add Anyway</b>.',
      'Pick a room for HomeHub. Each shared device then shows up on its own.',
      'Your Apple TV or HomePod must be set up as a home hub.',
    ],
  },
  google: {
    label: 'Google Home',
    steps: [
      'Google only adds an uncertified device when your Google account has a test project for it, once: at <b>console.home.google.com</b>, create a project, then add a <b>Matter</b> integration with Vendor ID <b>FFF1</b> and Product ID <b>8000</b>.',
      'Open the <b>Google Home</b> app, select <b>+</b>, <b>Device</b>, then <b>Matter-enabled device</b>.',
      'Scan the code. A Nest speaker, display or Wi-Fi router is needed as the hub.',
    ],
  },
  alexa: {
    label: 'Alexa',
    steps: [
      'Open the <b>Alexa</b> app, select <b>+</b>, then <b>Device</b>.',
      'Select <b>Other</b>, then <b>Matter</b>, and scan the code.',
      'An Echo that supports Matter is needed as the hub.',
    ],
  },
};

const BLOCKED: Record<Block, string> = {
  garage: 'Garage doors stay in HomeHub, so they can’t be opened by mistake',
  camera: 'Cameras stay in HomeHub',
  protected: 'Protected, so only HomeHub can switch it',
  matter: 'Already a Matter device: add it to the other app directly',
  unsupported: 'Only lights and plugs can be shared',
};

const QUIET_ZONE = 4;

/**
 * Settings → Alexa, Google & Apple Home: shares chosen lights and plugs with those apps over Matter,
 * so "Hey Siri / Hey Google / Alexa, turn on…" works for them. Admin only.
 */
@Component({
  selector: 'app-matter-bridge',
  standalone: true,
  styles: [`
    :host { display:block; }
    .intro { font-size:0.85rem; color:var(--text-muted); line-height:1.5; margin:0 0 0.9rem; }
    .switch { display:flex; align-items:center; gap:0.6rem; font-weight:600; margin-bottom:0.6rem; }
    .switch input { width:1.15rem; height:1.15rem; }
    h3 { font-size:0.95rem; margin:1.1rem 0 0.5rem; }
    .err { color:var(--red); font-size:0.85rem; line-height:1.45; }
    .muted { color:var(--text-muted); font-size:0.82rem; line-height:1.5; }
    .pair { display:flex; gap:1rem; flex-wrap:wrap; align-items:flex-start; }
    .qr { width:180px; height:180px; background:#fff; border-radius:6px; flex-shrink:0; }
    .code { font-size:1.25rem; font-weight:700; letter-spacing:0.06em; user-select:all; margin:0.2rem 0 0.6rem; }
    .tabs { display:flex; gap:0.35rem; flex-wrap:wrap; margin-bottom:0.4rem; }
    .tab { background:transparent; border:1px solid var(--border); color:var(--text-muted); padding:0.3rem 0.7rem; font-size:0.8rem; border-radius:999px; }
    .tab.on { border-color:var(--accent); color:var(--text); background:rgba(59,130,246,0.15); }
    ol { margin:0 0 0.4rem 1.2rem; font-size:0.85rem; line-height:1.6; }
    .steps { flex:1; min-width:15rem; }
    ul.apps { list-style:none; margin:0; padding:0; }
    ul.apps li { display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.4rem 0; border-bottom:1px solid var(--border); }
    .dev { display:flex; align-items:center; gap:0.6rem; padding:0.45rem 0; border-bottom:1px solid var(--border); flex-wrap:wrap; }
    .dev label { display:flex; align-items:center; gap:0.5rem; flex:1; min-width:10rem; }
    .dev input[type=checkbox] { width:1.05rem; height:1.05rem; }
    .dev select { font-size:0.82rem; padding:0.2rem 0.4rem; }
    .appname { flex-basis:100%; display:flex; align-items:center; gap:0.4rem; margin:0 0 0 1.6rem; font-size:0.78rem; color:var(--text-muted); }
    .appname input { flex:1; min-width:0; max-width:16rem; font-size:0.82rem; padding:0.2rem 0.45rem; }
    .why { flex-basis:100%; font-size:0.75rem; color:var(--text-muted); margin:-0.15rem 0 0 1.6rem; }
    .btn-sm { padding:0.35rem 0.8rem; font-size:0.82rem; }
    .row { display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.7rem; }
    details { margin-top:0.6rem; }
    summary { cursor:pointer; font-size:0.85rem; color:var(--text-muted); }
  `],
  template: `
    <p class="intro">
      Share lights and plugs with Apple Home, Google Home and Alexa, so “Hey Siri”, “Hey Google” or “Alexa, turn on the
      kitchen light” works for them. They talk to HomeHub on your home network, not through the cloud. Garage doors,
      cameras, water valves and protected devices are never shared.
    </p>

    @if (view(); as v) {
      <label class="switch">
        <input type="checkbox" [checked]="v.enabled" [disabled]="busy()" (change)="setEnabled($any($event.target).checked)" />
        Share devices with other apps
      </label>
      @if (v.error) { <p class="err" role="alert">Sharing couldn’t start: {{ v.error }}</p> }
      @if (message()) { <p class="err" role="status">{{ message() }}</p> }

      @if (v.enabled && v.running) {
        @if (v.pairing; as p) {
          <h3>{{ v.apps.length ? 'Add another app' : 'Add HomeHub to an app' }}</h3>
          <div class="pair">
            <svg class="qr" [attr.viewBox]="qrBox()" role="img" aria-label="Matter QR code for HomeHub"><path [attr.d]="qrPath()" fill="#000" /></svg>
            <div class="steps">
              <div class="muted">Or type the code:</div>
              <div class="code">{{ manual() }}</div>
              <div class="tabs" role="tablist" aria-label="Which app">
                @for (a of appList; track a) {
                  <button type="button" class="tab" role="tab" [class.on]="app() === a" [attr.aria-selected]="app() === a" (click)="app.set(a)">{{ steps[a].label }}</button>
                }
              </div>
              <ol>@for (s of steps[app()].steps; track $index) { <li [innerHTML]="s"></li> }</ol>
              @if (v.apps.length) { <p class="muted">The code works for 15 minutes.</p> }
            </div>
          </div>
        }

        <h3>Connected apps</h3>
        @if (v.apps.length) {
          <ul class="apps">
            @for (a of v.apps; track a.index) {
              <li><span>{{ a.name }}</span><button type="button" class="btn-sm btn-ghost" [disabled]="busy()" (click)="removeApp(a)">Remove</button></li>
            }
          </ul>
          @if (!v.pairing) {
            <div class="row"><button type="button" class="btn-sm btn-primary" [disabled]="busy()" (click)="addAnother()">Add another app</button></div>
          }
        } @else {
          <p class="muted">None yet. Scan the code above in the app.</p>
        }
      }

      <h3>Devices to share</h3>
      <p class="muted">Each shows in the other apps under its name here, or under the <b>name in other apps</b> you give it: a short one that’s easy to say, such as “Kitchen lights”. The other apps get only that one name, not its nicknames. “Shows as” decides its icon there, and whether “turn off the lights” includes it.</p>
      <div class="row">
        <button type="button" class="btn-sm btn-ghost" [disabled]="busy() || allShared()" (click)="shareAll(true)">Share all lights and plugs</button>
        <button type="button" class="btn-sm btn-ghost" [disabled]="busy() || noneShared()" (click)="shareAll(false)">Share none</button>
      </div>
      @if (unnamedCount()) {
        <p class="muted">{{ unnamedCount() === 1 ? 'One device has' : unnamedCount() + ' devices have' }} no name yet and would show in the other app as its number. Name it in Settings → Devices first, or leave it unticked.</p>
      }
      @for (d of v.devices; track d.id) {
        <div class="dev">
          <label>
            <input type="checkbox" [checked]="d.shared" [disabled]="busy() || !!d.block" (change)="setShared(d, $any($event.target).checked)" />
            {{ d.alias }}@if (d.unnamed && !d.block) { <span class="muted">&nbsp;(no name)</span> }
          </label>
          @if (!d.block) {
            <select [value]="d.kind" [disabled]="busy()" (change)="setKind(d, $any($event.target).value)" [attr.aria-label]="'Show ' + d.alias + ' as'">
              <option value="light">Shows as a light</option>
              <option value="plug">Shows as a plug</option>
            </select>
            @if (d.shared) {
              <label class="appname">Name in other apps
                <input type="text" maxlength="32" [value]="d.appName ?? ''" [placeholder]="d.alias" [disabled]="busy()"
                       (change)="setAppName(d, $any($event.target).value)" [attr.aria-label]="'Name of ' + d.alias + ' in other apps'" />
              </label>
            }
          } @else {
            <div class="why">{{ blocked[d.block] }}</div>
          }
        </div>
      }

      @if (v.enabled) {
        <details>
          <summary>Start again</summary>
          <p class="muted">Disconnects every app and makes a new code. Remove HomeHub in each app too.</p>
          <button type="button" class="btn-sm btn-danger" [disabled]="busy()" (click)="reset()">Disconnect all and start again</button>
        </details>
      }
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
})
export class MatterBridgeComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);

  readonly view = signal<BridgeView | null>(null);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly app = signal<App>('apple');
  readonly appList: App[] = ['apple', 'google', 'alexa'];
  readonly steps = STEPS;
  readonly blocked = BLOCKED;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** "1234-567-8901" */
  readonly manual = computed(() => {
    const m = this.view()?.pairing?.manual ?? '';
    return m.length === 11 ? `${m.slice(0, 4)}-${m.slice(4, 7)}-${m.slice(7)}` : m;
  });

  private readonly qr = computed(() => {
    const text = this.view()?.pairing?.qr;
    if (!text) return null;
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q;
  });

  readonly qrBox = computed(() => {
    const n = (this.qr()?.getModuleCount() ?? 0) + QUIET_ZONE * 2;
    return `0 0 ${n} ${n}`;
  });

  readonly qrPath = computed(() => {
    const q = this.qr();
    if (!q) return '';
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + QUIET_ZONE} ${r + QUIET_ZONE}h1v1h-1z`;
    return d;
  });

  ngOnInit(): void {
    this.load();
    // While a code shows, look again now and then: once an app pairs, the code goes and the app appears.
    this.timer = setInterval(() => { if (this.view()?.pairing && !this.busy()) this.load(); }, 5000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private load(): void {
    this.http.get<BridgeView>('/api/matter-bridge').subscribe({
      next: (v) => this.view.set(v),
      error: (e: HttpErrorResponse) => this.message.set(e.error?.error ?? 'Couldn’t load sharing settings.'),
    });
  }

  private send(req: Observable<unknown>): void {
    this.busy.set(true);
    this.message.set('');
    req.subscribe({
      next: (v) => { this.view.set(v as BridgeView); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.message.set(e.error?.error ?? 'That didn’t work. Try again.'); this.load(); },
    });
  }

  private readonly shareable = computed(() => (this.view()?.devices ?? []).filter((d) => !d.block));
  readonly allShared = computed(() => this.shareable().every((d) => d.shared));
  readonly noneShared = computed(() => this.shareable().every((d) => !d.shared));
  readonly unnamedCount = computed(() => this.shareable().filter((d) => d.unnamed).length);

  shareAll(on: boolean): void { this.send(this.http.put('/api/matter-bridge/devices', { shared: on })); }
  setEnabled(on: boolean): void { this.send(this.http.put('/api/matter-bridge', { enabled: on })); }
  setShared(d: SharedDevice, shared: boolean): void { this.send(this.http.put(`/api/matter-bridge/devices/${d.id}`, { shared })); }
  /** Empty goes back to the device's own name. */
  setAppName(d: SharedDevice, name: string): void { this.send(this.http.put(`/api/matter-bridge/devices/${d.id}`, { name: name.trim() || null })); }

  setKind(d: SharedDevice, kind: Kind): void { this.send(this.http.put(`/api/matter-bridge/devices/${d.id}`, { kind })); }
  addAnother(): void { this.send(this.http.post('/api/matter-bridge/pairing', {})); }

  removeApp(a: { index: number; name: string }): void {
    if (!confirm(`Disconnect ${a.name}? Its HomeHub devices stop working there. Remove HomeHub in ${a.name} too.`)) return;
    this.send(this.http.delete(`/api/matter-bridge/apps/${a.index}`));
  }

  reset(): void {
    if (!confirm('Disconnect every app and make a new code?')) return;
    this.send(this.http.post('/api/matter-bridge/reset', {}));
  }
}
