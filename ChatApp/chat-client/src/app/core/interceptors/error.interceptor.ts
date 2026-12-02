import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { NotificationService } from '../services/notification.service';

/** URLs where a 401 is an expected answer, not an expired session. */
const AUTH_PROBES = ['/api/auth/login', '/api/auth/register', '/api/auth/me', '/api/auth/status'];

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const injector = inject(Injector);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        if (err.status === 401 && !AUTH_PROBES.some((p) => req.url.includes(p))) {
          injector.get(AuthService).handleUnauthorized();
        } else if (err.status === 429) {
          injector.get(NotificationService).error('Too many requests. Please slow down.');
        } else if (err.status >= 500) {
          injector.get(NotificationService).error('The server had a problem. Please try again.');
        }
      }
      return throwError(() => err);
    }),
  );
};
