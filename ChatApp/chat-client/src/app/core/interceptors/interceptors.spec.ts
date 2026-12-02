import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../services/auth.service';
import { credentialsInterceptor } from './credentials.interceptor';
import { errorInterceptor } from './error.interceptor';

describe('interceptors', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;

  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=abc123; path=/';
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([credentialsInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; ctrl.verify(); });

  it('sends cookies on every API call but no CSRF header on GET', () => {
    http.get('/api/conversations').subscribe();
    const r = ctrl.expectOne('/api/conversations');
    expect(r.request.withCredentials).toBe(true);
    expect(r.request.headers.has('X-XSRF-TOKEN')).toBe(false);
    r.flush([]);
  });

  it('echoes the XSRF-TOKEN cookie in X-XSRF-TOKEN for unsafe methods', () => {
    for (const method of ['post', 'put', 'delete'] as const) {
      (http as any)[method]('/api/messages/1', {}).subscribe();
      const r = ctrl.expectOne('/api/messages/1');
      expect(r.request.headers.get('X-XSRF-TOKEN')).toBe('abc123');
      r.flush({});
    }
  });

  it('does not touch non-API requests', () => {
    http.post('https://other.example/x', {}).subscribe();
    const r = ctrl.expectOne('https://other.example/x');
    expect(r.request.withCredentials).toBe(false);
    expect(r.request.headers.has('X-XSRF-TOKEN')).toBe(false);
    r.flush({});
  });

  it('signs the user out on a 401 from a normal endpoint but not from login', () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const auth = TestBed.inject(AuthService);
    auth.setUser({ id: '1', userName: 'a', email: 'a@a', fullName: 'A', displayName: 'A', profilePicture: null, bio: null, createdAt: '' });
    http.post('/api/auth/login', {}).subscribe({ error: () => undefined });
    ctrl.expectOne('/api/auth/login').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.isAuthenticated()).toBe(true);

    http.get('/api/conversations').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/conversations').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.isAuthenticated()).toBe(false);
  });
});
