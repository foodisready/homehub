import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { FloorsService, type Floor, type FloorPin } from '../../shared/floors.service';
import { mergePins, planSvg, turnPlan, type Plan } from './clean-plan';

/** The largest picture Claude reads as it is (1,568 px a side, about 1.15 megapixels); larger, it shrinks it itself,
 * and the room positions it gives would be on its smaller copy. */
const CLAUDE_SIDE = 1568;
const CLAUDE_PIXELS = 1_150_000;

/**
 * Make a clean plan, in Edit map: the floor's picture (a sketch, a robot's map) read by Claude into rooms, drawn here
 * as a tidy plan to preview, and used only on Use this plan, which replaces the picture and places the rooms Claude
 * matched. Put my picture back undoes it while Edit map is open. See docs/FLOOR_MAP.md.
 */
@Component({
  selector: 'app-clean-plan',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .box { display: grid; gap: 0.5rem; }
    .row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .note { font-size: 0.8rem; color: var(--text-muted); margin: 0; }
    .preview { width: 100%; max-height: 60vh; object-fit: contain; border-radius: 8px; border: 1px solid var(--border); background: #fff; }
    .err { color: var(--red); font-size: 0.85rem; margin: 0; }
    .ok { color: var(--green); font-size: 0.85rem; margin: 0; }
  `],
  template: `
    @if (available()) {
      <div class="box">
        @switch (step()) {
          @case ('idle') {
            <div class="row">
              <button type="button" class="btn-ghost" (click)="make()" [disabled]="disabled()">Make a clean plan</button>
              <span class="note">Claude redraws this picture as a tidy plan, to check before it's used.</span>
            </div>
          }
          @case ('working') { <p class="note" role="status">Drawing the plan… this takes about half a minute.</p> }
          @case ('preview') {
            <img class="preview" [src]="previewUrl()" alt="The clean plan" />
            <p class="note">{{ placedNote() }}</p>
            <div class="row">
              <button type="button" class="btn-primary" (click)="use()" [disabled]="busy()">Use this plan</button>
              <button type="button" class="btn-ghost" (click)="turn()" [disabled]="busy()" aria-label="Turn the plan a quarter clockwise">↻ Turn</button>
              <button type="button" class="btn-ghost" (click)="reset()" [disabled]="busy()">Keep my picture</button>
            </div>
          }
          @case ('used') {
            <p class="ok" role="status">Using the clean plan.{{ toCheck().length ? ' Check where these are: ' + toCheck().join(', ') + '.' : '' }}</p>
            <div class="row"><button type="button" class="btn-ghost" (click)="undo()" [disabled]="busy()">Put my picture back</button></div>
          }
        }
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      </div>
    }
  `,
})
export class CleanPlanComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly floors = inject(FloorsService);

  readonly floor = input.required<Floor>();
  /** Where the rooms are now in Edit map, saved or not. */
  readonly pins = input.required<FloorPin[]>();
  /** Edit map is saving or busy otherwise. */
  readonly disabled = input(false);
  /** The rooms after the plan was used, or put back: saved already. */
  readonly placed = output<FloorPin[]>();

  readonly available = signal(false);
  readonly step = signal<'idle' | 'working' | 'preview' | 'used'>('idle');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly previewUrl = signal<string | null>(null);
  readonly placedNote = signal('');
  readonly toCheck = signal<string[]>([]);

  private png: Blob | null = null;
  /** The plan as Claude read it, turned as asked; drawn again on each turn so its names stay upright. */
  private plan: Plan | null = null;
  private planPins: FloorPin[] = [];
  /** What Use this plan replaced, for Put my picture back. */
  private before: { floorId: number; image: Blob; pins: FloorPin[] } | null = null;

  /** Another floor chosen: start over there. */
  private readonly onFloor = effect(() => {
    this.floor().id;
    untracked(() => { if (this.step() !== 'working') this.reset(); this.before = null; });
  });

  ngOnInit(): void {
    this.http.get<{ available: boolean }>('/api/floors/sketch').subscribe({ next: (r) => this.available.set(r.available), error: () => undefined });
  }

  ngOnDestroy(): void { this.dropPreview(); }

  async make(): Promise<void> {
    const f = this.floor();
    this.error.set('');
    this.step.set('working');
    try {
      const picture = await firstValueFrom(this.http.get(this.floors.imageUrl(f), { responseType: 'blob' }));
      const photo = await forClaude(picture);
      const plan = await firstValueFrom(this.http.post<Plan>('/api/floors/sketch', { photo }));
      if (this.floor().id !== f.id) return;
      await this.draw(plan);
      const named = this.planPins.map((p) => p.room);
      this.placedNote.set(named.length
        ? `${plan.rooms.length} rooms. ${named.join(', ')} will be placed for you.`
        : `${plan.rooms.length} rooms. None of them has HomeHub's name for it, so place the rooms yourself afterwards.`);
      this.step.set('preview');
    } catch (e) {
      this.step.set('idle');
      this.error.set((e as { error?: { error?: string } })?.error?.error ?? 'The plan couldn’t be made. Try again.');
    }
  }

  /** ↻ Turn: the preview a quarter turn clockwise, as many times as it takes. */
  async turn(): Promise<void> {
    if (!this.plan || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.draw(turnPlan(this.plan));
    } catch {
      this.error.set('The plan couldn’t be turned. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  private async draw(plan: Plan): Promise<void> {
    const drawn = planSvg(plan);
    const png = await toPng(drawn.svg, drawn.width, drawn.height);
    this.plan = plan;
    this.png = png;
    this.planPins = drawn.pins;
    this.dropPreview();
    this.previewUrl.set(URL.createObjectURL(png));
  }

  async use(): Promise<void> {
    const f = this.floor();
    if (!this.png) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const old = await firstValueFrom(this.http.get(this.floors.imageUrl(f), { responseType: 'blob' }));
      const { pins, toCheck } = mergePins(this.pins(), this.planPins);
      await firstValueFrom(this.floors.replaceImage(f.id, this.png));
      // The picture and its rooms change together, so leaving Edit map can't keep markers from the old picture.
      await firstValueFrom(this.floors.savePins(f.id, pins));
      this.before = { floorId: f.id, image: old, pins: this.pins() };
      this.toCheck.set(toCheck);
      this.placed.emit(pins);
      this.dropPreview();
      this.step.set('used');
    } catch (e) {
      this.error.set((e as { error?: { error?: string } })?.error?.error ?? 'The plan couldn’t be saved. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async undo(): Promise<void> {
    const b = this.before;
    if (!b || b.floorId !== this.floor().id) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.floors.replaceImage(b.floorId, b.image));
      await firstValueFrom(this.floors.savePins(b.floorId, b.pins));
      this.placed.emit(b.pins);
      this.before = null;
      this.step.set('idle');
    } catch (e) {
      this.error.set((e as { error?: { error?: string } })?.error?.error ?? 'Your picture couldn’t be put back. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  reset(): void {
    this.dropPreview();
    this.png = null;
    this.plan = null;
    this.planPins = [];
    this.step.set('idle');
  }

  private dropPreview(): void {
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
    this.previewUrl.set(null);
  }
}

/** The picture as Claude reads it, and its size: as a JPEG on white, under the upload limit. */
async function forClaude(picture: Blob): Promise<{ data: string; type: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(picture);
  try {
    let scale = Math.min(1, CLAUDE_SIDE / Math.max(bitmap.width, bitmap.height), Math.sqrt(CLAUDE_PIXELS / (bitmap.width * bitmap.height)));
    for (let quality = 0.85; ; quality -= 0.1) {
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      const url = canvas.toDataURL('image/jpeg', quality);
      const data = url.slice(url.indexOf(',') + 1);
      if (data.length * 3 / 4 <= 1_000_000 || quality < 0.5) return { data, type: 'image/jpeg', width: w, height: h };
      if (quality < 0.6) scale *= 0.8;
    }
  } finally {
    bitmap.close();
  }
}

/** The drawn plan as a PNG, as floor pictures are kept. */
async function toPng(svg: string, width: number, height: number): Promise<Blob> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The plan couldn’t be drawn.'))), 'image/png'));
}
