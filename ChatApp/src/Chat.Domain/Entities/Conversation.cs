namespace Chat.Domain.Entities;

public class Conversation
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>Last activity (bumped on every new message). Used to sort the conversation list.</summary>
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public bool IsGroup { get; set; }
    public string? Name { get; set; }
    public string? GroupPicture { get; set; }
    public Guid CreatedByUserId { get; set; }

    /// <summary>Deterministic key "{smallerUserId}_{largerUserId}" guaranteeing one private chat per pair (unique index).</summary>
    public string? PrivateKey { get; set; }

    public AppUser? CreatedBy { get; set; }
    public ICollection<ConversationMember> Members { get; set; } = new List<ConversationMember>();
    public ICollection<Message> Messages { get; set; } = new List<Message>();

    public static string BuildPrivateKey(Guid a, Guid b)
    {
        var (x, y) = a.CompareTo(b) <= 0 ? (a, b) : (b, a);
        return $"{x:N}_{y:N}";
    }
}
