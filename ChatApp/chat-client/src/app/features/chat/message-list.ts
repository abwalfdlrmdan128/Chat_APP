import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Conversation, Message } from '../../core/models/models';
import { ChatStore } from '../../core/services/chat-store.service';
import { formatDateLabel } from '../../shared/pipes/pipes';
import { MessageBubble } from './message-bubble';

interface Row { kind: 'date' | 'msg'; key: string; label?: string; message?: Message; showSender?: boolean; }

@Component({
  selector: 'app-message-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MessageBubble, MatButtonModule],
  template: `
    <div #scroller class="scroller" (scroll)="onScroll()">
      @if (bucket().loading && bucket().items.length === 0) {
        <div class="skeletons">
          @for (w of [60, 40, 70, 35, 55]; track $index) { <div class="skeleton sk" [class.right]="$index % 2 === 1" [style.width.%]="w"></div> }
        </div>
      } @else if (bucket().error && bucket().items.length === 0) {
        <div class="state"><span class="material-icons">error_outline</span><p>Could not load messages.</p><button mat-stroked-button (click)="reload()">Retry</button></div>
      } @else if (bucket().loaded && bucket().items.length === 0) {
        <div class="state"><span class="material-icons big">waving_hand</span><p>No messages yet. Say hello!</p></div>
      } @else {
        @if (bucket().hasMore) {
          <div class="older">@if (bucket().loading) { Loading older messages… } @else { <button mat-button (click)="loadOlder()">Load older messages</button> }</div>
        }
        @for (r of rows(); track r.key) {
          @if (r.kind === 'date') {
            <div class="date"><span>{{ r.label }}</span></div>
          } @else {
            <app-message-bubble
              [message]="r.message!" [conversation]="conversation()" [showSender]="!!r.showSender"
              (reply)="reply.emit($event)" (edit)="edit.emit($event)" (copy)="copy.emit($event)" (info)="info.emit($event)"
              (retry)="retry.emit($event)" (react)="react.emit($event)" (remove)="remove.emit($event)" (jump)="scrollToMessage($event)" />
          }
        }
        @if (typing().length) {
          <div class="typing"><span class="dots"><i></i><i></i><i></i></span> {{ typingText() }}</div>
        }
      }
    </div>
    @if (!atBottom()) {
      <button type="button" class="to-bottom" (click)="scrollToBottom(true)" aria-label="Scroll to latest message">
        <span class="material-icons">keyboard_arrow_down</span>
        @if (newBelow() > 0) { <span class="count">{{ newBelow() }}</span> }
      </button>
    }
  `,
  styles: `
    :host { position: relative; display: block; flex: 1; min-height: 0; background: var(--chat-bg); }
    .scroller { height: 100%; overflow-y: auto; padding: 12px 0 8px; overflow-anchor: none; }
    .date { display: flex; justify-content: center; margin: 12px 0 8px; }
    .date span { background: #fff; color: var(--text-2); font-size: 12.5px; padding: 4px 12px; border-radius: 8px; box-shadow: 0 1px .5px rgba(11,20,26,.13); }
    .older { text-align: center; color: var(--text-2); font-size: 13px; padding: 4px; }
    .state { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--text-2); gap: 4px; }
    .state .big { font-size: 56px; opacity: .5; }
    .skeletons { padding: 16px 6%; display: flex; flex-direction: column; gap: 12px; }
    .sk { height: 38px; border-radius: 8px; } .sk.right { align-self: flex-end; }
    .typing { padding: 4px 6%; color: var(--text-2); font-size: 13px; font-style: italic; display: flex; align-items: center; gap: 8px; }
    .dots { display: inline-flex; gap: 3px; background: #fff; padding: 8px 10px; border-radius: 12px; }
    .dots i { width: 6px; height: 6px; background: #8696a0; border-radius: 50%; animation: bounce 1.2s infinite; }
    .dots i:nth-child(2) { animation-delay: .15s; } .dots i:nth-child(3) { animation-delay: .3s; }
    @keyframes bounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .dots i { animation: none; } }
    .to-bottom { position: absolute; right: 16px; bottom: 12px; width: 42px; height: 42px; border-radius: 50%; border: 0; background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.3); cursor: pointer; display: grid; place-items: center; color: var(--text-2); }
    .count { position: absolute; top: -8px; background: var(--unread); color: #fff; border-radius: 10px; min-width: 20px; height: 20px; font-size: 12px; display: grid; place-items: center; padding: 0 5px; }
    :host ::ng-deep .flash .bubble { animation: flash 1.4s ease; }
    @keyframes flash { 0%, 100% { filter: none; } 30% { filter: brightness(.85) sepia(.4); } }
  `,
})
export class MessageList {
  private readonly store = inject(ChatStore);
  private readonly injector = inject(Injector);

