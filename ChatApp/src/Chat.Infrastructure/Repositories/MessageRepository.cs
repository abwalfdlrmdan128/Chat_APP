using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Domain.Entities;
using Chat.Domain.Enums;
using Chat.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Chat.Infrastructure.Repositories;

public class MessageRepository(AppDbContext db) : IMessageRepository
{
    private sealed class MessageRow
    {
        public long Id { get; set; }
        public Guid ConversationId { get; set; }
        public Guid SenderId { get; set; }
        public string SenderName { get; set; } = string.Empty;
        public string? SenderPicture { get; set; }
        public string? Content { get; set; }
        public MessageType MessageType { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime? UpdatedAt { get; set; }
        public bool IsEdited { get; set; }
        public bool IsDeleted { get; set; }
        public string? ClientMessageId { get; set; }
        public long? ReplyId { get; set; }
        public Guid? ReplySenderId { get; set; }
        public string? ReplySenderName { get; set; }
        public string? ReplyContent { get; set; }
        public MessageType? ReplyType { get; set; }
        public bool? ReplyIsDeleted { get; set; }
    }

    public async Task AddAsync(Message message, CancellationToken ct) => await db.Messages.AddAsync(message, ct);

    public Task<Message?> GetByIdAsync(long id, CancellationToken ct) => db.Messages.FirstOrDefaultAsync(m => m.Id == id, ct);

    public async Task<MessageDto?> GetDtoAsync(long id, CancellationToken ct) =>
        (await MaterializeAsync(db.Messages.AsNoTracking().Where(m => m.Id == id), ct)).FirstOrDefault();

    public async Task<(IReadOnlyList<MessageDto> Items, int Total)> GetPageAsync(Guid conversationId, Guid viewerId, DateTime visibleFrom,
        int pageNumber, int pageSize, long? beforeMessageId, CancellationToken ct)
    {
        var q = db.Messages.AsNoTracking()
            .Where(m => m.ConversationId == conversationId && m.CreatedAt >= visibleFrom && !m.UserDeletions.Any(d => d.UserId == viewerId));
        if (beforeMessageId.HasValue) q = q.Where(m => m.Id < beforeMessageId.Value);

        var total = await q.CountAsync(ct);
        var skip = beforeMessageId.HasValue ? 0 : (pageNumber - 1) * pageSize;
        var page = q.OrderByDescending(m => m.Id).Skip(skip).Take(pageSize);
        var items = await MaterializeAsync(page, ct);
        items.Reverse(); // newest-first query -> chronological order for the UI
        return (items, total);
    }

    private async Task<List<MessageDto>> MaterializeAsync(IQueryable<Message> query, CancellationToken ct)
    {
        var rows = await query.Select(m => new MessageRow
        {
            Id = m.Id, ConversationId = m.ConversationId, SenderId = m.SenderId,
            SenderName = m.Sender!.DisplayName, SenderPicture = m.Sender.ProfilePicture,
            Content = m.Content, MessageType = m.MessageType, CreatedAt = m.CreatedAt, UpdatedAt = m.UpdatedAt,
            IsEdited = m.IsEdited, IsDeleted = m.IsDeleted, ClientMessageId = m.ClientMessageId,
            ReplyId = m.ReplyToMessageId,
            ReplySenderId = (Guid?)m.ReplyToMessage!.SenderId,
            ReplySenderName = m.ReplyToMessage.Sender!.DisplayName,
            ReplyContent = m.ReplyToMessage.Content,
            ReplyType = (MessageType?)m.ReplyToMessage.MessageType,
            ReplyIsDeleted = (bool?)m.ReplyToMessage.IsDeleted
        }).ToListAsync(ct);
        if (rows.Count == 0) return new List<MessageDto>();

        var ids = rows.Select(r => r.Id).ToList();
        var attachments = (await db.MessageAttachments.AsNoTracking()
                .Where(a => a.MessageId != null && ids.Contains(a.MessageId.Value))
                .Select(a => new { MessageId = a.MessageId!.Value, a.Id, a.FileName, a.FileUrl, a.ContentType, a.FileSize })
                .ToListAsync(ct))
            .GroupBy(a => a.MessageId)
            .ToDictionary(g => g.Key, g => g.Select(a => new AttachmentDto(a.Id, a.FileName, a.FileUrl, a.ContentType, a.FileSize)).ToList());
        var reactions = (await db.MessageReactions.AsNoTracking()
                .Where(r => ids.Contains(r.MessageId))
                .Select(r => new { r.MessageId, r.Emoji, r.UserId })
                .ToListAsync(ct))
            .GroupBy(r => r.MessageId)
            .ToDictionary(g => g.Key, g => g.Select(r => new ReactionDto(r.Emoji, r.UserId)).ToList());

        return rows.Select(r =>
        {
            ReplyPreviewDto? reply = r.ReplyId.HasValue && r.ReplySenderId.HasValue
                ? new ReplyPreviewDto(r.ReplyId.Value, r.ReplySenderId.Value, r.ReplySenderName,
                    r.ReplyIsDeleted == true ? null : r.ReplyContent, r.ReplyType ?? MessageType.Text, r.ReplyIsDeleted == true)
                : null;
            IReadOnlyList<AttachmentDto> att = attachments.TryGetValue(r.Id, out var a) ? a : new List<AttachmentDto>();
            IReadOnlyList<ReactionDto> rea = !r.IsDeleted && reactions.TryGetValue(r.Id, out var re) ? re : new List<ReactionDto>();
            return new MessageDto(r.Id, r.ConversationId, r.SenderId, r.SenderName, r.SenderPicture, r.Content, r.MessageType,
                r.CreatedAt, r.UpdatedAt, r.IsEdited, r.IsDeleted, reply, att, rea, MessageStatus.Sent, r.ClientMessageId);
        }).ToList();
    }

