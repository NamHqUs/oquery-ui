using OQuery.UI.Abstracts.Dto;

namespace OQuery.UI.Abstracts.Services;

public interface IDynamicQueryService
{
    string GetSqlQueryString(QueryStatement query, string projectId, string domainId);
    string GetQueryRequestString(QueryStatement query);
    QueryStatement ParseQueryRequestString(string text);
    Task<TableDataDto> ExecuteQueryAsync(
        QueryStatement query,
        string projectId,
        string domainId,
        CancellationToken cancellationToken = default);
    /// <summary>
    /// Runs OQuery text as a query or, when it has an Update clause, as an update. <paramref name="contextName"/>
    /// selects one context block; null runs the whole text.
    /// </summary>
    Task<OQueryExecutionResultDto> ExecuteTextAsync(
        string text,
        string? contextName,
        string projectId,
        string domainId,
        bool confirmMultipleRows = false,
        int? page = null,
        int? pageSize = null,
        IReadOnlyDictionary<string, string>? columnFilters = null,
        IReadOnlyList<ColumnSortRequest>? sorts = null,
        CancellationToken cancellationToken = default);
    string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null);
    /// <summary>Runs an Update statement and returns the number of affected rows.</summary>
    int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false);
    IReadOnlyList<int> ExecuteUpdateBatch(IReadOnlyList<UpdateStatement> updates, string projectId, string domainId, Action<IReadOnlyList<int>>? verify = null);
}
