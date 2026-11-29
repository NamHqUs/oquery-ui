using OQuery.Operations.Modify;
using OQuery.UI.Abstracts.Services;
using System.Text;

namespace OQuery.UI.Application.Controllers;

[ApiController]
[Route("dynamic-query/query")]
public sealed class DynamicQueryController(
    IDynamicQueryService dynamicQueryService) : ControllerBase
{
    [HttpPost("to-string")]
    public IActionResult GetSqlQueryString(
        [FromBody] QueryDefinition query,
        [FromQuery] string projectId,
        [FromQuery] string domainId)
        => Content(dynamicQueryService.GetSqlQueryString(query, projectId, domainId), "text/plain");

    [HttpPost("to-oquery")]
    public IActionResult GetQueryRequestString([FromBody] QueryDefinition query)
        => Content(dynamicQueryService.GetQueryRequestString(query), "text/plain");

    [HttpPost("from-oquery")]
    public IActionResult ParseQueryRequest([FromBody] OQueryTextRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Text))
            return BadRequest("Request text is required.");

        return Ok(dynamicQueryService.ParseQueryRequestString(request.Text));
    }

    [HttpPost]
    public async Task<IActionResult> ExecuteQuery(
        [FromBody] QueryDefinition query,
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
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        var query = dynamicQueryService.ParseQueryRequestString(text);
        return Content(dynamicQueryService.GetSqlQueryString(query, projectId, domainId), "text/plain");
    }

    [HttpPost("to-string-from-text/{contextName}")]
    public async Task<IActionResult> GetContextSqlQueryStringFromText(
        [FromRoute] string contextName,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        return Content(dynamicQueryService.GetContextSqlQueryString(text, contextName, projectId, domainId), "text/plain");
    }

    [HttpPost("from-text")]
    public async Task<IActionResult> ExecuteQueryFromText(
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        var query = ApplyPaging(dynamicQueryService.ParseQueryRequestString(text), page, pageSize);
        return Ok(await dynamicQueryService.ExecuteQueryAsync(query, projectId, domainId, cancellationToken));
    }

    [HttpPost("from-text/{contextName}")]
    public async Task<IActionResult> ExecuteContextFromText(
        [FromRoute] string contextName,
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        return Ok(await dynamicQueryService.ExecuteContextQueryAsync(text, contextName, projectId, domainId, cancellationToken, page, pageSize));
    }

    // Returns 409 with code "multiple_rows" when the update would change more than one row and
    // confirmMultipleRows is false; the client asks the user and retries with confirmMultipleRows=true.
    [HttpPost("update-from-text")]
    public async Task<IActionResult> ExecuteUpdateFromText(
        [FromQuery] string projectId,
        [FromQuery] string domainId,
        [FromQuery] bool confirmMultipleRows,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        var text = await reader.ReadToEndAsync(cancellationToken);
        try
        {
            return Ok(await dynamicQueryService.ExecuteUpdateFromTextAsync(text, projectId, domainId, confirmMultipleRows, cancellationToken));
        }
        catch (MultiRowUpdateConfirmationRequiredException exception)
        {
            return Conflict(new MultipleRowsConfirmationResponse("multiple_rows", exception.RowCount, exception.Message));
        }
    }

    private static QueryDefinition ApplyPaging(QueryDefinition query, int? page, int? pageSize)
    {
        if (page is null && pageSize is null)
            return query;

        var size = pageSize is > 0 and <= 500 ? pageSize.Value : 20;
        var number = page is > 0 ? page.Value : 1;
        return query with { Take = size, Skip = (number - 1) * size };
    }


    public sealed record OQueryTextRequest(string? Text);

    public sealed record MultipleRowsConfirmationResponse(string Code, long RowCount, string Message);
}
