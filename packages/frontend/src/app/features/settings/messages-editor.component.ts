import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

type Lang = 'en' | 'yue' | 'zh' | 'vi';

interface Message {
  id: string;
  params: string[];
  note?: string;
  moment?: string;
  safety?: boolean;
  text: Record<Lang, string>;
  own: Partial<Record<Lang, string>>;
}

/** Languages in HomeHub's order: English, then Cantonese, Mandarin and Vietnamese. */
const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' }, { id: 'yue', name: 'Cantonese' }, { id: 'zh', name: 'Mandarin' }, { id: 'vi', name: 'Vietnamese' },
];

/** The part of HomeHub a message belongs to, from the start of its id. */
const AREAS: [string, string[]][] = [
  ['Lights & plugs', ['power', 'onoff', 'state']],
  ['Garage doors & cameras', ['door', 'camera']],
  ['Scenes', ['scene']],
  ['Questions HomeHub asks', ['confirm']],
  ['Music', ['music']],
  ['Intercom', ['page']],
  ['Thermostats', ['thermo', 'indoor']],
  ['Robot vacuum', ['vacuum']],
  ['Doors, windows & batteries', ['openings', 'battery']],
  ['Family & safety', ['sos', 'reminder', 'checkin', 'home']],
  ['Time & weather', ['time', 'date', 'weather', 'wear']],
  ['Setting things up', ['setup', 'commands']],
  ['Help', ['help']],
  ['Voice speakers', ['voice']],
  ['Chat', ['chat']],
];
const areaOf = (id: string): string => {
  const start = id.split('.')[0];
  return AREAS.find(([, starts]) => starts.includes(start))?.[0] ?? 'Other';
};

const PAGE = 30;

/**
 * Settings → What HomeHub says: every message HomeHub says, in its four languages, and the household's own
 * wording for any of them (backend routes/messages.ts). Admin only. HomeHub checks each change: the same
 * values ({device}…) as its own, every brace closed. Safety messages stay as they are.
 */
