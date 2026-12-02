using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Application.Options;
using Chat.Domain.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chat.Application.Services;

public interface IAuthService
{
    Task<AuthTokenResult> RegisterAsync(RegisterRequest request, CancellationToken ct);
    Task<AuthTokenResult> LoginAsync(LoginRequest request, CancellationToken ct);
    Task<CurrentUserDto> GetCurrentAsync(Guid userId, CancellationToken ct);
    Task ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken ct);
}

public static class UserMapping
{
    public static CurrentUserDto ToCurrent(AppUser u) =>
        new(u.Id, u.UserName ?? string.Empty, u.Email ?? string.Empty, u.FullName, u.DisplayName, u.ProfilePicture, u.Bio, u.CreatedAt);
}

public class AuthService(UserManager<AppUser> userManager, ITokenService tokens, IRequestValidator validator, ILogger<AuthService> logger) : IAuthService
{
    public async Task<AuthTokenResult> RegisterAsync(RegisterRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var user = new AppUser
        {
            Id = Guid.NewGuid(),
            UserName = request.UserName.Trim(),
            Email = request.Email.Trim(),
            FullName = request.FullName.Trim(),
            DisplayName = string.IsNullOrWhiteSpace(request.DisplayName) ? request.UserName.Trim() : request.DisplayName.Trim(),
            CreatedAt = DateTime.UtcNow
        };
        var result = await userManager.CreateAsync(user, request.Password);
        if (!result.Succeeded)
        {
            throw new AppValidationException(result.Errors
                .GroupBy(e => e.Code.Contains("Password") ? "Password" : e.Code.Contains("Email") ? "Email" : e.Code.Contains("UserName") ? "UserName" : "Registration")
                .ToDictionary(g => g.Key, g => g.Select(e => e.Description).ToArray()));
        }
        logger.LogInformation("User registered {UserId}", user.Id);
        var (token, exp) = tokens.CreateToken(user);
        return new AuthTokenResult(UserMapping.ToCurrent(user), token, exp);
    }

    public async Task<AuthTokenResult> LoginAsync(LoginRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var id = request.EmailOrUserName.Trim();
        var user = id.Contains('@') ? await userManager.FindByEmailAsync(id) : await userManager.FindByNameAsync(id);
        if (user is null) throw new UnauthorizedException("Invalid credentials.");
        if (await userManager.IsLockedOutAsync(user)) throw new UnauthorizedException("Account is temporarily locked. Try again later.");
        if (!await userManager.CheckPasswordAsync(user, request.Password))
        {
            await userManager.AccessFailedAsync(user);
            throw new UnauthorizedException("Invalid credentials.");
        }
        await userManager.ResetAccessFailedCountAsync(user);
        var (token, exp) = tokens.CreateToken(user);
        return new AuthTokenResult(UserMapping.ToCurrent(user), token, exp);
    }

    public async Task<CurrentUserDto> GetCurrentAsync(Guid userId, CancellationToken ct)
    {
        var user = await userManager.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException("User no longer exists.");
        return UserMapping.ToCurrent(user);
    }

    public async Task ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var user = await userManager.FindByIdAsync(userId.ToString()) ?? throw new NotFoundException("User not found.");
        var result = await userManager.ChangePasswordAsync(user, request.CurrentPassword, request.NewPassword);
        if (!result.Succeeded)
            throw new AppValidationException(new Dictionary<string, string[]> { ["Password"] = result.Errors.Select(e => e.Description).ToArray() });
    }
}

public interface IUserService
{
    Task<IReadOnlyList<UserSummaryDto>> SearchAsync(Guid userId, string query, CancellationToken ct);
    Task<PagedResult<UserSummaryDto>> ListAsync(Guid userId, int pageNumber, int pageSize, CancellationToken ct);
    Task<UserProfileDto> GetProfileAsync(Guid id, CancellationToken ct);
    Task<CurrentUserDto> UpdateProfileAsync(Guid userId, UpdateProfileRequest request, CancellationToken ct);
    Task<CurrentUserDto> UpdateProfilePictureAsync(Guid userId, Stream stream, string fileName, string contentType, long length, CancellationToken ct);
}

public class UserService(IUserRepository users, IUnitOfWork uow, IPresenceTracker presence, IFileStorage storage,
    IRequestValidator validator, IOptions<FileUploadOptions> uploadOptions) : IUserService
{
    public async Task<IReadOnlyList<UserSummaryDto>> SearchAsync(Guid userId, string query, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Trim().Length < 2) return Array.Empty<UserSummaryDto>();
        var found = await users.SearchAsync(query.Trim(), userId, 20, ct);
        return found.Select(u => u with { IsOnline = presence.IsOnline(u.Id) }).ToList();
    }

    public async Task<PagedResult<UserSummaryDto>> ListAsync(Guid userId, int pageNumber, int pageSize, CancellationToken ct)
    {
        pageNumber = Math.Max(1, pageNumber);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var (items, total) = await users.ListAsync(userId, pageNumber, pageSize, ct);
        var mapped = items.Select(u => u with { IsOnline = presence.IsOnline(u.Id) }).ToList();
        return new PagedResult<UserSummaryDto>(mapped, pageNumber, pageSize, total, pageNumber * pageSize < total);
    }

    public async Task<UserProfileDto> GetProfileAsync(Guid id, CancellationToken ct)
    {
        var p = await users.GetProfileAsync(id, ct) ?? throw new NotFoundException("User not found.");
        return p with { IsOnline = presence.IsOnline(id) };
    }

    public async Task<CurrentUserDto> UpdateProfileAsync(Guid userId, UpdateProfileRequest request, CancellationToken ct)
    {
        await validator.ValidateAsync(request, ct);
        var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException("User not found.");
        user.FullName = request.FullName.Trim();
        user.DisplayName = request.DisplayName.Trim();
        user.Bio = string.IsNullOrWhiteSpace(request.Bio) ? null : request.Bio.Trim();
        await uow.SaveChangesAsync(ct);
        return UserMapping.ToCurrent(user);
    }

    public async Task<CurrentUserDto> UpdateProfilePictureAsync(Guid userId, Stream stream, string fileName, string contentType, long length, CancellationToken ct)
    {
        var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException("User not found.");
        var url = await AvatarUploads.SaveImageAsync(storage, uploadOptions.Value, stream, fileName, contentType, length, ct);
        var oldKey = AvatarUploads.KeyFromUrl(user.ProfilePicture);
        user.ProfilePicture = url;
        await uow.SaveChangesAsync(ct);
        if (oldKey != null) await storage.DeleteAsync(AvatarUploads.Container, oldKey, ct);
        return UserMapping.ToCurrent(user);
    }
}
