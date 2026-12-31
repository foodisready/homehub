import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { from, map, of, throwError } from 'rxjs';
// HomeHub's own words for which part of the store something is in (a copy of the backend's), so the try-out guesses the same.
import { guessAisle } from '../features/shopping/aisle-words';
import type { Category } from '../features/shopping/shopping-logic';
import { addItems, changeItem, deleteTrip, importOrders, removeItem, saveTrip, setAisleOrder, spending, view } from './demo-home';
import { markReturn, productSheet, setRemind, setReturnDays, snooze } from './demo-home';
import { returnsView } from '../features/shopping/returns-logic';
import { loadState, saveState } from './demo-store';
import { kitchenView, marksOf, setMarks, thrownOutIn, type MarkChange } from './demo-kitchen';
import { t } from '../shared/ui-lang';

const guess = guessAisle as (n: string) => Category | null;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** What the parts of the Shopping page the try-out doesn't have ask for: nothing. */
const EMPTY: Record<string, unknown> = {
  'GET /api/shopping/use-soon': { items: [], freezer: [] },
  'GET /api/shopping/freezer': { freezer: [] },
  'GET /api/shopping/dinner': { ideas: [] },
  'GET /api/shopping/products': { products: [] },
  'GET /api/shopping/reminder': { on: false, at: '16:00', lang: null },
};

/**
 * Answers the Shopping page's calls to HomeHub in the browser (demo-home.ts), so the real page runs on GitHub Pages
 * with no HomeHub. Anything else is "not in the try-out".
 */
export const demoApi: HttpInterceptorFn = (req) => {
  const url = new URL(req.url, location.origin);
  const key = `${req.method} ${url.pathname}`;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ok = (v: unknown, status = 200) => of(new HttpResponse({ status, body: v, url: req.url }));
  const no = (error: string, status = 400) => throwError(() => new HttpErrorResponse({ status, error: { error }, url: req.url }));
  let s = loadState();
  try {
    if (key === 'GET /api/shopping') return ok(view(s, guess));
    if (key === 'GET /api/shopping/spending') {
      const m = url.searchParams.get('month') ?? new Date().toISOString().slice(0, 7);
      return ok({ ...spending(s, m, guess), thrownOut: thrownOutIn(s, m) });
    }
    if (key === 'POST /api/shopping/items') {
      const names = Array.isArray(body['names']) ? (body['names'] as unknown[]).filter((n): n is string => typeof n === 'string') : [];
      if (!names.length) return no(t('Say what to add.'));
      const r = addItems(s, names);
      void saveState(r.state);
      return ok({ added: r.added, already: r.already, recent: [], ...view(r.state, guess) });
    }
    const item = /^(PATCH|DELETE) \/api\/shopping\/items\/(\d+)$/.exec(key);
    if (item) {
      const id = Number(item[2]);
      s = item[1] === 'DELETE' ? removeItem(s, id) : changeItem(s, id, body as never);
      void saveState(s);
      return ok(view(s, guess));
    }
    if (key === 'PUT /api/shopping/aisle-order') { s = setAisleOrder(s, body['order']); void saveState(s); return ok(view(s, guess)); }
    if (key === 'POST /api/shopping/trips') {
      const r = saveTrip(s, body);
      void saveState(r.state);
      return ok({ trip: { id: r.trip.id, day: r.trip.day }, ...view(r.state, guess) }, 201);
    }
    if (key === 'POST /api/shopping/orders/import') {
      const r = importOrders(s, body['orders']);
      void saveState(r.state);
      return ok({ added: r.added, already: r.already });
    }
    const trip = /^DELETE \/api\/shopping\/trips\/(\d+)$/.exec(key);
    if (trip) { void saveState(deleteTrip(s, Number(trip[1]))); return ok({ ok: true }); }
    const product = /^(GET|POST) \/api\/shopping\/products\/(\d+)(\/snooze|\/remind)?$/.exec(key);
    if (product) {
      const id = Number(product[2]), day = today();
      if (product[1] === 'GET' && !product[3]) return ok(productSheet(s, id, guess, day));
      if (product[1] === 'POST' && product[3]) {
        s = product[3] === '/snooze' ? snooze(s, id, day) : setRemind(s, id, body['remind']);
        void saveState(s);
        return ok(view(s, guess));
      }
    }
    // The Kitchen tab (demo-kitchen.ts): what's in the kitchen and the freezer, from the trips, and the marks on them.
    if (key === 'GET /api/shopping/phone-kitchen') return ok(kitchenView(s, today(), guess));
    if (key === 'POST /api/shopping/phone-kitchen/marks') {
      const marks = Array.isArray(body['marks']) ? (body['marks'] as MarkChange[]).slice(0, 200) : [];
      const before = marksOf(s, marks.map((m) => m.key));
      s = setMarks(s, marks, today());
      void saveState(s);
      return ok({ ...kitchenView(s, today(), guess), before });
    }
    // The recipe book (demo-recipes.ts), fetched the first time Recipes opens; what's in the kitchen counts as home.
    const listed = () => s.items.map((i) => i.name);
    const home = () => { const k = kitchenView(s, today(), guess); return [...k.kitchen, ...k.freezer].map((x) => x.name); };
    const reply = (v: unknown) => new HttpResponse({ status: 200, body: v, url: req.url });
    if (key === 'GET /api/shopping/recipes') {
      return from(import('./demo-recipes')).pipe(map((m) => reply({ recipes: m.recipeList(listed(), home()), canRead: false, me: 0, admin: false })));
    }
    const dish = /^GET \/api\/shopping\/dinner\/([^/]+)\/recipe$/.exec(key);
    if (dish) {
      const id = decodeURIComponent(dish[1]);
      return from(import('./demo-recipes')).pipe(map((m) => {
        const v = m.recipeView(id, listed(), home());
        if (!v) throw new HttpErrorResponse({ status: 404, error: { error: t('That didn’t work.') }, url: req.url });
        return reply(v);
      }));
    }
    // Can still return (returns-logic.ts): what could go back, the shop to ask about, and the answers.
    if (key === 'GET /api/shopping/returns') return ok(returnsView(s.trips, s.returnDays ?? {}, today(), guess));
    if (key === 'PUT /api/shopping/returns/window') { s = setReturnDays(s, body['store'], body['days']); void saveState(s); return ok(returnsView(s.trips, s.returnDays ?? {}, today(), guess)); }
    if (key === 'POST /api/shopping/returns/mark') { s = markReturn(s, body['tripId'], body['index'], body['done'] ?? null); void saveState(s); return ok(returnsView(s.trips, s.returnDays ?? {}, today(), guess)); }
    if (key === 'GET /api/shopping/running-low') return ok({ items: view(s, guess).due });
    if (key in EMPTY) return ok(EMPTY[key]);
    return no(t('That needs a HomeHub box: it isn’t in HomeHub Shopping.'), 404);
  } catch (e) {
    return no(e instanceof Error ? e.message : t('That didn’t work.'));
  }
};
