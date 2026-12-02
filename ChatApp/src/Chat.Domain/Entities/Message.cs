using Chat.Domain.Enums;

namespace Chat.Domain.Entities;

public class Message
{
    public long Id { get; set; }
    public Guid ConversationId { get; set; }
    public Guid SenderId { get; set; }
    public string? Content { get; set; }
    public MessageType MessageType { get; set; } = MessageType.Text;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? UpdatedAt { get; set; }
    public bool IsEdited { get; set; }
    public bool IsDeleted { get; set; }
    public long? ReplyToMessageId { get; set; }

    /// <summary>Client-generated id used to de-duplicate retries after a reconnect (unique per sender).</summary>
    public string? ClientMessageId { get; set; }

    public Conversation? Conversation { get; set; }
    public AppUser? Sender { get; set; }
    public Message? ReplyToMessage { get; set; }
    public ICollection<MessageAttachment> Attachments { get; set; } = new List<MessageAttachment>();
    public ICollection<MessageReaction> Reactions { get; set; } = new List<MessageReaction>();
    public ICollection<MessageReadReceipt> ReadReceipts { get; set; } = new List<MessageReadReceipt>();
    public ICollection<MessageUserDeletion> UserDeletions { get; set; } = new List<MessageUserDeletion>();

    public void Edit(string content, DateTime now)
    {
        Content = content;
        IsEdited = true;
        UpdatedAt = now;
    }

    public void MarkDeleted(DateTime now)
    {
        IsDeleted = true;
        Content = null;
        UpdatedAt = now;
    }
}
