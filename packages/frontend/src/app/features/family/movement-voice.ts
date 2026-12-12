import type { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { sayAloud, stopSpeaking } from '../chat/speech';
import type { Lang } from './movement-logic';

/** How long a clip is waited for before the phone's own voice says it instead. */
const WAIT_MS = 4_000;
/** A moment of silence, played on the tap that opens the player: phones play sound later only once a tap has. */
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

/**
 * The tai chi player's voice (movement.component.ts): each step's instructions and the breaths, in HomeHub's own voice
 * (GET /api/family/movement/speech/…, the one the house speakers use), or the phone's own voice when HomeHub's isn't
 * there (voice off, or the bridge busy). One sound at a time; each clip is fetched once and kept for the visit.
 */
export class MovementVoice {
  private audio: HTMLAudioElement | null = null;
  private readonly clips = new Map<string, Promise<string | null>>();
  private turn = 0;
  private ended: (() => void) | null = null;
  /** Saying something now. */
  busy = false;

  constructor(private readonly http: HttpClient) {}

  /** On the tap that opens the player, so later sounds may play. */
  unlock(): void {
    const a = this.element();
    if (!a) return;
    a.src = SILENCE;
    void a.play().catch(() => undefined);
  }

  /** Fetches a step's clip ahead, so it plays straight away when it's due. */
  prefetch(routine: string, step: string, lang: Lang): void { void this.clip(routine, step, lang); }

  /**
   * Says a step (`step`: 'start', 'end', a move's id, 'in' or 'out'), stopping anything being said; `done` when it's
   * finished, or straight away if it can't be said. `words`: what the phone's own voice says if HomeHub's can't.
   */
  async say(routine: string, step: string, lang: Lang, words: string, done: () => void = () => undefined): Promise<void> {
    this.stop();
    const mine = ++this.turn;
    this.busy = true;
    const finish = () => { if (mine !== this.turn) return; this.busy = false; this.ended = null; done(); };
    // Not made yet (the first time, a Cantonese step takes HomeHub 10 s or so): the phone's voice now, HomeHub's next time.
    const url = await Promise.race([this.clip(routine, step, lang), new Promise<null>((ok) => setTimeout(() => ok(null), WAIT_MS))]);
    if (mine !== this.turn) return;
    const a = this.element();
    if (url && a) {
      this.ended = finish;
      a.onended = finish;
      // A clip that won't play (an error and a refused play() can both come): the phone's voice says it, once.
      let fellBack = false;
      const fallBack = () => { if (mine !== this.turn || fellBack) return; fellBack = true; sayAloud(words, finish, lang); };
      a.onerror = fallBack;
      a.src = url;
      a.play().catch(fallBack);
      return;
    }
    sayAloud(words, finish, lang);
  }

  pause(): void { this.audio?.pause(); }
  resume(): void { if (this.busy && this.audio && this.ended) void this.audio.play().catch(() => this.ended?.()); }

  /** Stops whatever is being said; its `done` isn't called. */
  stop(): void {
    this.turn++;
    this.busy = false;
    this.ended = null;
    if (this.audio) { this.audio.onended = null; this.audio.onerror = null; this.audio.pause(); }
    stopSpeaking();
  }

  dispose(): void {
    this.stop();
    for (const p of this.clips.values()) void p.then((u) => { if (u) URL.revokeObjectURL(u); });
    this.clips.clear();
  }

  private element(): HTMLAudioElement | null {
    if (!this.audio && typeof Audio !== 'undefined') { this.audio = new Audio(); this.audio.preload = 'auto'; }
    return this.audio;
  }

  private clip(routine: string, step: string, lang: Lang): Promise<string | null> {
    const key = `${routine}/${step}/${lang}`;
    let p = this.clips.get(key);
    if (!p) {
      p = firstValueFrom(this.http.get(`/api/family/movement/speech/${encodeURIComponent(routine)}/${encodeURIComponent(step)}/${lang}`, { responseType: 'blob' }))
        .then((b) => (b.size > 44 ? URL.createObjectURL(b) : null))
        .catch(() => { this.clips.delete(key); return null; });
      this.clips.set(key, p);
    }
    return p;
  }
}
