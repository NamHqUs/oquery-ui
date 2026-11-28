using System.Data;
using System.Text.Json;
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
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"old\"").RootElement },
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"new\"").RootElement }),
                new(
                    new Dictionary<string, JsonElement?> { ["Id"] = JsonDocument.Parse("2").RootElement },
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"old2\"").RootElement },
                    new Dictionary<string, JsonElement?> { ["Name"] = JsonDocument.Parse("\"new2\"").RootElement }),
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

    private static ResultGridService CreateService(DomainDto domain)
        => new(new FakeConnectionService(), new FakeProjectService(domain), new FakeDatabaseService(),
            NullLogger<ResultGridService>.Instance);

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
