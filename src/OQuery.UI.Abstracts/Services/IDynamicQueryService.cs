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
    /// Parses OQuery text. A query is executed and returned with its statement; an Update is returned parsed
    /// and not executed. <paramref name="contextName"/> selects one context block; null uses the whole text.
    /// </summary>
    Task<OQueryRunResultDto> RunTextAsync(
        string text,
        string? contextName,
        string projectId,
        string domainId,
        int? page = null,
        int? pageSize = null,
        CancellationToken cancellationToken = default);
    /// <summary>Runs one raw SQL statement and returns at most the first 100 rows, read with a DataReader.</summary>
    Task<SqlQueryResultDto> ExecuteSqlAsync(string sql, CancellationToken cancellationToken = default);
    string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null);
    /// <summary>Runs an Update statement and returns the number of affected rows.</summary>
    int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false);
    IReadOnlyList<int> ExecuteUpdateBatch(IReadOnlyList<UpdateStatement> updates, string projectId, string domainId, Action<IReadOnlyList<int>>? verify = null);
}
