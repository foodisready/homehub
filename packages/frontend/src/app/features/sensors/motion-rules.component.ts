import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SocketService } from '../../core/socket/socket.service';
import type { Device } from '../../shared/models/device.model';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';
import { CloseXComponent } from '../../shared/close-x.component';

interface MotionRule {
  id:              number;
  name:            string;
  deviceId:        number;
  deviceAlias:     string;
  /** Every light the rule switches, first light first, each with its own turn-off status. */
  lights:          { deviceId: number; alias: string; status: { kind: string; offAt?: string } }[];
  offAfterMinutes: number;
  turnOnWithMotion: boolean;
  sensorIp:        string | null;
  sensorUsername:  string | null;
  hasSensorPassword: boolean;
  occupied:        boolean;
  lastMotionAt:    string | null;
  status:          { kind: string; offAt?: string };
  turnOnWhen:      'always' | 'dark' | 'sun' | 'hours';
  darkBelowLux:    number;
  sunOffsetMinutes: number;
  hoursFrom:       string;
  hoursTo:         string;
  lastLux:         number | null;
  lastLuxAt:       string | null;
  skipped:         { at: string; reason: string } | null;
  sunToday:        { darkFrom: string; darkUntil: string; located: boolean } | null;
  /** A Ring camera whose motion and doorbell presses also count as motion. */
  ringCameraId:    number | null;
  ringCameraName:  string | null;
}

interface RingCameraChoice { id: number; name: string; label: string; isDoorbell: boolean }

/** "Dark" and "dim" as a Shelly Motion's own light bands put them. */
const LUX_CHOICES = [
  { lux: 50, label: 'Very dark (below 50 lux)' },
  { lux: 100, label: 'Dark (below 100 lux)' },
  { lux: 300, label: 'Dim (below 300 lux)' },
  { lux: 500, label: 'Not bright (below 500 lux)' },
];
// A motion that didn't switch the light on is mentioned for this long.
const SKIPPED_SHOWN_MS = 60 * 60_000;

const REFRESH_MS = 5000;

interface FoundSensor { ip: string; name: string; model: string; needsLogin: boolean; usedBy: string | null }

