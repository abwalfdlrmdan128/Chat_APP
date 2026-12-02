import { ChangeDetectionStrategy, Component, ViewChild, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { Message } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { NotificationService } from '../../core/services/notification.service';
import { Avatar } from '../../shared/components/avatar';
import { ConfirmDialog } from '../../shared/components/confirm-dialog';
import { formatLastSeen } from '../../shared/pipes/pipes';
import { ConversationDetails } from './conversation-details';
import { MessageComposer } from './message-composer';
import { MessageInfoDialog } from './message-info-dialog';
import { MessageList } from './message-list';

@Component({
  selector: 'app-chat-window',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatIconModule, MatButtonModule, Avatar, MessageList, MessageComposer, ConversationDetails],
  template: `
    @if (conversation(); as c) {
      <div class="window" [class.with-details]="showDetails()">
        <section class="chat">
          <header>
            <a class="back" routerLink="/chat" aria-label="Back to conversations"><span class="material-icons">arrow_back</span></a>
            <button type="button" class="title" (click)="showDetails.set(!showDetails())" [attr.aria-label]="'Open details of ' + c.name">
              <app-avatar [name]="c.name ?? ''" [src]="c.picture" [size]="40" [isGroup]="c.isGroup" [online]="online()" />
              <span class="t">
                <span class="name">{{ c.name }}</span>
                <span class="sub" [class.typing]="typing().length > 0">{{ subtitle() }}</span>
              </span>
            </button>
            <button mat-icon-button (click)="showDetails.set(!showDetails())" aria-label="Toggle details"><mat-icon>{{ showDetails() ? 'close' : 'info' }}</mat-icon></button>
          </header>
          <app-message-list [conversation]="c"
            (reply)="startReply($event)" (edit)="startEdit($event)" (copy)="copy($event)" (info)="info($event)"
            (retry)="retry($event)" (react)="react($event)" (remove)="remove($event)" />
          <app-message-composer [conversationId]="c.id" [replyTo]="replyTo()" [editing]="editing()" (cancelReply)="replyTo.set(null)" (cancelEdit)="editing.set(null)" />
        </section>
        @if (showDetails()) {
          <aside class="details"><app-conversation-details [conversation]="c" (close)="showDetails.set(false)" /></aside>
        }
      </div>
    } @else if (store.conversationsLoading()) {
      <div class="center"><div class="skeleton" style="width:200px;height:20px"></div></div>
    } @else {
      <div class="center"><span class="material-icons big">search_off</span><p>This conversation does not exist or you are not a member.</p>
        <a mat-flat-button routerLink="/chat">Back to chats</a></div>
    }
  `,
  styles: `
    :host { display: block; height: 100%; }
    .window { height: 100%; display: grid; grid-template-columns: 1fr; } .window.with-details { grid-template-columns: 1fr 340px; }
    .chat { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; }
    header { display: flex; align-items: center; gap: 4px; height: 60px; padding: 0 8px 0 4px; background: var(--panel); flex: none; border-bottom: 1px solid var(--border); }
    .back { display: none; width: 40px; height: 40px; place-items: center; color: var(--text-2); text-decoration: none; }
    .title { flex: 1; display: flex; align-items: center; gap: 12px; border: 0; background: none; cursor: pointer; text-align: left; padding: 4px 8px; min-width: 0; font: inherit; border-radius: 8px; }
    .t { display: flex; flex-direction: column; min-width: 0; } .name { font-size: 16px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { font-size: 13px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .sub.typing { color: #1fa855; font-style: italic; }
    .details { border-left: 1px solid var(--border); min-height: 0; height: 100%; }
    .center { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--text-2); text-align: center; padding: 24px; } .big { font-size: 64px; opacity: .5; }
    @media (max-width: 767px) {
      .back { display: grid; }
      .window.with-details { grid-template-columns: 1fr; }
      .details { position: fixed; inset: 0; z-index: 30; border: 0; }
    }
  `,
})
export class ChatWindow {
  readonly store = inject(ChatStore);
  private readonly dialog = inject(MatDialog);
  private readonly clipboard = inject(Clipboard);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  /** Bound from the route parameter (withComponentInputBinding). */
  readonly conversationId = input.required<string>();

  readonly replyTo = signal<Message | null>(null);
  readonly editing = signal<Message | null>(null);
  readonly showDetails = signal(false);

  readonly conversation = computed(() => this.store.conversations().find((c) => c.id === this.conversationId()) ?? null);
  readonly typing = computed(() => this.store.typingNames(this.conversationId()));
  readonly online = computed(() => { const c = this.conversation(); return !!c && !c.isGroup && !!c.otherUserId && this.store.isOnline(c.otherUserId); });

  readonly subtitle = computed(() => {
    const c = this.conversation();
    if (!c) return '';
    const t = this.typing();
    if (t.length) return c.isGroup ? `${t.join(', ')} ${t.length > 1 ? 'are' : 'is'} typing…` : 'typing…';
    if (c.isGroup) return c.members.map((m) => (m.userId === this.store.meId() ? 'You' : m.displayName)).join(', ');
    if (this.online()) return 'online';
    const other = c.members.find((m) => m.userId !== this.store.meId());
    return formatLastSeen(other?.lastSeen);
  });

  constructor() {
    effect(() => {
      const id = this.conversationId();
      untracked(() => {
        this.replyTo.set(null);
        this.editing.set(null);
        void this.store.openConversation(id);
      });
    });
    // Leaving/removal from another place: go back to the list.
    effect(() => {
      if (!this.store.conversationsLoading() && !this.store.conversationsError() && !this.conversation() && this.store.conversations().length >= 0) {
        // keep the "not found" state visible; nothing to do
      }
    });
  }

  startReply(m: Message) { this.editing.set(null); this.replyTo.set(m); }
  startEdit(m: Message) { this.replyTo.set(null); this.editing.set(m); }
  copy(m: Message) { if (m.content && this.clipboard.copy(m.content)) this.notify.info('Copied to clipboard.'); }
  retry(m: Message) { void this.store.retry(m); }
  react(e: { message: Message; emoji: string }) { void this.store.react(e.message, e.emoji); }
  info(m: Message) { const c = this.conversation(); if (c) this.dialog.open(MessageInfoDialog, { data: { message: m, conversation: c }, autoFocus: false }); }

  remove(e: { message: Message; forEveryone: boolean }) {
    const m = e.message;
    if (m.failed) { this.store.discardFailed(m); return; }
    this.dialog.open(ConfirmDialog, {
      data: e.forEveryone
        ? { title: 'Delete for everyone?', message: 'This message will be removed for all members of the conversation.', confirmText: 'Delete for everyone', danger: true }
        : { title: 'Delete for me?', message: 'This message will be removed from your view only.', confirmText: 'Delete for me', danger: true },
    }).afterClosed().subscribe((ok) => {
      if (!ok) return;
      if (this.editing()?.id === m.id) this.editing.set(null);
      if (this.replyTo()?.id === m.id) this.replyTo.set(null);
      void this.store.remove(m, e.forEveryone);
    });
  }
}
