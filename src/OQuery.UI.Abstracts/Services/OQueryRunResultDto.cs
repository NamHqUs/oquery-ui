using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Abstracts.Services;

/// <summary>
/// Result of running OQuery text. A query returns the <see cref="Statement"/> the grid binds to (filters, sorts,
/// paging) together with its <see cref="Data"/>. Update text returns the parsed <see cref="Update"/> for the client
/// to post to the update endpoint; it is not executed by the run.
/// </summary>
public sealed record OQueryRunResultDto(string Kind, QueryStatement? Statement = null, TableDataDto? Data = null, UpdateStatement? Update = null)
{
    public static OQueryRunResultDto Query(QueryStatement statement, TableDataDto data) => new("query", statement, data);

    public static OQueryRunResultDto ForUpdate(UpdateStatement update) => new("update", Update: update);
}
