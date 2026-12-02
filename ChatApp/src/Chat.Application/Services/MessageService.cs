using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Domain.Entities;
using Chat.Domain.Enums;

namespace Chat.Application.Services;

public interface IMessageService
{
    Task<MessageDto> SendAsync(Guid userId, Guid conversationId, SendMessageRequest request, CancellationToken ct);
    Task<PagedResult<MessageDto>> GetPageAsync(Guid userId, Guid conversationId, int pageNumber, int pageSize, long? beforeMessageId, CancellationToken ct);
    Task<MessageDto> EditAsync(Guid userId, long messageId, EditMessageRequest request, CancellationToken ct);
    Task DeleteAsync(Guid userId, long messageId, bool forEveryone, CancellationToken ct);
    Task MarkReadAsync(Guid userId, Guid conversationId, long? upToMessageId, CancellationToken ct);
    Task MarkReadByMessageAsync(Guid userId, long messageId, CancellationToken ct);
    Task MarkDeliveredAsync(Guid userId, long messageId, CancellationToken ct);
    Task<MessageDto> ReactAsync(Guid userId, long messageId, ReactRequest request, CancellationToken ct);
    Task<IReadOnlyList<ReadReceiptDto>> GetReadReceiptsAsync(Guid userId, long messageId, CancellationToken ct);
}