  readonly conversation = input.required<Conversation>();
  readonly reply = output<Message>();
  readonly edit = output<Message>();
  readonly copy = output<Message>();
  readonly info = output<Message>();
  readonly retry = output<Message>();
  readonly react = output<{ message: Message; emoji: string }>();
  readonly remove = output<{ message: Message; forEveryone: boolean }>();

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  readonly bucket = this.store.activeBucket;
  readonly typing = computed(() => this.store.typingNames(this.conversation().id));
  readonly typingText = computed(() => {
    const t = this.typing();
    return this.conversation().isGroup ? (t.length > 2 ? `${t.length} people are typing…` : `${t.join(' and ')} ${t.length > 1 ? 'are' : 'is'} typing…`) : 'typing…';
  });

  readonly atBottom = signal(true);
  readonly newBelow = signal(0);

  readonly rows = computed<Row[]>(() => {
    const items = this.bucket().items;
    const isGroup = this.conversation().isGroup;
    const rows: Row[] = [];
    let lastDay = '';
    let prev: Message | null = null;
    for (const m of items) {
      const day = new Date(m.createdAt).toDateString();
      if (day !== lastDay) { rows.push({ kind: 'date', key: `d-${day}`, label: formatDateLabel(m.createdAt) }); lastDay = day; prev = null; }
      rows.push({ kind: 'msg', key: `m-${m.clientMessageId ?? m.id}`, message: m, showSender: isGroup && (!prev || prev.senderId !== m.senderId) });
      prev = m;
    }
    return rows;
  });

  private wasAtBottom = true;
  private lastKey = '';

  constructor() {
    // Opening another conversation: jump to the newest message once it has rendered.
    effect(() => {
      this.conversation().id;
      untracked(() => { this.lastKey = ''; this.wasAtBottom = true; this.atBottom.set(true); this.newBelow.set(0); });
    });
    // New messages: follow them if the user is at the bottom or the message is their own.
    effect(() => {
      const items = this.bucket().items;
      const last = items[items.length - 1];
      const key = last ? `${last.clientMessageId ?? last.id}` : '';
      untracked(() => {
        if (key === this.lastKey) return;
        const firstLoad = this.lastKey === '';
        this.lastKey = key;
        const mine = last?.senderId === this.store.meId();
        if (firstLoad || this.wasAtBottom || mine) this.scrollToBottom(false);
        else if (last) this.newBelow.update((n) => n + 1);
      });
    });
  }

  onScroll() {
    const el = this.scroller().nativeElement;
    this.wasAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    this.atBottom.set(this.wasAtBottom);
    if (this.wasAtBottom) this.newBelow.set(0);
    if (el.scrollTop < 120) void this.loadOlder();
    this.store.markActiveRead();
  }

  async loadOlder() {
    const b = this.bucket();
    if (!b.hasMore || b.loading) return;
    const el = this.scroller().nativeElement;
    const prevHeight = el.scrollHeight;
    const prevTop = el.scrollTop;
    await this.store.loadOlder(this.conversation().id);
    // keep the viewport anchored on the message the user was reading
    afterNextRender(() => { el.scrollTop = el.scrollHeight - prevHeight + prevTop; }, { injector: this.injector });
  }

  reload() { void this.store.loadLatest(this.conversation().id); }

  scrollToBottom(smooth: boolean) {
    afterNextRender(() => {
      const el = this.scroller().nativeElement;
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    }, { injector: this.injector });
  }

  scrollToMessage(id: number) {
    const el = this.scroller().nativeElement.querySelector<HTMLElement>(`#msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1500);
  }
}
