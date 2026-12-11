using System.Globalization;
using Microsoft.Data.SqlClient;
using NUnit.Framework;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Services;

namespace OQuery.UI.Api.UnitTest;

/// <summary>
/// For each oQuery under data-storage\adventure-works\oqueries, runs the matching raw SQL (raw-sqls, same file name)
/// and the oQuery against AdventureWorks2022, then compares the columns and every row in order.
/// Requires OQUERY_ADVENTUREWORKS2022_CONNECTION; otherwise the fixture is ignored.
/// </summary>
[TestFixture]
[Category("AdventureWorks2022")]
internal sealed class AdventureWorksRawSqlComparisonTests
{
    // SQL Server returns money-typed sums with fewer digits than the engine, so numbers match within a relative tolerance.
    private const decimal NumericTolerance = 0.0001m;
    private const decimal RelativeTolerance = 0.00000001m;

    private static readonly string DataRoot = FindDataRoot();
    private static readonly string RawSqlFolder = Path.Combine(DataRoot, "raw-sqls");
    private static readonly string OQueryFolder = Path.Combine(DataRoot, "oqueries");

    private string _root = string.Empty;
    private ProjectService _projects = null!;
    private DynamicQueryService _queries = null!;
    private string _connectionString = string.Empty;
    private string _projectId = string.Empty;
    private string _domainId = string.Empty;

    public static IEnumerable<string> Statements() => Directory.Exists(OQueryFolder)
        ? Directory.GetFiles(OQueryFolder, "*.oquery")
            .Select(Path.GetFileNameWithoutExtension)
            .Select(name => name!)
            .OrderBy(name => name, StringComparer.Ordinal)
        : [];

    [OneTimeSetUp]
    public void OneTimeSetUp()
    {
        _connectionString = AdventureWorksTestSupport.ConnectionString;
        if (string.IsNullOrWhiteSpace(_connectionString))
            Assert.Ignore($"Set {AdventureWorksTestSupport.ConnectionStringVariable} to run the AdventureWorks2022 tests.");

        _root = Path.Combine(Path.GetTempPath(), "adventureworks-compare-" + Guid.NewGuid().ToString("N"));
        _projects = AdventureWorksTestSupport.CreateProjectService(_root);
        _queries = AdventureWorksTestSupport.CreateQueryService(_connectionString, _projects);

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

    [TestCaseSource(nameof(Statements))]
    public async Task RawSqlAndOQueryReturnTheSameRows(string statement)
    {
        var rawSql = await File.ReadAllTextAsync(Path.Combine(RawSqlFolder, statement + ".sql"));
        var oquery = await File.ReadAllTextAsync(Path.Combine(OQueryFolder, statement + ".oquery"));

        var expected = await ReadRawSqlAsync(rawSql);
        var actual = await _queries.RunTextAsync(oquery, null, _projectId, _domainId);
        Assert.That(actual.Data, Is.Not.Null, "oQuery did not return tabular data.");

        var data = actual.Data!;
        Assert.That(data.Columns, Has.Length.EqualTo(expected.Columns.Length), "Column count differs.");
        Assert.That(data.Rows, Has.Length.EqualTo(expected.Rows.Length), "Row count differs.");

        for (var index = 0; index < expected.Rows.Length; index++)
        {
            if (!RowsEqual(expected.Rows[index], data.Rows[index]))
            {
                Assert.Fail(
                    $"Row {index + 1} differs.\n" +
                    $"  raw SQL: {string.Join(" | ", expected.Rows[index])}\n" +
                    $"  oQuery : {string.Join(" | ", data.Rows[index])}");
            }
        }
    }

    private static async Task<(string[] Columns, string?[][] Rows)> ReadRawSqlAsync(string sql)
    {
        await using var connection = new SqlConnection(AdventureWorksTestSupport.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        await using var reader = await command.ExecuteReaderAsync();

        var columns = Enumerable.Range(0, reader.FieldCount).Select(reader.GetName).ToArray();
        var rows = new List<string?[]>();
        while (await reader.ReadAsync())
        {
            var row = new string?[columns.Length];
            for (var index = 0; index < row.Length; index++)
                row[index] = reader.IsDBNull(index) ? null : Convert.ToString(reader.GetValue(index), CultureInfo.InvariantCulture);
            rows.Add(row);
        }

        return (columns, rows.ToArray());
    }

    private static bool RowsEqual(string?[] expected, string?[] actual)
    {
        if (expected.Length != actual.Length)
            return false;

        for (var index = 0; index < expected.Length; index++)
        {
            if (!CellsEqual(expected[index], actual[index]))
                return false;
        }

        return true;
    }

    private static bool CellsEqual(string? expected, string? actual)
    {
        if (expected is null || actual is null)
            return expected is null && actual is null;

        if (TryParseNumber(expected, out var expectedNumber) && TryParseNumber(actual, out var actualNumber))
            return Math.Abs(expectedNumber - actualNumber) <= Math.Max(NumericTolerance, Math.Abs(expectedNumber) * RelativeTolerance);

        if (TryParseDate(expected, out var expectedDate) && TryParseDate(actual, out var actualDate))
            return expectedDate == actualDate;

        return string.Equals(expected, actual, StringComparison.Ordinal);
    }

    private static bool TryParseNumber(string text, out decimal value) =>
        decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out value)
        || decimal.TryParse(text, NumberStyles.Number, CultureInfo.CurrentCulture, out value);

    // The raw SQL side formats dates invariantly and the engine side with the current culture, so both are parsed.
    private static bool TryParseDate(string text, out DateTime value) =>
        DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out value)
        || DateTime.TryParse(text, CultureInfo.CurrentCulture, DateTimeStyles.None, out value);

    private static string FindDataRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "oquery", "data-storage", "adventure-works");
            if (Directory.Exists(candidate))
                return candidate;
        }

        throw new DirectoryNotFoundException($"Could not find oquery\\data-storage\\adventure-works above {AppContext.BaseDirectory}.");
    }
}
