import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Attachment, Message } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { FileUploadService } from '../../core/services/file-upload.service';
import { NotificationService } from '../../core/services/notification.service';
import { errorMessage } from '../../core/util/http-utils';
import { EmojiPicker } from '../../shared/components/emoji-picker';
import { FileSizePipe } from '../../shared/pipes/pipes';

interface Upload { localId: string; file: File; progress: number; attachment?: Attachment; error?: string; preview?: string; sub?: { unsubscribe(): void }; }

@Component({
  selector: 'app-message-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, MatTooltipModule, MatProgressBarModule, EmojiPicker, FileSizePipe],
  template: `
    @if (editing(); as e) {
      <div class="banner"><span class="material-icons">edit</span><div class="b-text"><b>Editing message</b><span>{{ e.content }}</span></div>
        <button type="button" (click)="cancelEdit.emit()" aria-label="Cancel editing"><span class="material-icons">close</span></button></div>
    } @else if (replyTo(); as r) {
      <div class="banner"><span class="material-icons">reply</span><div class="b-text"><b>{{ r.senderId === store.meId() ? 'You' : r.senderName }}</b><span>{{ r.content || '📎 Attachment' }}</span></div>
        <button type="button" (click)="cancelReply.emit()" aria-label="Cancel reply"><span class="material-icons">close</span></button></div>
    }

    @if (uploads().length) {
      <div class="uploads">
        @for (u of uploads(); track u.localId) {
          <div class="up" [class.err]="u.error">
            @if (u.preview) { <img [src]="u.preview" alt="" /> } @else { <span class="material-icons">description</span> }
            <div class="u-meta"><span class="u-name">{{ u.file.name }}</span>
              <span class="u-sub">{{ u.error ?? (u.file.size | fileSize) }}</span>
              @if (!u.attachment && !u.error) { <mat-progress-bar mode="determinate" [value]="u.progress" /> }</div>
            <button type="button" (click)="removeUpload(u)" aria-label="Remove file"><span class="material-icons">close</span></button>
          </div>
        }
      </div>
    }

    <div class="bar">
      <div class="emoji-wrap">
        <button type="button" class="icon" (click)="toggleEmoji($event)" matTooltip="Emoji" aria-label="Emoji"><span class="material-icons">mood</span></button>
        @if (emojiOpen()) { <div class="pop" (click)="$event.stopPropagation()"><app-emoji-picker (picked)="insertEmoji($event)" /></div> }
      </div>
      @if (!editing()) {
        <button type="button" class="icon" (click)="fileInput.click()" matTooltip="Attach" aria-label="Attach files"><span class="material-icons">attach_file</span></button>
        <input #fileInput type="file" hidden multiple [accept]="accept" (change)="onFiles($event)" />
      }
      <textarea #box rows="1" [value]="text()" (input)="onInput($event)" (keydown)="onKey($event)" (paste)="onPaste($event)"
        [placeholder]="editing() ? 'Edit your message' : 'Type a message'" aria-label="Message" maxlength="4000"></textarea>
      <button type="button" class="send" (click)="submit()" [disabled]="!canSend()" [attr.aria-label]="editing() ? 'Save edit' : 'Send message'">
        <span class="material-icons">{{ editing() ? 'check' : 'send' }}</span>
      </button>
    </div>
  `,
  styles: `
    :host { display: block; background: var(--panel); padding: 8px 10px; flex: none; position: relative; }
    .banner { display: flex; align-items: center; gap: 10px; background: #fff; border-left: 4px solid var(--brand); border-radius: 8px; padding: 6px 10px; margin-bottom: 8px; }
    .banner .b-text { display: flex; flex-direction: column; min-width: 0; flex: 1; font-size: 13px; }
    .banner .b-text b { color: var(--brand); } .banner .b-text span { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .banner button, .up button { border: 0; background: none; cursor: pointer; color: var(--text-2); display: grid; }
    .uploads { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; }
    .up { display: flex; align-items: center; gap: 8px; background: #fff; border-radius: 8px; padding: 6px 8px; min-width: 200px; max-width: 260px; }
    .up img { width: 40px; height: 40px; object-fit: cover; border-radius: 6px; } .up.err { outline: 1px solid #d32f2f; }
    .u-meta { display: flex; flex-direction: column; min-width: 0; flex: 1; font-size: 12px; } .u-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .u-sub { color: var(--text-2); }
    .bar { display: flex; align-items: flex-end; gap: 4px; }
    .icon { border: 0; background: none; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; color: #54656f; display: grid; place-items: center; flex: none; }
    .icon:hover { background: rgba(0,0,0,.06); }
    textarea { flex: 1; resize: none; border: 0; outline: none; border-radius: 8px; padding: 10px 12px; font: inherit; font-size: 15px; max-height: 140px; background: #fff; line-height: 1.3; }
    .send { border: 0; width: 44px; height: 44px; border-radius: 50%; background: var(--brand); color: #fff; cursor: pointer; display: grid; place-items: center; flex: none; }
    .send:disabled { background: #b0bec5; cursor: default; }
    .emoji-wrap { position: relative; } .pop { position: absolute; bottom: 48px; left: 0; z-index: 20; }
  `,
})
export class MessageComposer {
  readonly store = inject(ChatStore);
  private readonly files = inject(FileUploadService);
  private readonly notify = inject(NotificationService);

  readonly conversationId = input.required<string>();
  readonly replyTo = input<Message | null>(null);
  readonly editing = input<Message | null>(null);
  readonly cancelReply = output<void>();
  readonly cancelEdit = output<void>();
  readonly sent = output<void>();

