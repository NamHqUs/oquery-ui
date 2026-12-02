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

// Every entity reached by the cascade, root first. Rows are the real records that the delete will remove.
public sealed record ResultGridDeletePreview(
    IReadOnlyList<ResultGridDeleteEntity> Entities,
    int TotalRows,
    IReadOnlyList<ResultGridDeleteNode> Tree);

public sealed record ResultGridDeleteEntity(
    string EntityName,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IReadOnlyDictionary<string, string?>> Rows);

// One occurrence of a record in the delete tree. Id identifies the record (entity and primary key), so a repeated
// occurrence has the same Id as the occurrence that is expanded. Relation is the collection that reached it (null for a selected row).
// Status: "new" (deleted with its parent), "repeated" (already in the tree on another path), "cycle" (its own ancestor).
public sealed record ResultGridDeleteNode(
    string Id,
    string EntityName,
    string? Relation,
    IReadOnlyDictionary<string, string?> Values,
    string Status,
    IReadOnlyList<ResultGridDeleteNode> Children);

public sealed record ResultGridDeleteResponse(int DeletedRows);
