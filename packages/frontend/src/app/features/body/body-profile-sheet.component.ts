import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { CloseXComponent } from '../../shared/close-x.component';
import { cmFromFeetInches, feetInches, type Person, type Sex, type Unit } from './body-logic';

interface UserRow { id: number; name: string }

/**
 * A person's body profile: what body composition is worked out from (sex, birthday, height), how weights are
 * shown, and (admins) whose HomeHub account it is. New profiles too: a member's own, or anyone's for admins.
 */
@Component({
  selector: 'app-body-profile-sheet',
  standalone: true,
  imports: [FormsModule, CloseXComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .popup-card { max-width: 460px; }
    .lead { color: var(--text-muted); font-size: 0.88rem; margin: 0.1rem 0 1rem; line-height: 1.45; }
    form { display: flex; flex-direction: column; gap: 0.95rem; }
    label.f, .f { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.75rem; font-weight: 600; color: var(--text-muted); }
    .seg { display: flex; gap: 0.25rem; padding: 0.2rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); }
    .seg button { flex: 1; min-height: 40px; border-radius: 999px; background: transparent; color: var(--text-muted); font-weight: 600; font-size: 0.9rem; }
    .seg button[aria-pressed="true"] { background: var(--accent); color: #fff; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
    .with-unit { position: relative; }
    .with-unit input { padding-right: 2.4rem; }
    .with-unit span { position: absolute; right: 0.8rem; top: 50%; transform: translateY(-50%); color: var(--text-muted); font-size: 0.85rem; pointer-events: none; }
    select { font-size: 1rem; padding: 0.6rem 0.75rem; }
    .check { display: flex; gap: 0.7rem; align-items: flex-start; font-size: 0.92rem; color: var(--text); font-weight: 400; cursor: pointer; }
    .check input { width: 1.2rem; height: 1.2rem; margin-top: 0.15rem; accent-color: var(--accent); flex: none; }
    .check small { display: block; color: var(--text-muted); font-size: 0.8rem; margin-top: 0.1rem; line-height: 1.4; }
    .why { font-size: 0.78rem; color: var(--text-muted); line-height: 1.45; margin: 0; }
    .err { color: var(--red); font-size: 0.88rem; margin: 0; }
    .grow { flex: 1; }
    .del { background: transparent; color: #f87171; border: 1px solid var(--border); }
  `],
  template: `
    <div class="popup-overlay" (click)="closed.emit()">
      <div class="popup-card card" role="dialog" aria-modal="true" aria-labelledby="body-profile-title" (click)="$event.stopPropagation()">
        <app-close-x (closed)="closed.emit()" />
        <div class="form-head"><h2 id="body-profile-title">{{ person() ? 'Edit ' + person()!.name : (forSelf() ? 'Your body profile' : 'Add someone') }}</h2></div>
        <p class="lead">Body fat and the other measures are worked out from these, with each weigh-in. They stay on your HomeHub.</p>

        <form (ngSubmit)="save()">
          <label class="f">Name
            <input name="name" [(ngModel)]="name" maxlength="40" autocomplete="off" required />
          </label>

          <div class="f" role="group" aria-labelledby="sex-l">
            <span id="sex-l">Body composition as</span>
            <div class="seg">
              <button type="button" [attr.aria-pressed]="sex === 'female'" (click)="sex = 'female'">Female</button>
              <button type="button" [attr.aria-pressed]="sex === 'male'" (click)="sex = 'male'">Male</button>
            </div>
          </div>

          <label class="f">Birthday
            <input name="birth" type="date" [(ngModel)]="birthDate" [max]="today" min="1900-01-01" required />
          </label>

          <div class="f" role="group" aria-labelledby="unit-l">
            <span id="unit-l">Show weights in</span>
            <div class="seg">
              <button type="button" [attr.aria-pressed]="unit === 'lb'" (click)="setUnit('lb')">Pounds (lb)</button>
              <button type="button" [attr.aria-pressed]="unit === 'kg'" (click)="setUnit('kg')">Kilograms (kg)</button>
            </div>
          </div>

          <div class="f" role="group" aria-labelledby="height-l">
            <span id="height-l">Height</span>
            @if (unit === 'lb') {
              <div class="two">
                <div class="with-unit"><input name="ft" type="number" inputmode="numeric" min="3" max="8" [(ngModel)]="ft" aria-label="Feet" /><span>ft</span></div>
                <div class="with-unit"><input name="in" type="number" inputmode="numeric" min="0" max="11" [(ngModel)]="inch" aria-label="Inches" /><span>in</span></div>
              </div>
            } @else {
              <div class="with-unit"><input name="cm" type="number" inputmode="decimal" min="90" max="250" [(ngModel)]="cm" aria-label="Centimetres" /><span>cm</span></div>
            }
          </div>

          <label class="check">
            <input type="checkbox" name="athlete" [(ngModel)]="athlete" />
            <span>Athlete
              <small>For people who train hard most days (10+ hours a week). It changes how body fat is worked out.</small>
            </span>
          </label>

          @if (users().length) {
            <label class="f">HomeHub account
              <select name="user" [(ngModel)]="userId">
                <option [ngValue]="null">None (a child, or someone without one)</option>
                @for (u of users(); track u.id) { <option [ngValue]="u.id">{{ u.name }}</option> }
              </select>
            </label>
            <p class="why">Their account can see and fix their own weigh-ins, and asking Chat "how much do I weigh?" answers for them.</p>
          }

          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }

          <div class="form-foot">
            <button class="btn-primary" type="submit" [disabled]="busy()">{{ person() ? 'Save' : 'Add' }}</button>
            <button class="btn-ghost" type="button" (click)="closed.emit()">Cancel</button>
            <span class="grow"></span>
            @if (person()) { <button class="del" type="button" (click)="remove()">Delete</button> }
          </div>
        </form>
      </div>
    </div>
  `,
})
export class BodyProfileSheetComponent implements OnInit {
  private http = inject(HttpClient);

  /** The profile to edit; none to add one. */
  readonly person = input<Person | null>(null);
  /** Adding: the signed-in member's own profile (no account choice). */
  readonly forSelf = input(false);
  /** The signed-in account, which a profile set up for oneself belongs to. */
  readonly selfUserId = input<number | null>(null);
  readonly canPickAccount = input(false);
  readonly defaultUnit = input<Unit>('lb');
  readonly defaultName = input('');
  readonly closed = output<void>();
  readonly saved = output<void>();

  readonly users = signal<UserRow[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);

  readonly today = new Date().toISOString().slice(0, 10);
  name = '';
  sex: Sex = 'female';
  birthDate = '';
  unit: Unit = 'lb';
  ft: number | null = null;
  inch: number | null = null;
  cm: number | null = null;
  athlete = false;
  userId: number | null = null;

  ngOnInit(): void {
    const p = this.person();
    this.unit = p?.unit ?? this.defaultUnit();
    this.name = p?.name ?? this.defaultName();
    if (p) {
      this.sex = p.sex;
      this.birthDate = p.birthDate;
      this.athlete = p.athlete;
      this.userId = p.userId;
      this.setHeight(p.heightCm);
    }
    if (this.canPickAccount()) {
      this.http.get<UserRow[]>('/api/users').subscribe({ next: (u) => this.users.set(u.map(({ id, name }) => ({ id, name }))), error: () => undefined });
    }
  }

  private setHeight(heightCm: number): void {
    const fi = feetInches(heightCm);
    this.ft = fi.ft;
    this.inch = fi.inch;
    this.cm = Math.round(heightCm);
  }

  /** Switching units keeps the height typed so far. */
  setUnit(u: Unit): void {
    if (u === this.unit) return;
    const h = this.heightCm();
    this.unit = u;
    if (h) this.setHeight(h);
  }

  private heightCm(): number | null {
    if (this.unit === 'kg') return this.cm && this.cm > 0 ? this.cm : null;
    if (this.ft == null || this.ft <= 0) return null;
    return cmFromFeetInches(this.ft, this.inch ?? 0);
  }

  save(): void {
    const heightCm = this.heightCm();
    if (!this.name.trim()) return this.error.set('Add a name.');
    if (!this.birthDate) return this.error.set('Add a birthday: age changes body fat.');
    if (!heightCm || heightCm < 90 || heightCm > 250) return this.error.set('Add a height between 3 ft and 8 ft (90–250 cm).');
    const body: Record<string, unknown> = { name: this.name.trim(), sex: this.sex, birthDate: this.birthDate, heightCm, athlete: this.athlete, unit: this.unit };
    if (this.users().length) body['userId'] = this.userId;
    // "Set up my profile": theirs, admins included (an admin's profile left unsaid would belong to nobody).
    else if (this.forSelf() && !this.person() && this.selfUserId() != null) body['userId'] = this.selfUserId();
    this.busy.set(true);
    this.error.set('');
    const p = this.person();
    const req = p ? this.http.patch(`/api/body/people/${p.id}`, body) : this.http.post('/api/body/people', body);
    req.subscribe({
      next: () => { this.busy.set(false); this.saved.emit(); },
      error: (e) => { this.busy.set(false); this.error.set(e.error?.error ?? 'That didn’t save. Try again.'); },
    });
  }

  remove(): void {
    const p = this.person();
    if (!p || !confirm(`Delete ${p.name}'s profile and all their weigh-ins? This can't be undone.`)) return;
    this.http.delete(`/api/body/people/${p.id}`).subscribe({
      next: () => this.saved.emit(),
      error: (e) => this.error.set(e.error?.error ?? 'That didn’t delete. Try again.'),
    });
  }
}
