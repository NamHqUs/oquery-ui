using NUnit.Framework;
using OQuery.UI.Application;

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
}
