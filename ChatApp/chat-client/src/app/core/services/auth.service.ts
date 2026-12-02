import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, firstValueFrom, map, tap } from 'rxjs';
import { AuthResponse, AuthStatus, ChangePasswordRequest, CurrentUser, LoginRequest, RegisterRequest } from '../models/models';
import { apiUrl } from '../util/http-utils';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly _user = signal<CurrentUser | null>(null);
  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null);
  /** true once the first /me check finished (used by guards so a page refresh keeps you signed in). */
  readonly initialized = signal(false);

  /** Restores the session from the HttpOnly cookie. Never throws. */
  async init(): Promise<void> {
    try {
      this._user.set(await firstValueFrom(this.http.get<CurrentUser>(apiUrl('/api/auth/me'))));
    } catch {
      this._user.set(null);
    } finally {
      this.initialized.set(true);
    }
  }

  login(request: LoginRequest): Observable<CurrentUser> {
    return this.http.post<AuthResponse>(apiUrl('/api/auth/login'), request).pipe(
      tap((r) => this._user.set(r.user)),
      map((r) => r.user),
    );
  }

  register(request: RegisterRequest): Observable<CurrentUser> {
    return this.http.post<AuthResponse>(apiUrl('/api/auth/register'), request).pipe(
      tap((r) => this._user.set(r.user)),
      map((r) => r.user),
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>(apiUrl('/api/auth/logout'), {}).pipe(
      finalize(() => {
        this._user.set(null);
        void this.router.navigate(['/login']);
      }),
    );
  }

  status(): Observable<AuthStatus> {
    return this.http.get<AuthStatus>(apiUrl('/api/auth/status'));
  }

  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http.put<void>(apiUrl('/api/auth/change-password'), request);
  }

  setUser(user: CurrentUser) { this._user.set(user); }

  /** Called by the error interceptor when the cookie expired or was rejected. */
  handleUnauthorized() {
    if (!this._user()) return;
    this._user.set(null);
    void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
  }
}
