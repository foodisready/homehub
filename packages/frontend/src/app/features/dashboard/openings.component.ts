import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SocketService } from '../../core/socket/socket.service';
import { AuthService } from '../../core/auth/auth.service';
import { alarmWords, clock, freshness, since, summarize, type GarageAlert, type Opening, type OpeningsView } from './openings-summary';

/**
 * What's open, at a glance, at the top of Home and the wall display: the garage doors and the alarm's
 * doors and windows, in one line ("All closed · Garage ✓ · Doors ✓ · Windows ✓", or "Garage Left open
 * for 25 min · since 5:22 PM"). Tap for each one, a Close button on an open garage door, and, for admins, the garage alert.
 * Hidden when HomeHub knows of nothing that opens.
 */
@Component({
  selector: 'app-openings',
  standalone: true,
  styles: [`
    :host { display: block; margin-bottom: 1rem; }
    .strip { padding: 0; overflow: hidden; }
    .strip.warn { border-color: #f59e0b99; }
    .head { display: flex; align-items: center; gap: .65rem; width: 100%; padding: .6rem .75rem; background: none; color: inherit; text-align: left; border-radius: 0; flex-wrap: wrap; }
    .dot { width: 1.6rem; height: 1.6rem; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; font-size: .85rem; font-weight: 800; background: #22c55e29; color: #4ade80; }
    .warn .dot { background: #f59e0b29; color: #fbbf24; }
    .headline { font-weight: 700; font-size: .95rem; min-width: 0; overflow-wrap: anywhere; }
    .warn .headline { color: #fbbf24; }
    .chips { display: flex; gap: .35rem; flex-wrap: wrap; flex: 1; min-width: 0; }
    .chip { font-size: .75rem; border-radius: 99px; padding: .05rem .5rem; border: 1px solid var(--border); color: var(--text-muted); white-space: nowrap; }
    .chip.ok { color: #4ade80; border-color: #22c55e55; }
    .chip.warn { color: #fbbf24; border-color: #f59e0b66; }
    .alarm { font-size: .78rem; color: var(--text-muted); white-space: nowrap; margin-left: auto; }
    .alarm.armed { color: #fca5a5; }
    .chev { color: var(--text-muted); font-size: .8rem; }
    .body { border-top: 1px solid #ffffff14; padding: .25rem .75rem .7rem; }
    h4 { margin: .55rem 0 .15rem; font-size: .72rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; gap: .6rem; padding: .35rem 0; font-size: .85rem; border-bottom: 1px solid #ffffff0d; }
    li:last-child { border-bottom: none; }
    .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .what { color: var(--text-muted); white-space: nowrap; font-size: .8rem; }
    li.open .what { color: #fbbf24; font-weight: 600; }
    li i { width: 7px; height: 7px; border-radius: 50%; background: #64748b; flex-shrink: 0; }
    li.open i { background: #fbbf24; }
    li.ok i { background: #22c55e; }
    .close { padding: .35rem .8rem; border-radius: 8px; border: 1px solid #f59e0b99; background: var(--bg); color: #fbbf24; font-weight: 600; font-size: .8rem; }
    .ask { display: flex; gap: .4rem; align-items: center; flex-wrap: wrap; }
    .ask button { padding: .35rem .7rem; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: .8rem; }
    .ask .yes { border-color: #f59e0b99; color: #fbbf24; font-weight: 600; }
    .note { font-size: .78rem; color: var(--text-muted); margin: .3rem 0 0; }
    .err { font-size: .8rem; color: #fca5a5; margin: .3rem 0 0; }
    .alert select { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: .2rem .35rem; font-size: .82rem; }
    .alert { display: grid; grid-template-columns: 1fr 1fr; gap: .45rem .5rem; align-items: center; font-size: .82rem; margin-top: .3rem; max-width: 26rem; }
    .alert label { grid-column: 1 / -1; display: flex; align-items: center; gap: .45rem; white-space: nowrap; }
    .alert label input { margin: 0; width: 1.1rem; height: 1.1rem; flex: none; }
    .alert select { width: 100%; min-width: 0; }
    .fresh { display: flex; align-items: center; gap: .35rem; width: 100%; padding: 0 .75rem .5rem 3.0rem; margin-top: -.25rem; background: none; border: none; border-radius: 0; color: var(--text-muted); font-size: .74rem; text-align: left; cursor: pointer; }
    .fresh.warn { color: #fbbf24; }
    .fresh .spin { display: inline-block; }
    .fresh.busy .spin { animation: spin 1s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .fresh.busy .spin { animation: none; } }
  `],
  template: `
    @if (view(); as v) {
      @if (summary(); as s) {
        <section class="card strip" [class.warn]="s.tone === 'warn'" aria-label="Doors, windows and garage">
          <button class="head" type="button" [attr.aria-expanded]="open()" (click)="open.set(!open())">
            <span class="dot" aria-hidden="true">{{ s.tone === 'ok' ? '✓' : '!' }}</span>
            <span class="headline" role="status">{{ s.headline }}</span>
            @if (s.chips.length) {
              <span class="chips">@for (c of s.chips; track c.label) {<span class="chip" [class]="'chip ' + c.tone">{{ c.label }}</span>}</span>
            }
            @if (alarm(); as a) { <span class="alarm" [class.armed]="a !== 'Alarm off'">{{ a }}</span> }
            <span class="chev" aria-hidden="true">{{ open() ? '▲' : '▼' }}</span>
          </button>
          @if (fresh(); as f) {
            <button class="fresh" type="button" [class.warn]="f.tone === 'warn'" [class.busy]="checking()" (click)="checkNow()" [disabled]="checking()"
              [attr.aria-label]="(checking() ? 'Checking the garage and alarm now' : f.label) + '. Tap to check again now.'">
              <span class="spin" aria-hidden="true">↻</span><span role="status">{{ checking() ? 'Checking…' : f.label }}</span>
            </button>
          }

          @if (open()) {
            <div class="body">
              @if (garages().length) {
                <h4>Garage</h4>
                <ul>
                  @for (o of garages(); track o.key) {
                    <li [class.open]="o.state === 'open'" [class.ok]="o.state === 'closed'">
                      <i aria-hidden="true"></i>
                      <span class="name">{{ o.name }}</span>
                      @if (o.state === 'open' && confirming() === o.key) {
                        <span class="ask" role="group" [attr.aria-label]="'Close ' + o.name + '?'">
                          <span>Close {{ o.name }}?</span>
                          <button class="yes" type="button" (click)="close(o)" [disabled]="closing()">Close</button>
                          <button type="button" (click)="confirming.set(null)">Cancel</button>
                        </span>
                      } @else {
                        <span class="what">{{ words(o) }}</span>
                        @if (o.state === 'open' && o.deviceId !== undefined) {
                          <button class="close" type="button" (click)="confirming.set(o.key)">Close</button>
                        }
                      }
                    </li>
                  }
                </ul>
              }
              @for (g of groups(); track g.title) {
                <h4>{{ g.title }}</h4>
                <ul>
                  @for (o of g.open; track o.key) {
                    <li class="open"><i aria-hidden="true"></i><span class="name">{{ o.name }}</span><span class="what">{{ words(o) }}</span></li>
                  }
                  @if (g.closed) { <li class="ok"><i aria-hidden="true"></i><span class="name">{{ g.open.length ? 'The rest' : 'All' }} closed</span><span class="what">{{ g.closed }}</span></li> }
                  @for (o of g.unknown; track o.key) {
                    <li><i aria-hidden="true"></i><span class="name">{{ o.name }}</span><span class="what">Not answering</span></li>
                  }
                </ul>
              }
              @if (unwatched().length; as n) {
                <h4>No open/closed status</h4>
                <p class="note">{{ unwatchedNames() }}. {{ n === 1 ? 'This sensor doesn’t' : 'These sensors don’t' }} report open or closed to Alarm.com (it says “Not Monitored”), so HomeHub can’t tell whether {{ n === 1 ? 'it’s' : 'they’re' }} open. That’s only what’s reported: the alarm panel itself still uses {{ n === 1 ? 'it' : 'them' }} when armed. Your alarm company may be able to turn on reporting.</p>
              }
              @if (fresh()?.detail; as why) { <p class="err" role="status">{{ why }}</p> }
              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }

              @if (admin() && garages().length) {
                <h4>When a garage door is left open</h4>
                <div class="alert">
                  <label><input type="checkbox" [checked]="v.garageAlert.on" (change)="saveAlert({ on: $any($event.target).checked })" /> Tell everyone after</label>
                  <select [value]="v.garageAlert.minutes" (change)="saveAlert({ minutes: +$any($event.target).value })" [disabled]="!v.garageAlert.on" aria-label="Minutes open before telling">
                    @for (m of minuteChoices(); track m) { <option [value]="m" [selected]="m === v.garageAlert.minutes">{{ m }} minutes</option> }
                  </select>
                  <select [value]="v.garageAlert.when" (change)="saveAlert({ when: $any($event.target).value })" [disabled]="!v.garageAlert.on" aria-label="When">
                    <option value="dark" [selected]="v.garageAlert.when === 'dark'">after dark</option>
                    <option value="always" [selected]="v.garageAlert.when === 'always'">any time</option>
                  </select>
                </div>
                <p class="note">A notification to every phone with HomeHub’s notifications on, and once more 45 minutes later if it’s still open.</p>
              }
            </div>
          }
        </section>
      }
    }
  `,
})
export class OpeningsComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly socket = inject(SocketService);
  private readonly auth = inject(AuthService);

  readonly view = signal<OpeningsView | null>(null);
  readonly open = signal(false);
  readonly confirming = signal<string | null>(null);
  readonly closing = signal(false);
  readonly error = signal('');
  private readonly now = signal(Date.now());
  /** 10 to 60 minutes, and the one saved if it's something else (the API takes 5 to 240). */
  readonly minuteChoices = computed(() => [...new Set([10, 15, 20, 30, 45, 60, this.view()?.garageAlert.minutes ?? 15])].sort((a, b) => a - b));

  readonly admin = computed(() => this.auth.user()?.role === 'admin');
  readonly summary = computed(() => { const v = this.view(); return v ? summarize(v, this.now()) : null; });
  readonly alarm = computed(() => { const v = this.view(); return v ? alarmWords(v) : null; });
  readonly garages = computed(() => (this.view()?.items ?? []).filter((i) => i.kind === 'garage'));
  readonly unwatched = computed(() => (this.view()?.items ?? []).filter((i) => i.state === 'unwatched'));
  readonly unwatchedNames = computed(() => this.unwatched().map((o) => o.name).join(', '));
  /** "Checked just now": how fresh the strip is; tapped, it checks again now. */
  readonly fresh = computed(() => { const v = this.view(); return v ? freshness(v, this.now()) : null; });
  readonly checking = signal(false);
  readonly groups = computed(() => (['door', 'window'] as const)
    .map((k) => {
      const all = (this.view()?.items ?? []).filter((i) => i.kind === k);
      return {
        title: k === 'door' ? 'Doors' : 'Windows',
        open: all.filter((i) => i.state === 'open'),
        closed: all.filter((i) => i.state === 'closed').length,
        unknown: all.filter((i) => i.state === 'unknown'),
      };
    })
    .filter((g) => g.open.length || g.closed || g.unknown.length));

  private stops: (() => void)[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private pending?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.load();
    // A door or the garage changed: read again, once for a burst of changes.
    const soon = () => { clearTimeout(this.pending); this.pending = setTimeout(() => this.load(), 400); };
    this.stops.push(this.socket.onAlarmState(soon));
    this.stops.push(this.socket.onDeviceState((e) => { if (this.garages().some((g) => g.deviceId === e.id)) soon(); }));
    // How long things have been open moves on; and every 30 s in case an event was missed.
    let tick = 0;
    this.timer = setInterval(() => {
      if (document.hidden) return;
      this.now.set(Date.now());
      if (++tick % 3 === 0) this.load();
    }, 10_000);
  }

  ngOnDestroy(): void {
    this.stops.forEach((s) => s());
    clearInterval(this.timer);
    clearTimeout(this.pending);
  }

  load(): void {
    this.http.get<OpeningsView>('/api/openings').subscribe({ next: (v) => { this.view.set(v); this.now.set(Date.now()); }, error: () => undefined });
  }

  /** Asks the garage openers and Alarm.com again now (HomeHub does it at most every 30 s), then shows what they say. */
  checkNow(): void {
    if (this.checking()) return;
    this.checking.set(true);
    this.http.post<OpeningsView>('/api/openings/check', {}).subscribe({
      next: (v) => { this.view.set(v); this.now.set(Date.now()); this.checking.set(false); },
      error: () => { this.checking.set(false); this.load(); },
    });
  }

  words(o: Opening): string {
    if (o.state === 'open') return o.openSince ? `Open for ${since(o.openSince, this.now())} · since ${clock(o.openSince, this.now())}` : 'Open';
    if (o.state === 'closed') return 'Closed';
    return 'Not answering';
  }

  close(o: Opening): void {
    if (o.deviceId === undefined) return;
    this.closing.set(true);
    this.error.set('');
    this.http.post(`/api/devices/${o.deviceId}/off`, {}).subscribe({
      next: () => { this.closing.set(false); this.confirming.set(null); this.load(); },
      error: () => { this.closing.set(false); this.error.set(`Couldn’t close ${o.name}. Try again, or use the opener.`); },
    });
  }

  saveAlert(change: Partial<GarageAlert>): void {
    this.http.put<GarageAlert>('/api/openings/garage-alert', change).subscribe({
      next: (a) => this.view.update((v) => (v ? { ...v, garageAlert: a } : v)),
      error: () => this.error.set('Couldn’t save the garage alert. Try again.'),
    });
  }
}
