import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import { Conversation, UserSummary } from '../../core/models/models';
import { AuthService } from '../../core/services/auth.service';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { UserService } from '../../core/services/user.service';
import { errorMessage } from '../../core/util/http-utils';
import { Avatar } from '../../shared/components/avatar';
import { ChatTimePipe } from '../../shared/pipes/pipes';
import { CreateGroupDialog } from '../groups/create-group-dialog';
import { ProfileDialog } from '../profile/profile-dialog';
import { NewChatDialog } from '../users/new-chat-dialog';

@Component({
  selector: 'app-conversation-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, MatIconModule, MatButtonModule, MatMenuModule, MatTooltipModule, Avatar, ChatTimePipe],
  template: `
    <header>
      <button type="button" class="me" (click)="openProfile()" matTooltip="Profile & settings" aria-label="Open profile settings">
        <app-avatar [name]="auth.user()?.displayName ?? ''" [src]="auth.user()?.profilePicture" [size]="40" />
      </button>
      <span class="title">Chats</span>
      <span class="spacer"></span>
      <button mat-icon-button (click)="newChat()" matTooltip="New chat" aria-label="New chat"><mat-icon>chat</mat-icon></button>
      <button mat-icon-button (click)="newGroup()" matTooltip="New group" aria-label="New group"><mat-icon>group_add</mat-icon></button>
      <button mat-icon-button [matMenuTriggerFor]="menu" aria-label="Menu"><mat-icon>more_vert</mat-icon></button>
      <mat-menu #menu="matMenu">
        <button mat-menu-item (click)="openProfile()"><mat-icon>person</mat-icon>Profile & settings</button>
        <button mat-menu-item (click)="logout()"><mat-icon>logout</mat-icon>Sign out</button>
      </mat-menu>
    </header>

    <div class="search">
      <span class="material-icons">search</span>
      <input type="search" placeholder="Search chats or find people" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search conversations and users" />
      @if (query()) { <button type="button" class="clear" (click)="query.set('')" aria-label="Clear search"><span class="material-icons">close</span></button> }
    </div>

    <div class="list">
      @if (store.conversationsLoading()) {
        @for (i of [1, 2, 3, 4, 5, 6]; track i) {
          <div class="item"><div class="skeleton circle"></div><div class="grow"><div class="skeleton l1"></div><div class="skeleton l2"></div></div></div>
        }
      } @else if (store.conversationsError()) {
        <div class="state"><span class="material-icons">error_outline</span><p>{{ store.conversationsError() }}</p><button mat-stroked-button (click)="store.loadConversations()">Retry</button></div>
      } @else {
        @for (c of filtered(); track c.id) {
          <a class="item" [routerLink]="['/chat', c.id]" routerLinkActive="active">
            <app-avatar [name]="c.name ?? ''" [src]="c.picture" [size]="48" [isGroup]="c.isGroup" [online]="!c.isGroup && !!c.otherUserId && store.isOnline(c.otherUserId)" />
            <div class="grow">
              <div class="line1">
                <span class="name">{{ c.name }}</span>
                <span class="time" [class.unread]="c.unreadCount > 0">{{ (c.lastMessage?.createdAt ?? c.updatedAt) | chatTime }}</span>
              </div>
              <div class="line2">
                <span class="preview" [class.typing]="typingIn(c)">{{ preview(c) }}</span>
                @if (c.isMuted) { <span class="material-icons muted" aria-label="Muted">volume_off</span> }
                @if (c.unreadCount > 0) { <span class="badge" [class.mutedbadge]="c.isMuted">{{ c.unreadCount > 99 ? '99+' : c.unreadCount }}</span> }
              </div>
            </div>
          </a>
        } @empty {
          @if (!query()) {
            <div class="state"><span class="material-icons big">chat_bubble_outline</span><p>No conversations yet.</p><button mat-flat-button (click)="newChat()">Start a chat</button></div>
          } @else if (userResults().length === 0) {
            <div class="state small"><p>No chats match "{{ query() }}".</p></div>
          }
        }
        @if (query().trim().length >= 2) {
          <div class="section">People</div>
          @for (u of userResults(); track u.id) {
            <button type="button" class="item" (click)="startChat(u)">
              <app-avatar [name]="u.displayName" [src]="u.profilePicture" [size]="48" [online]="store.isOnline(u.id)" />
              <div class="grow"><div class="name">{{ u.displayName }}</div><div class="preview">&#64;{{ u.userName }}</div></div>
            </button>
          } @empty { @if (!searching()) { <div class="state small"><p>No people found.</p></div> } }
        }
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; background: var(--surface); }
    header { display: flex; align-items: center; gap: 4px; padding: 10px 12px; background: var(--panel); height: 60px; flex: none; }
    .me { border: 0; background: none; padding: 0; cursor: pointer; border-radius: 50%; display: grid; }
    .title { font-size: 20px; font-weight: 600; margin-left: 8px; } .spacer { flex: 1; }
    .search { display: flex; align-items: center; gap: 8px; margin: 8px 12px; padding: 0 12px; height: 38px; background: var(--panel); border-radius: 8px; flex: none; }
    .search input { flex: 1; border: 0; background: none; outline: none; font: inherit; min-width: 0; }
    .search .material-icons { color: var(--text-2); font-size: 20px; }
    .clear { border: 0; background: none; padding: 0; cursor: pointer; display: grid; }
    .list { flex: 1; overflow-y: auto; min-height: 0; }
    .item { display: flex; align-items: center; gap: 12px; padding: 10px 14px; width: 100%; border: 0; background: none; text-align: left; text-decoration: none; color: inherit; cursor: pointer; border-bottom: 1px solid transparent; font: inherit; }
    .item:hover { background: var(--panel); } .item.active { background: #e4e8ea; }
    .grow { flex: 1; min-width: 0; }
    .line1, .line2 { display: flex; align-items: center; gap: 6px; }
    .line1 { justify-content: space-between; }
    .name { font-weight: 500; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .time { font-size: 12px; color: var(--text-2); flex: none; } .time.unread { color: #1fa855; font-weight: 500; }
    .preview { flex: 1; min-width: 0; font-size: 14px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .preview.typing { color: #1fa855; font-style: italic; }
    .badge { background: var(--unread); color: #fff; border-radius: 12px; min-width: 20px; height: 20px; padding: 0 6px; font-size: 12px; font-weight: 600; display: grid; place-items: center; flex: none; }
    .badge.mutedbadge { background: #8696a0; }
    .muted { font-size: 16px; color: var(--text-2); }
    .section { padding: 12px 16px 4px; font-size: 13px; color: var(--brand); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
    .state { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 40px 24px; color: var(--text-2); text-align: center; }
    .state.small { padding: 16px; } .state .big { font-size: 56px; opacity: .6; }
    .circle { width: 48px; height: 48px; border-radius: 50%; flex: none; }
    .l1 { height: 14px; width: 60%; margin-bottom: 8px; } .l2 { height: 12px; width: 85%; }
  `,
})
export class ConversationSidebar {
  readonly store = inject(ChatStore);
  readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly users = inject(UserService);
  private readonly convApi = inject(ConversationService);
  private readonly notify = inject(NotificationService);

