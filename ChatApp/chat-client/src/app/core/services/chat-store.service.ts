import { Injectable, computed, inject, signal } from '@angular/core';
import { Subscription, firstValueFrom } from 'rxjs';
import {
  Conversation, ConversationMember, ConversationUpdate, DisplayStatus, Message, MessageDeleted, MessageStatusUpdate, MessageType, Typing,
} from '../models/models';
import { errorMessage } from '../util/http-utils';
import { AuthService } from './auth.service';
import { ChatSignalRService } from './chat-signalr.service';
import { ConversationService } from './conversation.service';
import { MessageService } from './message.service';
import { NotificationService } from './notification.service';

export interface MessageBucket { items: Message[]; hasMore: boolean; loading: boolean; loaded: boolean; error: boolean; }
const EMPTY_BUCKET: MessageBucket = { items: [], hasMore: false, loading: false, loaded: false, error: false };
const PAGE_SIZE = 30;
const TYPING_TTL_MS = 4500;

export function previewOf(content: string | null, type: MessageType, isDeleted = false): string | null {
  if (isDeleted) return null;
  if (content) return content.length > 100 ? content.slice(0, 100) : content;
  switch (type) {
    case 'Image': return '📷 Photo';
    case 'Video': return '🎬 Video';
    case 'Audio': return '🎵 Audio';
    case 'Document': return '📄 Document';
    default: return null;
  }
}

/** Sender-side status of a message from the members' delivery/read watermarks (same rule as the server). */
export function computeStatus(messageId: number, senderId: string, members: ConversationMember[]): Exclude<DisplayStatus, 'Sending' | 'Failed'> {
  const others = members.filter((m) => m.userId !== senderId);
  if (others.length === 0) return 'Sent';
  if (others.every((m) => (m.lastReadMessageId ?? 0) >= messageId)) return 'Read';
  if (others.every((m) => Math.max(m.lastDeliveredMessageId ?? 0, m.lastReadMessageId ?? 0) >= messageId)) return 'Delivered';
  return 'Sent';
}

