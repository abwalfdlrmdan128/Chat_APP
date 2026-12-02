import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Attachment, Conversation, Message } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { FileUploadService } from '../../core/services/file-upload.service';
import { ClockPipe, FileSizePipe } from '../../shared/pipes/pipes';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

@Component({
  selector: 'app-message-bubble',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, MatMenuModule, MatTooltipModule, ClockPipe, FileSizePipe],
  template: `
    @let m = message();
    <div class="wrap" [class.mine]="mine()" [attr.id]="'msg-' + m.id">
      <div class="bubble" [class.deleted]="m.isDeleted" [class.pending]="m.pending" [class.hasMedia]="media().length > 0">
        @if (!m.isDeleted) {
          <button type="button" class="menu-btn" [matMenuTriggerFor]="menu" aria-label="Message actions"><span class="material-icons">expand_more</span></button>
        }
        @if (showSender() && !mine() && !m.isDeleted) { <div class="sender" [style.color]="senderColor()">{{ m.senderName }}</div> }

        @if (m.replyTo; as r) {
          <button type="button" class="reply" (click)="jump.emit(r.id)">
            <span class="rname">{{ r.senderId === store.meId() ? 'You' : r.senderName }}</span>
            <span class="rtext">{{ r.isDeleted ? '🚫 This message was deleted' : (r.content || typeLabel(r.messageType)) }}</span>
          </button>
        }

        @if (m.isDeleted) {
          <div class="text"><span class="material-icons ico">block</span> This message was deleted</div>
        } @else {
          @for (a of media(); track a.id) {
            @if (kind(a) === 'image') {
              <a [href]="files.url(a)" target="_blank" rel="noopener"><img class="img" [src]="files.url(a)" [alt]="a.fileName" loading="lazy" /></a>
            } @else if (kind(a) === 'video') {
              <video class="vid" controls preload="metadata" [src]="files.url(a)"></video>
            } @else if (kind(a) === 'audio') {
              <audio controls preload="none" [src]="files.url(a)"></audio>
            }
          }
          @for (a of docs(); track a.id) {
            <a class="doc" [href]="files.url(a, true)" [attr.download]="a.fileName">
              <span class="material-icons">description</span>
              <span class="dmeta"><span class="dname">{{ a.fileName }}</span><span class="dsize">{{ a.fileSize | fileSize }}</span></span>
              <span class="material-icons dl">download</span>
            </a>
          }
          @if (m.content) { <div class="text">{{ m.content }}</div> }
        }

        <div class="foot">
          @if (m.isEdited && !m.isDeleted) { <span class="edited">edited</span> }
          <span class="time">{{ m.createdAt | clock }}</span>
          @if (mine() && !m.isDeleted) {
            @switch (status()) {
              @case ('Sending') { <span class="material-icons tick" matTooltip="Sending">schedule</span> }
              @case ('Failed') { <button type="button" class="retry" (click)="retry.emit(m)" matTooltip="Not sent. Tap to retry"><span class="material-icons">error</span> Retry</button> }
              @case ('Sent') { <span class="material-icons tick" matTooltip="Sent">done</span> }
              @case ('Delivered') { <span class="material-icons tick" matTooltip="Delivered">done_all</span> }
              @case ('Read') { <span class="material-icons tick read" matTooltip="Read">done_all</span> }
            }
          }
        </div>
      </div>

      @if (reactionGroups().length) {
        <div class="reactions">
          @for (g of reactionGroups(); track g.emoji) {
            <button type="button" class="rchip" [class.mine]="g.mine" (click)="react.emit({ message: m, emoji: g.emoji })">{{ g.emoji }}@if (g.count > 1) { <span>{{ g.count }}</span> }</button>
          }
        </div>
      }
    </div>

    <mat-menu #menu="matMenu" xPosition="before">
      <ng-template matMenuContent>
        <div class="quick" (click)="$event.stopPropagation()">
          @for (e of quick; track e) { <button type="button" (click)="react.emit({ message: message(), emoji: e })" [attr.aria-label]="'React ' + e">{{ e }}</button> }
        </div>
        @if (!m.pending && !m.failed) { <button mat-menu-item (click)="reply.emit(m)"><mat-icon>reply</mat-icon>Reply</button> }
        @if (m.content) { <button mat-menu-item (click)="copy.emit(m)"><mat-icon>content_copy</mat-icon>Copy</button> }
        @if (canEdit()) { <button mat-menu-item (click)="edit.emit(m)"><mat-icon>edit</mat-icon>Edit</button> }
        @if (mine() && !m.pending && !m.failed) { <button mat-menu-item (click)="info.emit(m)"><mat-icon>info</mat-icon>Message info</button> }
        @if (!m.pending && !m.failed) { <button mat-menu-item (click)="remove.emit({ message: m, forEveryone: false })"><mat-icon>delete_outline</mat-icon>Delete for me</button> }
        @if (canDeleteForEveryone()) { <button mat-menu-item (click)="remove.emit({ message: m, forEveryone: true })"><mat-icon>delete_forever</mat-icon>Delete for everyone</button> }
      </ng-template>
    </mat-menu>
  `,
  styles: `
    :host { display: block; padding: 1px 0; }
    .wrap { display: flex; flex-direction: column; align-items: flex-start; padding: 0 6%; }
    .wrap.mine { align-items: flex-end; }
    @media (max-width: 767px) { .wrap { padding: 0 8px; } }
    .bubble { position: relative; max-width: min(75%, 560px); min-width: 70px; background: var(--bubble-in); border-radius: 8px; border-top-left-radius: 0; padding: 6px 8px 4px; box-shadow: 0 1px .5px rgba(11,20,26,.13); }
    .mine .bubble { background: var(--bubble-out); border-top-left-radius: 8px; border-top-right-radius: 0; }
    .bubble.pending { opacity: .75; }
    .bubble.deleted .text { color: var(--text-2); font-style: italic; display: flex; align-items: center; gap: 4px; }
    .ico { font-size: 16px; }
    .bubble.hasMedia { padding: 4px 4px 4px; }
    .bubble.hasMedia .text, .bubble.hasMedia .sender, .bubble.hasMedia .reply, .bubble.hasMedia .foot { padding-left: 4px; padding-right: 4px; }
    .sender { font-size: 13px; font-weight: 600; margin-bottom: 2px; }
    .text { white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; font-size: 14.5px; line-height: 1.35; }
    .foot { display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin-top: 2px; font-size: 11px; color: var(--text-2); float: right; margin-left: 12px; }
    .bubble::after { content: ''; display: block; clear: both; }
    .tick { font-size: 16px; color: #8696a0; } .tick.read { color: var(--tick-read); }
    .retry { border: 0; background: none; color: #d32f2f; display: inline-flex; align-items: center; gap: 2px; font-size: 11px; cursor: pointer; padding: 0; }
    .retry .material-icons { font-size: 15px; }
    .menu-btn { position: absolute; top: 0; right: 2px; border: 0; background: linear-gradient(to left, rgba(255,255,255,.95) 60%, transparent); border-radius: 0 8px 0 12px; padding: 0 2px 0 8px; cursor: pointer; color: #8696a0; opacity: 0; transition: opacity .15s; z-index: 1; }
    .mine .menu-btn { background: linear-gradient(to left, rgba(217,253,211,.95) 60%, transparent); }
    .bubble:hover .menu-btn, .menu-btn:focus-visible { opacity: 1; }
    @media (hover: none) { .menu-btn { opacity: .8; } }
    .reply { display: flex; flex-direction: column; text-align: left; width: 100%; border: 0; border-left: 4px solid var(--brand); background: rgba(0,0,0,.06); border-radius: 6px; padding: 4px 8px; margin-bottom: 4px; cursor: pointer; font: inherit; }
    .rname { font-size: 12.5px; font-weight: 600; color: var(--brand); }
    .rtext { font-size: 13px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .img { display: block; max-width: 100%; max-height: 320px; border-radius: 6px; object-fit: cover; }
    .vid { display: block; max-width: 100%; max-height: 320px; border-radius: 6px; background: #000; }
    audio { max-width: 100%; height: 40px; display: block; }
    .doc { display: flex; align-items: center; gap: 10px; background: rgba(0,0,0,.05); border-radius: 8px; padding: 10px; text-decoration: none; color: inherit; min-width: 220px; margin-bottom: 4px; }
    .dmeta { display: flex; flex-direction: column; min-width: 0; flex: 1; } .dname { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .dsize { font-size: 12px; color: var(--text-2); }
    .dl { color: var(--text-2); }
    .reactions { display: flex; gap: 4px; margin-top: -6px; margin-left: 8px; margin-right: 8px; z-index: 1; }
    .rchip { border: 1px solid var(--border); background: #fff; border-radius: 12px; padding: 0 6px; font-size: 14px; cursor: pointer; display: inline-flex; gap: 3px; align-items: center; box-shadow: 0 1px 2px rgba(0,0,0,.12); }
    .rchip span { font-size: 11px; color: var(--text-2); } .rchip.mine { background: var(--brand-light); border-color: #a5d6a7; }
    .quick { display: flex; gap: 2px; padding: 4px 12px 8px; }
    .quick button { border: 0; background: none; font-size: 24px; cursor: pointer; border-radius: 50%; padding: 2px 4px; } .quick button:hover { background: rgba(0,0,0,.08); }
  `,
})
export class MessageBubble {
  readonly store = inject(ChatStore);
  readonly files = inject(FileUploadService);

