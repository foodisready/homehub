import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';

type Mode = 'local' | 'claude' | 'plan';
interface AiView {
  mode: Mode;
  keyHint: string | null;
  /**
   * The HomeHub plan: offered once this HomeHub knows its relay; linked once its code is saved; signingUp while a
   * sign-up waits for payment (HomeHub collects the code by itself once it's paid).
   */
  plan?: { offered: boolean; linked: boolean; hint: string | null; signingUp?: boolean; legal?: { terms: string; privacy: string } | null };
  model: string;
  price: { input: number; output: number };
  usage: { month: string; requests: number; inputTokens: number; outputTokens: number; fallbacks: number; costUsd: number; lastError?: string; lastErrorAt?: string; problemNow?: boolean };
  monthlyLimitUsd: number | null;
  overLimit: boolean;
}

/** How often this page asks whether a sign-up is paid (HomeHub itself also asks, every 15 seconds). */
const COLLECT_EVERY_MS = 4000;

/** How much of the plan's monthly share is used before Settings mentions it. */
export const PLAN_NOTE_FROM = 0.75;

/** This month's use of the HomeHub plan, from its relay. */
interface PlanUse { month: string; requests: number; costUsd: number; capUsd: number; billed?: boolean }

/**
 * Settings → AI for Chat and voice: which model works out what the rules don't understand.
 * The HomeHub plan (Claude with nothing to set up, shown first when offered), this HomeHub's own (the default),
 * or, under Advanced, Claude Haiku with the household's own Anthropic key. Admin only.
 * The figures come from the household test set (homehub-business/evals, 2026-11-16).
 */
