import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { errorMessage } from '../../core/util/http-utils';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  styleUrl: './auth.scss',
  template: `
    <div class="auth-page">
      <div class="card">
        <div class="brand"><span class="material-icons">forum</span><span class="name">ChatApp</span></div>
        <h1>Welcome back</h1>
        <p class="sub">Sign in to continue chatting.</p>
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <mat-form-field appearance="outline">
            <mat-label>E-mail or user name</mat-label>
            <input matInput formControlName="emailOrUserName" autocomplete="username" />
            @if (form.controls.emailOrUserName.touched && form.controls.emailOrUserName.hasError('required')) { <mat-error>This field is required</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Password</mat-label>
            <input matInput [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" />
            <button mat-icon-button matSuffix type="button" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
              <mat-icon>{{ show() ? 'visibility_off' : 'visibility' }}</mat-icon>
            </button>
            @if (form.controls.password.touched && form.controls.password.hasError('required')) { <mat-error>Password is required</mat-error> }
          </mat-form-field>
          <button mat-flat-button type="submit" [disabled]="loading()">
            @if (loading()) { <mat-spinner class="spin" diameter="20" /> } Sign in
          </button>
        </form>
        <div class="switch">New here? <a routerLink="/register">Create an account</a></div>
      </div>
    </div>
  `,
})
export class Login {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly form = this.fb.group({
    emailOrUserName: ['', [Validators.required, Validators.maxLength(256)]],
    password: ['', [Validators.required]],
  });
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);

  submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.loading.set(true);
    this.error.set(null);
    this.auth.login(this.form.getRawValue()).subscribe({
      next: () => {
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        void this.router.navigateByUrl(returnUrl && returnUrl.startsWith('/') ? returnUrl : '/chat');
      },
      error: (e) => { this.loading.set(false); this.error.set(errorMessage(e, 'Could not sign in.')); },
    });
  }
}
