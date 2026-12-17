import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { CloseXComponent } from '../../shared/close-x.component';
import type { Person } from './body-logic';
import { GOAL_TEXT, VOICE_LANG_NAME, type Goal, type VoiceLang, type Wellbeing } from './wellbeing-logic';

/**
 * Picking a goal (docs/WELLBEING_PLAN.md, part 1): the goals for this person's age, whether a doctor limits their
 * protein or fluids (asked before any number is shown), and for an account's own goal, whether admins may see it.
 */
@Component({
  selector: 'app-body-goal-sheet',
  standalone: true,
  imports: [FormsModule, CloseXComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 480px; }
    .lead { color: var(--text-muted); font-size: 0.88rem; margin: 0.1rem 0 1rem; line-height: 1.45; }
    form { display: flex; flex-direction: column; gap: 1rem; }
    fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
    legend { font-size: 0.75rem; font-weight: 600; color: var(--text-muted); margin-bottom: 0.4rem; padding: 0; }
    .goal { display: flex; gap: 0.7rem; align-items: center; padding: 0.6rem 0.8rem; border-radius: 12px; border: 1px solid var(--border); cursor: pointer; }
    .goal:has(input:checked) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--surface)); }
    .goal input { position: absolute; opacity: 0; pointer-events: none; }
    .goal:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
    .goal .i { font-size: 1.35rem; flex: none; width: 1.8rem; text-align: center; }
    .goal b { display: block; font-size: 0.95rem; }
    .goal small { display: block; color: var(--text-muted); font-size: 0.8rem; line-height: 1.35; }
    .check { display: flex; gap: 0.7rem; align-items: flex-start; font-size: 0.92rem; cursor: pointer; }
    .check input { width: 1.2rem; height: 1.2rem; margin-top: 0.15rem; accent-color: var(--accent); flex: none; }
    .check small { display: block; color: var(--text-muted); font-size: 0.8rem; margin-top: 0.1rem; line-height: 1.4; }
    .why { font-size: 0.78rem; color: var(--text-muted); line-height: 1.45; margin: 0; }
    .err { color: var(--red); font-size: 0.88rem; margin: 0; }
    .grow { flex: 1; }
    .pair { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .pair select { flex: 1; min-width: 9rem; min-height: 44px; }
    .stop { background: transparent; color: var(--text-muted); border: 1px solid var(--border); }
  `],
  template: `
    <div class="popup-overlay" (click)="closed.emit()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="goal-title" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <div class="form-head"><h2 id="goal-title">{{ mine() ? 'Your goal' : person().name + '’s goal' }}</h2></div>
        <p class="lead">Pick one. HomeHub works out daily and weekly targets from it and {{ mine() ? 'your' : 'their' }} weigh-ins, and you can change it any time.</p>

        <form (ngSubmit)="save()">
          <fieldset>
            <legend>What would {{ mine() ? 'you' : person().name }} like help with?</legend>
            @for (c of wellbeing().choices; track c) {
              <label class="goal">
                <input type="radio" name="goal" [value]="c" [(ngModel)]="goal" />
                <span class="i" aria-hidden="true">{{ text[c].icon }}</span>
                <span><b>{{ text[c].label }}</b><small>{{ text[c].about }}</small></span>
              </label>
            }
            @if (wellbeing().age < 18) { <p class="why">Goals about weight are for adults.</p> }
          </fieldset>

          <fieldset>
            <legend>Has a doctor asked {{ mine() ? 'you' : 'them' }} to limit…</legend>
            @if (wellbeing().age >= 18) {
              <label class="check"><input type="checkbox" name="protein" [(ngModel)]="protein" />
                <span>Protein<small>For example, for the kidneys.</small></span></label>
            }
            <label class="check"><input type="checkbox" name="fluids" [(ngModel)]="fluids" />
              <span>Fluids<small>For example, for the heart or kidneys.</small></span></label>
            <p class="why">If so, HomeHub won’t suggest a number for it: enter the one the doctor gave instead.</p>
          </fieldset>

          @if (speakers().length && langs().length) {
            <fieldset>
              <legend>Ask today’s question on a speaker</legend>
              <div class="pair">
                <select name="speaker" [(ngModel)]="speaker" aria-label="Speaker">
                  <option value="">Not on a speaker</option>
                  @for (s of speakers(); track s) { <option [value]="s">{{ s }}</option> }
                </select>
                @if (speaker) {
                  <select name="lang" [(ngModel)]="lang" aria-label="Language">
                    @for (l of langs(); track l) { <option [value]="l">{{ langName[l] }}</option> }
                  </select>
                }
              </div>
              <p class="why">After {{ mine() ? 'your' : 'their' }} morning weigh-in, the speaker near the scale asks with {{ mine() ? 'your' : 'their' }} name first, and never says a weight or a target. “Not me” stops it.</p>
            </fieldset>
          }
          @if (mine() && wellbeing().hasAccount) {
            <label class="check"><input type="checkbox" name="push" [(ngModel)]="push" />
              <span>Ask me today’s question after I weigh in<small>A notification on your phone after a morning weigh-in, once a day, when no speaker asks. Never with your weight.</small></span></label>
            <label class="check"><input type="checkbox" name="shared" [(ngModel)]="shared" />
              <span>Let admins see my goal<small>Only you see it otherwise. Admins can’t change it, and never see your answers.</small></span></label>
          }

          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }

          <div class="form-foot">
            <button class="btn-primary" type="submit" [disabled]="busy()">Save</button>
            <button class="btn-ghost" type="button" (click)="closed.emit()">Cancel</button>
            <span class="grow"></span>
            @if (wellbeing().goal) { <button class="stop" type="button" (click)="stop()">No goal</button> }
          </div>
        </form>
      </div>
    </div>
  `,
})
export class BodyGoalSheetComponent implements OnInit {
  private http = inject(HttpClient);

  readonly person = input.required<Person>();
  readonly wellbeing = input.required<Wellbeing>();
  /** The goal tapped on the card, if any. */
  readonly picked = input<Goal | null>(null);
  readonly mine = input(false);
  readonly closed = output<void>();
  readonly saved = output<Wellbeing>();

  readonly text = GOAL_TEXT;
  readonly busy = signal(false);
  readonly error = signal('');
  goal: Goal | null = null;
  protein = false;
  fluids = false;
  shared = false;
  push = true;
  speaker = '';
  lang: VoiceLang = 'en';
  readonly langName = VOICE_LANG_NAME;
  /** The speakers to choose from, with the one chosen before even if it isn't connected now. */
  readonly speakers = computed(() => {
    const w = this.wellbeing();
    const s = [...(w.speakerChoices ?? [])];
    const chosen = w.askSpeaker?.speaker;
    return chosen && !s.includes(chosen) ? [chosen, ...s] : s;
  });
  readonly langs = computed(() => this.wellbeing().voiceLanguages ?? []);

  ngOnInit(): void {
    const w = this.wellbeing();
    this.goal = this.picked() ?? w.goal?.goal ?? null;
    this.protein = !!w.limits?.protein;
    this.fluids = !!w.limits?.fluids;
    this.shared = !!w.sharedWithAdmins;
    this.push = w.askPush ?? true;
    this.speaker = w.askSpeaker?.speaker ?? '';
    this.lang = w.askSpeaker?.lang ?? (w.voiceLanguages?.includes('yue') ? 'yue' : w.voiceLanguages?.[0] ?? 'en');
  }

  save(): void {
    if (!this.goal) return this.error.set('Pick a goal.');
    const body: Record<string, unknown> = { goal: this.goal, limits: { protein: this.protein, fluids: this.fluids } };
    if (this.mine() && this.wellbeing().hasAccount) { body['sharedWithAdmins'] = this.shared; body['askPush'] = this.push; }
    if (this.speakers().length && this.langs().length) body['askSpeaker'] = this.speaker ? { speaker: this.speaker, lang: this.lang } : null;
    this.send(body);
  }

  stop(): void {
    if (!confirm('Stop having a goal? Its targets go away; you can pick one again any time.')) return;
    this.send({ goal: null });
  }

  private send(body: object): void {
    this.busy.set(true);
    this.error.set('');
    this.http.patch<Wellbeing>(`/api/body/people/${this.person().id}/wellbeing`, body).subscribe({
      next: (w) => { this.busy.set(false); this.saved.emit(w); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }
}
