using OQuery.Operations.Modify;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Services;
using System.Text;
using System.Text.Json;

namespace OQuery.UI.Application.Controllers;

[ApiController]
[Route("dynamic-query/query")]
public sealed class DynamicQueryController(
    IDynamicQueryService dynamicQueryService) : ControllerBase
{
    private const string ConfirmationRequiredCode = "confirmation_required";

    [HttpPost("to-string")]
    public IActionResult GetSqlQueryString(
        [FromBody] QueryStatement query,
        [FromQuery] string projectId,
        [FromQuery] string domainId)
        => Content(dynamicQueryService.GetSqlQueryString(query, projectId, domainId), "text/plain");

    [HttpPost("to-oquery")]
    public IActionResult GetQueryRequestString([FromBody] QueryStatement query)
        => Content(dynamicQueryService.GetQueryRequestString(query), "text/plain");

    [HttpPost("from-oquery")]
    public IActionResult ParseQueryRequest([FromBody] OQueryTextRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Text))
            return BadRequest("Request text is required.");

        return Ok(dynamicQueryService.ParseQueryRequestString(request.Text));
    }

    [HttpPost("update")]
    public IActionResult ExecuteUpdate(
        [FromBody] UpdateStatement update,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] bool confirmMultipleRows)
    {
        try
        {
            return Ok(OQueryExecutionResultDto.Update(dynamicQueryService.ExecuteUpdate(update, projectId, domainId, confirmMultipleRows)));
        }
        catch (UpdateConfirmationRequiredException exception)
        {
            return Conflict(new ConfirmationRequiredResponse(ConfirmationRequiredCode, exception.Reasons, exception.Message));
        }
    }

    [HttpPost]
    public async Task<IActionResult> ExecuteQuery(
        [FromBody] QueryStatement query,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        CancellationToken cancellationToken)
        => Ok(await dynamicQueryService.ExecuteQueryAsync(ApplyPaging(query, page, pageSize), projectId, domainId, cancellationToken));

    [HttpPost("to-string-from-text")]
    public async Task<IActionResult> GetSqlQueryStringFromText(
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] string? columnFilters,
        [FromQuery] string? sorts,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        if (!TryParseGridView(columnFilters, sorts, out var view, out var error))
            return BadRequest(error);
        var query = ColumnSort.Apply(ColumnFilter.Apply(dynamicQueryService.ParseQueryRequestString(text), view.Filters), view.Sorts);
        return Content(dynamicQueryService.GetSqlQueryString(query, projectId, domainId), "text/plain");
    }

    [HttpPost("to-string-from-text/{contextName}")]
    public async Task<IActionResult> GetContextSqlQueryStringFromText(
        [FromRoute] string contextName,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] string? columnFilters,
        [FromQuery] string? sorts,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        if (!TryParseGridView(columnFilters, sorts, out var view, out var error))
            return BadRequest(error);
        return Content(dynamicQueryService.GetContextSqlQueryString(text, contextName, projectId, domainId, view.Filters, view.Sorts), "text/plain");
    }

    // Runs the whole text or one context. The engine detects Update clauses. Returns 409 with code
    // "confirmation_required" when an update has no Where or changes a collection relation and
    // confirmMultipleRows is false; the client asks the user and retries with confirmMultipleRows=true.
    [HttpPost("from-text")]
    public Task<IActionResult> ExecuteQueryFromText(
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        [FromQuery] bool confirmMultipleRows,
        [FromQuery] string? columnFilters,
        [FromQuery] string? sorts,
        CancellationToken cancellationToken)
        => ExecuteTextAsync(null, projectId, domainId, page, pageSize, confirmMultipleRows, columnFilters, sorts, cancellationToken);

    [HttpPost("from-text/{contextName}")]
    public Task<IActionResult> ExecuteContextFromText(
        [FromRoute] string contextName,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        [FromQuery] bool confirmMultipleRows,
        [FromQuery] string? columnFilters,
        [FromQuery] string? sorts,
        CancellationToken cancellationToken)
        => ExecuteTextAsync(contextName, projectId, domainId, page, pageSize, confirmMultipleRows, columnFilters, sorts, cancellationToken);

    private async Task<IActionResult> ExecuteTextAsync(
        string? contextName,
        string projectId,
        string domainId,
        int? page,
        int? pageSize,
        bool confirmMultipleRows,
        string? columnFilters,
        string? sorts,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        if (!TryParseGridView(columnFilters, sorts, out var view, out var error))
            return BadRequest(error);
        try
        {
            return Ok(await dynamicQueryService.ExecuteTextAsync(text, contextName, projectId, domainId, confirmMultipleRows, page, pageSize, view.Filters, view.Sorts, cancellationToken));
        }
        catch (UpdateConfirmationRequiredException exception)
        {
            return Conflict(new ConfirmationRequiredResponse(ConfirmationRequiredCode, exception.Reasons, exception.Message));
        }
        catch (ArgumentException exception) when (exception.ParamName == "sorts")
        {
            return BadRequest(exception.Message);
        }
    }

    private sealed record GridView(IReadOnlyDictionary<string, string>? Filters, IReadOnlyList<ColumnSortRequest>? Sorts);

    private static readonly JsonSerializerOptions GridJsonOptions = new() { PropertyNameCaseInsensitive = true };

    // columnFilters is a JSON object of column name to text, e.g. {"Name":"abc"}; sorts is a JSON array of
    // {"column":"Name","descending":true} in priority order. Invalid input is rejected before it reaches the engine.
    private static bool TryParseGridView(string? columnFilters, string? sorts, out GridView view, out string? error)
    {
        try
        {
            var filters = string.IsNullOrWhiteSpace(columnFilters)
                ? null
                : JsonSerializer.Deserialize<Dictionary<string, string>>(columnFilters)
                    ?? throw new JsonException("columnFilters must be a JSON object.");
            ColumnFilter.Build(filters);

            var sortKeys = string.IsNullOrWhiteSpace(sorts)
                ? null
                : JsonSerializer.Deserialize<List<ColumnSortRequest>>(sorts, GridJsonOptions)
                    ?? throw new JsonException("sorts must be a JSON array.");
            ColumnSort.Build(sortKeys);

            view = new GridView(filters, sortKeys);
            error = null;
            return true;
        }
        catch (Exception exception) when (exception is JsonException or ArgumentException)
        {
            view = new GridView(null, null);
            error = exception.Message;
            return false;
        }
    }

    private static QueryStatement ApplyPaging(QueryStatement query, int? page, int? pageSize)
    {

            return query;

        var size = pageSize is > 0 and <= 500 ? pageSize.Value : 20;
        var number = page is > 0 ? page.Value : 1;
        return query with { Take = size, Skip = (number - 1) * size };
    }


    public sealed record OQueryTextRequest(string? Text);

    public sealed record ConfirmationRequiredResponse(string Code, IReadOnlyList<string> Reasons, string Message);
}
