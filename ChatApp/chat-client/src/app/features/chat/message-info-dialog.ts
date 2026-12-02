import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Conversation, Message, ReadReceipt } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { MessageService } from '../../core/services/message.service';
import { Avatar } from '../../shared/components/avatar';

@Component({
  selector: 'app-message-info-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule, Avatar, DatePipe],
  template: `
    <h2 mat-dialog-title>Message info</h2>
    <mat-dialog-content>
      <div class="preview">{{ data.message.content || '📎 Attachment' }}</div>
      @if (loading()) { <mat-spinner diameter="28" /> }
      @for (r of rows(); track r.userId) {
        <div class="row">
          <app-avatar [name]="r.name" [src]="r.picture" [size]="36" />
          <div class="meta"><span class="name">{{ r.name }}</span>
            <span class="sub">{{ r.status }}@if (r.readAt) { · {{ r.readAt | date: 'short' }} }</span></div>
          <span class="material-icons tick" [class.read]="r.status === 'Read'">{{ r.status === 'Sent' ? 'done' : 'done_all' }}</span>
        </div>
      } @empty { @if (!loading()) { <p class="sub">No other members.</p> } }
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content { min-width: min(380px, 80vw); }
    .preview { background: var(--bubble-out); border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 120px; overflow: auto; }
    .row { display: flex; align-items: center; gap: 12px; padding: 6px 0; } .meta { flex: 1; display: flex; flex-direction: column; }
    .sub { color: var(--text-2); font-size: 13px; } .tick { color: #8696a0; font-size: 18px; } .tick.read { color: var(--tick-read); }
  `,
})
export class MessageInfoDialog {
  readonly data = inject<{ message: Message; conversation: Conversation }>(MAT_DIALOG_DATA);
  private readonly store = inject(ChatStore);
  private readonly api = inject(MessageService);
  readonly receipts = signal<ReadReceipt[]>([]);
  readonly loading = signal(true);

  readonly rows = computed(() => {
    const id = this.data.message.id;
    const conv = this.store.conversations().find((c) => c.id === this.data.conversation.id) ?? this.data.conversation;
    return conv.members.filter((m) => m.userId !== this.data.message.senderId).map((m) => {
      const readAt = this.receipts().find((r) => r.userId === m.userId)?.readAt ?? null;
      const status = (m.lastReadMessageId ?? 0) >= id ? 'Read' : Math.max(m.lastDeliveredMessageId ?? 0, m.lastReadMessageId ?? 0) >= id ? 'Delivered' : 'Sent';
      return { userId: m.userId, name: m.displayName, picture: m.profilePicture, status, readAt };
    });
  });

  constructor() {
    this.api.receipts(this.data.message.id).subscribe({
      next: (r) => { this.receipts.set(r); this.loading.set(false); },
      error: () => this.loading.set(false),
    });
  }
}
