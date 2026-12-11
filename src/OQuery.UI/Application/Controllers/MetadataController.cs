using Microsoft.Extensions.Options;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Application;
using OQuery.UI.Hosting;

namespace OQuery.UI.Application.Controllers;

[ApiController]
[Route("metadata/projects")]
public sealed class MetadataController(
    IProjectService projectService,
    IOptions<OQueryOptions> options,
    ILogger<MetadataController> logger) : ControllerBase
{
    [HttpGet]
    public ActionResult<IReadOnlyList<ProjectFileDto>> GetProjects()
        => Ok(projectService.GetAll());

    [HttpPost]
    public ActionResult<ProjectDto> CreateProject([FromBody] ProjectFileDto project)
    {
        var created = projectService.Create(project);
        return Created($"/metadata/projects/{Uri.EscapeDataString(created.Id)}", created);
    }

    /// <summary>Creates a project from a typed connection string, or from a configured profile whose secret is read on the server.</summary>
    [HttpPost("from-database")]
    public ActionResult<ProjectDto> CreateProjectFromDatabase([FromBody] ProjectFromDatabaseRequestDto request)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(request.ConnectionProfile))
            {
                var profile = ConnectionProfiles.FromDataSets(options.Value.Seeds.DataSets ?? [])
                    .FirstOrDefault(item => string.Equals(item.Name, request.ConnectionProfile.Trim(), StringComparison.OrdinalIgnoreCase))
                    ?? throw new InvalidOperationException($"Connection profile '{request.ConnectionProfile}' is not configured.");
                request = request with { Provider = profile.Dbms, ConnectionString = profile.ConnectionString };
            }

            var created = projectService.CreateFromDatabase(request);
            return Created($"/metadata/projects/{Uri.EscapeDataString(created.Id)}", created);
        }
        catch (Exception exception)
        {
            logger.LogWarning("Create project from database failed ({ExceptionType}).", exception.GetType().Name);
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Create project failed",
                detail: exception.Message);
        }
    }

    [HttpPost("{projectId}/copy")]
    public ActionResult<ProjectDto> CopyProject(string projectId, [FromBody] ProjectCopyRequestDto request)
    {
        try
        {
            var copied = projectService.Copy(projectId, request);
            return Created($"/metadata/projects/{Uri.EscapeDataString(copied.Id)}", copied);
        }
        catch (KeyNotFoundException)
        {
            return NotFound();
        }
        catch (Exception exception)
        {
            logger.LogWarning("Copy project failed ({ExceptionType}).", exception.GetType().Name);
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Copy project failed",
                detail: exception.Message);
        }
    }

    [HttpPost("import")]
    public ActionResult<ProjectDto> ImportProject([FromBody] ProjectImportDto request)
    {
        try
        {
            var imported = projectService.Import(request);
            return Created($"/metadata/projects/{Uri.EscapeDataString(imported.Id)}", imported);
        }
        catch (Exception exception)
        {
            logger.LogWarning("Import project failed ({ExceptionType}).", exception.GetType().Name);
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Import project failed",
                detail: exception.Message);
        }
    }

    [HttpGet("{projectId}")]
    public ActionResult<ProjectDto> GetProject(string projectId)
        => Ok(projectService.GetById(projectId));

    [HttpPut("{projectId}")]
    public ActionResult<ProjectDto> UpdateProject(string projectId, [FromBody] ProjectFileDto project)
        => Ok(projectService.Update(projectId, project));

    [HttpDelete("{projectId}")]
    public IActionResult DeleteProject(string projectId)
    {
        projectService.Delete(projectId);
        return NoContent();
    }

    [HttpGet("{projectId}/domains/names")]
    public ActionResult<IReadOnlyList<DomainNameDto>> GetDomainNames(string projectId)
        => Ok(projectService.GetDomainNames(projectId));

    [HttpGet("{projectId}/domains/{domainId}")]
    public ActionResult<DomainDto> GetDomain(string projectId, string domainId, [FromQuery] string? mode)
        => Ok(projectService.GetDomain(projectId, mode ?? DomainDto.OQueryMode, domainId));

    [HttpPost("{projectId}/domains")]
    public ActionResult<DomainDto> CreateDomain(string projectId, [FromBody] DomainDto domain)
    {
        var created = projectService.CreateDomain(projectId, domain);
        return Created($"/metadata/projects/{Uri.EscapeDataString(projectId)}/domains/{Uri.EscapeDataString(created.Id)}", created);
    }

    // The mode query selects which of the two domains sharing this ID is meant; a missing mode means oQuery.
    [HttpPut("{projectId}/domains/{domainId}")]
    public ActionResult<DomainDto> UpdateDomain(string projectId, string domainId, [FromQuery] string? mode, [FromBody] DomainDto domain)
        => Ok(projectService.UpdateDomain(projectId, mode ?? domain.Mode, domainId, domain));

    [HttpDelete("{projectId}/domains/{domainId}")]
    public IActionResult DeleteDomain(string projectId, string domainId, [FromQuery] string? mode)
    {
        projectService.DeleteDomain(projectId, mode ?? DomainDto.OQueryMode, domainId);
        return NoContent();
    }
}
