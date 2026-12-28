import { ChangeDetectionStrategy, Component, Injectable, computed, effect, inject, output, signal } from '@angular/core';
import { guessAisle } from '../features/shopping/aisle-words';
import type { ShoppingUsed, UsedFeature } from '../features/shopping/shopping-used';
import { t } from '../shared/ui-lang';
import { changed, loadState } from './demo-store';
import { TryoutKeepingService } from './tryout-keeping';
import { pickTip, putAway, tipFacts, type TipId, type TipMemo } from './tryout-tips';

const USED_KEY = 'homehub.tryout.used';
const TIPS_KEY = 'homehub.tryout.tips';
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function read<T>(key: string, empty: T): T { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? empty; } catch { return empty; } }
function keep(key: string, value: unknown): void { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* this visit only */ } }

/** What a tip's button does: the try-out page carries it out (tryout.component.ts tipAct). */
export type TipAction = 'tab:kitchen' | 'tab:recipes' | 'tags' | 'ask' | 'send' | 'lang' | 'share' | 'dining';

/**
 * What HomeHub Shopping's visitor has used, told by the Shopping page and Shop mode (SHOPPING_USED), and the tip to
 * show from it (tryout-tips.ts pickTip), kept on the phone.
 */
@Injectable({ providedIn: 'root' })
export class TryoutTipsService implements ShoppingUsed {
  private readonly keeping = inject(TryoutKeepingService);
  private readonly usedCounts = signal<Partial<Record<UsedFeature, number>>>(read(USED_KEY, {}));
  private readonly memo = signal<TipMemo>(read<TipMemo>(TIPS_KEY, { done: [] }));
  readonly tip = signal<TipId | null>(null);

  constructor() {
    // Again whenever the list, a trip or what's been used changes: a tip goes once what it's about is used.
    effect(() => {
      changed();
      const s = loadState(), today = dayOf(new Date());
      const facts = tipFacts(s.trips, s.items.length, this.keeping.visitDays, this.usedCounts(), today, guessAisle);
      const r = pickTip(facts, this.memo(), today);
      if (JSON.stringify(r.memo) !== JSON.stringify(this.memo())) { keep(TIPS_KEY, r.memo); this.memo.set(r.memo); }
      this.tip.set(r.tip);
    });
  }

  used(what: UsedFeature): void {
    const next = { ...this.usedCounts(), [what]: (this.usedCounts()[what] ?? 0) + 1 };
    keep(USED_KEY, next);
    this.usedCounts.set(next);
  }

  /** Got it, or its button: put away, and the next comes another day. */
  gotIt(id: TipId): void { this.setMemo(putAway(this.memo(), id)); }
  /** No more tips: none again (⋯ More → Show tips again undoes it). */
  noMore(): void { this.setMemo({ ...this.memo(), off: true, current: null }); }
  readonly off = computed(() => !!this.memo().off);
  again(): void { this.setMemo({ ...this.memo(), off: false }); }
  private setMemo(m: TipMemo): void { keep(TIPS_KEY, m); this.memo.set(m); }
}

interface TipText { text: string; action?: { label: string; do: TipAction } }

/** Each tip's words and button. */
function tipText(id: TipId): TipText {
  switch (id) {
    case 'kitchen': return { text: t('🥬 The fresh food from your trips is in the Kitchen tab. Tap Used, Freezer or Thrown out as it goes, and Recipes know what you have.'), action: { label: t('Open the Kitchen tab'), do: 'tab:kitchen' } };
    case 'prices': return { text: t('🏷️ Your prices are remembered now. In Shop mode, each thing shows what it cost last time, and after three trips, whether a price is good.') };
    case 'scan': return { text: t('📷 In Shop mode, tap a thing’s Price to scan its shelf tag: the price goes in for you.'), action: { label: t('🏷 Practice on sample tags'), do: 'tags' } };
    case 'aside': return { text: t('🏪 Shopping at more than one shop? At each one, tap Done shopping, then Read this receipt later. Read each receipt at home.') };
    case 'recipes': return { text: t('🍳 Recipes has 88 dishes. Open one to see what you already have, and add the rest to the list.'), action: { label: t('Open Recipes'), do: 'tab:recipes' } };
    case 'dining': return { text: t('🍽 Eating out too? Keep a restaurant’s bill: meals out are added up on Spending on their own line, apart from groceries.'), action: { label: t('🍽 Add a meal out'), do: 'dining' } };
    case 'budget': return { text: t('💵 In Shop mode, ＋ Set a budget shows what’s left as things go in the cart.') };
    case 'ask': return { text: t('💬 Ask anything about your shopping: how much you spent this month, or where something is cheapest.'), action: { label: t('Try Ask'), do: 'ask' } };
    case 'send': return { text: t('📤 Someone else doing the shopping? Send list sends it by text, WhatsApp or email.'), action: { label: '📤 ' + t('Send list'), do: 'send' } };
    case 'lang': return { text: t('🌐 HomeHub Shopping also speaks 廣東話, 普通话, Tiếng Việt and Español.'), action: { label: t('Choose a language'), do: 'lang' } };
    case 'share': return { text: t('🤝 Know someone who’d like it? Show them HomeHub Shopping’s QR code.'), action: { label: t('Show the QR code'), do: 'share' } };
  }
}

/**
 * HomeHub Shopping's tip card (2026-12-28), under the list: one thing they haven't used yet, with a button to it,
 * Got it, and No more tips. Projected into the Shopping page ([shopping-tip]), which shows it only when no card
 * that matters more is there.
 */
@Component({
  selector: 'app-tryout-tip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    section { margin: 1rem 0 0; padding: 0.85rem 0.95rem; border-radius: var(--radius, 14px); background: color-mix(in srgb, var(--accent) 9%, var(--surface));
      border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); line-height: 1.5; }
    .k { margin: 0 0 0.3rem; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); }
    p { margin: 0; font-size: 0.92rem; }
    .btns { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.65rem; }
    .btns button { min-height: 2.6rem; padding: 0 1rem; }
    .off { margin-left: auto; min-height: 2.6rem; padding: 0 0.2rem; background: none; border: none; color: var(--text-muted); font-size: 0.8rem; text-decoration: underline; }
  `],
  template: `
    @if (shown(); as s) {
      <section role="note" aria-labelledby="tip-k">
        <div class="k" id="tip-k">{{ t('Did you know?') }}</div>
        <p>{{ s.text }}</p>
        <div class="btns">
          @if (s.action; as a) { <button type="button" class="btn-primary" (click)="go(a.do)">{{ a.label }}</button> }
          <button type="button" class="btn-ghost" (click)="tips.gotIt(tips.tip()!)">{{ t('Got it') }}</button>
          <button type="button" class="off" (click)="tips.noMore()">{{ t('No more tips') }}</button>
        </div>
      </section>
    }
  `,
})
export class TryoutTipComponent {
  readonly t = t;
  readonly tips = inject(TryoutTipsService);
  readonly act = output<TipAction>();
  readonly shown = computed(() => { const id = this.tips.tip(); return id ? tipText(id) : null; });
  go(a: TipAction): void {
    const id = this.tips.tip();
    if (id) this.tips.gotIt(id);
    this.act.emit(a);
  }
}
