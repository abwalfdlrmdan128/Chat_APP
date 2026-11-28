using Chat.API.Extensions;
using Chat.Application.DTOs;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chat.API.Controllers;

[ApiController, Authorize]
[Route("api/messages")]
[Produces("application/json")]
[ProducesResponseType(StatusCodes.Status401Unauthorized)]
[ProducesResponseType(StatusCodes.Status404NotFound)]
public class MessagesController(IMessageService messages) : ControllerBase
{
    private Guid Me => User.GetUserId();

    [HttpPut("{id:long}")]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<MessageDto>> Edit(long id, EditMessageRequest request, CancellationToken ct) =>
        Ok(await messages.EditAsync(Me, id, request, ct));

    /// <param name="forEveryone">true = delete for everyone (sender or group admin); false = delete only for me.</param>
    [HttpDelete("{id:long}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Delete(long id, [FromQuery] bool forEveryone = false, CancellationToken ct = default)
    {
        await messages.DeleteAsync(Me, id, forEveryone, ct);
        return NoContent();
    }

    /// <summary>Marks this message and all earlier ones in its conversation as read.</summary>
    [HttpPost("{id:long}/read")]
    public async Task<IActionResult> Read(long id, CancellationToken ct)
    {
        await messages.MarkReadByMessageAsync(Me, id, ct);
        return NoContent();
    }

    /// <summary>Acknowledges that this client received the message (delivery receipt).</summary>
    [HttpPost("{id:long}/delivered")]
    public async Task<IActionResult> Delivered(long id, CancellationToken ct)
    {
        await messages.MarkDeliveredAsync(Me, id, ct);
        return NoContent();
    }

    /// <summary>Adds/changes/removes (same emoji again) the caller's reaction.</summary>
    [HttpPost("{id:long}/reactions")]
    public async Task<ActionResult<MessageDto>> React(long id, ReactRequest request, CancellationToken ct) =>
        Ok(await messages.ReactAsync(Me, id, request, ct));

    [HttpGet("{id:long}/receipts")]
    public async Task<ActionResult<IReadOnlyList<ReadReceiptDto>>> Receipts(long id, CancellationToken ct) =>
        Ok(await messages.GetReadReceiptsAsync(Me, id, ct));
}