    public Task<long?> FindIdByClientMessageIdAsync(Guid senderId, Guid conversationId, string clientMessageId, CancellationToken ct) =>
        db.Messages.AsNoTracking()
            .Where(m => m.SenderId == senderId && m.ConversationId == conversationId && m.ClientMessageId == clientMessageId)
            .Select(m => (long?)m.Id).FirstOrDefaultAsync(ct);

    public Task<bool> ExistsInConversationAsync(long messageId, Guid conversationId, CancellationToken ct) =>
        db.Messages.AsNoTracking().AnyAsync(m => m.Id == messageId && m.ConversationId == conversationId, ct);

    public Task<long?> GetLatestMessageIdAsync(Guid conversationId, CancellationToken ct) =>
        db.Messages.AsNoTracking().Where(m => m.ConversationId == conversationId).MaxAsync(m => (long?)m.Id, ct);

    public async Task<IReadOnlyList<long>> GetUnreadIdsAsync(Guid conversationId, Guid userId, long? afterId, long upToId, CancellationToken ct) =>
        await db.Messages.AsNoTracking()
            .Where(m => m.ConversationId == conversationId && m.SenderId != userId && m.Id <= upToId
                        && (afterId == null || m.Id > afterId)
                        && !m.ReadReceipts.Any(r => r.UserId == userId))
            .Select(m => m.Id).ToListAsync(ct);

    public void AddReadReceipts(IEnumerable<MessageReadReceipt> receipts) => db.MessageReadReceipts.AddRange(receipts);

    public async Task<IReadOnlyList<ReadReceiptDto>> GetReadReceiptsAsync(long messageId, CancellationToken ct) =>
        await db.MessageReadReceipts.AsNoTracking().Where(r => r.MessageId == messageId)
            .OrderBy(r => r.ReadAt)
            .Select(r => new ReadReceiptDto(r.UserId, r.User!.DisplayName, r.ReadAt)).ToListAsync(ct);

    public Task<MessageReaction?> GetReactionAsync(long messageId, Guid userId, CancellationToken ct) =>
        db.MessageReactions.FirstOrDefaultAsync(r => r.MessageId == messageId && r.UserId == userId, ct);
    public void AddReaction(MessageReaction reaction) => db.MessageReactions.Add(reaction);
    public void RemoveReaction(MessageReaction reaction) => db.MessageReactions.Remove(reaction);

    public Task<bool> HasUserDeletedAsync(long messageId, Guid userId, CancellationToken ct) =>
        db.MessageUserDeletions.AsNoTracking().AnyAsync(d => d.MessageId == messageId && d.UserId == userId, ct);
    public void AddUserDeletion(MessageUserDeletion deletion) => db.MessageUserDeletions.Add(deletion);

    public void AddAttachment(MessageAttachment attachment) => db.MessageAttachments.Add(attachment);
    public void RemoveAttachments(IEnumerable<MessageAttachment> attachments) => db.MessageAttachments.RemoveRange(attachments);
    public Task<MessageAttachment?> GetAttachmentAsync(Guid id, CancellationToken ct) =>
        db.MessageAttachments.AsNoTracking().FirstOrDefaultAsync(a => a.Id == id, ct);

    public Task<List<MessageAttachment>> GetPendingAttachmentsAsync(IReadOnlyCollection<Guid> ids, Guid uploaderId, Guid conversationId, CancellationToken ct)
    {
        var list = ids.ToList();
        return db.MessageAttachments
            .Where(a => list.Contains(a.Id) && a.UploadedById == uploaderId && a.ConversationId == conversationId && a.MessageId == null)
            .ToListAsync(ct);
    }

    public Task<List<MessageAttachment>> GetAttachmentsOfMessageAsync(long messageId, CancellationToken ct) =>
        db.MessageAttachments.Where(a => a.MessageId == messageId).ToListAsync(ct);

    public Task<List<MessageAttachment>> GetAttachmentsOfConversationAsync(Guid conversationId, CancellationToken ct) =>
        db.MessageAttachments.AsNoTracking().Where(a => a.ConversationId == conversationId).ToListAsync(ct);
}
