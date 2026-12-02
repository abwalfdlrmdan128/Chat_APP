using Chat.Application.DTOs;
using Chat.Application.Interfaces;
using Chat.Domain.Entities;
using Chat.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Chat.Infrastructure.Repositories;

public class UserRepository(AppDbContext db) : IUserRepository
{
    public Task<AppUser?> GetByIdAsync(Guid id, CancellationToken ct) =>
        db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);

    public Task<UserProfileDto?> GetProfileAsync(Guid id, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == id)
            .Select(u => new UserProfileDto(u.Id, u.UserName!, u.FullName, u.DisplayName, u.ProfilePicture, u.Bio, u.CreatedAt, u.IsOnline, u.LastSeen))
            .FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<UserSummaryDto>> SearchAsync(string query, Guid excludeUserId, int take, CancellationToken ct) =>
        await db.Users.AsNoTracking()
            .Where(u => u.Id != excludeUserId && (u.UserName!.Contains(query) || u.DisplayName.Contains(query) || u.FullName.Contains(query)))
            .OrderBy(u => u.DisplayName).Take(take)
            .Select(u => new UserSummaryDto(u.Id, u.UserName!, u.DisplayName, u.ProfilePicture, u.IsOnline, u.LastSeen))
            .ToListAsync(ct);

    public async Task<(IReadOnlyList<UserSummaryDto> Items, int Total)> ListAsync(Guid excludeUserId, int pageNumber, int pageSize, CancellationToken ct)
    {
        var q = db.Users.AsNoTracking().Where(u => u.Id != excludeUserId);
        var total = await q.CountAsync(ct);
        var items = await q.OrderBy(u => u.DisplayName).Skip((pageNumber - 1) * pageSize).Take(pageSize)
            .Select(u => new UserSummaryDto(u.Id, u.UserName!, u.DisplayName, u.ProfilePicture, u.IsOnline, u.LastSeen))
            .ToListAsync(ct);
        return (items, total);
    }

    public async Task<IReadOnlyList<Guid>> GetExistingIdsAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct)
    {
        var list = ids.ToList();
        return await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).Select(u => u.Id).ToListAsync(ct);
    }
}
