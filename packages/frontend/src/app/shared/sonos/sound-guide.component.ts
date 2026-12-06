import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, inject, signal, viewChild } from '@angular/core';
import { pickVoice, SPEAK_NAME, type SpeakLang } from './lyrics-speak';

type Kind = 'jyutping' | 'pinyin';

/** A tone: its number or mark, its pitch on the 1 (low) to 5 (high) scale, and a character to hear it in. */
interface Tone { n: string; name: string; pitch: number[]; ch: string; sound: string; gloss: string }

const JYUTPING: Tone[] = [
  { n: '1', name: 'high, level', pitch: [5, 5], ch: '詩', sound: 'si1', gloss: 'poem' },
  { n: '2', name: 'rising, from mid to high', pitch: [2, 5], ch: '史', sound: 'si2', gloss: 'history' },
  { n: '3', name: 'middle, level', pitch: [3, 3], ch: '試', sound: 'si3', gloss: 'try' },
  { n: '4', name: 'low, falling', pitch: [2, 1], ch: '時', sound: 'si4', gloss: 'time' },
  { n: '5', name: 'rising, from low to mid', pitch: [1, 3], ch: '市', sound: 'si5', gloss: 'market' },
  { n: '6', name: 'low, level', pitch: [2, 2], ch: '事', sound: 'si6', gloss: 'matter' },
];
const PINYIN: Tone[] = [
  { n: 'ā', name: '1st: high, level', pitch: [5, 5], ch: '妈', sound: 'mā', gloss: 'mum' },
  { n: 'á', name: '2nd: rising', pitch: [3, 5], ch: '麻', sound: 'má', gloss: 'hemp' },
  { n: 'ǎ', name: '3rd: low, dipping', pitch: [2, 1, 4], ch: '马', sound: 'mǎ', gloss: 'horse' },
  { n: 'à', name: '4th: falling, high to low', pitch: [5, 1], ch: '骂', sound: 'mà', gloss: 'scold' },
  { n: 'a', name: 'no mark: light and short', pitch: [3], ch: '吗', sound: 'ma', gloss: '(a question)' },
];

/** Spellings that surprise an English reader. */
const LETTERS: Record<Kind, [string, string][]> = {
  jyutping: [['j', 'like y in "yes": 一 jat1'], ['z, c', 'like "dz" and "ts": 子 zi2, 次 ci3'], ['aa / a', 'long and short a: 三 saam1, 心 sam1'],
    ['oe, eo', 'like "ur" with round lips: 靴 hoe1, 出 ceot1'], ['yu', 'like French u: 魚 jyu4'], ['ng', 'as in "sing", even at the start: 我 ngo5']],
  pinyin: [['x, q, j', 'like "sh", "ch", "j" with the tongue flat: 小 xiǎo, 去 qù'], ['zh, ch, sh', 'the same with the tongue curled back: 中 zhōng'],
    ['z, c', 'like "dz" and "ts": 在 zài, 菜 cài'], ['ü', 'like French u: 女 nǚ'], ['r', 'between "r" and the s in "measure": 人 rén']],
};

/**
 * What the sounds over Chinese lyrics mean: Cantonese's six tones (Jyutping's numbers) or Mandarin's four
 * (pinyin's marks), each drawn as its pitch and said by the phone's own voice when tapped. Slides up like the
 * line card; opened with `open(kind)`.
 */
