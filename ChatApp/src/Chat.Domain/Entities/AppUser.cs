using Microsoft.AspNetCore.Identity;

namespace Chat.Domain.Entities;

public class AppUser : IdentityUser<Guid>
{
    public string FullName { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string? ProfilePicture { get; set; }
    public string? Bio { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastSeen { get; set; }

    /// <summary>Persisted snapshot only. Live truth comes from IPresenceTracker.</summary>
    public bool IsOnline { get; set; }
}
