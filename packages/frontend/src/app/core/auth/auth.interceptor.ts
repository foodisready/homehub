import { HttpInterceptorFn, HttpRequest, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService, unreachableError } from './auth.service';

function withBearer(req: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> {
  return token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;
}

const isHomeOnly = (e: unknown) => e instanceof HttpErrorResponse && e.status === 403 && e.error?.code === 'HOME_ONLY';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth   = inject(AuthService);
  const router = inject(Router);

  return next(withBearer(req, auth.accessToken())).pipe(
    catchError((err: HttpErrorResponse) => {
      // "Home Wi-Fi only", away from home: signed out, and the sign-in page says why.
      if (isHomeOnly(err) && !req.url.includes('/api/auth')) {
        auth.clear();
        router.navigate(['/login'], { queryParams: { why: 'home-only' } });
        return throwError(() => err);
      }
      // Don't try to refresh on auth endpoints or non-401 errors
      if (err.status !== 401 || req.url.includes('/api/auth')) {
        return throwError(() => err);
      }

      return auth.refresh().pipe(
        switchMap((newToken) => next(withBearer(req, newToken))),
        catchError((refreshErr) => {
          // HomeHub went out of reach meanwhile (a phone in a store): still signed in, tried again later.
          if (unreachableError(refreshErr)) return throwError(() => refreshErr);
          auth.clear();
          router.navigate(['/login'], isHomeOnly(refreshErr) ? { queryParams: { why: 'home-only' } } : {});
          return throwError(() => refreshErr);
        }),
      );
    }),
  );
};
