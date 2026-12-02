import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { mediaUrl } from '../../core/util/http-utils';

const COLORS = ['#e57373', '#f06292', '#ba68c8', '#9575cd', '#7986cb', '#64b5f6', '#4db6ac', '#81c784', '#ffb74d', '#a1887f', '#90a4ae'];

@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="avatar" [style.width.px]="size()" [style.height.px]="size()" [style.fontSize.px]="size() * 0.4" [style.background]="src() ? '#dfe5e7' : color()">
      @if (url(); as u) { <img [src]="u" [alt]="name()" loading="lazy" /> } @else if (isGroup()) { <span class="material-icons" [style.fontSize.px]="size() * 0.55">group</span> } @else { {{ initials() }} }
    </span>
    @if (online()) { <span class="dot" [style.width.px]="size() * 0.26" [style.height.px]="size() * 0.26"></span> }
  `,
  styles: `
    :host { position: relative; display: inline-block; flex: none; line-height: 0; }
    .avatar { display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; color: #fff; font-weight: 600; overflow: hidden; line-height: 1; user-select: none; }
    img { width: 100%; height: 100%; object-fit: cover; }
    .dot { position: absolute; right: 0; bottom: 0; background: #25d366; border: 2px solid #fff; border-radius: 50%; box-sizing: content-box; }
  `,
})
export class Avatar {
  readonly name = input('');
  readonly src = input<string | null | undefined>(null);
  readonly size = input(40);
  readonly online = input(false);
  readonly isGroup = input(false);
  readonly url = computed(() => mediaUrl(this.src()));
  readonly initials = computed(() => {
    const parts = this.name().trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  });
  readonly color = computed(() => {
    let h = 0;
    for (const ch of this.name()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  });
}
