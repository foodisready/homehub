import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { whenText } from '../body/body-logic';

interface Relay {
  id: number;
  name: string;
  host: string;
  hasKey: boolean;
  /** Null: the voice bridge hasn't said yet (it isn't running, or hasn't picked up this relay). */
  connected: boolean | null;
  error: string | null;
  reportedAt: string | null;
  scaleSeenAt: string | null;
  lastWeighInAt: string | null;
}

/** The ESPHome API key: 32 bytes in base64. */
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const REFRESH_MS = 15_000;

/**
 * Bluetooth relays on the Sensors page (admins): small ESPHome boards near a Bluetooth device the HomeHub box
 * can't hear, such as the bathroom scale. The voice bridge connects to each and reads the scale through it.
 */
@Component({
  selector: 'app-ble-relays',
  standalone: true,
  imports: [FormsModule, RouterLink],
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
        @if (r.connected === false && r.error) { <p class="why">{{ r.error }}</p> }
        <dl class="facts">
          <dt>Scale last heard</dt><dd>{{ r.scaleSeenAt ? when(r.scaleSeenAt) : 'Not yet: step on the scale' }}</dd>
          <dt>Last weigh-in</dt><dd>{{ r.lastWeighInAt ? when(r.lastWeighInAt) : 'None yet' }}</dd>
        </dl>
        <details>
          <summary>Address and key</summary>
          <div class="fields">
            <input [(ngModel)]="edit[r.id].host" placeholder="Address, like homehub-ble-relay-2c2f48.local" autocomplete="off" aria-label="Relay address" />
            <input [(ngModel)]="edit[r.id].key" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
                   [placeholder]="r.hasKey ? 'Key saved' : 'API key'" aria-label="API key" />
            <p class="note">The key is <code>api_key</code> in the relay’s <code>secrets.yaml</code>. Leave it blank to keep the saved one.</p>
          </div>
          <div class="row" style="margin-top: 0.5rem">
            <button class="btn-primary" type="button" (click)="saveConnection(r)">Save</button>
            <button class="btn-remove" type="button" (click)="remove(r)">Remove relay</button>
          </div>
        </details>
        @if (errors()[r.id]) { <span class="err" role="alert">{{ errors()[r.id] }}</span> }
      </div>
    }

    @if (adding()) {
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
      <button type="button" class="add" (click)="adding.set(true)">+ Add Bluetooth relay</button>
    }
  `,
})
export class BleRelaysComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);

  readonly relays = signal<Relay[]>([]);
  readonly errors = signal<Record<number, string>>({});
  readonly adding = signal(false);
  readonly addError = signal('');
  edit: Record<number, { host: string; key: string }> = {};
  newName = '';
  newHost = '';
  newKey = '';
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.load();
    // The bridge reports the connection now and then: look again.
    this.timer = setInterval(() => this.load(), REFRESH_MS);
  }

  ngOnDestroy(): void { clearInterval(this.timer); }

  private load(): void {
    this.http.get<Relay[]>('/api/ble-relays').subscribe({
      next: (list) => {
        for (const r of list) this.edit[r.id] ??= { host: r.host, key: '' };
        this.relays.set(list);
      },
      error: () => undefined,
    });
  }

  status(r: Relay): string {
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
