import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { SecretInputDirective } from '../../shared/secret-input/secret-input.directive';
import { NicknameChipsComponent } from '../../shared/nickname-chips/nickname-chips.component';
import { PersonalScenesComponent, type PersonalScene } from './personal-scenes.component';
import { UiLangChoiceComponent } from './ui-lang-choice.component';

export interface UserRow {
  id:   number;
  name: string;
  role: 'admin' | 'member';
  /** Refused anywhere but on the home network. */
  home_only?: boolean;
  last_seen_at?: string | null;
  last_seen_where?: 'home' | 'tailscale' | 'internet' | 'local' | null;
  /** What the family calls them (卓羲, Grandma), for the intercom. */
  nicknames?: string[];
  /** Their own versions of house scenes, used through their Siri or Chat. */
  personal_scenes?: PersonalScene[];
  /** The language of their Shopping page and Shop mode. */
  ui_lang?: 'en' | 'yue' | 'zh' | 'vi';
}

const SEEN_WHERE: Record<string, string> = {
  home: 'on home Wi-Fi',
  tailscale: 'through Tailscale',
  internet: 'from the internet',
  local: 'at home',
};

/** A soft colour per person, the same each time, for the letter beside their name. */
const HUES = [210, 280, 330, 20, 45, 150, 185, 250];
const hueOf = (name: string) => HUES[[...name].reduce((n, c) => n + c.codePointAt(0)!, 0) % HUES.length];

/**
 * Settings → People (admins): everyone who can sign in to HomeHub. Each is a row with their name; tapping one
 * opens what can be changed for that person alone (password, where they can use HomeHub, nicknames, their own
 * scenes, removing them), every part saying whose it is, so changing a password never leaves a box with no name.
 */
