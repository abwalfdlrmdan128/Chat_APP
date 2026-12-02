using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Application.Options;
using Chat.Domain.Entities;
using Chat.Domain.Enums;
using Microsoft.Extensions.Options;

namespace Chat.Application.Services;

public interface IConversationService
{
    Task<IReadOnlyList<ConversationDto>> GetListAsync(Guid userId, CancellationToken ct);
    Task<ConversationDto> GetAsync(Guid userId, Guid conversationId, CancellationToken ct);
    Task<ConversationDto> GetOrCreatePrivateAsync(Guid userId, Guid otherUserId, CancellationToken ct);
    Task<ConversationDto> CreateGroupAsync(Guid userId, CreateGroupRequest request, CancellationToken ct);
    Task<ConversationDto> AddMembersAsync(Guid userId, Guid conversationId, AddMembersRequest request, CancellationToken ct);
    Task RemoveMemberAsync(Guid userId, Guid conversationId, Guid targetUserId, CancellationToken ct);
    Task LeaveAsync(Guid userId, Guid conversationId, CancellationToken ct);
    Task<ConversationDto> RenameAsync(Guid userId, Guid conversationId, UpdateGroupRequest request, CancellationToken ct);
    Task<ConversationDto> ChangePictureAsync(Guid userId, Guid conversationId, Stream stream, string fileName, string contentType, long length, CancellationToken ct);
    Task<ConversationDto> UpdateMemberRoleAsync(Guid userId, Guid conversationId, Guid targetUserId, UpdateMemberRoleRequest request, CancellationToken ct);
    Task SetMutedAsync(Guid userId, Guid conversationId, bool isMuted, CancellationToken ct);
    Task EnsureMemberAsync(Guid userId, Guid conversationId, CancellationToken ct);
}

