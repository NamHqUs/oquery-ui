using System.Data;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using OQuery.QueryDefinitions.Parsers;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Services;
using Microsoft.Extensions.Logging.Abstractions;
using NUnit.Framework;

namespace OQuery.UI.Api.UnitTest;

[TestFixture]
internal sealed class ResultGridServiceTests
{
    [Test]
    public void BatchRequestsPreserveAllUpdateAndDeleteRows()
    {
        var value = JsonDocument.Parse("1").RootElement;
        var update = new ResultGridUpdateRequest(
            "p", "d", "Users",
            [
                new(
                    new Dictionary<string, JsonElement?> { ["Id"] = value },
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"new\"").RootElement },
                    new Dictionary<string, JsonElement?> { ["Id"] = value, ["Name"] = JsonDocument.Parse("\"old\"").RootElement }),
                new(
                    new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("2").RootElement },
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"new2\"").RootElement },
                    new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("2").RootElement, ["Name"] = JsonDocument.Parse("\"old2\"").RootElement }),
            ]);
        var delete = new DeleteStament(
            "p", "d", "Users",
            [
                new Dictionary<string, JsonElement?> { ["Id"] = value },
                new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("2").RootElement },
            ]);

        Assert.That(update.Rows, Has.Count.EqualTo(2));
        Assert.That(delete.Rows, Has.Count.EqualTo(2));
    }

    [Test]
    public void GridRequestBodiesDeserializeFromClientJson()
    {
        const string updateJson = """
            {"projectId":"p","domainId":"d","entityName":"Users",
             "rows":[{"keyValues":{"Id":"5"},"values":{"Name":"Eve1"},"rowValues":{"Id":"5","Name":"Eve"}}]}
            """;
        const string deleteJson = """
            {"projectId":"p","domainId":"d","entityName":"Users","rows":[{"Id":"5"}]}
            """;

        var web = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var update = JsonSerializer.Deserialize<ResultGridUpdateRequest>(updateJson, web);
        var delete = JsonSerializer.Deserialize<DeleteStament>(deleteJson, web);

        Assert.That(update!.Rows, Has.Count.EqualTo(1));
        Assert.That(update.Rows[0].Values["Name"]?.GetString(), Is.EqualTo("Eve1"));
        Assert.That(delete!.Rows, Has.Count.EqualTo(1));
        Assert.That(delete.Rows[0]["Id"]?.GetString(), Is.EqualTo("5"));
    }

    [Test]
    public void PreviewDeleteTerminatesOnRelationCycleAndListsEachRecordOnce()
    {
        using var keeper = OpenCycleDatabase(out var connectionString);
        var service = CreateService(CreateDomain(cyclic: true), connectionString: connectionString);

        var preview = service.PreviewDelete(CycleRootRequest());

        Assert.That(preview.Entities.Select(entity => entity.EntityName), Is.EqualTo(new[] { "Users", "Child" }));
        Assert.That(NewKeys(preview, "Users"), Is.EqualTo(new[] { "1" }));
        Assert.That(NewKeys(preview, "Child"), Is.EquivalentTo(new[] { "1", "3" }));
        Assert.That(preview.Entities.Select(entity => entity.Count), Is.EqualTo(new[] { 1, 2 }));
        Assert.That(preview.TotalRows, Is.EqualTo(3));
    }

    [Test]
    public async Task DeleteRemovesExactlyTheRecordsOfTheCycleReadOnce()
    {
        using var keeper = OpenCycleDatabase(out var connectionString);
        var service = CreateService(CreateDomain(cyclic: true), connectionString: connectionString);

        var deleted = await service.DeleteAsync(CycleRootRequest(), CancellationToken.None);

        Assert.That(deleted.DeletedRows, Is.EqualTo(3));
        Assert.That(CountRows(keeper, "Users"), Is.EqualTo(1));
        Assert.That(CountRows(keeper, "Child"), Is.EqualTo(1));
    }

    [Test]
    public void PreviewDeleteFollowsSelfRelationToReportsNotToManager()
    {
        // Ann (1) manages Bob (2) and Dee (4); Bob manages Cy (3). Deleting Bob must include Cy, never his manager Ann.
        using var keeper = new SqliteConnection($"Data Source=self-{Guid.NewGuid():N};Mode=Memory;Cache=Shared");
        keeper.Open();
        Execute(keeper, """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT, ManagerId INTEGER, Age INTEGER);
            INSERT INTO Users VALUES (1, 'ann', NULL, 50), (2, 'bob', 1, 40), (3, 'cy', 2, 30), (4, 'dee', 1, 35);
            """);
        var service = CreateService(CreateRelatedDomain(), connectionString: keeper.ConnectionString);

        var preview = service.PreviewDelete(new DeleteStament(
            "p", "d", "User",
            [new Dictionary<string, JsonElement?> { ["Id"] = Json("2") }]));

        Assert.That(NewKeys(preview, "User"), Is.EquivalentTo(new[] { "2", "3" }));
    }

    [Test]
    public void PreviewDeleteDoesNotCascadeThroughLookup()
    {
        // Child 1 is a lookup to user 1 (Child holds UserId). Deleting the child must not delete the user or its other children.
        using var keeper = new SqliteConnection($"Data Source=lookup-{Guid.NewGuid():N};Mode=Memory;Cache=Shared");
        keeper.Open();
        Execute(keeper, """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT);
            CREATE TABLE Child (Id INTEGER PRIMARY KEY, UserId INTEGER);
            INSERT INTO Users VALUES (1, 'alice');
            INSERT INTO Child VALUES (1, 1), (2, 1);
            """);
        var service = CreateService(CreateDomain(cyclic: false), connectionString: keeper.ConnectionString);

        var preview = service.PreviewDelete(new DeleteStament(
            "p", "d", "Child",
            [new Dictionary<string, JsonElement?> { ["Id"] = Json("1") }]));

        Assert.That(preview.Entities.Select(entity => entity.EntityName), Is.EqualTo(new[] { "Child" }));
        Assert.That(preview.TotalRows, Is.EqualTo(1));
    }

    [Test]
    public void PreviewDeleteFollowsReportsAtEveryDepth()
    {
        // Ann (1) manages Bob (2), Bob manages Cy (3), Cy manages Dee (4). Deleting Bob takes Cy and Dee, never Ann.
        using var keeper = new SqliteConnection($"Data Source=depth-{Guid.NewGuid():N};Mode=Memory;Cache=Shared");
        keeper.Open();
        Execute(keeper, """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT, ManagerId INTEGER, Age INTEGER);
            INSERT INTO Users VALUES (1, 'ann', NULL, 50), (2, 'bob', 1, 40), (3, 'cy', 2, 30), (4, 'dee', 3, 20);
            """);
        var service = CreateService(CreateRelatedDomain(), connectionString: keeper.ConnectionString);

        var preview = service.PreviewDelete(new DeleteStament(
            "p", "d", "User",
            [new Dictionary<string, JsonElement?> { ["Id"] = Json("2") }]));

        Assert.That(NewKeys(preview, "User"), Is.EquivalentTo(new[] { "2", "3", "4" }));
    }

    [Test]
    public void PreviewTreeShowsRelationPathAndMarksCycleBackToAncestor()
    {
        using var keeper = OpenCycleDatabase(out var connectionString);
        var service = CreateService(CreateDomain(cyclic: true), connectionString: connectionString);

        var root = service.PreviewDelete(CycleRootRequest()).Tree.Single();

        Assert.That(root.EntityName, Is.EqualTo("Users"));
        Assert.That(root.Relation, Is.Null);
        Assert.That(root.Status, Is.EqualTo("new"));
        Assert.That(root.Children.Select(child => child.Relation), Is.EqualTo(new[] { "Children", "Children" }));
        var child = root.Children.Single(item => item.Key["Id"] == "1");
        var cycle = child.Children.Single();
        Assert.That(cycle.EntityName, Is.EqualTo("Users"));
        Assert.That(cycle.Relation, Is.EqualTo("Users"));
        Assert.That(cycle.Status, Is.EqualTo("cycle"));
        Assert.That(cycle.Id, Is.EqualTo(root.Id));
    }

    [Test]
    public void PreviewTreeNestsReportsUnderTheirManagerRelation()
    {
        using var keeper = new SqliteConnection($"Data Source=tree-{Guid.NewGuid():N};Mode=Memory;Cache=Shared");
        keeper.Open();
        Execute(keeper, """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT, ManagerId INTEGER, Age INTEGER);
            INSERT INTO Users VALUES (1, 'ann', NULL, 50), (2, 'bob', 1, 40), (3, 'cy', 2, 30);
            """);
        var service = CreateService(CreateRelatedDomain(), connectionString: keeper.ConnectionString);

        var root = service.PreviewDelete(new DeleteStament(
            "p", "d", "User",
            [new Dictionary<string, JsonElement?> { ["Id"] = Json("2") }])).Tree.Single();

        Assert.That(root.Key["Id"], Is.EqualTo("2"));
        var report = root.Children.Single();
        Assert.That(report.Relation, Is.EqualTo("Members"));
        Assert.That(report.Key["Id"], Is.EqualTo("3"));
        Assert.That(report.Status, Is.EqualTo("new"));
    }

    // The keys of the records the delete removes from one entity, read from the tree's new occurrences.
    private static List<string?> NewKeys(DeleteResultPreview plan, string entityName)
        => plan.Tree.SelectMany(Walk)
            .Where(node => node.Status == "new" && node.EntityName == entityName)
            .Select(node => node.Key["Id"])
            .ToList();

    private static IEnumerable<DeleteResultNode> Walk(DeleteResultNode node)
        => new[] { node }.Concat(node.Children.SelectMany(Walk));

    private static DeleteStament CycleRootRequest()
        => new("p", "d", "Users",
            [new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("1").RootElement }]);

    // Users 1 and 2; Child 1 and 3 belong to user 1, Child 2 to user 2. Users and Child reference each other, forming a cycle.
    // The returned connection keeps the shared in-memory database alive for the test.
    private static SqliteConnection OpenCycleDatabase(out string connectionString)
    {
        connectionString = $"Data Source=cascade-{Guid.NewGuid():N};Mode=Memory;Cache=Shared";
        var keeper = new SqliteConnection(connectionString);
        keeper.Open();
        Execute(keeper, """
            CREATE TABLE Users (Id INTEGER PRIMARY KEY, Name TEXT, ChildId INTEGER);
            CREATE TABLE Child (Id INTEGER PRIMARY KEY, UserId INTEGER);
            INSERT INTO Users VALUES (1, 'alice', 1), (2, 'bob', 2);
            INSERT INTO Child VALUES (1, 1), (2, 2), (3, 1);
            """);
        return keeper;
    }

    private static void Execute(SqliteConnection connection, string sql)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    private static long CountRows(SqliteConnection connection, string table)
    {
        using var command = connection.CreateCommand();
        command.CommandText = $"SELECT COUNT(*) FROM {table}";
        return (long)command.ExecuteScalar()!;
    }

    [Test]
    public void PreviewDeleteRequiresDatabasePrimaryKeyColumns()
    {
        var service = CreateService(CreateDomain(cyclic: false));
        var request = new DeleteStament(
            "p", "d", "Users",
            [new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"alice\"").RootElement }]);

        Assert.That(() => service.PreviewDelete(request), Throws.TypeOf<ResultGridValidationException>());
    }

    [Test]
    public async Task UpdateSendsOneStatementPerRowWithRelationKeyInWhere()
    {
        var dynamicQuery = new FakeDynamicQueryService();
        var service = CreateService(CreateRelatedDomain(), dynamicQuery);
        var row = new ResultGridUpdateRow(
            new Dictionary<string, JsonElement?> { ["Id"] = Json("5") },
            new Dictionary<string, JsonElement?> { ["Name"] = Json("\"Eve1\""), ["Manager.Age"] = Json("100") },
            new Dictionary<string, JsonElement?> { ["Id"] = Json("5"), ["ManagerId"] = Json("3"), ["Name"] = Json("\"Eve\"") });

        await service.UpdateAsync(new ResultGridUpdateRequest("p", "d", "User", [row]), CancellationToken.None);

        Assert.That(dynamicQuery.Statements, Has.Count.EqualTo(1));
        var statement = dynamicQuery.Statements[0];
        Assert.That(QueryDefinitionOQueryParser.Write(statement.ToSelection()), Does.Contain("Id = <5> AND ManagerId = <3>"));
        Assert.That(statement.Update.Keys, Is.EquivalentTo(new[] { "Name", "Manager.Age" }));
        Assert.That(dynamicQuery.Verified, Is.True);
    }

    [Test]
    public async Task UpdateAcceptsDatetimeValueWithTimeOfDay()
    {
        // The literal "<...T00:00>" holds ':'; unindented it was read as an OQuery header and the save failed.
        var dynamicQuery = new FakeDynamicQueryService();
        var users = new EntityDto("User", [new Field("Id", "Id", DataType.Number), new Field("Birthday", "Birthday", DataType.Datetime)], "Users")
        { DbTable = "Users", DbSchema = "main" };
        var service = CreateService(new DomainDto { Id = "d", Entities = [users], Relations = [] }, dynamicQuery);
        var row = new ResultGridUpdateRow(
            new Dictionary<string, JsonElement?> { ["Id"] = Json("5") },
            new Dictionary<string, JsonElement?> { ["Birthday"] = Json("\"1988-04-04T00:00\"") },
            new Dictionary<string, JsonElement?> { ["Id"] = Json("5"), ["Birthday"] = Json("\"1988-04-04T00:00\"") });

        await service.UpdateAsync(new ResultGridUpdateRequest("p", "d", "User", [row]), CancellationToken.None);

        Assert.That(dynamicQuery.Statements, Has.Count.EqualTo(1));
        Assert.That(dynamicQuery.Statements[0].Update["Birthday"]?.ToString(), Does.Contain("1988-04-04T00:00"));
    }

    [Test]
    public void UpdateRejectsCollectionRelationCells()
    {
        var service = CreateService(CreateRelatedDomain(), new FakeDynamicQueryService());
        var row = new ResultGridUpdateRow(
            new Dictionary<string, JsonElement?> { ["Id"] = Json("1") },
            new Dictionary<string, JsonElement?> { ["Members.Age"] = Json("1") },
            new Dictionary<string, JsonElement?> { ["Id"] = Json("1"), ["ManagerId"] = Json("1") });

        Assert.That(() => service.UpdateAsync(new ResultGridUpdateRequest("p", "d", "User", [row]), CancellationToken.None),
            Throws.TypeOf<ResultGridValidationException>());
    }

    [Test]
    public async Task UpdateAcceptsLookupRelationStoredOnSourceSide()
    {
        var dynamicQuery = new FakeDynamicQueryService();
        var service = CreateService(CreateSourceLookupDomain(), dynamicQuery);
        var row = new ResultGridUpdateRow(
            new Dictionary<string, JsonElement?> { ["Id"] = Json("1") },
            new Dictionary<string, JsonElement?> { ["School.Name"] = Json("\"North\"") },
            new Dictionary<string, JsonElement?> { ["Id"] = Json("1"), ["SchoolId"] = Json("2") });

        await service.UpdateAsync(new ResultGridUpdateRequest("p", "d", "Users", [row]), CancellationToken.None);

        Assert.That(dynamicQuery.Statements, Has.Count.EqualTo(1));
        var statement = dynamicQuery.Statements[0];
        Assert.That(QueryDefinitionOQueryParser.Write(statement.ToSelection()), Does.Contain("SchoolId = <2>"));
        Assert.That(statement.Update.Keys, Is.EquivalentTo(new[] { "School.Name" }));
    }

    // The School lookup is stored with Users on the source side, the other storage form of the same many-to-one relation.
    private static DomainDto CreateSourceLookupDomain()
    {
        var users = new EntityDto("Users",
            [new Field("Id", "Id", DataType.Number), new Field("Name", "Name"), new Field("SchoolId", "SchoolId", DataType.Number)], "Users")
        { DbTable = "Users", DbSchema = "main" };
        var school = new EntityDto("School",
            [new Field("Id", "Id", DataType.Number), new Field("Name", "Name")], "School")
        { DbTable = "School", DbSchema = "main" };
        var relation = new RelationDto
        {
            SourceEntity = "Users", SourceRelationName = "School", SourceFields = ["SchoolId"],
            TargetEntity = "School", TargetRelationName = "Users", TargetFields = ["Id"],
        };
        return new DomainDto { Id = "d", Entities = [users, school], Relations = [relation] };
    }

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement;

    private static DomainDto CreateRelatedDomain()
    {
        // Same shape as the UNIT_TEST domain: User.Manager is a lookup on the target side of a self relation.
        var users = new EntityDto("User",
            [new Field("Id", "Id", DataType.Number), new Field("Name", "Name"),
             new Field("ManagerId", "ManagerId", DataType.Number), new Field("Age", "Age", DataType.Number)], "Users")
        { DbTable = "Users", DbSchema = "main" };
        var relation = new RelationDto
        {
            SourceEntity = "User", SourceRelationName = "Members", SourceFields = ["Id"],
            TargetEntity = "User", TargetRelationName = "Manager", TargetFields = ["ManagerId"],
        };
        return new DomainDto { Id = "d", Entities = [users], Relations = [relation] };
    }

    private sealed class FakeDynamicQueryService : IDynamicQueryService
    {
        public List<UpdateStatement> Statements { get; } = [];
        public bool Verified { get; private set; }

        public IReadOnlyList<int> ExecuteUpdateBatch(IReadOnlyList<UpdateStatement> updates, string projectId, string domainId, Action<IReadOnlyList<int>>? verify = null)
        {
            Statements.AddRange(updates);
            var counts = updates.Select(_ => 1).ToList();
            verify?.Invoke(counts);
            Verified = true;
            return counts;
        }

        public string GetSqlQueryString(QueryStatement query, string projectId, string domainId) => throw new NotSupportedException();
        public string GetQueryRequestString(QueryStatement query) => throw new NotSupportedException();
        public QueryStatement ParseQueryRequestString(string text) => throw new NotSupportedException();
        public Task<TableDataDto> ExecuteQueryAsync(QueryStatement query, string projectId, string domainId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<OQueryRunResultDto> RunTextAsync(string text, string? contextName, string projectId, string domainId, int? page = null, int? pageSize = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null) => throw new NotSupportedException();
        public int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false) => throw new NotSupportedException();
        public Task<SqlQueryResultDto> ExecuteSqlAsync(string sql, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    private static ResultGridService CreateService(DomainDto domain, IDynamicQueryService? dynamicQuery = null, string connectionString = "Data Source=:memory:")
        => new(new FakeConnectionService(connectionString), new FakeProjectService(domain), new FakeDatabaseService(),
            dynamicQuery!, NullLogger<ResultGridService>.Instance);

    private static DomainDto CreateDomain(bool cyclic)
    {
        var users = new EntityDto("Users",
            [new Field("Id", "Id", DataType.Number), new Field("Name", "Name"), new Field("ChildId", "ChildId", DataType.Number)], "Users")
        { DbTable = "Users", DbSchema = "main" };
        var child = new EntityDto("Child",
            [new Field("Id", "Id", DataType.Number), new Field("UserId", "UserId", DataType.Number)], "Child")
        { DbTable = "Child", DbSchema = "main" };
        var relations = new List<RelationDto>
        {
            new()
            {
                SourceEntity = "Child", SourceRelationName = "User",
                SourceFields = ["UserId"], TargetEntity = "Users",
                TargetRelationName = "Children", TargetFields = ["Id"],
            },
        };
        if (cyclic)
            relations.Add(new RelationDto
            {
                // Users.ChildId -> Child.Id: the opposite foreign key, so Users and Child reference each other.
                SourceEntity = "Users", SourceRelationName = "Child",
                SourceFields = ["ChildId"], TargetEntity = "Child",
                TargetRelationName = "Users", TargetFields = ["Id"],
            });
        return new DomainDto { Id = "d", Entities = [users, child], Relations = relations };
    }

    private sealed class FakeProjectService(DomainDto domain) : IProjectService
    {
        public DomainDto GetDomain(string projectId, string domainId) => domain;
        public DomainDto GetDomain(string projectId, string mode, string domainId) => throw new NotSupportedException();
        public IReadOnlyList<OQuery.Entity> ResolveMetadata(string projectId, string domainId) => ProjectMetadataResolver.Resolve(domain);
        public IReadOnlyList<ProjectFileDto> GetAll() => [];
        public ProjectDto GetById(string projectId) => throw new NotSupportedException();
        public ProjectDto Create(ProjectFileDto project) => throw new NotSupportedException();
        public ProjectDto CreateFromDatabase(ProjectFromDatabaseRequestDto request) => throw new NotSupportedException();
        public ProjectDto Import(ProjectImportDto request) => throw new NotSupportedException();
        public ProjectDto Copy(string projectId, ProjectCopyRequestDto request) => throw new NotSupportedException();
        public ProjectDto Update(string projectId, ProjectFileDto project) => throw new NotSupportedException();
        public void Delete(string projectId) => throw new NotSupportedException();
        public IReadOnlyList<DomainNameDto> GetDomainNames(string projectId) => [];
        public DomainDto CreateDomain(string projectId, DomainDto domain) => throw new NotSupportedException();
        public DomainDto UpdateDomain(string projectId, string domainId, DomainDto domain) => throw new NotSupportedException();
        public DomainDto UpdateDomain(string projectId, string mode, string domainId, DomainDto domain) => throw new NotSupportedException();
        public void DeleteDomain(string projectId, string domainId) => throw new NotSupportedException();
        public void DeleteDomain(string projectId, string mode, string domainId) => throw new NotSupportedException();
    }

    private sealed class FakeDatabaseService : IDatabaseService
    {
        public DatabaseSchema GetDatabaseSchema() =>
            new(
                [
                    new DatabaseTable("main", "Users",
                        [new DatabaseColumn("Id", "integer", true, false), new DatabaseColumn("Name", "text", false, true), new DatabaseColumn("Birthday", "datetime", false, true)]),
                    new DatabaseTable("main", "Child",
                        [new DatabaseColumn("Id", "integer", true, false), new DatabaseColumn("UserId", "integer", false, false)]),
                ],
                [],
                []);
        public void Connect(string provider, string connectionString) => throw new NotSupportedException();
        public DatabaseTableData GetTableData(string tableName, string? schema = null, int? limit = null) => throw new NotSupportedException();
    }

    private sealed class FakeConnectionService(string connectionString) : IDbConnectionService
    {
        public IDbConnection CreateConnection() => new SqliteConnection(connectionString);
        public DatabaseConnectionOptionsDto GetConnectionOptions() => new(["Sqlite"]);
        public string? GetCurrentProvider() => "Sqlite";
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() { }
    }
}
