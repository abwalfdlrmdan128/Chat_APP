using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Microsoft.AspNetCore.SignalR;

namespace Chat.API.Hubs;

/// <summary>Event names here are the contract with the Angular client — keep them identical on both sides.</summary>
public class SignalRChatNotifier(IHubContext<ChatHub> hub, IPresenceTracker presence) : IChatNotifier
{
    public Task MessageCreatedAsync(MessageDto m, CancellationToken ct) =>
        hub.Clients.Group(ChatGroups.Conversation(m.ConversationId)).SendAsync("ReceiveNewMessage", m, ct);

    public Task MessageUpdatedAsync(MessageDto m, CancellationToken ct) =>
        hub.Clients.Group(ChatGroups.Conversation(m.ConversationId)).SendAsync("MessageUpdated", m, ct);

    public Task MessageDeletedAsync(MessageDeletedDto d, Guid? onlyForUserId, CancellationToken ct) =>
        onlyForUserId.HasValue
            ? hub.Clients.User(onlyForUserId.Value.ToString()).SendAsync("MessageDeleted", d, ct)
            : hub.Clients.Group(ChatGroups.Conversation(d.ConversationId)).SendAsync("MessageDeleted", d, ct);

    public Task MessageDeliveredAsync(MessageStatusUpdateDto d, CancellationToken ct) =>
        hub.Clients.Group(ChatGroups.Conversation(d.ConversationId)).SendAsync("MessageDelivered", d, ct);

    public Task MessageReadAsync(MessageStatusUpdateDto d, CancellationToken ct) =>
        hub.Clients.Group(ChatGroups.Conversation(d.ConversationId)).SendAsync("MessageRead", d, ct);

    public Task ConversationUpdatedAsync(ConversationUpdateDto dto, IReadOnlyCollection<Guid> recipients, CancellationToken ct) =>
        recipients.Count == 0
            ? Task.CompletedTask
            : hub.Clients.Users(recipients.Select(r => r.ToString()).ToList()).SendAsync("ConversationUpdated", dto, ct);

    public async Task AddUserToConversationAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        foreach (var c in presence.GetConnections(userId))
            await hub.Groups.AddToGroupAsync(c, ChatGroups.Conversation(conversationId), ct);
    }

    public async Task RemoveUserFromConversationAsync(Guid userId, Guid conversationId, CancellationToken ct)
    {
        foreach (var c in presence.GetConnections(userId))
            await hub.Groups.RemoveFromGroupAsync(c, ChatGroups.Conversation(conversationId), ct);
    }

    public Task UserPresenceChangedAsync(IReadOnlyCollection<Guid> recipients, PresenceDto p, CancellationToken ct)
    {
        if (recipients.Count == 0) return Task.CompletedTask;
        var users = hub.Clients.Users(recipients.Select(r => r.ToString()).ToList());
        return p.IsOnline
            ? users.SendAsync("UserOnline", new { userId = p.UserId }, ct)
            : users.SendAsync("UserOffline", new { userId = p.UserId, lastSeen = p.LastSeen }, ct);
    }
}
