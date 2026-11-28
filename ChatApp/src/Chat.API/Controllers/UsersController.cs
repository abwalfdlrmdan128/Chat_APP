using Chat.API.Extensions;
using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chat.API.Controllers;

[ApiController, Authorize]
[Route("api/users")]
[Produces("application/json")]
[ProducesResponseType(StatusCodes.Status401Unauthorized)]
public class UsersController(IUserService users) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<PagedResult<UserSummaryDto>>> List([FromQuery] int pageNumber = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default) =>
        Ok(await users.ListAsync(User.GetUserId(), pageNumber, pageSize, ct));

    [HttpGet("search")]
    public async Task<ActionResult<IReadOnlyList<UserSummaryDto>>> Search([FromQuery] string query = "", CancellationToken ct = default) =>
        Ok(await users.SearchAsync(User.GetUserId(), query, ct));

    [HttpGet("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<UserProfileDto>> Get(Guid id, CancellationToken ct) => Ok(await users.GetProfileAsync(id, ct));

    [HttpPut("profile")]
    public async Task<ActionResult<CurrentUserDto>> UpdateProfile(UpdateProfileRequest request, CancellationToken ct) =>
        Ok(await users.UpdateProfileAsync(User.GetUserId(), request, ct));

    [HttpPost("profile-picture"), RequestSizeLimit(6 * 1024 * 1024)]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<CurrentUserDto>> UploadPicture(IFormFile file, CancellationToken ct)
    {
        if (file is null) throw new BadRequestException("A file is required.");
        await using var stream = file.OpenReadStream();
        return Ok(await users.UpdateProfilePictureAsync(User.GetUserId(), stream, file.FileName, file.ContentType, file.Length, ct));
    }
}
