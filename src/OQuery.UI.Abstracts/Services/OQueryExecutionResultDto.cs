using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Abstracts.Services;

/// <summary>
/// Result of running OQuery text. The engine picks the kind: a query returns <see cref="Data"/>,
/// an Update returns <see cref="AffectedRows"/>.
/// </summary>
public sealed record OQueryExecutionResultDto(string Kind, TableDataDto? Data = null, int? AffectedRows = null)
{
    public static OQueryExecutionResultDto Query(TableDataDto data) => new("query", data);

    public static OQueryExecutionResultDto Update(int affectedRows) => new("update", AffectedRows: affectedRows);
}
