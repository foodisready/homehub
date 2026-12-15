import { Component, OnDestroy, OnInit, computed, inject, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { AutomationsService } from '../../core/services/automations.service';
import { SystemService } from '../../core/services/system.service';
import { NicknameReviewComponent } from './nickname-review.component';
import { WakeRecordingsComponent } from './wake-recordings.component';

interface BridgeStatus {
  state: 'off' | 'starting' | 'running'; kind: 'docker' | 'service' | null; version: string | null;
  /** While starting, what it's doing: "Downloading the Vietnamese voice: 45% of 60 MB". From v0.1.60. */
  detail?: string | null;
  /** Running with other languages than the ones saved: it's about to restart to load them. */
  applying?: boolean;
  /** Each speaker and whether it's connected (from v0.2.10); a Voice PE's wake words and sensitivity (from v0.3.30). */
  speakers?: BridgeSpeaker[];
  /** A restart an admin asked for: 'asked' until the bridge picks it up, then 'restarting'. From v0.2.10. */
  restart?: 'asked' | 'restarting' | null;
}
interface BridgeSpeaker {
  name: string; connected: boolean;
  wakeWords?: { id: string; name: string; on: boolean }[];
  sensitivity?: string; sensitivities?: string[];
  /** Its own volume (0–100), and the volume reminders and pages are said at, or null for its own. After v0.4.9. */
  volume?: number; announceVolume?: number | null;
  /** The room it's in, so "turn on the light" said to it means that room's lights; and the rooms to choose from. After v0.4.28. */
  room?: string | null; rooms?: string[];
  /** Chosen here, and not on the speaker yet. */
  applying?: boolean;
}
interface VoiceSettings {
  enabled: boolean; languages: string[]; bridge: BridgeStatus | null;
  /** The most wake words a speaker may have on at once. From v0.3.30. */
  maxWakeWords?: number; wakeWordLimits?: { min: number; max: number };
  /** The sound before announcements. From v0.3.76. */
  chime?: string;
  /** Days to keep wakes that came to nothing, for retraining the wake words (0: off), and the choices. After v0.4.9. */
  falseWakeDays?: number; falseWakeDaysOffered?: number[];
}
interface FalseWakeClip { file: string; at: number; wake: string; why: string; heard: string; seconds: number }
interface FalseWakeSummary { days: number; count: number; wakeWords: Record<string, number>; oldest: number | null; newest: number | null; recent?: FalseWakeClip[] }

/** A speaker pages can be said on (GET /api/nlp/voice/page-speakers). */
interface PageSpeaker { key: string; kind: 'sonos' | 'voice' | 'google'; name: string; model: string | null; use: boolean; quietFrom: string | null; quietTo: string | null }

/** The chimes the voice bridge makes (homehub_voice/chimes.py), as offered here. */
const CHIMES: { id: string; label: string; note: string }[] = [
  { id: 'dingdong', label: 'Ding-dong', note: 'Two soft notes going down, like a doorbell.' },
  { id: 'rising', label: 'Rising', note: 'Three notes going up, bright and friendly.' },
  { id: 'bell', label: 'Bell', note: 'One warm bell that fades away.' },
  { id: 'marimba', label: 'Marimba', note: 'Two quick wooden notes, gentle at night.' },
  { id: 'beep', label: 'Beep', note: 'One short, clear beep that cuts through noise.' },
  { id: 'none', label: 'None', note: 'Just the words.' },
];

const POLL_MS = 5_000;

/**
 * Settings → Voice control: turns voice on or off, and adds Cantonese, Mandarin or Vietnamese. The
 * voice bridge that comes with HomeHub waits until voice is on, downloads its
 * speech models the first time, and restarts by itself to apply a change.
 * Admin only.
 */
@Component({
  selector: 'app-voice-control',
  standalone: true,
  imports: [FormsModule, NicknameReviewComponent, WakeRecordingsComponent],
  styles: [`
    .intro { font-size:0.82rem; color:var(--text-muted); margin:0 0 0.8rem; line-height:1.45; }
    .check { display:flex; align-items:flex-start; gap:0.55rem; font-size:0.9rem; color:var(--text); margin:0 0 0.55rem; cursor:pointer; }
    .check input { width:auto; margin-top:0.2rem; flex:none; }
    .check small { display:block; color:var(--text-muted); font-size:0.78rem; margin-top:0.1rem; }
    .langs { margin:0.2rem 0 0.4rem 1.6rem; }
    .langs.off { opacity:0.5; }
    .status { display:flex; gap:0.5rem; align-items:flex-start; font-size:0.84rem; margin:0.8rem 0 0; line-height:1.45; }
    .dot { width:9px; height:9px; border-radius:50%; margin-top:0.4rem; flex:none; background:var(--text-muted); }
    .dot.ok { background:var(--green); }
    .dot.busy { background:#f59e0b; }
    .bar { display:flex; gap:0.6rem; align-items:center; flex-wrap:wrap; margin-top:0.9rem; }
    .msg { font-size:0.82rem; margin:0; }
    .msg.ok { color:var(--green); }
    .msg.err { color:var(--red); }
    code { font-size:0.78rem; overflow-wrap:anywhere; }
    .btn-sm { padding:0.3rem 0.75rem; font-size:0.8rem; }
    .speakers { margin:0.9rem 0 0; padding:0.75rem 0 0; border-top:1px solid var(--border); }
    .speakers h3 { font-size:0.84rem; font-weight:600; margin:0 0 0.45rem; color:var(--text); }
    .speakers ul { list-style:none; margin:0; padding:0; }
    .speakers li { display:flex; gap:0.5rem; align-items:flex-start; font-size:0.84rem; margin:0 0 0.35rem; line-height:1.45; }
    .speakers .name { overflow-wrap:anywhere; }
    .speakers .state { color:var(--text-muted); }
    .speakers .sp { display:flex; flex-direction:column; gap:0.35rem; min-width:0; }
    .speakers .ww { display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center; }
    .speakers .label { font-size:0.78rem; color:var(--text-muted); margin-right:0.15rem; }
    .speakers .chip { display:inline-flex; align-items:center; gap:0.3rem; font-size:0.8rem; padding:0.2rem 0.55rem; border:1px solid var(--border); border-radius:999px; cursor:pointer; }
    .speakers .chip.on { border-color:var(--green); }
    .speakers .chip input { width:auto; margin:0; }
    .speakers .sens { display:flex; gap:0.4rem; align-items:center; }
    .speakers .sens select { width:auto; font-size:0.8rem; padding:0.2rem 0.4rem; }
    .speakers .limit { display:flex; flex-wrap:wrap; gap:0.4rem; align-items:center; margin:0.5rem 0 0.6rem; font-size:0.84rem; }
    .speakers .limit select { width:auto; font-size:0.8rem; padding:0.2rem 0.4rem; }
    .speakers .limit .hint { flex-basis:100%; font-size:0.78rem; color:var(--text-muted); }
    .speakers .none { font-size:0.82rem; color:var(--text-muted); margin:0; }
    .chime { margin:0.9rem 0 0; padding:0.75rem 0 0; border-top:1px solid var(--border); }
    .chime h3 { font-size:0.84rem; font-weight:600; margin:0 0 0.3rem; color:var(--text); }
    .chime .hint { font-size:0.78rem; color:var(--text-muted); margin:0 0 0.5rem; line-height:1.4; }
    .chime .row { display:flex; align-items:center; gap:0.5rem; margin:0 0 0.35rem; }
    .chime .row .check { flex:1; margin:0; }
    .chime .play { flex:none; min-width:2.4rem; }
    .pg-group { font-size:0.75rem; text-transform:uppercase; letter-spacing:0.06em; color:var(--text-muted); margin:0.7rem 0 0.2rem; }
    .pg-row { display:flex; flex-wrap:wrap; align-items:center; gap:0.3rem 0.9rem; padding:0.25rem 0; }
    .pg-row > .check:first-child { flex:1 1 12rem; margin:0; }
    .pg-quiet { margin:0; font-size:0.85rem; }
    .pg-times { display:inline-flex; align-items:center; gap:0.35rem; font-size:0.85rem; color:var(--text-muted); }
    .pg-times input { padding:0.25rem 0.4rem; }
    .clips { list-style:none; margin:0.2rem 0 0.5rem; padding:0; }
    .clips li { display:flex; align-items:flex-start; gap:0.5rem; padding:0.35rem 0; border-top:1px solid var(--border); font-size:0.8rem; }
    .clips .clip { flex:1; display:flex; flex-direction:column; gap:0.1rem; min-width:0; }
    .clips .heard { color:var(--text-muted); overflow-wrap:anywhere; }
    .restart { display:flex; gap:0.6rem; align-items:center; flex-wrap:wrap; margin-top:0.7rem; }
    .restart .hint { font-size:0.78rem; color:var(--text-muted); flex:1 1 14rem; line-height:1.4; }
  `],
  template: `
    <p class="intro">
      Control HomeHub by talking to a speaker or tablet, with no cloud. It needs a voice speaker, such as the Ava app on an
      Android tablet, on the same network.
    </p>
    @if (standby()) {
      <p class="intro"><b>Voice runs on the active HomeHub.</b> This one is a backup or development server, so its voice bridge waits.
        Your choices here are kept for when it's the active server.</p>
    }
    @if (loaded()) {
      <label class="check">
        <input type="checkbox" [(ngModel)]="enabled" (ngModelChange)="dirty.set(true)" />
        <span>Voice control
          <small>The first time, HomeHub downloads its speech models: about 200 MB for English.</small>
        </span>
      </label>
      <div class="langs" [class.off]="!enabled">
        <label class="check">
          <input type="checkbox" checked disabled />
          <span>English</span>
        </label>
        <label class="check">
          <input type="checkbox" [(ngModel)]="cantonese" (ngModelChange)="dirty.set(true)" [disabled]="!enabled" />
          <span>Cantonese 廣東話
            <small>Commands in either language, answered in the same one. Needs Cantonese nicknames on your devices, such as 廚房燈. Adds about 350 MB.</small>
          </span>
        </label>
        <label class="check">
          <input type="checkbox" [(ngModel)]="mandarin" (ngModelChange)="dirty.set(true)" [disabled]="!enabled" />
          <span>Mandarin 普通话
            <small>Answered in Mandarin. Needs Chinese nicknames on your devices, such as 厨房灯; Cantonese ones work too. Adds about 300 MB, or 60 MB with Cantonese.</small>
          </span>
        </label>
        <label class="check">
          <input type="checkbox" [(ngModel)]="vietnamese" (ngModelChange)="dirty.set(true)" [disabled]="!enabled" />
          <span>Vietnamese Tiếng Việt
            <small>Answered in Vietnamese. Needs Vietnamese nicknames on your devices, such as đèn bếp, and one for each way you say it, such as đèn nhà bếp. Adds about 150 MB.</small>
          </span>
        </label>
      </div>

      <div class="bar">
        <button class="btn-primary" type="button" (click)="save()" [disabled]="saving() || !dirty()">{{ saving() ? 'Saving…' : 'Save' }}</button>
        @if (message()) { <p class="msg" [class.ok]="!failed()" [class.err]="failed()">{{ message() }}</p> }
      </div>

      <div class="status" role="status">
        <span class="dot" [class.ok]="status().tone === 'ok'" [class.busy]="status().tone === 'busy'"></span>
        <span>{{ status().text }} @if (status().command) { <code>{{ status().command }}</code> }</span>
      </div>

      @if (chime(); as current) {
        <section class="chime" aria-labelledby="chime-title">
          <h3 id="chime-title">Chime before announcements</h3>
          <p class="hint">Played before a page, a spoken reminder or a daily check-in, on the voice speakers and the Sonos speakers (and before a page on Google speakers).
            Not before answers to commands. ▶ plays it here, on this {{ deviceWord }}, not on the speakers.</p>
          <div role="radiogroup" aria-labelledby="chime-title">
            @for (c of chimes; track c.id) {
              <div class="row">
                <label class="check">
                  <input type="radio" name="chime" [value]="c.id" [checked]="current === c.id" [disabled]="chimeBusy()" (change)="pickChime(c.id)" />
                  <span>{{ c.label }} <small>{{ c.note }}</small></span>
                </label>
                @if (c.id !== 'none') {
                  <button class="btn-sm play" type="button" [disabled]="previewing() === c.id" (click)="preview(c.id)" [attr.aria-label]="'Hear ' + c.label">▶</button>
                }
              </div>
            }
          </div>
          @if (chimeMessage()) { <p class="msg" [class.ok]="!chimeFailed()" [class.err]="chimeFailed()" role="status">{{ chimeMessage() }}</p> }
        </section>
      }

      @if (pageSpeakers().length) {
        <section class="chime" aria-labelledby="pages-title">
          <h3 id="pages-title">Speakers for pages</h3>
          <p class="hint">Which speakers say pages and announcements ("announce…", "tell Ethan…"). Untick one to leave it out, or give it quiet
            hours, such as no pages in a bedroom at night: a page to a person still reaches their phone, and Chat says which were quiet.
            Music, scenes and voice commands aren't affected. A Google speaker playing music is left out rather than stopped.</p>
          @for (group of pageGroups(); track group.kind) {
            <div class="pg-group">{{ group.label }}</div>
            @for (sp of group.items; track sp.key) {
              <div class="pg-row">
                <label class="check">
                  <input type="checkbox" [checked]="sp.use" (change)="setPage(sp, { use: $any($event.target).checked })" />
                  <span>{{ sp.name }}@if (sp.model) { <small> {{ sp.model }}</small> }</span>
                </label>
                @if (sp.use) {
                  <label class="check pg-quiet">
                    <input type="checkbox" [checked]="!!sp.quietFrom" (change)="setPage(sp, $any($event.target).checked ? { quietFrom: '22:00', quietTo: '07:00' } : { quietFrom: null, quietTo: null })" />
                    <span>Quiet hours</span>
                  </label>
                  @if (sp.quietFrom) {
                    <span class="pg-times">
                      <input type="time" [value]="sp.quietFrom" (change)="setPage(sp, { quietFrom: $any($event.target).value })" [attr.aria-label]="'Quiet from, ' + sp.name" />
                      to
                      <input type="time" [value]="sp.quietTo" (change)="setPage(sp, { quietTo: $any($event.target).value })" [attr.aria-label]="'Quiet until, ' + sp.name" />
                    </span>
                  }
                }
              </div>
            }
          }
          @if (pageMessage()) { <p class="msg err" role="alert">{{ pageMessage() }}</p> }
        </section>
      }

      @if (fwOffered().length) {
        <section class="chime" aria-labelledby="fw-title">
          <h3 id="fw-title">Keep false wakes for training</h3>
          <p class="hint">When a speaker wakes and nothing comes of it, such as people talking nearby or the TV, keep what it heard,
            to retrain the wake word with. Kept on this HomeHub only, never online, and deleted after the days chosen.
            Real commands are never kept. These are recordings of your home: Off deletes them all.</p>
          <label class="sens">
            <span class="label">Keep for</span>
            <select [disabled]="fwBusy()" (change)="setFalseWakeDays(+$any($event.target).value)">
              @for (d of fwOffered(); track d) {
                <option [value]="d" [selected]="d === fwDays()">{{ d ? d + ' days' : 'Off' }}</option>
              }
            </select>
          </label>
          @if (fwSummary(); as fw) {
            <p class="hint">{{ fwText(fw) }}</p>
            @if (fw.recent?.length) {
              <ul class="clips" aria-label="The newest false wakes">
                @for (c of fw.recent!.slice(0, clipsShown()); track c.file) {
                  <li>
                    <button class="btn-sm play" type="button" (click)="playClip(c)" [attr.aria-label]="(playingClip() === c.file ? 'Stop ' : 'Hear ') + c.wake + ' at ' + clipTime(c)">{{ playingClip() === c.file ? '■' : '▶' }}</button>
                    <span class="clip">
                      <span><span class="name">{{ c.wake }}</span> · {{ clipTime(c) }} · {{ whyText(c.why) }}</span>
                      @if (c.heard) { <span class="heard">“{{ c.heard }}”</span> }
                    </span>
                    <button class="btn-sm" type="button" [disabled]="fwBusy()" (click)="deleteClip(c)" [attr.aria-label]="'Delete ' + c.wake + ' at ' + clipTime(c)">✕</button>
                  </li>
                }
              </ul>
              @if (fw.recent!.length > clipsShown()) {
                <button class="btn-sm" type="button" (click)="clipsShown.set(clipsShown() + 10)">Show more</button>
              }
            }
            @if (fw.count) {
              <div class="row">
                <button class="btn-sm" type="button" [disabled]="fwBusy()" (click)="downloadFalseWakes()">Download ({{ fw.count }})</button>
                <button class="btn-sm" type="button" [disabled]="fwBusy()" (click)="deleteFalseWakes()">Delete all</button>
              </div>
            }
          }
          @if (fwMessage()) { <p class="msg" [class.ok]="!fwFailed()" [class.err]="fwFailed()" role="status">{{ fwMessage() }}</p> }
        </section>
      }

      @if (fwOffered().length && canRestart()) {
        <app-wake-recordings [speakers]="speakers()" />
      }

      @if (canRestart()) {
        <section class="speakers" aria-labelledby="speakers-title">
          <h3 id="speakers-title">Speakers</h3>
          @if (speakers() === null) {
            <p class="none">Each speaker's status is under More → Health.</p>
          } @else if (speakers()!.length) {
            <ul>
              @for (sp of speakers(); track $index) {
                <li>
                  <span class="dot" [class.ok]="sp.connected" [class.busy]="!sp.connected"></span>
                  <span class="sp">
                    <span><span class="name">{{ sp.name }}</span> · <span class="state">{{ sp.connected ? 'Connected' : 'Not connected' }}</span></span>
                    @if (sp.wakeWords?.length) {
                      <span class="ww" role="group" [attr.aria-label]="'Wake words for ' + sp.name">
                        <span class="label">Wake words</span>
                        @for (w of sp.wakeWords; track w.id) {
                          <label class="chip" [class.on]="w.on">
                            <input type="checkbox" [checked]="w.on" [disabled]="speakerBusy() === sp.name || (w.on && onCount(sp) === 1) || (!w.on && onCount(sp) >= maxWakeWords())"
                                   (change)="toggleWakeWord(sp, w.id, $any($event.target).checked)" /> {{ w.name }}
                          </label>
                        }
                      </span>
                    }
                    @if (sp.wakeWords?.length && onCount(sp) >= maxWakeWords()) {
                      <span class="state">{{ onCount(sp) > maxWakeWords() ? onCount(sp) + ' are on, more than the limit of ' + maxWakeWords() + '.' : 'At the limit of ' + maxWakeWords() + ' on at once.' }} Untick one to choose another.</span>
                    }
                    @if (sp.sensitivity && sp.sensitivities?.length) {
                      <label class="sens">
                        <span class="label">Sensitivity</span>
                        <select [value]="sp.sensitivity" [disabled]="speakerBusy() === sp.name" (change)="setSensitivity(sp, $any($event.target).value)">
                          @for (o of sp.sensitivities; track o) { <option [value]="o" [selected]="o === sp.sensitivity">{{ o }}</option> }
                        </select>
                      </label>
                    }
                    @if (sp.volume !== undefined) {
                      <label class="sens">
                        <span class="label">Reminders and pages</span>
                        <select [disabled]="speakerBusy() === sp.name" (change)="setAnnounceVolume(sp, $any($event.target).value)">
                          <option value="" [selected]="!sp.announceVolume">At its own volume ({{ sp.volume }}%)</option>
                          @for (v of announceVolumes; track v) {
                            <option [value]="v" [selected]="v === sp.announceVolume">Louder: {{ v }}%</option>
                          }
                        </select>
                      </label>
                    }
                    @if (sp.rooms?.length) {
                      <label class="sens">
                        <span class="label">Room</span>
                        <select [disabled]="speakerBusy() === sp.name" (change)="setRoom(sp, $any($event.target).value)">
                          <option value="" [selected]="!sp.room">Not set</option>
                          @for (r of sp.rooms; track r) { <option [value]="r" [selected]="r === sp.room">{{ r }}</option> }
                        </select>
                      </label>
                      <span class="state">"Turn on the light", 開燈 or "mở đèn" said to it means this room's lights.</span>
                    }
                    @if (sp.applying) { <span class="state">Setting it on the speaker…</span> }
                    @if (speakerError()?.name === sp.name) { <span class="msg err">{{ speakerError()!.text }}</span> }
                  </span>
                </li>
              }
            </ul>
          } @else {
            <p class="none">No speakers found. Check the speaker or tablet is on, and the voice app is open.</p>
          }
          @if (hasWakeWords()) {
            <label class="limit">
              <span class="label">Most wake words on at once</span>
              <select [value]="maxWakeWords()" [disabled]="limitBusy()" (change)="setLimit(+$any($event.target).value)">
                @for (n of limitChoices(); track n) { <option [value]="n" [selected]="n === maxWakeWords()">{{ n }}</option> }
              </select>
              <span class="hint">Each one is listened for all the time. More can slow the speaker, and means more chances for the TV to wake it.</span>
            </label>
            @if (limitError()) { <p class="msg err">{{ limitError() }}</p> }
          }
          <div class="restart">
            <button class="btn-sm btn-ghost" type="button" (click)="restart()" [disabled]="restarting()">
              {{ asking() ? 'Asking…' : restartState() ? 'Restarting…' : 'Restart voice bridge' }}
            </button>
            <span class="hint">
              If a speaker stops answering or shows Not connected. Speakers reconnect in about a minute.
              If one still doesn't, open the voice app on it again, or restart the tablet.
            </span>
          </div>
          @if (restartError()) { <p class="msg err" style="margin-top:0.5rem">{{ restartError() }}</p> }
        </section>
      }

      @if (otherLanguages().length) {
        <app-nickname-review [languages]="otherLanguages()" (changed)="nicknamesChanged.emit()" />
      }
    } @else if (loadError()) {
      <p class="msg err">{{ loadError() }}</p>
    }
  `,
})
export class VoiceControlComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly automations = inject(AutomationsService);
  private readonly system = inject(SystemService);
  readonly standby = computed(() => { const r = this.automations.role()?.role; return r === 'backup' || r === 'dev'; });
  readonly loaded = signal(false);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly dirty = signal(false);
  readonly message = signal('');
  readonly failed = signal(false);
  private readonly saved = signal<VoiceSettings | null>(null);
  /** Cantonese, Mandarin or Vietnamese, saved: their nicknames can be suggested. */
  readonly otherLanguages = computed(() => (this.saved()?.languages ?? []).filter((l) => l !== 'en'), { equal: (a, b) => a.join() === b.join() });
  /** Nicknames were added from the suggestions. */
  readonly nicknamesChanged = output<void>();
  enabled = false;
  cantonese = false;
  vietnamese = false;
  mandarin = false;
  private timer?: ReturnType<typeof setInterval>;
  readonly asking = signal(false);
  readonly restartError = signal('');
  /** Null from a HomeHub before v0.2.10, which doesn't send them. */
  readonly speakers = computed(() => this.saved()?.bridge?.speakers ?? null);
  readonly restartState = computed(() => this.saved()?.bridge?.restart ?? null);
  readonly restarting = computed(() => this.asking() || this.restartState() !== null);
  /** The bridge is checking in and running (or restarting at an admin's request): it can be asked to restart. */
  readonly canRestart = computed(() => {
    const s = this.saved();
    const b = s?.bridge;
    return !!s?.enabled && !this.standby() && !!b && (b.state === 'running' || b.restart != null);
  });

  /** What the voice bridge is doing, in words. */
  readonly status = computed((): { text: string; tone: 'ok' | 'busy' | 'none'; command?: string } => {
    const s = this.saved();
    const b = s?.bridge;
    if (b?.kind === 'service') {
      return {
        text: 'A voice bridge installed on its own (with install.sh) is running, and uses its own settings file. To let HomeHub run it from here instead, stop that one on the computer it runs on:',
        tone: 'busy', command: 'systemctl --user disable --now homehub-voice',
      };
    }
    if (!s?.enabled) return { text: 'Voice is off.', tone: 'none' };
    if (b?.restart === 'asked') return { text: 'Asked to restart. It restarts when it next checks in, within a minute.', tone: 'busy' };
    if (b?.restart === 'restarting') return { text: 'Restarting…', tone: 'busy' };
    if (!b) return { text: 'Turning on. The voice bridge checks in within a minute.', tone: 'busy' };
    if (b.state === 'off') return { text: 'Turning on…', tone: 'busy' };
    if (b.state === 'starting') {
      return { text: b.detail ? `${b.detail}…` : 'Starting. The first time, it downloads its speech models, which can take a few minutes.', tone: 'busy' };
    }
    // Saved, but the bridge is still running with the old languages: a command in a newly
    // ticked language would go to another one until it restarts.
    if (b.applying) {
      return { text: 'Applying your change: the voice bridge restarts to load the new languages.', tone: 'busy' };
    }
    return { text: `Running${b.version ? ` (${b.version})` : ''}.`, tone: 'ok' };
  });

  /** Every speaker pages can be said on, with whether they are and its quiet hours (backend family/page-speakers.ts). */
  readonly pageSpeakers = signal<PageSpeaker[]>([]);
  readonly pageMessage = signal('');
  readonly pageGroups = computed(() => (['sonos', 'voice', 'google'] as const)
    .map((kind) => ({ kind, label: { sonos: 'Sonos', voice: 'HomeHub voice speakers', google: 'Google speakers' }[kind], items: this.pageSpeakers().filter((s) => s.kind === kind) }))
    .filter((g) => g.items.length));

  setPage(sp: PageSpeaker, change: Partial<Pick<PageSpeaker, 'use' | 'quietFrom' | 'quietTo'>>): void {
    const next = { ...sp, ...change };
    this.pageMessage.set('');
    this.pageSpeakers.update((all) => all.map((x) => (x.key === sp.key ? next : x)));
    this.http.put('/api/nlp/voice/page-speakers', { key: next.key, use: next.use, quietFrom: next.quietFrom, quietTo: next.quietTo }).subscribe({
      error: (e) => { this.pageMessage.set(e?.error?.error ?? 'That couldn’t be saved.'); this.loadPageSpeakers(); },
    });
  }

  private loadPageSpeakers(): void {
    this.http.get<{ speakers: PageSpeaker[] }>('/api/nlp/voice/page-speakers').subscribe({ next: (r) => this.pageSpeakers.set(r.speakers), error: () => undefined });
  }

  ngOnInit(): void {
    this.loadPageSpeakers();
    this.load(true);
    this.timer = setInterval(() => this.load(false), POLL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.stopPreview();
    this.stopClip();
  }

  private load(first: boolean): void {
    this.http.get<VoiceSettings>('/api/nlp/voice').subscribe({
      next: (s) => {
        this.saved.set(s);
        // Keep what the admin is changing; refresh only the bridge's status.
        if (first || !this.dirty()) {
          this.enabled = s.enabled;
          this.cantonese = s.languages.includes('yue');
          this.vietnamese = s.languages.includes('vi');
          this.mandarin = s.languages.includes('zh');
        }
        this.loaded.set(true);
        if (first) this.loadFalseWakes();
      },
      error: () => { if (first) this.loadError.set("Couldn't load the voice settings."); },
    });
  }

  /** The speaker whose wake words are being saved, and what went wrong for which. */
  readonly speakerBusy = signal<string | null>(null);
  readonly speakerError = signal<{ name: string; text: string } | null>(null);

  readonly maxWakeWords = computed(() => this.saved()?.maxWakeWords ?? 5);
  readonly limitChoices = computed(() => {
    const l = this.saved()?.wakeWordLimits ?? { min: 1, max: 5 };
    return Array.from({ length: l.max - l.min + 1 }, (_, i) => l.min + i);
  });
  readonly hasWakeWords = computed(() => (this.speakers() ?? []).some((sp) => sp.wakeWords?.length) && this.saved()?.maxWakeWords != null);
  readonly limitBusy = signal(false);
  readonly limitError = signal('');

  setLimit(max: number): void {
    this.limitBusy.set(true);
    this.limitError.set('');
    this.http.put<{ max: number }>('/api/nlp/voice/wake-word-limit', { max }).subscribe({
      next: (r) => { this.limitBusy.set(false); this.saved.update((v) => (v ? { ...v, maxWakeWords: r.max } : v)); },
      error: (err) => { this.limitBusy.set(false); this.limitError.set(err?.error?.error ?? "Couldn't change it. Try again."); this.load(false); },
    });
  }

  onCount(sp: BridgeSpeaker): number {
    return (sp.wakeWords ?? []).filter((w) => w.on).length;
  }

  toggleWakeWord(sp: BridgeSpeaker, id: string, on: boolean): void {
    const ids = (sp.wakeWords ?? []).filter((w) => (w.id === id ? on : w.on)).map((w) => w.id);
    this.chooseForSpeaker(sp.name, { wakeWords: ids });
  }

  setSensitivity(sp: BridgeSpeaker, level: string): void {
    this.chooseForSpeaker(sp.name, { sensitivity: level });
  }

  /** The volumes offered for reminders, check-ins and pages: said louder, then the speaker's own volume again. */
  readonly announceVolumes = [80, 90, 100];

  setRoom(sp: BridgeSpeaker, value: string): void {
    this.chooseForSpeaker(sp.name, { room: value || null });
  }

  setAnnounceVolume(sp: BridgeSpeaker, value: string): void {
    this.chooseForSpeaker(sp.name, { announceVolume: value ? Number(value) : null });
  }

  private chooseForSpeaker(name: string, choice: { wakeWords?: string[]; sensitivity?: string; announceVolume?: number | null; room?: string | null }): void {
    this.speakerBusy.set(name);
    this.speakerError.set(null);
    this.http.put('/api/nlp/voice/speakers', { name, ...choice }).subscribe({
      next: () => { this.speakerBusy.set(null); this.load(false); },
      error: (err) => {
        this.speakerBusy.set(null);
        this.speakerError.set({ name, text: err?.error?.error ?? "Couldn't change it. Try again." });
        this.load(false);
      },
    });
  }

  // ── False wakes, kept for retraining the wake words ────────────

  readonly fwSummary = signal<FalseWakeSummary | null>(null);
  /** The days offered (none from an older HomeHub), and those chosen. */
  readonly fwOffered = computed(() => this.saved()?.falseWakeDaysOffered ?? []);
  readonly fwDays = computed(() => this.saved()?.falseWakeDays ?? 0);
  readonly fwBusy = signal(false);
  readonly fwMessage = signal('');
  readonly fwFailed = signal(false);

  readonly clipsShown = signal(10);
  readonly playingClip = signal<string | null>(null);
  private clipAudio?: HTMLAudioElement;
  private clipUrl?: string;

  clipTime(c: FalseWakeClip): string {
    return new Date(c.at * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  /** Why it came to nothing, in words. */
  whyText(why: string): string {
    return ({ 'talk': 'talk, nothing like a command', 'long-talk': 'talk that didn’t stop', 'english-talk': 'English talk', 'no-words': 'no words',
      'near-silence': 'almost silent', 'not-understood': 'not understood' } as Record<string, string>)[why] ?? why;
  }

  /** Plays one here, on this phone or computer; tapping it again stops it. */
  playClip(c: FalseWakeClip): void {
    const again = this.playingClip() === c.file;
    this.stopClip();
    if (again) return;
    this.playingClip.set(c.file);
    this.http.get(`/api/nlp/voice/false-wakes/clip`, { params: { file: c.file }, responseType: 'blob' }).subscribe({
      next: (blob) => {
        if (this.playingClip() !== c.file) return;
        this.clipUrl = URL.createObjectURL(blob);
        this.clipAudio = new Audio(this.clipUrl);
        this.clipAudio.onended = () => this.stopClip();
        this.clipAudio.play().catch(() => {
          this.stopClip();
          this.fwFailed.set(true);
          this.fwMessage.set('This browser didn’t play it. Check it isn’t muted, then try again.');
        });
      },
      error: async (err) => {
        this.stopClip();
        this.fwFailed.set(true);
        let text = "Couldn't play it. Try again.";
        try { const b = err?.error; if (b instanceof Blob) text = JSON.parse(await b.text()).error ?? text; } catch { /* keep the plain words */ }
        this.fwMessage.set(text);
        this.loadFalseWakes();
      },
    });
  }

  private stopClip(): void {
    this.clipAudio?.pause();
    if (this.clipUrl) URL.revokeObjectURL(this.clipUrl);
    this.clipAudio = undefined;
    this.clipUrl = undefined;
    this.playingClip.set(null);
  }

  deleteClip(c: FalseWakeClip): void {
    if (this.playingClip() === c.file) this.stopClip();
    this.fwBusy.set(true);
    this.http.delete(`/api/nlp/voice/false-wakes/clip`, { params: { file: c.file } }).subscribe({
      next: () => { this.fwBusy.set(false); this.fwFailed.set(false); this.fwMessage.set('Deleted.'); this.loadFalseWakes(); },
      error: (err) => { this.fwBusy.set(false); this.fwFailed.set(true); this.fwMessage.set(err?.error?.error ?? "Couldn't delete it. Try again."); this.loadFalseWakes(); },
    });
  }

  /** "12 kept: 老友 8, Xin Chào 4, the oldest from Dec 5." */
  fwText(fw: FalseWakeSummary): string {
    if (!fw.count) return fw.days ? 'None kept yet. Each one that comes to nothing is kept from now on.' : 'None kept.';
    const per = Object.entries(fw.wakeWords).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w || 'no wake word'} ${n}`).join(', ');
    const oldest = fw.oldest ? new Date(fw.oldest * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
    return `${fw.count} kept: ${per}${oldest ? `, the oldest from ${oldest}` : ''}.`;
  }

  private loadFalseWakes(): void {
    if (!this.saved()?.falseWakeDaysOffered?.length) return;
    this.http.get<FalseWakeSummary>('/api/nlp/voice/false-wakes').subscribe({
      next: (fw) => this.fwSummary.set(fw),
      error: () => this.fwSummary.set(null),
    });
  }

  setFalseWakeDays(days: number): void {
    if (!days && (this.fwSummary()?.count ?? 0) > 0 && !confirm('Turn it off and delete the false wakes kept?')) { this.load(false); return; }
    this.fwBusy.set(true);
    this.fwMessage.set('');
    this.http.put<{ days: number }>('/api/nlp/voice/false-wakes', { days }).subscribe({
      next: (r) => {
        this.fwBusy.set(false);
        this.fwFailed.set(false);
        this.saved.update((v) => (v ? { ...v, falseWakeDays: r.days } : v));
        this.fwMessage.set(r.days ? `Saved. False wakes are kept for ${r.days} days from now on.` : 'Saved. Nothing is kept, and the speakers delete what was.');
        setTimeout(() => this.loadFalseWakes(), 12_000);
      },
      error: (err) => { this.fwBusy.set(false); this.fwFailed.set(true); this.fwMessage.set(err?.error?.error ?? "Couldn't save. Try again."); },
    });
  }

  downloadFalseWakes(): void {
    this.fwBusy.set(true);
    this.fwMessage.set('');
    this.http.get('/api/nlp/voice/false-wakes.zip', { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.fwBusy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `false-wakes-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: async (err) => {
        this.fwBusy.set(false);
        this.fwFailed.set(true);
        let text = "Couldn't download them. Try again.";
        try { const b = err?.error; if (b instanceof Blob) text = JSON.parse(await b.text()).error ?? text; } catch { /* keep the plain words */ }
        this.fwMessage.set(text);
      },
    });
  }

  deleteFalseWakes(): void {
    if (!confirm('Delete every false wake kept? Keeping carries on if it\'s on.')) return;
    this.fwBusy.set(true);
    this.http.delete<{ deleted: number }>('/api/nlp/voice/false-wakes').subscribe({
      next: (r) => { this.fwBusy.set(false); this.fwFailed.set(false); this.fwMessage.set(`Deleted ${r.deleted}.`); this.loadFalseWakes(); },
      error: (err) => { this.fwBusy.set(false); this.fwFailed.set(true); this.fwMessage.set(err?.error?.error ?? "Couldn't delete them. Try again."); },
    });
  }

  // ── The chime ──────────────────────────────────────────────────

  readonly chimes = CHIMES;
  /** The chime saved; undefined from a HomeHub that doesn't offer one. */
  readonly chime = computed(() => this.saved()?.chime);
  readonly chimeBusy = signal(false);
  readonly chimeMessage = signal('');
  readonly chimeFailed = signal(false);
  readonly previewing = signal<string | null>(null);
  readonly deviceWord = /iPhone|Android.+Mobile/i.test(globalThis.navigator?.userAgent ?? '') ? 'phone' : 'device';
  private audio?: HTMLAudioElement;
  private audioUrl?: string;

  pickChime(id: string): void {
    this.chimeBusy.set(true);
    this.chimeMessage.set('');
    this.http.put<{ chime: string }>('/api/nlp/voice/chime', { chime: id }).subscribe({
      next: (r) => {
        this.chimeBusy.set(false);
        this.chimeFailed.set(false);
        this.saved.update((v) => (v ? { ...v, chime: r.chime } : v));
        this.chimeMessage.set(r.chime === 'none' ? 'Saved. Announcements start with the words.' : 'Saved. The next announcement starts with it.');
      },
      error: (err) => {
        this.chimeBusy.set(false);
        this.chimeFailed.set(true);
        this.chimeMessage.set(err?.error?.error ?? "Couldn't save. Try again.");
      },
    });
  }

  /** Plays the chime here, through the browser: made by the voice bridge, so it's what the speakers play. */
  preview(id: string): void {
    this.previewing.set(id);
    this.chimeMessage.set('');
    this.http.get(`/api/nlp/voice/chime/${id}`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.stopPreview();
        this.audioUrl = URL.createObjectURL(blob);
        this.audio = new Audio(this.audioUrl);
        this.audio.onended = () => this.previewing.set(null);
        this.audio.play().catch(() => {
          this.previewing.set(null);
          this.chimeFailed.set(true);
          this.chimeMessage.set('This browser didn’t play it. Check it isn’t muted, then try again.');
        });
      },
      error: async (err) => {
        this.previewing.set(null);
        this.chimeFailed.set(true);
        // An error answer comes back as a blob too: its words are inside.
        let text = "Couldn't play it. Try again.";
        try { const b = err?.error; if (b instanceof Blob) text = JSON.parse(await b.text()).error ?? text; } catch { /* keep the plain words */ }
        this.chimeMessage.set(text);
      },
    });
  }

  private stopPreview(): void {
    this.audio?.pause();
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audio = undefined;
    this.audioUrl = undefined;
  }

  restart(): void {
    this.asking.set(true);
    this.restartError.set('');
    this.system.restartVoiceBridge().subscribe({
      next: () => { this.asking.set(false); this.load(false); },
      error: (err) => {
        this.asking.set(false);
        this.restartError.set(err?.error?.error ?? "Couldn't ask the voice bridge to restart. Try again.");
      },
    });
  }

  save(): void {
    this.saving.set(true);
    this.message.set('');
    const languages = ['en', ...(this.cantonese ? ['yue'] : []), ...(this.vietnamese ? ['vi'] : []), ...(this.mandarin ? ['zh'] : [])];
    this.http.put<{ enabled: boolean; languages: string[] }>('/api/nlp/voice', { enabled: this.enabled, languages }).subscribe({
      next: (s) => {
        this.saving.set(false);
        this.dirty.set(false);
        this.failed.set(false);
        this.message.set(s.enabled ? 'Saved. The voice bridge applies it within a minute.' : 'Saved. Voice is off.');
        this.saved.update((v) => (v ? { ...v, ...s } : v));
        this.load(false);
      },
      error: (err) => {
        this.saving.set(false);
        this.failed.set(true);
        this.message.set(err?.error?.error ?? "Couldn't save. Try again.");
      },
    });
  }
}
