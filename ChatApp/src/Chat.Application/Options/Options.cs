namespace Chat.Application.Options;

public class JwtOptions
{
    public string Issuer { get; set; } = "ChatApp";
    public string Audience { get; set; } = "ChatApp.Client";
    /// <summary>Signing key (min 32 chars). Supply via user-secrets or environment variable Jwt__Key. Never commit.</summary>
    public string Key { get; set; } = string.Empty;
    public int ExpiryMinutes { get; set; } = 60;
}

public class CookieSettings
{
    public string Name { get; set; } = "token";
    public string CsrfCookieName { get; set; } = "XSRF-TOKEN";
    /// <summary>Lax | Strict | None</summary>
    public string SameSite { get; set; } = "Lax";
    /// <summary>Always | SameAsRequest</summary>
    public string SecurePolicy { get; set; } = "Always";
}

public class FileUploadOptions
{
    public long MaxFileSizeBytes { get; set; } = 25L * 1024 * 1024;
    public long MaxImageSizeBytes { get; set; } = 5L * 1024 * 1024;
}

public class StorageOptions
{
    /// <summary>Root folder for uploaded files. Empty = %LocalAppData%\ChatApp\uploads (outside the app/bin folders).</summary>
    public string RootPath { get; set; } = string.Empty;
}
