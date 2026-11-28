using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Chat.API.Hubs;

public static class ChatGroups
{
    public static string Conversation(Guid id) => $"conversation-{id:N}";
}

/// <summary>Thin transport layer: identity comes from Context.UserIdentifier, all logic lives in the application services.</summary>
[Authorize]
public class ChatHub(IPresenceService presence, IConversationService conversations, IMessageService messages, IUserService users) : Hub
{
    private Guid UserId => Guid.TryParse(Context.UserIdentifier, out var id) ? id : throw new HubException("Not authenticated.");
    private CancellationToken Ct => Context.ConnectionAborted;

    public override async Task OnConnectedAsync()
    {
        var convIds = await presence.OnConnectedAsync(UserId, Context.ConnectionId, Ct);
        foreach (var id in convIds)
            await Groups.AddToGroupAsync(Context.ConnectionId, ChatGroups.Conversation(id), Ct);
        var online = await presence.GetOnlineContactIdsAsync(UserId, Ct);
        await Clients.Caller.SendAsync("OnlineUsersUpdated", online, Ct);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (Guid.TryParse(Context.UserIdentifier, out var userId))
            await presence.OnDisconnectedAsync(userId, Context.ConnectionId, CancellationToken.None);
        await base.OnDisconnectedAsync(exception);
    }

    // ---- messaging (sender is ALWAYS the authenticated user; nothing sender-related is accepted from the client) ----
    public Task<MessageDto> SendMessage(Guid conversationId, SendMessageRequest request) =>
        messages.SendAsync(UserId, conversationId, request, Ct);

    public Task<MessageDto> EditMessage(long messageId, EditMessageRequest request) =>
        messages.EditAsync(UserId, messageId, request, Ct);

    public Task DeleteMessage(long messageId, bool forEveryone) =>
        messages.DeleteAsync(UserId, messageId, forEveryone, Ct);

    public Task MarkMessageAsRead(long messageId) => messages.MarkReadByMessageAsync(UserId, messageId, Ct);

    /// <summary>Called by a client when it RECEIVES a message from someone else (this is what makes a message "Delivered").</summary>
    public Task MessageDelivered(long messageId) => messages.MarkDeliveredAsync(UserId, messageId, Ct);

    // ---- typing ----
    public async Task UserTyping(Guid conversationId)
    {
        await conversations.EnsureMemberAsync(UserId, conversationId, Ct);
        var profile = await users.GetProfileAsync(UserId, Ct);
        await Clients.OthersInGroup(ChatGroups.Conversation(conversationId))
            .SendAsync("UserTyping", new TypingDto(conversationId, UserId, profile.DisplayName), Ct);
    }

    public async Task UserStoppedTyping(Guid conversationId)
    {
        await conversations.EnsureMemberAsync(UserId, conversationId, Ct);
        await Clients.OthersInGroup(ChatGroups.Conversation(conversationId))
            .SendAsync("UserStoppedTyping", new TypingDto(conversationId, UserId, string.Empty), Ct);
    }

    // ---- groups / presence ----
    /// <summary>(Re)joins this connection to a conversation's SignalR group after verifying membership.</summary>
    public async Task JoinConversation(Guid conversationId)
    {
        await conversations.EnsureMemberAsync(UserId, conversationId, Ct);
        await Groups.AddToGroupAsync(Context.ConnectionId, ChatGroups.Conversation(conversationId), Ct);
    }

    /// <summary>Stops real-time events for this connection only. It does NOT remove the user from the conversation.</summary>
    public Task LeaveConversation(Guid conversationId) =>
        Groups.RemoveFromGroupAsync(Context.ConnectionId, ChatGroups.Conversation(conversationId), Ct);

    public Task<IReadOnlyList<Guid>> GetOnlineUsers() => presence.GetOnlineContactIdsAsync(UserId, Ct);
}

public class HubExceptionFilter(ILogger<HubExceptionFilter> logger) : IHubFilter
{
    public async ValueTask<object?> InvokeMethodAsync(HubInvocationContext context, Func<HubInvocationContext, ValueTask<object?>> next)
    {
        try
        {
            return await next(context);
        }
        catch (AppValidationException ex)
        {
            throw new HubException(string.Join("; ", ex.Errors.SelectMany(e => e.Value)));
        }
        catch (AppException ex)
        {
            throw new HubException(ex.Message);
        }
        catch (HubException) { throw; }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            logger.LogError(ex, "Hub method {Method} failed", context.HubMethodName);
            throw new HubException("An unexpected error occurred.");
        }
    }
}
