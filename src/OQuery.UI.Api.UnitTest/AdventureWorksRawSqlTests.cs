using Microsoft.Data.SqlClient;
using NUnit.Framework;

namespace OQuery.UI.Api.UnitTest;

/// <summary>
/// Runs every statement in oquery/data-storage/adventure-works/raw-sqls against AdventureWorks2022.
/// Requires a reachable AdventureWorks2022 instance; set OQUERY_ADVENTUREWORKS2022_CONNECTION, otherwise the tests are ignored.
/// </summary>
[TestFixture]
[Category("AdventureWorks2022")]
internal sealed class AdventureWorksRawSqlTests
{
    private const string ConnectionStringVariable = "OQUERY_ADVENTUREWORKS2022_CONNECTION";
    private const int ExpectedStatementCount = 100;
    private const int MaxRows = 100_000;

    public static IEnumerable<TestCaseData> Statements()
    {
        var directory = FindStatementDirectory();
        if (directory is null)
            yield break;

        foreach (var file in directory.GetFiles("*.sql").OrderBy(file => file.Name, StringComparer.Ordinal))
            yield return new TestCaseData(file.FullName).SetName(file.Name);
    }

    [TestCaseSource(nameof(Statements))]
    public async Task StatementRunsAgainstAdventureWorks(string path)
    {
        var connectionString = RequireConnectionString();
        var sql = await File.ReadAllTextAsync(path);

        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand(sql, connection) { CommandTimeout = 120 };
        await using var reader = await command.ExecuteReaderAsync();

        Assert.That(reader.FieldCount, Is.GreaterThan(0), "The statement returns no columns.");

        var rows = 0;
        while (await reader.ReadAsync())
        {
            rows++;
            if (rows > MaxRows)
                Assert.Fail($"The statement returns more than {MaxRows:N0} rows.");
        }
    }

    [Test]
    public void StatementsAreCompleteAndHaveUniqueBusinessQuestions()
    {
        var directory = FindStatementDirectory();
        if (directory is null)
            Assert.Ignore("The AdventureWorks raw-sqls fixture folder was not found.");

        var files = directory!.GetFiles("*.sql");
        Assert.That(files, Has.Length.EqualTo(ExpectedStatementCount));

        var business = files
            .Select(file => BusinessLine(file.FullName))
            .ToArray();
        var duplicates = business
            .GroupBy(line => line, StringComparer.OrdinalIgnoreCase)
            .Where(group => group.Count() > 1)
            .Select(group => group.Key)
            .ToArray();

        Assert.That(duplicates, Is.Empty, "Some statements share a business question.");
    }

    private static string RequireConnectionString()
    {
        var connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable) ?? string.Empty;
        if (string.IsNullOrWhiteSpace(connectionString))
            Assert.Ignore($"Set {ConnectionStringVariable} to run the AdventureWorks2022 raw SQL tests.");

        return connectionString;
    }

    private static string BusinessLine(string path)
    {
        var line = File.ReadLines(path).FirstOrDefault(text => text.StartsWith("-- Business:", StringComparison.Ordinal));
        return line ?? $"{Path.GetFileName(path)}: missing Business line";
    }

    private static DirectoryInfo? FindStatementDirectory()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "oquery", "data-storage", "adventure-works", "raw-sqls");
            if (Directory.Exists(candidate))
                return new DirectoryInfo(candidate);

            directory = directory.Parent;
        }

        return null;
    }
}
