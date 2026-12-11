using NUnit.Framework;
using OQuery.UI.Abstracts.Application;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Services;
using OQuery.UI.Storage.Files;
using OQuery.UI.Storage.Files.FileStorage;

namespace OQuery.UI.Api.UnitTest;

[TestFixture]
internal sealed class MoveTests
{
    private const string Section = "section-1";
    private const string Project = "sales";

    private string _root = string.Empty;
    private FileRepositoryProvider _provider = null!;

    [SetUp]
    public void SetUp()
    {
        _root = Path.Combine(Path.GetTempPath(), "move-tests-" + Guid.NewGuid().ToString("N"));
        _provider = new FileRepositoryProvider(new FilePathResolver(_root), []);
    }

    [TearDown]
    public void TearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    [Test]
    public void MovePlaygroundCopiesItToTargetDomainUnderNewIdAndRemovesSource()
    {
        var service = new PlaygroundService(_provider.Playgrounds, new FixedSection());
        var source = service.Create(Project, Playground("Top customers", "source"));

        var moved = service.Move(Project, "source", source.Id, "target");

        Assert.That(moved, Is.Not.Null);
        Assert.That(moved!.DomainId, Is.EqualTo("target"));
        Assert.That(moved.Name, Is.EqualTo("Top customers"));
        Assert.That(moved.Id, Is.Not.EqualTo(source.Id));
        Assert.That(service.Get(Project, "source", source.Id), Is.Null);
        Assert.That(service.Get(Project, "target", moved.Id), Is.Not.Null);
    }

    [Test]
    public void MovePlaygroundAddsNumberSuffixWhenTargetDomainHasSameName()
    {
        var service = new PlaygroundService(_provider.Playgrounds, new FixedSection());
        service.Create(Project, Playground("Sales", "target"));
        service.Create(Project, Playground("Sales (2)", "target"));
        var source = service.Create(Project, Playground("sales", "source"));

        var moved = service.Move(Project, "source", source.Id, "target");

        Assert.That(moved!.Name, Is.EqualTo("sales (3)"));
    }

    [Test]
    public void MovePlaygroundToSameDomainKeepsItUnchanged()
    {
        var service = new PlaygroundService(_provider.Playgrounds, new FixedSection());
        var source = service.Create(Project, Playground("Sales", "source"));

        var moved = service.Move(Project, "source", source.Id, "source");

        Assert.That(moved!.Id, Is.EqualTo(source.Id));
        Assert.That(service.Get(Project, "source", source.Id), Is.Not.Null);
    }

    [Test]
    public void MovePlaygroundReturnsNullWhenSourceDoesNotExist()
    {
        var service = new PlaygroundService(_provider.Playgrounds, new FixedSection());

        Assert.That(service.Move(Project, "source", "missing", "target"), Is.Null);
    }

    private static PlaygroundDto Playground(string name, string domainId)
        => new("Customers") { Name = name, DomainId = domainId };

    private sealed class FixedSection : IUserSectionManager
    {
        public string GetSectionId() => Section;
    }
}
