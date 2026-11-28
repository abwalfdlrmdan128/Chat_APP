import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ChatStore } from '../../core/services/chat-store.service';
import { ConversationSidebar } from './conversation-sidebar';

@Component({
  selector: 'app-chat-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, ConversationSidebar],
  template: `
    @if (store.hubState() !== 'Connected' && !store.conversationsLoading()) {
      <div class="banner" role="status">
        <span class="material-icons">{{ store.hubState() === 'Disconnected' ? 'cloud_off' : 'sync' }}</span>
        {{ store.hubState() === 'Reconnecting' ? 'Connection lost. Reconnecting…' : store.hubState() === 'Connecting' ? 'Connecting…' : 'Offline. Trying to reconnect…' }}
      </div>
    }
    <div class="shell" [class.has-active]="!!store.activeId()">
      <app-conversation-sidebar class="sidebar" />
      <main class="main"><router-outlet /></main>
    </div>
  `,
  styles: `
    :host { display: block; height: 100dvh; }
    .banner { position: fixed; top: 0; left: 0; right: 0; z-index: 50; background: #ffb300; color: #3e2700; font-size: 13px; text-align: center; padding: 4px; display: flex; gap: 6px; align-items: center; justify-content: center; }
    .banner .material-icons { font-size: 16px; }
    .shell { height: 100%; display: grid; grid-template-columns: minmax(300px, 400px) 1fr; max-width: 1700px; margin: 0 auto; background: var(--surface); box-shadow: 0 0 0 1px var(--border); }
    .sidebar, .main { min-width: 0; min-height: 0; height: 100%; }
    .sidebar { border-right: 1px solid var(--border); }
    @media (max-width: 767px) {
      .shell { grid-template-columns: 1fr; }
      .shell.has-active .sidebar { display: none; }
      .shell:not(.has-active) .main { display: none; }
    }
  `,
})
export class ChatShell implements OnInit, OnDestroy {
  readonly store = inject(ChatStore);

  constructor() {
    // unread count in the browser tab title
    effect(() => {
      const n = this.store.totalUnread();
      document.title = n > 0 ? `(${n}) ChatApp` : 'ChatApp';
    });
  }

  ngOnInit() { void this.store.start(); }

  ngOnDestroy() {
    document.title = 'ChatApp';
    void this.store.stop();
  }
}
