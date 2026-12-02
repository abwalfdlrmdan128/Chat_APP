import { ChangeDetectionStrategy, Component, output } from '@angular/core';

export const EMOJIS = ['😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','😉','😍','🥰','😘','😋','😎','🤩','🥳','😏','😒','😞','😔','😢','😭','😤','😡','🤯','😱','😴','🤔','🤗','🙄','😬','🤐','🤝','👍','👎','👏','🙌','🙏','💪','👌','✌️','🤞','👋','❤️','🧡','💛','💚','💙','💜','🖤','💔','🔥','✨','🎉','🎂','🎁','🌹','☀️','🌙','⭐','⚡','🍕','🍔','☕','🍻','⚽','🎮','🎵','📷','💻','📱','✅','❌','⚠️','💯'];

@Component({
  selector: 'app-emoji-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid">@for (e of emojis; track e) { <button type="button" (click)="picked.emit(e)" [attr.aria-label]="'Insert ' + e">{{ e }}</button> }</div>`,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px; padding: 8px; width: 288px; max-height: 220px; overflow-y: auto; background: var(--surface); border-radius: 12px; box-shadow: 0 4px 24px rgba(0,0,0,.2); }
    button { border: 0; background: none; font-size: 22px; line-height: 1; padding: 4px; border-radius: 6px; cursor: pointer; }
    button:hover { background: rgba(0,0,0,.08); }
  `,
})
export class EmojiPicker {
  readonly emojis = EMOJIS;
  readonly picked = output<string>();
}
