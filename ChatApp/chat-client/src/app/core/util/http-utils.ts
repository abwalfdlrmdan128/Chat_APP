import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { ProblemDetails } from '../models/models';

export const apiUrl = (path: string): string => `${environment.apiBase}${path}`;

/** Turns a server-relative media path (e.g. /api/media/avatars/x.jpg) into a loadable URL. */
export const mediaUrl = (path: string | null | undefined): string | null => (path ? `${environment.apiBase}${path}` : null);

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.substring(name.length + 1)) : null;
}

export function problemOf(err: unknown): ProblemDetails | null {
  if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object') return err.error as ProblemDetails;
  return null;
}

/** Human readable message for any error coming from HttpClient or SignalR. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Cannot reach the server. Check that the API is running.';
    const p = problemOf(err);
    if (p?.errors) {
      const all = Object.values(p.errors).flat();
      if (all.length) return all.join(' ');
    }
    if (p?.title) return p.title;
    if (err.status === 429) return 'Too many requests. Please wait a moment.';
    if (err.status === 403) return 'You are not allowed to do that.';
    if (err.status === 413) return 'The file is too large.';
    return fallback;
  }
  if (err instanceof Error && err.message) {
    // SignalR wraps hub exceptions: "An unexpected error occurred invoking 'X' on the server. HubException: message"
    const idx = err.message.indexOf('HubException:');
    return idx >= 0 ? err.message.substring(idx + 'HubException:'.length).trim() : err.message;
  }
  return fallback;
}

/** Maps server validation errors (PascalCase keys) to a form control name map (camelCase). */
export function fieldErrors(err: unknown): Record<string, string> {
  const p = problemOf(err);
  const out: Record<string, string> = {};
  if (p?.errors) for (const [k, v] of Object.entries(p.errors)) out[k.charAt(0).toLowerCase() + k.slice(1)] = v.join(' ');
  return out;
}
