import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router } from '@angular/router';
import { Conversation, ConversationMember, UserProfile } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { UserService } from '../../core/services/user.service';
import { errorMessage } from '../../core/util/http-utils';
import { Avatar } from '../../shared/components/avatar';
import { ConfirmDialog } from '../../shared/components/confirm-dialog';
import { LastSeenPipe } from '../../shared/pipes/pipes';
import { AddMembersDialog } from '../groups/add-members-dialog';
import { UserProfileDialog } from '../profile/user-profile-dialog';

@Component({
  selector: 'app-conversation-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DatePipe, MatIconModule, MatButtonModule, MatMenuModule, MatSlideToggleModule, MatProgressBarModule, Avatar, LastSeenPipe],
  template: `
    @let c = conversation();
    <header>
      <button mat-icon-button (click)="close.emit()" aria-label="Close details"><mat-icon>close</mat-icon></button>
      <span>{{ c.isGroup ? 'Group info' : 'Contact info' }}</span>
    </header>
    @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
    <div class="body">
      <section class="hero">
        <div class="pic">
          <app-avatar [name]="c.name ?? ''" [src]="c.picture" [size]="140" [isGroup]="c.isGroup" />
          @if (isAdmin()) {
            <button type="button" class="camera" (click)="file.click()" aria-label="Change group picture"><span class="material-icons">photo_camera</span></button>
            <input #file type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" (change)="uploadPicture($event)" />
          }
        </div>
        @if (c.isGroup && editingName()) {
          <div class="rename"><input [(ngModel)]="nameDraft" maxlength="100" (keydown.enter)="saveName()" (keydown.escape)="editingName.set(false)" aria-label="Group name" />
            <button mat-icon-button (click)="saveName()" aria-label="Save name"><mat-icon>check</mat-icon></button></div>
        } @else {
          <h2>{{ c.name }} @if (isAdmin() && c.isGroup) { <button mat-icon-button (click)="startRename()" aria-label="Rename group"><mat-icon>edit</mat-icon></button> }</h2>
        }
        @if (c.isGroup) { <div class="muted">Group · {{ c.members.length }} members</div> }
        @else if (profile(); as p) {
          <div class="muted">&#64;{{ p.userName }}</div>
          <div class="presence" [class.on]="online()">{{ online() ? 'online' : (other()?.lastSeen ?? p.lastSeen) | lastSeen }}</div>
        }
      </section>

      @if (!c.isGroup && profile(); as p) {
        <section class="card">
          <div class="label">About</div>
          <div>{{ p.bio || 'No bio yet.' }}</div>
          <div class="label mt">Full name</div><div>{{ p.fullName }}</div>
          <div class="label mt">Joined</div><div>{{ p.createdAt | date: 'mediumDate' }}</div>
        </section>
      }

      <section class="card toggle"><span>Mute notifications</span><mat-slide-toggle [checked]="c.isMuted" (change)="mute($event.checked)" aria-label="Mute notifications" /></section>

      @if (c.isGroup) {
        <section class="card">
          <div class="label">{{ c.members.length }} members</div>
          @if (isAdmin()) {
            <button type="button" class="member add" (click)="addMembers()"><span class="circle"><span class="material-icons">person_add</span></span> Add members</button>
          }
          @for (m of sortedMembers(); track m.userId) {
            <div class="member">
              <button type="button" class="open" (click)="openProfile(m)" [attr.aria-label]="'View profile of ' + m.displayName">
                <app-avatar [name]="m.displayName" [src]="m.profilePicture" [size]="40" [online]="store.isOnline(m.userId) && m.userId !== store.meId()" />
                <span class="mm"><span class="mn">{{ m.userId === store.meId() ? 'You' : m.displayName }}</span><span class="ms">&#64;{{ m.userName }}</span></span>
              </button>
              @if (m.role === 'Admin') { <span class="tag">Admin</span> }
              @if (isAdmin() && m.userId !== store.meId()) {
                <button mat-icon-button [matMenuTriggerFor]="mm" aria-label="Member actions"><mat-icon>more_vert</mat-icon></button>
                <mat-menu #mm="matMenu">
                  @if (m.role === 'Member') { <button mat-menu-item (click)="setRole(m, 'Admin')"><mat-icon>shield</mat-icon>Make admin</button> }
                  @else { <button mat-menu-item (click)="setRole(m, 'Member')"><mat-icon>remove_moderator</mat-icon>Remove admin</button> }
                  <button mat-menu-item (click)="removeMember(m)"><mat-icon>person_remove</mat-icon>Remove from group</button>
                </mat-menu>
              }
            </div>
          }
        </section>
        <section class="card"><button mat-button class="danger" (click)="leave()"><mat-icon>logout</mat-icon> Leave group</button></section>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; background: var(--panel); }
    header { display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 12px; background: var(--surface); flex: none; font-weight: 500; }
    .body { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .hero, .card { background: var(--surface); padding: 16px 20px; }
    .hero { display: flex; flex-direction: column; align-items: center; gap: 2px; padding-top: 24px; }
    .pic { position: relative; } .camera { position: absolute; right: 0; bottom: 4px; width: 38px; height: 38px; border-radius: 50%; border: 0; background: var(--brand); color: #fff; cursor: pointer; display: grid; place-items: center; }
    h2 { margin: 12px 0 0; font-weight: 400; display: flex; align-items: center; gap: 4px; text-align: center; overflow-wrap: anywhere; }
    .rename { display: flex; align-items: center; gap: 4px; margin-top: 12px; border-bottom: 2px solid var(--brand); } .rename input { border: 0; outline: none; font: inherit; font-size: 18px; width: 220px; background: none; }
    .muted { color: var(--text-2); } .presence { font-size: 13px; color: var(--text-2); } .presence.on { color: #1fa855; }
    .label { font-size: 13px; color: var(--text-2); margin-bottom: 4px; } .mt { margin-top: 12px; }
    .toggle { display: flex; justify-content: space-between; align-items: center; }
    .member { display: flex; align-items: center; gap: 4px; padding: 4px 0; }
    .member .open { flex: 1; display: flex; align-items: center; gap: 12px; border: 0; background: none; padding: 4px 0; cursor: pointer; text-align: left; font: inherit; min-width: 0; }
    .mm { display: flex; flex-direction: column; min-width: 0; } .mn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .ms { font-size: 12px; color: var(--text-2); }
    .tag { font-size: 12px; color: var(--brand); border: 1px solid var(--brand); border-radius: 4px; padding: 0 6px; }
    .add { border: 0; background: none; gap: 12px; cursor: pointer; font: inherit; color: var(--brand); width: 100%; padding: 4px 0; }
    .circle { width: 40px; height: 40px; border-radius: 50%; background: var(--brand); color: #fff; display: grid; place-items: center; }
    .danger { color: #d32f2f; }
  `,
})
export class ConversationDetails {
  readonly store = inject(ChatStore);
  private readonly api = inject(ConversationService);
  private readonly users = inject(UserService);
  private readonly dialog = inject(MatDialog);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  readonly conversation = input.required<Conversation>();
  readonly close = output<void>();

