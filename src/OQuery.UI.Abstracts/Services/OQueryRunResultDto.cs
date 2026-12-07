using OQuery;
using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Abstracts.Services;

/// <summary>
/// Result of running OQuery text. A query returns the <see cref="Statement"/> the grid binds to (filters, sorts,
/// paging) together with its <see cref="Data"/>. Update text returns the parsed <see cref="Update"/> for the client
/// to post to the update endpoint; it is not executed by the run. Delete text returns the rows it shows as a query
/// (<see cref="Statement"/> and <see cref="Data"/>) and the <see cref="Delete"/> selection: the primary keys of every
/// row it selects. Nothing is removed by the run; the client previews and deletes those rows through the result-grid delete.
/// Insert text is executed by the run, and returns the generated keys of the inserted rows in <see cref="Insert"/>.
/// </summary>
public sealed record OQueryRunResultDto(
    string Kind,
    QueryStatement? Statement = null,
    TableDataDto? Data = null,
    UpdateStatement? Update = null,
    DeleteSelectionDto? Delete = null,
    InsertResult? Insert = null)
{
    public static OQueryRunResultDto Query(QueryStatement statement, TableDataDto data) => new("query", statement, data);

    public static OQueryRunResultDto ForUpdate(UpdateStatement update) => new("update", Update: update);

    public static OQueryRunResultDto ForDelete(QueryStatement statement, TableDataDto data, DeleteSelectionDto selection)
        => new("delete", statement, data, Delete: selection);

    public static OQueryRunResultDto ForInsert(InsertResult result) => new("insert", Insert: result);
}

/// <summary>
/// The rows a Delete clause selects, by primary key (one dictionary per row, keyed by key field name). Cascade and
/// Confirm are the clause's options.
/// </summary>
public sealed record DeleteSelectionDto(
    string Entity,
    IReadOnlyList<IReadOnlyDictionary<string, string?>> KeyRows,
    bool Cascade,
    bool Confirm);

