import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';
import { RouterLink } from '@angular/router';
import { whenText } from '../body/body-logic';
import { guardWifiPassword } from './wifi-field-guard';

interface Relay {
  id: number;
  name: string;
  host: string;
  hasKey: boolean;
  /** HomeHub made its key and the bridge hasn't given it to the relay yet. */
  settingUp: boolean;
  /** Set up from the network, with a key HomeHub made (nobody types one). */
  keyByHomeHub: boolean;
  /** Null: the voice bridge hasn't said yet (it isn't running, or hasn't picked up this relay). */
  connected: boolean | null;
  error: string | null;
  reportedAt: string | null;
  scaleSeenAt: string | null;
  lastWeighInAt: string | null;
}

/** A relay with HomeHub's firmware the voice bridge heard on the network, not added yet. */
interface Found {
  mac: string;
  device: string;
  address: string | null;
  /** False: it has a key already, from another HomeHub or before a reset. */
  provisionable: boolean | null;
  /** The board installed from this page in the last hour. Any other is added only when the admin says it's theirs. */
  installedHere: boolean;
}

/** The ESPHome API key: 32 bytes in base64. */
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const REFRESH_MS = 15_000;
/** While setting one up: a found relay, or its key going over, shows within seconds. */
const QUICK_MS = 3_000;
/** What ESP Web Tools installs: HomeHub's relay firmware for each chip (firmware/ble-relay/build.sh). */
const MANIFEST = '/relay/manifest.json';

/**
 * Bluetooth relays on the Sensors page (admins): small ESPHome boards near a Bluetooth device the HomeHub box
 * can't hear, such as the bathroom scale. The voice bridge connects to each and reads the scale through it.
 */