  readonly busy = signal(false);
  readonly profile = signal<UserProfile | null>(null);
  readonly editingName = signal(false);
  nameDraft = '';

  readonly isAdmin = computed(() => this.conversation().isGroup && this.conversation().myRole === 'Admin');
  readonly other = computed(() => this.conversation().members.find((m) => m.userId !== this.store.meId()) ?? null);
  readonly online = computed(() => { const o = this.conversation().otherUserId; return !!o && this.store.isOnline(o); });
  readonly sortedMembers = computed(() =>
    [...this.conversation().members].sort((a, b) => (a.userId === this.store.meId() ? -1 : b.userId === this.store.meId() ? 1 : a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === 'Admin' ? -1 : 1)));

  constructor() {
    // Private chat: load the other person's full profile.
    effect(() => {
      const c = this.conversation();
      untracked(() => {
        this.profile.set(null);
        if (!c.isGroup && c.otherUserId) this.users.get(c.otherUserId).subscribe({ next: (p) => this.profile.set(p), error: () => undefined });
      });
    });
  }

  private run<T>(obs: import('rxjs').Observable<T>, ok: (r: T) => void, fail = 'Something went wrong.') {
    this.busy.set(true);
    obs.subscribe({ next: (r) => { this.busy.set(false); ok(r); }, error: (e) => { this.busy.set(false); this.notify.error(errorMessage(e, fail)); } });
  }

  startRename() { this.nameDraft = this.conversation().name ?? ''; this.editingName.set(true); }
  saveName() {
    const name = this.nameDraft.trim();
    if (!name) return;
    if (name === this.conversation().name) { this.editingName.set(false); return; }
    this.run(this.api.rename(this.conversation().id, name), (c) => { this.store.upsertConversation(c); this.editingName.set(false); this.notify.success('Group renamed.'); }, 'Could not rename the group.');
  }

  uploadPicture(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024) { this.notify.error('Choose an image up to 5 MB.'); return; }
    this.run(this.api.uploadPicture(this.conversation().id, f), (c) => { this.store.upsertConversation(c); this.notify.success('Group picture updated.'); }, 'Could not upload the picture.');
  }

  mute(isMuted: boolean) {
    const id = this.conversation().id;
    this.api.mute(id, isMuted).subscribe({
      next: () => this.store.conversations.update((l) => l.map((c) => (c.id === id ? { ...c, isMuted } : c))),
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }

  addMembers() { this.dialog.open(AddMembersDialog, { data: { conversation: this.conversation() }, autoFocus: false }); }
  openProfile(m: ConversationMember) { this.dialog.open(UserProfileDialog, { data: { userId: m.userId }, autoFocus: false }); }

  setRole(m: ConversationMember, role: 'Admin' | 'Member') {
    this.run(this.api.setRole(this.conversation().id, m.userId, role), (c) => this.store.upsertConversation(c), 'Could not change the role.');
  }

  removeMember(m: ConversationMember) {
    this.dialog.open(ConfirmDialog, { data: { title: 'Remove member', message: `Remove ${m.displayName} from this group?`, confirmText: 'Remove', danger: true } }).afterClosed().subscribe((ok) => {
      if (!ok) return;
      const id = this.conversation().id;
      this.run(this.api.removeMember(id, m.userId), () => {
        this.store.conversations.update((l) => l.map((c) => (c.id === id ? { ...c, members: c.members.filter((x) => x.userId !== m.userId) } : c)));
        this.notify.success(`${m.displayName} was removed.`);
      }, 'Could not remove the member.');
    });
  }

  leave() {
    this.dialog.open(ConfirmDialog, { data: { title: 'Leave group', message: 'You will no longer receive messages from this group.', confirmText: 'Leave', danger: true } }).afterClosed().subscribe((ok) => {
      if (!ok) return;
      const id = this.conversation().id;
      this.run(this.api.leave(id), () => { this.store.removeConversation(id); void this.router.navigate(['/chat']); }, 'Could not leave the group.');
    });
  }
}
