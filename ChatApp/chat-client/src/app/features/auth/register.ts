import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { errorMessage, fieldErrors } from '../../core/util/http-utils';

export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const p = group.get('password')?.value;
  const c = group.get('confirm')?.value;
  return p && c && p !== c ? { mismatch: true } : null;
}

/** Mirrors the server's Identity policy: 8+ chars with a digit, a lower- and an upper-case letter. */
export function strongPassword(c: AbstractControl): ValidationErrors | null {
  const v = (c.value as string) ?? '';
  return /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v) ? null : { weak: true };
}

@Component({
  selector: 'app-register',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  styleUrl: './auth.scss',
  template: `
    <div class="auth-page">
      <div class="card">
        <div class="brand"><span class="material-icons">forum</span><span class="name">ChatApp</span></div>
        <h1>Create your account</h1>
        <p class="sub">It only takes a minute.</p>
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="row">
            <mat-form-field appearance="outline">
              <mat-label>Full name</mat-label>
              <input matInput formControlName="fullName" autocomplete="name" />
              @if (c.fullName.touched && c.fullName.invalid) { <mat-error>{{ server()['fullName'] ?? 'Full name is required' }}</mat-error> }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Display name</mat-label>
              <input matInput formControlName="displayName" autocomplete="nickname" />
              @if (c.displayName.invalid) { <mat-error>Max 50 characters</mat-error> }
            </mat-form-field>
          </div>
          <mat-form-field appearance="outline">
            <mat-label>User name</mat-label>
            <input matInput formControlName="userName" autocomplete="username" />
            @if (c.userName.touched && c.userName.invalid) { <mat-error>3–30 characters: letters, digits, "_" or "."</mat-error> }
            @else if (server()['userName']) { <mat-error>{{ server()['userName'] }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>E-mail</mat-label>
            <input matInput type="email" formControlName="email" autocomplete="email" />
            @if (c.email.touched && c.email.invalid) { <mat-error>Enter a valid e-mail address</mat-error> }
            @else if (server()['email']) { <mat-error>{{ server()['email'] }}</mat-error> }
          </mat-form-field>
          <div class="row">
            <mat-form-field appearance="outline">
              <mat-label>Password</mat-label>
              <input matInput type="password" formControlName="password" autocomplete="new-password" />
              @if (c.password.touched && c.password.invalid) { <mat-error>8+ characters with upper, lower case and a digit</mat-error> }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Confirm password</mat-label>
              <input matInput type="password" formControlName="confirm" autocomplete="new-password" />
              @if (c.confirm.touched && form.hasError('mismatch')) { <mat-error>Passwords do not match</mat-error> }
            </mat-form-field>
          </div>
          <button mat-flat-button type="submit" [disabled]="loading()">
            @if (loading()) { <mat-spinner class="spin" diameter="20" /> } Create account
          </button>
        </form>
        <div class="switch">Already have an account? <a routerLink="/login">Sign in</a></div>
      </div>
    </div>
  `,
})
export class Register {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly form = this.fb.group(
    {
      fullName: ['', [Validators.required, Validators.maxLength(100)]],
      displayName: ['', [Validators.maxLength(50)]],
      userName: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(30), Validators.pattern(/^[a-zA-Z0-9_.]+$/)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(256)]],
      password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(100), strongPassword]],
      confirm: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );
  get c() { return this.form.controls; }
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly server = signal<Record<string, string>>({});

  submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const { confirm: _c, ...rest } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    this.server.set({});
    this.auth.register({ ...rest, displayName: rest.displayName || null }).subscribe({
      next: () => void this.router.navigateByUrl('/chat'),
      error: (e) => {
        this.loading.set(false);
        this.server.set(fieldErrors(e));
        this.error.set(errorMessage(e, 'Could not create the account.'));
      },
    });
  }
}