@Component({
  selector: 'app-ai-choice',
  standalone: true,
  imports: [FormsModule, SecretInputDirective],
  styles: [`
    .intro { font-size:0.82rem; color:var(--text-muted); margin:0 0 0.75rem; line-height:1.45; }
    .option { display:flex; gap:0.6rem; align-items:flex-start; padding:0.65rem 0.7rem; border:1px solid var(--border);
              border-radius:var(--radius); margin-bottom:0.5rem; cursor:pointer; }
    .option.on { border-color:var(--accent); background:color-mix(in srgb, var(--accent) 8%, transparent); }
    .option input { width:auto; min-width:0; flex:none; margin:0.2rem 0 0; }
    .option h3 { font-size:0.9rem; margin:0 0 0.2rem; }
    .option p { font-size:0.78rem; color:var(--text-muted); margin:0; line-height:1.45; }
    .facts { display:flex; flex-wrap:wrap; gap:0.3rem; margin:0.35rem 0 0; }
    .fact { font-size:0.7rem; padding:0.05rem 0.45rem; border-radius:999px; border:1px solid var(--border); color:var(--text-muted); }
    .fact.good { border-color:var(--green); color:var(--green); }
    .fact.weak { border-color:var(--orange, #f59e0b); color:var(--orange, #f59e0b); }
    .key { margin:0.25rem 0 0.75rem 1.9rem; }
    .key label { font-size:0.8rem; color:var(--text-muted); display:block; margin-bottom:0.25rem; }
    .key .row { display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center; }
    .key input { flex:1; min-width:12rem; font-size:0.85rem; }
    .hint { font-size:0.75rem; color:var(--text-muted); margin:0.35rem 0 0; line-height:1.45; }
    .saved { font-size:0.82rem; }
    .saved code { font-size:0.8rem; }
    .btn-sm { padding:0.3rem 0.75rem; font-size:0.8rem; }
    .btn-ghost { background:transparent; border:1px solid var(--border); color:var(--text); }
    .limit { display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center; margin-top:0.55rem; font-size:0.82rem; }
    .limit .money { display:flex; align-items:center; gap:0.2rem; }
    .limit input { width:5.5rem; min-width:0; font-size:0.85rem; padding:0.3rem 0.5rem; }
    .usage { font-size:0.8rem; color:var(--text-muted); border-top:1px solid var(--border); padding-top:0.6rem; margin-top:0.6rem; line-height:1.5; }
    .usage strong { color:var(--text); font-weight:600; }
    .warn { font-size:0.8rem; color:var(--red); margin:0.35rem 0 0; overflow-wrap:anywhere; }
    .msg { font-size:0.82rem; margin:0.4rem 0 0; }
    .msg.ok { color:var(--green); }
    .msg.err { color:var(--red); overflow-wrap:anywhere; }
    .fact.pick { border-color:var(--accent); color:var(--accent); }
    .advanced { background:none; border:none; padding:0.2rem 0; color:var(--accent); font-size:0.8rem; margin:0.1rem 0 0.5rem; }
    a { color:var(--accent); }
  `],
  template: `
    <p class="intro">
      When HomeHub's own rules don't understand a message in Chat, an AI model works out what was meant.
      With Claude Haiku, voice commands too: the speaker asks "Turn on Porch light?" and waits for a yes.
      Either way, HomeHub asks before switching anything it isn't sure about, and never opens a garage door.
    </p>

    @if (view(); as v) {
      @if (v.plan?.offered) {
        <label class="option" [class.on]="choice() === 'plan'">
          <input type="radio" name="ai-choice" value="plan" [checked]="choice() === 'plan'" (change)="choose('plan')" [disabled]="busy()" />
          <div>
            <h3>HomeHub plan: Claude Haiku</h3>
            <p>
              Understood 156 of 166 real household commands in English, Cantonese and Vietnamese, and rarely asks about the
              wrong device, in Chat and by voice. Nothing to set up: no Anthropic account or key. Messages the rules don't
              understand, with your device and room names, go through HomeHub's service to Claude, which keeps none of them.
              If the internet is down, this HomeHub answers instead.
            </p>
            <div class="facts">
              <span class="fact pick">Recommended</span><span class="fact good">156 of 166 understood</span><span class="fact good">1–2 s</span>
              <span class="fact good">No key needed</span><span class="fact">Needs the internet</span>
            </div>
          </div>
        </label>

        @if (choice() === 'plan') {
          <div class="key">
            @if (v.plan?.linked && !replacingPlan()) {
              <div class="row saved">
                <span>Plan code saved: <code>{{ v.plan?.hint }}</code></span>
                <button class="btn-sm btn-ghost" type="button" (click)="replacingPlan.set(true)" [disabled]="busy()">Replace</button>
                <button class="btn-sm btn-ghost" type="button" (click)="removePlan()" [disabled]="busy()">Remove</button>
              </div>
              @if (planUse(); as u) {
                @if (planNote(u); as note) { <p [class.warn]="note.usedUp" [class.hint]="!note.usedUp">{{ note.text }}</p> }
                @if (u.billed) {
                  <div class="row">
                    <button class="btn-sm btn-ghost" type="button" (click)="openBilling()" [disabled]="busy()">Billing and cancelling</button>
                  </div>
                }
              }
            } @else if (v.plan?.signingUp && !enteringCode()) {
              <p class="hint">
                Waiting for the payment. Once it's paid, this HomeHub switches to the plan by itself, even if you close
                this page.
              </p>
              <div class="row">
                <button class="btn-sm" type="button" (click)="startSignup()" [disabled]="busy()">Open the sign-up page again</button>
                <button class="btn-sm btn-ghost" type="button" (click)="cancelSignup()" [disabled]="busy()">Stop waiting</button>
              </div>
            } @else if (!v.plan?.linked && !enteringCode()) {
              <div class="row">
                <button class="btn-sm btn-primary" type="button" (click)="startSignup()" [disabled]="busy()">
                  {{ busy() ? 'Opening…' : 'Sign up for the plan' }}
                </button>
                <button class="btn-sm btn-ghost" type="button" (click)="enteringCode.set(true)" [disabled]="busy()">I have a plan code</button>
              </div>
              <p class="hint">
                Opens HomeHub's sign-up page: yearly or monthly, paid by card through Stripe. This HomeHub switches to
                the plan by itself once it's paid.
                @if (v.plan?.legal; as legal) {
                  <a [href]="legal.terms" target="_blank" rel="noopener">Terms</a> ·
                  <a [href]="legal.privacy" target="_blank" rel="noopener">Privacy</a>
                }
              </p>
            } @else {
              <label for="plan-code">HomeHub plan code</label>
              <div class="row">
                <input id="plan-code" class="secret" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
                       data-lpignore="true" data-1p-ignore placeholder="hhp_…"
                       [ngModel]="planInput()" (ngModelChange)="planInput.set($event)" (keyup.enter)="savePlan()" />
                <button class="btn-sm" type="button" (click)="savePlan()" [disabled]="busy() || !planInput().trim()">
                  {{ busy() ? 'Checking…' : 'Save and use the plan' }}
                </button>
                <button class="btn-sm btn-ghost" type="button" (click)="replacingPlan.set(false); enteringCode.set(false); planInput.set('')">Cancel</button>
              </div>
              <p class="hint">The code that came with the plan. HomeHub keeps it on this box and never shows it again.</p>
            }
          </div>
        }
      }

      <label class="option" [class.on]="choice() === 'local'">
        <input type="radio" name="ai-choice" value="local" [checked]="choice() === 'local'" (change)="choose('local')" [disabled]="busy()" />
        <div>
          <h3>This HomeHub (free)</h3>
          <p>
            Private, and works without the internet, but slower and less accurate on a Pi.
            In a test of 166 real household commands in English, Cantonese and Vietnamese, it understood 121
            and often asked about the wrong device.
          </p>
          <div class="facts">
            <span class="fact good">Private</span><span class="fact good">Works offline</span>
            <span class="fact weak">121 of 166 understood</span><span class="fact weak">~15 s on a Pi 4</span>
          </div>
        </div>
      </label>

      @if (v.plan?.offered && !showAdvanced()) {
        <button class="advanced" type="button" (click)="advanced.set(true)">Advanced: use your own Anthropic key ▸</button>
      } @else {
      <label class="option" [class.on]="choice() === 'claude'">
        <input type="radio" name="ai-choice" value="claude" [checked]="choice() === 'claude'" (change)="choose('claude')" [disabled]="busy()" />
        <div>
          <h3>Claude Haiku (your own Anthropic key)</h3>
          <p>
            Understood 156 of the same 166 and rarely asks about the wrong device. Messages and voice commands the rules
            don't understand, with your device and room names, are sent to Anthropic. If the internet or the key stops working,
            this HomeHub answers instead.
          </p>
          <div class="facts">
            <span class="fact good">156 of 166 understood</span><span class="fact good">1–2 s</span>
            <span class="fact">For those with an Anthropic account</span><span class="fact">Needs the internet</span>
          </div>
        </div>
      </label>
      }

      @if (choice() === 'claude') {
        <div class="key">
          @if (v.keyHint && !replacing()) {
            <div class="row saved">
              <span>Key saved: <code>{{ v.keyHint }}</code></span>
              <button class="btn-sm btn-ghost" type="button" (click)="check()" [disabled]="busy()">Check key</button>
              <button class="btn-sm btn-ghost" type="button" (click)="replacing.set(true)" [disabled]="busy()">Replace</button>
              <button class="btn-sm btn-ghost" type="button" (click)="remove()" [disabled]="busy()">Remove</button>
            </div>
            <div class="limit">
              @if (editingLimit()) {
                <label for="ai-limit">Monthly limit</label>
                <span class="money">$<input id="ai-limit" type="number" inputmode="decimal" min="0.1" max="100" step="0.5"
                       [ngModel]="limitInput()" (ngModelChange)="limitInput.set($event)" (keyup.enter)="saveLimit()" /></span>
                <button class="btn-sm" type="button" (click)="saveLimit()" [disabled]="busy()">Save</button>
                @if (v.monthlyLimitUsd !== null) {
                  <button class="btn-sm btn-ghost" type="button" (click)="clearLimit()" [disabled]="busy()">No limit</button>
                }
                <button class="btn-sm btn-ghost" type="button" (click)="editingLimit.set(false)">Cancel</button>
              } @else if (v.monthlyLimitUsd !== null) {
                <span>Monthly limit: <strong>{{ dollars(v.monthlyLimitUsd) }}</strong></span>
                <button class="btn-sm btn-ghost" type="button" (click)="editLimit()">Change</button>
              } @else {
                <span>No monthly limit in HomeHub.</span>
                <button class="btn-sm btn-ghost" type="button" (click)="editLimit()">Set a limit</button>
              }
            </div>
            @if (editingLimit()) {
              <p class="hint">Past the limit, this HomeHub answers until the 1st of next month. HomeHub's figure is an estimate; your Anthropic account's own spending limit is exact.</p>
            }
          } @else {
            <label for="anthropic-key">Anthropic API key</label>
            <div class="row">
              <input id="anthropic-key" class="secret" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
                     data-lpignore="true" data-1p-ignore placeholder="sk-ant-…"
                     [ngModel]="keyInput()" (ngModelChange)="keyInput.set($event)" (keyup.enter)="saveKey()" />
              <button class="btn-sm" type="button" (click)="saveKey()" [disabled]="busy() || !keyInput().trim()">
                {{ busy() ? 'Checking…' : 'Save and use Claude' }}
              </button>
              @if (v.keyHint) { <button class="btn-sm btn-ghost" type="button" (click)="replacing.set(false); keyInput.set('')">Cancel</button> }
            </div>
            <p class="hint">
              Make one at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>
              (API keys), and set a monthly spending limit there, such as $5. Most homes spend a few cents a month.
              HomeHub keeps the key on this box and never shows it again.
            </p>
          }
        </div>
      }

      @if (message()) { <p class="msg" [class.err]="isError()" [class.ok]="!isError()">{{ message() }}</p> }

      @if (v.mode === 'claude' || (v.keyHint && choice() === 'claude')) {
        <div class="usage">
          This month: <strong>{{ v.usage.requests }}</strong> {{ v.usage.requests === 1 ? 'request' : 'requests' }} to Claude,
          about <strong>{{ dollars(v.usage.costUsd) }}</strong>{{ v.monthlyLimitUsd !== null ? ' of your ' + dollars(v.monthlyLimitUsd) + ' limit' : '' }}.
          @if (v.usage.fallbacks && v.usage.problemNow) { {{ v.usage.fallbacks }} {{ v.usage.fallbacks === 1 ? 'message was' : 'messages were' }} answered by this HomeHub because Claude couldn't be reached. }
          @if (v.overLimit && v.mode === 'claude') {
            <p class="warn">This month's limit is reached, so this HomeHub answers until {{ nextMonth() }}.</p>
          }
          @if (v.usage.lastError && v.usage.problemNow && v.mode === 'claude') {
            <p class="warn">Last problem{{ v.usage.lastErrorAt ? ' (' + when(v.usage.lastErrorAt) + ')' : '' }}: {{ v.usage.lastError }}</p>
          }
        </div>
      }
    } @else if (loadError()) {
      <p class="msg err">{{ loadError() }}</p>
    }
  `,
})
export class AiChoiceComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);

  readonly view = signal<AiView | null>(null);
  /** What's ticked: Claude can be ticked before a key is saved, while the key is entered. */
  readonly choice = signal<Mode>('local');
  readonly keyInput = signal('');
  readonly planInput = signal('');
  readonly replacingPlan = signal(false);
  /** Entering a plan code by hand (one made for this household), instead of signing up here. */
  readonly enteringCode = signal(false);
  /** While a sign-up waits for payment: asks every few seconds whether it's paid, so this page shows it at once. */
  private collectTimer: ReturnType<typeof setInterval> | null = null;
  readonly planUse = signal<PlanUse | null>(null);
  /** Your own key, shown under Advanced when the plan is offered: open when it's in use or saved. */
  readonly advanced = signal(false);
  readonly replacing = signal(false);
  readonly editingLimit = signal(false);
  readonly limitInput = signal<number | null>(5);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly isError = signal(false);
  readonly loadError = signal('');

  ngOnInit(): void {
    this.http.get<AiView>('/api/ai').subscribe({
      next: (v) => this.set(v),
      error: (err: HttpErrorResponse) => this.loadError.set(err.error?.error ?? 'Could not load the AI setting'),
    });
  }

  ngOnDestroy(): void { this.stopCollecting(); }

  /**
   * Opens HomeHub's sign-up page for the plan. The tab is opened before asking HomeHub for the link, so the browser
   * doesn't take it for a pop-up; without a tab (an app that can't open one), this page goes there instead.
   */
  startSignup(): void {
    this.message.set('');
    const tab = window.open('', '_blank');
    this.busy.set(true);
    this.http.post<{ url: string }>('/api/ai/plan/signup', {}).subscribe({
      next: ({ url }) => {
        this.busy.set(false);
        if (tab) tab.location.href = url; else window.location.href = url;
        this.http.get<AiView>('/api/ai').subscribe({ next: (v) => this.set(v) });
      },
      error: (err: HttpErrorResponse) => {
        tab?.close();
        this.busy.set(false);
        this.show(err.error?.error ?? 'Could not open the sign-up page', true);
      },
    });
  }

  cancelSignup(): void {
    this.busy.set(true);
    this.http.delete<AiView>('/api/ai/plan/signup').subscribe({
      next: (v) => { this.busy.set(false); this.set(v); },
      error: () => this.busy.set(false),
    });
  }

  /** Stripe's page for the card and cancelling, for a plan paid through the sign-up page. */
  openBilling(): void {
    const tab = window.open('', '_blank');
    this.busy.set(true);
    this.http.post<{ url: string }>('/api/ai/plan/billing', {}).subscribe({
      next: ({ url }) => { this.busy.set(false); if (tab) tab.location.href = url; else window.location.href = url; },
      error: (err: HttpErrorResponse) => { tab?.close(); this.busy.set(false); this.show(err.error?.error ?? 'Could not open the billing page', true); },
    });
  }

  private collect(): void {
    this.http.post<{ status: string; view: AiView }>('/api/ai/plan/collect', {}).subscribe({
      next: ({ status, view }) => {
        if (status === 'ready') {
          this.choice.set('plan');
          this.set(view);
          this.show('You’re on the HomeHub plan. Claude Haiku answers from now on.');
        } else if (status === 'gone' || status === 'none') {
          this.set(view);
          if (status === 'gone') this.show('That sign-up link has expired. Select Sign up for the plan to start again.', true);
        }
      },
    });
  }

  private stopCollecting(): void {
    if (this.collectTimer) clearInterval(this.collectTimer);
    this.collectTimer = null;
  }

  choose(mode: Mode): void {
    this.message.set('');
    this.choice.set(mode);
    const v = this.view();
    // Claude without a key, or the plan without its code, waits for it; everything else is saved now.
    if (mode === 'claude' && !v?.keyHint) return;
    if (mode === 'plan' && !v?.plan?.linked) return;
    if (v?.mode === mode) return;
    this.send({ mode }, mode === 'local' ? 'This HomeHub answers from now on.' : 'Claude Haiku answers from now on.');
  }

  showAdvanced(): boolean {
    const v = this.view();
    return this.advanced() || v?.mode === 'claude' || !!v?.keyHint || this.choice() === 'claude';
  }

  savePlan(): void {
    const planCode = this.planInput().trim();
    if (!planCode) return;
    this.send({ planCode, mode: 'plan' }, 'Plan code checked and saved. Claude Haiku answers from now on.', () => {
      this.planInput.set('');
      this.replacingPlan.set(false);
    });
  }

  removePlan(): void {
    this.busy.set(true);
    this.http.delete<AiView>('/api/ai/plan').subscribe({
      next: (v) => { this.busy.set(false); this.choice.set(v.mode); this.set(v); this.show('Plan code removed. This HomeHub answers from now on.'); },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.show(err.error?.error ?? 'Could not remove the plan code', true); },
    });
  }

  /**
   * The plan's use, only once it matters: nothing below PLAN_NOTE_FROM of the month's share, so a flat-price plan
   * doesn't come with a meter to worry about; then that most of it is used, or all of it.
   */
  planNote(u: PlanUse): { text: string; usedUp: boolean } | null {
    if (!u.capUsd) return null;
    const used = u.costUsd / u.capUsd;
    if (used >= 1) return { usedUp: true, text: `This month's share is used up, so this HomeHub answers until ${this.nextMonth()}.` };
    if (used >= PLAN_NOTE_FROM) return { usedUp: false, text: `Most of this month's share is used. Once it runs out, this HomeHub answers until ${this.nextMonth()}.` };
    return null;
  }

  saveKey(): void {
    const apiKey = this.keyInput().trim();
    if (!apiKey) return;
    this.send({ apiKey, mode: 'claude' }, 'Key checked and saved. Claude Haiku answers from now on.', () => {
      this.keyInput.set('');
      this.replacing.set(false);
    });
  }

  check(): void {
    this.busy.set(true);
    this.http.post<AiView>('/api/ai/check', {}).subscribe({
      next: (v) => { this.busy.set(false); this.set(v); this.show('Anthropic accepts the key.'); },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.show(err.error?.error ?? 'Could not check the key', true); },
    });
  }

  remove(): void {
    this.busy.set(true);
    this.http.delete<AiView>('/api/ai/key').subscribe({
      next: (v) => { this.busy.set(false); this.choice.set(v.mode); this.set(v); this.show('Key removed. This HomeHub answers from now on. You can also delete the key at console.anthropic.com.'); },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.show(err.error?.error ?? 'Could not remove the key', true); },
    });
  }

  editLimit(): void {
    this.limitInput.set(this.view()?.monthlyLimitUsd ?? 5);
    this.editingLimit.set(true);
  }

  saveLimit(): void {
    const usd = Number(this.limitInput());
    if (!Number.isFinite(usd) || usd < 0.1 || usd > 100) { this.show('A monthly limit is from $0.10 to $100.', true); return; }
    this.send({ monthlyLimitUsd: usd }, `Monthly limit set to ${this.dollars(usd)}.`, () => this.editingLimit.set(false));
  }

  clearLimit(): void {
    this.send({ monthlyLimitUsd: null }, 'No monthly limit in HomeHub now.', () => this.editingLimit.set(false));
  }

  dollars(usd: number): string {
    if (usd === 0) return '$0';
    if (usd < 0.01) return 'less than 1¢';
    return `$${usd.toFixed(2)}`;
  }

  nextMonth(): string {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString([], { month: 'long', day: 'numeric' });
  }

  when(iso: string): string {
    return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  private send(body: { mode?: Mode; apiKey?: string; planCode?: string; monthlyLimitUsd?: number | null }, ok: string, done?: () => void): void {
    this.busy.set(true);
    this.http.put<AiView>('/api/ai', body).subscribe({
      next: (v) => { this.busy.set(false); this.set(v); done?.(); this.show(ok); },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        // A rejected key or plan code stays ticked so it can be corrected; anything else goes back to what's saved.
        this.choice.set(body.planCode ? 'plan' : body.apiKey || body.monthlyLimitUsd !== undefined ? 'claude' : (this.view()?.mode ?? 'local'));
        this.show(err.error?.error ?? 'Could not save', true);
      },
    });
  }

  private set(v: AiView): void {
    this.view.set(v);
    if (v.plan?.signingUp && !v.plan.linked) {
      this.choice.set('plan');
      this.collectTimer ??= setInterval(() => this.collect(), COLLECT_EVERY_MS);
    } else {
      this.stopCollecting();
    }
    // Keep Claude, or the plan, ticked while its key or code is being entered.
    if (!(this.choice() === 'claude' && !v.keyHint) && !(this.choice() === 'plan' && !v.plan?.linked)) this.choice.set(v.mode);
    if (v.plan?.linked) {
      this.http.get<PlanUse>('/api/ai/plan').subscribe({ next: (u) => this.planUse.set(u), error: () => this.planUse.set(null) });
    } else {
      this.planUse.set(null);
    }
  }

  private show(text: string, error = false): void {
    this.message.set(text);
    this.isError.set(error);
  }
}
