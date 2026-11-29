using OQuery.Operations.Modify;
using OQuery.UnitTest.Setup;
using System.Data;

namespace OQuery.UnitTest.Tests.Providers;

/// <summary>
/// Runs Update against every live dialect database. Each test restores the rows it changes.
/// </summary>
[TestFixture]
[NonParallelizable]
internal sealed class UpdateDialectTests
{
    private const string SalesDomain = "Sales_Domain.json";
    private const string TestValue = "UpdateDialectTest";

    private static readonly IReadOnlyList<DialectTarget> Dialects =
    [
        new("Sqlite", TestDatabase.GetNorthStarSqliteDockerConnection, () => new SqliteDialect(), UsesSchemas: true),
        new("SqlServer", TestDatabase.GetNorthStarSqlServerConnection, () => new SqlServerDialect(), UsesSchemas: true),
        new("Postgres", TestDatabase.GetNorthStarPostgresConnection, () => new PostgresDialect(), UsesSchemas: true),
        new("Cockroach", TestDatabase.GetNorthStarCockroachConnection, () => new CockroachDialect(), UsesSchemas: true),
        new("MariaDb", TestDatabase.GetNorthStarMariaConnection, () => new MariaDialect(), UsesSchemas: false),
        new("Oracle", TestDatabase.GetNorthStarOracleConnection, () => new OracleDialect(), UsesSchemas: false),
        new("Db2", TestDatabase.GetNorthStarDb2Connection, () => new Db2Dialect(), UsesSchemas: true),
        new("Firebird", TestDatabase.GetNorthStarFirebirdConnection, () => new FirebirdDialect(), UsesSchemas: false),
        new("SapHana", TestDatabase.GetNorthStarSapHanaConnection, () => new SapHanaDialect(), UsesSchemas: false),
    ];

    private readonly Dictionary<string, Lazy<OQueryEngine>> _engines = new(StringComparer.OrdinalIgnoreCase);

    [OneTimeSetUp]
    public void SetUp()
    {
        var entities = LoadMetadata();
        foreach (var dialect in Dialects)
            _engines[dialect.Name] = new Lazy<OQueryEngine>(() => CreateEngine(dialect, entities));
    }

    [OneTimeTearDown]
    public void TearDown()
    {
        foreach (var engine in _engines.Values.Where(engine => engine.IsValueCreated))
            engine.Value.Dispose();
    }

    public static IEnumerable<TestCaseData> DialectCases()
        => Dialects.Select(dialect => new TestCaseData(dialect.Name).SetName(dialect.Name));

    [TestCaseSource(nameof(DialectCases))]
    public void RootUpdateChangesOnlyTheSelectedRow(string dialect)
    {
        var db = _engines[dialect].Value;
        var product = db.QueryOqr("Products: Id, Name\nTake 1").ToList().Single();
        var id = Convert.ToInt32(product["Id"]);
        var original = Convert.ToString(product["Name"]);

        try
        {
            var affected = db.Query("Products")
                .Where(row => row["Id"] == id)
                .Update(new Dictionary<string, object?> { ["Name"] = TestValue });

            Assert.That(affected, Is.EqualTo(1), dialect);
            var names = db.Query("Products").Where(row => row["Id"] == id).Select("Name").ToList();
            Assert.That(Convert.ToString(names.Single()["Name"]), Is.EqualTo(TestValue), dialect);
        }
        finally
        {
            RestoreProduct(db, id, original);
        }
    }

    [TestCaseSource(nameof(DialectCases))]
    public void RelationPathUpdateChangesChildRowsOfTheSelectedParent(string dialect)
    {
        var db = _engines[dialect].Value;
        // Pick the customer with the most orders so the update touches several rows and needs confirmation.
        var userId = db.Query("Orders").Select("UserId").ToList()
            .Select(row => Convert.ToInt32(row["UserId"]))
            .GroupBy(id => id)
            .OrderByDescending(group => group.Count())
            .First().Key;
        var orders = db.Query("Orders")
            .Where(row => row["UserId"] == userId)
            .Select("Id", "Status")
            .ToList();
        var originals = orders.ToDictionary(
            row => Convert.ToInt32(row["Id"]),
            row => Convert.ToString(row["Status"]));

        try
        {
            var values = new Dictionary<string, object?> { ["Orders.Status"] = TestValue };
            var parent = db.Query("Customers").Where(row => row["Id"] == userId);

            if (orders.Count > 1)
            {
                var ex = Assert.Throws<MultiRowUpdateConfirmationRequiredException>(() => parent.Update(values), dialect);
                Assert.That(ex!.RowCount, Is.EqualTo(orders.Count), dialect);
                Assert.That(CountOrdersWithStatus(db, userId, TestValue), Is.EqualTo(0), $"{dialect}: unconfirmed update changed rows");
            }

            var affected = parent.Update(values, confirmMultipleRows: true);

            Assert.That(affected, Is.EqualTo(orders.Count), dialect);
            Assert.That(CountOrdersWithStatus(db, userId, TestValue), Is.EqualTo(orders.Count), dialect);
        }
        finally
        {
            foreach (var (id, status) in originals)
                db.Query("Orders")
                    .Where(row => row["Id"] == id)
                    .Update(new Dictionary<string, object?> { ["Status"] = status });
        }
    }

    private static int CountOrdersWithStatus(OQueryEngine db, int userId, string status)
        => db.Query("Orders")
            .Where(row => row["UserId"] == userId)
            .Select("Id", "Status")
            .ToList()
            .Count(row => string.Equals(Convert.ToString(row["Status"]), status, StringComparison.Ordinal));

    private static void RestoreProduct(OQueryEngine db, int id, string? name)
        => db.Query("Products")
            .Where(row => row["Id"] == id)
            .Update(new Dictionary<string, object?> { ["Name"] = name });

    private static OQueryEngine CreateEngine(DialectTarget target, IEnumerable<OQuery.Entity> metadata)
    {
        var dialect = target.CreateDialect();
        var entities = target.UsesSchemas
            ? metadata
            : metadata.Select(entity => entity with { DbSchema = null });
        return new OQueryEngine(
            target.Connect(),
            new MetadataProvider(entities),
            new FunctionProvider(dialect),
            dialect);
    }

    private static List<OQuery.Entity> LoadMetadata()
    {
        var domains = NorthStarDomainSqlServerTests.GetDomainsRoot();
        return NorthStarDomainSqlServerTests.LoadDomain(Path.Combine(domains, SalesDomain)).ToList();
    }

    private sealed record DialectTarget(
        string Name,
        Func<IDbConnection> Connect,
        Func<ISqlDialect> CreateDialect,
        bool UsesSchemas);
}
