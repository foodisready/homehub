import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

export interface PersonalScene { sceneId: number; runSceneId: number }
interface SceneName { id: number; name: string }

/**
 * A person's own versions of house scenes (Settings → People, admins): "When Brenden says Good night,
 * run Brenden good night". Used when HomeHub knows who's asking, through their Siri or Chat; the
 * kitchen voice speaker can't tell voices apart, so it runs the house scene. Saved on each change.
 */
@Component({
  selector: 'app-personal-scenes',
  standalone: true,
  template: `
    <div style="margin-top:0.5rem;font-size:0.82rem">
      <div style="color:var(--text-muted);margin-bottom:0.25rem">Their own scenes, through their Siri or Chat</div>
      @for (p of rows(); track $index) {
        <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;margin-bottom:0.3rem">
          <span>When they say</span>
          <select style="width:auto;flex:1 1 8rem;font-size:0.82rem" [attr.aria-label]="'Scene ' + name + ' asks for'" (change)="change($index, 'sceneId', $any($event.target).value)">
            <option value="" [selected]="!p.sceneId">Choose…</option>
            @for (s of scenes; track s.id) { <option [value]="s.id" [selected]="s.id === p.sceneId">{{ s.name }}</option> }
          </select>
          <span>run</span>
          <select style="width:auto;flex:1 1 8rem;font-size:0.82rem" [attr.aria-label]="'Scene to run for ' + name" (change)="change($index, 'runSceneId', $any($event.target).value)">
            <option value="" [selected]="!p.runSceneId">Choose…</option>
            @for (s of scenes; track s.id) { @if (s.id !== p.sceneId) { <option [value]="s.id" [selected]="s.id === p.runSceneId">{{ s.name }}</option> } }
          </select>
          <button type="button" class="btn-sm" [attr.aria-label]="'Remove'" (click)="remove($index)">✕</button>
        </div>
      }
      <button type="button" class="btn-sm" (click)="add()">+ Their own scene</button>
      @if (msg()) { <p class="msg" [class.err]="error()" role="status" style="margin:0.25rem 0 0">{{ msg() }}</p> }
    </div>
  `,
})
export class PersonalScenesComponent {
  @Input({ required: true }) userId!: number;
  @Input() name = '';
  @Input() scenes: SceneName[] = [];
  @Input() set value(v: PersonalScene[] | undefined) { this.rows.set((v ?? []).map((p) => ({ ...p }))); }
  @Output() saved = new EventEmitter<PersonalScene[]>();

  private readonly http = inject(HttpClient);
  /** Rows being edited; a row with both scenes chosen is saved. */
  readonly rows = signal<{ sceneId: number; runSceneId: number }[]>([]);
  readonly msg = signal('');
  readonly error = signal(false);

  add(): void { this.rows.update((r) => [...r, { sceneId: 0, runSceneId: 0 }]); }

  remove(i: number): void {
    this.rows.update((r) => r.filter((_, j) => j !== i));
    this.save();
  }

  change(i: number, key: 'sceneId' | 'runSceneId', value: string): void {
    this.rows.update((r) => r.map((p, j) => (j === i ? { ...p, [key]: Number(value) || 0 } : p)));
    const row = this.rows()[i];
    if (row.sceneId && row.runSceneId) this.save();
  }

  private save(): void {
    const personalScenes = this.rows().filter((p) => p.sceneId && p.runSceneId && p.sceneId !== p.runSceneId);
    this.msg.set('');
    this.http.put<{ personalScenes: PersonalScene[] }>(`/api/users/${this.userId}/personal-scenes`, { personalScenes }).subscribe({
      next: (r) => {
        this.error.set(false);
        this.msg.set('Saved.');
        this.saved.emit(r.personalScenes);
        setTimeout(() => { if (this.msg() === 'Saved.') this.msg.set(''); }, 2500);
      },
      error: (e) => { this.error.set(true); this.msg.set(e?.error?.error ?? 'Couldn’t save. Try again.'); },
    });
  }
}
