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
    public ActionResult<ResultGridDeletePreview> PreviewDelete([FromBody] ResultGridDeleteRequest request)
        => Ok(resultGridService.PreviewDelete(request));

    [HttpDelete("rows")]
    public async Task<ActionResult<ResultGridDeleteResponse>> Delete(
        [FromBody] ResultGridDeleteRequest request, CancellationToken cancellationToken)
        => Ok(await resultGridService.DeleteAsync(request, cancellationToken));
}
