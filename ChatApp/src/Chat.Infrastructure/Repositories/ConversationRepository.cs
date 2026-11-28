using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Domain.Entities;
using Chat.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Chat.Infrastructure.Repositories;

public class ConversationRepository(AppDbContext db) : IConversationRepository
{
    public Task<Conversation?> GetByIdAsync(Guid id, CancellationToken ct) =>
        db.Conversations.FirstOrDefaultAsync(c => c.Id == id, ct);

    public Task<Conversation?> GetWithMembersAsync(Guid id, CancellationToken ct) =>
        db.Conversations.Include(c => c.Members).FirstOrDefaultAsync(c => c.Id == id, ct);

    public Task<Conversation?> GetPrivateAsync(string privateKey, CancellationToken ct) =>
        db.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.PrivateKey == privateKey, ct);

    public Task<ConversationMember?> GetMemberAsync(Guid conversationId, Guid userId, CancellationToken ct) =>
        db.ConversationMembers.FirstOrDefaultAsync(m => m.ConversationId == conversationId && m.UserId == userId, ct);

    public Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken ct) =>
        db.ConversationMembers.AsNoTracking().AnyAsync(m => m.ConversationId == conversationId && m.UserId == userId, ct);

    public async Task AddAsync(Conversation conversation, CancellationToken ct) => await db.Conversations.AddAsync(conversation, ct);
    public void Remove(Conversation conversation) => db.Conversations.Remove(conversation);
    public void RemoveMember(ConversationMember member) => db.ConversationMembers.Remove(member);

    public async Task<IReadOnlyList<ConversationMemberDto>> GetMembersAsync(Guid conversationId, CancellationToken ct) =>
        (await LoadMemberRowsAsync(new List<Guid> { conversationId }, ct)).Select(x => x.Dto).ToList();

    public async Task<IReadOnlyList<Guid>> GetMemberIdsAsync(Guid conversationId, CancellationToken ct) =>
        await db.ConversationMembers.AsNoTracking().Where(m => m.ConversationId == conversationId).Select(m => m.UserId).ToListAsync(ct);

    public async Task<IReadOnlyList<Guid>> GetConversationIdsAsync(Guid userId, CancellationToken ct) =>
        await db.ConversationMembers.AsNoTracking().Where(m => m.UserId == userId).Select(m => m.ConversationId).ToListAsync(ct);

    public async Task<IReadOnlyList<Guid>> GetContactIdsAsync(Guid userId, CancellationToken ct) =>
        await db.ConversationMembers.AsNoTracking()
            .Where(cm => cm.UserId != userId &&
                         db.ConversationMembers.Any(me => me.UserId == userId && me.ConversationId == cm.ConversationId))
            .Select(cm => cm.UserId).Distinct().ToListAsync(ct);

    public async Task<IReadOnlyList<(Guid ConversationId, long UpToMessageId)>> MarkAllDeliveredAsync(Guid userId, CancellationToken ct)
    {
        var rows = await db.ConversationMembers
            .Where(cm => cm.UserId == userId)
            .Select(cm => new { Member = cm, MaxId = cm.Conversation!.Messages.Where(m => m.SenderId != userId).Max(m => (long?)m.Id) })
            .ToListAsync(ct);
        var changed = new List<(Guid, long)>();
        foreach (var r in rows)
            if (r.MaxId.HasValue && r.Member.AdvanceDelivered(r.MaxId.Value))
                changed.Add((r.Member.ConversationId, r.MaxId.Value));
        return changed;
    }

    public Task<IReadOnlyList<ConversationDto>> GetListAsync(Guid userId, CancellationToken ct) => QueryAsync(userId, null, ct);

    public async Task<ConversationDto?> GetDtoAsync(Guid conversationId, Guid userId, CancellationToken ct) =>
        (await QueryAsync(userId, conversationId, ct)).FirstOrDefault();

    private async Task<IReadOnlyList<ConversationDto>> QueryAsync(Guid userId, Guid? onlyConversationId, CancellationToken ct)
    {
        var q = db.ConversationMembers.AsNoTracking().Where(cm => cm.UserId == userId);
        if (onlyConversationId.HasValue) q = q.Where(cm => cm.ConversationId == onlyConversationId.Value);

        var rows = await q.Select(cm => new
        {
            cm.ConversationId,
            cm.Conversation!.IsGroup,
            cm.Conversation.Name,
            cm.Conversation.GroupPicture,
            cm.Conversation.CreatedByUserId,
            cm.Conversation.CreatedAt,
            cm.Conversation.UpdatedAt,
            cm.Role,
            cm.IsMuted,
            Unread = cm.Conversation.Messages.Count(m =>
                m.Id > (cm.LastReadMessageId ?? 0) && m.SenderId != userId && !m.IsDeleted &&
                m.CreatedAt >= cm.JoinedAt && !m.UserDeletions.Any(d => d.UserId == userId)),
            LastMessageId = cm.Conversation.Messages
                .Where(m => m.CreatedAt >= cm.JoinedAt && !m.UserDeletions.Any(d => d.UserId == userId))
                .Max(m => (long?)m.Id)
        }).OrderByDescending(r => r.UpdatedAt).ToListAsync(ct);

        if (rows.Count == 0) return Array.Empty<ConversationDto>();

        var lastIds = rows.Where(r => r.LastMessageId.HasValue).Select(r => r.LastMessageId!.Value).ToList();
        var lastByConv = new Dictionary<Guid, LastMessageDto>();
        if (lastIds.Count > 0)
        {
            var lasts = await db.Messages.AsNoTracking().Where(m => lastIds.Contains(m.Id))
                .Select(m => new { m.Id, m.ConversationId, m.SenderId, SenderName = m.Sender!.DisplayName, m.Content, m.MessageType, m.IsDeleted, m.CreatedAt })
                .ToListAsync(ct);
            foreach (var m in lasts)
                lastByConv[m.ConversationId] = new LastMessageDto(m.Id, m.SenderId, m.SenderName, MessagePreview.Build(m.Content, m.IsDeleted), m.MessageType, m.IsDeleted, m.CreatedAt);
        }

        var convIds = rows.Select(r => r.ConversationId).ToList();
        var members = (await LoadMemberRowsAsync(convIds, ct)).GroupBy(m => m.ConversationId).ToDictionary(g => g.Key, g => g.Select(x => x.Dto).ToList());

        var result = new List<ConversationDto>(rows.Count);
        foreach (var r in rows)
        {
            var list = members.TryGetValue(r.ConversationId, out var l) ? l : new List<ConversationMemberDto>();
            string? name = r.Name, picture = r.GroupPicture;
            Guid? otherId = null;
            if (!r.IsGroup)
            {
                var other = list.FirstOrDefault(m => m.UserId != userId);
                if (other != null) { name = other.DisplayName; picture = other.ProfilePicture; otherId = other.UserId; }
            }
            lastByConv.TryGetValue(r.ConversationId, out var last);
            result.Add(new ConversationDto(r.ConversationId, r.IsGroup, name, picture, otherId, r.CreatedByUserId,
                r.CreatedAt, r.UpdatedAt, r.Unread, r.IsMuted, r.Role, last, list));
        }
        return result;
    }

    private async Task<List<(Guid ConversationId, ConversationMemberDto Dto)>> LoadMemberRowsAsync(List<Guid> conversationIds, CancellationToken ct)
    {
        var rows = await db.ConversationMembers.AsNoTracking()
            .Where(cm => conversationIds.Contains(cm.ConversationId))
            .Select(cm => new
            {
                cm.ConversationId, cm.UserId,
                DisplayName = cm.User!.DisplayName, UserName = cm.User.UserName, Picture = cm.User.ProfilePicture, LastSeen = cm.User.LastSeen,
                cm.Role, cm.JoinedAt, cm.LastReadMessageId, cm.LastDeliveredMessageId
            }).ToListAsync(ct);
        return rows.Select(r => (r.ConversationId, new ConversationMemberDto(r.UserId, r.DisplayName, r.UserName ?? string.Empty,
            r.Picture, r.Role, r.JoinedAt, r.LastReadMessageId, r.LastDeliveredMessageId, false, r.LastSeen))).ToList();
    }
}
