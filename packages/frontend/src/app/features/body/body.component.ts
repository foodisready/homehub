import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { SocketService } from '../../core/socket/socket.service';
import { BodyChartComponent, savedWeighTime } from './body-chart.component';
import { BodyGoalComponent } from './body-goal.component';
import { BodyProgressComponent } from './body-progress.component';
import { localDay, type Progress } from './wellbeing-logic';
import { BodyQuickAction } from './body-quick';
import { BodyHistoryComponent } from './body-history.component';
import { BodyMeasuresComponent } from './body-measures.component';
import { BodyProfileSheetComponent } from './body-profile-sheet.component';
import { changeText, claimGap, clockText, readingAgo, weightText, whenInSentence, whenText, type BodyState, type Person, type Reading, type Unit } from './body-logic';

const PERSON_KEY = 'homehub.body.person';
/** How long "Undo" stays after a weigh-in is claimed. */
const UNDO_MS = 10_000;


/**
 * Body: each person's weigh-ins from the bathroom scale (read through a Bluetooth relay by the voice bridge),
 * their weight over time and the 13 measures worked out from each weigh-in. A weigh-in HomeHub couldn't match
 * to anyone waits at the top for someone to say it was theirs.
 */
@Component({
  selector: 'app-body',
  standalone: true,
  imports: [RouterLink, BodyChartComponent, BodyGoalComponent, BodyProgressComponent, BodyHistoryComponent, BodyMeasuresComponent, BodyProfileSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .page { max-width: 720px; padding-bottom: 6rem; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.8rem; }
    h1 { font-size: 1.4rem; font-weight: 700; margin: 0; }
    .head-actions { display: flex; gap: 0.4rem; }
    .icon-btn { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 40px; padding: 0 0.85rem; border-radius: 999px;
      background: var(--surface); border: 1px solid var(--border); color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .icon-btn svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

    .people { display: flex; gap: 0.4rem; overflow-x: auto; padding-bottom: 0.2rem; margin-bottom: 0.9rem; scrollbar-width: none; }
    .people button { flex: none; min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border);
      background: transparent; color: var(--text-muted); font-weight: 600; font-size: 0.9rem; }
    .people button[aria-selected="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }

    .who { border: 1px solid #b45309; background: color-mix(in srgb, #f59e0b 10%, var(--surface)); border-radius: 14px; padding: 0.85rem 1rem; margin-bottom: 0.9rem; }
    .who p { margin: 0 0 0.6rem; font-size: 0.95rem; line-height: 1.4; }
    .who strong { font-variant-numeric: tabular-nums; }
    .who .chips { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .who .chips button { min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-weight: 600; }
    .who .chips button.not { color: var(--text-muted); background: transparent; }
    .who .chips a { align-self: center; font-size: 0.88rem; }
    .who.check { border-color: #dc2626; background: color-mix(in srgb, #ef4444 9%, var(--surface)); }
    .who .chips button.yes { background: var(--accent); border-color: var(--accent); color: #fff; }
    .undo { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 0.6rem 0.55rem 1rem; margin-bottom: 0.9rem;
      border-radius: 14px; border: 1px solid var(--border); background: var(--surface); font-size: 0.92rem; animation: hh-fade .2s ease; }
    .undo strong { font-variant-numeric: tabular-nums; }
    .undo button { flex: none; min-height: 40px; padding: 0 1rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--accent); font-weight: 650; }

    .card { padding: 1.05rem 1.15rem; margin-bottom: 0.9rem; border-radius: 14px; }
    .card h2 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 0.7rem; font-weight: 600; }

    .hero { text-align: center; padding-top: 1.3rem; padding-bottom: 1.2rem; }
    .hero .w { font-size: 3rem; font-weight: 750; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.05; }
    .hero .w small { font-size: 1.2rem; font-weight: 600; color: var(--text-muted); margin-left: 0.25rem; letter-spacing: 0; }
    .hero .when { color: var(--text-muted); font-size: 0.9rem; margin-top: 0.3rem; }
    .hero .guess { font-size: 0.78rem; color: var(--text-muted); margin-top: 0.15rem; }
    .moves { display: flex; justify-content: center; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.85rem; }
    .move { display: flex; flex-direction: column; align-items: center; min-width: 7.5rem; padding: 0.45rem 0.8rem; border-radius: 12px; background: var(--bg); }
    .move b { font-size: 0.95rem; font-variant-numeric: tabular-nums; }
    .move span { font-size: 0.72rem; color: var(--text-muted); }
    .first { color: var(--text-muted); font-size: 0.92rem; line-height: 1.5; margin: 0.5rem auto 0; max-width: 30rem; }

    .datebar { position: sticky; top: 0; z-index: 5; margin: 0 -0.25rem 0.4rem; padding: 0.4rem 0.25rem;
      background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
    .datebar .in { display: flex; align-items: center; gap: 0.4rem; padding: 4px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); }
    .datebar .in.past { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
    .datebar .step { flex: none; width: 44px; height: 44px; padding: 0; border-radius: 50%; background: var(--bg); color: var(--text); display: inline-flex; align-items: center; justify-content: center; }
    .datebar .step:disabled { opacity: 0.35; }
    .datebar .step svg { width: 1.1rem; height: 1.1rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .datebar .mid { flex: 1; min-width: 0; text-align: center; background: none; padding: 0; color: var(--text); display: flex; flex-direction: column; align-items: center; gap: 1px; }
    .datebar .mid b { font-size: 0.92rem; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .datebar .mid span { font-size: 0.72rem; color: var(--text-muted); white-space: nowrap; }
    .viewing { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin: -0.35rem -0.25rem 0.9rem; padding: 0.3rem 0.3rem 0.3rem 0.8rem;
      border-radius: 999px; background: color-mix(in srgb, var(--accent) 14%, var(--bg)); font-size: 0.85rem; font-weight: 600; text-align: left; }
    .viewing button { flex: none; min-height: 36px; padding: 0 0.9rem; border-radius: 999px; background: var(--accent); color: #fff; font-weight: 650; font-size: 0.82rem; }


    .empty { text-align: center; padding: 2rem 1.3rem; border: 1px dashed var(--border); border-radius: 14px; color: var(--text-muted); line-height: 1.55; }
    .empty .big { font-size: 2.2rem; }
    .empty strong { display: block; color: var(--text); font-size: 1.1rem; margin: 0.3rem 0 0.3rem; }
    .empty .row { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; margin-top: 1rem; }
    .empty .row button { min-height: 44px; padding: 0 1.3rem; }
    .hint { display: flex; gap: 0.75rem; align-items: flex-start; font-size: 0.88rem; color: var(--text-muted); line-height: 1.5; }
    .hint b { color: var(--text); }
    .loading { color: var(--text-muted); padding: 2rem 0; text-align: center; }
    @media (max-width: 380px) { .hero .w { font-size: 2.6rem; } .tile .v { font-size: 1.25rem; } }
  `],
  template: `
    <div class="page">
      <div class="head">
        <h1>Body</h1>
        <div class="head-actions">
          @if (person()?.canEdit) {
            <button type="button" class="icon-btn" (click)="edit(person()!)" [attr.aria-label]="'Edit ' + person()!.name + '’s profile'">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>Profile
            </button>
          }
          @if (state()?.canAddAnyone) {
            <button type="button" class="icon-btn" (click)="add(false)" aria-label="Add a person">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Person
            </button>
          }
        </div>
      </div>

      @if (state(); as s) {
        @if (s.people.length > 1) {
          <div class="people" role="tablist" aria-label="Whose weigh-ins">
            @for (p of s.people; track p.id) {
              <button type="button" role="tab" [attr.aria-selected]="p.id === person()?.id" (click)="select(p.id)">{{ p.name }}</button>
            }
          </div>
        }

        @if (undo(); as un) {
          <div class="undo" role="status">
            <span>⚖️ <strong>{{ weight(un.weightKg, s.unit) }}</strong> added to {{ un.whose }} weigh-ins.</span>
            <button type="button" (click)="undoClaim()">Undo</button>
          </div>
        }

        @for (u of s.unclaimed; track u.id) {
          @if (checking(); as c) { @if (c.reading.id === u.id) {
            <section class="who check" role="alertdialog" [attr.aria-label]="'Check whose weigh-in ' + weight(u.weightKg, s.unit) + ' is'">
              <p>⚖️ <strong>{{ weight(u.weightKg, c.person.unit) }}</strong> is <strong>{{ c.gap }}</strong> than {{ c.whose }} last weigh-in
                ({{ weight(c.last.weightKg, c.person.unit) }}, {{ whenShort(c.last.at) }}). Was it really {{ c.mine ? 'you' : c.person.name }}?</p>
              <div class="chips">
                <button type="button" class="yes" (click)="claim(u, c.person.id, true)">Yes, it was {{ c.mine ? 'me' : c.person.name }}</button>
                <button type="button" class="not" (click)="checking.set(null)">No, go back</button>
              </div>
            </section>
          } }
          @if (checking()?.reading?.id !== u.id) {
          <section class="who" [attr.aria-label]="'Weigh-in to claim: ' + weight(u.weightKg, s.unit)">
            <p>⚖️ Someone weighed <strong>{{ weight(u.weightKg, s.unit) }}</strong> {{ whenShort(u.at) }}. Who was it?</p>
            <div class="chips">
              @for (p of claimers(); track p.id) {
                <button type="button" (click)="claim(u, p.id)">{{ p.id === s.me.personId ? 'Me' : p.name }}</button>
              }
              @if (!s.me.personId && !s.canAddAnyone) {
                <a href="" (click)="$event.preventDefault(); add(true)">It was me: set up my profile</a>
              }
              @if (s.canAddAnyone) { <button type="button" class="not" (click)="drop(u)">Not us</button> }
            </div>
          </section>
          }
        }

        @if (!s.people.length) {
          <div class="empty">
            <div class="big" aria-hidden="true">⚖️</div>
            <strong>Track your weight and body composition</strong>
            Each time you step on the bathroom scale, HomeHub saves your weight, body fat, muscle and more, and shows how they move over weeks.
            Set up a profile first: body fat is worked out from your height, age and sex.
            <div class="row">
              <button type="button" class="btn-primary" (click)="add(true)">Set up my profile</button>
              @if (s.canAddAnyone) { <button type="button" class="btn-ghost" (click)="add(false)">Add someone else</button> }
            </div>
          </div>
        } @else if (person(); as p) {
          @if (progress(); as pr) {
            @let dp = dayProgress();
            <app-body-progress [items]="dp ?? pr" [day]="dp ? viewedDay() : null" [loading]="!dp && !!viewedDay()"
              [goal]="goalCard()?.goalName() ?? null" [canChange]="!!goalCard()?.canChange()" (changeGoal)="goalCard()?.open(null)" />
          }
          @let latest = shown();
          @let past = !!viewing();
          @if (readings().length > 1 && latest) {
            @let at = shownIndex();
            <div class="datebar">
              <div class="in" [class.past]="past" role="group" aria-label="Which weigh-in">
                <button type="button" class="step" (click)="step(-1)" [disabled]="at <= 0" aria-label="Earlier weigh-in">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
                </button>
                <button type="button" class="mid" (click)="past && view(null)" [attr.aria-label]="past ? 'Back to the latest weigh-in' : null" aria-live="polite">
                  <b>{{ when(latest.at) }}</b>
                  <span>{{ past ? 'Earlier weigh-in · tap for the latest' : 'Latest weigh-in' }}</span>
                </button>
                <button type="button" class="step" (click)="step(1)" [disabled]="!past" aria-label="Later weigh-in">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                </button>
              </div>
            </div>
          }
          <section class="card hero" id="body-hero" [attr.aria-label]="past ? 'Earlier weigh-in' : 'Latest weigh-in'">
            @if (latest) {
              <div class="w">{{ num(latest.weightKg, p.unit) }}<small>{{ p.unit }}</small></div>
              @if (readings().length < 2) { <div class="when">{{ when(latest.at) }}</div> }
              @if (latest.guessed) { <div class="guess">Matched to {{ p.name }} by weight</div> }
              @if (week() || month()) {
                <div class="moves">
                  @if (week(); as w) { <div class="move"><b>{{ change(latest, w, p.unit) }}</b><span>{{ moveWord(latest, w, p.unit, past ? 'a week before' : 'a week ago') }}</span></div> }
                  @if (month(); as m) { <div class="move"><b>{{ change(latest, m, p.unit) }}</b><span>{{ moveWord(latest, m, p.unit, past ? 'a month before' : 'a month ago') }}</span></div> }
                </div>
              }
            } @else {
              <div class="w" aria-hidden="true">–</div>
              <p class="first">No weigh-ins for {{ p.name }} yet. Step on the scale barefoot and stay on until the numbers finish.
                The first time, HomeHub asks here who it was; after that it knows by weight.</p>
            }
          </section>

          <app-body-goal [person]="p" [mine]="p.id === s.me.personId" (progress)="progress.set($event)" />

          @if (latest && p.age >= 18) {
            <app-body-measures [person]="p" [latest]="latest" [readings]="readings()" [before]="past" />
          } @else if (latest) {
            <section class="card hint">
              <span aria-hidden="true">🌱</span>
              <span><b>Weight only, under 18.</b> Body fat, muscle and the other measures are worked out with formulas made for adults,
                so HomeHub doesn’t show them for children. Children’s doctors look at height and weight by age instead.</span>
            </section>
          }

          @if (readings().length) {
            <section class="card" aria-label="Weight over time">
              <h2>Weight over time</h2>
              <app-body-chart [readings]="readings()" [(time)]="weighTime" [unit]="p.unit" [selectedAt]="viewing()?.at ?? null" (chosen)="view($event)" />
            </section>
          }

          @if (readings().length) {
            <app-body-history [person]="p" [readings]="readings()" [meId]="s.me.personId" [shownId]="shownId()" [time]="weighTime()"
              (picked)="view($event)" (notMe)="notMe($event)" (removed)="remove($event)" />
          }
        }

        @if (s.canAddAnyone && !s.relays) {
          <section class="card hint">
            <span aria-hidden="true">📡</span>
            <span><b>Connect the scale.</b> HomeHub reads the scale through a small Bluetooth relay near it. Add the relay on
              <a routerLink="/sensors">Sensors</a>, then step on the scale.</span>
          </section>
        }
        @if (s.people.length && !s.me.personId && !s.canAddAnyone) {
          <section class="card hint">
            <span aria-hidden="true">👤</span>
            <span><b>Your own weigh-ins.</b> <a href="" (click)="$event.preventDefault(); add(true)">Set up your profile</a> to see yours here.</span>
          </section>
        }
      } @else {
        <p class="loading">Loading…</p>
      }
    </div>

    @if (sheet(); as sh) {
      <app-body-profile-sheet [person]="sh.person" [forSelf]="sh.forSelf" [selfUserId]="state()?.me?.userId ?? null" [canPickAccount]="!!state()?.canAddAnyone && !sh.forSelf"
        [defaultUnit]="state()?.unit ?? 'lb'" [defaultName]="sh.forSelf ? (auth.user()?.name ?? '') : ''"
        (closed)="sheet.set(null)" (saved)="sheet.set(null); load()" />
    }
  `,
})
export class BodyComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private socket = inject(SocketService);
  readonly auth = inject(AuthService);
  private readonly quick = inject(BodyQuickAction);
  /** A shortcut's ask is for the signed-in person: their own page. */
  private readonly ownForQuick = effect(() => {
    const me = this.state()?.me.personId;
    if (this.quick.pending() && me && this.selectedId() !== me) this.select(me);
  });


  readonly state = signal<BodyState | null>(null);
  /** The Today card at the top: the person's targets and how far today has gone (from app-body-goal, which loads them). */
  readonly progress = signal<Progress[] | null>(null);
  /** The Goal card, whose goal the Today card names and whose sheet its Change goal opens. */
  readonly goalCard = viewChild(BodyGoalComponent);
  readonly selectedId = signal<number | null>(this.savedPerson());
  readonly readings = signal<Reading[]>([]);
  /** The chart's Mornings | Evenings, which the weigh-in list's averages follow. */
  readonly weighTime = signal(savedWeighTime());
  /** The weigh-in picked to look at (from the list or the chart); null shows the latest. */
  readonly viewingId = signal<number | null>(null);
  readonly sheet = signal<{ person: Person | null; forSelf: boolean } | null>(null);
  /** A weigh-in far from the chosen person's last, waiting for "yes, it was". */
  readonly checking = signal<{ reading: Reading; person: Person; last: Reading; gap: string; whose: string; mine: boolean } | null>(null);
  /** The weigh-in just claimed, for 10 s of Undo. */
  readonly undo = signal<{ id: number; weightKg: number; whose: string } | null>(null);
  private undoTimer?: ReturnType<typeof setTimeout>;
  private off?: () => void;

  readonly person = computed(() => {
    const s = this.state();
    if (!s?.people.length) return null;
    return s.people.find((p) => p.id === this.selectedId()) ?? s.people.find((p) => p.id === s.me.personId) ?? s.people[0];
  });
  /** Who a weigh-in waiting to be claimed can be given to: people this account may edit, its own first. */
  readonly claimers = computed(() => {
    const s = this.state();
    if (!s) return [];
    return s.people.filter((p) => p.canEdit).sort((a, b) => (b.id === s.me.personId ? 1 : 0) - (a.id === s.me.personId ? 1 : 0));
  });
  /** The picked weigh-in, while it's still there (deleted or given away, the page goes back to the latest). */
  readonly viewing = computed(() => {
    const id = this.viewingId();
    const r = id == null ? undefined : this.readings().find((x) => x.id === id);
    return r && r.id !== this.readings().at(-1)?.id ? r : null;
  });
  /** What the top of the page shows: the picked weigh-in, or the latest. */
  readonly shown = computed(() => this.viewing() ?? this.person()?.latest ?? null);
  readonly shownIndex = computed(() => { const id = this.shownId(); return this.readings().findIndex((r) => r.id === id); });
  readonly shownId = computed(() => this.viewing()?.id ?? this.readings().at(-1)?.id ?? null);
  /** Week and month changes are counted back from the weigh-in shown, not from today. */
  private readonly upToShown = computed(() => {
    const v = this.viewing();
    return v ? this.readings().filter((r) => Date.parse(r.at) <= Date.parse(v.at)) : this.readings();
  });
  /** The day of the weigh-in picked on the date bar, when it's before today: the Today card shows that day. */
  readonly viewedDay = computed(() => {
    const v = this.viewing();
    if (!v) return null;
    const d = localDay(new Date(v.at));
    return d === localDay(new Date()) ? null : d;
  });
  private readonly pastProgress = signal<{ personId: number; day: string; items: Progress[] } | null>(null);
  /** That day's progress once it has come; null for today, or while it's loading. */
  readonly dayProgress = computed(() => {
    const day = this.viewedDay(), pp = this.pastProgress();
    return day && pp && pp.day === day && pp.personId === this.person()?.id ? pp.items : null;
  });
  /** Loads the picked day's progress; again when today's changes (an answer, a fill-in for that day). */
  private readonly loadDayProgress = effect(() => {
    const day = this.viewedDay(), p = this.person(), today = this.progress();
    if (!day || !p || !today) return;
    this.http.get<{ day: string; progress: Progress[] }>(`/api/body/people/${p.id}/wellbeing/progress/${day}`).subscribe({
      next: (r) => { if (this.viewedDay() === day && this.person()?.id === p.id) this.pastProgress.set({ personId: p.id, day, items: r.progress }); },
      error: () => { /* today's stays, dimmed */ },
    });
  });
  readonly week = computed(() => readingAgo(this.upToShown(), 7));
  readonly month = computed(() => readingAgo(this.upToShown(), 30));

  ngOnInit(): void {
    // From the push after a weigh-in (/body?person=3&ask=1): that person's page, with today's question.
    const asked = Number(new URLSearchParams(location.search).get('person'));
    if (Number.isInteger(asked) && asked > 0) this.selectedId.set(asked);
    // From an app icon shortcut (/body?do=water): the person's own page, the link tidied so a reload doesn't add again.
    if (this.quick.fromLink(location.search)) history.replaceState(history.state, '', '/body');
    this.load();
    this.off = this.socket.onBodyChanged(() => this.load());
  }

  ngOnDestroy(): void { this.off?.(); clearTimeout(this.undoTimer); }

  load(): void {
    this.http.get<BodyState>('/api/body').subscribe((s) => {
      this.state.set(s);
      const c = this.checking();
      if (c && !s.unclaimed.some((u) => u.id === c.reading.id)) this.checking.set(null);
      this.loadReadings();
    });
  }

  private loadReadings(): void {
    const p = this.person();
    if (!p) { this.readings.set([]); return; }
    this.http.get<{ readings: Reading[] }>(`/api/body/people/${p.id}/readings?days=0`).subscribe({
      next: (r) => { if (this.person()?.id === p.id) this.readings.set(r.readings); },
      error: () => this.readings.set([]),
    });
  }

  select(id: number): void {
    if (id === this.selectedId()) return;
    this.selectedId.set(id);
    this.readings.set([]);
    this.viewingId.set(null);
    try { localStorage.setItem(PERSON_KEY, String(id)); } catch { /* private mode */ }
    this.loadReadings();
  }

  add(forSelf: boolean): void { this.sheet.set({ person: null, forSelf }); }

  /**
   * Shows a weigh-in (null, or the same one again: back to the latest). The page stays where it is: the date bar
   * pinned at the top says which one it is, so measures can be compared without scrolling back.
   */
  view(id: number | null): void {
    const back = id == null || id === this.viewing()?.id;
    this.viewingId.set(back ? null : id);
  }

  /** ‹ and › on the date bar: the weigh-in before or after the one shown. */
  step(by: -1 | 1): void {
    const rs = this.readings();
    const next = rs[this.shownIndex() + by];
    if (next) this.viewingId.set(next === rs.at(-1) ? null : next.id);
  }

  edit(p: Person): void { this.sheet.set({ person: p, forSelf: false }); }

  /** Gives a waiting weigh-in to someone; one far from their last weight gets a second look first. */
  claim(r: Reading, personId: number, sure = false): void {
    const s = this.state();
    const p = s?.people.find((x) => x.id === personId);
    if (!s || !p) return;
    const mine = p.id === s.me.personId;
    const whose = mine ? 'your' : `${p.name}’s`;
    const gap = sure ? null : claimGap(r.weightKg, p);
    if (gap) {
      this.checking.set({ reading: r, person: p, last: gap.last, gap: changeText(gap.deltaKg, p.unit), whose, mine });
      return;
    }
    this.checking.set(null);
    this.http.patch(`/api/body/weigh-ins/${r.id}`, { personId }).subscribe(() => {
      this.select(personId);
      this.load();
      clearTimeout(this.undoTimer);
      this.undo.set({ id: r.id, weightKg: r.weightKg, whose });
      this.undoTimer = setTimeout(() => this.undo.set(null), UNDO_MS);
    });
  }

  /** Takes a claim back: the weigh-in waits again for whoever it was. */
  undoClaim(): void {
    const u = this.undo();
    if (!u) return;
    clearTimeout(this.undoTimer);
    this.undo.set(null);
    this.http.patch(`/api/body/weigh-ins/${u.id}`, { personId: null }).subscribe(() => this.load());
  }

  drop(r: Reading): void {
    if (!confirm(`Delete the ${this.weight(r.weightKg, this.state()!.unit)} weigh-in? Nobody here stepped on the scale.`)) return;
    this.http.delete(`/api/body/weigh-ins/${r.id}`).subscribe(() => this.load());
  }

  notMe(r: Reading): void {
    this.http.patch(`/api/body/weigh-ins/${r.id}`, { personId: null }).subscribe(() => this.load());
  }

  remove(r: Reading): void {
    if (!confirm(`Delete the ${this.weight(r.weightKg, this.person()!.unit)} weigh-in from ${whenText(r.at)}?`)) return;
    this.http.delete(`/api/body/weigh-ins/${r.id}`).subscribe(() => this.load());
  }

  // Template helpers.
  weight(kg: number, unit: Unit): string { return weightText(kg, unit); }
  num(kg: number, unit: Unit): string { return weightText(kg, unit).split(' ')[0]; }
  when(at: string): string { return whenText(at); }
  /** "last night at 10:51 pm", for the claim banner. */
  whenShort(at: string): string { return whenInSentence(at); }
  clock(at: string): string { return clockText(new Date(at)); }
  change(now: Reading, then: Reading, unit: Unit): string {
    const c = changeText(now.weightKg - then.weightKg, unit);
    return c === 'No change' ? 'Same' : c;
  }
  moveWord(now: Reading, then: Reading, unit: Unit, ago: string): string {
    return changeText(now.weightKg - then.weightKg, unit) === 'No change' ? `as ${ago}` : `than ${ago}`;
  }

  private savedPerson(): number | null {
    try { const v = Number(localStorage.getItem(PERSON_KEY)); return v > 0 ? v : null; } catch { return null; }
  }
}
