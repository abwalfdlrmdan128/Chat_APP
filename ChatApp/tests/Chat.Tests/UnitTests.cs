using Chat.Application.Common;
using Chat.Application.DTOs;
using Chat.Domain.Entities;
using Chat.Domain.Enums;
using Xunit;

namespace Chat.Tests;

public class FileRulesTests
{
    [Theory]
    [InlineData("photo.jpg", "image/jpeg", true)]
    [InlineData("photo.JPG", "image/jpeg", true)]
    [InlineData("doc.pdf", "application/pdf", true)]
    [InlineData("virus.exe", "application/octet-stream", false)]
    [InlineData("page.html", "text/html", false)]
    [InlineData("vector.svg", "image/svg+xml", false)]
    [InlineData("photo.jpg", "application/x-msdownload", false)]
    public void Classify_enforces_extension_and_mime_whitelist(string name, string mime, bool allowed) =>
        Assert.Equal(allowed, FileRules.TryClassify(name, mime, out _));

    [Fact]
    public void SafeDisplayName_strips_paths()
    {
        Assert.Equal("passwd", FileRules.SafeDisplayName("../../etc/passwd"));
        Assert.Equal("a.txt", FileRules.SafeDisplayName("C:\\temp\\a.txt"));
    }

    [Fact]
    public void Image_signature_check_rejects_fake_images()
    {
        var fake = new MemoryStream(System.Text.Encoding.ASCII.GetBytes("MZ-this-is-an-exe-file"));
        Assert.False(FileRules.HasImageSignature(fake));
        var png = new MemoryStream(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0 });
        Assert.True(FileRules.HasImageSignature(png));
    }
}

public class StatusAndDomainTests
{
    private static ConversationMemberDto M(Guid id, long? read, long? delivered) =>
        new(id, "n", "u", null, ConversationRole.Member, DateTime.UtcNow, read, delivered, false, null);

    [Fact]
    public void Private_message_status_progresses_sent_delivered_read()
    {
        var sender = Guid.NewGuid(); var other = Guid.NewGuid();
        Assert.Equal(MessageStatus.Sent, MessageStatusCalculator.Compute(5, sender, new[] { M(sender, null, null), M(other, null, null) }));
        Assert.Equal(MessageStatus.Delivered, MessageStatusCalculator.Compute(5, sender, new[] { M(sender, null, null), M(other, null, 5) }));
        Assert.Equal(MessageStatus.Read, MessageStatusCalculator.Compute(5, sender, new[] { M(sender, null, null), M(other, 5, 5) }));
    }

    [Fact]
    public void Group_message_needs_every_member_to_reach_the_next_status()
    {
        var s = Guid.NewGuid(); var a = Guid.NewGuid(); var b = Guid.NewGuid();
        Assert.Equal(MessageStatus.Sent, MessageStatusCalculator.Compute(9, s, new[] { M(s, null, null), M(a, null, 9), M(b, null, null) }));
        Assert.Equal(MessageStatus.Delivered, MessageStatusCalculator.Compute(9, s, new[] { M(s, null, null), M(a, null, 9), M(b, null, 12) }));
        Assert.Equal(MessageStatus.Delivered, MessageStatusCalculator.Compute(9, s, new[] { M(s, null, null), M(a, 9, 9), M(b, null, 9) }));
        Assert.Equal(MessageStatus.Read, MessageStatusCalculator.Compute(9, s, new[] { M(s, null, null), M(a, 9, 9), M(b, 10, 10) }));
    }

    [Fact]
    public void Watermarks_only_move_forward()
    {
        var m = new ConversationMember();
        Assert.True(m.AdvanceRead(5));
        Assert.False(m.AdvanceRead(3));
        Assert.False(m.AdvanceRead(5));
        Assert.True(m.AdvanceDelivered(7));
        Assert.Equal(7, m.LastDeliveredMessageId);
    }

    [Fact]
    public void Private_key_is_order_independent()
    {
        var a = Guid.NewGuid(); var b = Guid.NewGuid();
        Assert.Equal(Conversation.BuildPrivateKey(a, b), Conversation.BuildPrivateKey(b, a));
    }
}
