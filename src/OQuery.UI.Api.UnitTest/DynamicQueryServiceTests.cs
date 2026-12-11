using System.Data;
using OQuery.Operations.Modify;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Services;
using Microsoft.Data.Sqlite;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging.Abstractions;
using NUnit.Framework;
using OQuery.QueryDefinitions.Parsers;

namespace OQuery.UI.Api.UnitTest;

[TestFixture]
internal sealed class DynamicQueryServiceTests
{
    private const string UpdateOneRowText = "Clients: Id, Name\n  Where Id = <1>\nUpdate\n  Name = <Alicia>";
    private const string UpdateManyRowsText = "Clients: Id, Name\nUpdate\n  Name = <Same>";
    private const string QueryOneRowText = "Clients: Id, Name\n  Where Id = <1>";
    private const string DeleteOneRowText = "Clients:\n  Where Id = <1>\nDelete";
    private const string DeleteOneRowConfirmedText = "Clients:\n  Where Id = <1>\nDelete Confirm";

    private string _databasePath = null!;
    private string _connectionString = null!;

    [SetUp]
    public void SetUp()
    {
        _databasePath = Path.Combine(Path.GetTempPath(), $"oquery-text-{Guid.NewGuid():N}.db");
        _connectionString = $"Data Source={_databasePath}";
        using var connection = new SqliteConnection(_connectionString);
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT NOT NULL);
            INSERT INTO Users (Id, Name) VALUES (1, 'Alice'), (2, 'Bob'), (3, 'Charlie');
            """;
        command.ExecuteNonQuery();
    }

    [TearDown]
    public void TearDown()
    {
        SqliteConnection.ClearAllPools();
        if (File.Exists(_databasePath))
            File.Delete(_databasePath);
    }

    [TestCase(null)]
    [TestCase("Clients")]
    public async Task UpdateTextIsReturnedParsedAndNotExecutedByRun(string? contextName)
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.RunTextAsync(UpdateOneRowText, contextName, "PROJECT", "TEST_DOMAIN");

        Assert.Multiple(() =>
        {
            Assert.That(result.Kind, Is.EqualTo("update"));
            Assert.That(result.Update, Is.Not.Null);
            Assert.That(result.Statement, Is.Null);
            Assert.That(result.Data, Is.Null);
        });
        Assert.That(ReadNames(), Is.EqualTo(new[] { "Alice", "Bob", "Charlie" }));
    }

    [TestCase(null)]
    [TestCase("Clients")]
    public async Task QueryTextReturnsStatementAndDataAndLeavesRowsUnchanged(string? contextName)
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.RunTextAsync(QueryOneRowText, contextName, "PROJECT", "TEST_DOMAIN");

        Assert.Multiple(() =>
        {
            Assert.That(result.Kind, Is.EqualTo("query"));
            Assert.That(result.Statement, Is.Not.Null);
            Assert.That(result.Update, Is.Null);
            Assert.That(result.Data!.Rows, Has.Length.EqualTo(1));
        });
        Assert.That(ReadNames(), Is.EqualTo(new[] { "Alice", "Bob", "Charlie" }));
    }

    [TestCase(false)]
    [TestCase(true)]
    public async Task DeleteTextReturnsTheSelectedKeysAndChangesNothing(bool confirm)
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));
        var text = confirm ? DeleteOneRowConfirmedText : DeleteOneRowText;

        var result = await service.RunTextAsync(text, null, "PROJECT", "TEST_DOMAIN");

        Assert.Multiple(() =>
        {
            Assert.That(result.Kind, Is.EqualTo("delete"));
            Assert.That(result.Data!.Rows, Has.Length.EqualTo(1));
            Assert.That(result.Delete!.Entity, Is.EqualTo("Clients"));
            Assert.That(result.Delete.Confirm, Is.EqualTo(confirm));
            Assert.That(result.Delete.KeyRows.Select(row => row["Id"]), Is.EqualTo(new[] { "1" }));
        });
        Assert.That(ReadNames(), Is.EqualTo(new[] { "Alice", "Bob", "Charlie" }));
    }

    [Test]
    public async Task InsertTextRunsAndReturnsGeneratedKeys()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.RunTextAsync("Clients: Name\n  Insert\n    'Dana'\n    'Erin'", null, "PROJECT", "TEST_DOMAIN");

        Assert.Multiple(() =>
        {
            Assert.That(result.Kind, Is.EqualTo("insert"));
            Assert.That(result.Insert!.Ids, Has.Count.EqualTo(2));
        });
        Assert.That(ReadNames(), Is.EqualTo(new[] { "Alice", "Bob", "Charlie", "Dana", "Erin" }));
    }

    [Test]
    public async Task RunAppliesPagingToTheStatementAndData()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.RunTextAsync("Clients: Id, Name", null, "PROJECT", "TEST_DOMAIN", page: 2, pageSize: 1);

        Assert.Multiple(() =>
        {
            Assert.That(result.Statement!.Take, Is.EqualTo(1));
            Assert.That(result.Statement.Skip, Is.EqualTo(1));
            Assert.That(result.Data!.Page, Is.EqualTo(2));
            Assert.That(result.Data.Rows, Has.Length.EqualTo(1));
        });
    }

    [TestCase("Clients: Id, Name\n  Take 5\n  Select Id, Name\n  Where Id > <1>")]
    [TestCase("Clients: Id, Name\n  Select Id, Name\n  Where Id > <1>")]
    public async Task SelectStagesRunThroughTheUiAndReturnTheirRows(string text)
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.RunTextAsync(text, null, "PROJECT", "TEST_DOMAIN");

        Assert.Multiple(() =>
        {
            Assert.That(result.Kind, Is.EqualTo("query"));
            Assert.That(result.Data!.Rows, Has.Length.EqualTo(2));
        });
    }

    [Test]
    public async Task UpdateWithoutConfirmationChangesNothing()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));
        var update = (await service.RunTextAsync(UpdateManyRowsText, null, "PROJECT", "TEST_DOMAIN")).Update!;

        Assert.Throws<UpdateConfirmationRequiredException>(() =>
            service.ExecuteUpdate(update, "PROJECT", "TEST_DOMAIN", confirmMultipleRows: false));

        Assert.That(ReadNames(), Is.EqualTo(new[] { "Alice", "Bob", "Charlie" }));
    }

    [Test]
    public async Task UpdateWithConfirmationChangesEveryRow()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));
        var update = (await service.RunTextAsync(UpdateManyRowsText, null, "PROJECT", "TEST_DOMAIN")).Update!;

        var affected = service.ExecuteUpdate(update, "PROJECT", "TEST_DOMAIN", confirmMultipleRows: true);

        Assert.That(affected, Is.EqualTo(3));
        Assert.That(ReadNames(), Is.EqualTo(new[] { "Same", "Same", "Same" }));
    }

    [TestCase("Clients: Id, Name\n  Where Any(Policies)", "EXISTS (")]
    [TestCase("Clients: Id, Name\n  Where NotAny(Policies, Status = <Active>)", "NOT EXISTS (")]
    public void ExistsConditionsReachTheEngineAndRenderSql(string text, string expectedSql)
    {
        var service = CreateService();
        var query = QueryDefinitionOQueryParser.Parse(text);

        var sql = service.GetSqlQueryString(query, "PROJECT", "TEST_DOMAIN");

        Assert.That(sql, Does.Contain(expectedSql));
    }

    [Test]
    public void DistinctProjectionSurvivesWhereFilterPreparation()
    {
        var service = CreateService();
        var query = QueryDefinitionOQueryParser.Parse("Clients: distinct Id, Name\n  Where Name = <Alice>");

        var sql = service.GetSqlQueryString(query, "PROJECT", "TEST_DOMAIN");

        Assert.That(sql, Does.Contain("SELECT DISTINCT"));
    }

    [Test]
    public void BuiltinCollectionPredicatesKeepTheirPolarityAfterDtoRoundTrip()
    {
        var notAny = new FunctionProvider(new SqliteDialect()).GetFunction("NotAny");

        var restored = FunctionDefinitionDto.FromFunctionDefinition(notAny).ToFunctionDefinition();

        Assert.That(restored.NegatesCollection, Is.True);
    }

    [Test]
    public void AnyResultTypeSurvivesDtoRoundTrip()
    {
        var ifNull = new FunctionProvider(new SqliteDialect()).GetFunction("IfNull");

        var restored = FunctionDefinitionDto.FromFunctionDefinition(ifNull).ToFunctionDefinition();

        Assert.That(restored.ResultType, Is.EqualTo(DataType.Any));
    }

    [Test]
    public async Task SqlRunReadsRawRowsWithNullCellsFromTheDataReader()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.ExecuteSqlAsync("SELECT Id, NULL AS Note, Name FROM Users ORDER BY Id");

        Assert.Multiple(() =>
        {
            Assert.That(result.Columns, Is.EqualTo(new[] { "Id", "Note", "Name" }));
            Assert.That(result.Rows[0], Is.EqualTo(new string?[] { "1", null, "Alice" }));
            Assert.That(result.Rows.Length, Is.EqualTo(3));
            Assert.That(result.Truncated, Is.False);
            Assert.That(result.RowLimit, Is.EqualTo(100));
        });
    }

    [Test]
    [Category("AdventureWorks2022")]
    public async Task SqlRunReturnsSqlServerUserDefinedValuesAsText()
    {
        var connectionString = AdventureWorksTestSupport.ConnectionString;
        if (string.IsNullOrWhiteSpace(connectionString))
            Assert.Ignore($"Set {AdventureWorksTestSupport.ConnectionStringVariable} to run SQL Server tests.");

        var service = CreateService(new SqlServerDbConnectionService(connectionString));
        var result = await service.ExecuteSqlAsync("""
            SELECT hierarchyid::Parse('/1/2/') AS OrganizationNode,
                   CAST(NULL AS hierarchyid) AS MissingNode,
                   geometry::STGeomFromText('POINT (1 2)', 0) AS Location,
                   geography::STGeomFromText('POINT (1 2)', 4326) AS Coordinates
            """);

        Assert.Multiple(() =>
        {
            Assert.That(result.Columns, Is.EqualTo(new[] { "OrganizationNode", "MissingNode", "Location", "Coordinates" }));
            Assert.That(result.Rows, Has.Length.EqualTo(1));
            Assert.That(result.Rows[0], Is.EqualTo(new string?[] { "/1/2/", null, "POINT (1 2)", "POINT (1 2)" }));
        });
    }

    [Test]
    [Category("AdventureWorks2022")]
    public async Task SqlRunReadsAdventureWorksOrganizationNodes()
    {
        var connectionString = AdventureWorksTestSupport.ConnectionString;
        if (string.IsNullOrWhiteSpace(connectionString))
            Assert.Ignore($"Set {AdventureWorksTestSupport.ConnectionStringVariable} to run AdventureWorks tests.");

        var service = CreateService(new SqlServerDbConnectionService(connectionString));
        var result = await service.ExecuteSqlAsync("SELECT OrganizationNode FROM HumanResources.Employee;");

        Assert.Multiple(() =>
        {
            Assert.That(result.Columns, Is.EqualTo(new[] { "OrganizationNode" }));
            Assert.That(result.Rows, Is.Not.Empty);
            Assert.That(result.Rows.Any(row => row[0]?.StartsWith('/') == true), Is.True);
        });
    }

    [Test]
    [Category("AdventureWorks2022")]
    public async Task OQueryReadsUserDefinedFieldsAsTextWithoutCastingSql()
    {
        var connectionString = AdventureWorksTestSupport.ConnectionString;
        if (string.IsNullOrWhiteSpace(connectionString))
            Assert.Ignore($"Set {AdventureWorksTestSupport.ConnectionStringVariable} to run AdventureWorks tests.");

        using var connection = new SqlConnection(connectionString);
        using var engine = new OQueryEngine(connection,
        [
            new Entity("Employee", [new Field("BusinessEntityID"), new Field("OrganizationNode") { IsUserDefinedType = true }],
                DbSchema: "HumanResources", DbTable: "Employee"),
        ], new SqlServerDialect());
        var query = engine.Query("Employee").Select("OrganizationNode").OrderBy("BusinessEntityID").TakeQuery(1000);
        var sql = query.ToSql().CommandText;
        var synchronous = query.ToList();
        var asynchronous = await query.ToListAsync();
        var result = query.ToResult();
        var asyncResult = await query.ToResultAsync();

        Assert.Multiple(() =>
        {
            Assert.That(sql, Does.Not.Contain("CAST(").IgnoreCase);
            Assert.That(synchronous, Is.Not.Empty);
            Assert.That(synchronous.Select(row => row["OrganizationNode"]), Has.Some.InstanceOf<string>());
            Assert.That(synchronous.Select(row => row["OrganizationNode"]), Has.Some.Null);
            Assert.That(asynchronous.Select(row => row["OrganizationNode"]), Is.EqualTo(synchronous.Select(row => row["OrganizationNode"])));
            Assert.That(result.Fields[0].Type, Is.EqualTo(typeof(string)));
            Assert.That(result.Data.Select(row => row[0]), Is.EqualTo(synchronous.Select(row => row["OrganizationNode"])));
            Assert.That(asyncResult.Fields[0].Type, Is.EqualTo(typeof(string)));
            Assert.That(asyncResult.Data.Select(row => row[0]), Is.EqualTo(result.Data.Select(row => row[0])));
        });
    }

    [TestCase(100, false)]
    [TestCase(101, true)]
    public async Task SqlRunReturnsAtMostTheFirstHundredRowsAndFlagsMoreRows(int rowCount, bool expectTruncated)
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));
        var sql = $"WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rowCount}) SELECT i FROM n";

        var result = await service.ExecuteSqlAsync(sql);

        Assert.Multiple(() =>
        {
            Assert.That(result.Rows.Length, Is.EqualTo(Math.Min(rowCount, 100)));
            Assert.That(result.Truncated, Is.EqualTo(expectTruncated));
        });
    }

    [Test]
    public async Task SqlRunOfANonQueryStatementReturnsNoColumnsAndTheAffectedCount()
    {
        var service = CreateService(new SqliteDbConnectionService(_connectionString));

        var result = await service.ExecuteSqlAsync("UPDATE Users SET Name = 'Same'");

        Assert.Multiple(() =>
        {
            Assert.That(result.Columns, Is.Empty);
            Assert.That(result.Rows, Is.Empty);
            Assert.That(result.RecordsAffected, Is.EqualTo(3));
        });
    }

    private string[] ReadNames()
    {
        using var connection = new SqliteConnection(_connectionString);
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Name FROM Users ORDER BY Id";
        using var reader = command.ExecuteReader();
        var names = new List<string>();
        while (reader.Read())
            names.Add(reader.GetString(0));
        return names.ToArray();
    }

    private static DynamicQueryService CreateService(IDbConnectionService? connections = null)
        => new(
            connections ?? new FakeDbConnectionService(),
            new FakeProjectService(),
            new FakeFunctionDefinitionService(),
            new FakeDatabaseService(),
            NullLogger<DynamicQueryService>.Instance);

    private static DomainDto CreateTestDomain()
        => new()
        {
            Id = "TEST_DOMAIN",
            Name = "Test",
            Entities =
            [
                new EntityDto(
                    "Clients",
                    [new Field("Id", "Id", DataType.Number), new Field("Name", "Name", DataType.String)],
                    "Users")
                {
                    DbSchema = "main",
                    DbTable = "Users",
                },
                new EntityDto(
                    "Policies",
                    [
                        new Field("Id", "Id", DataType.Number),
                        new Field("UserId", "UserId", DataType.Number),
                        new Field("Status", "Status", DataType.String),
                    ],
                    "Policies")
                {
                    DbSchema = "in",
                    DbTable = "Policies",
                },
            ],
            Relations =
            [
                new RelationDto
                {
                    SourceEntity = "Policies",
                    SourceRelationName = "Client",
                    SourceFields = ["UserId"],
                    TargetEntity = "Clients",
                    TargetRelationName = "Policies",
                    TargetFields = ["Id"],
                },
            ],
        };

    private sealed class FakeDbConnectionService : IDbConnectionService
    {
        public IDbConnection CreateConnection() => new SqlConnection("Server=localhost;Database=TEST;Connect Timeout=1");
        public string? GetCurrentProvider() => "SqlServer";
        public DatabaseConnectionOptionsDto GetConnectionOptions() => throw new NotSupportedException();
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() => throw new NotSupportedException();
    }

    private sealed class SqliteDbConnectionService(string connectionString) : IDbConnectionService
    {
        public IDbConnection CreateConnection() => new SqliteConnection(connectionString);
        public string? GetCurrentProvider() => "Sqlite";
        public DatabaseConnectionOptionsDto GetConnectionOptions() => throw new NotSupportedException();
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() => throw new NotSupportedException();
    }

    private sealed class SqlServerDbConnectionService(string connectionString) : IDbConnectionService
    {
        public IDbConnection CreateConnection() => new SqlConnection(connectionString);
        public string? GetCurrentProvider() => "SqlServer";
        public DatabaseConnectionOptionsDto GetConnectionOptions() => throw new NotSupportedException();
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() => throw new NotSupportedException();
    }

    private sealed class FakeProjectService : IProjectService
    {
        private readonly DomainDto _domain = CreateTestDomain();

        public IReadOnlyList<OQuery.Entity> ResolveMetadata(string projectId, string domainId)
            => ProjectMetadataResolver.Resolve(_domain);

        public IReadOnlyList<ProjectFileDto> GetAll() => throw new NotSupportedException();
        public ProjectDto GetById(string projectId) => throw new NotSupportedException();
        public ProjectDto Create(ProjectFileDto project) => throw new NotSupportedException();
        public ProjectDto CreateFromDatabase(ProjectFromDatabaseRequestDto request) => throw new NotSupportedException();
        public ProjectDto Import(ProjectImportDto request) => throw new NotSupportedException();
        public ProjectDto Copy(string projectId, ProjectCopyRequestDto request) => throw new NotSupportedException();
        public ProjectDto Update(string projectId, ProjectFileDto project) => throw new NotSupportedException();
        public void Delete(string projectId) => throw new NotSupportedException();
        public IReadOnlyList<DomainNameDto> GetDomainNames(string projectId) => throw new NotSupportedException();
        public DomainDto GetDomain(string projectId, string domainId) => throw new NotSupportedException();
        public DomainDto GetDomain(string projectId, string mode, string domainId) => throw new NotSupportedException();
        public DomainDto CreateDomain(string projectId, DomainDto domain) => throw new NotSupportedException();
        public DomainDto UpdateDomain(string projectId, string domainId, DomainDto domain) => throw new NotSupportedException();
        public DomainDto UpdateDomain(string projectId, string mode, string domainId, DomainDto domain) => throw new NotSupportedException();
        public void DeleteDomain(string projectId, string domainId) => throw new NotSupportedException();
        public void DeleteDomain(string projectId, string mode, string domainId) => throw new NotSupportedException();
    }

    private sealed class FakeFunctionDefinitionService : IFunctionDefinitionService
    {
        public IReadOnlyList<FunctionDefinitionDto> GetAll() => [];
        public FunctionDefinitionDto Create(FunctionDefinitionDto dto) => throw new NotSupportedException();
        public FunctionDefinitionDto Update(string functionName, FunctionDefinitionDto dto) => throw new NotSupportedException();
        public void Delete(string functionName) => throw new NotSupportedException();
    }

    private sealed class FakeDatabaseService : IDatabaseService
    {
        public void Connect(string provider, string connectionString) => throw new NotSupportedException();
        public DatabaseSchema GetDatabaseSchema() => new([], [], []);
        public DatabaseTableData GetTableData(string tableName, string? schema = null, int? limit = null)
            => throw new NotSupportedException();
    }
}
