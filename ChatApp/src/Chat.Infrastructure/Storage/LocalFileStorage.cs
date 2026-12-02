using System.Text.RegularExpressions;
using Chat.Application.Interfaces;
using Chat.Application.Options;
using Microsoft.Extensions.Options;

namespace Chat.Infrastructure.Storage;

/// <summary>Stores files on local disk under a root folder. File names are server-generated GUIDs; callers never control paths.</summary>
public class LocalFileStorage : IFileStorage
{
    private static readonly Regex ContainerRx = new("^[a-z]{3,20}$", RegexOptions.Compiled);
    private static readonly Regex ExtensionRx = new("^\\.[a-z0-9]{1,5}$", RegexOptions.Compiled);
    private static readonly Regex KeyRx = new("^[a-f0-9]{32}\\.[a-z0-9]{1,5}$", RegexOptions.Compiled);
    private readonly string _root;

    public LocalFileStorage(IOptions<StorageOptions> options)
    {
        var configured = options.Value.RootPath;
        _root = Path.GetFullPath(string.IsNullOrWhiteSpace(configured)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ChatApp", "uploads")
            : configured);
        Directory.CreateDirectory(_root);
    }

    public async Task<string> SaveAsync(string container, Stream content, string extension, CancellationToken ct)
    {
        extension = extension.ToLowerInvariant();
        if (!ExtensionRx.IsMatch(extension)) throw new ArgumentException("Invalid extension.", nameof(extension));
        var key = Guid.NewGuid().ToString("N") + extension;
        var path = Resolve(container, key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await using var fs = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
        await content.CopyToAsync(fs, ct);
        return key;
    }

    public Task<Stream?> OpenReadAsync(string container, string key, CancellationToken ct)
    {
        var path = Resolve(container, key);
        Stream? s = File.Exists(path) ? new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, useAsync: true) : null;
        return Task.FromResult(s);
    }

    public Task DeleteAsync(string container, string key, CancellationToken ct)
    {
        try
        {
            var path = Resolve(container, key);
            if (File.Exists(path)) File.Delete(path);
        }
        catch (IOException) { /* best effort */ }
        return Task.CompletedTask;
    }

    private string Resolve(string container, string key)
    {
        if (!ContainerRx.IsMatch(container) || !KeyRx.IsMatch(key)) throw new ArgumentException("Invalid storage path.");
        var full = Path.GetFullPath(Path.Combine(_root, container, key));
        if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("Path traversal detected.");
        return full;
    }
}