@Component({
  selector: 'app-ble-relays',
  standalone: true,
  imports: [FormsModule, RouterLink, SecretInputDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .title { font-size: 1.1rem; font-weight: 700; margin: 2rem 0 0.25rem; }
    .sub { color: var(--text-muted); font-size: 0.85rem; margin-bottom: 0.75rem; line-height: 1.5; }
    .card { display: flex; flex-direction: column; gap: 0.6rem; padding: 1rem; margin-bottom: 0.75rem;
      border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
    .head { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .head input { flex: 1 1 10rem; min-width: 0; width: auto; font-weight: 600; }
    .state { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; color: var(--text-muted); }
    .state i { width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--text-muted); }
    .state.ok { color: #4ade80; } .state.ok i { background: #4ade80; }
    .state.warn { color: #fbbf24; } .state.warn i { background: #fbbf24; }
    .facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0.3rem 0.9rem; font-size: 0.85rem; margin: 0; }
    .facts dt { color: var(--text-muted); }
    .facts dd { margin: 0; overflow-wrap: anywhere; }
    .why { font-size: 0.82rem; color: #fbbf24; margin: 0; overflow-wrap: anywhere; }
    details summary { cursor: pointer; font-size: 0.85rem; color: var(--text-muted); min-height: 32px; display: flex; align-items: center; }
    .fields { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.5rem; }
    .note { font-size: 0.78rem; color: var(--text-muted); margin: 0; line-height: 1.45; }
    .note code { font-size: 0.78rem; }
    .row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .row button { min-height: 40px; }
    .err { color: #f87171; font-size: 0.85rem; }
    .add { width: 100%; min-height: 46px; border: 1px dashed var(--border); border-radius: 16px; padding: 0.8rem; background: none; color: var(--accent); font-weight: 600; }
    .btn-remove { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.9rem; font-size: 0.85rem; }
    .setting { font-size: 0.85rem; color: var(--text-muted); margin: 0; line-height: 1.45; }

    .found { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); background: color-mix(in srgb, var(--accent) 7%, var(--surface)); }
    .found .what { display: flex; align-items: center; gap: 0.6rem; }
    .found .what b { font-size: 0.98rem; }
    .found .what small { display: block; color: var(--text-muted); font-size: 0.78rem; overflow-wrap: anywhere; }
    .found .icon { flex: none; width: 2.2rem; height: 2.2rem; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--accent) 18%, transparent); }
    .found .icon svg { width: 1.15rem; height: 1.15rem; fill: none; stroke: var(--accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .found .row input { flex: 1 1 9rem; min-width: 0; width: auto; }

    .setup h3 { margin: 0; font-size: 1rem; }
    .steps { list-style: none; counter-reset: step; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.9rem; }
    .steps li { counter-increment: step; display: grid; grid-template-columns: 1.8rem minmax(0, 1fr); gap: 0.2rem 0.7rem; font-size: 0.9rem; line-height: 1.5; }
    .steps li::before { content: counter(step); grid-row: span 3; width: 1.8rem; height: 1.8rem; border-radius: 50%; display: grid; place-items: center;
      background: var(--bg); border: 1px solid var(--border); font-weight: 700; font-size: 0.85rem; }
    .steps li > * { grid-column: 2; }
    .steps li > b { display: block; }
    .steps p { margin: 0; color: var(--text-muted); }
    .steps .row { margin-top: 0.4rem; }
    .cant { font-size: 0.85rem; color: #fbbf24; margin: 0.3rem 0 0; line-height: 1.45; }
    .looking { display: flex; align-items: center; gap: 0.55rem; font-size: 0.88rem; color: var(--text-muted); padding: 0.4rem 0 0; }
    .looking i { width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--accent); animation: pulse 1.4s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity: 0.25; transform: scale(0.7); } }
    @media (prefers-reduced-motion: reduce) { .looking i { animation: none; } }
    .link { background: none; border: none; padding: 0; color: var(--accent); font-size: 0.85rem; text-decoration: underline; min-height: 32px; }
  `],
  template: `
    <h2 class="title">Bluetooth relays</h2>
    <p class="sub">A small ESPHome board near a Bluetooth device the HomeHub box can’t hear, like the bathroom scale. Weigh-ins show on
      <a routerLink="/body">Body</a>.</p>

    @for (r of relays(); track r.id) {
      <div class="card">
        <div class="head">
          <input [value]="r.name" (change)="rename(r, $any($event.target).value)" aria-label="Relay name" />
          <span class="state" [class.ok]="r.connected === true" [class.warn]="r.connected === false"><i aria-hidden="true"></i>{{ status(r) }}</span>
        </div>
        @if (r.settingUp) {
          @if (r.error) { <p class="why">{{ r.error }}</p> }
          @else { <p class="setting">Giving it its key. Keep it plugged in: this takes a few seconds.</p> }
        } @else if (r.connected === false && r.error) { <p class="why">{{ r.error }}</p> }
        <dl class="facts">
          <dt>Scale last heard</dt><dd>{{ r.scaleSeenAt ? when(r.scaleSeenAt) : 'Not yet: step on the scale' }}</dd>
          <dt>Last weigh-in</dt><dd>{{ r.lastWeighInAt ? when(r.lastWeighInAt) : 'None yet' }}</dd>
        </dl>
        <details>
          <summary>{{ r.keyByHomeHub ? 'Address' : 'Address and key' }}</summary>
          <div class="fields">
            <input [(ngModel)]="edit[r.id].host" placeholder="Address, like homehub-ble-relay-2c2f48.local" autocomplete="off" aria-label="Relay address" />
            @if (r.keyByHomeHub) {
              <p class="note">HomeHub made this relay’s key and keeps it: there’s nothing to type.</p>
            } @else {
              <input [(ngModel)]="edit[r.id].key" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
                     [placeholder]="r.hasKey ? 'Key saved' : 'API key'" aria-label="API key" />
              <p class="note">The key is <code>api_key</code> in the relay’s <code>secrets.yaml</code>. Leave it blank to keep the saved one.</p>
            }
          </div>
          <div class="row" style="margin-top: 0.5rem">
            <button class="btn-primary" type="button" (click)="saveConnection(r)">Save</button>
            <button class="btn-remove" type="button" (click)="remove(r)">Remove relay</button>
          </div>
        </details>
        @if (errors()[r.id]) { <span class="err" role="alert">{{ errors()[r.id] }}</span> }
      </div>
    }

    @for (f of found(); track f.mac) {
      <div class="card found" role="group" [attr.aria-label]="'New relay found: ' + f.device">
        <div class="what">
          <span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg></span>
          <span><b>{{ f.installedHere ? 'The relay you just installed' : 'New relay found' }}</b><small>{{ f.device }}{{ f.address ? ' · ' + f.address : '' }}</small></span>
        </div>
        @if (f.provisionable === false) {
          <p class="why">This relay was set up before, by another HomeHub or by hand. Reset it: unplug it and plug it back in 5 times, a few seconds apart.
            Then install the firmware again (step 1 under <b>Set up a Bluetooth relay</b>) to give it your Wi-Fi.</p>
        } @else {
          @if (!f.installedHere) {
            <p class="why">Not installed from this page in the last hour. Add it only if it’s yours, such as one you installed on another
              computer or bought ready: something else on your Wi-Fi could pretend to be a relay to get a key.</p>
          }
          <div class="row">
            <input [(ngModel)]="foundNames[f.mac]" placeholder="Name, like Bathroom" autocomplete="off" [attr.aria-label]="'Name for ' + f.device" (keydown.enter)="adopt(f)" />
            <button class="btn-primary" type="button" [disabled]="!(foundNames[f.mac] || '').trim() || adopting() === f.mac" (click)="adopt(f)">{{ f.installedHere ? 'Add' : 'It’s mine: Add' }}</button>
          </div>
          <p class="note">Add it within 15 minutes of plugging it in. HomeHub gives it a key of its own, so it only talks to this HomeHub.</p>
        }
        @if (foundErrors()[f.mac]) { <span class="err" role="alert">{{ foundErrors()[f.mac] }}</span> }
      </div>
    }

    @if (setup()) {
      <div class="card setup">
        <h3>Set up a Bluetooth relay</h3>
        <ol class="steps">
          <li>
            <b>Install HomeHub’s relay firmware</b>
            <p>Plug a small ESP32 board (ESP32, ESP32-C3 or ESP32-S3, such as a Seeed XIAO) into this computer with a USB cable that carries data.
              Select <b>Install</b>, pick the board, and choose your Wi-Fi when it asks.</p>
            @if (installBlocked(); as why) {
              <p class="cant">{{ why }}</p>
            } @else {
              <div class="row"><button class="btn-primary" type="button" (click)="install()" [disabled]="installing()">Install</button></div>
            }
          </li>
          <li>
            <b>Plug it in near the device</b>
            <p>With any USB charger, near the bathroom scale or whatever HomeHub can’t hear from where it is. Within a few metres is best.</p>
          </li>
          <li>
            <b>Add it</b>
            <p>It shows up on this page within a minute or two of joining your Wi-Fi.</p>
            @if (!found().length) { <div class="looking" role="status"><i aria-hidden="true"></i>Looking for relays on your network…</div> }
          </li>
        </ol>
        <div class="row">
          <button class="btn-remove" type="button" (click)="setup.set(false)">Close</button>
          <button class="link" type="button" (click)="setup.set(false); adding.set(true)">Add your own ESPHome relay with its key</button>
        </div>
      </div>
    } @else if (adding()) {
      <div class="card">
        <input [(ngModel)]="newName" placeholder="Name, like Bathroom" autocomplete="off" aria-label="Relay name" />
        <input [(ngModel)]="newHost" placeholder="Address, like homehub-ble-relay-2c2f48.local" autocomplete="off" aria-label="Relay address" />
        <input [(ngModel)]="newKey" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
               placeholder="API key" aria-label="API key" />
        <p class="note">The key is <code>api_key</code> in the relay’s <code>secrets.yaml</code>: 44 characters ending in =.</p>
        @if (addError()) { <span class="err" role="alert">{{ addError() }}</span> }
        <div class="row">
          <button class="btn-primary" type="button" [disabled]="!newName.trim() || !newHost.trim() || !newKey.trim()" (click)="add()">Add</button>
          <button class="btn-remove" type="button" (click)="adding.set(false)">Cancel</button>
        </div>
      </div>
    } @else {
      <button type="button" class="add" (click)="setup.set(true)">+ Set up a Bluetooth relay</button>
    }
  `,
})
export class BleRelaysComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);

  readonly relays = signal<Relay[]>([]);
  readonly errors = signal<Record<number, string>>({});
  readonly adding = signal(false);
  readonly setup = signal(false);
  readonly found = signal<Found[]>([]);
  readonly foundErrors = signal<Record<string, string>>({});
  readonly adopting = signal<string | null>(null);
  readonly installing = signal(false);
  foundNames: Record<string, string> = {};
  readonly addError = signal('');
  edit: Record<number, { host: string; key: string }> = {};
  newName = '';
  newHost = '';
  newKey = '';
  private timer?: ReturnType<typeof setTimeout>;
  private gone = false;

  ngOnInit(): void { this.tick(); }

  ngOnDestroy(): void { this.gone = true; clearTimeout(this.timer); }

  /** The bridge reports now and then: look again, every few seconds while one is being set up. */
  private tick(): void {
    this.load();
    if (this.gone) return;
    const quick = this.setup() || this.found().length > 0 || this.relays().some((r) => r.settingUp);
    this.timer = setTimeout(() => this.tick(), quick ? QUICK_MS : REFRESH_MS);
  }

  private load(): void {
    this.http.get<Relay[]>('/api/ble-relays').subscribe({
      next: (list) => {
        for (const r of list) this.edit[r.id] ??= { host: r.host, key: '' };
        this.relays.set(list);
      },
      error: () => undefined,
    });
    this.http.get<Found[]>('/api/ble-relays/found').subscribe({ next: (f) => this.found.set(f), error: () => undefined });
  }

  /** Why this browser can't install the firmware, or null when it can. */
  installBlocked(): string | null {
    if (typeof window === 'undefined') return null;
    if (!window.isSecureContext) {
      return 'Installing needs HomeHub’s https:// address, such as the Tailscale one, on a computer with Chrome or Edge. Open this page there.';
    }
    if (!('serial' in navigator)) return 'Installing needs Chrome or Edge on a computer. Open this page there.';
    return null;
  }

  /** ESP Web Tools: picks the board's USB port, installs the firmware for its chip, then asks for the Wi-Fi. */
  async install(): Promise<void> {
    this.installing.set(true);
    try {
      const { connect } = await import('esp-web-tools/dist/connect.js');
      const el = document.createElement('esp-web-install-button') as unknown as Parameters<typeof connect>[0];
      el.setAttribute('manifest', MANIFEST);
      const stopGuard = guardWifiPassword((device) => {
        if (device) this.http.post('/api/ble-relays/installed', { device }).subscribe({ next: () => this.load(), error: () => undefined });
      });
      await connect(el);
      // No board picked: no dialog to watch.
      if (!document.querySelector('ewt-install-dialog')) stopGuard();
    } finally {
      this.installing.set(false);
    }
  }

  adopt(f: Found): void {
    const name = (this.foundNames[f.mac] ?? '').trim();
    if (!name) return;
    this.adopting.set(f.mac);
    this.foundErrors.update((e) => ({ ...e, [f.mac]: '' }));
    this.http.post<Relay>('/api/ble-relays/adopt', { mac: f.mac, name, ...(f.installedHere ? {} : { mine: true }) }).subscribe({
      next: () => { this.adopting.set(null); this.setup.set(false); delete this.foundNames[f.mac]; this.load(); },
      error: (e) => { this.adopting.set(null); this.foundErrors.update((x) => ({ ...x, [f.mac]: e.error?.error ?? 'That didn’t work. Try again.' })); },
    });
  }

  status(r: Relay): string {
    if (r.settingUp) return r.error ? 'Not set up yet' : 'Setting up…';
    if (r.connected === null) return 'Waiting for the voice bridge';
    return r.connected ? 'Connected' : 'Not connected';
  }

  when(at: string): string { return whenText(at); }

  private replace(r: Relay): void {
    this.relays.update((list) => list.map((x) => (x.id === r.id ? r : x)));
    this.errors.update((e) => ({ ...e, [r.id]: '' }));
  }

  private failed(id: number, err: { error?: { error?: string } }): void {
    this.errors.update((e) => ({ ...e, [id]: err.error?.error ?? 'That didn’t work. Try again.' }));
  }

  rename(r: Relay, name: string): void {
    if (!name.trim() || name.trim() === r.name) return;
    this.http.patch<Relay>(`/api/ble-relays/${r.id}`, { name: name.trim() }).subscribe({ next: (x) => this.replace(x), error: (e) => this.failed(r.id, e) });
  }

  saveConnection(r: Relay): void {
    const e = this.edit[r.id];
    const key = e.key.trim();
    if (key && !KEY.test(key)) return this.failed(r.id, { error: { error: 'That key doesn’t look right: 44 characters ending in =.' } });
    this.http.patch<Relay>(`/api/ble-relays/${r.id}`, { host: e.host.trim(), ...(key ? { key } : {}) }).subscribe({
      next: (x) => { e.key = ''; this.replace(x); },
      error: (err) => this.failed(r.id, err),
    });
  }

  remove(r: Relay): void {
    if (!confirm(`Remove ${r.name}? HomeHub stops hearing the scale through it. Weigh-ins already saved stay.`)) return;
    this.http.delete(`/api/ble-relays/${r.id}`).subscribe(() => this.load());
  }

  add(): void {
    this.addError.set('');
    const key = this.newKey.trim();
    if (!KEY.test(key)) return this.addError.set('That key doesn’t look right: 44 characters ending in =.');
    this.http.post<Relay>('/api/ble-relays', { name: this.newName.trim(), host: this.newHost.trim(), key }).subscribe({
      next: () => { this.newName = this.newHost = this.newKey = ''; this.adding.set(false); this.load(); },
      error: (e) => this.addError.set(e.error?.error ?? 'That didn’t work. Try again.'),
    });
  }
}
