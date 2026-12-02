using Chat.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Chat.Infrastructure.Persistence.Configurations;

public class AppUserConfiguration : IEntityTypeConfiguration<AppUser>
{
    public void Configure(EntityTypeBuilder<AppUser> b)
    {
        b.Property(u => u.FullName).HasMaxLength(100).IsRequired();
        b.Property(u => u.DisplayName).HasMaxLength(50).IsRequired();
        b.Property(u => u.ProfilePicture).HasMaxLength(500);
        b.Property(u => u.Bio).HasMaxLength(500);
        b.HasIndex(u => u.DisplayName);
    }
}

public class ConversationConfiguration : IEntityTypeConfiguration<Conversation>
{
    public void Configure(EntityTypeBuilder<Conversation> b)
    {
        b.Property(c => c.Name).HasMaxLength(100);
        b.Property(c => c.GroupPicture).HasMaxLength(500);
        b.Property(c => c.PrivateKey).HasMaxLength(80);
        b.HasIndex(c => c.PrivateKey).IsUnique().HasFilter("[PrivateKey] IS NOT NULL");
        b.HasIndex(c => c.UpdatedAt);
        b.HasOne(c => c.CreatedBy).WithMany().HasForeignKey(c => c.CreatedByUserId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class ConversationMemberConfiguration : IEntityTypeConfiguration<ConversationMember>
{
    public void Configure(EntityTypeBuilder<ConversationMember> b)
    {
        b.HasIndex(m => new { m.ConversationId, m.UserId }).IsUnique();
        b.HasIndex(m => m.UserId);
        b.HasOne(m => m.Conversation).WithMany(c => c.Members).HasForeignKey(m => m.ConversationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(m => m.User).WithMany().HasForeignKey(m => m.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class MessageConfiguration : IEntityTypeConfiguration<Message>
{
    public void Configure(EntityTypeBuilder<Message> b)
    {
        b.Property(m => m.Content).HasMaxLength(4000);
        b.Property(m => m.ClientMessageId).HasMaxLength(64);
        b.HasIndex(m => new { m.ConversationId, m.Id });
        b.HasIndex(m => new { m.ConversationId, m.CreatedAt });
        b.HasIndex(m => new { m.SenderId, m.ClientMessageId }).IsUnique().HasFilter("[ClientMessageId] IS NOT NULL");
        b.HasOne(m => m.Conversation).WithMany(c => c.Messages).HasForeignKey(m => m.ConversationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(m => m.Sender).WithMany().HasForeignKey(m => m.SenderId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne(m => m.ReplyToMessage).WithMany().HasForeignKey(m => m.ReplyToMessageId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class MessageAttachmentConfiguration : IEntityTypeConfiguration<MessageAttachment>
{
    public void Configure(EntityTypeBuilder<MessageAttachment> b)
    {
        b.Property(a => a.FileName).HasMaxLength(255).IsRequired();
        b.Property(a => a.StorageKey).HasMaxLength(100).IsRequired();
        b.Property(a => a.FileUrl).HasMaxLength(300).IsRequired();
        b.Property(a => a.ContentType).HasMaxLength(150).IsRequired();
        b.HasIndex(a => a.MessageId);
        b.HasIndex(a => a.ConversationId); // scalar only: no FK, avoids a second SQL Server cascade path
        b.HasOne(a => a.Message).WithMany(m => m.Attachments).HasForeignKey(a => a.MessageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<AppUser>().WithMany().HasForeignKey(a => a.UploadedById).OnDelete(DeleteBehavior.Restrict);
    }
}

public class MessageReactionConfiguration : IEntityTypeConfiguration<MessageReaction>
{
    public void Configure(EntityTypeBuilder<MessageReaction> b)
    {
        b.Property(r => r.Emoji).HasMaxLength(32).IsRequired();
        b.HasIndex(r => new { r.MessageId, r.UserId }).IsUnique(); // one reaction per user per message
        b.HasOne(r => r.Message).WithMany(m => m.Reactions).HasForeignKey(r => r.MessageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(r => r.User).WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class MessageReadReceiptConfiguration : IEntityTypeConfiguration<MessageReadReceipt>
{
    public void Configure(EntityTypeBuilder<MessageReadReceipt> b)
    {
        b.HasIndex(r => new { r.MessageId, r.UserId }).IsUnique();
        b.HasIndex(r => r.UserId);
        b.HasOne(r => r.Message).WithMany(m => m.ReadReceipts).HasForeignKey(r => r.MessageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(r => r.User).WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class MessageUserDeletionConfiguration : IEntityTypeConfiguration<MessageUserDeletion>
{
    public void Configure(EntityTypeBuilder<MessageUserDeletion> b)
    {
        b.HasKey(d => new { d.MessageId, d.UserId });
        b.HasOne(d => d.Message).WithMany(m => m.UserDeletions).HasForeignKey(d => d.MessageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(d => d.User).WithMany().HasForeignKey(d => d.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}
