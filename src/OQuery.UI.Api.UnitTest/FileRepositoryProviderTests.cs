using NUnit.Framework;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Repositories;
using OQuery.UI.Storage.Files;
using OQuery.UI.Storage.Files.FileStorage;

namespace OQuery.UI.Api.UnitTest;

[TestFixture]
internal sealed class FileRepositoryProviderTests
{
    private const string Section = "section-1";

    private string _root = string.Empty;
    private FileRepositoryProvider _provider = null!;

    [SetUp]
    public void SetUp()
    {
        _root = Path.Combine(Path.GetTempPath(), "file-provider-" + Guid.NewGuid().ToString("N"));
        _provider = new FileRepositoryProvider(new FilePathResolver(_root), []);
    }

    [TearDown]
    public void TearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    [Test]
    public void ProjectIsStoredAsFolderNamedByItsIdWithProjectJson()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "Desc", "Profile-A"));

        var path = Path.Combine(_root, Section, "projects", "p1", "project.json");
        Assert.That(File.Exists(path), Is.True);
        Assert.That(_provider.Projects.Get(Section, "p1")?.DbConnectionProfile, Is.EqualTo("Profile-A"));
    }

    [Test]
    public void ProjectIsStoredDirectlyUnderUserDataWhenMultiTenancyIsDisabled()
    {
        var provider = new FileRepositoryProvider(new FilePathResolver(_root, multiTenancy: false), []);
        provider.Projects.Save(string.Empty, new ProjectFileDto("p1", "Sales", "Desc", "Profile-A"));

        var path = Path.Combine(_root, "projects", "p1", "project.json");
        Assert.That(File.Exists(path), Is.True);
        Assert.That(provider.Projects.Get(string.Empty, "p1")?.DbConnectionProfile, Is.EqualTo("Profile-A"));
    }

    [Test]
    public void ProjectNamesMustBeUniqueWithinSection()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));

        Assert.Throws<InvalidOperationException>(() =>
            _provider.Projects.Save(Section, new ProjectFileDto("p2", "sales", "", "")));
    }

    [Test]
    public void LastUpdatedAtFollowsChangesInsideProjectFolderAndIsNotStored()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));
        var projectJson = Path.Combine(_root, Section, "projects", "p1", "project.json");
        Assert.That(File.ReadAllText(projectJson), Does.Not.Contain("lastUpdatedAt").IgnoreCase);
        Assert.That(_provider.Projects.Get(Section, "p1")!.LastUpdatedAt, Is.Not.Null);

        _provider.Projects.SaveDomain(Section, "p1", new DomainDto { Id = "d1", Name = "Sales" });
        var domainJson = Path.Combine(_root, Section, "projects", "p1", "oQueryDomains", "d1.json");

        Assert.That(_provider.Projects.Get(Section, "p1")!.LastUpdatedAt,
            Is.EqualTo(new DateTimeOffset(File.GetLastWriteTimeUtc(domainJson), TimeSpan.Zero)));
    }

    [Test]
    public void PlaygroundIsStoredInsideDomainPlaygroundFolder()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));
        var scope = new StorageScope(Section, "p1");
        var id = _provider.Playgrounds.CreateId(scope, "d1");
        _provider.Playgrounds.Save(scope, new PlaygroundDto("Customer")
        {
            Id = id,
            Name = "Top customers",
            DomainId = "d1",
            Tabs = [new PlaygroundTabDto("Tab 1", "Customer:\n  Name")],
        });

        Assert.That(File.Exists(Path.Combine(_root, Section, "projects", "p1", "d1", "playground", id + ".json")), Is.True);
        Assert.That(_provider.Playgrounds.GetAll(scope, "d1").Single().Name, Is.EqualTo("Top customers"));
        Assert.That(_provider.Playgrounds.GetAll(scope, "d1").Single().Tabs[0].Content, Is.EqualTo("Customer:\n  Name"));
        Assert.That(_provider.Playgrounds.GetAll(scope, "d2"), Is.Empty);
    }

    [Test]
    public void DeletingPlaygroundRemovesOnlyItsDomainCopy()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));
        var scope = new StorageScope(Section, "p1");
        var id = _provider.Playgrounds.CreateId(scope, "d1");
        _provider.Playgrounds.Save(scope, new PlaygroundDto("Customer") { Id = id, DomainId = "d1" });

        Assert.That(_provider.Playgrounds.Delete(scope, "d2", id), Is.False);
        Assert.That(_provider.Playgrounds.Delete(scope, "d1", id), Is.True);
        Assert.That(_provider.Playgrounds.Get(scope, "d1", id), Is.Null);
    }

    [Test]
    public void DomainsAreStoredPerModeSoSqlAndOQueryMainCoexist()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));
        _provider.Projects.SaveDomain(Section, "p1", new DomainDto { Id = "main", Name = "Main", Mode = DomainDto.SqlMode });
        _provider.Projects.SaveDomain(Section, "p1", new DomainDto { Id = "main", Name = "Main", Mode = DomainDto.OQueryMode });

        var project = Path.Combine(_root, Section, "projects", "p1");
        Assert.That(File.Exists(Path.Combine(project, "SqlDomains", "main.json")), Is.True);
        Assert.That(File.Exists(Path.Combine(project, "oQueryDomains", "main.json")), Is.True);
        Assert.That(_provider.Projects.GetDomains(Section, "p1").Select(domain => domain.Mode), Is.EqualTo(new[] { DomainDto.SqlMode, DomainDto.OQueryMode }));
        Assert.That(_provider.Projects.GetDomain(Section, "p1", DomainDto.SqlMode, "main")!.Mode, Is.EqualTo(DomainDto.SqlMode));
    }

    [Test]
    public void SaveDomainDoesNotRewriteUnchangedContent()
    {
        _provider.Projects.Save(Section, new ProjectFileDto("p1", "Sales", "", ""));
        var domain = new DomainDto { Id = "main", Name = "Main", Mode = DomainDto.SqlMode };
        _provider.Projects.SaveDomain(Section, "p1", domain);
        var path = Path.Combine(_root, Section, "projects", "p1", "SqlDomains", "main.json");
        var past = new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        File.SetLastWriteTimeUtc(path, past);

        _provider.Projects.SaveDomain(Section, "p1", domain);

        Assert.That(File.GetLastWriteTimeUtc(path), Is.EqualTo(past));
    }

    [Test]
    public void QueriesAreScopedToTheirProject()
    {
        var record = new QueryRequestRecordDto("q1", """{ "id": "q1", "name": "Q1" }""", false);
        _provider.Queries.Save(new StorageScope(Section, "p1"), record);

        Assert.That(_provider.Queries.Get(new StorageScope(Section, "p1"), "q1"), Is.Not.Null);
        Assert.That(_provider.Queries.Get(new StorageScope(Section, "p2"), "q1"), Is.Null);
    }
}