@Component({
  selector: 'app-sound-guide',
  standalone: true,
  styles: [`
    .root { position: fixed; inset: 0; z-index: 1100; visibility: hidden; pointer-events: none; --lit: #1ed760; }
    .root.shown { visibility: visible; }
    .root.open { pointer-events: auto; }
    .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.42); opacity: 0; transition: opacity 0.32s ease; }
    .open .scrim { opacity: 1; }
    .sheet { position: absolute; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 40rem; max-height: min(86vh, 44rem); overflow-y: auto; overscroll-behavior: contain;
      background: var(--surface); color: var(--text); border: 1px solid var(--border); border-bottom: none; border-radius: 22px 22px 0 0;
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.28); padding: 0.5rem 1.15rem calc(1rem + env(safe-area-inset-bottom));
      transform: translateY(105%); transition: transform 0.46s cubic-bezier(0.22, 1, 0.36, 1); outline: none; }
    .open .sheet { transform: none; }
    .top { display: flex; align-items: center; gap: 0.5rem; }
    h2 { flex: 1; margin: 0.4rem 0; font-size: 1.1rem; }
    .x { border: none; background: transparent; color: var(--text-muted); font-size: 1.4rem; cursor: pointer; padding: 0.2rem 0.4rem; }
    .lead { margin: 0 0 0.7rem; font-size: 0.86rem; line-height: 1.45; color: var(--text-muted); }
    .tones { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.35rem; }
    .tones button { all: unset; box-sizing: border-box; width: 100%; display: grid; grid-template-columns: 2rem 2.4rem 1fr auto; align-items: center; gap: 0.7rem;
      padding: 0.45rem 0.7rem; border-radius: 12px; background: color-mix(in srgb, var(--text) 5%, transparent); cursor: pointer; }
    .tones button.on { background: color-mix(in srgb, var(--lit) 16%, transparent); }
    .n { font-size: 1.2rem; font-weight: 700; text-align: center; color: var(--lit); }
    svg { width: 2.4rem; height: 1.6rem; overflow: visible; }
    svg .g { stroke: color-mix(in srgb, var(--text-muted) 35%, transparent); stroke-width: 1; }
    svg .p { fill: none; stroke: var(--lit); stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
    .name { font-size: 0.85rem; color: var(--text-muted); }
    .ex { text-align: right; white-space: nowrap; }
    .ex b { font-size: 1.25rem; margin-right: 0.35rem; }
    .ex small { color: var(--text-muted); font-size: 0.75rem; }
    .all { display: block; margin: 0.7rem auto 0; border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 999px; padding: 0.35rem 1rem; cursor: pointer; }
    h3 { font-size: 0.9rem; margin: 1rem 0 0.3rem; }
    p.t { margin: 0 0 0.4rem; font-size: 0.84rem; line-height: 1.45; color: var(--text-muted); }
    dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 0.8rem; font-size: 0.84rem; }
    dt { font-weight: 700; color: var(--lit); }
    dd { margin: 0; color: var(--text-muted); }
    .note { margin: 0.6rem 0 0; text-align: center; font-size: 0.78rem; color: var(--text-muted); }
    @media (prefers-reduced-motion: reduce) { .sheet, .scrim { transition-duration: 0.01s; } }
  `],
  template: `
    <div class="root" #root [class.shown]="kind() !== null" [class.open]="isOpen()">
      <div class="scrim" (click)="close()"></div>
      <section class="sheet" #sheet role="dialog" aria-modal="true" [attr.aria-label]="title()" tabindex="-1" (keydown.escape)="close()">
        @if (kind(); as k) {
          <div class="top"><h2>{{ title() }}</h2><button type="button" class="x" (click)="close()" aria-label="Close">×</button></div>
          @if (k === 'jyutping') {
            <p class="lead">Cantonese has six tones: the same syllable means different things depending on how the voice moves. Jyutping writes the tone as a number after each syllable, so <b>si1</b> and <b>si4</b> are different words. Tap one to hear it.</p>
          } @else {
            <p class="lead">Mandarin has four tones, plus a light one: the same syllable means different things depending on how the voice moves. Pinyin marks the tone over the vowel, so <b>mā</b> and <b>mǎ</b> are different words. Tap one to hear it.</p>
          }
          <ul class="tones">
            @for (t of tones(); track t.n; let i = $index) {
              <li><button type="button" [class.on]="speaking() === i" (click)="sayOne(i)" [attr.aria-label]="'Tone ' + t.n + ', ' + t.name + ': ' + t.sound">
                <span class="n">{{ t.n }}</span>
                <svg viewBox="0 0 32 22" aria-hidden="true">
                  <line class="g" x1="0" y1="2" x2="32" y2="2" /><line class="g" x1="0" y1="20" x2="32" y2="20" />
                  <polyline class="p" [attr.points]="line(t.pitch)" />
                </svg>
                <span class="name">{{ t.name }}</span>
                <span class="ex" [attr.lang]="k === 'jyutping' ? 'zh-Hant-HK' : 'zh-Hans'"><b>{{ t.ch }}</b>{{ t.sound }} <small>{{ t.gloss }}</small></span>
              </button></li>
            }
          </ul>
          <button type="button" class="all" (click)="sayAll()">{{ speaking() === 'all' ? '◼ Stop' : '🔊 Hear them in a row' }}</button>
          @if (note()) { <p class="note">{{ note() }}</p> }
          @if (k === 'jyutping') {
            <h3>Short tones</h3>
            <p class="t">A syllable ending in <b>p</b>, <b>t</b> or <b>k</b> is cut short, as if stopped mid-breath: 一 jat1, 八 baat3, 六 luk6. It's still one of the six tones (only 1, 3 or 6), so there's nothing more to learn.</p>
          }
          <h3>Letters that look English but aren't</h3>
          <dl>@for (l of letters(); track l[0]) { <dt>{{ l[0] }}</dt><dd>{{ l[1] }}</dd> }</dl>
          <p class="note">The phone's own voice says these; nothing plays in the house.</p>
        }
      </section>
    </div>
  `,
})
export class SoundGuideComponent implements AfterViewInit, OnDestroy {
  private zone = inject(NgZone);
  readonly kind = signal<Kind | null>(null);
  readonly isOpen = signal(false);
  /** The tone being said (its row), 'all', or null. */
  readonly speaking = signal<number | 'all' | null>(null);
  readonly note = signal('');
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  private readonly sheet = viewChild.required<ElementRef<HTMLElement>>('sheet');
  private closing?: ReturnType<typeof setTimeout>;
  private readonly canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  readonly tones = () => (this.kind() === 'pinyin' ? PINYIN : JYUTPING);
  readonly letters = () => LETTERS[this.kind() ?? 'jyutping'];
  readonly title = () => (this.kind() === 'pinyin' ? 'Pinyin and Mandarin’s tones' : 'Jyutping and Cantonese’s six tones');

