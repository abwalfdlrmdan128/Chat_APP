import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialsInterceptor } from '../interceptors/credentials.interceptor';
import { authGuard, guestGuard } from '../guards/auth.guards';
import { AuthService } from './auth.service';

const user = { id: 'u1', userName: 'alice', email: 'a@x.io', fullName: 'Alice A', displayName: 'Alice', profilePicture: null, bio: null, createdAt: '2026-01-01T00:00:00Z' };

describe('AuthService + guards', () => {
  let auth: AuthService;
  let ctrl: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(withInterceptors([credentialsInterceptor])), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService);
    ctrl = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  it('init() restores the session from /me', async () => {
    const p = auth.init();
    ctrl.expectOne('/api/auth/me').flush(user);
    await p;
    expect(auth.user()?.userName).toBe('alice');
    expect(auth.initialized()).toBe(true);
  });

  it('init() treats 401 as signed out and never throws', async () => {
    const p = auth.init();
    ctrl.expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    await p;
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.initialized()).toBe(true);
  });

  it('login() posts credentials and stores the user (the JWT never reaches JS)', () => {
    let result: unknown;
    auth.login({ emailOrUserName: 'alice', password: 'Passw0rd!' }).subscribe((u) => (result = u));
    const r = ctrl.expectOne('/api/auth/login');
    expect(r.request.method).toBe('POST');
    expect(r.request.body).toEqual({ emailOrUserName: 'alice', password: 'Passw0rd!' });
    r.flush({ user, csrfToken: 'x' });
    expect(result).toEqual(user);
    expect(auth.user()?.id).toBe('u1');
    expect(JSON.stringify(auth.user())).not.toContain('token');
  });

  it('register() stores the user', () => {
    auth.register({ email: 'a@x.io', userName: 'alice', fullName: 'Alice A', password: 'Passw0rd!' }).subscribe();
    ctrl.expectOne('/api/auth/register').flush({ user, csrfToken: 'x' });
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('logout() clears the user even if the call fails and goes to /login', async () => {
    auth.setUser(user);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    auth.logout().subscribe({ error: () => undefined });
    ctrl.expectOne('/api/auth/logout').flush({}, { status: 500, statusText: 'err' });
    expect(auth.isAuthenticated()).toBe(false);
    expect(nav).toHaveBeenCalledWith(['/login']);
  });

  it('authGuard redirects anonymous users to /login with returnUrl, lets signed-in users in', async () => {
    auth.initialized.set(true);
    const anon = await TestBed.runInInjectionContext(() => authGuard({} as any, { url: '/chat/abc' } as any)) as any;
    expect(router.serializeUrl(anon)).toBe('/login?returnUrl=%2Fchat%2Fabc');
    auth.setUser(user);
    expect(await TestBed.runInInjectionContext(() => authGuard({} as any, { url: '/chat' } as any))).toBe(true);
  });

  it('guestGuard sends signed-in users to /chat', async () => {
    auth.initialized.set(true);
    expect(await TestBed.runInInjectionContext(() => guestGuard({} as any, {} as any))).toBe(true);
    auth.setUser(user);
    const res = await TestBed.runInInjectionContext(() => guestGuard({} as any, {} as any)) as any;
    expect(router.serializeUrl(res)).toBe('/chat');
  });
});
