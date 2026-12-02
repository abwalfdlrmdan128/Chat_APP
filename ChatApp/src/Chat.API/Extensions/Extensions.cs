using System.Security.Claims;
using Chat.Application.Common;
using Chat.Application.Options;
using Microsoft.AspNetCore.Http;
using System.Security.Cryptography;

namespace Chat.API.Extensions;

public static class ClaimsPrincipalExtensions
{
    public static Guid GetUserId(this ClaimsPrincipal user)
    {
        var v = user.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(v, out var id) ? id : throw new UnauthorizedException("Not authenticated.");
    }
}

public static class AuthCookies
{
    public static void Append(HttpResponse response, CookieSettings s, string jwt, DateTime expiresUtc, out string csrfToken)
    {
        var secure = s.SecurePolicy.Equals("Always", StringComparison.OrdinalIgnoreCase) || response.HttpContext.Request.IsHttps;
        var sameSite = Enum.TryParse<SameSiteMode>(s.SameSite, true, out var ss) ? ss : SameSiteMode.Lax;
        if (sameSite == SameSiteMode.None) secure = true; // browsers reject SameSite=None without Secure

        response.Cookies.Append(s.Name, jwt, new CookieOptions
        {
            HttpOnly = true, // JavaScript can never read the JWT
            Secure = secure, SameSite = sameSite, Expires = expiresUtc, Path = "/", IsEssential = true
        });

        csrfToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        response.Cookies.Append(s.CsrfCookieName, csrfToken, new CookieOptions
        {
            HttpOnly = false, // the SPA must read this one and echo it in the X-XSRF-TOKEN header
            Secure = secure, SameSite = sameSite, Expires = expiresUtc, Path = "/", IsEssential = true
        });
    }

    public static void Delete(HttpResponse response, CookieSettings s)
    {
        var secure = s.SecurePolicy.Equals("Always", StringComparison.OrdinalIgnoreCase) || response.HttpContext.Request.IsHttps;
        var sameSite = Enum.TryParse<SameSiteMode>(s.SameSite, true, out var ss) ? ss : SameSiteMode.Lax;
        if (sameSite == SameSiteMode.None) secure = true;
        var opts = new CookieOptions { Secure = secure, SameSite = sameSite, Path = "/" };
        response.Cookies.Delete(s.Name, opts);
        response.Cookies.Delete(s.CsrfCookieName, opts);
    }
}
