using NUnit.Framework;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Services;

namespace OQuery.UI.Api.UnitTest;

/// <summary>
/// Runs the playground query "&lt;Entity&gt;: Take 10" for every entity created from the AdventureWorks2022 database.
/// Requires a reachable AdventureWorks2022 instance; set OQUERY_ADVENTUREWORKS2022_CONNECTION, otherwise the fixture is ignored.
/// </summary>
[TestFixture]
[Category("AdventureWorks2022")]
internal sealed class AdventureWorksEntityQueryTests
{
    private string _root = string.Empty;
    private ProjectService _projects = null!;
    private string _connectionString = string.Empty;
    private string _projectId = string.Empty;
    private string _domainId = string.Empty;

    [OneTimeSetUp]
    public void OneTimeSetUp()
    {
        _connectionString = AdventureWorksTestSupport.ConnectionString;
        if (string.IsNullOrWhiteSpace(_connectionString))
            Assert.Ignore($"Set {AdventureWorksTestSupport.ConnectionStringVariable} to run the AdventureWorks2022 tests.");

        _root = Path.Combine(Path.GetTempPath(), "adventureworks-" + Guid.NewGuid().ToString("N"));
        _projects = AdventureWorksTestSupport.CreateProjectService(_root);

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
        var service = AdventureWorksTestSupport.CreateQueryService(_connectionString, _projects);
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

}
