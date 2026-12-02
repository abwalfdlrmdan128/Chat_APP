import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Conversation, UserSummary } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { errorMessage } from '../../core/util/http-utils';
import { UserPicker } from './user-picker';

@Component({
  selector: 'app-new-chat-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule, UserPicker],
  template: `
    <h2 mat-dialog-title>New chat</h2>
    <mat-dialog-content>
      @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
      <app-user-picker [excludeIds]="[store.meId()]" (picked)="start($event)" />
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Cancel</button></mat-dialog-actions>
  `,
  styles: `mat-dialog-content { min-width: min(420px, 80vw); }`,
})
export class NewChatDialog {
  readonly store = inject(ChatStore);
  private readonly api = inject(ConversationService);
  private readonly notify = inject(NotificationService);
  private readonly ref = inject<MatDialogRef<NewChatDialog, Conversation>>(MatDialogRef);
  readonly busy = signal(false);

  start(user: UserSummary) {
    if (this.busy()) return;
    this.busy.set(true);
    this.api.getOrCreatePrivate(user.id).subscribe({
      next: (c) => { this.store.upsertConversation(c); this.ref.close(c); },
      error: (e) => { this.busy.set(false); this.notify.error(errorMessage(e, 'Could not start the chat.')); },
    });
  }
}
