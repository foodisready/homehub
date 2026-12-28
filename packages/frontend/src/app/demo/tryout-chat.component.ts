import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, OnInit, computed, output, signal, viewChild } from '@angular/core';
import { guessAisle } from '../features/shopping/aisle-words';
import type { Category } from '../features/shopping/shopping-logic';
import { addUiWords, listJoin, t } from '../shared/ui-lang';
import { CHAT_WORDS } from '../ui-words/chat';
import { loadState } from './demo-store';
import { answer, hello, suggestFor, type Reply } from './chat-answer';
import type { ChatButton } from './chat-help';

interface Said extends Reply { id: number; you: boolean }
const MOST = 60;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * HomeHub Shopping's 💬 Ask (2026-12-27): a chat answered on the phone, with rules, from the trips kept here
 * (chat-answer.ts) and short "how do I…?" answers (chat-help.ts). Nothing is sent and nothing is kept: it starts
 * afresh each time it opens. Loaded the first time it opens (tryout.component.ts @defer), with its words.
 */
@Component({
  selector: 'app-tryout-chat',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--kb.px]': 'kb()', '[style.--vvh.px]': 'vvh()' },
  styles: [`
    .scrim { position: fixed; inset: 0; z-index: 65; background: rgba(0, 0, 0, 0.55); }
    .sheet { position: fixed; left: 0; right: 0; bottom: var(--kb, 0px); z-index: 66; max-width: 720px; margin: 0 auto;
      height: min(92dvh, calc(var(--vvh, 100dvh) - 0.5rem)); display: flex; flex-direction: column;
      background: var(--surface); border: 1px solid var(--border); border-bottom: none; border-radius: 18px 18px 0 0; box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.45); }
    header { display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.9rem 0.6rem 0.7rem 1.1rem; border-bottom: 1px solid var(--border); }
    header div { flex: 1; min-width: 0; }
    h2 { margin: 0; font-size: 1.08rem; }
    header p { margin: 0.15rem 0 0; font-size: 0.8rem; color: var(--text-muted); line-height: 1.4; }
    .x { flex: none; width: 2.75rem; height: 2.75rem; padding: 0; border-radius: 50%; background: none; border: none; color: var(--text-muted); font-size: 1.25rem; }
    .log { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 1rem 1rem 0.5rem; display: flex; flex-direction: column; gap: 0.7rem; }
    .msg { max-width: 88%; line-height: 1.5; font-size: 0.97rem; overflow-wrap: anywhere; }
    .msg p { margin: 0; padding: 0.6rem 0.85rem; white-space: pre-line; }
    .hub p { background: var(--bg); border: 1px solid var(--border); border-radius: 16px 16px 16px 5px; }
    .you { align-self: flex-end; }
    .you p { background: var(--accent); color: #fff; border-radius: 16px 16px 5px 16px; }
    .acts, .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.45rem; }
    .acts button { min-height: 2.5rem; padding: 0 0.95rem; border-radius: 999px; background: none; border: 1px solid var(--accent); color: var(--accent); font-size: 0.88rem; font-weight: 600; }
    .chips button { min-height: 2.5rem; padding: 0.35rem 0.85rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: var(--text); font-size: 0.88rem; text-align: left; line-height: 1.3; }
    .chips button:hover, .acts button:hover { border-color: var(--accent); }
    .suggest { list-style: none; margin: 0; padding: 0.5rem 0.8rem 0; display: grid; gap: 0.3rem; border-top: 1px solid var(--border); }
    .suggest button { width: 100%; min-height: 2.6rem; padding: 0.4rem 0.85rem; border-radius: 12px; background: var(--bg); border: 1px solid var(--border); color: var(--text);
      font-size: 0.92rem; text-align: left; line-height: 1.3; display: flex; align-items: center; gap: 0.5rem; }
    .suggest button::before { content: '↗'; color: var(--text-muted); font-size: 0.85rem; flex: none; }
    .suggest button[aria-selected="true"], .suggest button:hover { border-color: var(--accent); }
    .suggest + form { border-top: none; }
    form { display: flex; gap: 0.5rem; align-items: center; padding: 0.6rem 0.8rem calc(0.7rem + env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--border); }
    input { flex: 1; min-width: 0; min-height: 2.9rem; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 1rem; }
    .send { flex: none; width: 2.9rem; height: 2.9rem; padding: 0; border-radius: 50%; display: grid; place-items: center; }
    .send svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  `],
  template: `
    <div class="scrim" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="ask-h">
      <header>
        <div>
          <h2 id="ask-h">💬 {{ t('Ask') }}</h2>
          <p>{{ t('Answered on this phone, from your trips. Nothing is sent.') }}</p>
        </div>
        <button type="button" class="x" (click)="closed.emit()" [attr.aria-label]="t('Close')">✕</button>
      </header>
      <div class="log" #log role="log" aria-live="polite">
        @for (m of said(); track m.id) {
          <div class="msg" [class.you]="m.you" [class.hub]="!m.you">
            <p>{{ m.text }}</p>
            @if (m.actions?.length) {
              <div class="acts">
                @for (a of m.actions; track a.do) { <button type="button" (click)="press(m, a)">{{ a.label }}</button> }
              </div>
            }
            @if (m.chips?.length && m.id === lastId()) {
              <div class="chips">
                @for (c of m.chips; track c) { <button type="button" (click)="ask(c)">{{ c }}</button> }
              </div>
            }
          </div>
        }
        @if (busy()) { <div class="msg hub" aria-hidden="true"><p>…</p></div> }
      </div>
      @if (suggestions().length) {
        <ul class="suggest" id="ask-suggest" role="listbox" [attr.aria-label]="t('Questions I can answer')">
          @for (q of suggestions(); track q; let i = $index) {
            <li role="presentation"><button type="button" role="option" [id]="'ask-s' + i" [attr.aria-selected]="i === pick()" (pointerdown)="$event.preventDefault()" (click)="ask(q)">{{ q }}</button></li>
          }
        </ul>
      }
      <form (submit)="$event.preventDefault(); ask(pick() >= 0 ? suggestions()[pick()] : box.value)">
        <input #box [placeholder]="t('Type a question…')" [attr.aria-label]="t('Your question')" maxlength="200" autocomplete="off" enterkeyhint="send"
          role="combobox" aria-autocomplete="list" [attr.aria-expanded]="suggestions().length > 0" aria-controls="ask-suggest" [attr.aria-activedescendant]="pick() >= 0 ? 'ask-s' + pick() : null"
          (input)="typed.set(box.value); pick.set(-1)" (keydown)="keys($event)" (focus)="onViewport()" (blur)="later()" />
        <button type="submit" class="btn-primary send" [disabled]="!typed().trim()" (pointerdown)="$event.preventDefault()" [attr.aria-label]="t('Ask')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
        </button>
      </form>
    </section>
  `,
})
export class TryoutChatComponent implements OnInit, OnDestroy {
  readonly closed = output<void>();
  readonly act = output<ChatButton>();
  readonly t = t;
  readonly said = signal<Said[]>([]);
  readonly lastId = signal(0);
  readonly typed = signal('');
  readonly busy = signal(false);
  /** Questions it can answer that begin like what's typed (chat-answer.ts suggestFor); ↑ ↓ to pick one, Enter to ask it. */
  // Three with the phone's keyboard up, so the conversation still shows above them.
  readonly suggestions = computed(() => (this.typed().trim() ? suggestFor(this.typed(), loadState()).slice(0, this.kb() > 0 ? 3 : 4) : []));
  readonly pick = signal(-1);
  keys(e: KeyboardEvent): void {
    const n = this.suggestions().length;
    if (!n || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    this.pick.set(e.key === 'ArrowDown' ? (this.pick() + 1) % n : (this.pick() <= 0 ? n - 1 : this.pick() - 1));
  }
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  private next = 1;
  private overflow = '';

  constructor() { addUiWords(CHAT_WORDS); }

  @HostListener('document:keydown.escape') escape(): void { this.closed.emit(); }

  ngOnInit(): void {
    this.push({ ...hello(loadState()), you: false });
    this.overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    visualViewport?.addEventListener('resize', this.onViewport);
    visualViewport?.addEventListener('scroll', this.onViewport);
    // On a computer, straight to typing; on a phone, the keyboard would hide the questions to tap.
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => this.box().nativeElement.focus());
  }