@Component({
  selector: 'app-messages-editor',
  standalone: true,
  imports: [FormsModule],
  styles: [`
    .intro { font-size:0.82rem; color:var(--text-muted); margin:0 0 0.75rem; line-height:1.45; }
    .find { display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; margin-bottom:0.6rem; }
    .find input[type=search] { flex:1; min-width:12rem; font-size:0.88rem; padding:0.4rem 0.65rem; }
    .find label { display:flex; gap:0.35rem; align-items:center; font-size:0.8rem; color:var(--text-muted); margin:0; }
    .find label input { width:auto; min-width:0; margin:0; }
    .chips { display:flex; gap:0.35rem; flex-wrap:wrap; margin-bottom:0.7rem; }
    .chip { font-size:0.75rem; padding:0.2rem 0.6rem; border-radius:999px; border:1px solid var(--border); background:transparent; color:var(--text); cursor:pointer; }
    .chip.on { border-color:var(--accent, #4f8cff); color:var(--accent, #4f8cff); }
    .row { border-top:1px solid var(--border); }
    .head { display:flex; gap:0.5rem; align-items:baseline; width:100%; text-align:left; background:transparent; border:none; color:var(--text); padding:0.55rem 0; cursor:pointer; font-size:0.86rem; }
    .head .text { flex:1; min-width:0; overflow-wrap:anywhere; }
    .tag { font-size:0.65rem; padding:0.05rem 0.4rem; border-radius:999px; border:1px solid var(--border); color:var(--text-muted); flex:none; }
    .tag.mine { border-color:#22c55e; color:#4ade80; }
    .tag.lock { border-color:#f59e0b; color:#fbbf24; }
    .body { padding:0 0 0.8rem 0.9rem; }
    .meta { font-size:0.74rem; color:var(--text-muted); margin:0 0 0.5rem; overflow-wrap:anywhere; }
    .meta code { font-size:0.74rem; }
    .lang { margin:0.55rem 0 0.2rem; }
    .lang h4 { font-size:0.8rem; margin:0 0 0.2rem; }
    .lang .theirs { font-size:0.78rem; color:var(--text-muted); margin:0 0 0.25rem; overflow-wrap:anywhere; }
    .lang textarea { width:100%; font-size:0.86rem; padding:0.4rem 0.55rem; min-height:2.4rem; resize:vertical; box-sizing:border-box; }
    .preview { font-size:0.78rem; margin:0.2rem 0 0; overflow-wrap:anywhere; }
    .preview b { font-weight:600; color:var(--text-muted); }
    .bar { display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap; margin-top:0.3rem; }
    .btn-sm { padding:0.3rem 0.75rem; font-size:0.8rem; }
    .btn-ghost { background:transparent; border:1px solid var(--border); color:var(--text); }
    .problem { font-size:0.78rem; color:var(--red); margin:0.2rem 0 0; overflow-wrap:anywhere; }
    .ok { font-size:0.78rem; color:var(--green); margin:0; }
    .note { font-size:0.78rem; color:var(--text-muted); margin:0.2rem 0 0; }
    .more { margin-top:0.6rem; }
  `],
  template: `
    <p class="intro">
      Everything HomeHub says in Chat, on the voice speakers and with Siri, in each language. Change any of it to the
      way your family talks; Reset brings HomeHub's own words back. Words in braces, such as {{ '{' }}device{{ '}' }},
      are filled in when it's said. Messages about safety (garage doors, cameras, the alarm, calls for help) can't be changed.
    </p>
    @if (loadError()) { <p class="problem">{{ loadError() }}</p> }
    <div class="find">
      <input type="search" placeholder="Find a message, in any language" [ngModel]="query()" (ngModelChange)="query.set($event); shown.set(PAGE)" aria-label="Find a message" />
      <label><input type="checkbox" [ngModel]="onlyMine()" (ngModelChange)="onlyMine.set($event); shown.set(PAGE)" /> Changed only ({{ changedCount() }})</label>
    </div>
    <div class="chips" role="group" aria-label="Part of HomeHub">
      <button type="button" class="chip" [class.on]="!area()" (click)="area.set(''); shown.set(PAGE)">All</button>
      @for (a of areas(); track a) {
        <button type="button" class="chip" [class.on]="area() === a" (click)="area.set(area() === a ? '' : a); shown.set(PAGE)">{{ a }}</button>
      }
    </div>
    @for (m of visible(); track m.id) {
      <div class="row">
        <button type="button" class="head" (click)="toggle(m.id)" [attr.aria-expanded]="open() === m.id">
          <span class="text">{{ m.own.en ?? m.text.en }}</span>
          @if (mineIn(m)) { <span class="tag mine">Changed</span> }
          @if (m.safety) { <span class="tag lock">Safety</span> }
        </button>
        @if (open() === m.id) {
          <div class="body">
            <p class="meta">
              {{ areaOf(m.id) }}@if (m.note) { · {{ m.note }} }
              @if (m.params.length) { · Fills in: @for (p of m.params; track p) { <code>{{ '{' + p + '}' }}</code>&nbsp;} }
            </p>
            @for (l of LANGS; track l.id) {
              <div class="lang">
                <h4>{{ l.name }}</h4>
                @if (m.safety) {
                  <p class="theirs">{{ m.text[l.id] }}</p>
                } @else if (l.id === 'en' && m.moment) {
                  <p class="theirs">{{ m.text.en }}</p>
                  <p class="note">The English is chosen under Voice replies, with Plain, Friendly and Funny choices.</p>
                } @else {
                  <p class="theirs">HomeHub's: {{ m.text[l.id] }}</p>
                  <textarea [ngModel]="draft(m, l.id)" (ngModelChange)="edit(m, l.id, $event)" [attr.aria-label]="l.name + ' wording'" rows="2"></textarea>
                  @if (preview()[key(m, l.id)]; as p) { <p class="preview"><b>Sounds like:</b> {{ p }}</p> }
                  @if (problem()[key(m, l.id)]; as e) { <p class="problem">{{ e }}</p> }
                  <div class="bar">
                    <button type="button" class="btn-sm" [disabled]="busy() || !changed(m, l.id)" (click)="save(m, l.id)">Save</button>
                    @if (m.own[l.id] !== undefined) {
                      <button type="button" class="btn-sm btn-ghost" [disabled]="busy()" (click)="reset(m, l.id)">Reset to HomeHub's</button>
                    }
                    @if (saved() === key(m, l.id)) { <p class="ok">Saved. It's said this way from now on.</p> }
                  </div>
                }
              </div>
            }
          </div>
        }
      </div>
    }
    @if (!visible().length && loaded()) { <p class="note">No message matches.</p> }
    @if (matching().length > visible().length) {
      <button type="button" class="btn-sm btn-ghost more" (click)="shown.set(shown() + PAGE)">Show more ({{ matching().length - visible().length }} left)</button>
    }
  `,
})
export class MessagesEditorComponent implements OnInit {
  private http = inject(HttpClient);
  readonly LANGS = LANGS;
  readonly PAGE = PAGE;
  readonly areaOf = areaOf;

