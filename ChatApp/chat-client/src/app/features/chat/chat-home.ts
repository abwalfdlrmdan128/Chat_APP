import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ChatStore } from '../../core/services/chat-store.service';

@Component({
  selector: 'app-chat-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <span class="material-icons big">forum</span>
      <h2>ChatApp</h2>
      <p>Pick a conversation from the list or start a new one.<br />Messages are delivered in real time.</p>
    </div>
  `,
  styles: `
    .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: var(--text-2); background: var(--panel); border-bottom: 6px solid var(--brand); padding: 24px; }
    .big { font-size: 96px; color: var(--brand); opacity: .85; }
    h2 { color: var(--text); font-weight: 400; margin: 8px 0; }
  `,
})
export class ChatHome implements OnInit {
  private readonly store = inject(ChatStore);
  ngOnInit() { this.store.setActive(null); }
}
