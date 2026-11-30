using System.Text.RegularExpressions;
using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Services;

/// <summary>
/// Turns grid sort keys into the statement's Sorts. A grid sort replaces the statement's own Order,
/// and keys keep the order the user chose, so the first key is the primary sort.
/// An aggregate key such as <c>Members.Count()</c> must be projected by the statement; it sorts by that projection's alias.
/// </summary>
public static partial class ColumnSort
{
    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)*\\(\\)$")]
    private static partial Regex AggregateName();

    public static QueryStatement Apply(QueryStatement query, IReadOnlyList<ColumnSortRequest>? sorts)
    {
        var definitions = Build(sorts);
        if (definitions is null)
            return query;

        var projections = query.Projections?.ToList();
        var resolved = new List<SortDefinition>(definitions.Count);
        foreach (var sort in definitions)
        {
            if (sort.Field is not FieldDefinition { FieldName: var name } || !AggregateName().IsMatch(name))
            {
                resolved.Add(sort);
                continue;
            }

            var index = projections?.FindIndex(projection => projection.Alias is null
                && string.Equals(projection.Field.ToText(), name, StringComparison.OrdinalIgnoreCase)) ?? -1;
            if (projections is null || index < 0)
                throw new ArgumentException($"Sort column [{name}] is not a projected column.", nameof(sorts));

            // The alias is the projection's own text, so the grid header and the ORDER BY name stay the same.
            var alias = projections[index].Field.ToText();
            projections[index] = new ProjectionDefinition(projections[index].Field, alias);
            resolved.Add(new SortDefinition(new FieldDefinition(alias), sort.Direction));
        }
        return query with { Projections = projections, Sorts = resolved };
    }

    public static List<SortDefinition>? Build(IReadOnlyList<ColumnSortRequest>? sorts)
    {
        if (sorts is null || sorts.Count == 0)
            return null;

        foreach (var sort in sorts)
        {
            if (string.IsNullOrEmpty(sort.Column) || !(ColumnFilter.IsColumnName(sort.Column) || AggregateName().IsMatch(sort.Column)))
                throw new ArgumentException($"Sort column [{sort.Column}] is not a valid column name.", nameof(sorts));
        }
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        return sorts.Select(sort =>
        {
            if (!seen.Add(sort.Column))
                throw new ArgumentException($"Sort column [{sort.Column}] appears more than once.", nameof(sorts));

            return new SortDefinition(
                new FieldDefinition(sort.Column),
                sort.Descending ? QuerySortDirection.Descending : QuerySortDirection.Ascending);
        }).ToList();
    }
}
