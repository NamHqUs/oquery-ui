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

        foreach (var relation in domain.Relations)
        {
            if (!built.TryGetValue(relation.SourceEntity, out var source) || !built.TryGetValue(relation.TargetEntity, out var target))
                throw new ArgumentException($"Relation '{relation.SourceRelationName}' references an entity that is not in the domain.", nameof(domain));

            // The entity that holds the foreign key gets the lookup; the referenced key gets the collection.
            // A relation stored the other way round (the source side is the key, the target side is not) is flipped.
            var sourceIsKey = IsIdKey(source, relation.SourceFields);
            var targetIsKey = IsIdKey(target, relation.TargetFields);
            var flip = sourceIsKey && !targetIsKey;

            var (holder, holderFields, holderRelation, referenced, referencedFields, referencedRelation) = flip
                ? (target, relation.TargetFields, relation.TargetRelationName, source, relation.SourceFields, relation.SourceRelationName)
                : (source, relation.SourceFields, relation.SourceRelationName, target, relation.TargetFields, relation.TargetRelationName);

            var lookupKeys = holderFields.Zip(referencedFields, (holderField, referencedField) => new RelationItem(holderField, referencedField)).ToList();
            var collectionKeys = referencedFields.Zip(holderFields, (referencedField, holderField) => new RelationItem(referencedField, holderField)).ToList();

            holder.Relations!.Add(new Relation(holderRelation, referenced.Name, RelationType.Lookup, lookupKeys));
            referenced.Relations!.Add(new Relation(referencedRelation, holder.Name, RelationType.Collection, collectionKeys));
        }

        foreach (var entity in built.Values)
            if (entity.Relations!.Select(relation => relation.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != entity.Relations.Count)
                throw new ArgumentException($"Entity '{entity.Name}' has duplicate relation names.", nameof(domain));

        return domain.Entities.Select(entity => built[entity.Name]).ToArray();
    }

    // Same fallback as Update: a row is identified by its "Id" field when no key is declared.
    private static bool IsIdKey(OQuery.Entity entity, IReadOnlyList<string> fields)
        => fields.Count == 1
            && string.Equals(fields[0], "Id", StringComparison.OrdinalIgnoreCase)
            && entity.Fields.Any(field => string.Equals(field.Name, "Id", StringComparison.OrdinalIgnoreCase));
}

