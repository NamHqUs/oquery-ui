using OQuery.UI.Abstracts.Services;

namespace OQuery.UI.Application.Controllers;

[ApiController]
[Route("result-grid")]
public sealed class ResultGridController(IResultGridService resultGridService) : ControllerBase
{
    [HttpPatch("cells")]
    public async Task<ActionResult<ResultGridUpdateResponse>> Update(
        [FromBody] ResultGridUpdateRequest request, CancellationToken cancellationToken)
        => Ok(await resultGridService.UpdateAsync(request, cancellationToken));

    [HttpPost("delete/preview")]
    public ActionResult<DeleteResultPreview> PreviewDelete([FromBody] DeleteStament request) {
        var result = resultGridService.PreviewDelete(request);      
        return Ok(result);
    }

    [HttpDelete("rows")]
    public async Task<ActionResult<DeleteResultResponse>> Delete(
        [FromBody] DeleteStament request, CancellationToken cancellationToken)
        => Ok(await resultGridService.DeleteAsync(request, cancellationToken));
}
