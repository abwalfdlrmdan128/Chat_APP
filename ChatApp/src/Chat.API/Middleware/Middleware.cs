using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Chat.Application.Common;
using Chat.Application.Options;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace Chat.API.Middleware;

public class ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger, IHostEnvironment env)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            context.Response.StatusCode = 499; // client closed request
        }
        catch (Exception ex)
        {
            if (context.Response.HasStarted) throw;
            var (status, title, errors) = ex switch
            {
                AppValidationException v => (400, "Validation failed", v.Errors),
                AppException a => (a.StatusCode, a.Message, null),
                _ => (500, "An unexpected error occurred.", null)
            };
            if (status >= 500) logger.LogError(ex, "Unhandled exception for {Method} {Path}", context.Request.Method, context.Request.Path);
            else logger.LogInformation("Request rejected ({Status}): {Message}", status, ex.Message);

            var problem = new ValidationProblemDetails(errors ?? new Dictionary<string, string[]>())
            {
                Status = status,
                Title = title,
                Instance = context.Request.Path,
                Detail = status >= 500 && env.IsDevelopment() ? ex.Message : null
            };
            problem.Extensions["traceId"] = context.TraceIdentifier;
            context.Response.Clear();
            context.Response.StatusCode = status;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(problem, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        }
    }
}

/// <summary>
/// CSRF protection for cookie-based JWT auth (double-submit cookie):
/// every unsafe request (POST/PUT/PATCH/DELETE) that carries the auth cookie must also send an X-XSRF-TOKEN header equal to the
/// readable XSRF-TOKEN cookie. A cross-site attacker can make the browser SEND the cookies but cannot READ the XSRF cookie to
/// copy it into a header. SameSite=Lax cookies + JSON-only endpoints + strict CORS are additional layers.
/// SignalR hub requests are protected by an Origin check instead (WebSocket handshakes cannot carry custom headers).
/// </summary>
public class CsrfProtectionMiddleware(RequestDelegate next, IOptions<CookieSettings> cookieOptions, IConfiguration config)
{
    private static readonly HashSet<string> Safe = new(StringComparer.OrdinalIgnoreCase) { "GET", "HEAD", "OPTIONS", "TRACE" };
    private static readonly string[] Exempt = { "/api/auth/login", "/api/auth/register" };

    public async Task InvokeAsync(HttpContext context)
    {
        var s = cookieOptions.Value;
        var path = context.Request.Path;

        if (path.StartsWithSegments("/hubs"))
        {
            var origin = context.Request.Headers.Origin.ToString();
            if (!string.IsNullOrEmpty(origin) && !IsAllowedOrigin(context, origin))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }
        }
        else if (!Safe.Contains(context.Request.Method)
                 && !Exempt.Any(e => path.Equals(e, StringComparison.OrdinalIgnoreCase))
                 && context.Request.Cookies.ContainsKey(s.Name))
        {
            var cookie = context.Request.Cookies[s.CsrfCookieName];
            var header = context.Request.Headers["X-XSRF-TOKEN"].ToString();
            if (string.IsNullOrEmpty(cookie) || string.IsNullOrEmpty(header) ||
                !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(cookie), Encoding.UTF8.GetBytes(header)))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/problem+json";
                await context.Response.WriteAsync("{\"status\":403,\"title\":\"Missing or invalid CSRF token (send the XSRF-TOKEN cookie value in the X-XSRF-TOKEN header).\"}");
                return;
            }
        }
        await next(context);
    }

    private bool IsAllowedOrigin(HttpContext ctx, string origin)
    {
        var self = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        if (origin.Equals(self, StringComparison.OrdinalIgnoreCase)) return true;
        var allowed = config.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
        return allowed.Contains(origin, StringComparer.OrdinalIgnoreCase);
    }
}
