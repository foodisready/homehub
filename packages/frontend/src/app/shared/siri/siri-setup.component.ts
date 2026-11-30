import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';

interface SiriKey { id: number; name: string; hint: string; createdAt: string; lastUsedAt: string | null; owner?: string }
interface Made { key: string; saved: SiriKey }

/**
 * Each language: what Siri says it in (Speak Text), and the shortcut's name. The name is said to Siri in
 * Siri's own language, so it's an English word: Siri set to English can't match 屋企.
 * English dictates; the others record, and HomeHub's voice bridge hears the recording, since Siri on
 * iPadOS 27 hears Dictate Text in Siri's language when "Hey Siri" starts the shortcut.
 */
const LANGUAGES = [
  { key: 'en', label: 'English', dictate: 'English (United States)', say: 'HomeHub', example: 'Turn on the kitchen lights for 30 minutes', record: false },
  { key: 'yue', label: '廣東話', dictate: 'Cantonese (Hong Kong)', say: 'Cantonese', example: '開廚房燈三十分鐘', record: true },
  { key: 'zh', label: '普通话', dictate: 'Chinese (Mandarin, China mainland)', say: 'Mandarin', example: '打开厨房灯', record: true },
  { key: 'vi', label: 'Tiếng Việt', dictate: 'Vietnamese', say: 'Vietnamese', example: 'Bật đèn bếp', record: true },
] as const;

/**
 * Settings → Siri: a Siri key for each iPhone or iPad, and how to make the Shortcut that uses it
 * ("Hey Siri, HomeHub", then the command). The key is shown once, when made.
 */
