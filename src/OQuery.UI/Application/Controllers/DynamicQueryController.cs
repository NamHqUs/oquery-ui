using OQuery.Operations.Modify;
using System.Data.Common;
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
        => Ok(await dynamicQueryService.ExecuteQueryAsync(QueryPaging.Apply(query, page, pageSize), projectId, domainId, cancellationToken));

    [HttpPost("csv")]
    public async Task<IActionResult> ExportCsv(
        [FromBody] QueryStatement query,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        CancellationToken cancellationToken)
    {
        var result = await dynamicQueryService.ExecuteQueryAsync(query.WithFinalPaging(null, null), projectId, domainId, cancellationToken);
        static string Cell(string? value) => $"\"{(value ?? string.Empty).Replace("\"", "\"\"")}\"";
        var lines = new List<string> { string.Join(",", result.Columns.Select(Cell)) };
        lines.AddRange(result.Rows.Select(row => string.Join(",", row.Select(Cell))));
        return File(Encoding.UTF8.GetBytes(string.Join("\r\n", lines) + "\r\n"), "text/csv", $"{result.Name}.csv");
    }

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

    // Runs one raw SQL statement from the request body. The result is raw rows (top 100), not an OQuery result.
    // A statement the database rejects is returned as 400 with the database message.
    [HttpPost("sql/run")]
    public async Task<IActionResult> RunSql(CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var sql = await reader.ReadToEndAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(sql))
            return BadRequest("SQL text is required.");

        try
        {
            return Ok(await dynamicQueryService.ExecuteSqlAsync(sql, cancellationToken));
        }
        catch (DbException exception)
        {
            return BadRequest(exception.Message);
        }
    }

    // Parses the OQuery text (whole text, or one context when context is set). A query returns its statement and data
    // for the grid to bind. Update text returns the parsed UpdateStatement, which the client posts to /update.
    [HttpPost("run")]
    public async Task<IActionResult> RunText(
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] string? context,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        return Ok(await dynamicQueryService.RunTextAsync(
            text,
            string.IsNullOrWhiteSpace(context) ? null : context,
            projectId,
            domainId,
            page,
            pageSize,
            cancellationToken));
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

    public sealed record OQueryTextRequest(string? Text);

    public sealed record ConfirmationRequiredResponse(string Code, IReadOnlyList<string> Reasons, string Message);
}
