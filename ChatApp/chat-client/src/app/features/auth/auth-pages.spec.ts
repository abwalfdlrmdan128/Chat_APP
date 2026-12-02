import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Login } from './login';
import { Register, passwordsMatch, strongPassword } from './register';
import { FormControl, FormGroup } from '@angular/forms';

const setup = () => {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  return TestBed.inject(HttpTestingController);
};
const type = (el: HTMLElement, selector: string, value: string) => {
  const input = el.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
};

describe('Login page', () => {
  it('does not call the API while the form is invalid', async () => {
    const ctrl = setup();
    const f = TestBed.createComponent(Login);
    f.detectChanges();
    (f.nativeElement as HTMLElement).querySelector('form')!.dispatchEvent(new Event('submit'));
    await f.whenStable();
    ctrl.expectNone('/api/auth/login');
    expect(f.componentInstance.form.touched).toBe(true);
  });

  it('submits credentials, navigates to /chat on success and shows the server error on failure', async () => {
    const ctrl = setup();
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const f = TestBed.createComponent(Login);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    type(el, 'input[formcontrolname=emailOrUserName]', 'alice');
    type(el, 'input[formcontrolname=password]', 'Passw0rd!');
    f.componentInstance.submit();
    const r = ctrl.expectOne('/api/auth/login');
    expect(r.request.body).toEqual({ emailOrUserName: 'alice', password: 'Passw0rd!' });
    r.flush({ title: 'Invalid credentials.' }, { status: 401, statusText: 'Unauthorized' });
    await f.whenStable();
    f.detectChanges();
    expect(el.querySelector('.error')?.textContent).toContain('Invalid credentials.');
    expect(f.componentInstance.loading()).toBe(false);

    f.componentInstance.submit();
    ctrl.expectOne('/api/auth/login').flush({ user: { id: '1' }, csrfToken: 'x' });
    expect(nav).toHaveBeenCalledWith('/chat');
  });
});

describe('Register page', () => {
  it('validators: strong password and matching confirmation', () => {
    expect(strongPassword(new FormControl('password'))).toEqual({ weak: true });
    expect(strongPassword(new FormControl('Passw0rd'))).toBeNull();
    const g = new FormGroup({ password: new FormControl('a'), confirm: new FormControl('b') });
    expect(passwordsMatch(g)).toEqual({ mismatch: true });
  });

  it('blocks submit on invalid input and shows field errors returned by the server', async () => {
    const ctrl = setup();
    const f = TestBed.createComponent(Register);
    f.detectChanges();
    f.componentInstance.submit();
    ctrl.expectNone('/api/auth/register');

    f.componentInstance.form.setValue({ fullName: 'Alice A', displayName: '', userName: 'alice', email: 'a@x.io', password: 'Passw0rd!', confirm: 'Passw0rd!' });
    f.componentInstance.submit();
    const r = ctrl.expectOne('/api/auth/register');
    expect(r.request.body.confirm).toBeUndefined();
    expect(r.request.body.displayName).toBeNull();
    r.flush({ title: 'Validation failed', errors: { UserName: ['Username already taken.'] } }, { status: 400, statusText: 'Bad Request' });
    await f.whenStable();
    expect(f.componentInstance.server()['userName']).toBe('Username already taken.');
    expect(f.componentInstance.error()).toContain('already taken');
  });
});
