import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Conversation, UserSummary } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { errorMessage } from '../../core/util/http-utils';
import { UserPicker } from '../users/user-picker';

@Component({
  selector: 'app-add-members-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule, UserPicker],
  template: `
    <h2 mat-dialog-title>Add members</h2>
    <mat-dialog-content>
      @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
      <app-user-picker [multiple]="true" [excludeIds]="existing" [(selected)]="selected" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-flat-button (click)="add()" [disabled]="busy() || selected().length === 0">Add ({{ selected().length }})</button>
    </mat-dialog-actions>
  `,
  styles: `mat-dialog-content { min-width: min(420px, 80vw); }`,
})
export class AddMembersDialog {
  private readonly data = inject<{ conversation: Conversation }>(MAT_DIALOG_DATA);
  private readonly api = inject(ConversationService);
  private readonly store = inject(ChatStore);
  private readonly notify = inject(NotificationService);
  private readonly ref = inject<MatDialogRef<AddMembersDialog, Conversation>>(MatDialogRef);
  readonly existing = this.data.conversation.members.map((m) => m.userId);
  readonly selected = signal<UserSummary[]>([]);
  readonly busy = signal(false);

  add() {
    this.busy.set(true);
    this.api.addMembers(this.data.conversation.id, this.selected().map((u) => u.id)).subscribe({
      next: (c) => { this.store.upsertConversation(c); this.notify.success('Members added.'); this.ref.close(c); },
      error: (e) => { this.busy.set(false); this.notify.error(errorMessage(e, 'Could not add members.')); },
    });
  }
}
