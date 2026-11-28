import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Conversation, ConversationUpdate, Message, MessageDeleted, MessageStatusUpdate, Typing, UserOffline, UserOnline } from '../models/models';
import { credentialsInterceptor } from '../interceptors/credentials.interceptor';
import { AuthService } from './auth.service';
import { ChatSignalRService } from './chat-signalr.service';
import { ChatStore } from './chat-store.service';

const ME = 'me';
const BOB = 'bob';
const user = { id: ME, userName: 'me', email: 'm@x.io', fullName: 'Me', displayName: 'Me', profilePicture: null, bio: null, createdAt: '' };

const conv = (id = 'c1', over: Partial<Conversation> = {}): Conversation => ({
  id, isGroup: false, name: 'Bob', picture: null, otherUserId: BOB, createdByUserId: ME, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  unreadCount: 0, isMuted: false, myRole: 'Member', lastMessage: null,
  members: [
    { userId: ME, displayName: 'Me', userName: 'me', profilePicture: null, role: 'Member', joinedAt: '', lastReadMessageId: null, lastDeliveredMessageId: null, isOnline: false, lastSeen: null },
    { userId: BOB, displayName: 'Bob', userName: 'bob', profilePicture: null, role: 'Member', joinedAt: '', lastReadMessageId: null, lastDeliveredMessageId: null, isOnline: false, lastSeen: null },
  ],
  ...over,
});

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id, conversationId: 'c1', senderId: BOB, senderName: 'Bob', senderPicture: null, content: `m${id}`, messageType: 'Text',
  createdAt: new Date(2026, 0, 1, 10, id).toISOString(), updatedAt: null, isEdited: false, isDeleted: false, replyTo: null,
  attachments: [], reactions: [], status: 'Sent', clientMessageId: null, ...over,
});

/** Stand-in for the real SignalR service: lets the test push server events and observe client invocations. */
class FakeHub {
  state = () => 'Connected';
  isConnected = true;
  newMessage$ = new Subject<Message>(); messageUpdated$ = new Subject<Message>(); messageDeleted$ = new Subject<MessageDeleted>();
  messageDelivered$ = new Subject<MessageStatusUpdate>(); messageRead$ = new Subject<MessageStatusUpdate>();
  typing$ = new Subject<Typing>(); stoppedTyping$ = new Subject<Typing>(); userOnline$ = new Subject<UserOnline>(); userOffline$ = new Subject<UserOffline>();
  onlineUsers$ = new Subject<string[]>(); conversationUpdated$ = new Subject<ConversationUpdate>(); connected$ = new Subject<{ reconnect: boolean }>();
  connect = vi.fn().mockResolvedValue(undefined);
  disconnect = vi.fn().mockResolvedValue(undefined);
  sendMessage = vi.fn();
  editMessage = vi.fn(); deleteMessage = vi.fn().mockResolvedValue(undefined);
  markMessageAsRead = vi.fn().mockResolvedValue(undefined);
  messageDelivered = vi.fn().mockResolvedValue(undefined);
  userTyping = vi.fn().mockResolvedValue(undefined); userStoppedTyping = vi.fn().mockResolvedValue(undefined);
  joinConversation = vi.fn().mockResolvedValue(undefined);
  rejoin = vi.fn().mockResolvedValue(undefined);
}