@Component({
  selector: 'app-siri-setup',
  standalone: true,
  imports: [FormsModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 0.8rem; }
    p, li { margin: 0; font-size: 0.86rem; line-height: 1.5; }
    h4 { margin: 0.4rem 0 0; font-size: 0.88rem; }
    .muted { color: var(--text-muted); font-size: 0.8rem; }
    .row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .row input { flex: 1 1 12rem; min-width: 0; }
    .keys { display: flex; flex-direction: column; gap: 0.45rem; margin: 0; padding: 0; list-style: none; }
    .keys li { display: flex; gap: 0.6rem; align-items: center; justify-content: space-between; padding: 0.55rem 0.7rem; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
    .keys b { font-weight: 600; }
    .made { border: 1px solid #1ed760; border-radius: 12px; padding: 0.8rem; display: flex; flex-direction: column; gap: 0.55rem; background: var(--bg); }
    code { font-size: 0.8rem; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 0.15rem 0.4rem; overflow-wrap: anywhere; }
    .copy { display: flex; gap: 0.4rem; align-items: center; }
    .copy code { flex: 1; min-width: 0; }
    .linkish { background: none; border: 0; padding: 0; color: var(--accent); font-size: inherit; text-decoration: underline; }
    ol { margin: 0; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.5rem; }
    ol ol { margin-top: 0.35rem; }
    .langs { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .langs button { font-size: 0.8rem; padding: 0.35rem 0.7rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); color: var(--text-muted); }
    .langs button[aria-pressed="true"] { border-color: var(--accent); color: var(--text); }
    .err { color: var(--red); font-size: 0.82rem; }
    .ok { color: #4ade80; font-size: 0.82rem; }
    details summary { cursor: pointer; font-size: 0.86rem; font-weight: 600; }
  `],
  template: `
    <p>Talk to HomeHub with Siri on an iPhone or iPad: say <b>“Hey Siri, {{ lang().say }}”</b>, then your command, such as
      “{{ lang().example }}”. Siri says HomeHub’s answer. It works with the phone locked, and away from home.</p>
    <p class="muted">Each iPhone or iPad gets its own Siri key, which acts as you. It can switch things and ask questions,
      but not change HomeHub’s settings. Remove a key here if a device is lost.</p>

    <h4>Your Siri keys</h4>
    @if (keys(); as list) {
      @if (!list.length) { <p class="muted">None yet.</p> }
      <ul class="keys">
        @for (k of list; track k.id) {
          <li>
            <span><b>{{ k.name }}</b>@if (k.owner) { · {{ k.owner }} }<br>
              <span class="muted">…{{ k.hint }} · made {{ k.createdAt + 'Z' | date: 'mediumDate' }} ·
                {{ k.lastUsedAt ? 'last used ' + ((k.lastUsedAt + 'Z') | date: 'short') : 'not used yet' }}</span></span>
            <button type="button" class="linkish" [disabled]="busy()" (click)="remove(k)">Remove</button>
          </li>
        }
      </ul>
    } @else { <p class="muted">Reading…</p> }

    @if (!made()) {
      <div class="row">
        <input type="text" [(ngModel)]="name" placeholder="Which device, such as “My iPhone”" aria-label="Device name" maxlength="40" />
        <button type="button" class="btn-primary" [disabled]="busy() || !name.trim()" (click)="make()">Make a Siri key</button>
      </div>
    } @else {
      <div class="made">
        <p><b>Siri key for {{ made()!.saved.name }}.</b> Copy it into the Shortcut now: it’s shown only this once.</p>
        <div class="copy"><code>{{ made()!.key }}</code><button type="button" (click)="copy(made()!.key, 'Key copied.')">Copy</button></div>
        <div class="row">
          <input type="text" [(ngModel)]="tryText" placeholder="Try it: {{ lang().example }}" aria-label="Try a command with this key" />
          <button type="button" [disabled]="trying() || !tryText.trim()" (click)="tryIt()">Try</button>
        </div>
        @if (tried()) { <p class="muted">HomeHub would say: “{{ tried() }}”</p> }
        <button type="button" class="linkish" (click)="made.set(null)">Done, I’ve copied it</button>
      </div>
    }
    @if (err()) { <p class="err" role="alert">{{ err() }}</p> }
    @if (msg()) { <p class="ok" role="status">{{ msg() }}</p> }

    <h4>Make the Shortcut (once on each iPhone or iPad)</h4>
    <div class="langs" role="group" aria-label="Language">
      @for (l of languages; track l.key) { <button type="button" [attr.aria-pressed]="lang().key === l.key" (click)="lang.set(l)">{{ l.label }}</button> }
    </div>
    @if (!address) {
      <p class="muted">Open HomeHub from its address starting with https:// (the Tailscale one) to see the address the Shortcut uses. It needs that one, so it works away from home.</p>
    }
    <ol>
      <li>Open the <b>Shortcuts</b> app, tap <b>+</b>, and name the shortcut <b>{{ lang().say }}</b>. That name is what you say
        after “Hey Siri”, so keep it a word Siri knows in its own language.</li>
      @if (lang().record) {
        <li>Add <b>Record Audio</b>. Tap its arrow: <b>Start Recording</b> Immediately, <b>Finish Recording</b> After Time, 5 seconds
          (or On Tap, to tap when you’ve finished).</li>
      } @else {
        <li>Add <b>Dictate Text</b>. Tap its arrow: <b>Language</b> {{ lang().dictate }}, <b>Stop Listening</b> After Pause.</li>
      }
      <li>Add <b>Get Contents of URL</b>, and set its URL to:
        @if (address) { <div class="copy"><code>{{ url() }}</code><button type="button" (click)="copy(url()!, 'Address copied.')">Copy</button></div> }
        Tap its arrow:
        <ol type="a">
          <li><b>Method</b>: POST.</li>
          <li><b>Headers</b>: add one. Key <code>Authorization</code>, text <code>Bearer </code> followed by the Siri key (a space after Bearer).</li>
          @if (lang().record) {
            <li><b>Request Body</b>: File, and choose the <b>Recorded Audio</b> variable.</li>
          } @else {
            <li><b>Request Body</b>: JSON. Add a <b>Text</b> field: key <code>text</code>, value the <b>Dictated Text</b> variable.</li>
          }
        </ol>
      </li>
      <li>Add <b>Get Dictionary Value</b>: Get <b>Value</b> for <code>say</code> in <b>Contents of URL</b>.</li>
      <li>Add <b>Speak Text</b> with the <b>Dictionary Value</b>. Tap its arrow and set <b>Language</b> to {{ lang().label }}.</li>
    </ol>
    <p>That’s it: say “Hey Siri, {{ lang().say }}”, then the command. Make one shortcut for each language you speak, each with its own name.</p>
    @if (lang().record) {
      <p class="muted">HomeHub listens to the recording itself, with the {{ lang().label }} it uses for voice speakers, so
        {{ lang().label }} must be ticked in <b>Settings → Voice control</b> (an administrator turns it on). Siri on newer iPhones and iPads
        hears dictation only in Siri’s own language when “Hey Siri” starts the shortcut, which is why this shortcut records instead.</p>
    }
    <details>
      <summary>Answering HomeHub’s questions without saying “Hey Siri” again</summary>
      <p class="muted">Sometimes HomeHub asks before it switches something (“係咪要開廚房燈？”). You can say “Hey Siri, {{ lang().say }}”
        and then the answer, within two minutes. Or add these steps, after step 5, and the shortcut listens for it:</p>
      <ol start="6">
        <li><b>Get Dictionary Value</b>: Get <b>Value</b> for <code>listen</code> in <b>Contents of URL</b>.</li>
        <li><b>If</b> that <b>Dictionary Value</b> <b>is</b> <code>yes</code>, then add, inside it:
          <b>{{ lang().record ? 'Record Audio' : 'Dictate Text' }}</b>, <b>Get Contents of URL</b> (set up as in step 3, with this new
          {{ lang().record ? 'Recorded Audio' : 'Dictated Text' }}), <b>Get Dictionary Value</b> for <code>say</code>, and
          <b>Speak Text</b>, as in steps 2 to 5.</li>
      </ol>
    </details>
    <p class="muted">An iPhone or iPad not at home reaches HomeHub through Tailscale, so keep Tailscale on it.</p>
  `,
})
export class SiriSetupComponent implements OnInit {
  private readonly http = inject(HttpClient);
  readonly languages = LANGUAGES;
  readonly lang = signal<(typeof LANGUAGES)[number]>(LANGUAGES[0]);
  readonly keys = signal<SiriKey[] | null>(null);
  readonly made = signal<Made | null>(null);
  readonly busy = signal(false);
  readonly trying = signal(false);
  readonly tried = signal('');
  readonly err = signal('');
  readonly msg = signal('');
  /** Only an https address works from a phone away from home (Tailscale), and Shortcuts wants https. */
  readonly address = location.protocol === 'https:' ? `${location.origin}/api/siri` : null;
  /** The address for this language's shortcut: a recording goes to /audio, with its language. */
  readonly url = computed(() => this.address && (this.lang().record ? `${this.address}/audio?lang=${this.lang().key}` : this.address));
  name = '';
  tryText = '';

  ngOnInit(): void { this.load(); }

  private load(): void {
    this.http.get<SiriKey[]>('/api/siri-keys').subscribe({
      next: (k) => this.keys.set(k),
      error: () => this.err.set('Couldn’t read your Siri keys. Try again.'),
    });
  }

  make(): void {
    this.busy.set(true); this.err.set(''); this.msg.set(''); this.tried.set('');
    this.http.post<Made>('/api/siri-keys', { name: this.name.trim() }).subscribe({
      next: (m) => { this.busy.set(false); this.made.set(m); this.name = ''; this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.err.set(e.error?.error ?? 'Couldn’t make a key.'); },
    });
  }

  remove(k: SiriKey): void {
    if (!confirm(`Remove the Siri key for ${k.name}? Its shortcut stops working.`)) return;
    this.busy.set(true); this.err.set(''); this.msg.set('');
    this.http.delete(`/api/siri-keys/${k.id}`).subscribe({
      next: () => { this.busy.set(false); this.msg.set(`Removed ${k.name}.`); if (this.made()?.saved.id === k.id) this.made.set(null); this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.err.set(e.error?.error ?? 'Couldn’t remove it.'); },
    });
  }

  /** As the Shortcut will send it: this really runs the command. */
  tryIt(): void {
    const m = this.made();
    if (!m) return;
    this.trying.set(true); this.tried.set(''); this.err.set('');
    fetch('/api/siri', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${m.key}` }, body: JSON.stringify({ text: this.tryText.trim() }) })
      .then(async (r) => { const b = await r.json().catch(() => ({})) as { say?: string }; this.tried.set(b.say ?? `HomeHub answered ${r.status}.`); })
      .catch(() => this.err.set('Couldn’t reach HomeHub.'))
      .finally(() => this.trying.set(false));
  }

  copy(text: string, done: string): void {
    navigator.clipboard?.writeText(text).then(() => this.msg.set(done), () => this.err.set('Couldn’t copy. Select it and copy it by hand.'));
  }
}
