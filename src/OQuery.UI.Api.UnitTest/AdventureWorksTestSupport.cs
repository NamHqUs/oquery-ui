using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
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
/// Shared setup for the AdventureWorks2022 tests: a project created from the live database, and a dynamic query service over it.
/// </summary>
internal static class AdventureWorksTestSupport
{
    public const string ConnectionStringVariable = "OQUERY_ADVENTUREWORKS2022_CONNECTION";
    private const string Section = "section-1";

    public static string ConnectionString => Environment.GetEnvironmentVariable(ConnectionStringVariable) ?? string.Empty;

    public static ProjectService CreateProjectService(string root)
    {
        var provider = new FileRepositoryProvider(new FilePathResolver(root), []);
        var protector = new AesGcmConnectionStringProtector(Options.Create(new OQueryOptions
        {
            Security = new OQueryOptions.SecurityOptions { EncryptionKey = "test-secret" },
        }));
        return new ProjectService(
            provider.Projects,
            new FixedSection(),
            new EmptyDatabase(),
            protector,
            new ProjectDatabaseSchemaLoader(Options.Create(new OQueryOptions())),
            provider.Queries,
            provider.Playgrounds);
    }

    public static DynamicQueryService CreateQueryService(string connectionString, ProjectService projects) => new(
        new SqlServerConnectionService(connectionString),
        projects,
        new EmptyFunctionDefinitionService(),
        new EmptyDatabase(),
        NullLogger<DynamicQueryService>.Instance);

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