@Component({
  selector: 'app-people',
  standalone: true,
  imports: [FormsModule, NicknameChipsComponent, PersonalScenesComponent, SecretInputDirective, UiLangChoiceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .list { display: flex; flex-direction: column; gap: 0.5rem; }
    .person { border: 1px solid var(--border); border-radius: 14px; background: var(--surface); overflow: hidden; }
    .person.open { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
    .head { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-height: 64px; padding: 0.6rem 0.9rem; background: none; border: none;
      color: var(--text); text-align: left; cursor: pointer; }
    .head:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
    .avatar { flex: none; width: 2.5rem; height: 2.5rem; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 1.05rem; }
    .who { flex: 1; min-width: 0; }
    .name { font-weight: 650; font-size: 1rem; overflow-wrap: anywhere; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .tag { font-size: 0.7rem; font-weight: 650; padding: 0.1rem 0.5rem; border-radius: 999px; background: var(--bg); color: var(--text-muted); border: 1px solid var(--border); }
    .tag.admin { background: #1e3a5f; color: var(--accent); border-color: transparent; }
    .tag.you { background: color-mix(in srgb, #22c55e 18%, transparent); color: #4ade80; border-color: transparent; }
    .tag.home { color: #fbbf24; }
    .seen { font-size: 0.8rem; color: var(--text-muted); margin-top: 0.1rem; }
    .chev { flex: none; color: var(--text-muted); transition: transform 0.15s; }
    .open .chev { transform: rotate(90deg); }

    .body { border-top: 1px solid var(--border); padding: 0.2rem 0.9rem 0.9rem; }
    .part { padding: 0.85rem 0 0; }
    .part + .part { border-top: 1px solid color-mix(in srgb, var(--border) 55%, transparent); margin-top: 0.85rem; }
    .part h4 { margin: 0 0 0.2rem; font-size: 0.78rem; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted); font-weight: 650; }
    .part p { margin: 0; font-size: 0.85rem; line-height: 1.45; color: var(--text-muted); }
    .part p b { color: var(--text); }
    .line { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
    .btn { min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-weight: 600; font-size: 0.86rem; }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .btn.danger { color: #f87171; border-color: color-mix(in srgb, #f87171 45%, var(--border)); }
    .btn:disabled { opacity: 0.5; }
    .pw { margin-top: 0.6rem; display: flex; flex-direction: column; gap: 0.5rem; }
    .pw label { font-size: 0.85rem; font-weight: 600; }
    .row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .ok { color: #4ade80; font-size: 0.85rem; }
    .err { color: #f87171; font-size: 0.85rem; }
    .switch { display: flex; align-items: flex-start; gap: 0.6rem; cursor: pointer; margin-top: 0.35rem; }
    .switch input { margin-top: 0.2rem; width: 1.1rem; height: 1.1rem; flex: none; }
    .switch b { display: block; font-size: 0.92rem; }
    .switch span { font-size: 0.82rem; color: var(--text-muted); line-height: 1.45; }

    .add { margin-top: 0.75rem; }
    .add-btn { width: 100%; min-height: 48px; border: 1px dashed var(--border); border-radius: 14px; background: none; color: var(--accent); font-weight: 600; }
    .add-form { border: 1px solid var(--border); border-radius: 14px; padding: 0.9rem; display: flex; flex-direction: column; gap: 0.55rem; }
    .add-form h4 { margin: 0; font-size: 1rem; }
    .add-form p { margin: 0; font-size: 0.82rem; color: var(--text-muted); line-height: 1.45; }
    .add-form label { font-size: 0.85rem; font-weight: 600; display: flex; flex-direction: column; gap: 0.3rem; }
  `],
  template: `
    <div class="list">
      @for (u of users(); track u.id) {
        @let open = openId() === u.id;
        @let me = u.name === currentUser();
        <div class="person" [class.open]="open">
          <button type="button" class="head" (click)="toggle(u.id)" [attr.aria-expanded]="open" [attr.aria-controls]="'person-' + u.id">
            <span class="avatar" aria-hidden="true" [style.background]="'hsl(' + hue(u.name) + ' 55% 30%)'" [style.color]="'hsl(' + hue(u.name) + ' 90% 85%)'">{{ initial(u.name) }}</span>
            <span class="who">
              <span class="name">{{ u.name }}
                @if (me) { <span class="tag you">You</span> }
                <span class="tag" [class.admin]="u.role === 'admin'">{{ u.role === 'admin' ? 'Admin' : 'Member' }}</span>
                @if (u.home_only) { <span class="tag home">Home Wi-Fi only</span> }
              </span>
              <span class="seen">{{ seenText(u) }}</span>
            </span>
            <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>

          @if (open) {
            <div class="body" [id]="'person-' + u.id">
              <section class="part" [attr.aria-label]="'Password for ' + u.name">
                <h4>Password</h4>
                @if (pwFor() === u.id) {
                  <div class="pw">
                    @if (me) {
                      <!-- Your own: a real password box, so the browser offers to update your saved HomeHub password. -->
                      <input type="text" autocomplete="username" [value]="u.name" readonly hidden aria-hidden="true" />
                      <label [for]="'pw-' + u.id">Your new password</label>
                      <input [id]="'pw-' + u.id" type="password" autocomplete="new-password" spellcheck="false" autocapitalize="off" [(ngModel)]="password" (keydown.enter)="savePassword(u)" />
                    } @else {
                      <!-- Someone else's: not a password box, so it never replaces your saved password. -->
                      <label [for]="'pw-' + u.id">New password for {{ u.name }}</label>
                      <input [id]="'pw-' + u.id" type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore
                             [(ngModel)]="password" (keydown.enter)="savePassword(u)" />
                    }
                    <div class="row">
                      <button type="button" class="btn primary" [disabled]="!password.trim() || busy()" (click)="savePassword(u)">Save {{ me ? 'my' : u.name + '’s' }} password</button>
                      <button type="button" class="btn" (click)="pwFor.set(null)">Cancel</button>
                    </div>
                    @if (pwMsg(); as m) { <span [class.err]="m.err" [class.ok]="!m.err" role="status">{{ m.text }}</span> }
                  </div>
                } @else {
                  <div class="line">
                    <p>{{ me ? 'You sign in' : 'Signs in' }} as <b>{{ u.name }}</b>.</p>
                    <button type="button" class="btn" (click)="startPassword(u)">Change {{ me ? 'my' : 'their' }} password</button>
                  </div>
                  @if (pwMsg(); as m) { @if (!m.err && pwDoneFor() === u.id) { <span class="ok" role="status">{{ m.text }}</span> } }
                }
              </section>

              @if (u.role !== 'admin') {
                <section class="part">
                  <h4>Where {{ u.name }} can use HomeHub</h4>
                  <label class="switch">
                    <input type="checkbox" [checked]="!!u.home_only" [disabled]="saving() === u.id" (change)="setHomeOnly(u, $any($event.target))" />
                    <span><b>Home Wi-Fi only</b>Off: anywhere, including through Tailscale. On: only at home{{ homeUrl() ? ', at ' + homeUrl() : '' }}, for signing in, the app and Siri.</span>
                  </label>
                </section>
              }

              <section class="part">
                <h4>Nicknames, for Chat and voice</h4>
                <p>What the family calls {{ me ? 'you' : u.name }}, such as 卓羲 or Grandma: “tell Grandma dinner is ready” pages {{ me ? 'you' : 'them' }} on the speakers and phone.</p>
                <app-nickname-chips [heading]="false" [nicknames]="u.nicknames ?? []" (nicknamesChange)="saveNicknames(u, $event)" />
                @if (nickMsg()?.id === u.id) { <p class="err" role="alert">{{ nickMsg()!.text }}</p> }
              </section>

              <section class="part">
                <h4>{{ me ? 'Your' : u.name + '’s' }} Shopping page in</h4>
                <p>The list, Shop mode and Done shopping. The rest of HomeHub stays in English for now.</p>
                <app-ui-lang-choice [userId]="u.id" [value]="u.ui_lang ?? 'en'" [label]="(me ? 'Your' : u.name + '’s') + ' Shopping page in'" (changed)="update(u.id, { ui_lang: $event })" />
              </section>

              @if (sceneNames().length > 1) {
                <section class="part">
                  <h4>{{ me ? 'Your' : u.name + '’s' }} own scenes</h4>
                  <p>When {{ me ? 'you ask' : u.name + ' asks' }} for a house scene through {{ me ? 'your' : 'their' }} Siri or Chat, run {{ me ? 'your' : 'their' }} own version instead.</p>
                  <app-personal-scenes [userId]="u.id" [name]="u.name" [scenes]="sceneNames()" [value]="u.personal_scenes" (saved)="setScenes(u.id, $event)" />
                </section>
              }

              @if (!me) {
                <section class="part">
                  <div class="line">
                    <p>Remove {{ u.name }} from HomeHub. They can’t sign in any more.</p>
                    <button type="button" class="btn danger" (click)="remove(u)">Remove {{ u.name }}</button>
                  </div>
                </section>
              }
            </div>
          }
        </div>
      }
    </div>

    <div class="add">
      @if (adding()) {
        <div class="add-form">
          <h4>Add a person</h4>
          <p>Or use the invite code above: they scan it and choose their own name and password.</p>
          <label>Name they sign in with
            <input type="text" [(ngModel)]="newName" autocomplete="off" autocapitalize="off" spellcheck="false" />
          </label>
          <label>Their password
            <input type="text" class="secret" [(ngModel)]="newPassword" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore />
          </label>
          <div class="row">
            <button type="button" class="btn primary" [disabled]="!newName.trim() || !newPassword.trim() || busy()" (click)="addPerson()">Add {{ newName.trim() || 'person' }}</button>
            <button type="button" class="btn" (click)="adding.set(false)">Cancel</button>
          </div>
          @if (addMsg()) { <span class="err" role="alert">{{ addMsg() }}</span> }
        </div>
      } @else {
        <button type="button" class="add-btn" (click)="adding.set(true); addMsg.set('')">+ Add a person</button>
      }
    </div>
  `,
})
export class PeopleComponent {
  private readonly http = inject(HttpClient);

  readonly users = input.required<UserRow[]>();
  /** The signed-in admin's name: their own row says "You". */
  readonly currentUser = input('');
  readonly sceneNames = input<{ id: number; name: string }[]>([]);
  readonly usersChange = output<UserRow[]>();

  readonly openId = signal<number | null>(null);
  readonly pwFor = signal<number | null>(null);
  readonly pwDoneFor = signal<number | null>(null);
  readonly pwMsg = signal<{ text: string; err: boolean } | null>(null);
  readonly busy = signal(false);
  readonly saving = signal<number | null>(null);
  readonly nickMsg = signal<{ id: number; text: string } | null>(null);
  readonly adding = signal(false);
  readonly addMsg = signal('');
  password = '';
  newName = '';
  newPassword = '';

  hue(name: string): number { return hueOf(name); }
  initial(name: string): string { return ([...name.trim()][0] ?? '?').toUpperCase(); }

  toggle(id: number): void {
    this.openId.set(this.openId() === id ? null : id);
    this.pwFor.set(null);
    this.pwMsg.set(null);
  }

  update(id: number, change: Partial<UserRow>): void {
    this.usersChange.emit(this.users().map((x) => (x.id === id ? { ...x, ...change } : x)));
  }

  /** "Used 5 min ago · on home Wi-Fi", or that it hasn't been noted. */
  seenText(u: UserRow): string {
    if (!u.last_seen_at) return 'Not used since HomeHub started noting it';
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(u.last_seen_at)) / 60_000));
    const when = mins < 2 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago`
      : new Date(u.last_seen_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const where = u.last_seen_where ? SEEN_WHERE[u.last_seen_where] ?? '' : '';
    return `Used ${when}${where ? ` · ${where}` : ''}`;
  }

  /** HomeHub's home address as this page knows it, when it's open on one (http://192.168…:4200). */
  homeUrl(): string {
    const h = location.hostname;
    return /^(192\.168|10)\./.test(h) ? location.origin : '';
  }

  startPassword(u: UserRow): void {
    this.password = '';
    this.pwMsg.set(null);
    this.pwFor.set(u.id);
  }

  savePassword(u: UserRow): void {
    if (!this.password.trim() || this.busy()) return;
    this.busy.set(true);
    this.http.patch(`/api/users/${u.id}/password`, { newPassword: this.password }).subscribe({
      next: () => {
        this.busy.set(false);
        const me = u.name === this.currentUser();
        this.pwMsg.set({ err: false, text: me ? 'Your password is changed.' : `${u.name}’s password is changed. Tell them the new one: they use it next time they sign in.` });
        this.pwDoneFor.set(u.id);
        this.pwFor.set(null);
        this.password = '';
      },
      error: (e) => { this.busy.set(false); this.pwMsg.set({ err: true, text: e?.error?.error ?? 'Couldn’t change it. Try again.' }); },
    });
  }

  setHomeOnly(u: UserRow, box: HTMLInputElement): void {
    const on = box.checked;
    this.saving.set(u.id);
    this.http.patch(`/api/users/${u.id}/home-only`, { homeOnly: on }).subscribe({
      next: () => { this.saving.set(null); this.update(u.id, { home_only: on }); },
      error: (e) => {
        this.saving.set(null);
        box.checked = !on;   // as it was
        alert(e?.error?.error ?? 'Couldn’t change it.');
      },
    });
  }

  saveNicknames(u: UserRow, nicknames: string[]): void {
    const was = u.nicknames ?? [];
    this.nickMsg.set(null);
    this.update(u.id, { nicknames });
    this.http.put<{ nicknames: string[] }>(`/api/users/${u.id}/nicknames`, { nicknames }).subscribe({
      next: (r) => this.update(u.id, { nicknames: r.nicknames }),
      error: (e) => {
        this.update(u.id, { nicknames: was });
        this.nickMsg.set({ id: u.id, text: e?.error?.error ?? 'Couldn’t save the nicknames. Try again.' });
      },
    });
  }

  setScenes(id: number, personal_scenes: PersonalScene[]): void { this.update(id, { personal_scenes }); }

  remove(u: UserRow): void {
    if (!confirm(`Remove ${u.name}? They can’t sign in to HomeHub any more.`)) return;
    this.http.delete(`/api/users/${u.id}`).subscribe({
      next: () => { this.openId.set(null); this.usersChange.emit(this.users().filter((x) => x.id !== u.id)); },
      error: (e) => alert(e?.error?.error ?? 'Couldn’t remove them.'),
    });
  }

  addPerson(): void {
    this.busy.set(true);
    this.addMsg.set('');
    this.http.post<UserRow>('/api/users', { name: this.newName.trim(), password: this.newPassword, role: 'member' }).subscribe({
      next: (u) => {
        this.busy.set(false);
        this.usersChange.emit([...this.users(), u]);
        this.newName = this.newPassword = '';
        this.adding.set(false);
        this.openId.set(u.id);
      },
      error: (e) => { this.busy.set(false); this.addMsg.set(e?.error?.error ?? 'Couldn’t add them. Try again.'); },
    });
  }
}
