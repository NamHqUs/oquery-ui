namespace OQuery.UI.Abstracts.Services;

public interface IDynamicQueryService
{
    string GetSqlQueryString(QueryDefinition query, string projectId, string domainId);
    string GetQueryRequestString(QueryDefinition query);
    QueryDefinition ParseQueryRequestString(string text);
    Task<TableDataDto> ExecuteQueryAsync(
        QueryDefinition query,
        string projectId,
        string domainId,
        CancellationToken cancellationToken = default);
    Task<TableDataDto> ExecuteContextQueryAsync(
        string text,
        string contextName,
        string projectId,
        string domainId,
        CancellationToken cancellationToken = default,
        int? page = null,
        int? pageSize = null);
    string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId);
    Task<UpdateResultDto> ExecuteUpdateFromTextAsync(
        string text,
        string projectId,
        string domainId,
        bool confirmMultipleRows,
        CancellationToken cancellationToken = default);
}
