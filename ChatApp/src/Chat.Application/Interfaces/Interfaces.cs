using Chat.Application.DTOs;
using Chat.Domain.Entities;

namespace Chat.Application.Interfaces;

public interface IUnitOfWork
{
    /// <exception cref="Chat.Application.Common.DuplicateKeyException">on unique index violation.</exception>
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

public interface IUserRepository
{
    Task<AppUser?> GetByIdAsync(Guid id, CancellationToken ct);
    Task<UserProfileDto?> GetProfileAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<UserSummaryDto>> SearchAsync(string query, Guid excludeUserId, int take, CancellationToken ct);
    Task<(IReadOnlyList<UserSummaryDto> Items, int Total)> ListAsync(Guid excludeUserId, int pageNumber, int pageSize, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetExistingIdsAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct);
}

public interface IConversationRepository
{
    Task<Conversation?> GetByIdAsync(Guid id, CancellationToken ct);
    Task<Conversation?> GetWithMembersAsync(Guid id, CancellationToken ct);
    Task<Conversation?> GetPrivateAsync(string privateKey, CancellationToken ct);
    Task<ConversationMember?> GetMemberAsync(Guid conversationId, Guid userId, CancellationToken ct);
    Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken ct);
    Task AddAsync(Conversation conversation, CancellationToken ct);
    void Remove(Conversation conversation);
    void RemoveMember(ConversationMember member);

    Task<IReadOnlyList<ConversationDto>> GetListAsync(Guid userId, CancellationToken ct);
    Task<ConversationDto?> GetDtoAsync(Guid conversationId, Guid userId, CancellationToken ct);
    Task<IReadOnlyList<ConversationMemberDto>> GetMembersAsync(Guid conversationId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetMemberIdsAsync(Guid conversationId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetConversationIdsAsync(Guid userId, CancellationToken ct);

    /// <summary>Distinct ids of every user who shares at least one conversation with <paramref name="userId"/>.</summary>
    Task<IReadOnlyList<Guid>> GetContactIdsAsync(Guid userId, CancellationToken ct);

    /// <summary>Advances the delivery watermark of the user in every conversation (tracked; caller saves). Returns changed ones.</summary>
    Task<IReadOnlyList<(Guid ConversationId, long UpToMessageId)>> MarkAllDeliveredAsync(Guid userId, CancellationToken ct);
}

public interface IMessageRepository
{
    Task AddAsync(Message message, CancellationToken ct);
    Task<Message?> GetByIdAsync(long id, CancellationToken ct);
    Task<MessageDto?> GetDtoAsync(long id, CancellationToken ct);
    Task<(IReadOnlyList<MessageDto> Items, int Total)> GetPageAsync(Guid conversationId, Guid viewerId, DateTime visibleFrom, int pageNumber, int pageSize, long? beforeMessageId, CancellationToken ct);
    Task<long?> FindIdByClientMessageIdAsync(Guid senderId, Guid conversationId, string clientMessageId, CancellationToken ct);
    Task<bool> ExistsInConversationAsync(long messageId, Guid conversationId, CancellationToken ct);
    Task<long?> GetLatestMessageIdAsync(Guid conversationId, CancellationToken ct);
    Task<IReadOnlyList<long>> GetUnreadIdsAsync(Guid conversationId, Guid userId, long? afterId, long upToId, CancellationToken ct);
    void AddReadReceipts(IEnumerable<MessageReadReceipt> receipts);
    Task<IReadOnlyList<ReadReceiptDto>> GetReadReceiptsAsync(long messageId, CancellationToken ct);

    Task<MessageReaction?> GetReactionAsync(long messageId, Guid userId, CancellationToken ct);
    void AddReaction(MessageReaction reaction);
    void RemoveReaction(MessageReaction reaction);

    Task<bool> HasUserDeletedAsync(long messageId, Guid userId, CancellationToken ct);
    void AddUserDeletion(MessageUserDeletion deletion);

    void AddAttachment(MessageAttachment attachment);
    void RemoveAttachments(IEnumerable<MessageAttachment> attachments);
    Task<MessageAttachment?> GetAttachmentAsync(Guid id, CancellationToken ct);
    Task<List<MessageAttachment>> GetPendingAttachmentsAsync(IReadOnlyCollection<Guid> ids, Guid uploaderId, Guid conversationId, CancellationToken ct);
    Task<List<MessageAttachment>> GetAttachmentsOfMessageAsync(long messageId, CancellationToken ct);
    Task<List<MessageAttachment>> GetAttachmentsOfConversationAsync(Guid conversationId, CancellationToken ct);
}

public interface ITokenService
{
    (string Token, DateTime ExpiresAtUtc) CreateToken(AppUser user);
}

/// <summary>Storage abstraction. Local disk today; swap for Azure Blob / S3 later.</summary>
public interface IFileStorage
{
    /// <summary>Stores the stream under a server-generated name and returns the storage key.</summary>
    Task<string> SaveAsync(string container, Stream content, string extension, CancellationToken ct);
    Task<Stream?> OpenReadAsync(string container, string key, CancellationToken ct);
    Task DeleteAsync(string container, string key, CancellationToken ct);
}

/// <summary>
/// Live connection tracking. In-memory implementation is per-process; replace with a Redis-backed one
/// (and add a SignalR Redis backplane) before running more than one API instance.
/// </summary>
public interface IPresenceTracker
{
    /// <returns>true if this is the user's first active connection.</returns>
    bool UserConnected(Guid userId, string connectionId);
    /// <returns>true if that was the user's last active connection.</returns>
    bool UserDisconnected(Guid userId, string connectionId);
    bool IsOnline(Guid userId);
    IReadOnlyCollection<string> GetConnections(Guid userId);
    IReadOnlyCollection<Guid> GetOnlineUserIds();
}

/// <summary>Pushes real-time events to clients. Implemented in the API layer with SignalR.</summary>
public interface IChatNotifier
{
    Task MessageCreatedAsync(MessageDto message, CancellationToken ct);
    Task MessageUpdatedAsync(MessageDto message, CancellationToken ct);
    /// <param name="onlyForUserId">When set ("delete for me") only that user's connections are notified.</param>
    Task MessageDeletedAsync(MessageDeletedDto dto, Guid? onlyForUserId, CancellationToken ct);
    Task MessageDeliveredAsync(MessageStatusUpdateDto dto, CancellationToken ct);
    Task MessageReadAsync(MessageStatusUpdateDto dto, CancellationToken ct);
    Task ConversationUpdatedAsync(ConversationUpdateDto dto, IReadOnlyCollection<Guid> recipientUserIds, CancellationToken ct);
    Task AddUserToConversationAsync(Guid userId, Guid conversationId, CancellationToken ct);
    Task RemoveUserFromConversationAsync(Guid userId, Guid conversationId, CancellationToken ct);
    Task UserPresenceChangedAsync(IReadOnlyCollection<Guid> recipientUserIds, PresenceDto presence, CancellationToken ct);
}

public interface IRequestValidator
{
    Task ValidateAsync<T>(T request, CancellationToken ct = default);
}
