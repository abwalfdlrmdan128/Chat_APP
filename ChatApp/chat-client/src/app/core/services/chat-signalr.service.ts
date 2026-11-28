import { Injectable, inject, signal } from '@angular/core';
import { HttpTransportType, HubConnection, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Conversation, ConversationUpdate, Message, MessageDeleted, MessageStatusUpdate, SendMessageRequest, Typing, UserOffline, UserOnline,
} from '../models/models';
import { AuthService } from './auth.service';

export type HubState = 'Disconnected' | 'Connecting' | 'Connected' | 'Reconnecting';

/**
 * Owns the single SignalR connection. It authenticates with the HttpOnly cookie (withCredentials), reconnects
 * automatically with back-off, registers every server event exactly once per connection (off() before on()),
 * and exposes them as typed streams. No component talks to SignalR directly.
 */
@Injectable({ providedIn: 'root' })
export class ChatSignalRService {
  private readonly auth = inject(AuthService);
  private conn: HubConnection | null = null;
  private stopping = false;

  readonly state = signal<HubState>('Disconnected');

  // ---- server -> client events ----
  readonly newMessage$ = new Subject<Message>();
  readonly messageUpdated$ = new Subject<Message>();
  readonly messageDeleted$ = new Subject<MessageDeleted>();
  readonly messageDelivered$ = new Subject<MessageStatusUpdate>();
  readonly messageRead$ = new Subject<MessageStatusUpdate>();
  readonly typing$ = new Subject<Typing>();
  readonly stoppedTyping$ = new Subject<Typing>();
  readonly userOnline$ = new Subject<UserOnline>();
  readonly userOffline$ = new Subject<UserOffline>();
  readonly onlineUsers$ = new Subject<string[]>();
  readonly conversationUpdated$ = new Subject<ConversationUpdate>();
  /** Fires after the first connect AND after every automatic reconnect: the store re-syncs from REST. */
  readonly connected$ = new Subject<{ reconnect: boolean }>();

  get isConnected(): boolean { return this.conn?.state === HubConnectionState.Connected; }

  async connect(): Promise<void> {
    if (this.conn && this.state() !== 'Disconnected') return;
    this.stopping = false;
    this.conn = this.build();
    await this.startWithRetry(false);
  }

  async disconnect(): Promise<void> {
    this.stopping = true;
    const c = this.conn;
    this.conn = null;
    this.state.set('Disconnected');
    if (c) { try { await c.stop(); } catch { /* ignore */ } }
  }

  private build(): HubConnection {
    const conn = new HubConnectionBuilder()
      .withUrl(`${environment.apiBase}/hubs/chat`, { withCredentials: true, transport: HttpTransportType.WebSockets | HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling })
      // retry forever: 0s, 2s, 5s, 10s, then every 15s
      .withAutomaticReconnect({ nextRetryDelayInMilliseconds: (ctx) => [0, 2000, 5000, 10000][ctx.previousRetryCount] ?? 15000 })
      .configureLogging(LogLevel.Warning)
      .build();

    this.register(conn);
    conn.onreconnecting(() => this.state.set('Reconnecting'));
    conn.onreconnected(() => { this.state.set('Connected'); this.connected$.next({ reconnect: true }); });
    conn.onclose(() => {
      if (this.stopping) return;
      // Only reached if automatic reconnect gave up: start over.
      this.state.set('Disconnected');
      void this.startWithRetry(true);
    });
    return conn;
  }

  /** Registers each event once; off() first so a rebuilt connection can never double-handle an event. */
  private register(conn: HubConnection) {
    const on = <T>(name: string, subject: Subject<T>) => {
      conn.off(name);
      conn.on(name, (payload: T) => subject.next(payload));
    };
    on('ReceiveNewMessage', this.newMessage$);
    on('MessageUpdated', this.messageUpdated$);
    on('MessageDeleted', this.messageDeleted$);
    on('MessageDelivered', this.messageDelivered$);
    on('MessageRead', this.messageRead$);
    on('UserTyping', this.typing$);
    on('UserStoppedTyping', this.stoppedTyping$);
    on('UserOnline', this.userOnline$);
    on('UserOffline', this.userOffline$);
    on('OnlineUsersUpdated', this.onlineUsers$);
    on('ConversationUpdated', this.conversationUpdated$);
  }

  private async startWithRetry(reconnect: boolean): Promise<void> {
    let attempt = 0;
    while (!this.stopping && this.conn) {
      this.state.set('Connecting');
      try {
        await this.conn.start();
        this.state.set('Connected');
        this.connected$.next({ reconnect });
        return;
      } catch (err) {
        this.state.set('Disconnected');
        if (String(err).includes('401')) { this.auth.handleUnauthorized(); return; }
        attempt++;
        await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * attempt)));
      }
    }
  }

  // ---- client -> server ----
  private invoke<T = void>(method: string, ...args: unknown[]): Promise<T> {
    if (!this.conn || this.conn.state !== HubConnectionState.Connected) return Promise.reject(new Error('Not connected to the chat server.'));
    return this.conn.invoke<T>(method, ...args);
  }

  sendMessage(conversationId: string, request: SendMessageRequest) { return this.invoke<Message>('SendMessage', conversationId, request); }
  editMessage(messageId: number, content: string) { return this.invoke<Message>('EditMessage', messageId, { content }); }
  deleteMessage(messageId: number, forEveryone: boolean) { return this.invoke('DeleteMessage', messageId, forEveryone); }
  markMessageAsRead(messageId: number) { return this.invoke('MarkMessageAsRead', messageId); }
  messageDelivered(messageId: number) { return this.invoke('MessageDelivered', messageId); }
  userTyping(conversationId: string) { return this.invoke('UserTyping', conversationId); }
  userStoppedTyping(conversationId: string) { return this.invoke('UserStoppedTyping', conversationId); }
  joinConversation(conversationId: string) { return this.invoke('JoinConversation', conversationId); }
  leaveConversation(conversationId: string) { return this.invoke('LeaveConversation', conversationId); }
  getOnlineUsers() { return this.invoke<string[]>('GetOnlineUsers'); }

  /** Re-joins the SignalR groups of the given conversations (after a reconnect). Membership is re-checked server side. */
  async rejoin(conversations: Pick<Conversation, 'id'>[]): Promise<void> {
    await Promise.all(conversations.map((c) => this.joinConversation(c.id).catch(() => undefined)));
  }
}
