import { firstValueFrom, throwError, timeout } from 'rxjs';
import { ApplicationConfig, provideZoneChangeDetection, APP_INITIALIZER } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { readOnlyInterceptor } from './core/services/read-only-notice.service';
import { AuthService, unreachableError } from './core/auth/auth.service';
import { SocketService } from './core/socket/socket.service';
import { isWallHome } from './core/wall-home';

function initAuth(auth: AuthService, socket: SocketService) {
  // A weak signal can leave a request hanging for a minute: past 8 seconds it counts as no signal (a wall display waits, as it always has).
  const wall = isWallHome();
  return () => firstValueFrom(wall ? auth.refresh() : auth.refresh().pipe(timeout({ first: 8000, with: () => throwError(() => ({ status: 0 })) })))
    .then(() => { if (auth.isLoggedIn()) socket.connect(); })
    // No signal (a phone in a store): open as last time, so the Shopping page works from its own copy.
    .catch((err) => { if (unreachableError(err) && !wall) auth.openWithoutHomeHub(() => socket.connect()); return null; });
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor, readOnlyInterceptor])),
    {
      provide: APP_INITIALIZER,
      useFactory: initAuth,
      deps: [AuthService, SocketService],
      multi: true,
    },
  ],
};
