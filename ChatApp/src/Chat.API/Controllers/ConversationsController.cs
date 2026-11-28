using Chat.API.Extensions;
using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chat.API.Controllers;

[ApiController, Authorize]
[Route("api/conversations")]
[Produces("application/json")]
[ProducesResponseType(StatusCodes.Status401Unauthorized)]
[ProducesResponseType(StatusCodes.Status404NotFound)]
public class ConversationsController(IConversationService conversations, IMessageService messages) : ControllerBase
{
    private Guid Me => User.GetUserId();

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ConversationDto>>> List(CancellationToken ct) => Ok(await conversations.GetListAsync(Me, ct));

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<ConversationDto>> Get(Guid id, CancellationToken ct) => Ok(await conversations.GetAsync(Me, id, ct));

    /// <summary>Returns the existing private conversation with the user, or creates it.</summary>
    [HttpPost("private/{userId:guid}")]
    public async Task<ActionResult<ConversationDto>> Private(Guid userId, CancellationToken ct) =>
        Ok(await conversations.GetOrCreatePrivateAsync(Me, userId, ct));

    [HttpPost("group")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ConversationDto>> CreateGroup(CreateGroupRequest request, CancellationToken ct)
    {
        var dto = await conversations.CreateGroupAsync(Me, request, ct);
        return CreatedAtAction(nameof(Get), new { id = dto.Id }, dto);
    }

    [HttpPut("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ConversationDto>> Rename(Guid id, UpdateGroupRequest request, CancellationToken ct) =>
        Ok(await conversations.RenameAsync(Me, id, request, ct));

    [HttpPost("{id:guid}/picture"), RequestSizeLimit(6 * 1024 * 1024)]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<ConversationDto>> Picture(Guid id, IFormFile file, CancellationToken ct)
    {
        if (file is null) throw new BadRequestException("A file is required.");
        await using var s = file.OpenReadStream();
        return Ok(await conversations.ChangePictureAsync(Me, id, s, file.FileName, file.ContentType, file.Length, ct));
    }

    [HttpPost("{id:guid}/members")]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ConversationDto>> AddMembers(Guid id, AddMembersRequest request, CancellationToken ct) =>
        Ok(await conversations.AddMembersAsync(Me, id, request, ct));

    [HttpDelete("{id:guid}/members/{userId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> RemoveMember(Guid id, Guid userId, CancellationToken ct)
    {
        await conversations.RemoveMemberAsync(Me, id, userId, ct);
        return NoContent();
    }

    [HttpDelete("{id:guid}/members/me")]
    public async Task<IActionResult> Leave(Guid id, CancellationToken ct)
    {
        await conversations.LeaveAsync(Me, id, ct);
        return NoContent();
    }

    [HttpPut("{id:guid}/members/{userId:guid}/role")]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ConversationDto>> SetRole(Guid id, Guid userId, UpdateMemberRoleRequest request, CancellationToken ct) =>
        Ok(await conversations.UpdateMemberRoleAsync(Me, id, userId, request, ct));

    [HttpPut("{id:guid}/mute")]
    public async Task<IActionResult> Mute(Guid id, MuteRequest request, CancellationToken ct)
    {
        await conversations.SetMutedAsync(Me, id, request.IsMuted, ct);
        return NoContent();
    }

    /// <summary>Marks messages up to <c>upToMessageId</c> (default: latest) as read.</summary>
    [HttpPost("{id:guid}/read")]
    public async Task<IActionResult> MarkRead(Guid id, MarkReadRequest? request, CancellationToken ct)
    {
        await messages.MarkReadAsync(Me, id, request?.UpToMessageId, ct);
        return NoContent();
    }

    /// <summary>Pages are returned oldest→newest. Use <c>beforeMessageId</c> (cursor) when scrolling up; it stays stable while new messages arrive.</summary>
    [HttpGet("{id:guid}/messages")]
    public async Task<ActionResult<PagedResult<MessageDto>>> Messages(Guid id, [FromQuery] int pageNumber = 1, [FromQuery] int pageSize = 20,
        [FromQuery] long? beforeMessageId = null, CancellationToken ct = default) =>
        Ok(await messages.GetPageAsync(Me, id, pageNumber, pageSize, beforeMessageId, ct));

    [HttpPost("{id:guid}/messages")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<MessageDto>> Send(Guid id, SendMessageRequest request, CancellationToken ct) =>
        Ok(await messages.SendAsync(Me, id, request, ct));
}