  /** At the end of the page, so nothing around the lyrics can clip it. */
  ngAfterViewInit(): void { document.body.appendChild(this.root().nativeElement); }
  ngOnDestroy(): void { clearTimeout(this.closing); this.stop(); this.root().nativeElement.remove(); }

  open(kind: Kind): void {
    clearTimeout(this.closing);
    this.kind.set(kind);
    this.note.set('');
    requestAnimationFrame(() => requestAnimationFrame(() => { this.isOpen.set(true); this.sheet().nativeElement.focus({ preventScroll: true }); }));
  }

  close(): void {
    this.isOpen.set(false);
    this.stop();
    clearTimeout(this.closing);
    this.closing = setTimeout(() => { if (!this.isOpen()) this.kind.set(null); }, 420);
  }

  /** A tone's pitch as a line: 1 (low) at the bottom to 5 (high) at the top; one point is a short dash. */
  line(pitch: number[]): string {
    const y = (v: number) => 20 - (v - 1) * 4.5;
    if (pitch.length === 1) return `12,${y(pitch[0])} 20,${y(pitch[0])}`;
    return pitch.map((v, i) => `${2 + (i * 28) / (pitch.length - 1)},${y(v)}`).join(' ');
  }

  sayOne(i: number): void { const t = this.tones()[i]; if (t) this.say(t.ch, i); }
  sayAll(): void { this.say(this.tones().map((t) => t.ch).join('，'), 'all'); }

  private say(text: string, key: number | 'all'): void {
    if (!this.canSpeak) { this.note.set('This browser can’t speak.'); return; }
    const again = this.speaking() === key;
    this.stop();
    if (again) return;
    const lang: SpeakLang = this.kind() === 'pinyin' ? 'zh' : 'yue';
    const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
    if (!voice) { this.note.set(`This device has no ${SPEAK_NAME[lang]} voice. You can add one in its settings (on an iPhone: Accessibility → Spoken Content → Voices).`); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = key === 'all' ? 0.6 : 0.7;
    const done = () => this.zone.run(() => { if (this.speaking() === key) this.speaking.set(null); });
    u.onend = done; u.onerror = done;
    this.speaking.set(key);
    window.speechSynthesis.speak(u);
  }

  private stop(): void {
    if (this.speaking() !== null && this.canSpeak) window.speechSynthesis.cancel();
    this.speaking.set(null);
    this.note.set('');
  }
}