  readonly query = signal('');
  readonly searching = signal(false);

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.store.conversations();
    return q ? all.filter((c) => (c.name ?? '').toLowerCase().includes(q)) : all;
  });

  readonly userResults = toSignal(
    toObservable(this.query).pipe(
      debounceTime(300), distinctUntilChanged(),
      switchMap((q) => {
        const t = q.trim();
        if (t.length < 2) { this.searching.set(false); return of([] as UserSummary[]); }
        this.searching.set(true);
        return this.users.search(t).pipe(catchError(() => of([] as UserSummary[])));
      }),
    ),
    { initialValue: [] as UserSummary[] },
  );

  typingIn(c: Conversation) { return this.store.typingNames(c.id).length > 0; }

  preview(c: Conversation): string {
    const typing = this.store.typingNames(c.id);
    if (typing.length) return c.isGroup ? `${typing[0]} is typing…` : 'typing…';
    const lm = c.lastMessage;
    if (!lm) return 'No messages yet';
    if (lm.isDeleted) return '🚫 This message was deleted';
    const prefix = lm.senderId === this.store.meId() ? 'You: ' : c.isGroup && lm.senderName ? `${lm.senderName}: ` : '';
    return prefix + (lm.preview ?? 'Message');
  }

  newChat() { this.dialog.open(NewChatDialog, { autoFocus: false }).afterClosed().subscribe((c?: Conversation) => { if (c) void this.router.navigate(['/chat', c.id]); }); }
  newGroup() { this.dialog.open(CreateGroupDialog, { autoFocus: false }).afterClosed().subscribe((c?: Conversation) => { if (c) void this.router.navigate(['/chat', c.id]); }); }
  openProfile() { this.dialog.open(ProfileDialog, { autoFocus: false }); }
  logout() { this.auth.logout().subscribe({ error: () => undefined }); }

  startChat(u: UserSummary) {
    this.convApi.getOrCreatePrivate(u.id).subscribe({
      next: (c) => { this.store.upsertConversation(c); this.query.set(''); void this.router.navigate(['/chat', c.id]); },
      error: (e) => this.notify.error(errorMessage(e, 'Could not start the chat.')),
    });
  }
}
