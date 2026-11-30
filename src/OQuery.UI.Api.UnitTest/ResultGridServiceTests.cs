using System.Data;
using System.Text.Json;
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
        var delete = new ResultGridDeleteRequest(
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
        var delete = JsonSerializer.Deserialize<ResultGridDeleteRequest>(deleteJson, web);

        Assert.That(update!.Rows, Has.Count.EqualTo(1));
        Assert.That(update.Rows[0].Values["Name"]?.GetString(), Is.EqualTo("Eve1"));
        Assert.That(delete!.Rows, Has.Count.EqualTo(1));
        Assert.That(delete.Rows[0]["Id"]?.GetString(), Is.EqualTo("5"));
    }

    [Test]
    public void PreviewDeleteRejectsRelationCycles()
    {
        var service = CreateService(CreateDomain(cyclic: true));
        var request = new ResultGridDeleteRequest(
            "p", "d", "Users",
            [new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("1").RootElement }]);

        Assert.That(() => service.PreviewDelete(request), Throws.TypeOf<ResultGridCycleException>());
    }

    [Test]
    public void PreviewDeleteRequiresDatabasePrimaryKeyColumns()
    {
        var service = CreateService(CreateDomain(cyclic: false));
        var request = new ResultGridDeleteRequest(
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
        public Task<OQueryExecutionResultDto> ExecuteTextAsync(string text, string? contextName, string projectId, string domainId, bool confirmMultipleRows = false, int? page = null, int? pageSize = null, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null) => throw new NotSupportedException();
        public int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false) => throw new NotSupportedException();
    }

    private static ResultGridService CreateService(DomainDto domain, IDynamicQueryService? dynamicQuery = null)
        => new(new FakeConnectionService(), new FakeProjectService(domain), new FakeDatabaseService(),
            dynamicQuery!, NullLogger<ResultGridService>.Instance);

    private static DomainDto CreateDomain(bool cyclic)
    {
        var users = new EntityDto("Users",
            [new Field("Id", "Id", DataType.Number), new Field("Name", "Name")], "Users")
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
                SourceEntity = "Users", SourceRelationName = "Child",
                SourceFields = ["Id"], TargetEntity = "Child",
                TargetRelationName = "User", TargetFields = ["UserId"],
            });
        return new DomainDto { Id = "d", Entities = [users, child], Relations = relations };
    }

    private sealed class FakeProjectService(DomainDto domain) : IProjectService
    {
        public DomainDto GetDomain(string projectId, string domainId) => domain;
        public IReadOnlyList<OQuery.Entity> ResolveMetadata(string projectId, string domainId) => ProjectMetadataResolver.Resolve(domain);
        public IReadOnlyList<ProjectFileDto> GetAll() => [];
        public ProjectDto GetById(string projectId) => throw new NotSupportedException();
        public ProjectDto Create(ProjectFileDto project) => throw new NotSupportedException();
        public ProjectDto CreateFromDatabase(ProjectFromDatabaseRequestDto request) => throw new NotSupportedException();
        public ProjectDto Import(ProjectImportDto request) => throw new NotSupportedException();
        public ProjectDto Update(string projectId, ProjectFileDto project) => throw new NotSupportedException();
        public void Delete(string projectId) => throw new NotSupportedException();
        public IReadOnlyList<DomainNameDto> GetDomainNames(string projectId) => [];
        public DomainDto CreateDomain(string projectId, DomainDto domain) => throw new NotSupportedException();
        public DomainDto UpdateDomain(string projectId, string domainId, DomainDto domain) => throw new NotSupportedException();
        public void DeleteDomain(string projectId, string domainId) => throw new NotSupportedException();
    }

    private sealed class FakeDatabaseService : IDatabaseService
    {
        public DatabaseSchema GetDatabaseSchema() =>
            new(
                [
                    new DatabaseTable("main", "Users",
                        [new DatabaseColumn("Id", "integer", true, false), new DatabaseColumn("Name", "text", false, true)]),
                    new DatabaseTable("main", "Child",
                        [new DatabaseColumn("Id", "integer", true, false), new DatabaseColumn("UserId", "integer", false, false)]),
                ],
                []);
        public void Connect(string provider, string connectionString) => throw new NotSupportedException();
        public DatabaseTableData GetTableData(string tableName, string? schema = null, int? limit = null) => throw new NotSupportedException();
    }

    private sealed class FakeConnectionService : IDbConnectionService
    {
        public IDbConnection CreateConnection() => throw new NotSupportedException();
        public DatabaseConnectionOptionsDto GetConnectionOptions() => new(["Sqlite"]);
        public string? GetCurrentProvider() => "Sqlite";
        public void UpdateDbConnection(string provider, string connectionString) => throw new NotSupportedException();
        public void Disconnect() { }
    }
}
