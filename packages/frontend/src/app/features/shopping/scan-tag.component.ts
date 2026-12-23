import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CART_UNITS, moneyInput, parseMoney, unitChoice, type CartUnit } from './shopping-logic';
import { readTagPhoto } from './tag-reader';
import { t } from '../../shared/ui-lang';

/** What a scanned tag adds: the name and price (for one, or a pound, ounce or kilogram), and whether it went in the cart. */
/** photo: the tag as taken, kept with the item on this phone as proof of its price (tag-photos.ts). */
export interface Scanned { name: string; priceCents: number | null; unit: CartUnit; quantity: number | null; cart: boolean; photo?: Blob }

const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * 📷 Scan a price tag to add something that isn't on the list (2026-12-22): the tag's photo is read (tag-reader.ts)
 * for the thing's name and its price, shown to check and change, then added to the list with that price (shown as
 * "your price"), or, in Shop mode, put straight in the cart. Something already on the list just gets the price.
 * On the list page as a button beside Add; in Shop mode as a line under the heading.
 */
@Component({
  selector: 'app-scan-tag',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: contents; }
    .icon { min-width: 3rem; min-height: 3rem; padding: 0 0.7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); font-size: 1.25rem; }
    .line { background: none; border: none; padding: 0; font: inherit; font-size: 0.82rem; color: var(--accent); display: block; text-align: left; }
    /* A modal <dialog>: drawn above everything, even from inside the list page's sticky header. */
    .sheet { position: fixed; inset: auto 0 0 0; width: 100%; max-width: 100%; margin: 0; border: none; max-height: 90vh; overflow-y: auto; box-sizing: border-box;
      padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px));
      background: var(--surface); color: var(--text); border-radius: 18px 18px 0 0; box-shadow: 0 -10px 30px rgba(0,0,0,0.4); }
    .sheet::backdrop { background: rgba(0,0,0,0.5); }
    h2 { margin: 0 0 0.6rem; font-size: 1.1rem; }
    .note { margin: 0 0 0.7rem; font-size: 0.85rem; color: var(--text-muted); line-height: 1.45; }
    label.f { display: block; font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.7rem; }
    label.f input, label.f select { display: block; width: 100%; box-sizing: border-box; margin-top: 0.25rem; min-height: 2.9rem; padding: 0 0.7rem; border-radius: 10px;
      border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; font-size: 1.05rem; }
    .row { display: flex; gap: 0.6rem; }
    .row > * { flex: 1; }
    .btns { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.3rem; }
    .btns button { min-height: 3rem; padding: 0 1rem; font-weight: 700; }
    .btns .main { flex: 1; }
  `],
  template: `
    @if (variant() === 'icon') {
      <button type="button" class="icon" (click)="pick()" [attr.aria-label]="t('Scan a price tag to add it')" [title]="t('Scan a price tag to add it')">📷</button>
    } @else {
      <button type="button" class="line" (click)="pick()">📷 {{ t('Not on the list? Scan its price tag') }}</button>
    }
    <input #file type="file" accept="image/*" capture="environment" hidden (change)="read($event)" />

    <dialog #dlg class="sheet" aria-labelledby="scan-h" (close)="close()" (click)="outside($event, dlg)">
      @if (open()) {
        <h2 id="scan-h">{{ t('From the price tag') }}</h2>
        @if (note(); as n) { <p class="note" role="status">{{ n }}</p> }
        <!-- Its own submit only: on the list page it's inside the add box's form. -->
        <form (submit)="$event.preventDefault(); $event.stopPropagation(); save(inShop())">
          <label class="f">{{ t('What it is') }}
            <input name="name" [value]="name()" (input)="name.set($any($event.target).value)" maxlength="100" autocomplete="off" [placeholder]="t('Name, as on the list')" [disabled]="reading()" />
          </label>
          <div class="row">
            <label class="f">{{ t('Price') }}
              <input name="price" inputmode="decimal" autocomplete="off" [value]="price()" (input)="price.set($any($event.target).value)" placeholder="0.00" [disabled]="reading()" />
            </label>
            <label class="f">{{ t('Price is for') }}
              <select name="unit" (change)="unit.set($any($event.target).value)" [disabled]="reading()">
                @for (u of units; track u) { <option [value]="u" [selected]="u === unit()">{{ unitChoice(u) }}</option> }
              </select>
            </label>
          </div>
          @if (onList(); as on) { <p class="note">{{ t('{name} is on the list already: this gives it the price.', { name: on }) }}</p> }
          <div class="btns">
            @if (inShop()) {
              <button type="submit" class="btn-primary main" [disabled]="!canSave()">{{ t('Put in cart') }}</button>
              <button type="button" class="btn-ghost" [disabled]="!canSave()" (click)="save(false)">{{ t('Add to list') }}</button>
            } @else {
              <button type="submit" class="btn-primary main" [disabled]="!canSave()">{{ t('Add to list') }}</button>
            }
            <button type="button" class="btn-ghost" (click)="pick()" [disabled]="reading()" [attr.aria-label]="t('Take another photo')">📷</button>
            <button type="button" class="btn-ghost" (click)="close()">{{ t('Cancel') }}</button>
          </div>
        </form>
      }
    </dialog>
  `,
})
export class ScanTagComponent {
  readonly t = t;
  readonly unitChoice = unitChoice;
  readonly units = CART_UNITS;
  private http = inject(HttpClient);

  readonly variant = input<'icon' | 'line'>('icon');
  /** In Shop mode: Put in cart first. */
  readonly inShop = input(false);
  readonly canRead = input(false);
  readonly offline = input(false);
  /** The names on the list now, to say when the tag's thing is on it already. */
  readonly listNames = input<readonly string[]>([]);
  readonly scanned = output<Scanned>();

  readonly open = signal(false);
  readonly reading = signal(false);
  readonly note = signal<string | null>(null);
  readonly name = signal('');
  readonly price = signal('');
  readonly unit = signal<CartUnit>('each');
  private quantity: number | null = null;
  private readonly file = viewChild<ElementRef<HTMLInputElement>>('file');
  private readonly dlg = viewChild<ElementRef<HTMLDialogElement>>('dlg');

  readonly onList = computed(() => {
    const k = key(this.name());
    return k ? this.listNames().find((n) => key(n) === k) ?? null : null;
  });
  readonly canSave = computed(() => !this.reading() && !!this.name().trim() && (this.price().trim() === '' || parseMoney(this.price()) !== null));

  pick(): void { this.file()?.nativeElement.click(); }

  async read(e: Event): Promise<void> {
    const box = e.target as HTMLInputElement, file = box.files?.[0];
    box.value = '';
    if (!file) return;
    this.photo = file;
    this.open.set(true);
    const d = this.dlg()?.nativeElement;
    if (d && !d.open) d.showModal();
    this.reading.set(true);
    this.note.set(t('Reading the tag…'));
    const got = await readTagPhoto(file, { canRead: this.canRead(), offline: this.offline(), http: this.http, note: (text) => this.note.set(text) });
    this.reading.set(false);
    if ('error' in got) { this.note.set(got.error + ' ' + t('Or type it below.')); return; }
    if (got.name) this.name.set(got.name);
    this.price.set(moneyInput(got.priceCents));
    this.unit.set(got.unit);
    this.quantity = got.quantity;
    this.note.set(got.name ? t('Check what it read, then add it.') : t('Read the price. Type what it is.'));
  }

  private photo: Blob | null = null;

  save(cart: boolean): void {
    if (!this.canSave()) return;
    const priceCents = this.price().trim() ? parseMoney(this.price()) : null;
    this.scanned.emit({ name: this.name().trim(), priceCents, unit: this.unit(), quantity: this.quantity, cart, ...(this.photo ? { photo: this.photo } : {}) });
    this.close();
  }

  /** A tap on the backdrop (the dialog itself, not what's in it) closes it. Returns nothing: false would cancel the tap. */
  outside(e: Event, d: HTMLDialogElement): void { if (e.target === d) this.close(); }

  close(): void {
    const d = this.dlg()?.nativeElement;
    if (d?.open) d.close();
    this.open.set(false);
    this.note.set(null);
    this.name.set('');
    this.price.set('');
    this.unit.set('each');
    this.quantity = null;
  }
}
