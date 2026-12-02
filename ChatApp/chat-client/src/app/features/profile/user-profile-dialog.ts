import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { UserProfile } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { UserService } from '../../core/services/user.service';
import { errorMessage } from '../../core/util/http-utils';
import { Avatar } from '../../shared/components/avatar';
import { LastSeenPipe } from '../../shared/pipes/pipes';

@Component({
  selector: 'app-user-profile-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule, Avatar, DatePipe, LastSeenPipe],
  template: `
    <mat-dialog-content>
      @if (profile(); as p) {
        <div class="box">
          <app-avatar [name]="p.displayName" [src]="p.profilePicture" [size]="112" [online]="online()" />
          <h2>{{ p.displayName }}</h2>
          <div class="muted">&#64;{{ p.userName }}</div>
          <div class="presence" [class.on]="online()">{{ online() ? 'online' : (p.lastSeen | lastSeen) }}</div>
          @if (p.bio) { <p class="bio">{{ p.bio }}</p> }
          <div class="muted small">Joined {{ p.createdAt | date: 'mediumDate' }}</div>
        </div>
      } @else if (error()) { <div class="box">{{ error() }}</div> } @else { <div class="box"><mat-spinner diameter="32" /></div> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Close</button>
      @if (profile() && profile()!.id !== store.meId()) { <button mat-flat-button (click)="message()">Message</button> }
    </mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content { min-width: min(340px, 80vw); }
    .box { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 0; text-align: center; }
    h2 { margin: 12px 0 0; }
    .muted { color: var(--text-2); } .small { font-size: 12px; margin-top: 8px; }
    .presence { font-size: 13px; color: var(--text-2); } .presence.on { color: #1fa855; }
    .bio { margin: 12px 0 0; white-space: pre-wrap; }
  `,
})
export class UserProfileDialog {
  private readonly data = inject<{ userId: string }>(MAT_DIALOG_DATA);
  private readonly users = inject(UserService);
  private readonly api = inject(ConversationService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly ref = inject(MatDialogRef<UserProfileDialog>);
  readonly store = inject(ChatStore);
  readonly profile = signal<UserProfile | null>(null);
  readonly error = signal<string | null>(null);
  readonly online = () => this.store.isOnline(this.data.userId);

  constructor() {
    this.users.get(this.data.userId).subscribe({
      next: (p) => this.profile.set(p),
      error: (e) => this.error.set(errorMessage(e, 'Could not load the profile.')),
    });
  }

  message() {
    this.api.getOrCreatePrivate(this.data.userId).subscribe({
      next: (c) => { this.store.upsertConversation(c); this.ref.close(); void this.router.navigate(['/chat', c.id]); },
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }
}