  readonly messages = signal<Message[]>([]);
  readonly loaded = signal(false);
  readonly loadError = signal('');
  readonly query = signal('');
  readonly area = signal('');
  readonly onlyMine = signal(false);
  readonly shown = signal(PAGE);
  readonly open = signal<string | null>(null);
  readonly busy = signal(false);
  readonly saved = signal('');
  readonly drafts = signal<Record<string, string>>({});
  readonly preview = signal<Record<string, string>>({});
  readonly problem = signal<Record<string, string>>({});
  private previewTimers: Record<string, ReturnType<typeof setTimeout>> = {};

  readonly areas = computed(() => [...new Set(this.messages().map((m) => areaOf(m.id)))]);
  readonly changedCount = computed(() => this.messages().filter((m) => this.mineIn(m)).length);
  readonly matching = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.messages().filter((m) =>
      (!this.area() || areaOf(m.id) === this.area())
      && (!this.onlyMine() || this.mineIn(m))
      && (!q || m.id.includes(q) || LANGS.some((l) => (m.own[l.id] ?? m.text[l.id]).toLowerCase().includes(q))));
  });
  readonly visible = computed(() => this.matching().slice(0, this.shown()));

  ngOnInit(): void {
    this.http.get<{ messages: Message[] }>('/api/messages').subscribe({
      next: (r) => { this.messages.set(r.messages); this.loaded.set(true); },
      error: (e: HttpErrorResponse) => this.loadError.set(e.error?.error ?? 'Couldn’t load the messages. Try again.'),
    });
  }

  mineIn(m: Message): boolean { return Object.keys(m.own).length > 0; }
  key(m: Message, l: Lang): string { return `${m.id}|${l}`; }
  toggle(id: string): void { this.open.set(this.open() === id ? null : id); this.saved.set(''); }

  draft(m: Message, l: Lang): string { return this.drafts()[this.key(m, l)] ?? m.own[l] ?? m.text[l]; }
  changed(m: Message, l: Lang): boolean {
    const d = this.drafts()[this.key(m, l)];
    return d !== undefined && d.trim() !== (m.own[l] ?? m.text[l]);
  }

  edit(m: Message, l: Lang, text: string): void {
    const k = this.key(m, l);
    this.drafts.update((d) => ({ ...d, [k]: text }));
    this.saved.set('');
    clearTimeout(this.previewTimers[k]);
    this.previewTimers[k] = setTimeout(() => this.showPreview(m, l, text), 300);
  }

  private showPreview(m: Message, l: Lang, text: string): void {
    const k = this.key(m, l);
    this.http.post<{ preview: string }>('/api/messages/preview', { id: m.id, lang: l, text }).subscribe({
      next: (r) => { this.preview.update((p) => ({ ...p, [k]: r.preview })); this.problem.update((p) => ({ ...p, [k]: '' })); },
      error: (e: HttpErrorResponse) => { this.preview.update((p) => ({ ...p, [k]: '' })); this.problem.update((p) => ({ ...p, [k]: e.error?.error ?? 'That doesn’t fill in.' })); },
    });
  }

  save(m: Message, l: Lang): void { this.put(m, l, this.drafts()[this.key(m, l)] ?? ''); }
  reset(m: Message, l: Lang): void { this.put(m, l, null); }

  private put(m: Message, l: Lang, text: string | null): void {
    const k = this.key(m, l);
    this.busy.set(true);
    this.http.put<Message>(`/api/messages/${encodeURIComponent(m.id)}`, { lang: l, text }).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.messages.update((all) => all.map((x) => (x.id === m.id ? updated : x)));
        this.drafts.update((d) => { const n = { ...d }; delete n[k]; return n; });
        this.problem.update((p) => ({ ...p, [k]: '' }));
        this.preview.update((p) => ({ ...p, [k]: '' }));
        this.saved.set(k);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.problem.update((p) => ({ ...p, [k]: e.error?.error ?? 'Couldn’t save it. Try again.' })); },
    });
  }
}
