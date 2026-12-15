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
  styles: [`
    .scenes { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.55rem; }
    .rule { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 0.5rem; align-items: end;
      padding: 0.6rem; border-radius: 12px; background: var(--bg); }
    .rule label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.75rem; color: var(--text-muted); min-width: 0; }
    .rule select { width: 100%; font-size: 0.86rem; }
    .x { width: 40px; height: 40px; border-radius: 50%; border: 1px solid var(--border); background: transparent; color: var(--text-muted); }
    .more { align-self: flex-start; min-height: 40px; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-weight: 600; font-size: 0.86rem; }
    @media (max-width: 420px) { .rule { grid-template-columns: minmax(0, 1fr) auto; } .rule label:nth-of-type(2) { grid-column: 1; } .x { grid-row: 1 / span 2; grid-column: 2; align-self: center; } }
  `],
  template: `
    <div class="scenes">
      @for (p of rows(); track $index) {
        <div class="rule">
          <label>Asks for
            <select [attr.aria-label]="'House scene ' + name + ' asks for'" (change)="change($index, 'sceneId', $any($event.target).value)">
              <option value="" [selected]="!p.sceneId">Choose a scene…</option>
              @for (s of scenes; track s.id) { <option [value]="s.id" [selected]="s.id === p.sceneId">{{ s.name }}</option> }
            </select>
          </label>
          <label>Runs instead
            <select [attr.aria-label]="'Scene to run for ' + name" (change)="change($index, 'runSceneId', $any($event.target).value)">
              <option value="" [selected]="!p.runSceneId">Choose a scene…</option>
              @for (s of scenes; track s.id) { @if (s.id !== p.sceneId) { <option [value]="s.id" [selected]="s.id === p.runSceneId">{{ s.name }}</option> } }
            </select>
          </label>
          <button type="button" class="x" [attr.aria-label]="'Remove this one'" (click)="remove($index)">✕</button>
        </div>
      }
      <button type="button" class="more" (click)="add()">+ Add one</button>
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