/**
 * Single source of truth for the chat UI: conversations, message buckets, typing, presence.
 * Components read signals and call methods; they never touch HTTP or SignalR themselves.
 */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly auth = inject(AuthService);
  private readonly conversationsApi = inject(ConversationService);
  private readonly messagesApi = inject(MessageService);
  private readonly hub = inject(ChatSignalRService);
  private readonly notify = inject(NotificationService);

  readonly conversations = signal<Conversation[]>([]);
  readonly conversationsLoading = signal(false);
  readonly conversationsError = signal<string | null>(null);
  readonly activeId = signal<string | null>(null);
  readonly buckets = signal<Record<string, MessageBucket>>({});
  readonly onlineIds = signal<ReadonlySet<string>>(new Set());
  /** conversationId -> userId -> display name of people currently typing */
  readonly typing = signal<Record<string, Record<string, string>>>({});
  readonly hubState = this.hub.state;

  readonly meId = computed(() => this.auth.user()?.id ?? '');
  readonly active = computed(() => this.conversations().find((c) => c.id === this.activeId()) ?? null);
  readonly activeBucket = computed(() => this.buckets()[this.activeId() ?? ''] ?? EMPTY_BUCKET);
  readonly totalUnread = computed(() => this.conversations().reduce((n, c) => n + (c.isMuted ? 0 : c.unreadCount), 0));

  private subs: Subscription[] = [];
  private started = false;
  private typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastTypingSent = new Map<string, number>();
  private markReadTimer: ReturnType<typeof setTimeout> | null = null;

  // ------------------------------------------------------------------ lifecycle
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const h = this.hub;
    this.subs = [
      h.newMessage$.subscribe((m) => this.onNewMessage(m)),
      h.messageUpdated$.subscribe((m) => this.onMessageUpdated(m)),
      h.messageDeleted$.subscribe((d) => this.onMessageDeleted(d)),
      h.messageDelivered$.subscribe((u) => this.onStatusUpdate(u, 'delivered')),
      h.messageRead$.subscribe((u) => this.onStatusUpdate(u, 'read')),
      h.typing$.subscribe((t) => this.onTyping(t)),
      h.stoppedTyping$.subscribe((t) => this.clearTyping(t.conversationId, t.userId)),
      h.userOnline$.subscribe((e) => this.setOnline(e.userId, true, null)),
      h.userOffline$.subscribe((e) => this.setOnline(e.userId, false, e.lastSeen)),
      h.onlineUsers$.subscribe((ids) => this.onlineIds.set(new Set(ids))),
      h.conversationUpdated$.subscribe((u) => this.onConversationUpdated(u)),
      h.connected$.subscribe((e) => void this.resync(e.reconnect)),
    ];
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
    await this.loadConversations();
    void this.hub.connect();
  }

  async stop(): Promise<void> {
    this.subs.forEach((s) => s.unsubscribe());
    this.subs = [];
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.typingTimers.forEach((t) => clearTimeout(t));
    this.typingTimers.clear();
    await this.hub.disconnect();
    this.started = false;
    this.conversations.set([]);
    this.buckets.set({});
    this.typing.set({});
    this.onlineIds.set(new Set());
    this.activeId.set(null);
    this.conversationsError.set(null);
  }

  private readonly onVisibility = () => { if (document.visibilityState === 'visible') this.markActiveRead(); };

  /** After (re)connecting: re-fetch what may have changed while offline and re-join groups. */
  private async resync(reconnect: boolean) {
    await this.loadConversations(true);
    if (reconnect) await this.hub.rejoin(this.conversations());
    const id = this.activeId();
    if (id) await this.loadLatest(id);
    this.markActiveRead();
  }

  // ------------------------------------------------------------------ conversations
  async loadConversations(silent = false): Promise<void> {
    if (!silent) this.conversationsLoading.set(true);
    this.conversationsError.set(null);
    try {
      const list = await firstValueFrom(this.conversationsApi.list());
      this.conversations.set(this.sort(list));
      this.seedPresence(list);
    } catch (e) {
      this.conversationsError.set(errorMessage(e, 'Could not load your conversations.'));
    } finally {
      this.conversationsLoading.set(false);
    }
  }

  /** Adds or replaces a conversation coming from a REST response (new chat, group created ...). */
  upsertConversation(c: Conversation) {
    this.seedPresence([c]);
    this.conversations.update((list) => this.sort(list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [c, ...list]));
  }

  removeConversation(id: string) {
    this.conversations.update((l) => l.filter((c) => c.id !== id));
    this.buckets.update((b) => { const { [id]: _drop, ...rest } = b; return rest; });
    if (this.activeId() === id) this.activeId.set(null);
  }

  private sort(list: Conversation[]): Conversation[] {
    const key = (c: Conversation) => new Date(c.lastMessage?.createdAt ?? c.updatedAt).getTime();
    return [...list].sort((a, b) => key(b) - key(a));
  }

  private patch(id: string, fn: (c: Conversation) => Conversation) {
    this.conversations.update((list) => this.sort(list.map((c) => (c.id === id ? fn(c) : c))));
  }

  setActive(id: string | null) { this.activeId.set(id); }

  async openConversation(id: string): Promise<void> {
    this.activeId.set(id);
    const b = this.buckets()[id];
    if (!b?.loaded) await this.loadLatest(id);
    this.markActiveRead();
  }

  // ------------------------------------------------------------------ messages
  private setBucket(id: string, fn: (b: MessageBucket) => MessageBucket) {
    this.buckets.update((all) => ({ ...all, [id]: fn(all[id] ?? EMPTY_BUCKET) }));
  }

  /** Loads (or refreshes) the newest page, keeping any optimistic messages that are still pending. */
  async loadLatest(id: string): Promise<void> {
    this.setBucket(id, (b) => ({ ...b, loading: !b.loaded, error: false }));
    try {
      const page = await firstValueFrom(this.messagesApi.getPage(id, { pageSize: PAGE_SIZE }));
      this.setBucket(id, (b) => {
        const local = b.items.filter((m) => m.pending || m.failed);
        const serverIds = new Set(page.items.map((m) => m.id));
        const older = b.loaded ? b.items.filter((m) => !m.pending && !m.failed && !serverIds.has(m.id) && m.id < (page.items[0]?.id ?? Infinity)) : [];
        const stillLocal = local.filter((m) => !page.items.some((s) => s.clientMessageId && s.clientMessageId === m.clientMessageId));
        return { items: [...older, ...page.items, ...stillLocal], hasMore: b.loaded && older.length > 0 ? b.hasMore : page.hasMore, loading: false, loaded: true, error: false };
      });
    } catch (e) {
      this.setBucket(id, (b) => ({ ...b, loading: false, error: true }));
      this.notify.error(errorMessage(e, 'Could not load messages.'));
    }
  }

  async loadOlder(id: string): Promise<void> {
    const b = this.buckets()[id];
    if (!b || !b.hasMore || b.loading) return;
    const first = b.items.find((m) => !m.pending && !m.failed);
    if (!first) return;
    this.setBucket(id, (x) => ({ ...x, loading: true }));
    try {
      const page = await firstValueFrom(this.messagesApi.getPage(id, { pageSize: PAGE_SIZE, beforeMessageId: first.id }));
      this.setBucket(id, (x) => {
        const have = new Set(x.items.map((m) => m.id));
        return { ...x, items: [...page.items.filter((m) => !have.has(m.id)), ...x.items], hasMore: page.hasMore, loading: false };
      });
    } catch (e) {
      this.setBucket(id, (x) => ({ ...x, loading: false }));
      this.notify.error(errorMessage(e, 'Could not load older messages.'));
    }
  }

  /** Inserts or merges a message. Matches by id first, then by clientMessageId (replaces the optimistic copy). */
  private upsert(m: Message) {
    this.setBucket(m.conversationId, (b) => {
      let idx = b.items.findIndex((x) => x.id === m.id);
      if (idx < 0 && m.clientMessageId) idx = b.items.findIndex((x) => x.clientMessageId === m.clientMessageId);
      const items = [...b.items];
      if (idx >= 0) items[idx] = { ...m };
      else items.push({ ...m });
      items.sort((a, c) => (a.pending ? 1 : 0) - (c.pending ? 1 : 0) || a.id - c.id || 0);
      return { ...b, items };
    });
  }

  /** Optimistic send: the bubble appears instantly and is reconciled with the server copy later. */
  async send(conversationId: string, content: string, opts: { replyTo?: Message | null; attachmentIds?: string[]; attachments?: Message['attachments'] } = {}): Promise<void> {
    const me = this.auth.user();
    if (!me) return;
    const clientMessageId = crypto.randomUUID();
    const temp: Message = {
      id: -Date.now(), conversationId, senderId: me.id, senderName: me.displayName, senderPicture: me.profilePicture,
      content: content || null, messageType: opts.attachments?.length ? this.typeOfAttachment(opts.attachments[0].contentType) : 'Text',
      createdAt: new Date().toISOString(), updatedAt: null, isEdited: false, isDeleted: false,
      replyTo: opts.replyTo ? { id: opts.replyTo.id, senderId: opts.replyTo.senderId, senderName: opts.replyTo.senderName, content: opts.replyTo.content, messageType: opts.replyTo.messageType, isDeleted: opts.replyTo.isDeleted } : null,
      attachments: opts.attachments ?? [], reactions: [], status: 'Sent', clientMessageId, pending: true,
    };
    this.upsertOptimistic(temp);
    await this.dispatch(temp, { content: content || null, replyToMessageId: opts.replyTo?.id ?? null, attachmentIds: opts.attachmentIds ?? [], clientMessageId });
  }

  async retry(m: Message): Promise<void> {
    if (!m.clientMessageId) return;
    this.setBucket(m.conversationId, (b) => ({ ...b, items: b.items.map((x) => (x.id === m.id ? { ...x, pending: true, failed: false } : x)) }));
    await this.dispatch(m, { content: m.content, replyToMessageId: m.replyTo?.id ?? null, attachmentIds: m.attachments.map((a) => a.id), clientMessageId: m.clientMessageId });
  }

  discardFailed(m: Message) {
    this.setBucket(m.conversationId, (b) => ({ ...b, items: b.items.filter((x) => x.id !== m.id) }));
  }

  private upsertOptimistic(temp: Message) {
    this.setBucket(temp.conversationId, (b) => ({ ...b, loaded: true, items: [...b.items, temp] }));
  }

  private async dispatch(temp: Message, req: { content: string | null; replyToMessageId: number | null; attachmentIds: string[]; clientMessageId: string }) {
    try {
      // Prefer the hub (one round trip, same pipeline as everyone else); fall back to REST when the hub is down.
      const saved = this.hub.isConnected
        ? await this.hub.sendMessage(temp.conversationId, req)
        : await firstValueFrom(this.messagesApi.send(temp.conversationId, req));
      this.upsert(saved);
      this.touchConversationFromMessage(saved, false);
    } catch (e) {
      this.setBucket(temp.conversationId, (b) => ({ ...b, items: b.items.map((x) => (x.clientMessageId === req.clientMessageId ? { ...x, pending: false, failed: true } : x)) }));
      this.notify.error(errorMessage(e, 'Message not sent.'));
    }
  }

  async edit(m: Message, content: string): Promise<void> {
    try {
      const updated = this.hub.isConnected ? await this.hub.editMessage(m.id, content) : await firstValueFrom(this.messagesApi.edit(m.id, content));
      this.onMessageUpdated(updated);
    } catch (e) { this.notify.error(errorMessage(e, 'Could not edit the message.')); }
  }

  async remove(m: Message, forEveryone: boolean): Promise<void> {
    try {
      if (this.hub.isConnected) await this.hub.deleteMessage(m.id, forEveryone);
      else await firstValueFrom(this.messagesApi.delete(m.id, forEveryone));
      this.onMessageDeleted({ conversationId: m.conversationId, messageId: m.id, forEveryone, deletedByUserId: this.meId() });
    } catch (e) { this.notify.error(errorMessage(e, 'Could not delete the message.')); }
  }

  async react(m: Message, emoji: string): Promise<void> {
    try { this.onMessageUpdated(await firstValueFrom(this.messagesApi.react(m.id, emoji))); }
    catch (e) { this.notify.error(errorMessage(e, 'Could not add the reaction.')); }
  }

  // ------------------------------------------------------------------ read / delivered
  /** Marks the open conversation read when the tab is visible. Safe to call often (debounced). */
  markActiveRead() {
    if (this.markReadTimer) clearTimeout(this.markReadTimer);
    this.markReadTimer = setTimeout(() => void this.doMarkActiveRead(), 250);
  }

  private async doMarkActiveRead() {
    const id = this.activeId();
    if (!id || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    const conv = this.conversations().find((c) => c.id === id);
    const items = this.buckets()[id]?.items ?? [];
    const latest = [...items].reverse().find((m) => !m.pending && !m.failed);
    if (!conv || !latest) return;
    const mine = conv.members.find((m) => m.userId === this.meId());
    const alreadyRead = (mine?.lastReadMessageId ?? 0) >= latest.id;
    if (alreadyRead && conv.unreadCount === 0) return;
    // optimistic local update; the MessageRead event for ourselves confirms it
    this.patch(id, (c) => ({ ...c, unreadCount: 0, members: c.members.map((m) => (m.userId === this.meId() ? { ...m, lastReadMessageId: Math.max(m.lastReadMessageId ?? 0, latest.id) } : m)) }));
    try {
      if (this.hub.isConnected) await this.hub.markMessageAsRead(latest.id);
      else await firstValueFrom(this.messagesApi.markRead(latest.id));
    } catch { /* will be retried on next activity */ }
  }

  // ------------------------------------------------------------------ typing
  notifyTyping(conversationId: string) {
    const now = Date.now();
    if (now - (this.lastTypingSent.get(conversationId) ?? 0) < 2500) return;
    this.lastTypingSent.set(conversationId, now);
    this.hub.userTyping(conversationId).catch(() => undefined);
  }

  notifyStoppedTyping(conversationId: string) {
    if (!this.lastTypingSent.has(conversationId)) return;
    this.lastTypingSent.delete(conversationId);
    this.hub.userStoppedTyping(conversationId).catch(() => undefined);
  }

  typingNames(conversationId: string): string[] {
    return Object.values(this.typing()[conversationId] ?? {});
  }

  // ------------------------------------------------------------------ presence
  isOnline(userId: string): boolean { return this.onlineIds().has(userId); }

  private seedPresence(list: Conversation[]) {
    const ids = new Set(this.onlineIds());
    for (const c of list) for (const m of c.members) { if (m.isOnline && m.userId !== this.meId()) ids.add(m.userId); }
    this.onlineIds.set(ids);
  }

  private setOnline(userId: string, online: boolean, lastSeen: string | null) {
    this.onlineIds.update((s) => { const n = new Set(s); if (online) n.add(userId); else n.delete(userId); return n; });
    if (!online) {
      this.conversations.update((list) => list.map((c) => ({ ...c, members: c.members.map((m) => (m.userId === userId ? { ...m, lastSeen: lastSeen ?? m.lastSeen, isOnline: false } : m)) })));
    }
  }

  // ------------------------------------------------------------------ helpers for the UI
  statusOf(m: Message): DisplayStatus {
    if (m.failed) return 'Failed';
    if (m.pending) return 'Sending';
    const conv = this.conversations().find((c) => c.id === m.conversationId);
    return conv ? computeStatus(m.id, m.senderId, conv.members) : m.status;
  }

  private typeOfAttachment(contentType: string): MessageType {
    if (contentType.startsWith('image/')) return 'Image';
    if (contentType.startsWith('video/')) return 'Video';
    if (contentType.startsWith('audio/')) return 'Audio';
    return 'Document';
  }

  // ------------------------------------------------------------------ server events
  private touchConversationFromMessage(m: Message, countUnread: boolean) {
    this.patch(m.conversationId, (c) => {
      const newer = !c.lastMessage || m.id >= c.lastMessage.id;
      return {
        ...c,
        updatedAt: newer ? m.createdAt : c.updatedAt,
        unreadCount: countUnread ? c.unreadCount + 1 : c.unreadCount,
        lastMessage: newer ? { id: m.id, senderId: m.senderId, senderName: m.senderName, preview: previewOf(m.content, m.messageType, m.isDeleted), messageType: m.messageType, isDeleted: m.isDeleted, createdAt: m.createdAt } : c.lastMessage,
      };
    });
  }

  private async onNewMessage(m: Message) {
    const known = this.conversations().some((c) => c.id === m.conversationId);
    if (!known) {
      // first message of a conversation we haven't seen yet (e.g. someone just started a chat with us)
      try { this.upsertConversation(await firstValueFrom(this.conversationsApi.get(m.conversationId))); } catch { return; }
      try { await this.hub.joinConversation(m.conversationId); } catch { /* server already joined us */ }
    }
    const fromMe = m.senderId === this.meId();
    const watching = this.activeId() === m.conversationId && typeof document !== 'undefined' && document.visibilityState === 'visible';
    // never count it as unread if we are looking at it, or it is our own message from another tab/device
    const alreadyThere = (this.buckets()[m.conversationId]?.items ?? []).some((x) => x.id === m.id);
    this.upsert(m);
    if (!alreadyThere) this.touchConversationFromMessage(m, !fromMe && !watching);
    if (!fromMe) {
      this.clearTyping(m.conversationId, m.senderId);
      // our client received it -> tell the server so the sender sees "Delivered"
      this.hub.messageDelivered(m.id).catch(() => undefined);
      if (watching) this.markActiveRead();
    }
  }

  private onMessageUpdated(m: Message) {
    this.setBucket(m.conversationId, (b) => ({ ...b, items: b.items.map((x) => (x.id === m.id ? { ...m } : x)) }));
    this.patch(m.conversationId, (c) => (c.lastMessage?.id === m.id ? { ...c, lastMessage: { ...c.lastMessage, preview: previewOf(m.content, m.messageType, m.isDeleted), isDeleted: m.isDeleted } } : c));
  }

  private onMessageDeleted(d: MessageDeleted) {
    if (!d.forEveryone) {
      // "delete for me": the message disappears from my view only
      this.setBucket(d.conversationId, (b) => ({ ...b, items: b.items.filter((x) => x.id !== d.messageId) }));
      this.loadConversationsSilentPreview(d.conversationId, d.messageId);
      return;
    }
    this.setBucket(d.conversationId, (b) => ({
      ...b,
      items: b.items.map((x) => (x.id === d.messageId ? { ...x, isDeleted: true, content: null, attachments: [], reactions: [] } : x)).map((x) => (x.replyTo?.id === d.messageId ? { ...x, replyTo: { ...x.replyTo, isDeleted: true, content: null } } : x)),
    }));
    this.patch(d.conversationId, (c) => (c.lastMessage?.id === d.messageId ? { ...c, lastMessage: { ...c.lastMessage, isDeleted: true, preview: null } } : c));
  }

  /** After deleting the last message "for me" the preview must fall back to the previous message. */
  private loadConversationsSilentPreview(conversationId: string, messageId: number) {
    const c = this.conversations().find((x) => x.id === conversationId);
    if (c?.lastMessage?.id !== messageId) return;
    void firstValueFrom(this.conversationsApi.get(conversationId)).then((fresh) => this.patch(conversationId, (old) => ({ ...fresh, members: old.members }))).catch(() => undefined);
  }

  private onStatusUpdate(u: MessageStatusUpdate, kind: 'delivered' | 'read') {
    this.patch(u.conversationId, (c) => ({
      ...c,
      unreadCount: kind === 'read' && u.userId === this.meId() ? 0 : c.unreadCount,
      members: c.members.map((m) => (m.userId !== u.userId ? m : kind === 'read'
        ? { ...m, lastReadMessageId: Math.max(m.lastReadMessageId ?? 0, u.upToMessageId), lastDeliveredMessageId: Math.max(m.lastDeliveredMessageId ?? 0, u.upToMessageId) }
        : { ...m, lastDeliveredMessageId: Math.max(m.lastDeliveredMessageId ?? 0, u.upToMessageId) })),
    }));
  }

  private onConversationUpdated(u: ConversationUpdate) {
    const me = this.meId();
    if (!u.members.some((m) => m.userId === me)) {
      // we were removed (or left from another tab)
      if (this.conversations().some((c) => c.id === u.id)) {
        const wasActive = this.activeId() === u.id;
        this.removeConversation(u.id);
        if (wasActive) this.notify.info('You are no longer a member of that conversation.');
      }
      return;
    }
    for (const m of u.members) if (m.isOnline && m.userId !== me) this.setOnline(m.userId, true, null);
    const exists = this.conversations().some((c) => c.id === u.id);
    if (!exists) {
      void firstValueFrom(this.conversationsApi.get(u.id)).then((c) => this.upsertConversation(c)).then(() => this.hub.joinConversation(u.id)).catch(() => undefined);
      return;
    }
    this.patch(u.id, (c) => {
      const other = u.isGroup ? null : u.members.find((m) => m.userId !== me);
      return {
        ...c,
        isGroup: u.isGroup,
        name: u.isGroup ? u.name : other?.displayName ?? c.name,
        picture: u.isGroup ? u.picture : other?.profilePicture ?? c.picture,
        updatedAt: u.updatedAt,
        myRole: u.members.find((m) => m.userId === me)?.role ?? c.myRole,
        members: u.members,
      };
    });
  }

  private onTyping(t: Typing) {
    if (t.userId === this.meId()) return;
    this.typing.update((all) => ({ ...all, [t.conversationId]: { ...(all[t.conversationId] ?? {}), [t.userId]: t.displayName } }));
    const key = `${t.conversationId}:${t.userId}`;
    clearTimeout(this.typingTimers.get(key));
    this.typingTimers.set(key, setTimeout(() => this.clearTyping(t.conversationId, t.userId), TYPING_TTL_MS));
  }

  private clearTyping(conversationId: string, userId: string) {
    const key = `${conversationId}:${userId}`;
    clearTimeout(this.typingTimers.get(key));
    this.typingTimers.delete(key);
    this.typing.update((all) => {
      const room = all[conversationId];
      if (!room || !(userId in room)) return all;
      const { [userId]: _gone, ...rest } = room;
      return { ...all, [conversationId]: rest };
    });
  }
}
