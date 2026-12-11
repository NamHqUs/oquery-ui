using NUnit.Framework;
using OQuery.UI.Application;
using OQuery.UI.Hosting;

namespace OQuery.UI.Api.UnitTest;

internal sealed class ConnectionProfilesTests
{
    [TestCase("Server=localhost;Database=DynamicSqlTest;User Id=sa;Password=secret;", "DynamicSqlTest")]
    [TestCase("Data Source=/data/sales.db", "sales.db")]
    [TestCase("Server=localhost;Password=secret;", "")]
    public void DatabaseNameIsReadWithoutDirectoryOrSecret(string connectionString, string expected)
    {
        Assert.That(ConnectionProfiles.DatabaseName(connectionString), Is.EqualTo(expected));
    }

    [Test]
    public void FromDataSetsNamesEachProfileByDbmsAndDatabaseAndKeepsOneOfDuplicates()
    {
        var profiles = ConnectionProfiles.FromDataSets(new Dictionary<string, OQueryOptions.DataSetOptions>
        {
            ["unit-test"] = new() { Dbms = "SqlServer", ConnectionString = "Server=localhost;Database=OQuery;User Id=sa;" },
            ["unit-test-copy"] = new() { Dbms = "SqlServer", ConnectionString = "Server=localhost;Database=OQuery;User Id=sa;" },
            ["adventure-works"] = new() { Dbms = "SqlServer", ConnectionString = "Server=localhost;Database=AdventureWorks;" },
        });

        Assert.That(profiles.Select(profile => profile.Name), Is.EqualTo(new[] { "SqlServer-OQuery", "SqlServer-AdventureWorks" }));
        Assert.That(profiles.Select(profile => profile.Dbms).Distinct(), Is.EqualTo(new[] { "SqlServer" }));
    }
}
