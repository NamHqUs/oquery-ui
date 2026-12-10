using OQuery.UI.Abstracts.Services;
using OQuery.UI.Abstracts.Dto;
using System.Data.Common;

namespace OQuery.UI.Application.Controllers;

[ApiController]
[Route("db")]
public sealed class DatabaseController(
    IDatabaseService databaseService,
    IDbConnectionService connectionService,
    IProjectDatabaseSchemaLoader projectDatabaseSchemaLoader,
    IConfiguration configuration,
    ILogger<DatabaseController> logger) : ControllerBase
{
    [HttpGet("connections")]
    public ActionResult<DatabaseConnectionOptionsDto> GetConnections()
        => Ok(connectionService.GetConnectionOptions());

    /// <summary>Lists the configured ConnectionStrings entries with their matched provider and database name. Connection strings are never returned.</summary>
    [HttpGet("connection-profiles")]
    public ActionResult<IReadOnlyList<ConnectionProfileDto>> GetConnectionProfiles()
    {
        var providers = connectionService.GetConnectionOptions().Providers;
        return Ok(ConnectionProfiles.Names(configuration)
            .Select(name =>
            {
                var connectionString = ConnectionProfiles.ConnectionString(configuration, name) ?? string.Empty;
                var provider = providers.FirstOrDefault(item => string.Equals(item, name, StringComparison.OrdinalIgnoreCase));
                return new ConnectionProfileDto(name, provider, ConnectionProfiles.DatabaseName(connectionString));
            })
            .ToArray());
    }

    [HttpGet("connections/provider")]
    public ActionResult<string?> GetDbProvider()
        => new JsonResult(connectionService.GetCurrentProvider());

    /// <summary>Opens the connection without saving it. Failures return the database error message.</summary>
    [HttpPost("connection/test")]
    public ActionResult<DatabaseConnectionResponseDto> TestDbConnection([FromBody] DatabaseConnectionRequestDto request)
    {
        try
        {
            projectDatabaseSchemaLoader.TestConnection(request.Provider, request.ConnectionString);
            return Ok(new DatabaseConnectionResponseDto(request.Provider));
        }
        catch (Exception exception)
        {
            logger.LogWarning("Test connection failed ({ExceptionType}).", exception.GetType().Name);
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Database connection failed",
                detail: exception.Message);
        }
    }

    [HttpPut("connection")]
    public ActionResult<DatabaseConnectionResponseDto> UpdateDbConnection(
        [FromBody] DatabaseConnectionRequestDto request)
    {
        try
        {
            connectionService.UpdateDbConnection(request.Provider, request.ConnectionString);
            return Ok(new DatabaseConnectionResponseDto(request.Provider));
        }
        catch (ArgumentException exception)
        {
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Invalid database connection",
                detail: exception.Message);
        }
        catch (DbException exception)
        {
            logger.LogWarning(
                "Database connection attempt failed ({ExceptionType}).",
                exception.GetType().Name);
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Database connection failed",
                detail: "The server could not establish the connection. Check the provider, endpoint, credentials, and network access.");
        }
    }

    [HttpPost("disconnect")]
    public IActionResult Disconnect()
    {
        connectionService.Disconnect();
        return NoContent();
    }

    [HttpGet("schema")]
    public ActionResult<DatabaseSchema> GetSchema() => Ok(databaseService.GetDatabaseSchema());

    [HttpGet("data/{tableName}")]
    public ActionResult<DatabaseTableData> GetTableData(
        string tableName,
        [FromQuery] string? schema = null,
        [FromQuery] int? limit = null)
        => Ok(databaseService.GetTableData(tableName, schema, limit));
}