public class ConversationService(
    IConversationRepository conversations, IUserRepository users, IMessageRepository messages, IUnitOfWork uow,
    IChatNotifier notifier, IPresenceTracker presence, IFileStorage storage, IRequestValidator validator,
    IOptions<FileUploadOptions> uploadOptions) : IConversationService
{
    private const int MaxGroupMembers = 256;

    public async Task<IReadOnlyList<ConversationDto>> GetListAsync(Guid userId, CancellationToken ct) =>
        (await conversations.GetListAsync(userId, ct)).Select(WithPresence).ToList();

    public async Task<ConversationDto> GetAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        var dto = await conversations.GetDtoAsync(conversationId, userId, ct) ?? throw new NotFoundException("Conversation not found.");
        return WithPresence(dto);
    }

    public async Task EnsureMemberAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        if (!await conversations.IsMemberAsync(conversationId, userId, ct)) throw new NotFoundException("Conversation not found.");
    }

    public async Task<ConversationDto> GetOrCreatePrivateAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        if (otherUserId == userId) throw new BadRequestException("You cannot start a conversation with yourself.");
        var exists = await users.GetExistingIdsAsync(new[] { otherUserId }, ct);
        if (exists.Count == 0) throw new NotFoundException("User not found.");

        var key = Conversation.BuildPrivateKey(userId, otherUserId);
        var conv = await conversations.GetPrivateAsync(key, ct);
        if (conv is not null) return await GetAsync(userId, conv.Id, ct);

        var now = DateTime.UtcNow;
        conv = new Conversation { Id = Guid.NewGuid(), IsGroup = false, CreatedAt = now, UpdatedAt = now, CreatedByUserId = userId, PrivateKey = key };
        conv.Members.Add(new ConversationMember { UserId = userId, JoinedAt = now });
        conv.Members.Add(new ConversationMember { UserId = otherUserId, JoinedAt = now });
        await conversations.AddAsync(conv, ct);
        try
        {
            await uow.SaveChangesAsync(ct);
        }
        catch (DuplicateKeyException)
        {
            // Both users clicked "message" at the same time: the other request won. Return that conversation.
            var winner = await conversations.GetPrivateAsync(key, ct) ?? throw new ConflictException("Could not create the conversation.");
            return await GetAsync(userId, winner.Id, ct);
        }

        await JoinGroupsAndBroadcastAsync(conv.Id, new[] { userId, otherUserId }, ct);
        return await GetAsync(userId, conv.Id, ct);
    }

    public async Task<ConversationDto> CreateGroupAsync(Guid userId, CreateGroupRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var ids = request.MemberIds.Where(i => i != userId).Distinct().ToList();
        if (ids.Count == 0) throw new BadRequestException("Select at least one other member.");
        var existing = await users.GetExistingIdsAsync(ids, ct);
        if (existing.Count != ids.Count) throw new BadRequestException("One or more users do not exist.");

        var now = DateTime.UtcNow;
        var conv = new Conversation { Id = Guid.NewGuid(), IsGroup = true, Name = request.Name.Trim(), CreatedAt = now, UpdatedAt = now, CreatedByUserId = userId };
        conv.Members.Add(new ConversationMember { UserId = userId, JoinedAt = now, Role = ConversationRole.Admin });
        foreach (var id in ids) conv.Members.Add(new ConversationMember { UserId = id, JoinedAt = now });
        await conversations.AddAsync(conv, ct);
        await uow.SaveChangesAsync(ct);

        await JoinGroupsAndBroadcastAsync(conv.Id, ids.Append(userId).ToList(), ct);
        return await GetAsync(userId, conv.Id, ct);
    }

    public async Task<ConversationDto> AddMembersAsync(Guid userId, Guid conversationId, AddMembersRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var (conv, _) = await LoadGroupAsAdminAsync(userId, conversationId, ct);
        var current = conv.Members.Select(m => m.UserId).ToHashSet();
        var newIds = request.UserIds.Distinct().Where(i => !current.Contains(i)).ToList();
        if (newIds.Count == 0) return await GetAsync(userId, conversationId, ct);
        if (current.Count + newIds.Count > MaxGroupMembers) throw new BadRequestException($"A group can have at most {MaxGroupMembers} members.");
        var existing = await users.GetExistingIdsAsync(newIds, ct);
        if (existing.Count != newIds.Count) throw new BadRequestException("One or more users do not exist.");

        // New members don't see (or get unread counts for) history from before they joined.
        var latest = await messages.GetLatestMessageIdAsync(conversationId, ct);
        var now = DateTime.UtcNow;
        foreach (var id in newIds)
            conv.Members.Add(new ConversationMember { UserId = id, JoinedAt = now, LastReadMessageId = latest, LastDeliveredMessageId = latest });
        await uow.SaveChangesAsync(ct);

        await JoinGroupsAndBroadcastAsync(conversationId, current.Concat(newIds).ToList(), ct, newIds);
        return await GetAsync(userId, conversationId, ct);
    }

    public async Task RemoveMemberAsync(Guid userId, Guid conversationId, Guid targetUserId, CancellationToken ct)
    {
        if (targetUserId == userId) { await LeaveAsync(userId, conversationId, ct); return; }
        var (conv, _) = await LoadGroupAsAdminAsync(userId, conversationId, ct);
        var target = conv.Members.FirstOrDefault(m => m.UserId == targetUserId) ?? throw new NotFoundException("Member not found.");
        conversations.RemoveMember(target);
        await uow.SaveChangesAsync(ct);

        await notifier.RemoveUserFromConversationAsync(targetUserId, conversationId, ct);
        var remaining = conv.Members.Where(m => m.UserId != targetUserId).Select(m => m.UserId).ToList();
        await BroadcastAsync(conversationId, remaining.Append(targetUserId).ToList(), ct);
    }

    public async Task LeaveAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        var conv = await conversations.GetWithMembersAsync(conversationId, ct) ?? throw new NotFoundException("Conversation not found.");
        var me = conv.Members.FirstOrDefault(m => m.UserId == userId) ?? throw new NotFoundException("Conversation not found.");
        if (!conv.IsGroup) throw new BadRequestException("You cannot leave a private conversation.");

        conversations.RemoveMember(me);
        var remaining = conv.Members.Where(m => m.UserId != userId).OrderBy(m => m.JoinedAt).ToList();
        List<MessageAttachment> orphanFiles = new();
        if (remaining.Count == 0)
        {
            orphanFiles = await messages.GetAttachmentsOfConversationAsync(conversationId, ct);
            conversations.Remove(conv);
        }
        else if (!remaining.Any(m => m.IsAdmin))
        {
            remaining[0].Role = ConversationRole.Admin; // never leave a group without an admin
        }
        await uow.SaveChangesAsync(ct);

        foreach (var a in orphanFiles) await storage.DeleteAsync("attachments", a.StorageKey, ct);
        await notifier.RemoveUserFromConversationAsync(userId, conversationId, ct);
        if (remaining.Count > 0)
            await BroadcastAsync(conversationId, remaining.Select(m => m.UserId).Append(userId).ToList(), ct);
    }

    public async Task<ConversationDto> RenameAsync(Guid userId, Guid conversationId, UpdateGroupRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var (conv, _) = await LoadGroupAsAdminAsync(userId, conversationId, ct);
        conv.Name = request.Name.Trim();
        await uow.SaveChangesAsync(ct);
        await BroadcastAsync(conversationId, conv.Members.Select(m => m.UserId).ToList(), ct);
        return await GetAsync(userId, conversationId, ct);
    }

    public async Task<ConversationDto> ChangePictureAsync(Guid userId, Guid conversationId, Stream stream, string fileName, string contentType, long length, CancellationToken ct)
    {
        var (conv, _) = await LoadGroupAsAdminAsync(userId, conversationId, ct);
        var url = await AvatarUploads.SaveImageAsync(storage, uploadOptions.Value, stream, fileName, contentType, length, ct);
        var oldKey = AvatarUploads.KeyFromUrl(conv.GroupPicture);
        conv.GroupPicture = url;
        await uow.SaveChangesAsync(ct);
        if (oldKey != null) await storage.DeleteAsync(AvatarUploads.Container, oldKey, ct);
        await BroadcastAsync(conversationId, conv.Members.Select(m => m.UserId).ToList(), ct);
        return await GetAsync(userId, conversationId, ct);
    }

    public async Task<ConversationDto> UpdateMemberRoleAsync(Guid userId, Guid conversationId, Guid targetUserId, UpdateMemberRoleRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var (conv, _) = await LoadGroupAsAdminAsync(userId, conversationId, ct);
        var target = conv.Members.FirstOrDefault(m => m.UserId == targetUserId) ?? throw new NotFoundException("Member not found.");
        if (target.Role == request.Role) return await GetAsync(userId, conversationId, ct);
        if (request.Role == ConversationRole.Member && conv.Members.Count(m => m.IsAdmin) <= 1)
            throw new BadRequestException("A group must keep at least one admin.");
        target.Role = request.Role;
        await uow.SaveChangesAsync(ct);
        await BroadcastAsync(conversationId, conv.Members.Select(m => m.UserId).ToList(), ct);
        return await GetAsync(userId, conversationId, ct);
    }

    public async Task SetMutedAsync(Guid userId, Guid conversationId, bool isMuted, CancellationToken ct)
    {
        var me = await conversations.GetMemberAsync(conversationId, userId, ct) ?? throw new NotFoundException("Conversation not found.");
        me.IsMuted = isMuted;
        await uow.SaveChangesAsync(ct);
    }

    // ---------- helpers ----------
    private async Task<(Conversation Conversation, ConversationMember Me)> LoadGroupAsAdminAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        var conv = await conversations.GetWithMembersAsync(conversationId, ct) ?? throw new NotFoundException("Conversation not found.");
        var me = conv.Members.FirstOrDefault(m => m.UserId == userId) ?? throw new NotFoundException("Conversation not found.");
        if (!conv.IsGroup) throw new BadRequestException("This operation is only available for group conversations.");
        if (!me.IsAdmin) throw new ForbiddenException("Only group administrators can do this.");
        return (conv, me);
    }

    private ConversationDto WithPresence(ConversationDto c) =>
        c with { Members = c.Members.Select(m => m with { IsOnline = presence.IsOnline(m.UserId) }).ToList() };

    private async Task JoinGroupsAndBroadcastAsync(Guid conversationId, IReadOnlyCollection<Guid> recipients, CancellationToken ct, IEnumerable<Guid>? onlyJoin = null)
    {
        foreach (var uid in onlyJoin ?? recipients) await notifier.AddUserToConversationAsync(uid, conversationId, ct);
        await BroadcastAsync(conversationId, recipients, ct);
    }

    private async Task BroadcastAsync(Guid conversationId, IReadOnlyCollection<Guid> recipients, CancellationToken ct)
    {
        var conv = await conversations.GetByIdAsync(conversationId, ct);
        if (conv is null) return;
        var members = await conversations.GetMembersAsync(conversationId, ct);
        var dto = new ConversationUpdateDto(conv.Id, conv.IsGroup, conv.Name, conv.GroupPicture, conv.UpdatedAt,
            members.Select(m => m with { IsOnline = presence.IsOnline(m.UserId) }).ToList());
        await notifier.ConversationUpdatedAsync(dto, recipients.Distinct().ToList(), ct);
    }
}
