import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { of, throwError } from 'rxjs';
// HomeHub's own words for which part of the store something is in (a copy of the backend's), so the try-out guesses the same.
import { guessAisle } from '../features/shopping/aisle-words';
import type { Category } from '../features/shopping/shopping-logic';
import { addItems, changeItem, deleteTrip, emptyState, removeItem, saveTrip, spending, view, type DemoState } from './demo-home';

/** The try-out's list, cart and trips, in this browser only. */
export const TRYOUT_KEY = 'homehub.tryout';
const guess = guessAisle as (n: string) => Category | null;

export function loadState(): DemoState {
  try {
    const s = JSON.parse(localStorage.getItem(TRYOUT_KEY) ?? 'null') as DemoState | null;
    if (s && Array.isArray(s.items) && Array.isArray(s.trips) && Number.isInteger(s.nextId)) return s;
  } catch { /* start over */ }
  return emptyState();
}
export function saveState(s: DemoState): void {
  try { localStorage.setItem(TRYOUT_KEY, JSON.stringify(s)); } catch { /* full or private: this visit only */ }
}

/** What the parts of the Shopping page the try-out doesn't have ask for: nothing. */
const EMPTY: Record<string, unknown> = {
  'GET /api/shopping/use-soon': { items: [], freezer: [] },
  'GET /api/shopping/freezer': { freezer: [] },
  'GET /api/shopping/dinner': { ideas: [] },
  'GET /api/shopping/running-low': { items: [] },
  'GET /api/shopping/reminder': { on: false, at: '16:00', lang: null },
  'GET /api/shopping/products': { products: [] },
  'GET /api/shopping/recipes': { recipes: [], canRead: false, me: 0, admin: false },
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
      return ok(spending(s, m, guess));
    }
    if (key === 'POST /api/shopping/items') {
      const names = Array.isArray(body['names']) ? (body['names'] as unknown[]).filter((n): n is string => typeof n === 'string') : [];
      if (!names.length) return no('Say what to add.');
      const r = addItems(s, names);
      saveState(r.state);
      return ok({ added: r.added, already: r.already, recent: [], ...view(r.state, guess) });
    }
    const item = /^(PATCH|DELETE) \/api\/shopping\/items\/(\d+)$/.exec(key);
    if (item) {
      const id = Number(item[2]);
      s = item[1] === 'DELETE' ? removeItem(s, id) : changeItem(s, id, body as never);
      saveState(s);
      return ok(view(s, guess));
    }
    if (key === 'POST /api/shopping/trips') {
      const r = saveTrip(s, body);
      saveState(r.state);
      return ok({ trip: { id: r.trip.id, day: r.trip.day }, ...view(r.state, guess) }, 201);
    }
    const trip = /^DELETE \/api\/shopping\/trips\/(\d+)$/.exec(key);
    if (trip) { saveState(deleteTrip(s, Number(trip[1]))); return ok({ ok: true }); }
    if (key in EMPTY) return ok(EMPTY[key]);
    return no('That needs HomeHub: it isn’t in the try-out.', 404);
  } catch (e) {
    return no(e instanceof Error ? e.message : 'That didn’t work.');
  }
};
