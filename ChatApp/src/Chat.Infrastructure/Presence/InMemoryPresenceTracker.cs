using Chat.Application.Interfaces;

namespace Chat.Infrastructure.Presence;

/// <summary>
/// Single-process connection tracking. LIMITATION: with more than one API instance each instance only knows its own
/// connections. Replace with a Redis-backed IPresenceTracker (+ SignalR Redis backplane) before scaling out.
/// </summary>
public class InMemoryPresenceTracker : IPresenceTracker
{
    private readonly Dictionary<Guid, HashSet<string>> _connections = new();
    private readonly object _lock = new();

    public bool UserConnected(Guid userId, string connectionId)
    {
        lock (_lock)
        {
            if (!_connections.TryGetValue(userId, out var set)) _connections[userId] = set = new HashSet<string>();
            var first = set.Count == 0;
            set.Add(connectionId);
            return first;
        }
    }

    public bool UserDisconnected(Guid userId, string connectionId)
    {
        lock (_lock)
        {
            if (!_connections.TryGetValue(userId, out var set)) return false;
            set.Remove(connectionId);
            if (set.Count > 0) return false;
            _connections.Remove(userId);
            return true;
        }
    }

    public bool IsOnline(Guid userId) { lock (_lock) return _connections.ContainsKey(userId); }

    public IReadOnlyCollection<string> GetConnections(Guid userId)
    {
        lock (_lock) return _connections.TryGetValue(userId, out var set) ? set.ToList() : new List<string>();
    }

    public IReadOnlyCollection<Guid> GetOnlineUserIds() { lock (_lock) return _connections.Keys.ToList(); }
}
