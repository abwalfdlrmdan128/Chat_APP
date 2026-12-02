using Chat.API.Extensions;
using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Chat.API.Controllers;

[ApiController, Authorize]
[Route("api")]
[ProducesResponseType(StatusCodes.Status401Unauthorized)]
public class AttachmentsController(IAttachmentService attachments) : ControllerBase
{
    /// <summary>Uploads a file to a conversation. Send the returned id in SendMessageRequest.AttachmentIds.</summary>
    [HttpPost("attachments"), EnableRateLimiting("upload"), RequestSizeLimit(26 * 1024 * 1024)]
    [Consumes("multipart/form-data")]
    [ProducesResponseType(typeof(AttachmentDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<AttachmentDto>> Upload([FromForm] Guid conversationId, IFormFile file, CancellationToken ct)
    {
        if (file is null) throw new BadRequestException("A file is required.");
        await using var s = file.OpenReadStream();
        return Ok(await attachments.UploadAsync(User.GetUserId(), conversationId, s, file.FileName, file.ContentType, file.Length, ct));
    }

    /// <summary>Streams the file to conversation members. Images/video/audio render inline; other types download.</summary>
    [HttpGet("attachments/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Download(Guid id, [FromQuery] bool download = false, CancellationToken ct = default)
    {
        var f = await attachments.OpenAsync(User.GetUserId(), id, ct);
        if (f.Inline && !download)
        {
            Response.Headers.ContentDisposition = $"inline; filename*=UTF-8''{Uri.EscapeDataString(f.FileName)}";
            return File(f.Stream, f.ContentType, enableRangeProcessing: true);
        }
        return File(f.Stream, f.ContentType, f.FileName, enableRangeProcessing: true);
    }

    /// <summary>Profile and group pictures (any authenticated user may view them).</summary>
    [HttpGet("media/avatars/{key}")]
    [ResponseCache(Duration = 86400, Location = ResponseCacheLocation.Client)]
    public async Task<IActionResult> Avatar(string key, [FromServices] Chat.Application.Interfaces.IFileStorage storage, CancellationToken ct)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(key, "^[a-f0-9]{32}\\.(jpg|jpeg|png|gif|webp)$"))
            return NotFound();
        var stream = await storage.OpenReadAsync(AvatarUploads.Container, key, ct);
        if (stream is null) return NotFound();
        var ext = Path.GetExtension(key);
        var type = ext switch { ".png" => "image/png", ".gif" => "image/gif", ".webp" => "image/webp", _ => "image/jpeg" };
        return File(stream, type);
    }

}