/**
 * The shopping try-out on GitHub Pages (https://foodisready.github.io/homehub/shopping/): HomeHub's Shopping page
 * with no HomeHub, answered in the browser (app/demo). Built by `npm run build:tryout`; published by
 * .github/workflows/demo-pages.yml beside the kitchen demo.
 */
import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideZoneChangeDetection, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { AuthService } from '../app/core/auth/auth.service';
import { SHOPPING_TRYOUT } from '../app/features/shopping/shopping-store';
import { demoApi } from '../app/demo/demo-api';
import { TryoutComponent } from '../app/demo/tryout.component';
import { startStore } from '../app/demo/demo-store';
import { TryoutKeepingService } from '../app/demo/tryout-keeping';
import { TRYOUT_KEEPING } from '../app/features/shopping/tryout-keeping';
import { SHOPPING_USED } from '../app/features/shopping/shopping-used';
import { TryoutTipsService } from '../app/demo/tryout-tip.component';
import { SHOPPING_LANGS, pickUiLang, saveUiLang, savedUiLang, setUiLang, t, type UiLang } from '../app/shared/ui-lang';
import { WORDS } from '../app/ui-words';

// The language on screen: a link's ?lang= (a flyer or post for one community), else chosen in the try-out, else the
// phone's own (English, Cantonese, Mandarin, Vietnamese or Spanish). A link's is kept, as if chosen.
const linked = new URLSearchParams(location.search).get('lang');
if (linked && SHOPPING_LANGS.some((l) => l.id === linked)) saveUiLang(linked as UiLang);
const lang = pickUiLang(savedUiLang(), navigator.languages ?? [navigator.language], SHOPPING_LANGS);
setUiLang(lang, WORDS);
document.documentElement.lang = SHOPPING_LANGS.find((l) => l.id === lang)!.speech;

/** Whoever's on this phone: no sign-in in the try-out. */
const you = { id: 0, name: t('You'), role: 'member' as const };

// What's kept in this browser (IndexedDB) is loaded first, so the list is there as the page opens.
startStore().then(() => bootstrapApplication(TryoutComponent, {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter([]),
    provideHttpClient(withInterceptors([demoApi])),
    { provide: SHOPPING_TRYOUT, useValue: true },
    { provide: TRYOUT_KEEPING, useExisting: TryoutKeepingService },
    { provide: SHOPPING_USED, useExisting: TryoutTipsService },
    { provide: AuthService, useValue: { user: signal(you), isLoggedIn: signal(true), offline: signal(false), accessToken: signal(null) } },
  ],
})).catch((err) => console.error(err));

// Opens with no signal in a store, and can be added to the home screen.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => {/* non-critical */});
}
