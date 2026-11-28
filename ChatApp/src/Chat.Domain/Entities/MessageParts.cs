namespace Chat.Domain.Entities;

public class MessageAttachment
{
    public Guid Id { get; set; } = Guid.NewGuid();

    /// <summary>Null while the upload is pending (uploaded but not yet attached to a sent message).</summary>
    public long? MessageId { get; set; }
    public Guid ConversationId { get; set; }
    public Guid UploadedById { get; set; }
    public string FileName { get; set; } = string.Empty;

    /// <summary>Server-generated storage key. Never exposed to clients.</summary>
    public string StorageKey { get; set; } = string.Empty;

    /// <summary>Relative URL clients use (/api/attachments/{id}); access is authorized per request.</summary>
    public string FileUrl { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public long FileSize { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Message? Message { get; set; }
}

public class MessageReaction
{
    public long Id { get; set; }
    public long MessageId { get; set; }
    public Guid UserId { get; set; }
    public string Emoji { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Message? Message { get; set; }
    public AppUser? User { get; set; }
}

public class MessageReadReceipt
{
    public long Id { get; set; }
    public long MessageId { get; set; }
    public Guid UserId { get; set; }
    public DateTime ReadAt { get; set; } = DateTime.UtcNow;

    public Message? Message { get; set; }
    public AppUser? User { get; set; }
}

/// <summary>"Delete for me": hides a message from one user only.</summary>
public class MessageUserDeletion
{
    public long MessageId { get; set; }
    public Guid UserId { get; set; }
    public DateTime DeletedAt { get; set; } = DateTime.UtcNow;

    public Message? Message { get; set; }
    public AppUser? User { get; set; }
}