  ngOnDestroy(): void {
    document.body.style.overflow = this.overflow;
    visualViewport?.removeEventListener('resize', this.onViewport);
    visualViewport?.removeEventListener('scroll', this.onViewport);
  }

  async ask(text: string): Promise<void> {
    const q = text.trim();
    if (!q || this.busy()) return;
    this.push({ text: q, you: true });
    const box = this.box().nativeElement;
    box.value = ''; this.typed.set(''); this.pick.set(-1);
    this.busy.set(true);
    let reply: Reply;
    try { reply = await answer(q, loadState(), today(), guessAisle as (n: string) => Category | null); }
    catch { reply = { text: t('Something went wrong reading that. Try asking another way.') }; }
    this.busy.set(false);
    this.push({ ...reply, you: false });
  }

  /** A button under an answer: Add puts the things on the list here and says so; the rest go to the page. */
  press(m: Said, a: ChatButton): void {
    this.act.emit(a);
    if (a.do !== 'add') return;
    this.said.update((all) => all.map((x) => (x.id === m.id ? { ...x, actions: undefined } : x)));
    this.push({ text: t('Added to your list: {items}.', { items: listJoin(a.names ?? []) }), you: false });
  }

  private push(m: Omit<Said, 'id'>): void {
    const id = this.next++;
    this.said.update((all) => [...all, { ...m, id }].slice(-MOST));
    if (!m.you) this.lastId.set(id);
    setTimeout(() => { const el = this.log().nativeElement; el.scrollTop = el.scrollHeight; });
  }

  /**
   * How much of the screen the keyboard covers (iPhones leave fixed things under it), so the box being typed in
   * stays above it, as Shop mode's sheets do.
   */
  readonly kb = signal(0);
  readonly vvh = signal<number | null>(null);
  readonly onViewport = (): void => {
    const v = window.visualViewport;
    if (!v) return;
    const typing = document.activeElement === this.box()?.nativeElement && v.scale < 1.01;
    const kb = typing ? Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)) : 0;
    this.kb.set(kb);
    this.vvh.set(kb ? Math.round(v.height) : null);
  };
  later(): void { setTimeout(this.onViewport, 50); }
}
