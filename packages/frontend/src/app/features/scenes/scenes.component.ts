import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { AutomationsService } from '../../core/services/automations.service';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth/auth.service';
import { Device } from '../../shared/models/device.model';
import { type PlayChoice, type SonosChoice, allChoices, loadSonosLibrary } from '../../shared/sonos/sonos-library';
import { CloseXComponent } from '../../shared/close-x.component';

interface SceneAction { deviceId: number; alias: string; state: boolean; camera?: boolean; play?: PlayChoice; volume?: number; offAfter?: number }
/** 'stay': arms Stay however the scene is run. 'away': arms Away only when tapped in the app. Never disarms. */
type SceneAlarm = 'stay' | 'away';
interface Scene { id: number; name: string; icon: string | null; actions: SceneAction[]; voiceMayPause?: boolean; alarm?: SceneAlarm | null }
interface RunAnswer { actions: { alias: string; state: boolean }[]; failed: number; alarm?: { armed: boolean; said: string } }

const SCENE_ICONS = ['💡','🌙','🌅','🎬','🏠','🎉','😴','🔒','🌿','⚡'];

@Component({
  selector: 'app-scenes',
  standalone: true,
  imports: [CloseXComponent, FormsModule],
  styles: [`
    .topbar { display:flex; align-items:center; justify-content:space-between; margin-bottom:1.5rem; }
    .topbar h1 { font-size:1.4rem; font-weight:700; }
    .back-link { color:var(--text-muted); font-size:0.9rem; }
    .back-link:hover { color:var(--text); }

    .scenes-grid {
      display:grid;
      grid-template-columns: repeat(auto-fill, minmax(160px,1fr));
      gap:1rem;
      margin-bottom:1.5rem;
    }
    .scene-card {
      display:flex; flex-direction:column; align-items:center;
      gap:0.5rem; padding:1.25rem 1rem; cursor:pointer;
      text-align:center; transition:border-color 0.15s;
    }
    .scene-card:hover { border-color:var(--accent); }
    .scene-icon { font-size:2rem; line-height:1; }
    .scene-name { font-weight:600; font-size:0.9rem; }
    .scene-sub  { font-size:0.75rem; color:var(--text-muted); }
    .run-btn {
      width:100%; margin-top:0.25rem;
      background:var(--accent); color:#fff; font-size:0.8rem;
      padding:0.35rem; font-weight:600;
    }
    .run-btn:hover:not(:disabled) { background:var(--accent-hover); }
    .run-btn:disabled { opacity:0.5; }
    .delete-btn {
      background:transparent; border:none;
      color:var(--text-muted); font-size:0.85rem; padding:0.2rem 0.4rem;
    }
    .delete-btn:hover { color:var(--red); }
    .card-tools { display:flex; justify-content:center; gap:0.25rem; flex-wrap:wrap; }
    .edit-btn {
      background:transparent; border:none;
      color:var(--text-muted); font-size:0.85rem; padding:0.2rem 0.4rem;
    }
    .edit-btn:hover { color:var(--accent); }

    .result-msg { font-size:0.8rem; color:var(--green); margin-top:0.25rem; text-align:center; }

    /* Create form */
    .form-overlay { position:fixed; inset:0; background:rgba(0,0,0,0.6); display:flex; align-items:center; justify-content:center; padding:1rem; z-index:100; }
    .form-card { width:100%; max-width:500px; max-height:100%; overflow-y:auto; overscroll-behavior:contain; }
    .form-card h2 { font-size:1.2rem; font-weight:700; margin-bottom:1.25rem; }
    .field { margin-bottom:1rem; }
    label { display:block; font-size:0.82rem; font-weight:500; color:var(--text-muted); margin-bottom:0.3rem; }
    .icon-picker { display:flex; flex-wrap:wrap; gap:0.4rem; }
    .icon-btn {
      width:2.2rem; height:2.2rem; font-size:1.2rem; padding:0;
      display:flex; align-items:center; justify-content:center;
      background:var(--surface); border:1px solid var(--border); border-radius:var(--radius);
    }
    .icon-btn.selected { border-color:var(--accent); background:rgba(59,130,246,0.15); }
    .device-action-row { display:flex; align-items:center; gap:0.75rem; padding:0.4rem 0; border-bottom:1px solid var(--border); }
    .device-action-row:last-child { border-bottom:none; }
    .device-name { flex:1; font-size:0.88rem; font-weight:600; }
    .device-action-row.skipped .device-name { font-weight:400; color:var(--text-muted); }
    .state-toggle { display:flex; gap:0.3rem; }
    .state-btn { padding:0.2rem 0.6rem; font-size:0.8rem; background:transparent; border:1px solid var(--border); color:var(--text-muted); }
    .state-btn.active-on  { background:#16a34a; border-color:#16a34a; color:#fff; font-weight:600; }
    .state-btn.active-off { background:var(--accent); border-color:var(--accent); color:#fff; font-weight:600; }
    .state-btn.skip { opacity:0.6; }
    .state-btn.skip.active-skip { opacity:1; border-color:var(--text-muted); }
    .in-scene { font-weight:400; }
    .play-pick { padding:0 0 0.5rem; border-bottom:1px solid var(--border); }
    .play-pick { display:flex; gap:0.4rem; flex-wrap:wrap; }
    .play-pick select { font-size:0.82rem; flex:1 1 12rem; width:auto; min-width:0; max-width:100%; }
    .play-pick select.vol { flex:0 1 9rem; }
    .form-actions { display:flex; gap:0.75rem; margin-top:1.25rem; }
    .btn-cancel { flex:1; background:transparent; border:1px solid var(--border); color:var(--text-muted); }
    .btn-save { flex:2; }
    .error-msg { color:var(--red); font-size:0.82rem; margin-top:0.4rem; }
    .empty { text-align:center; padding:3rem 1rem; color:var(--text-muted); }
    .undo-bar { display:flex; align-items:center; gap:0.75rem; justify-content:space-between; padding:0.6rem 1rem; margin-bottom:1rem; font-size:0.9rem; }
    .undo-bar.err { color:var(--red); }

    /* Voice may pause cameras */
    .check { display:flex; align-items:flex-start; gap:0.5rem; font-size:0.85rem; color:var(--text); font-weight:500; margin:0; cursor:pointer; }
    .check input { width:auto; margin-top:0.15rem; }
    .check-help { font-size:0.78rem; color:var(--text-muted); margin:0.3rem 0 0 1.6rem; line-height:1.4; }
    .voice-pause { font-size:0.75rem; color:var(--text-muted); text-align:left; width:100%; }
    .voice-pause .check { font-size:0.75rem; font-weight:400; color:var(--text-muted); }
    .voice-pause.on, .voice-pause.on .check { color:var(--amber, #f59e0b); }
    .voice-err { color:var(--red); font-size:0.75rem; }
  `],
  template: `
    <div class="page">
      <div class="topbar hh-sticky">
        <div style="display:flex;align-items:center;gap:1rem">
          <h1>Scenes</h1>
        </div>
        @if (canEdit()) {
          <button class="btn-primary" style="padding:0.5rem 1.1rem;font-weight:600" (click)="openNew()">+ New Scene</button>
        }
      </div>

      @if (undo(); as u) {
        <div class="card undo-bar" role="status" [class.err]="u.error">
          <span>{{ u.error || 'Deleted “' + u.name + '”. It’s kept on Activity for 30 days.' }}</span>
          @if (!u.error) { <button class="btn-primary" style="padding:0.35rem 0.9rem" type="button" (click)="bringBack(u.id)">Undo</button> }
        </div>
      }

      @if (scenes().length === 0) {
        <div class="empty">
          <strong>No scenes yet</strong>
          <p style="margin-top:0.5rem;font-size:0.9rem">Create a scene to control multiple plugs at once — "Goodnight", "Movie Mode", etc.</p>
        </div>
      } @else {
        <div class="scenes-grid">
          @for (s of scenes(); track s.id) {
            <div class="card scene-card">
              <div class="scene-icon">{{ s.icon ?? '💡' }}</div>
              <div class="scene-name">{{ s.name }}</div>
              <div class="scene-sub">{{ s.actions.length }} device{{ s.actions.length !== 1 ? 's' : '' }}@if (s.alarm) { · 🔒 Arms {{ s.alarm === 'stay' ? 'Stay' : 'Away (tap only)' }}}</div>
              <button class="run-btn" [disabled]="runningId() === s.id" (click)="run(s)">
                {{ runningId() === s.id ? 'Running…' : 'Run' }}
              </button>
              @if (runResult()[s.id]) {
                <div class="result-msg">{{ runResult()[s.id] }}</div>
              }
              @if (pausesCameras(s)) {
                <div class="voice-pause" [class.on]="s.voiceMayPause">
                  @if (canEdit()) {
                    <label class="check">
                      <input type="checkbox" [checked]="!!s.voiceMayPause" [disabled]="savingVoice() === s.id"
                             (change)="setVoiceMayPause(s, $any($event.target))" />
                      🎙 Voice may pause cameras
                    </label>
                  } @else if (s.voiceMayPause) {
                    🎙 Voice may pause cameras
                  }
                  @if (voiceError()[s.id]) { <div class="voice-err">{{ voiceError()[s.id] }}</div> }
                </div>
              }
              @if (canEdit()) {
                <div class="card-tools">
                  <button class="edit-btn" (click)="openEdit(s)" [attr.aria-label]="'Edit ' + s.name">✎ Edit</button>
                  <button class="delete-btn" (click)="deleteScene(s)" [attr.aria-label]="'Delete ' + s.name">✕ Delete</button>
                </div>
              }
            </div>
          }
        </div>
      }
    </div>

    @if (showForm()) {
      <div class="form-overlay" (click)="closeForm()">
        <div class="card form-card" (click)="$event.stopPropagation()">
          <app-close-x (closed)="closeForm()" />
          <h2>{{ editingId() === null ? 'New Scene' : 'Edit Scene' }}</h2>

          <div class="field">
            <label>Name</label>
            <input type="text" [(ngModel)]="form.name" placeholder='e.g. Goodnight' />
          </div>

          <div class="field">
            <label>Icon</label>
            <div class="icon-picker">
              @for (ic of icons; track ic) {
                <button class="icon-btn" [class.selected]="form.icon === ic" (click)="form.icon = ic">{{ ic }}</button>
              }
            </div>
          </div>

          <div class="field">
            <label>Device actions <span class="in-scene">· {{ inSceneCount() === 1 ? '1 device' : inSceneCount() + ' devices' }} in this scene</span></label>
            @for (d of formDevices(); track d.id) {
              <div class="device-action-row" [class.skipped]="actionState(d.id) === null">
                <span class="device-name">{{ d.alias }}</span>
                <div class="state-toggle">
                  <button class="state-btn" [class.active-on]="actionState(d.id) === true" [attr.aria-pressed]="actionState(d.id) === true" (click)="setAction(d.id, true)">{{ d.driverType === 'wyze' ? 'Resume' : d.driverType === 'roomba' ? 'Clean' : d.driverType === 'sonos' ? 'Play' : 'On' }}</button>
                  <button class="state-btn" [class.active-off]="actionState(d.id) === false" [attr.aria-pressed]="actionState(d.id) === false" (click)="setAction(d.id, false)">{{ d.driverType === 'wyze' || d.driverType === 'sonos' ? 'Pause' : d.driverType === 'roomba' ? 'Send home' : 'Off' }}</button>
                  <button class="state-btn skip" [class.active-skip]="actionState(d.id) === null" [attr.aria-pressed]="actionState(d.id) === null" (click)="setAction(d.id, null)">Skip</button>
                </div>
              </div>
              @if (d.driverType === 'sonos' && actionState(d.id) === true) {
                <div class="play-pick">
                  <select [attr.aria-label]="'What ' + d.alias + ' plays'" [ngModel]="playMap.get(d.id) ?? ''" (ngModelChange)="setPlay(d.id, $event)">
                    <option value="">Carry on with what was playing</option>
                    <option value="random">🔀 Something random: Sonos Favorites and your Spotify saved albums and playlists</option>
                    @for (m of moods; track m.id) { <option [value]="m.id">{{ m.label }}</option> }
                    @if (savedMissing(d.id); as p) { <option [value]="p.id">{{ p.title }} (not in Sonos Favorites now)</option> }
                    @for (c of choices(); track c.id) { <option [value]="c.id">{{ c.title }}{{ c.kind === 'playlist' ? ' (playlist)' : '' }}</option> }
                  </select>
                  <select class="vol" [attr.aria-label]="d.alias + ' volume'" [ngModel]="volumeMap.get(d.id) ?? null" (ngModelChange)="setVolume(d.id, $event)">
                    <option [ngValue]="null">Volume as it is</option>
                    @for (v of volumes; track v) { <option [ngValue]="v">Volume {{ v }}</option> }
                  </select>
                  @if (choicesError()) { <p class="check-help" style="margin-left:0">Couldn’t read your Sonos Favorites just now.</p> }
                </div>
              }
              @if (actionState(d.id) === true && mayTimeOut(d)) {
                <div class="play-pick">
                  <select class="vol" [attr.aria-label]="d.alias + ': turn off after'" [ngModel]="offMap.get(d.id) ?? null" (ngModelChange)="setOffAfter(d.id, $event)">
                    <option [ngValue]="null">{{ d.driverType === 'sonos' ? 'Keep playing' : 'Stay on' }}</option>
                    @for (m of offAfters; track m) { <option [ngValue]="m">{{ d.driverType === 'sonos' ? 'Pause' : 'Turn off' }} after {{ m < 60 ? m + ' min' : (m / 60) + (m === 60 ? ' hour' : ' hours') }}</option> }
                  </select>
                </div>
              }
            }
          </div>

          @if (alarmReady() || form.alarm) {
            <div class="field">
              <label>Alarm</label>
              <div class="state-toggle" role="group" aria-label="Alarm">
                <button class="state-btn skip" [class.active-skip]="!form.alarm" [attr.aria-pressed]="!form.alarm" (click)="form.alarm = null">Leave as is</button>
                <button class="state-btn" [class.active-off]="form.alarm === 'stay'" [attr.aria-pressed]="form.alarm === 'stay'" (click)="form.alarm = 'stay'">Arm Stay</button>
                <button class="state-btn" [class.active-off]="form.alarm === 'away'" [attr.aria-pressed]="form.alarm === 'away'" (click)="form.alarm = 'away'">Arm Away</button>
              </div>
              <p class="check-help" style="margin-left:0">
                @if (form.alarm === 'away') {
                  Arms Away only when the scene is tapped here or on the wall display. Said to Chat, the voice speaker or Siri, the scene runs but leaves the alarm as it is.
                } @else {
                  Arm Stay works however the scene is run: tapped, Chat, the voice speaker or Siri.
                }
                A scene never disarms, leaves an alarm that's already armed as it is, and doesn't arm while a door or window is open: it says which.
              </p>
            </div>
          }

          @if (formPausesCameras()) {
            <div class="field">
              <label class="check">
                <input type="checkbox" [(ngModel)]="form.voiceMayPause" />
                Voice may pause cameras
              </label>
              <p class="check-help">
                Without this, saying the scene's name leaves cameras on, because anyone who says the wake word could
                otherwise turn them off. Pick a name a visitor wouldn't guess. Everyone's phone gets a notification
                when voice or Chat pauses cameras.
              </p>
            </div>
          }

          @if (formError()) { <p class="error-msg">{{ formError() }}</p> }

          <div class="form-actions">
            <button class="btn-cancel" (click)="closeForm()">Cancel</button>
            <button class="btn-primary btn-save" [disabled]="saving()" (click)="save()">
              {{ saving() ? 'Saving…' : editingId() === null ? 'Save Scene' : 'Save Changes' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ScenesComponent implements OnInit {
  readonly icons = SCENE_ICONS;

  private readonly _scenes  = signal<Scene[]>([]);
  private readonly _devices = signal<Device[]>([]);
  private readonly _runResult = signal<Record<number, string>>({});

  readonly scenes    = this._scenes.asReadonly();
  readonly devices   = this._devices.asReadonly();
  readonly runResult = this._runResult.asReadonly();
  readonly showForm  = signal(false);
  /** The scene being edited, or null for a new one. */
  readonly editingId = signal<number | null>(null);
  /** Devices in the form: when editing, the scene's own come first, so they're easy to find. */
  readonly formDevices = signal<Device[]>([]);
  readonly saving    = signal(false);
  readonly formError = signal('');
  readonly runningId = signal<number | null>(null);
  readonly savingVoice = signal<number | null>(null);
  readonly voiceError = signal<Record<number, string>>({});
  /** Bumped when the form's actions change, so formPausesCameras re-reads them. */
  private readonly actionsChanged = signal(0);
  readonly formPausesCameras = computed(() => {
    this.actionsChanged();
    return this.devices().some((d) => d.driverType === 'wyze' && this.actionMap.get(d.id) === false);
  });

  form = this.blankForm();
  // Map deviceId → true/false/null(skip)
  private actionMap = new Map<number, boolean | null>();
  /** A Sonos Play action's favorite or playlist, by id; none carries on with what was playing. */
  readonly playMap = new Map<number, string>();
  /** What each Sonos action had when the form opened, kept even if it's left Sonos Favorites since. */
  private savedPlays = new Map<number, PlayChoice>();
  /** A Sonos Play action's volume, set before it plays; none leaves it. */
  readonly volumeMap = new Map<number, number>();
  readonly volumes = [10, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100];
  /** The household's Sonos Favorites and playlists, for Play actions. */
  readonly choices = signal<SonosChoice[]>([]);
  readonly choicesError = signal(false);

  private readonly automations = inject(AutomationsService);
  /** Admins edit, except on a backup HomeHub, which is copied from the active one. */
  readonly canEdit = computed(() => this.auth.user()?.role === 'admin' && !this.automations.readOnly());

  constructor(readonly auth: AuthService, private http: HttpClient) {}

  ngOnInit(): void {
    this.http.get<Scene[]>('/api/scenes').subscribe((s) => this._scenes.set(s));
    this.http.get<Device[]>('/api/devices').subscribe((d) => this._devices.set(d));
  }

  private blankForm() { return { name: '', icon: '💡', voiceMayPause: false, alarm: null as SceneAlarm | null }; }

  /** HomeHub is signed in to Alarm.com, so a scene can arm it. */
  readonly alarmReady = signal(false);
  private checkAlarm(): void {
    this.http.get<{ connection: string }>('/api/alarm').subscribe({
      next: (a) => this.alarmReady.set(a.connection !== 'signed-out'),
      error: () => this.alarmReady.set(false),
    });
  }

  pausesCameras(scene: Scene): boolean {
    return scene.actions.some((a) => a.camera && !a.state);
  }

  setVoiceMayPause(scene: Scene, box: HTMLInputElement): void {
    const voiceMayPause = box.checked;
    this.savingVoice.set(scene.id);
    this._voiceErr(scene.id, '');
    this.http.patch<Scene>(`/api/scenes/${scene.id}`, { voiceMayPause }).subscribe({
      next: (updated) => {
        this._scenes.update((list) => list.map((s) => (s.id === updated.id ? updated : s)));
        this.savingVoice.set(null);
      },
      error: (err) => {
        box.checked = !voiceMayPause;   // put the box back as it was
        this._voiceErr(scene.id, err.error?.error ?? 'Couldn\'t save. Try again.');
        this.savingVoice.set(null);
      },
    });
  }

  private _voiceErr(id: number, msg: string): void {
    this.voiceError.update((e) => ({ ...e, [id]: msg }));
  }

  /** How many devices the scene being edited switches (not skipped). */
  inSceneCount(): number {
    this.actionsChanged();
    return this.actionMap.size;
  }

  actionState(deviceId: number): boolean | null {
    return this.actionMap.has(deviceId) ? (this.actionMap.get(deviceId) ?? null) : null;
  }

  setAction(deviceId: number, state: boolean | null): void {
    if (state === null) this.actionMap.delete(deviceId);
    else this.actionMap.set(deviceId, state);
    this.actionsChanged.update((n) => n + 1);
  }

  setVolume(deviceId: number, v: number | null): void {
    if (v === null) this.volumeMap.delete(deviceId); else this.volumeMap.set(deviceId, v);
  }

  setPlay(deviceId: number, id: string): void {
    if (id) this.playMap.set(deviceId, id); else this.playMap.delete(deviceId);
  }

  /** Music for a mood, picked anew on Spotify each time (needs Spotify linked under Music). */
  readonly moods = [
    { id: 'mood:energetic', title: 'Energetic music', label: '⚡ Energetic: a different upbeat Spotify playlist each time' },
    { id: 'mood:inspirational', title: 'Inspirational music', label: '🌄 Inspirational: a different uplifting Spotify playlist each time' },
    { id: 'mood:coffee', title: 'Coffee & breakfast music', label: '☕ Coffee & breakfast: soft morning music, a different Spotify playlist each time' },
    { id: 'mood:cooking', title: 'Cooking music', label: '🍳 Cooking: a different dinner-time Spotify playlist each time' },
    { id: 'mood:sleep', title: 'Sleep music', label: '😴 Sleep: a different calm Spotify playlist each time' },
    { id: 'mood:nature', title: 'Nature sounds', label: '🍃 Nature sounds: one of the sounds below, a different one each time' },
    { id: 'mood:ocean', title: 'Ocean waves', label: '🌊 Ocean waves: a different Spotify playlist of the sound each time' },
    { id: 'mood:rain', title: 'Rain', label: '🌧️ Rain: a different Spotify playlist of the sound each time' },
    { id: 'mood:waterfall', title: 'Waterfall & stream', label: '💧 Waterfall & stream: a different Spotify playlist of the sound each time' },
    { id: 'mood:thunderstorm', title: 'Thunderstorm', label: '⛈️ Thunderstorm: a different Spotify playlist of the sound each time' },
    { id: 'mood:forest', title: 'Forest & birds', label: '🌲 Forest & birds: a different Spotify playlist of the sound each time' },
    { id: 'mood:fireplace', title: 'Fireplace', label: '🔥 Fireplace: a different Spotify playlist of the sound each time' },
  ];

  /** "Turn off after", for an On action: a timer named after the scene. */
  readonly offAfters = [15, 30, 45, 60, 90, 120, 180, 240];
  readonly offMap = new Map<number, number>();
  setOffAfter(deviceId: number, m: number | null): void {
    if (m === null) this.offMap.delete(deviceId); else this.offMap.set(deviceId, m);
  }
  /** Not a camera, a garage door or a thermostat, whose turning off a timer mustn't do. */
  mayTimeOut(d: Device): boolean {
    return d.driverType !== 'wyze' && d.driverType !== 'meross' && (d.driverConfig as { kind?: string } | null)?.kind !== 'thermostat';
  }

  savedMissing(deviceId: number): PlayChoice | null {
    const p = this.savedPlays.get(deviceId);
    return p && p.id !== 'random' && !p.id.startsWith('mood:') && !this.choices().some((c) => c.id === p.id) ? p : null;
  }

  /** Reads the favorites through any Sonos, once per form. */
  private loadChoices(): void {
    this.choicesError.set(false);
    const speaker = this.devices().find((d) => d.driverType === 'sonos');
    if (!speaker) return;
    loadSonosLibrary(this.http, speaker.id).subscribe({
      next: (lib) => this.choices.set(allChoices(lib)),
      error: () => this.choicesError.set(true),
    });
  }

  private playFor(deviceId: number): PlayChoice | null {
    const id = this.playMap.get(deviceId);
    if (!id) return null;
    // Picked anew each time it runs; HomeHub adds the Spotify saved music of whoever saves the scene.
    if (id === 'random') return { id: 'random', title: 'Something random' };
    const mood = this.moods.find((m) => m.id === id);
    if (mood) return { id: mood.id, title: mood.title };
    const c = this.choices().find((x) => x.id === id);
    if (c) return { id: c.id, title: c.title };
    const saved = this.savedPlays.get(deviceId);
    return saved?.id === id ? saved : null;
  }

  openNew(): void {
    this.closeForm();
    this.formDevices.set(this.devices());
    this.loadChoices();
    this.checkAlarm();
    this.showForm.set(true);
  }

  openEdit(scene: Scene): void {
    this.closeForm();
    this.editingId.set(scene.id);
    this.form = { name: scene.name, icon: scene.icon ?? '💡', voiceMayPause: !!scene.voiceMayPause, alarm: scene.alarm ?? null };
    this.checkAlarm();
    for (const a of scene.actions) {
      this.actionMap.set(a.deviceId, a.state);
      if (a.play) { this.playMap.set(a.deviceId, a.play.id); this.savedPlays.set(a.deviceId, a.play); }
      if (typeof a.volume === 'number') this.volumeMap.set(a.deviceId, a.volume);
      if (typeof a.offAfter === 'number') this.offMap.set(a.deviceId, a.offAfter);
    }
    this.loadChoices();
    this.actionsChanged.update((n) => n + 1);
    const inScene = new Set(scene.actions.map((a) => a.deviceId));
    const all = this.devices();
    this.formDevices.set([...all.filter((d) => inScene.has(d.id)), ...all.filter((d) => !inScene.has(d.id))]);
    this.showForm.set(true);
  }

  closeForm(): void {
    this.showForm.set(false);
    this.editingId.set(null);
    this.form = this.blankForm();
    this.actionMap.clear();
    this.playMap.clear();
    this.volumeMap.clear();
    this.offMap.clear();
    this.savedPlays.clear();
    this.actionsChanged.update((n) => n + 1);
    this.formError.set('');
  }

  save(): void {
    if (!this.form.name.trim()) { this.formError.set('Name is required.'); return; }
    const actions = Array.from(this.actionMap.entries())
      .filter(([, s]) => s !== null)
      .map(([deviceId, state]) => {
        const play = state ? this.playFor(deviceId) : null;
        const volume = state ? this.volumeMap.get(deviceId) : undefined;
        const offAfter = state ? this.offMap.get(deviceId) : undefined;
        return { deviceId, state: state as boolean, ...(play ? { play } : {}), ...(volume !== undefined ? { volume } : {}), ...(offAfter !== undefined ? { offAfter } : {}) };
      });
    if (!actions.length && !this.form.alarm) { this.formError.set('Add at least one device action.'); return; }

    this.saving.set(true);
    const body = {
      name: this.form.name.trim(), icon: this.form.icon, actions,
      voiceMayPause: this.formPausesCameras() && this.form.voiceMayPause,
      alarm: this.form.alarm,
    };
    const id = this.editingId();
    const request = id === null
      ? this.http.post<Scene>('/api/scenes', body)
      : this.http.patch<Scene>(`/api/scenes/${id}`, body);
    request.subscribe({
      next: (saved) => {
        this._scenes.update((list) => [...list.filter((s) => s.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
        this.closeForm();
        this.saving.set(false);
      },
      error: (err) => { this.formError.set(err.error?.error ?? 'Failed to save.'); this.saving.set(false); },
    });
  }

  run(scene: Scene): void {
    this.runningId.set(scene.id);
    this.http.post<RunAnswer>(`/api/scenes/${scene.id}/run`, {}).subscribe({
      next: ({ actions, failed, alarm }) => {
        const summary = actions.map((a) => `${a.alias} → ${a.state ? 'on' : 'off'}`).join(', ');
        const done = !actions.length && !failed ? '' : failed ? `Done (${failed} failed): ${summary}` : `Done: ${summary}`;
        const msg = [done, alarm?.said ?? ''].filter(Boolean).join(' ');
        this._runResult.update((r) => ({ ...r, [scene.id]: msg }));
        this.runningId.set(null);
        // What the alarm did (or why it didn't arm) stays longer, to be read.
        setTimeout(() => this._runResult.update((r) => { const n = { ...r }; delete n[scene.id]; return n; }), alarm ? 10_000 : 4000);
      },
      error: () => { this.runningId.set(null); },
    });
  }

  /** The scene just deleted, offered back for a while (activity/deleted-scenes.ts keeps it 30 days). */
  readonly undo = signal<{ id: number; name: string; error?: string } | null>(null);
  private undoTimer?: ReturnType<typeof setTimeout>;

  deleteScene(scene: Scene): void {
    if (!confirm(`Delete scene "${scene.name}"?`)) return;
    this.http.delete<{ id: number; name: string }>(`/api/scenes/${scene.id}`).subscribe({
      next: (d) => {
        this._scenes.update((list) => list.filter((s) => s.id !== scene.id));
        this.showUndo({ id: d.id, name: d.name }, 15_000);
      },
    });
  }

  bringBack(deletedId: number): void {
    this.http.post<Scene>(`/api/scenes/deleted/${deletedId}/restore`, {}).subscribe({
      next: (s) => { this.undo.set(null); this._scenes.update((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name))); },
      error: (e: HttpErrorResponse) => this.showUndo({ id: deletedId, name: '', error: e.error?.error ?? 'It couldn’t be brought back. Try again from Activity.' }, 8000),
    });
  }

  private showUndo(u: { id: number; name: string; error?: string }, ms: number): void {
    clearTimeout(this.undoTimer);
    this.undo.set(u);
    this.undoTimer = setTimeout(() => this.undo.set(null), ms);
  }
}
