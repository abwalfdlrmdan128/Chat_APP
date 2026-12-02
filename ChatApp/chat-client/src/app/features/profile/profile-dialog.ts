import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { UserService } from '../../core/services/user.service';
import { errorMessage } from '../../core/util/http-utils';
import { Avatar } from '../../shared/components/avatar';
import { strongPassword } from '../auth/register';

const match = (g: AbstractControl): ValidationErrors | null =>
  g.get('newPassword')?.value && g.get('confirm')?.value && g.get('newPassword')?.value !== g.get('confirm')?.value ? { mismatch: true } : null;

@Component({
  selector: 'app-profile-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, MatTabsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressBarModule, Avatar],
  template: `
    <h2 mat-dialog-title>Settings</h2>
    <mat-dialog-content>
      @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
      <mat-tab-group>
        <mat-tab label="Profile">
          <div class="tab">
            <div class="pic">
              <app-avatar [name]="user()!.displayName" [src]="user()!.profilePicture" [size]="96" />
              <button mat-stroked-button type="button" (click)="file.click()" [disabled]="busy()">Change photo</button>
              <input #file type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" (change)="upload($event)" />
            </div>
            <form [formGroup]="profile" (ngSubmit)="saveProfile()">
              <mat-form-field appearance="outline"><mat-label>Full name</mat-label><input matInput formControlName="fullName" maxlength="100" />
                @if (profile.controls.fullName.invalid) { <mat-error>Required</mat-error> }</mat-form-field>
              <mat-form-field appearance="outline"><mat-label>Display name</mat-label><input matInput formControlName="displayName" maxlength="50" />
                @if (profile.controls.displayName.invalid) { <mat-error>Required (max 50)</mat-error> }</mat-form-field>
              <mat-form-field appearance="outline"><mat-label>About</mat-label><textarea matInput rows="3" formControlName="bio" maxlength="500"></textarea></mat-form-field>
              <p class="muted">&#64;{{ user()!.userName }} · {{ user()!.email }}</p>
              <button mat-flat-button type="submit" [disabled]="busy() || profile.invalid || profile.pristine">Save changes</button>
            </form>
          </div>
        </mat-tab>
        <mat-tab label="Security">
          <form class="tab" [formGroup]="password" (ngSubmit)="changePassword()">
            <mat-form-field appearance="outline"><mat-label>Current password</mat-label><input matInput type="password" formControlName="currentPassword" autocomplete="current-password" /></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>New password</mat-label><input matInput type="password" formControlName="newPassword" autocomplete="new-password" />
              @if (password.controls.newPassword.touched && password.controls.newPassword.invalid) { <mat-error>8+ characters with upper, lower case and a digit</mat-error> }</mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Confirm new password</mat-label><input matInput type="password" formControlName="confirm" autocomplete="new-password" />
              @if (password.touched && password.hasError('mismatch')) { <mat-error>Passwords do not match</mat-error> }</mat-form-field>
            @if (pwError()) { <div class="error">{{ pwError() }}</div> }
            <button mat-flat-button type="submit" [disabled]="busy() || password.invalid">Change password</button>
          </form>
        </mat-tab>
      </mat-tab-group>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button color="warn" (click)="logout()">Sign out</button>
      <button mat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content { min-width: min(440px, 82vw); }
    .tab { display: flex; flex-direction: column; gap: 4px; padding: 16px 4px 4px; }
    form { display: flex; flex-direction: column; }
    .pic { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-bottom: 16px; }
    .muted { color: var(--text-2); font-size: 13px; margin: 0 0 12px; }
    .error { background: #fdecea; color: #b3261e; border-radius: 8px; padding: 8px 12px; margin-bottom: 8px; font-size: 14px; }
  `,
})
export class ProfileDialog {
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserService);
  private readonly notify = inject(NotificationService);
  private readonly ref = inject(MatDialogRef<ProfileDialog>);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly user = this.auth.user;
  readonly busy = signal(false);
  readonly pwError = signal<string | null>(null);

  readonly profile = this.fb.group({
    fullName: [this.user()?.fullName ?? '', [Validators.required, Validators.maxLength(100)]],
    displayName: [this.user()?.displayName ?? '', [Validators.required, Validators.maxLength(50)]],
    bio: [this.user()?.bio ?? '', [Validators.maxLength(500)]],
  });
  readonly password = this.fb.group(
    { currentPassword: ['', Validators.required], newPassword: ['', [Validators.required, Validators.minLength(8), strongPassword]], confirm: ['', Validators.required] },
    { validators: match },
  );

  saveProfile() {
    if (this.profile.invalid) return;
    this.busy.set(true);
    this.users.updateProfile(this.profile.getRawValue()).subscribe({
      next: () => { this.busy.set(false); this.profile.markAsPristine(); this.notify.success('Profile updated.'); },
      error: (e) => { this.busy.set(false); this.notify.error(errorMessage(e)); },
    });
  }

  upload(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024) { this.notify.error('Choose an image up to 5 MB.'); return; }
    this.busy.set(true);
    this.users.uploadProfilePicture(f).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Photo updated.'); },
      error: (e) => { this.busy.set(false); this.notify.error(errorMessage(e)); },
    });
  }

  changePassword() {
    if (this.password.invalid) { this.password.markAllAsTouched(); return; }
    this.busy.set(true);
    this.pwError.set(null);
    const { currentPassword, newPassword } = this.password.getRawValue();
    this.auth.changePassword({ currentPassword, newPassword }).subscribe({
      next: () => { this.busy.set(false); this.password.reset(); this.notify.success('Password changed.'); },
      error: (e) => { this.busy.set(false); this.pwError.set(errorMessage(e, 'Could not change the password.')); },
    });
  }

  logout() {
    this.ref.close();
    this.auth.logout().subscribe({ error: () => undefined });
  }
}