describe('ChatStore', () => {
  let store: ChatStore;
  let hub: FakeHub;
  let ctrl: HttpTestingController;

  const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

  async function startWith(conversations: Conversation[]) {
    const p = store.start();
    ctrl.expectOne('/api/conversations').flush(conversations);
    await p;
  }

  beforeEach(() => {
    hub = new FakeHub();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([credentialsInterceptor])), provideHttpClientTesting(), { provide: ChatSignalRService, useValue: hub }],
    });
    TestBed.inject(AuthService).setUser(user);
    store = TestBed.inject(ChatStore);
    ctrl = TestBed.inject(HttpTestingController);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('loads conversations (newest activity first) and connects the hub', async () => {
    await startWith([conv('old', { updatedAt: '2026-01-01T00:00:00Z' }), conv('new', { updatedAt: '2026-06-01T00:00:00Z' })]);
    expect(store.conversations().map((c) => c.id)).toEqual(['new', 'old']);
    expect(hub.connect).toHaveBeenCalled();
  });

  it('an incoming message in a background chat bumps unread, updates the preview and acknowledges delivery', async () => {
    await startWith([conv('c1')]);
    hub.newMessage$.next(msg(10, { content: 'hi there' }));
    await flushMicrotasks();
    const c = store.conversations()[0];
    expect(c.unreadCount).toBe(1);
    expect(c.lastMessage?.preview).toBe('hi there');
    expect(hub.messageDelivered).toHaveBeenCalledWith(10);
    expect(store.totalUnread()).toBe(1);
  });

  it('duplicate delivery of the same message (reconnect) is shown once and counted once', async () => {
    await startWith([conv('c1')]);
    hub.newMessage$.next(msg(10));
    hub.newMessage$.next(msg(10));
    await flushMicrotasks();
    expect(store.buckets()['c1'].items.filter((m) => m.id === 10).length).toBe(1);
    expect(store.conversations()[0].unreadCount).toBe(1);
  });

  it('opening a conversation loads the latest page and marks it read through the hub', async () => {
    await startWith([conv('c1', { unreadCount: 2 })]);
    const open = store.openConversation('c1');
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [msg(1), msg(2)], pageNumber: 1, pageSize: 30, totalCount: 2, hasMore: false });
    await open;
    await new Promise((r) => setTimeout(r, 400));
    expect(hub.markMessageAsRead).toHaveBeenCalledWith(2);
    expect(store.conversations()[0].unreadCount).toBe(0);
  });

  it('a message arriving in the OPEN visible conversation is not counted as unread and is marked read', async () => {
    await startWith([conv('c1')]);
    const open = store.openConversation('c1');
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [], pageNumber: 1, pageSize: 30, totalCount: 0, hasMore: false });
    await open;
    hub.newMessage$.next(msg(5));
    await new Promise((r) => setTimeout(r, 400));
    expect(store.conversations()[0].unreadCount).toBe(0);
    expect(hub.markMessageAsRead).toHaveBeenCalledWith(5);
  });

  it('optimistic send: bubble appears immediately, then is replaced by the server copy (hub result AND event arriving)', async () => {
    await startWith([conv('c1')]);
    let resolve!: (m: Message) => void;
    hub.sendMessage.mockReturnValue(new Promise<Message>((r) => (resolve = r)));
    const sending = store.send('c1', 'hello');
    const pending = store.buckets()['c1'].items[0];
    expect(pending.pending).toBe(true);
    expect(store.statusOf(pending)).toBe('Sending');
    const cid = pending.clientMessageId!;
    const saved = msg(42, { senderId: ME, senderName: 'Me', content: 'hello', clientMessageId: cid });
    hub.newMessage$.next(saved);       // the group broadcast usually arrives first
    resolve(saved);                    // then the invoke() result
    await sending; await flushMicrotasks();
    const items = store.buckets()['c1'].items;
    expect(items.length).toBe(1);
    expect(items[0].id).toBe(42);
    expect(items[0].pending).toBeFalsy();
    expect(store.conversations()[0].unreadCount).toBe(0); // own message never counts as unread
    expect(hub.messageDelivered).not.toHaveBeenCalled(); // and we don't ack our own message
  });

  it('send falls back to REST when the hub is down, and marks the bubble failed on error (retry reuses the same clientMessageId)', async () => {
    await startWith([conv('c1')]);
    hub.isConnected = false;
    const sending = store.send('c1', 'offline msg');
    const req = ctrl.expectOne('/api/conversations/c1/messages');
    const cid = req.request.body.clientMessageId;
    req.flush({ title: 'boom' }, { status: 500, statusText: 'err' });
    await sending;
    const failed = store.buckets()['c1'].items[0];
    expect(failed.failed).toBe(true);
    expect(store.statusOf(failed)).toBe('Failed');

    const retrying = store.retry(failed);
    const again = ctrl.expectOne('/api/conversations/c1/messages');
    expect(again.request.body.clientMessageId).toBe(cid);
    again.flush(msg(7, { senderId: ME, clientMessageId: cid, content: 'offline msg' }));
    await retrying;
    expect(store.buckets()['c1'].items.length).toBe(1);
    expect(store.buckets()['c1'].items[0].id).toBe(7);
  });

  it('delivered/read events move the receiver watermark and change the sender-side status', async () => {
    await startWith([conv('c1')]);
    const mine = msg(3, { senderId: ME, senderName: 'Me' });
    expect(store.statusOf(mine)).toBe('Sent');
    hub.messageDelivered$.next({ conversationId: 'c1', userId: BOB, upToMessageId: 3, at: '' });
    expect(store.statusOf(mine)).toBe('Delivered');
    hub.messageRead$.next({ conversationId: 'c1', userId: BOB, upToMessageId: 3, at: '' });
    expect(store.statusOf(mine)).toBe('Read');
  });

  it('delete for everyone leaves a placeholder; delete for me removes the message from my view', async () => {
    await startWith([conv('c1')]);
    const open = store.openConversation('c1');
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [msg(1), msg(2)], pageNumber: 1, pageSize: 30, totalCount: 2, hasMore: false });
    await open;
    hub.messageDeleted$.next({ conversationId: 'c1', messageId: 1, forEveryone: true, deletedByUserId: BOB });
    const first = store.buckets()['c1'].items.find((m) => m.id === 1)!;
    expect(first.isDeleted).toBe(true);
    expect(first.content).toBeNull();
    hub.messageDeleted$.next({ conversationId: 'c1', messageId: 2, forEveryone: false, deletedByUserId: ME });
    expect(store.buckets()['c1'].items.some((m) => m.id === 2)).toBe(false);
  });

  it('typing indicators appear, clear on stop and when the message arrives', async () => {
    await startWith([conv('c1')]);
    hub.typing$.next({ conversationId: 'c1', userId: BOB, displayName: 'Bob' });
    expect(store.typingNames('c1')).toEqual(['Bob']);
    hub.stoppedTyping$.next({ conversationId: 'c1', userId: BOB, displayName: '' });
    expect(store.typingNames('c1')).toEqual([]);
    hub.typing$.next({ conversationId: 'c1', userId: ME, displayName: 'Me' }); // own echo ignored
    expect(store.typingNames('c1')).toEqual([]);
    hub.typing$.next({ conversationId: 'c1', userId: BOB, displayName: 'Bob' });
    hub.newMessage$.next(msg(9));
    await flushMicrotasks();
    expect(store.typingNames('c1')).toEqual([]);
  });

  it('own typing notifications are throttled', async () => {
    await startWith([conv('c1')]);
    store.notifyTyping('c1'); store.notifyTyping('c1'); store.notifyTyping('c1');
    expect(hub.userTyping).toHaveBeenCalledTimes(1);
    store.notifyStoppedTyping('c1');
    expect(hub.userStoppedTyping).toHaveBeenCalledTimes(1);
  });

  it('presence events update the online set and last seen', async () => {
    await startWith([conv('c1')]);
    hub.onlineUsers$.next([BOB]);
    expect(store.isOnline(BOB)).toBe(true);
    hub.userOffline$.next({ userId: BOB, lastSeen: '2026-11-27T10:00:00Z' });
    expect(store.isOnline(BOB)).toBe(false);
    expect(store.conversations()[0].members.find((m) => m.userId === BOB)?.lastSeen).toBe('2026-11-27T10:00:00Z');
    hub.userOnline$.next({ userId: BOB });
    expect(store.isOnline(BOB)).toBe(true);
  });

  it('ConversationUpdated: renames groups, and removes the conversation when I am no longer a member', async () => {
    const group = conv('g1', { isGroup: true, name: 'Team', otherUserId: null, myRole: 'Admin' });
    await startWith([group]);
    const members = group.members;
    hub.conversationUpdated$.next({ id: 'g1', isGroup: true, name: 'Renamed', picture: null, updatedAt: '2026-02-01T00:00:00Z', members });
    expect(store.conversations()[0].name).toBe('Renamed');
    hub.conversationUpdated$.next({ id: 'g1', isGroup: true, name: 'Renamed', picture: null, updatedAt: '2026-02-01T00:00:00Z', members: members.filter((m) => m.userId !== ME) });
    expect(store.conversations().length).toBe(0);
  });

  it('a message for an unknown conversation fetches it first (someone just started a chat with me)', async () => {
    await startWith([]);
    hub.newMessage$.next(msg(1, { conversationId: 'fresh' }));
    await flushMicrotasks();
    ctrl.expectOne('/api/conversations/fresh').flush(conv('fresh'));
    await flushMicrotasks(); await flushMicrotasks();
    expect(store.conversations().map((c) => c.id)).toEqual(['fresh']);
    expect(store.conversations()[0].unreadCount).toBe(1);
  });

  it('reconnect re-syncs: reloads conversations, re-joins groups and refreshes the open chat', async () => {
    await startWith([conv('c1')]);
    const open = store.openConversation('c1');
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [msg(1)], pageNumber: 1, pageSize: 30, totalCount: 1, hasMore: false });
    await open;
    hub.connected$.next({ reconnect: true });
    await flushMicrotasks();
    ctrl.expectOne('/api/conversations').flush([conv('c1')]);
    await flushMicrotasks(); await flushMicrotasks();
    expect(hub.rejoin).toHaveBeenCalled();
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [msg(1), msg(2)], pageNumber: 1, pageSize: 30, totalCount: 2, hasMore: false });
    await flushMicrotasks();
    expect(store.buckets()['c1'].items.map((m) => m.id)).toEqual([1, 2]);
  });

  it('loadOlder prepends older messages using the beforeMessageId cursor without duplicates', async () => {
    await startWith([conv('c1')]);
    const open = store.openConversation('c1');
    ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages').flush({ items: [msg(11), msg(12)], pageNumber: 1, pageSize: 30, totalCount: 12, hasMore: true });
    await open;
    const older = store.loadOlder('c1');
    const req = ctrl.expectOne((r) => r.url === '/api/conversations/c1/messages');
    expect(req.request.params.get('beforeMessageId')).toBe('11');
    req.flush({ items: [msg(9), msg(10), msg(11)], pageNumber: 1, pageSize: 30, totalCount: 10, hasMore: false });
    await older;
    expect(store.buckets()['c1'].items.map((m) => m.id)).toEqual([9, 10, 11, 12]);
    expect(store.buckets()['c1'].hasMore).toBe(false);
  });
});
