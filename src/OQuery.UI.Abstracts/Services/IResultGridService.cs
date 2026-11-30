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
    IReadOnlyList<ResultGridUpdateRow> Rows);

public sealed record ResultGridUpdateRow(
    IReadOnlyDictionary<string, JsonElement?> KeyValues,
    IReadOnlyDictionary<string, JsonElement?> Values,
    IReadOnlyDictionary<string, JsonElement?> RowValues);

public sealed record ResultGridUpdateResponse(int UpdatedRows);

public sealed record ResultGridDeleteRequest(
    string ProjectId,
    string DomainId,
    string EntityName,
    IReadOnlyList<IReadOnlyDictionary<string, JsonElement?>> Rows);

public sealed record ResultGridDeletePreview(IReadOnlyList<ResultGridDeleteStep> Steps);

public sealed record ResultGridDeleteStep(string EntityName, string Sql);

public sealed record ResultGridDeleteResponse(int DeletedRows);
