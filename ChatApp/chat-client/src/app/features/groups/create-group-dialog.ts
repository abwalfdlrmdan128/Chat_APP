import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { firstValueFrom } from 'rxjs';
import { Conversation, UserSummary } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationService } from '../../core/services/conversation.service';
import { NotificationService } from '../../core/services/notification.service';
import { errorMessage } from '../../core/util/http-utils';
import { Avatar } from '../../shared/components/avatar';
import { UserPicker } from '../users/user-picker';

@Component({
  selector: 'app-create-group-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatIconModule, MatProgressBarModule, UserPicker, Avatar],
  template: `
    <h2 mat-dialog-title>New group</h2>
    <mat-dialog-content>
      @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
      <div class="top">
        <button type="button" class="pic" (click)="file.click()" aria-label="Choose group picture">
          @if (preview()) { <img [src]="preview()" alt="" /> } @else { <span class="material-icons">add_a_photo</span> }
        </button>
        <input #file type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" (change)="pick($event)" />
        <form [formGroup]="form" class="grow">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Group name</mat-label>
            <input matInput formControlName="name" maxlength="100" />
            @if (form.controls.name.touched && form.controls.name.invalid) { <mat-error>A group name is required</mat-error> }
          </mat-form-field>
        </form>
      </div>
      @if (selected().length) {
        <div class="chips">
          @for (u of selected(); track u.id) {
            <span class="chip"><app-avatar [name]="u.displayName" [src]="u.profilePicture" [size]="22" />{{ u.displayName }}
              <button type="button" (click)="remove(u)" [attr.aria-label]="'Remove ' + u.displayName"><span class="material-icons">close</span></button></span>
          }
        </div>
      }
      <app-user-picker [multiple]="true" [excludeIds]="[store.meId()]" [(selected)]="selected" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-flat-button (click)="create()" [disabled]="busy() || selected().length === 0 || form.invalid">Create group ({{ selected().length }})</button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content { min-width: min(460px, 80vw); display: flex; flex-direction: column; gap: 12px; }
    .top { display: flex; gap: 16px; align-items: center; padding-top: 6px; }
    .grow { flex: 1; } .grow mat-form-field { width: 100%; }
    .pic { width: 64px; height: 64px; border-radius: 50%; border: 0; background: var(--panel); cursor: pointer; overflow: hidden; display: grid; place-items: center; color: var(--text-2); padding: 0; }
    .pic img { width: 100%; height: 100%; object-fit: cover; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; background: var(--brand-light); border-radius: 16px; padding: 3px 4px 3px 4px; font-size: 13px; }
    .chip button { border: 0; background: none; cursor: pointer; display: grid; place-items: center; padding: 0; color: var(--text-2); }
    .chip .material-icons { font-size: 16px; }
  `,
})
export class CreateGroupDialog {
  readonly store = inject(ChatStore);
  private readonly api = inject(ConversationService);
  private readonly notify = inject(NotificationService);
  private readonly ref = inject<MatDialogRef<CreateGroupDialog, Conversation>>(MatDialogRef);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly form = this.fb.group({ name: ['', [Validators.required, Validators.maxLength(100)]] });
  readonly selected = signal<UserSummary[]>([]);
  readonly busy = signal(false);
  readonly preview = signal<string | null>(null);
  private picture: File | null = null;

  remove(u: UserSummary) { this.selected.update((s) => s.filter((x) => x.id !== u.id)); }

  pick(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024) { this.notify.error('Choose an image up to 5 MB.'); return; }
    this.picture = f;
    this.preview.set(URL.createObjectURL(f));
  }

  async create() {
    if (this.form.invalid || this.selected().length === 0) { this.form.markAllAsTouched(); return; }
    this.busy.set(true);
    try {
      let conv = await firstValueFrom(this.api.createGroup({ name: this.form.getRawValue().name.trim(), memberIds: this.selected().map((u) => u.id) }));
      if (this.picture) {
        try { conv = await firstValueFrom(this.api.uploadPicture(conv.id, this.picture)); }
        catch (e) { this.notify.error(errorMessage(e, 'Group created, but the picture could not be uploaded.')); }
      }
      this.store.upsertConversation(conv);
      this.ref.close(conv);
    } catch (e) {
      this.busy.set(false);
      this.notify.error(errorMessage(e, 'Could not create the group.'));
    }
  }
}