  readonly accept = FileUploadService.Accept;
  readonly text = signal('');
  readonly uploads = signal<Upload[]>([]);
  readonly emojiOpen = signal(false);
  private readonly box = viewChild.required<ElementRef<HTMLTextAreaElement>>('box');
  private drafts = new Map<string, string>();
  private currentId = '';
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  readonly uploading = computed(() => this.uploads().some((u) => !u.attachment && !u.error));
  readonly canSend = computed(() => {
    if (this.editing()) return this.text().trim().length > 0;
    const ready = this.uploads().some((u) => u.attachment);
    return !this.uploading() && (this.text().trim().length > 0 || ready);
  });

  constructor() {
    // Switching conversations keeps a draft per conversation and drops in-flight uploads of the old one.
    effect(() => {
      const id = this.conversationId();
      untracked(() => {
        if (this.currentId) { this.drafts.set(this.currentId, this.text()); this.store.notifyStoppedTyping(this.currentId); }
        this.uploads().forEach((u) => { u.sub?.unsubscribe(); if (u.preview) URL.revokeObjectURL(u.preview); });
        this.uploads.set([]);
        this.currentId = id;
        this.text.set(this.drafts.get(id) ?? '');
        this.emojiOpen.set(false);
        this.resize();
      });
    });
    // Entering edit mode prefills the text.
    effect(() => {
      const e = this.editing();
      untracked(() => { if (e) { this.text.set(e.content ?? ''); this.resize(); this.focus(); } });
    });
    // Replying focuses the box.
    effect(() => { if (this.replyTo()) untracked(() => this.focus()); });
  }

  @HostListener('document:click') closeEmoji() { if (this.emojiOpen()) this.emojiOpen.set(false); }
  toggleEmoji(ev: Event) { ev.stopPropagation(); this.emojiOpen.update((v) => !v); }

  focus() { setTimeout(() => this.box().nativeElement.focus()); }

  insertEmoji(e: string) {
    const el = this.box().nativeElement;
    const s = el.selectionStart ?? this.text().length;
    const t = el.selectionEnd ?? s;
    const v = this.text();
    this.text.set(v.slice(0, s) + e + v.slice(t));
    setTimeout(() => { el.focus(); el.setSelectionRange(s + e.length, s + e.length); this.resize(); });
  }

  onInput(ev: Event) {
    const el = ev.target as HTMLTextAreaElement;
    this.text.set(el.value);
    this.resize();
    if (this.editing()) return;
    if (el.value.trim()) {
      this.store.notifyTyping(this.conversationId());
      if (this.idleTimer) clearTimeout(this.idleTimer);
      const id = this.conversationId();
      this.idleTimer = setTimeout(() => this.store.notifyStoppedTyping(id), 3000);
    } else this.store.notifyStoppedTyping(this.conversationId());
  }

  onKey(ev: KeyboardEvent) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); this.submit(); }
    if (ev.key === 'Escape') { if (this.editing()) this.cancelEdit.emit(); else if (this.replyTo()) this.cancelReply.emit(); }
  }

  onPaste(ev: ClipboardEvent) {
    const files = Array.from(ev.clipboardData?.files ?? []);
    if (files.length && !this.editing()) { ev.preventDefault(); this.addFiles(files); }
  }

  private resize() {
    setTimeout(() => { const el = this.box()?.nativeElement; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 140) + 'px'; });
  }

  onFiles(ev: Event) {
    const input = ev.target as HTMLInputElement;
    this.addFiles(Array.from(input.files ?? []));
    input.value = '';
  }

  private addFiles(files: File[]) {
    for (const file of files) {
      if (this.uploads().length >= 10) { this.notify.error('You can attach up to 10 files per message.'); break; }
      const problem = this.files.validate(file);
      if (problem) { this.notify.error(problem); continue; }
      const up: Upload = { localId: crypto.randomUUID(), file, progress: 0, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined };
      this.uploads.update((l) => [...l, up]);
      const convId = this.conversationId();
      up.sub = this.files.upload(convId, file).subscribe({
        next: (p) => this.patchUpload(up.localId, { progress: p.progress, attachment: p.attachment }),
        error: (e) => this.patchUpload(up.localId, { error: errorMessage(e, 'Upload failed') }),
      });
    }
  }

  private patchUpload(localId: string, patch: Partial<Upload>) {
    this.uploads.update((l) => l.map((u) => (u.localId === localId ? { ...u, ...patch } : u)));
  }

  removeUpload(u: Upload) {
    u.sub?.unsubscribe();
    if (u.preview) URL.revokeObjectURL(u.preview);
    this.uploads.update((l) => l.filter((x) => x.localId !== u.localId));
  }

  submit() {
    if (!this.canSend()) return;
    const content = this.text().trim();
    const convId = this.conversationId();
    const edited = this.editing();
    if (edited) {
      if (content !== (edited.content ?? '')) void this.store.edit(edited, content);
      this.cancelEdit.emit();
      this.text.set('');
      this.resize();
      return;
    }
    const ready = this.uploads().filter((u) => u.attachment).map((u) => u.attachment!);
    void this.store.send(convId, content, { replyTo: this.replyTo(), attachmentIds: ready.map((a) => a.id), attachments: ready });
    this.store.notifyStoppedTyping(convId);
    this.uploads().forEach((u) => u.preview && URL.revokeObjectURL(u.preview));
    this.uploads.set([]);
    this.text.set('');
    this.drafts.delete(convId);
    this.resize();
    this.cancelReply.emit();
    this.sent.emit();
  }
}