  readonly message = input.required<Message>();
  readonly conversation = input.required<Conversation>();
  readonly showSender = input(false);

  readonly reply = output<Message>();
  readonly edit = output<Message>();
  readonly copy = output<Message>();
  readonly info = output<Message>();
  readonly retry = output<Message>();
  readonly jump = output<number>();
  readonly react = output<{ message: Message; emoji: string }>();
  readonly remove = output<{ message: Message; forEveryone: boolean }>();

  readonly quick = QUICK_REACTIONS;
  readonly mine = computed(() => this.message().senderId === this.store.meId());
  readonly status = computed(() => this.store.statusOf(this.message()));
  readonly media = computed(() => this.message().attachments.filter((a) => this.kind(a) !== 'doc'));
  readonly docs = computed(() => this.message().attachments.filter((a) => this.kind(a) === 'doc'));
  readonly canEdit = computed(() => this.mine() && !this.message().isDeleted && !this.message().pending && !this.message().failed && this.message().messageType === 'Text');
  readonly canDeleteForEveryone = computed(() => {
    const m = this.message();
    if (m.pending || m.failed) return false;
    return m.senderId === this.store.meId() || (this.conversation().isGroup && this.conversation().myRole === 'Admin');
  });
  readonly senderColor = computed(() => {
    let h = 0;
    for (const ch of this.message().senderId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `hsl(${h % 360} 55% 38%)`;
  });
  readonly reactionGroups = computed(() => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
    for (const r of this.message().reactions) {
      const g = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
      g.count++; if (r.userId === this.store.meId()) g.mine = true;
      map.set(r.emoji, g);
    }
    return [...map.values()];
  });

  kind(a: Attachment): 'image' | 'video' | 'audio' | 'doc' {
    if (a.contentType.startsWith('image/')) return 'image';
    if (a.contentType.startsWith('video/')) return 'video';
    if (a.contentType.startsWith('audio/')) return 'audio';
    return 'doc';
  }

  typeLabel(t: string) { return t === 'Image' ? '📷 Photo' : t === 'Video' ? '🎬 Video' : t === 'Audio' ? '🎵 Audio' : t === 'Document' ? '📄 Document' : ''; }
}