@Component({
  selector: 'app-motion-rules',
  standalone: true,
  imports: [CloseXComponent, SecretInputDirective, DatePipe, FormsModule],
  styles: [`
    .title { font-size: 1.1rem; font-weight: 700; margin: 2rem 0 0.25rem; }
    .sub { color: var(--text-muted); font-size: 0.85rem; margin-bottom: 0.75rem; }
    .rule, .form {
      display: flex; flex-direction: column; gap: 0.6rem;
      padding: 1rem; margin-bottom: 0.75rem;
      border: 1px solid var(--border); border-radius: 8px; background: var(--surface);
    }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
    .head input.name { flex: 1 1 12rem; min-width: 0; width: auto; font-weight: 600; }
    .meta { color: var(--text-muted); font-size: 0.82rem; }
    .fields { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
    .fields input, .fields select { flex: 1 1 10rem; min-width: 0; width: auto; }
    .fields input.minutes { flex: 0 1 6rem; }
    .fields input.time { flex: 0 1 8rem; }
    .when { display: flex; flex-direction: column; gap: 0.45rem; margin-left: 1.6rem; }
    select {
      font-family: inherit; font-size: 1rem; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.9rem;
    }
    .check { display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; }
    .check input { width: auto; }
    .countdown { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
    .ok { color: #4ade80; font-size: 0.85rem; }
    .err { color: #f87171; font-size: 0.85rem; }
    .found { list-style: none; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
    .found li + li { border-top: 1px solid var(--border); }
    .found button { display: flex; flex-direction: column; gap: 0.15rem; width: 100%; text-align: left; background: transparent;
      color: var(--text); border-radius: 0; padding: 0.55rem 0.75rem; font-size: 0.88rem; }
    .found button:hover, .found button.picked { background: rgba(59,130,246,0.15); }
    .found .used { color: var(--text-muted); font-size: 0.78rem; white-space: nowrap; }
    .sensor { display: flex; flex-direction: column; gap: 0.45rem; padding: 0.6rem 0.75rem; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); }
    .sensor-now { display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap; }
    .lights { display: flex; flex-direction: column; gap: 0.4rem; }
    .light { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .light .alias { flex: 1 1 8rem; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
    .lights select { width: 100%; }
    .btn-x { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.6rem; font-size: 0.8rem; line-height: 1; }
    .card-rule { display: grid; gap: 0.2rem; width: 100%; text-align: left; padding: 0.85rem 1rem; margin-bottom: 0.6rem; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); color: var(--text); font: inherit; cursor: pointer; }
    .card-rule:hover { border-color: var(--accent); }
    .card-rule .what { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: baseline; font-size: 0.93rem; }
    .card-rule .arrow { color: var(--text-muted); }
    .card-rule .how { font-size: 0.8rem; color: var(--text-muted); }
    .card-rule .now { font-size: 0.8rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .card-rule .now.live { color: #4ade80; font-weight: 600; }
    .card-rule .now.warn { color: #fbbf24; }
    .meta .warn { color: #fbbf24; }
    .add { width: 100%; border: 1px dashed var(--border); border-radius: 16px; padding: 0.8rem; background: none; color: var(--accent); font-weight: 600; }
    .page-in { animation: hh-slide .28s cubic-bezier(.2, .8, .2, 1); }
    .btn-remove { background: transparent; border: 1px solid var(--border); color: var(--text-muted); padding: 0.3rem 0.7rem; font-size: 0.8rem; }
  `],
  template: `
    @if (openId() === null) {
      <h2 class="title">Motion lights</h2>
      <p class="sub">Turns a light off when a room has had no motion for a while, and can turn it on when motion starts. Tap one to change it.</p>
      @for (rule of rules(); track rule.id) {
        <button type="button" class="card-rule" (click)="openRule(rule.id)">
          <span class="what"><b>{{ sensorName(rule) }}</b><span class="arrow" aria-hidden="true">→</span><b>{{ lightNames(rule) }}</b></span>
          <span class="how">{{ summary(rule) }}</span>
          <span class="now" [class.live]="rule.status.kind === 'occupied' || rule.status.kind === 'counting'" [class.warn]="!hasSensor(rule) || rule.status.kind === 'offline' || rule.status.kind === 'no_power'">{{ nowText(rule) }}</span>
        </button>
      }
      <button type="button" class="add" (click)="openRule('new')">+ Add motion light</button>
    } @else {
      <div class="hh-pagebar">
        <button type="button" class="hh-back" (click)="closeRule()" aria-label="Back to Sensors"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg></button>
        <h2>{{ openRuleName() }}</h2>
      </div>
    }

    @for (rule of openRules(); track rule.id) {
      <div class="rule page-in">
        <div class="head">
          <input class="name" [ngModel]="rule.name" aria-label="Rule name" autocomplete="off"
                 (change)="save(rule, { name: value($event) })" />
          <button class="btn-remove" (click)="removing.set(rule)">Remove</button>
        </div>
        <div class="meta">
          @switch (rule.status.kind) {
            @case ('waiting') { Waiting for the sensor's first report, so this rule isn't active yet }
            @case ('occupied') { Motion detected. {{ rule.lights.length > 1 ? 'The lights stay on.' : 'The light stays on.' }} }
            @case ('counting') { <span class="countdown">{{ offTimesDiffer(rule) ? 'First light turns off in' : 'Turns off in' }} {{ countdown(rule.status) }}</span> }
            @case ('off_cooldown') {
              @if (rule.ringCameraId !== null) { {{ offText(rule) }} There was motion a moment ago. }
              @else { {{ offText(rule) }} The sensor needs about a minute without motion before motion can turn {{ rule.lights.length > 1 ? 'them' : 'it' }} on again. }
            }
            @case ('held') { {{ rule.lights.length > 1 ? 'A light is' : 'The light is' }} on a keep-on timer, so this rule won't turn it off yet. }
            @case ('offline') { {{ rule.lights.length > 1 ? 'The lights are offline.' : 'The light is offline.' }} }
            @case ('no_power') { {{ noPowerNote(rule) }} }
            @default { {{ offText(rule) }} Last motion {{ rule.lastMotionAt | date:'short' }} }
          }
          @if (rule.status.kind !== 'no_power' && noPowerNote(rule); as note) { <div class="warn">{{ note }}</div> }
          @if (skippedNote(rule); as note) { <div>{{ note }}</div> }
        </div>
        <div class="sensor">
          <div class="sensor-now">
            <span class="meta">Sensor</span>
            @if (rule.ringCameraId !== null) {
              <strong>Ring {{ ringIsDoorbell(rule) ? 'doorbell' : 'camera' }}: {{ rule.ringCameraName ?? 'removed from HomeHub' }}</strong>
            } @else if (rule.sensorIp) {
              <strong>Shelly Motion at {{ rule.sensorIp }}</strong>
            } @else {
              <strong>None yet</strong>
            }
          </div>
          @if (rule.ringCameraId !== null) {
            <span class="meta">Motion it sees{{ ringIsDoorbell(rule) ? ', and the doorbell ringing,' : '' }} turns on {{ rule.lights.length > 1 ? 'these lights' : 'this light' }}, a few seconds after it happens. {{ rule.lights.length > 1 ? 'They go' : 'The light goes' }} off when it has seen nothing for the minutes below.</span>
          }
          @if (connecting() !== rule.id) {
            <div class="fields">
              <button class="btn-remove" type="button" (click)="startConnect(rule)">
                {{ rule.sensorIp ? 'Reconnect the Shelly Motion' : 'Use a Shelly Motion' }}
              </button>
              @if (ringCameras().length) {
                <select [attr.aria-label]="'Ring camera for ' + rule.name" [ngModel]="rule.ringCameraId" (ngModelChange)="useRing(rule, $event)">
                  @if (rule.ringCameraId === null) { <option [ngValue]="null" disabled>Use a Ring camera…</option> }
                  @for (c of ringCameras(); track c.id) { <option [ngValue]="c.id">Ring: {{ c.label }}</option> }
                  @if (rule.ringCameraId !== null) { <option [ngValue]="null">No sensor</option> }
                </select>
              }
            </div>
          }
        </div>
        <div class="lights" role="group" [attr.aria-label]="'Lights for ' + rule.name">
          @for (light of rule.lights; track light.deviceId) {
            <div class="light">
              <span class="alias">{{ light.alias }}</span>
              @if (deviceById(light.deviceId); as device) {
                <span class="meta">{{ lightState(rule, light, device) }}</span>
                <button class="btn-remove" [disabled]="switching() === device.id || !device.online" (click)="switchLight(rule, device, !device.state)">
                  {{ device.state ? 'Turn off' : 'Turn on' }}
                </button>
              }
              @if (rule.lights.length > 1) {
                <button class="btn-x" type="button" [attr.aria-label]="'Remove ' + light.alias + ' from ' + rule.name"
                        title="Remove from this rule" (click)="removeLight(rule, light.deviceId)">✕</button>
              }
            </div>
          }
          @if (otherLights(rule).length) {
            <select [attr.aria-label]="'Add a light to ' + rule.name" (change)="addLight(rule, $event)">
              <option value="" selected disabled>Add another light…</option>
              @for (device of otherLights(rule); track device.id) {
                <option [value]="device.id">{{ device.alias }}</option>
              }
            </select>
          }
        </div>
        <div class="fields">
          <label class="meta" [for]="'minutes-' + rule.id">Turn off after (minutes)</label>
          <input class="minutes" type="number" min="1" max="1440" [id]="'minutes-' + rule.id"
                 [ngModel]="rule.offAfterMinutes" (change)="save(rule, { offAfterMinutes: toNumber($event) })" />
        </div>
        <label class="check">
          <input type="checkbox" [checked]="rule.turnOnWithMotion" (change)="save(rule, { turnOnWithMotion: checked($event) })" />
          Turn on when motion starts
        </label>
        @if (rule.turnOnWithMotion) {
          <div class="when">
            <div class="fields">
              <label class="meta" [for]="'when-' + rule.id">Only</label>
              <select [id]="'when-' + rule.id" [ngModel]="rule.turnOnWhen" (ngModelChange)="save(rule, { turnOnWhen: $event })">
                <option value="always">Any time</option>
                <option value="dark" [disabled]="!rule.sensorIp">When the room is dark{{ rule.sensorIp ? '' : ' (needs a Shelly Motion)' }}</option>
                <option value="sun">Between sunset and sunrise</option>
                <option value="hours">Between set hours</option>
              </select>
            </div>
            @switch (rule.turnOnWhen) {
              @case ('dark') {
                <div class="fields">
                  <label class="meta" [for]="'lux-' + rule.id">Dark means</label>
                  <select [id]="'lux-' + rule.id" [ngModel]="rule.darkBelowLux" (ngModelChange)="save(rule, { darkBelowLux: $event })">
                    @for (c of luxChoices(rule); track c.lux) { <option [ngValue]="c.lux">{{ c.label }}</option> }
                  </select>
                </div>
                <span class="meta">
                  The sensor measures the light each time it sees motion.
                  @if (rule.lastLux !== null) { Last reading: <strong>{{ rule.lastLux }} lux</strong> at {{ rule.lastLuxAt | date:'shortTime' }}. }
                  @else { Its first reading shows here after the next motion. }
                  If the light can't be read, the light turns on anyway.
                </span>
              }
              @case ('sun') {
                <div class="fields">
                  <label class="meta" [for]="'offset-' + rule.id">Start before sunset and end after sunrise by (minutes)</label>
                  <input class="minutes" type="number" min="0" max="180" [id]="'offset-' + rule.id"
                         [ngModel]="rule.sunOffsetMinutes" (change)="save(rule, { sunOffsetMinutes: toNumber($event) })" />
                </div>
                @if (rule.sunToday; as sun) {
                  <span class="meta">Today: from {{ sun.darkFrom | date:'shortTime' }} until {{ sun.darkUntil | date:'shortTime' }}.
                    @if (!sun.located) { <span class="err">These are for an example location: set your home's location in Settings → Home.</span> }
                  </span>
                } @else {
                  <span class="meta">There's no sunset here today, so motion turns the light on any time.</span>
                }
              }
              @case ('hours') {
                <div class="fields">
                  <label class="meta" [for]="'from-' + rule.id">From</label>
                  <input class="time" type="time" [id]="'from-' + rule.id" [ngModel]="rule.hoursFrom" (change)="save(rule, { hoursFrom: value($event) })" />
                  <label class="meta" [for]="'to-' + rule.id">until</label>
                  <input class="time" type="time" [id]="'to-' + rule.id" [ngModel]="rule.hoursTo" (change)="save(rule, { hoursTo: value($event) })" />
                </div>
                <span class="meta">A range like 17:00 until 08:00 runs overnight.</span>
              }
            }
            <span class="meta">Only stops motion turning {{ rule.lights.length > 1 ? 'the lights' : 'the light' }} on. Turning {{ rule.lights.length > 1 ? 'them' : 'it' }} off after no motion, the switch, the app and voice work as usual.</span>
          </div>
        }
        @if (connecting() === rule.id) {
          <div class="fields">
            <button class="btn-remove" type="button" (click)="findSensors()" [disabled]="searching()">
              {{ searching() ? 'Searching…' : 'Find sensors' }}
            </button>
            @if (searching()) { <span class="meta">Press each sensor's button to wake it. This takes a few seconds.</span> }
          </div>
          @if (searched() && !searching()) {
            @if (found().length) {
              <ul class="found" aria-label="Motion sensors found">
                @for (f of found(); track f.ip) {
                  <li><button type="button" [class.picked]="sensorIp === f.ip" (click)="pick(f)">
                    <span>{{ f.name }} <span class="meta">· {{ f.ip }}</span></span>
                    @if (f.usedBy === rule.name) { <span class="used">This rule's sensor</span> }
                    @else if (f.usedBy) { <span class="used">Used by {{ f.usedBy }}: picking it moves it here</span> }
                  </button></li>
                }
              </ul>
            } @else {
              <span class="meta">No motion sensors answered. Press the sensor's button to wake it, then search again, or enter its address below.</span>
            }
          }
          <div class="fields">
            <input [(ngModel)]="sensorIp" placeholder="Sensor IP address" autocomplete="off" />
            <input [(ngModel)]="username" placeholder="Sensor username" autocomplete="off" />
            <input [(ngModel)]="password" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
                   [placeholder]="rule.hasSensorPassword ? 'Password saved' : 'Sensor password'" />
            <button class="btn-primary" [disabled]="!sensorIp.trim() || busy()" (click)="connect(rule)">
              {{ busy() ? 'Connecting…' : 'Connect' }}
            </button>
          </div>
          <span class="meta">Press the sensor's button first to wake it. HomeHub saves this login, so you won't need to enter it again.</span>
          <div><button class="btn-remove" type="button" (click)="connecting.set(null)">Cancel</button></div>
        }
        @if (messageFor() === rule.id && message()) {
          <span [class]="failed() ? 'err' : 'ok'">{{ message() }}</span>
        }
      </div>
    }

    @if (openId() === 'new') {
    <div class="form page-in">
      <p class="meta">Name it, pick the first light and how long to wait. Next, you choose its sensor: a Shelly Motion or a Ring camera.</p>
      <div class="fields">
        <input [(ngModel)]="newName" placeholder="Name, such as Kitchen" autocomplete="off" />
        <select [(ngModel)]="newDeviceId">
          <option [ngValue]="null">Choose a light</option>
          @for (device of lights(); track device.id) {
            <option [ngValue]="device.id">{{ device.alias }}</option>
          }
        </select>
        <input class="minutes" type="number" min="1" max="1440" [(ngModel)]="newMinutes" aria-label="Minutes without motion" />
        <button class="btn-primary" [disabled]="!newName.trim() || !newDeviceId" (click)="create()">Add</button>
      </div>
      <label class="check">
        <input type="checkbox" [(ngModel)]="newTurnOn" />
        Turn on when motion starts
      </label>
      @if (createError()) { <span class="err">{{ createError() }}</span> }
    </div>
    }

    @if (removing(); as r) {
      <div class="hh-scrim" (click)="removing.set(null)">
        <div class="hh-sheet" role="dialog" aria-modal="true" aria-labelledby="rm-title" (click)="$event.stopPropagation()">
          <div class="hh-grab"></div>
          <app-close-x (closed)="removing.set(null)" />
          <h3 id="rm-title">Remove {{ r.name }}?</h3>
          <p class="meta" style="margin:0 0 1rem;line-height:1.45">Motion stops switching {{ r.lights.length > 1 ? 'these lights' : 'this light' }}. The lights and the sensor themselves aren't changed.</p>
          <div class="hh-acts"><button type="button" (click)="removing.set(null)">Cancel</button><button type="button" class="danger" (click)="remove(r)">Remove</button></div>
        </div>
      </div>
    }
  `,
})
export class MotionRulesComponent implements OnInit, OnDestroy {
  private http   = inject(HttpClient);
  private socket = inject(SocketService);
  private stopWatching?: () => void;
  private timers: ReturnType<typeof setInterval>[] = [];
  private now = signal(Date.now());

