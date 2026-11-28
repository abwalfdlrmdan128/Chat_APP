using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Application.Options;
using Chat.Domain.Entities;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chat.Application.Services;

public record AttachmentDownload(Stream Stream, string FileName, string ContentType, bool Inline);

public interface IAttachmentService
{
    Task<AttachmentDto> UploadAsync(Guid userId, Guid conversationId, Stream stream, string fileName, string contentType, long length, CancellationToken ct);
    Task<AttachmentDownload> OpenAsync(Guid userId, Guid attachmentId, CancellationToken ct);
}

public class AttachmentService(IMessageRepository messages, IConversationRepository conversations, IUnitOfWork uow,
    IFileStorage storage, IOptions<FileUploadOptions> options) : IAttachmentService
{
    public const string Container = "attachments";

    public async Task<AttachmentDto> UploadAsync(Guid userId, Guid conversationId, Stream stream, string fileName, string contentType, long length, CancellationToken ct)
    {
        if (!await conversations.IsMemberAsync(conversationId, userId, ct)) throw new NotFoundException("Conversation not found.");
        var opts = options.Value;
        if (length <= 0) throw new BadRequestException("The file is empty.");
        if (length > opts.MaxFileSizeBytes) throw new BadRequestException($"File is too large (max {opts.MaxFileSizeBytes / 1024 / 1024} MB).");
        if (!FileRules.TryClassify(fileName, contentType, out var type))
            throw new BadRequestException("This file type is not allowed.");

        var seekable = await FileRules.EnsureSeekableAsync(stream, ct);
        if (type == Domain.Enums.MessageType.Image && !FileRules.HasImageSignature(seekable))
            throw new BadRequestException("The file content is not a valid image.");

        var key = await storage.SaveAsync(Container, seekable, FileRules.GetExtension(fileName), ct);
        var id = Guid.NewGuid();
        var attachment = new MessageAttachment
        {
            Id = id,
            ConversationId = conversationId,
            UploadedById = userId,
            FileName = FileRules.SafeDisplayName(fileName),
            StorageKey = key,
            FileUrl = $"/api/attachments/{id}",
            ContentType = contentType.Split(';')[0].Trim(),
            FileSize = length,
            CreatedAt = DateTime.UtcNow
        };
        messages.AddAttachment(attachment);
        await uow.SaveChangesAsync(ct);
        return new AttachmentDto(attachment.Id, attachment.FileName, attachment.FileUrl, attachment.ContentType, attachment.FileSize);
    }

    public async Task<AttachmentDownload> OpenAsync(Guid userId, Guid attachmentId, CancellationToken ct)
    {
        var a = await messages.GetAttachmentAsync(attachmentId, ct) ?? throw new NotFoundException("Attachment not found.");
        // Pending (not yet sent) uploads are visible to the uploader only; sent ones to every conversation member.
        var allowed = a.MessageId is null ? a.UploadedById == userId : await conversations.IsMemberAsync(a.ConversationId, userId, ct);
        if (!allowed) throw new NotFoundException("Attachment not found.");
        var stream = await storage.OpenReadAsync(Container, a.StorageKey, ct) ?? throw new NotFoundException("File not found.");
        return new AttachmentDownload(stream, a.FileName, a.ContentType, FileRules.IsInlineSafe(a.FileName));
    }
}

public interface IPresenceService
{
    /// <returns>Ids of the user's conversations (the hub joins this connection to their groups).</returns>
    Task<IReadOnlyList<Guid>> OnConnectedAsync(Guid userId, string connectionId, CancellationToken ct);
    Task OnDisconnectedAsync(Guid userId, string connectionId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetOnlineContactIdsAsync(Guid userId, CancellationToken ct);
}

public class PresenceService(IPresenceTracker tracker, IUserRepository users, IConversationRepository conversations,
    IUnitOfWork uow, IChatNotifier notifier, ILogger<PresenceService> logger) : IPresenceService
{
    public async Task<IReadOnlyList<Guid>> OnConnectedAsync(Guid userId, string connectionId, CancellationToken ct)
    {
        var first = tracker.UserConnected(userId, connectionId);
        var convIds = await conversations.GetConversationIdsAsync(userId, ct);

        if (first)
        {
            var user = await users.GetByIdAsync(userId, ct);
            if (user != null) { user.IsOnline = true; await uow.SaveChangesAsync(ct); }
            var contacts = await conversations.GetContactIdsAsync(userId, ct);
            await notifier.UserPresenceChangedAsync(contacts, new PresenceDto(userId, true, null), ct);
        }

        // Anything sent while this user was offline is now "delivered" (their client is connected and will fetch it).
        var changes = await conversations.MarkAllDeliveredAsync(userId, ct);
        if (changes.Count > 0)
        {
            await uow.SaveChangesAsync(ct);
            var now = DateTime.UtcNow;
            foreach (var (conversationId, upTo) in changes)
                await notifier.MessageDeliveredAsync(new MessageStatusUpdateDto(conversationId, userId, upTo, now), ct);
        }
        return convIds;
    }

    public async Task OnDisconnectedAsync(Guid userId, string connectionId, CancellationToken ct)
    {
        // Offline only when the LAST connection (tab/device) is gone.
        if (!tracker.UserDisconnected(userId, connectionId)) return;
        var lastSeen = DateTime.UtcNow;
        var user = await users.GetByIdAsync(userId, ct);
        if (user != null)
        {
            user.IsOnline = false;
            user.LastSeen = lastSeen;
            await uow.SaveChangesAsync(ct);
        }
        var contacts = await conversations.GetContactIdsAsync(userId, ct);
        await notifier.UserPresenceChangedAsync(contacts, new PresenceDto(userId, false, lastSeen), ct);
        logger.LogDebug("User {UserId} went offline", userId);
    }

    public async Task<IReadOnlyList<Guid>> GetOnlineContactIdsAsync(Guid userId, CancellationToken ct)
    {
        var contacts = await conversations.GetContactIdsAsync(userId, ct);
        return contacts.Where(tracker.IsOnline).ToList();
    }
}