public class MessageService(
    IMessageRepository messages, IConversationRepository conversations, IUnitOfWork uow,
    IChatNotifier notifier, IFileStorage storage, IRequestValidator validator) : IMessageService
{
    public async Task<MessageDto> SendAsync(Guid userId, Guid conversationId, SendMessageRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        _ = await conversations.GetMemberAsync(conversationId, userId, ct) ?? throw new NotFoundException("Conversation not found.");

        // Idempotency: a retry after reconnect carries the same ClientMessageId -> return the stored message, don't re-broadcast.
        if (!string.IsNullOrEmpty(request.ClientMessageId))
        {
            var existingId = await messages.FindIdByClientMessageIdAsync(userId, conversationId, request.ClientMessageId, ct);
            if (existingId.HasValue) return await LoadDtoAsync(existingId.Value, conversationId, ct);
        }

        long? replyId = null;
        if (request.ReplyToMessageId.HasValue)
        {
            if (!await messages.ExistsInConversationAsync(request.ReplyToMessageId.Value, conversationId, ct))
                throw new BadRequestException("The message you are replying to was not found in this conversation.");
            replyId = request.ReplyToMessageId;
        }

        var attachmentIds = request.AttachmentIds?.Distinct().ToList() ?? new List<Guid>();
        var attachments = attachmentIds.Count == 0
            ? new List<MessageAttachment>()
            : await messages.GetPendingAttachmentsAsync(attachmentIds, userId, conversationId, ct);
        if (attachments.Count != attachmentIds.Count) throw new BadRequestException("One or more attachments are invalid or already used.");

        var type = MessageType.Text;
        if (attachments.Count > 0)
            type = FileRules.TryClassify(attachments[0].FileName, attachments[0].ContentType, out var t) ? t : MessageType.Document;

        var now = DateTime.UtcNow;
        var message = new Message
        {
            ConversationId = conversationId,
            SenderId = userId,
            Content = string.IsNullOrWhiteSpace(request.Content) ? null : request.Content.Trim(),
            MessageType = type,
            CreatedAt = now,
            ReplyToMessageId = replyId,
            ClientMessageId = string.IsNullOrEmpty(request.ClientMessageId) ? null : request.ClientMessageId
        };
        foreach (var a in attachments) message.Attachments.Add(a);
        await messages.AddAsync(message, ct);
        var conv = await conversations.GetByIdAsync(conversationId, ct);
        if (conv != null) conv.UpdatedAt = now;

        try
        {
            await uow.SaveChangesAsync(ct); // persisted BEFORE anyone is notified
        }
        catch (DuplicateKeyException) when (!string.IsNullOrEmpty(request.ClientMessageId))
        {
            var id = await messages.FindIdByClientMessageIdAsync(userId, conversationId, request.ClientMessageId!, ct)
                     ?? throw new ConflictException("Duplicate client message id.");
            return await LoadDtoAsync(id, conversationId, ct);
        }

        var dto = await LoadDtoAsync(message.Id, conversationId, ct);
        await notifier.MessageCreatedAsync(dto, ct);
        return dto;
    }

    public async Task<PagedResult<MessageDto>> GetPageAsync(Guid userId, Guid conversationId, int pageNumber, int pageSize, long? beforeMessageId, CancellationToken ct)
    {
        var member = await conversations.GetMemberAsync(conversationId, userId, ct) ?? throw new NotFoundException("Conversation not found.");
        pageNumber = Math.Max(1, pageNumber);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var (items, total) = await messages.GetPageAsync(conversationId, userId, member.JoinedAt, pageNumber, pageSize, beforeMessageId, ct);
        var members = await conversations.GetMembersAsync(conversationId, ct);
        var withStatus = items.Select(m => m with { Status = MessageStatusCalculator.Compute(m.Id, m.SenderId, members) }).ToList();
        var skip = beforeMessageId.HasValue ? 0 : (pageNumber - 1) * pageSize;
        return new PagedResult<MessageDto>(withStatus, pageNumber, pageSize, total, skip + items.Count < total);
    }

    public async Task<MessageDto> EditAsync(Guid userId, long messageId, EditMessageRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        await RequireMemberAsync(message.ConversationId, userId, "Message not found.", ct);
        if (message.SenderId != userId) throw new ForbiddenException("You can only edit your own messages.");
        if (message.IsDeleted) throw new BadRequestException("Deleted messages cannot be edited.");
        message.Edit(request.Content.Trim(), DateTime.UtcNow);
        await uow.SaveChangesAsync(ct);
        var dto = await LoadDtoAsync(messageId, message.ConversationId, ct);
        await notifier.MessageUpdatedAsync(dto, ct);
        return dto;
    }

    public async Task DeleteAsync(Guid userId, long messageId, bool forEveryone, CancellationToken ct)
    {
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        var member = await conversations.GetMemberAsync(message.ConversationId, userId, ct) ?? throw new NotFoundException("Message not found.");

        if (forEveryone)
        {
            var conv = await conversations.GetByIdAsync(message.ConversationId, ct);
            var isGroupAdmin = conv is { IsGroup: true } && member.IsAdmin;
            if (message.SenderId != userId && !isGroupAdmin) throw new ForbiddenException("You can only delete your own messages for everyone.");
            if (message.IsDeleted) return;

            var attachments = await messages.GetAttachmentsOfMessageAsync(messageId, ct);
            message.MarkDeleted(DateTime.UtcNow);
            messages.RemoveAttachments(attachments);
            await uow.SaveChangesAsync(ct);
            foreach (var a in attachments) await storage.DeleteAsync("attachments", a.StorageKey, ct);
            await notifier.MessageDeletedAsync(new MessageDeletedDto(message.ConversationId, messageId, true, userId), null, ct);
        }
        else
        {
            if (!await messages.HasUserDeletedAsync(messageId, userId, ct))
            {
                messages.AddUserDeletion(new MessageUserDeletion { MessageId = messageId, UserId = userId, DeletedAt = DateTime.UtcNow });
                await uow.SaveChangesAsync(ct);
            }
            await notifier.MessageDeletedAsync(new MessageDeletedDto(message.ConversationId, messageId, false, userId), userId, ct);
        }
    }

    public async Task MarkReadByMessageAsync(Guid userId, long messageId, CancellationToken ct)
    {
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        await MarkReadAsync(userId, message.ConversationId, messageId, ct);
    }

    public async Task MarkReadAsync(Guid userId, Guid conversationId, long? upToMessageId, CancellationToken ct)
    {
        var member = await conversations.GetMemberAsync(conversationId, userId, ct) ?? throw new NotFoundException("Conversation not found.");
        var latest = await messages.GetLatestMessageIdAsync(conversationId, ct);
        if (latest is null) return;
        var upTo = Math.Min(upToMessageId ?? latest.Value, latest.Value);

        if (member.LastReadMessageId >= upTo) return; // nothing new

        // Only messages of THIS conversation, from OTHER users, not already receipted.
        var ids = await messages.GetUnreadIdsAsync(conversationId, userId, member.LastReadMessageId, upTo, ct);
        var now = DateTime.UtcNow;
        messages.AddReadReceipts(ids.Select(id => new MessageReadReceipt { MessageId = id, UserId = userId, ReadAt = now }));
        member.AdvanceRead(upTo);
        member.AdvanceDelivered(upTo); // read implies delivered
        await uow.SaveChangesAsync(ct);
        await notifier.MessageReadAsync(new MessageStatusUpdateDto(conversationId, userId, upTo, now), ct);
    }

    public async Task MarkDeliveredAsync(Guid userId, long messageId, CancellationToken ct)
    {
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        var member = await conversations.GetMemberAsync(message.ConversationId, userId, ct) ?? throw new NotFoundException("Message not found.");
        if (message.SenderId == userId) return; // senders don't "deliver" to themselves
        if (!member.AdvanceDelivered(messageId)) return;
        await uow.SaveChangesAsync(ct);
        await notifier.MessageDeliveredAsync(new MessageStatusUpdateDto(message.ConversationId, userId, messageId, DateTime.UtcNow), ct);
    }

    public async Task<MessageDto> ReactAsync(Guid userId, long messageId, ReactRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        await RequireMemberAsync(message.ConversationId, userId, "Message not found.", ct);
        if (message.IsDeleted) throw new BadRequestException("You cannot react to a deleted message.");

        var emoji = request.Emoji.Trim();
        var existing = await messages.GetReactionAsync(messageId, userId, ct);
        if (existing is null) messages.AddReaction(new MessageReaction { MessageId = messageId, UserId = userId, Emoji = emoji, CreatedAt = DateTime.UtcNow });
        else if (existing.Emoji == emoji) messages.RemoveReaction(existing); // same emoji again = toggle off
        else existing.Emoji = emoji;
        await uow.SaveChangesAsync(ct);

        var dto = await LoadDtoAsync(messageId, message.ConversationId, ct);
        await notifier.MessageUpdatedAsync(dto, ct);
        return dto;
    }

    public async Task<IReadOnlyList<ReadReceiptDto>> GetReadReceiptsAsync(Guid userId, long messageId, CancellationToken ct)
    {
        var message = await messages.GetByIdAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        await RequireMemberAsync(message.ConversationId, userId, "Message not found.", ct);
        return await messages.GetReadReceiptsAsync(messageId, ct);
    }

    private async Task RequireMemberAsync(Guid conversationId, Guid userId, string notFoundMessage, CancellationToken ct)
    {
        if (!await conversations.IsMemberAsync(conversationId, userId, ct)) throw new NotFoundException(notFoundMessage);
    }

    private async Task<MessageDto> LoadDtoAsync(long messageId, Guid conversationId, CancellationToken ct)
    {
        var dto = await messages.GetDtoAsync(messageId, ct) ?? throw new NotFoundException("Message not found.");
        var members = await conversations.GetMembersAsync(conversationId, ct);
        return dto with { Status = MessageStatusCalculator.Compute(dto.Id, dto.SenderId, members) };
    }
}
