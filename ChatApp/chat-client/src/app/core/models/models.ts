export type MessageType = 'Text' | 'Image' | 'Video' | 'Audio' | 'Document';
export type MessageStatus = 'Sent' | 'Delivered' | 'Read';
export type ConversationRole = 'Member' | 'Admin';
/** Client-only display statuses in addition to the server ones. */
export type DisplayStatus = MessageStatus | 'Sending' | 'Failed';

// ---------- auth / users ----------
export interface RegisterRequest { email: string; userName: string; fullName: string; displayName?: string | null; password: string; }
export interface LoginRequest { emailOrUserName: string; password: string; }
export interface ChangePasswordRequest { currentPassword: string; newPassword: string; }
export interface UpdateProfileRequest { fullName: string; displayName: string; bio?: string | null; }

export interface CurrentUser { id: string; userName: string; email: string; fullName: string; displayName: string; profilePicture: string | null; bio: string | null; createdAt: string; }
export interface AuthResponse { user: CurrentUser; csrfToken: string; }
export interface AuthStatus { isAuthenticated: boolean; userId: string | null; }
export interface UserSummary { id: string; userName: string; displayName: string; profilePicture: string | null; isOnline: boolean; lastSeen: string | null; }
export interface UserProfile { id: string; userName: string; fullName: string; displayName: string; profilePicture: string | null; bio: string | null; createdAt: string; isOnline: boolean; lastSeen: string | null; }

// ---------- conversations ----------
export interface ConversationMember {
  userId: string; displayName: string; userName: string; profilePicture: string | null;
  role: ConversationRole; joinedAt: string; lastReadMessageId: number | null; lastDeliveredMessageId: number | null;
  isOnline: boolean; lastSeen: string | null;
}
export interface LastMessage { id: number; senderId: string; senderName: string | null; preview: string | null; messageType: MessageType; isDeleted: boolean; createdAt: string; }
export interface Conversation {
  id: string; isGroup: boolean; name: string | null; picture: string | null; otherUserId: string | null; createdByUserId: string;
  createdAt: string; updatedAt: string; unreadCount: number; isMuted: boolean; myRole: ConversationRole;
  lastMessage: LastMessage | null; members: ConversationMember[];
}
export interface ConversationUpdate { id: string; isGroup: boolean; name: string | null; picture: string | null; updatedAt: string; members: ConversationMember[]; }
export interface CreateGroupRequest { name: string; memberIds: string[]; }

// ---------- messages ----------
export interface Attachment { id: string; fileName: string; fileUrl: string; contentType: string; fileSize: number; }
export interface ReplyPreview { id: number; senderId: string; senderName: string | null; content: string | null; messageType: MessageType; isDeleted: boolean; }
export interface Reaction { emoji: string; userId: string; }
export interface Message {
  id: number; conversationId: string; senderId: string; senderName: string; senderPicture: string | null;
  content: string | null; messageType: MessageType; createdAt: string; updatedAt: string | null;
  isEdited: boolean; isDeleted: boolean; replyTo: ReplyPreview | null; attachments: Attachment[]; reactions: Reaction[];
  status: MessageStatus; clientMessageId: string | null;
  /** client-only flags for optimistic sends */
  pending?: boolean; failed?: boolean;
}
export interface SendMessageRequest { content?: string | null; replyToMessageId?: number | null; attachmentIds?: string[] | null; clientMessageId?: string | null; }
export interface ReadReceipt { userId: string; displayName: string; readAt: string; }
export interface PagedResult<T> { items: T[]; pageNumber: number; pageSize: number; totalCount: number; hasMore: boolean; }

// ---------- real-time payloads ----------
export interface MessageStatusUpdate { conversationId: string; userId: string; upToMessageId: number; at: string; }
export interface MessageDeleted { conversationId: string; messageId: number; forEveryone: boolean; deletedByUserId: string; }
export interface Typing { conversationId: string; userId: string; displayName: string; }
export interface UserOnline { userId: string; }
export interface UserOffline { userId: string; lastSeen: string | null; }

/** RFC 7807 problem details returned by the API. */
export interface ProblemDetails { status?: number; title?: string; detail?: string; errors?: Record<string, string[]>; }
