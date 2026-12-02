using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Application.Options;
using Chat.Domain.Enums;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;

namespace Chat.Application.Common;

public class RequestValidator(IServiceProvider sp) : IRequestValidator
{
    public async Task ValidateAsync<T>(T request, CancellationToken ct = default)
    {
        if (request is null) throw new BadRequestException("Request body is required.");
        var validator = sp.GetService<IValidator<T>>();
        if (validator is null) return;
        var result = await validator.ValidateAsync(request, ct);
        if (!result.IsValid)
        {
            throw new AppValidationException(result.Errors
                .GroupBy(e => e.PropertyName)
                .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).ToArray()));
        }
    }
}

public static class MessageStatusCalculator
{
    /// <summary>Status of a message from the SENDER's point of view, based on all other members' watermarks.</summary>
    public static MessageStatus Compute(long messageId, Guid senderId, IReadOnlyList<ConversationMemberDto> members)
    {
        var others = members.Where(m => m.UserId != senderId).ToList();
        if (others.Count == 0) return MessageStatus.Sent;
        if (others.All(m => (m.LastReadMessageId ?? 0) >= messageId)) return MessageStatus.Read;
        if (others.All(m => Math.Max(m.LastDeliveredMessageId ?? 0, m.LastReadMessageId ?? 0) >= messageId)) return MessageStatus.Delivered;
        return MessageStatus.Sent;
    }
}

public static class MessagePreview
{
    public static string? Build(string? content, bool isDeleted)
    {
        if (isDeleted || string.IsNullOrEmpty(content)) return null;
        return content.Length > 100 ? content[..100] : content;
    }
}

public static class FileRules
{
    private static readonly Dictionary<string, (MessageType Type, string[] Mimes)> Allowed =
        new(StringComparer.OrdinalIgnoreCase)
        {
            [".jpg"] = (MessageType.Image, new[] { "image/jpeg" }),
            [".jpeg"] = (MessageType.Image, new[] { "image/jpeg" }),
            [".png"] = (MessageType.Image, new[] { "image/png" }),
            [".gif"] = (MessageType.Image, new[] { "image/gif" }),
            [".webp"] = (MessageType.Image, new[] { "image/webp" }),
            [".mp4"] = (MessageType.Video, new[] { "video/mp4" }),
            [".webm"] = (MessageType.Video, new[] { "video/webm" }),
            [".mov"] = (MessageType.Video, new[] { "video/quicktime" }),
            [".mp3"] = (MessageType.Audio, new[] { "audio/mpeg", "audio/mp3" }),
            [".wav"] = (MessageType.Audio, new[] { "audio/wav", "audio/x-wav", "audio/wave" }),
            [".ogg"] = (MessageType.Audio, new[] { "audio/ogg" }),
            [".m4a"] = (MessageType.Audio, new[] { "audio/mp4", "audio/x-m4a", "audio/m4a" }),
            [".pdf"] = (MessageType.Document, new[] { "application/pdf" }),
            [".txt"] = (MessageType.Document, new[] { "text/plain" }),
            [".csv"] = (MessageType.Document, new[] { "text/csv", "application/vnd.ms-excel" }),
            [".doc"] = (MessageType.Document, new[] { "application/msword" }),
            [".docx"] = (MessageType.Document, new[] { "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
            [".xls"] = (MessageType.Document, new[] { "application/vnd.ms-excel" }),
            [".xlsx"] = (MessageType.Document, new[] { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
            [".ppt"] = (MessageType.Document, new[] { "application/vnd.ms-powerpoint" }),
            [".pptx"] = (MessageType.Document, new[] { "application/vnd.openxmlformats-officedocument.presentationml.presentation" }),
            [".zip"] = (MessageType.Document, new[] { "application/zip", "application/x-zip-compressed" }),
        };

    public static string GetExtension(string fileName) => Path.GetExtension(fileName ?? string.Empty).ToLowerInvariant();

    /// <summary>True when the extension is whitelisted AND the declared MIME type is valid for it.</summary>
    public static bool TryClassify(string fileName, string contentType, out MessageType type)
    {
        type = MessageType.Document;
        if (!Allowed.TryGetValue(GetExtension(fileName), out var rule)) return false;
        var mime = (contentType ?? string.Empty).Split(';')[0].Trim();
        if (!rule.Mimes.Contains(mime, StringComparer.OrdinalIgnoreCase)) return false;
        type = rule.Type;
        return true;
    }

    /// <summary>Only images, video and audio are rendered inline; everything else is forced to download.</summary>
    public static bool IsInlineSafe(string fileName) =>
        Allowed.TryGetValue(GetExtension(fileName), out var r) && r.Type is MessageType.Image or MessageType.Video or MessageType.Audio;

    public static string SafeDisplayName(string fileName)
    {
        var name = Path.GetFileName((fileName ?? "file").Replace('\\', '/'));
        var invalid = Path.GetInvalidFileNameChars();
        name = new string(name.Where(c => !invalid.Contains(c) && !char.IsControl(c)).ToArray()).Trim();
        if (string.IsNullOrEmpty(name)) name = "file";
        return name.Length > 200 ? name[^200..] : name;
    }

    public static async Task<Stream> EnsureSeekableAsync(Stream s, CancellationToken ct)
    {
        if (s.CanSeek) return s;
        var ms = new MemoryStream();
        await s.CopyToAsync(ms, ct);
        ms.Position = 0;
        return ms;
    }

    /// <summary>Magic-number check so a renamed .exe cannot masquerade as an image.</summary>
    public static bool HasImageSignature(Stream s)
    {
        var buf = new byte[12];
        var start = s.Position;
        var read = s.Read(buf, 0, buf.Length);
        s.Position = start;
        if (read < 12) return false;
        bool jpg = buf[0] == 0xFF && buf[1] == 0xD8 && buf[2] == 0xFF;
        bool png = buf[0] == 0x89 && buf[1] == 0x50 && buf[2] == 0x4E && buf[3] == 0x47;
        bool gif = buf[0] == 'G' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == '8';
        bool webp = buf[0] == 'R' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == 'F' && buf[8] == 'W' && buf[9] == 'E' && buf[10] == 'B' && buf[11] == 'P';
        return jpg || png || gif || webp;
    }
}

public static class AvatarUploads
{
    public const string Container = "avatars";
    public const string UrlPrefix = "/api/media/avatars/";

    public static async Task<string> SaveImageAsync(IFileStorage storage, FileUploadOptions opts, Stream stream,
        string fileName, string contentType, long length, CancellationToken ct)
    {
        if (length <= 0) throw new BadRequestException("The file is empty.");
        if (length > opts.MaxImageSizeBytes) throw new BadRequestException($"Image is too large (max {opts.MaxImageSizeBytes / 1024 / 1024} MB).");
        if (!FileRules.TryClassify(fileName, contentType, out var type) || type != MessageType.Image)
            throw new BadRequestException("Only JPG, PNG, GIF or WebP images are allowed.");
        var seekable = await FileRules.EnsureSeekableAsync(stream, ct);
        if (!FileRules.HasImageSignature(seekable)) throw new BadRequestException("The file content is not a valid image.");
        var key = await storage.SaveAsync(Container, seekable, FileRules.GetExtension(fileName), ct);
        return UrlPrefix + key;
    }

    public static string? KeyFromUrl(string? url) =>
        url != null && url.StartsWith(UrlPrefix, StringComparison.Ordinal) ? url[UrlPrefix.Length..] : null;
}
