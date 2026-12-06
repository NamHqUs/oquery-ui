using System.Text.Json;

namespace OQuery.UI.Abstracts.Services;

public interface IResultGridService
{
    Task<ResultGridUpdateResponse> UpdateAsync(ResultGridUpdateRequest request, CancellationToken cancellationToken);
    DeleteResultPreview PreviewDelete(DeleteStament request);
    Task<DeleteResultResponse> DeleteAsync(DeleteStament request, CancellationToken cancellationToken);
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

