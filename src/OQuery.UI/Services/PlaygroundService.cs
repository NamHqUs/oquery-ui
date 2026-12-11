using OQuery.UI.Abstracts.Application;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Repositories;
using OQuery.UI.Abstracts.Services;

namespace OQuery.UI.Services;

public sealed class PlaygroundService(
    IPlaygroundRepository repository,
    IUserSectionManager userSectionManager) : IPlaygroundService
{
    public IReadOnlyList<PlaygroundDto> List(string projectId, string domainId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(domainId);
        return repository.GetAll(Scope(projectId), domainId).ToArray();
    }

    public PlaygroundDto? Get(string projectId, string domainId, string id)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(domainId);
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        return repository.Get(Scope(projectId), domainId, id);
    }

    public PlaygroundDto Create(string projectId, PlaygroundDto playground)
    {
        ArgumentNullException.ThrowIfNull(playground);
        ArgumentException.ThrowIfNullOrWhiteSpace(playground.DomainId);
        var scope = Scope(projectId);
        var created = playground with { Id = repository.CreateId(scope, playground.DomainId) };
        repository.Save(scope, created);
        return created;
    }

    public PlaygroundDto? Update(string projectId, string id, PlaygroundDto playground)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        ArgumentNullException.ThrowIfNull(playground);
        ArgumentException.ThrowIfNullOrWhiteSpace(playground.DomainId);
        var scope = Scope(projectId);
        if (repository.Get(scope, playground.DomainId, id) is null)
            return null;

        var updated = playground with { Id = id };
        repository.Save(scope, updated);
        return updated;
    }

    public bool Delete(string projectId, string domainId, string id)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(domainId);
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        return repository.Delete(Scope(projectId), domainId, id);
    }

    /// <summary>
    /// Moves a playground to another domain under a new ID. A name already used in the target domain gets a
    /// numbered suffix, such as "Sales (2)". The copy is saved before the source is removed, so a failed delete
    /// leaves a duplicate instead of losing the playground.
    /// </summary>
    public PlaygroundDto? Move(string projectId, string domainId, string id, string targetDomainId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(domainId);
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        ArgumentException.ThrowIfNullOrWhiteSpace(targetDomainId);
        var scope = Scope(projectId);
        var playground = repository.Get(scope, domainId, id);
        if (playground is null)
            return null;
        if (string.Equals(domainId, targetDomainId, StringComparison.OrdinalIgnoreCase))
            return playground;

        var takenNames = repository.GetAll(scope, targetDomainId)
            .Select(item => item.Name)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var moved = playground with
        {
            Id = repository.CreateId(scope, targetDomainId),
            DomainId = targetDomainId,
            Name = UniqueName(playground.Name, takenNames),
        };
        repository.Save(scope, moved);
        repository.Delete(scope, domainId, id);
        return moved;
    }

    // An empty name is not a name, so it never conflicts and stays empty.
    private static string UniqueName(string name, ISet<string> takenNames)
    {
        if (string.IsNullOrWhiteSpace(name) || !takenNames.Contains(name))
            return name;

        for (var number = 2; ; number++)
        {
            var candidate = $"{name} ({number})";
            if (!takenNames.Contains(candidate))
                return candidate;
        }
    }

    private StorageScope Scope(string projectId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(projectId);
        return new StorageScope(userSectionManager.GetSectionId(), projectId);
    }
}
