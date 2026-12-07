using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Services;

/// <summary>
/// Builds the metadata a query runs against: the entities and relations of one domain, as the engine expects them.
/// </summary>
public static class ProjectMetadataResolver
{
    public static IReadOnlyList<OQuery.Entity> Resolve(DomainDto domain)
    {
        ArgumentNullException.ThrowIfNull(domain);

        var built = new Dictionary<string, OQuery.Entity>(StringComparer.OrdinalIgnoreCase);
        foreach (var entity in domain.Entities)
        {
            var fields = entity.Fields.ToList();
            if (fields.Select(field => field.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != fields.Count)
                throw new ArgumentException($"Entity '{entity.Name}' has duplicate field names.", nameof(domain));
            if (!built.TryAdd(entity.Name, new OQuery.Entity(
                    entity.Name,
                    fields,
                    entity.DbSchema,
                    entity.DbTable ?? entity.RawSql,
                    [],
                    entity.IsRawSql)))
                throw new ArgumentException($"Entity '{entity.Name}' appears more than once.", nameof(domain));
        }

        RelationClassifier.Apply(built, domain.Relations.Select(relation => new RelationDefinition(
            relation.SourceEntity, relation.SourceFields, relation.SourceRelationName,
            relation.TargetEntity, relation.TargetFields, relation.TargetRelationName)));

        foreach (var entity in built.Values)
        {
            var relations = entity.Relations!;
            if (relations.Select(relation => relation.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != relations.Count)
                throw new ArgumentException($"Entity '{entity.Name}' has duplicate relation names.", nameof(domain));
        }

        return domain.Entities.Select(entity => built[entity.Name]).ToArray();
    }
}

