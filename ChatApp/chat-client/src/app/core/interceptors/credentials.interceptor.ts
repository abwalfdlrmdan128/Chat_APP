import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { readCookie } from '../util/http-utils';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Sends the HttpOnly auth cookie with every API call and, for unsafe methods, echoes the readable XSRF-TOKEN
 * cookie in the X-XSRF-TOKEN header (double-submit CSRF protection required by the backend).
 * The JWT itself is never visible to JavaScript.
 */
export const credentialsInterceptor: HttpInterceptorFn = (req, next) => {
  const isApi = req.url.startsWith(`${environment.apiBase}/api`);
  if (!isApi) return next(req);
  let r = req.clone({ withCredentials: true });
  if (!SAFE.has(req.method)) {
    const token = readCookie('XSRF-TOKEN');
    if (token) r = r.clone({ setHeaders: { 'X-XSRF-TOKEN': token } });
  }
  return next(r);
};
