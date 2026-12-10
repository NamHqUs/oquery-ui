using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NUnit.Framework;
using OQuery;
using OQuery.UI.Abstracts.Application;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Repositories;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Hosting;
using OQuery.UI.Services;
using OQuery.UI.Storage.Files;
using OQuery.UI.Storage.Files.FileStorage;

namespace OQuery.UI.Api.UnitTest;

/// <summary>
/// Runs the playground query "&lt;Entity&gt;: Take 10" for every entity created from the AdventureWorks2022 database.
/// Requires a reachable AdventureWorks2022 instance; set OQUERY_ADVENTUREWORKS2022_CONNECTION, otherwise the fixture is ignored.
/// </summary>
[TestFixture]
[Category("AdventureWorks2022")]
internal sealed class AdventureWorksEntityQueryTests
{
    private const string ConnectionStringVariable = "OQUERY_ADVENTUREWORKS2022_CONNECTION";
    private const string Section = "section-1";

    private string _root = string.Empty;
    private ProjectService _projects = null!;
    private string _connectionString = string.Empty;
    private string _projectId = string.Empty;
    private string _domainId = string.Empty;

    [OneTimeSetUp]
    public void OneTimeSetUp()
    {
        _connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable) ?? string.Empty;
        if (string.IsNullOrWhiteSpace(_connectionString))
            Assert.Ignore($"Set {ConnectionStringVariable} to run the AdventureWorks2022 tests.");

        _root = Path.Combine(Path.GetTempPath(), "adventureworks-" + Guid.NewGuid().ToString("N"));
        var provider = new FileRepositoryProvider(new FilePathResolver(_root), []);
        var protector = new AesGcmConnectionStringProtector(Options.Create(new OQueryOptions
        {
            Security = new OQueryOptions.SecurityOptions { EncryptionKey = "test-secret" },
        }));
        _projects = new ProjectService(
            provider.Projects,
            new FixedSection(),
            new EmptyDatabase(),
            protector,
            new ProjectDatabaseSchemaLoader(Options.Create(new OQueryOptions())),
            provider.Queries,
            provider.Playgrounds);

        var project = _projects.CreateFromDatabase(
            new ProjectFromDatabaseRequestDto("AdventureWorks2022", "", "SqlServer", _connectionString));
        _projectId = project.Id;
        _domainId = project.Domains.Single(domain => domain.Mode == DomainDto.OQueryMode).Id;
    }

    [OneTimeTearDown]
    public void OneTimeTearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    [Test]
    public async Task EveryEntityRunsEntityColonTakeTen()
    {
        var service = new DynamicQueryService(
            new SqlServerConnectionService(_connectionString),
            _projects,
            new EmptyFunctionDefinitionService(),
            new EmptyDatabase(),
            NullLogger<DynamicQueryService>.Instance);
        var entities = _projects.ResolveMetadata(_projectId, _domainId).Select(entity => entity.Name).ToArray();
        var failures = new List<string>();

        foreach (var entity in entities)
        {
            try
            {
                var result = await service.RunTextAsync($"{entity}:\n  Take 10", null, _projectId, _domainId);
                if (result.Data is null || result.Data.Rows.Length > 10)
                    failures.Add($"{entity}: unexpected result shape");
            }
            catch (Exception ex)
            {
                failures.Add($"{entity}: {ex.GetType().Name}: {ex.Message}");
            }
        }

        Assert.That(entities, Is.Not.Empty);
        Assert.That(failures, Is.Empty,
            $"{failures.Count} of {entities.Length} entities failed:\n{string.Join("\n", failures)}");
    }

    private sealed class SqlServerConnectionService(string connectionString) : IDbConnectionService
    {
        public IDbConnection CreateConnection() => new SqlConnection(connectionString);
        public string? GetCurrentProvider() => "SqlServer";
        public DatabaseConnectionOptionsDto GetConnectionOptions() => throw new NotSupportedException();
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() => throw new NotSupportedException();
    }

    private sealed class EmptyFunctionDefinitionService : IFunctionDefinitionService
    {
        public IReadOnlyList<FunctionDefinitionDto> GetAll() => [];
        public FunctionDefinitionDto Create(FunctionDefinitionDto dto) => throw new NotSupportedException();
        public FunctionDefinitionDto Update(string functionName, FunctionDefinitionDto dto) => throw new NotSupportedException();
        public void Delete(string functionName) => throw new NotSupportedException();
    }

    private sealed class FixedSection : IUserSectionManager
    {
        public string GetSectionId() => Section;
    }

    private sealed class EmptyDatabase : IDatabaseService
    {
        public void Connect(string provider, string connectionString) { }
        public DatabaseSchema GetDatabaseSchema() => new([], [], []);
        public DatabaseTableData GetTableData(string tableName, string? schema = null, int? limit = null) => throw new NotSupportedException();
    }
}
