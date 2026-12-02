using Chat.Domain.Enums;

namespace Chat.Application.DTOs;

// ---------- Auth / Users ----------
public record RegisterRequest(string Email, string UserName, string FullName, string? DisplayName, string Password);
public record LoginRequest(string EmailOrUserName, string Password);
public record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public record UpdateProfileRequest(string FullName, string DisplayName, string? Bio);

public record UserSummaryDto(Guid Id, string UserName, string DisplayName, string? ProfilePicture, bool IsOnline, DateTime? LastSeen);
public record UserProfileDto(Guid Id, string UserName, string FullName, string DisplayName, string? ProfilePicture, string? Bio, DateTime CreatedAt, bool IsOnline, DateTime? LastSeen);
public record CurrentUserDto(Guid Id, string UserName, string Email, string FullName, string DisplayName, string? ProfilePicture, string? Bio, DateTime CreatedAt);

/// <summary>Returned by login/register. The JWT itself is NEVER in the body (HttpOnly cookie only).</summary>
public record AuthResponse(CurrentUserDto User, string CsrfToken);
public record AuthStatusDto(bool IsAuthenticated, Guid? UserId);
public record AuthTokenResult(CurrentUserDto User, string Token, DateTime ExpiresAtUtc);

// ---------- Conversations ----------
public record ConversationMemberDto(
    Guid UserId, string DisplayName, string UserName, string? ProfilePicture,
    ConversationRole Role, DateTime JoinedAt, long? LastReadMessageId, long? LastDeliveredMessageId,
    bool IsOnline, DateTime? LastSeen);

public record LastMessageDto(long Id, Guid SenderId, string? SenderName, string? Preview, MessageType MessageType, bool IsDeleted, DateTime CreatedAt);

public record ConversationDto(
    Guid Id, bool IsGroup, string? Name, string? Picture, Guid? OtherUserId, Guid CreatedByUserId,
    DateTime CreatedAt, DateTime UpdatedAt, int UnreadCount, bool IsMuted, ConversationRole MyRole,
    LastMessageDto? LastMessage, IReadOnlyList<ConversationMemberDto> Members);

/// <summary>Viewer-agnostic payload of the ConversationUpdated event. Clients merge it into their list (fetch GET /conversations/{id} if unknown).</summary>
public record ConversationUpdateDto(Guid Id, bool IsGroup, string? Name, string? Picture, DateTime UpdatedAt, IReadOnlyList<ConversationMemberDto> Members);

public record CreateGroupRequest(string Name, List<Guid> MemberIds);
public record AddMembersRequest(List<Guid> UserIds);
public record UpdateGroupRequest(string Name);
public record UpdateMemberRoleRequest(ConversationRole Role);
public record MuteRequest(bool IsMuted);

// ---------- Messages ----------
public record AttachmentDto(Guid Id, string FileName, string FileUrl, string ContentType, long FileSize);
public record ReplyPreviewDto(long Id, Guid SenderId, string? SenderName, string? Content, MessageType MessageType, bool IsDeleted);
public record ReactionDto(string Emoji, Guid UserId);

public record MessageDto(
    long Id, Guid ConversationId, Guid SenderId, string SenderName, string? SenderPicture,
    string? Content, MessageType MessageType, DateTime CreatedAt, DateTime? UpdatedAt,
    bool IsEdited, bool IsDeleted, ReplyPreviewDto? ReplyTo,
    IReadOnlyList<AttachmentDto> Attachments, IReadOnlyList<ReactionDto> Reactions,
    MessageStatus Status, string? ClientMessageId);

public record SendMessageRequest(string? Content, long? ReplyToMessageId, List<Guid>? AttachmentIds, string? ClientMessageId);
public record EditMessageRequest(string Content);
public record ReactRequest(string Emoji);
public record MarkReadRequest(long? UpToMessageId);
public record ReadReceiptDto(Guid UserId, string DisplayName, DateTime ReadAt);

// ---------- Real-time payloads ----------
public record MessageStatusUpdateDto(Guid ConversationId, Guid UserId, long UpToMessageId, DateTime At);
public record MessageDeletedDto(Guid ConversationId, long MessageId, bool ForEveryone, Guid DeletedByUserId);
public record TypingDto(Guid ConversationId, Guid UserId, string DisplayName);
public record PresenceDto(Guid UserId, bool IsOnline, DateTime? LastSeen);