  readonly rules   = signal<MotionRule[]>([]);
  private devices  = signal<Device[]>([]);
  /** Ring cameras added on the Cameras page, which a rule can use as its sensor. */
  readonly ringCameras = signal<RingCameraChoice[]>([]);
  readonly lights  = computed(() =>
    this.devices().filter((d) => !d.isProtected).sort((a, b) => a.alias.localeCompare(b.alias)));

  newName = '';
  newDeviceId: number | null = null;
  newMinutes = 10;
  newTurnOn = true;
  readonly createError = signal('');

  sensorIp = '';
  username = '';
  password = '';
  readonly connecting = signal<number | null>(null);
  readonly busy       = signal(false);
  readonly message    = signal('');
  readonly messageFor = signal<number | null>(null);
  readonly failed     = signal(false);
  readonly switching  = signal<number | null>(null);
  readonly searching  = signal(false);
  readonly searched   = signal(false);
  readonly found      = signal<FoundSensor[]>([]);

  // ── Each rule as a card; one open at a time as its own page (?rule= in the address) ──
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  /** The open rule, 'new' for adding one, or null for every card. */
  readonly openId = signal<number | 'new' | null>(null);
  /** Tells the page a rule is open, so it can hide the rest. */
  readonly paging = output<boolean>();
  readonly removing = signal<MotionRule | null>(null);
  private openedHere = false;
  readonly openRules = computed(() => this.rules().filter((r) => r.id === this.openId()));
  readonly openRuleName = computed(() => this.openId() === 'new' ? 'New motion light' : this.openRules()[0]?.name ?? 'Motion light');

