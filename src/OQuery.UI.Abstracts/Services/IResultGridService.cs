using System.Text.Json;

namespace OQuery.UI.Abstracts.Services;

public interface IResultGridService
{
    Task<ResultGridUpdateResponse> UpdateAsync(ResultGridUpdateRequest request, CancellationToken cancellationToken);
    ResultGridDeletePreview PreviewDelete(ResultGridDeleteRequest request);
    Task<ResultGridDeleteResponse> DeleteAsync(ResultGridDeleteRequest request, CancellationToken cancellationToken);
}

public sealed record ResultGridUpdateRequest(
    string ProjectId,
    string DomainId,
    string EntityName,
    IReadOnlyList<ResultGridUpdateRow> Rows)
{
    public ResultGridUpdateRequest(
        string projectId, string domainId, string entityName,
        IReadOnlyDictionary<string, JsonElement?> keyValues,
        IReadOnlyDictionary<string, JsonElement?> originalValues,
        IReadOnlyDictionary<string, JsonElement?> values)
        : this(projectId, domainId, entityName, [new ResultGridUpdateRow(keyValues, originalValues, values)])
    {
    }
}

public sealed record ResultGridUpdateRow(
    IReadOnlyDictionary<string, JsonElement?> KeyValues,
    IReadOnlyDictionary<string, JsonElement?> OriginalValues,
    IReadOnlyDictionary<string, JsonElement?> Values);

public sealed record ResultGridUpdateResponse(int UpdatedRows);

public sealed record ResultGridDeleteRequest(
    string ProjectId,
    string DomainId,
    string EntityName,
    IReadOnlyList<IReadOnlyDictionary<string, JsonElement?>> Rows)
{
    public ResultGridDeleteRequest(
        string projectId, string domainId, string entityName,
        IReadOnlyDictionary<string, JsonElement?> keyValues)
        : this(projectId, domainId, entityName, [keyValues])
    {
    }
}

public sealed record ResultGridDeletePreview(IReadOnlyList<ResultGridDeleteStep> Steps);

public sealed record ResultGridDeleteStep(string EntityName, string Sql);

public sealed record ResultGridDeleteResponse(int DeletedRows);
