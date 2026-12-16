import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { SocketService } from '../../core/socket/socket.service';
import { BodyChartComponent } from './body-chart.component';
import { BodyMeasuresComponent } from './body-measures.component';
import { BodyProfileSheetComponent } from './body-profile-sheet.component';
import { historyGroups, changeText, dayInMonthText, isMorning, claimGap, clockText, readingAgo, weightText, whenInSentence, whenText, type BodyState, type HistoryGroup, type Person, type Reading, type Unit } from './body-logic';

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
  imports: [NgTemplateOutlet, RouterLink, BodyChartComponent, BodyMeasuresComponent, BodyProfileSheetComponent],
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

    .viewing { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin: -0.35rem -0.25rem 0.9rem; padding: 0.3rem 0.3rem 0.3rem 0.8rem;
      border-radius: 999px; background: color-mix(in srgb, var(--accent) 14%, var(--bg)); font-size: 0.85rem; font-weight: 600; text-align: left; }
    .viewing button { flex: none; min-height: 36px; padding: 0 0.9rem; border-radius: 999px; background: var(--accent); color: #fff; font-weight: 650; font-size: 0.82rem; }
    .tap-hint { font-size: 0.8rem; color: var(--text-muted); margin: -0.35rem 0 0.5rem; }

    .weeks { list-style: none; margin: 0; padding: 0; }
    .wk + .wk { border-top: 1px solid var(--border); }
    .wk-head { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto 1rem; align-items: center; gap: 0.6rem; min-height: 56px;
      padding: 0.35rem 0; background: none; border-radius: 0; color: var(--text); text-align: left; }
    .wk-head .wl { font-weight: 650; font-size: 0.95rem; }
    .wk-head .wl small, .wk-head .wa small { display: block; font-weight: 400; color: var(--text-muted); font-size: 0.78rem; margin-top: 0.1rem; }
    .wk-head .wa { text-align: right; font-weight: 650; font-variant-numeric: tabular-nums; }
    .wk-head .chev { width: 1rem; height: 1rem; fill: none; stroke: var(--text-muted); stroke-width: 2; transition: transform 0.15s; }
    .wk-head[aria-expanded="true"] .chev { transform: rotate(180deg); }
    .wk-in { list-style: none; margin: 0 0 0.4rem; padding: 0 0 0 0.6rem; border-left: 2px solid var(--border); }
    .wk-in .wk + .wk { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .wk-in .wk-head { min-height: 50px; }
    .wk-in .wk-head .wl { font-size: 0.9rem; }
    .dr { display: grid; grid-template-columns: 3.6rem minmax(0, 1fr) auto; align-items: center; gap: 0.4rem; min-height: 52px; padding: 0.2rem 0; }
    .dr.two { grid-template-columns: 3.6rem minmax(0, 1fr) minmax(0, 1fr) auto; }
    .dr.cols { min-height: 0; padding: 0.3rem 0 0.1rem; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); font-weight: 600; }
    .dr.cols span:empty { visibility: hidden; }
    .dr .more-gap { width: 44px; }
    .dr + .dr, .dr-acts + .dr { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .dr .dl { font-size: 0.85rem; font-weight: 600; }
    .dr .chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    .dr .chips button { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 40px; padding: 0 0.65rem; border-radius: 999px; line-height: 1; white-space: nowrap;
      background: var(--bg); border: 1px solid transparent; color: var(--text); font-weight: 650; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
    .dr .chips button small { color: var(--text-muted); font-weight: 400; font-size: 0.75rem; }
    .dr .chips button[aria-pressed="true"] { border-color: color-mix(in srgb, var(--accent) 60%, transparent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
    .dr-acts { padding: 0 0 0.6rem; }
    .dr-acts div { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; padding-top: 0.4rem; font-size: 0.85rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .dr-acts button { min-height: 40px; padding: 0 1rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .dr-acts button.del { color: #f87171; }
    .hist { list-style: none; margin: 0 0 0.4rem; padding: 0 0 0 0.6rem; border-left: 2px solid var(--border); }
    .h + .h { border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent); }
    .h.newday + .h.newday, .h + .h.newday { border-top-color: var(--border); }
    .h-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.25rem; min-height: 52px; }
    .pick { display: grid; grid-template-columns: 6.6rem minmax(0, 1fr); align-items: center; gap: 0.5rem; min-height: 48px; padding: 0.2rem 0.5rem;
      margin-left: -0.5rem; background: none; border-radius: 10px; color: var(--text); text-align: left; font-size: 0.95rem; }
    .pick:hover { background: var(--bg); }
    .pick[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
    .h-row .t { color: var(--text-muted); font-size: 0.82rem; font-variant-numeric: tabular-nums; line-height: 1.3; }
    .h-row .t b { display: block; color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .h-row .wt { font-weight: 650; font-variant-numeric: tabular-nums; }
    .h-row .wt small { color: var(--text-muted); font-weight: 400; margin-left: 0.45rem; font-size: 0.82rem; }
    .more-btn { width: 44px; height: 44px; padding: 0; border-radius: 50%; background: transparent; color: var(--text-muted); font-size: 1.2rem; line-height: 1; }
    .more-btn:hover { background: var(--bg); color: var(--text); }
    .acts { display: flex; gap: 0.5rem; justify-content: flex-end; padding: 0 0 0.6rem; }
    .acts button { min-height: 40px; padding: 0 1rem; border-radius: 999px; background: transparent; border: 1px solid var(--border); color: var(--text); font-weight: 600; font-size: 0.85rem; }
    .acts button.del { color: #f87171; }
    .show-all { width: 100%; margin-top: 0.4rem; min-height: 44px; background: transparent; color: var(--accent); font-weight: 600; }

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
          @let latest = shown();
          @let past = !!viewing();
          <section class="card hero" id="body-hero" [attr.aria-label]="past ? 'Earlier weigh-in' : 'Latest weigh-in'">
            @if (latest) {
              @if (past) {
                <div class="viewing" role="status"><span>Showing an earlier weigh-in</span><button type="button" (click)="view(null)">Back to latest</button></div>
              }
              <div class="w">{{ num(latest.weightKg, p.unit) }}<small>{{ p.unit }}</small></div>
              <div class="when">{{ when(latest.at) }}</div>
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

          @if (readings().length) {
            <section class="card" aria-label="Weight over time">
              <h2>Weight over time</h2>
              <app-body-chart [readings]="readings()" [unit]="p.unit" [selectedAt]="viewing()?.at ?? null" (chosen)="view($event, 'nearest')" />
            </section>
          }

          @if (latest) {
            <app-body-measures [person]="p" [latest]="latest" [monthAgo]="month()" [before]="past" />
          }

          @if (readings().length) {
            <section class="card" aria-label="Weigh-ins">
              <h2>Weigh-ins</h2>
              @if (readings().length > 1) { <p class="tap-hint">Tap a weigh-in to see its measures above.</p> }
              <ul class="weeks">
                @for (g of groups(); track g.key) {
                  <ng-container [ngTemplateOutlet]="groupTpl" [ngTemplateOutletContext]="{ $implicit: g, p: p }" />
                }
              </ul>

              <ng-template #chip let-r let-d="d" let-p="p" let-time="time">
                <button type="button" [attr.aria-pressed]="shownId() === r.id" (click)="view(r.id, 'start')"
                        [attr.aria-label]="'Show ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)">{{ num(r.weightKg, p.unit) }}@if (time) {<small>{{ clock(r.at) }}</small>}</button>
              </ng-template>

              <ng-template #groupTpl let-g let-p="p">
                @let isOpen = groupOpen(g.key);
                <li class="wk">
                  <button type="button" class="wk-head" [attr.aria-expanded]="isOpen" (click)="toggleGroup(g.key)" [attr.aria-label]="groupLabel(g, p.unit)">
                    <span class="wl">{{ g.label }}<small>{{ count(g.readings.length) }}</small></span>
                    <span class="wa">{{ weight(g.avgKg, p.unit) }}<small>{{ avgWord(g) }}@if (g.avgFatPct != null) {{{ avgWord(g) ? ' · ' : '' }}{{ g.avgFatPct.toFixed(1) }}% fat}</small></span>
                    <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  @if (isOpen) {
                    @if (g.kind === 'year') {
                      <ul class="wk-in">
                        @for (m of g.months; track m.key) {
                          <ng-container [ngTemplateOutlet]="groupTpl" [ngTemplateOutletContext]="{ $implicit: m, p: p }" />
                        }
                      </ul>
                    } @else if (g.kind === 'month') {
                      @let two = bothTimes(g);
                      <ul class="hist">
                        @if (two) { <li class="dr two cols" aria-hidden="true"><span></span><span>Morning</span><span>Evening</span><span class="more-gap"></span></li> }
                        @for (d of g.days; track d.day) {
                          <li class="dr" [class.two]="two">
                            <span class="dl">{{ dayInMonth(d.readings[0].at) }}</span>
                            @if (two) {
                              <span class="chips">@for (r of part(d.readings, true); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: false }" /> }</span>
                              <span class="chips">@for (r of part(d.readings, false); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: false }" /> }</span>
                            } @else {
                              <span class="chips">@for (r of d.readings.slice().reverse(); track r.id) { <ng-container [ngTemplateOutlet]="chip" [ngTemplateOutletContext]="{ $implicit: r, d: d, p: p, time: true }" /> }</span>
                            }
                            @if (p.canEdit) {
                              <button type="button" class="more-btn" [attr.aria-expanded]="actingDay() === g.key + d.day" [attr.aria-label]="'Options for ' + d.day"
                                      (click)="actingDay.set(actingDay() === g.key + d.day ? null : g.key + d.day)">⋯</button>
                            } @else { <span class="more-gap"></span> }
                          </li>
                          @if (actingDay() === g.key + d.day) {
                            <li class="dr-acts">
                              @for (r of d.readings.slice().reverse(); track r.id) {
                                <div><span>{{ clock(r.at) }} · {{ weight(r.weightKg, p.unit) }}</span>
                                  <button type="button" (click)="notMe(r)">Not {{ p.id === state()!.me.personId ? 'me' : p.name }}</button>
                                  <button type="button" class="del" (click)="remove(r)">Delete</button></div>
                              }
                            </li>
                          }
                        }
                      </ul>
                    } @else {
                      <ul class="hist">
                        @for (d of g.days; track d.day) {
                          @for (r of d.readings; track r.id; let first = $first) {
                            <li class="h" [class.newday]="first">
                              <div class="h-row">
                                <button type="button" class="pick" [attr.aria-pressed]="shownId() === r.id" (click)="view(r.id, 'start')"
                                        [attr.aria-label]="'Show ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)">
                                  <span class="t">@if (first) {<b>{{ d.day }}</b>}{{ clock(r.at) }}</span>
                                  <span class="wt">{{ weight(r.weightKg, p.unit) }}@if (r.metrics?.bodyFatPct != null) {<small>{{ r.metrics!.bodyFatPct!.toFixed(1) }}% fat</small>}</span>
                                </button>
                                @if (p.canEdit) {
                                  <button type="button" class="more-btn" [attr.aria-expanded]="acting() === r.id" [attr.aria-label]="'Options for ' + weight(r.weightKg, p.unit) + ', ' + d.day + ' ' + clock(r.at)"
                                          (click)="acting.set(acting() === r.id ? null : r.id)">⋯</button>
                                }
                              </div>
                              @if (acting() === r.id) {
                                <div class="acts">
                                  <button type="button" (click)="notMe(r)">Not {{ p.id === state()!.me.personId ? 'me' : p.name }}</button>
                                  <button type="button" class="del" (click)="remove(r)">Delete</button>
                                </div>
                              }
                            </li>
                          }
                        }
                      </ul>
                    }
                  }
                </li>
              </ng-template>
            </section>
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


  readonly state = signal<BodyState | null>(null);
  readonly selectedId = signal<number | null>(this.savedPerson());
  readonly readings = signal<Reading[]>([]);
  readonly acting = signal<number | null>(null);
  /** The day whose weigh-ins' options are open, in a month's rows. */
  readonly actingDay = signal<string | null>(null);
  /** The weigh-in picked to look at (from the list or the chart); null shows the latest. */
  readonly viewingId = signal<number | null>(null);
  /** Rows opened or closed by hand; the others follow the default (only the newest open). */
  readonly groupToggles = signal<ReadonlyMap<string, boolean>>(new Map());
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
  readonly shownId = computed(() => this.viewing()?.id ?? this.readings().at(-1)?.id ?? null);
  /** Week and month changes are counted back from the weigh-in shown, not from today. */
  private readonly upToShown = computed(() => {
    const v = this.viewing();
    return v ? this.readings().filter((r) => Date.parse(r.at) <= Date.parse(v.at)) : this.readings();
  });
  readonly week = computed(() => readingAgo(this.upToShown(), 7));
  readonly month = computed(() => readingAgo(this.upToShown(), 30));
  readonly groups = computed(() => historyGroups(this.readings()));

  ngOnInit(): void {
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
    this.acting.set(null);
    this.actingDay.set(null);
    this.viewingId.set(null);
    this.groupToggles.set(new Map());
    try { localStorage.setItem(PERSON_KEY, String(id)); } catch { /* private mode */ }
    this.loadReadings();
  }

  add(forSelf: boolean): void { this.sheet.set({ person: null, forSelf }); }

  /** Shows a weigh-in at the top of the page (null, or the same one again: back to the latest), and scrolls up to it. */
  view(id: number | null, scroll: ScrollLogicalPosition = 'start'): void {
    const back = id == null || id === this.viewing()?.id;
    this.viewingId.set(back ? null : id);
    this.acting.set(null);
    this.actingDay.set(null);
    if (!back) {
      // Open the rows it's folded in (a year and its month), so it shows highlighted in the list.
      const has = (g: HistoryGroup) => g.readings.some((r) => r.id === id);
      const g = this.groups().find(has);
      for (const k of [g?.key, g?.months.find(has)?.key]) if (k && !this.groupOpen(k)) this.toggleGroup(k);
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('body-hero')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: scroll });
  }

  groupOpen(key: string): boolean {
    return this.groupToggles().get(key) ?? key === this.groups()[0]?.key;
  }
  toggleGroup(key: string): void {
    const m = new Map(this.groupToggles());
    m.set(key, !this.groupOpen(key));
    this.groupToggles.set(m);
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
    this.acting.set(null);
    this.actingDay.set(null);
    this.http.patch(`/api/body/weigh-ins/${r.id}`, { personId: null }).subscribe(() => this.load());
  }

  remove(r: Reading): void {
    if (!confirm(`Delete the ${this.weight(r.weightKg, this.person()!.unit)} weigh-in from ${whenText(r.at)}?`)) return;
    this.acting.set(null);
    this.actingDay.set(null);
    this.http.delete(`/api/body/weigh-ins/${r.id}`).subscribe(() => this.load());
  }

  // Template helpers.
  /** Under a row's weight: "average", "morning average", or nothing for a single weigh-in. */
  avgWord(g: HistoryGroup): string { return g.readings.length < 2 ? '' : g.morningAverage ? 'morning average' : 'average'; }
  groupLabel(g: HistoryGroup, unit: Unit): string {
    const fat = g.avgFatPct != null ? `, ${g.avgFatPct.toFixed(1)}% body fat` : '';
    return `${g.label}: ${this.count(g.readings.length)}, ${this.avgWord(g) || 'weight'} ${this.weight(g.avgKg, unit)}${fat}`;
  }
  /** A month with mornings and evenings both: its days show them in two columns. */
  bothTimes(g: HistoryGroup): boolean { const m = g.readings.filter((r) => isMorning(r.at)).length; return m > 0 && m < g.readings.length; }
  /** A day's mornings or evenings, earliest first. */
  part(rs: Reading[], morning: boolean): Reading[] { return rs.filter((r) => isMorning(r.at) === morning).reverse(); }
  dayInMonth(at: string): string { return dayInMonthText(at); }
  count(n: number): string { return `${n} weigh-in${n === 1 ? '' : 's'}`; }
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