  openRule(id: number | 'new'): void {
    this.openedHere = true;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { rule: id }, queryParamsHandling: 'merge' });
  }

  closeRule(): void {
    if (this.openedHere) { this.openedHere = false; history.back(); return; }
    void this.router.navigate([], { relativeTo: this.route, queryParams: { rule: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  hasSensor(rule: MotionRule): boolean { return rule.ringCameraId !== null || !!rule.sensorIp; }

  sensorName(rule: MotionRule): string {
    if (rule.ringCameraId !== null) return rule.ringCameraName ?? 'Ring camera';
    return rule.sensorIp ? rule.name : `${rule.name} (no sensor yet)`;
  }

  lightNames(rule: MotionRule): string { return rule.lights.map((l) => l.alias).join(' + '); }

  /** The rule in a line: "On with motion, off after 10 min without motion · after sunset". */
  summary(rule: MotionRule): string {
    const when = { always: '', dark: 'when the room is dark', sun: 'between sunset and sunrise', hours: `${rule.hoursFrom}–${rule.hoursTo}` }[rule.turnOnWhen];
    return `${rule.turnOnWithMotion ? 'On with motion, off' : 'Off'} after ${rule.offAfterMinutes} min without motion${rule.turnOnWithMotion && when ? ' · ' + when : ''}`;
  }

  /** What it's doing now, in a few words. */
  nowText(rule: MotionRule): string {
    if (!this.hasSensor(rule)) return 'Choose its sensor';
    switch (rule.status.kind) {
      case 'waiting': return "Waiting for the sensor's first report";
      case 'occupied': return 'Motion now';
      case 'counting': return `Off in ${this.countdown(rule.status)}`;
      case 'held': return 'On a keep-on timer';
      case 'no_power': return 'No power: wall switch?';
      case 'offline': return rule.lights.length > 1 ? 'Lights offline' : 'Light offline';
      default: return rule.lastMotionAt ? `Off · last motion ${this.ago(rule.lastMotionAt)}` : 'Off';
    }
  }

  private ago(iso: string): string {
    const mins = Math.round((this.now() - Date.parse(iso)) / 60_000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const raw = q.get('rule');
      const id = raw === 'new' ? 'new' : raw && /^\d+$/.test(raw) ? Number(raw) : null;
      if (id === null) this.openedHere = false;
      if (id !== this.openId()) window.scrollTo({ top: 0 });
      this.openId.set(id);
      this.paging.emit(id !== null);
    });
    this.load();
    this.loadDevices();
    this.http.get<{ cameras: RingCameraChoice[] }>('/api/ring').subscribe({ next: (r) => this.ringCameras.set(r.cameras), error: () => undefined });
    // Sensor reports arrive at the backend, so check back for a new status.
    this.timers = [
      setInterval(() => this.now.set(Date.now()), 1000),
      setInterval(() => this.load(), REFRESH_MS),
    ];
    // A light switched by motion should show here, along with the rule's new status.
    this.stopWatching = this.socket.onDeviceState((event) => {
      this.devices.update((list) => list.map((d) => d.id === event.id ? { ...d, state: event.state } : d));
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.stopWatching?.();
    this.timers.forEach(clearInterval);
  }

  /** Why motion just now didn't switch the light on, while the light is still off. */
  skippedNote(rule: MotionRule): string | null {
    const s = rule.skipped;
    if (!s || this.now() - Date.parse(s.at) > SKIPPED_SHOWN_MS || rule.lights.some((l) => this.deviceById(l.deviceId)?.state)) return null;
    const at = new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `Motion at ${at} didn't turn ${rule.lights.length > 1 ? 'the lights' : 'the light'} on: ${s.reason}.`;
  }

  /** The usual choices, plus the rule's own if it's something else. */
  luxChoices(rule: MotionRule): { lux: number; label: string }[] {
    return LUX_CHOICES.some((c) => c.lux === rule.darkBelowLux)
      ? LUX_CHOICES
      : [...LUX_CHOICES, { lux: rule.darkBelowLux, label: `Below ${rule.darkBelowLux} lux` }].sort((a, b) => a.lux - b.lux);
  }

  /** Whether the rule's lights that are counting down turn off at different times, within a second. */
  offTimesDiffer(rule: MotionRule): boolean {
    const times = rule.lights.flatMap((l) => (l.status.kind === 'counting' && l.status.offAt ? [Math.round(Date.parse(l.status.offAt) / 1000)] : []));
    return new Set(times).size > 1;
  }

  offText(rule: MotionRule): string {
    return rule.lights.length > 1 ? 'Lights are off.' : 'Light is off.';
  }

  /** A light's state. With several lights, each one on shows its own countdown, since each one's time starts when it came on. */
  lightState(rule: MotionRule, light: MotionRule['lights'][number], device: Device): string {
    if (!device.online) return 'Offline';
    if (!device.state) return 'Off';
    if (light.status.kind === 'no_power') return 'On, but no power';
    if (rule.lights.length > 1 && light.status.kind === 'counting') return `On, off in ${this.countdown(light.status)}`;
    return 'On';
  }

  /** Lights that are on but drawing no power, usually cut at the wall switch: motion can't light them. */
  noPowerNote(rule: MotionRule): string | null {
    const dark = rule.lights.filter((l) => l.status.kind === 'no_power').map((l) => l.alias);
    if (!dark.length) return null;
    const names = dark.length === 1 ? dark[0] : `${dark.slice(0, -1).join(', ')} and ${dark.at(-1)}`;
    return `${names} ${dark.length === 1 ? 'is' : 'are'} on but drawing no power, so the wall switch may be off. Motion can't light ${dark.length === 1 ? 'it' : 'them'} until it's switched back on; then ${dark.length === 1 ? 'its' : 'their'} time starts again.`;
  }

  countdown(status: { offAt?: string }): string {
    const seconds = Math.max(0, Math.ceil((Date.parse(status.offAt ?? '') - this.now()) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  private loadDevices(): void {
    this.http.get<Device[]>('/api/devices').subscribe((devices) => this.devices.set(devices));
  }

  /** A Ring camera becomes the rule's one sensor, in place of a Shelly Motion; null leaves it with none. */
  useRing(rule: MotionRule, id: number | null): void {
    const had = rule.sensorIp;
    this.http.patch(`/api/motion/${rule.id}`, { ringCameraId: id }).subscribe({
      next: () => {
        this.show(rule, id === null ? 'This rule has no sensor now.' : had ? 'Saved. The Ring camera is this rule\'s sensor now, in place of the Shelly Motion.' : 'Saved', false);
        this.load();
      },
      error: (err) => { this.show(rule, err.error?.error ?? 'Could not save.', true); this.load(); },
    });
  }

  ringIsDoorbell(rule: MotionRule): boolean {
    return this.ringCameras().find((c) => c.id === rule.ringCameraId)?.isDoorbell ?? false;
  }

  deviceById(id: number): Device | undefined {
    return this.devices().find((d) => d.id === id);
  }

  /** Lights the rule could add. */
  otherLights(rule: MotionRule): Device[] {
    return this.lights().filter((d) => !rule.lights.some((l) => l.deviceId === d.id));
  }

  addLight(rule: MotionRule, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const id = Number(select.value);
    // Back to "Add another light…", whether or not the save works.
    select.value = '';
    if (id) this.saveLights(rule, [...rule.lights.map((l) => l.deviceId), id]);
  }

  removeLight(rule: MotionRule, id: number): void {
    this.saveLights(rule, rule.lights.map((l) => l.deviceId).filter((x) => x !== id));
  }

  private saveLights(rule: MotionRule, deviceIds: number[]): void {
    this.http.patch(`/api/motion/${rule.id}`, { deviceIds }).subscribe({
      next: () => { this.show(rule, 'Saved', false); this.load(); },
      error: (err) => { this.show(rule, err.error?.error ?? 'Could not save.', true); this.load(); },
    });
  }

  switchLight(rule: MotionRule, device: Device, on: boolean): void {
    this.switching.set(device.id);
    this.http.post(`/api/devices/${device.id}/${on ? 'on' : 'off'}`, {}).subscribe({
      next: () => {
        this.switching.set(null);
        this.devices.update((list) => list.map((d) => d.id === device.id ? { ...d, state: on } : d));
      },
      error: (err) => {
        this.switching.set(null);
        this.show(rule, err.error?.error ?? `Could not reach ${device.alias}.`, true);
        this.loadDevices();
      },
    });
  }

  private load(): void {
    this.http.get<MotionRule[]>('/api/motion').subscribe((rules) => this.rules.set(rules));
  }

  private show(rule: MotionRule, text: string, failed: boolean): void {
    this.messageFor.set(rule.id);
    this.message.set(text);
    this.failed.set(failed);
  }

  create(): void {
    this.createError.set('');
    this.http.post<MotionRule>('/api/motion', {
      name: this.newName.trim(), deviceId: this.newDeviceId,
      offAfterMinutes: Number(this.newMinutes), turnOnWithMotion: this.newTurnOn,
    }).subscribe({
      next: (created) => {
        this.newName = '';
        this.newDeviceId = null;
        this.newMinutes = 10;
        this.load();
        if (created?.id) void this.router.navigate([], { relativeTo: this.route, queryParams: { rule: created.id }, queryParamsHandling: 'merge', replaceUrl: true });
        // Next step for a new rule: its sensor. With Ring cameras to choose from, let the card ask.
        if (created?.id && !this.ringCameras().length) this.startConnect(created);
        else if (created?.id) this.show(created, 'Added. Now choose its sensor: a Shelly Motion or a Ring camera.', false);
      },
      error: (err) => this.createError.set(err.error?.error ?? 'Could not add the rule.'),
    });
  }

  value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  toNumber(event: Event): number {
    return Number(this.value(event));
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  save(rule: MotionRule, changes: Partial<MotionRule>): void {
    this.http.patch(`/api/motion/${rule.id}`, changes).subscribe({
      next: () => { this.show(rule, 'Saved', false); this.load(); },
      error: (err) => {
        this.show(rule, err.error?.error ?? 'Could not save.', true);
        this.load();
      },
    });
  }

  remove(rule: MotionRule): void {
    this.removing.set(null);
    this.http.delete(`/api/motion/${rule.id}`).subscribe(() => { this.load(); if (this.openId() === rule.id) this.closeRule(); });
  }

  startConnect(rule: MotionRule): void {
    this.connecting.set(rule.id);
    this.message.set('');
    this.sensorIp = rule.sensorIp ?? '';
    this.username = rule.sensorUsername ?? '';
    this.password = '';
    this.searched.set(false);
    this.found.set([]);
    // A first connection: look for sensors straight away.
    if (!rule.sensorIp) this.findSensors();
  }

  findSensors(): void {
    this.searching.set(true);
    this.http.post<FoundSensor[]>('/api/motion/discover', {}).subscribe({
      next: (list) => {
        this.searching.set(false);
        this.searched.set(true);
        this.found.set(list);
        // Only one, and it's free: choose it.
        const free = list.filter((f) => !f.usedBy);
        if (!this.sensorIp && list.length === 1 && free.length === 1) this.pick(free[0]);
      },
      error: () => { this.searching.set(false); this.searched.set(true); this.found.set([]); },
    });
  }

  pick(f: FoundSensor): void {
    this.sensorIp = f.ip;
    // Shelly's own default login name.
    if (!this.username && f.needsLogin) this.username = 'admin';
  }

  connect(rule: MotionRule): void {
    this.busy.set(true);
    this.http.post(`/api/motion/${rule.id}/connect`, {
      sensorIp: this.sensorIp.trim(), username: this.username.trim(), password: this.password,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.password = '';
        this.connecting.set(null);
        this.load();
        this.show(rule, 'Sensor connected. Wave at it to activate this rule.', false);
      },
      error: (err) => {
        this.busy.set(false);
        this.show(rule, err.error?.error ?? 'Could not connect the sensor.', true);
      },
    });
  }
}
