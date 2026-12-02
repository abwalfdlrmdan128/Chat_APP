using Chat.API.Extensions;
using Chat.Application.DTOs;
using Chat.Application.Options;
using Chat.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace Chat.API.Controllers;

[ApiController]
[Route("api/auth")]
[Produces("application/json")]
public class AuthController(IAuthService auth, IOptions<CookieSettings> cookieSettings) : ControllerBase
{
    private CookieSettings Cookies => cookieSettings.Value;

    /// <summary>Creates an account and signs the user in (JWT is set in an HttpOnly cookie).</summary>
    [HttpPost("register"), AllowAnonymous, EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest request, CancellationToken ct)
    {
        var result = await auth.RegisterAsync(request, ct);
        AuthCookies.Append(Response, Cookies, result.Token, result.ExpiresAtUtc, out var csrf);
        return Ok(new AuthResponse(result.User, csrf));
    }

    /// <summary>Signs in with e-mail or user name. Sets the HttpOnly "token" cookie and the readable XSRF-TOKEN cookie.</summary>
    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest request, CancellationToken ct)
    {
        var result = await auth.LoginAsync(request, ct);
        AuthCookies.Append(Response, Cookies, result.Token, result.ExpiresAtUtc, out var csrf);
        return Ok(new AuthResponse(result.User, csrf));
    }

    /// <summary>Clears the auth cookies.</summary>
    [HttpPost("logout"), AllowAnonymous]
    public IActionResult Logout()
    {
        AuthCookies.Delete(Response, Cookies);
        return NoContent();
    }

    /// <summary>Returns the authenticated user.</summary>
    [HttpGet("me"), Authorize]
    public async Task<ActionResult<CurrentUserDto>> Me(CancellationToken ct) =>
        Ok(await auth.GetCurrentAsync(User.GetUserId(), ct));

    /// <summary>Lightweight "am I logged in?" check that never returns 401.</summary>
    [HttpGet("status"), AllowAnonymous]
    public ActionResult<AuthStatusDto> Status() =>
        Ok(new AuthStatusDto(User.Identity?.IsAuthenticated == true,
            User.Identity?.IsAuthenticated == true ? User.GetUserId() : null));

    /// <summary>Rotates the CSRF cookie and returns its value (use if the XSRF-TOKEN cookie was lost).</summary>
    [HttpGet("csrf"), Authorize]
    public async Task<ActionResult<object>> Csrf(CancellationToken ct)
    {
        var me = await auth.GetCurrentAsync(User.GetUserId(), ct);
        var exp = DateTime.UtcNow.AddMinutes(60);
        // Re-issuing only the CSRF cookie: append both is wasteful, so reuse the existing JWT cookie untouched.
        var token = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        Response.Cookies.Append(Cookies.CsrfCookieName, token, new CookieOptions
        {
            HttpOnly = false, Secure = Cookies.SecurePolicy.Equals("Always", StringComparison.OrdinalIgnoreCase) || Request.IsHttps,
            SameSite = Enum.TryParse<SameSiteMode>(Cookies.SameSite, true, out var ss) ? ss : SameSiteMode.Lax,
            Expires = exp, Path = "/"
        });
        return Ok(new { csrfToken = token, userId = me.Id });
    }

    [HttpPut("change-password"), Authorize]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request, CancellationToken ct)
    {
        await auth.ChangePasswordAsync(User.GetUserId(), request, ct);
        return NoContent();
    }
}
