using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Services;

/// <summary>
/// Turns grid sort keys into the statement's Sorts. A grid sort replaces the statement's own Order,
/// and keys keep the order the user chose, so the first key is the primary sort.
/// </summary>
public static class ColumnSort
{
    public static QueryStatement Apply(QueryStatement query, IReadOnlyList<ColumnSortRequest>? sorts)
    {
        var definitions = Build(sorts);
        return definitions is null ? query : query with { Sorts = definitions };
    }

    public static List<SortDefinition>? Build(IReadOnlyList<ColumnSortRequest>? sorts)
    {
        if (sorts is null || sorts.Count == 0)
            return null;

        foreach (var sort in sorts)
        {
            if (string.IsNullOrEmpty(sort.Column) || !ColumnFilter.IsColumnName(sort.Column))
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
