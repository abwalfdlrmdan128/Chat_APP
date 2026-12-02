using Chat.Domain.Enums;

namespace Chat.Domain.Entities;

public class ConversationMember
{
    public long Id { get; set; }
    public Guid ConversationId { get; set; }
    public Guid UserId { get; set; }
    public DateTime JoinedAt { get; set; } = DateTime.UtcNow;
    public ConversationRole Role { get; set; } = ConversationRole.Member;
    public bool IsMuted { get; set; }

    /// <summary>Read watermark: every message from others with Id &lt;= this has been read by this member.</summary>
    public long? LastReadMessageId { get; set; }

    /// <summary>Delivery watermark: this member's client acknowledged receipt of every message with Id &lt;= this.</summary>
    public long? LastDeliveredMessageId { get; set; }

    public Conversation? Conversation { get; set; }
    public AppUser? User { get; set; }

    public bool IsAdmin => Role == ConversationRole.Admin;

    public bool AdvanceRead(long messageId)
    {
        if (LastReadMessageId >= messageId) return false;
        LastReadMessageId = messageId;
        return true;
    }

    public bool AdvanceDelivered(long messageId)
    {
        if (LastDeliveredMessageId >= messageId) return false;
        LastDeliveredMessageId = messageId;
        return true;
    }
}
