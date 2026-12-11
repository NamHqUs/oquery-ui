using OQuery.Database;
using OQuery.UnitTest.Setup.DbInstances;

namespace OQuery.UI.Application;

/// <summary>
/// Registers the OQuery dialects the sample API ships with. Each dialect's OQuery.&lt;Db&gt; project (from the oquery submodule) provides its
/// dialect module (SQL dialect factory and provider aliases) and its schema loader, so adding a dialect means adding a project reference and one line here.
/// The host owns provisioning: each factory runs the database's DbInstance (seed scripts) once at startup, then returns the schema loader.
/// </summary>
public static class DialectModules
{
    private static readonly Dictionary<string, Func<string, string[], DbSchemaLoader>> DbInstanceFactories =
        new(StringComparer.OrdinalIgnoreCase)
        {
            ["Sqlite"] = (connectionString, scriptFiles) => ProvisionSqlite(connectionString, scriptFiles),
            ["SqlServer"] = (connectionString, scriptFiles) => Provision(() => new SqlServerDbInstance(connectionString, scriptFiles), () => new SqlServerDbSchemaLoader(connectionString, scriptFiles)),
            ["Postgres"] = (connectionString, scriptFiles) => Provision(() => new PostgresDbInstance(connectionString, scriptFiles), () => new PostgresDbSchemaLoader(connectionString, scriptFiles)),
            ["Cockroach"] = (connectionString, scriptFiles) => Provision(() => new CockroachDbInstance(connectionString, scriptFiles), () => new CockroachDbSchemaLoader(connectionString, scriptFiles)),
            ["MySql"] = (connectionString, scriptFiles) => Provision(() => new MySqlDbInstance(connectionString, scriptFiles), () => new MySqlDbSchemaLoader(connectionString, scriptFiles)),
            ["Oracle"] = (connectionString, scriptFiles) => Provision(() => new OracleDbInstance(connectionString, scriptFiles), () => new OracleDbSchemaLoader(connectionString, scriptFiles)),
            ["Db2"] = (connectionString, scriptFiles) => Provision(() => new Db2DbInstance(connectionString, scriptFiles), () => new Db2DbSchemaLoader(connectionString, scriptFiles)),
            ["Firebird"] = (connectionString, scriptFiles) => Provision(() => new FirebirdDbInstance(connectionString, scriptFiles), () => new FirebirdDbSchemaLoader(connectionString, scriptFiles)),
        };

    /// <summary>Registers every dialect shipped with the API. Safe to call more than once.</summary>
    public static void RegisterAll()
    {
        Register("Cockroach", CockroachDialectModule.CreateDialect, CockroachDialectModule.ProviderAliases);
        Register("Db2", Db2DialectModule.CreateDialect);
        Register("Firebird", FirebirdDialectModule.CreateDialect);
        Register("MySql", MySqlDialectModule.CreateDialect, MySqlDialectModule.ProviderAliases);
        Register("Oracle", OracleDialectModule.CreateDialect);
        Register("Postgres", PostgresDialectModule.CreateDialect, PostgresDialectModule.ProviderAliases);
        Register("SapHana", SapHanaDialectModule.CreateDialect, SapHanaDialectModule.ProviderAliases);
        Register("Sqlite", SqliteDialectModule.CreateDialect);
        Register("SqlServer", SqlServerDialectModule.CreateDialect);
    }

    // Schema loaders that do not provision: they only read from the database, so a project can use any database safely.
    private static readonly Dictionary<string, Func<string, DbSchemaLoader>> SchemaLoaderFactories =
        new(StringComparer.OrdinalIgnoreCase)
        {
            ["Sqlite"] = connectionString => new SqliteDbSchemaLoader(SqliteDbInstance.NormalizeConnectionString(connectionString), []),
            ["SqlServer"] = connectionString => new SqlServerDbSchemaLoader(connectionString, []),
            ["Postgres"] = connectionString => new PostgresDbSchemaLoader(connectionString, []),
            ["Cockroach"] = connectionString => new CockroachDbSchemaLoader(connectionString, []),
            ["MySql"] = connectionString => new MySqlDbSchemaLoader(connectionString, []),
            ["Oracle"] = connectionString => new OracleDbSchemaLoader(connectionString, []),
            ["Db2"] = connectionString => new Db2DbSchemaLoader(connectionString, []),
            ["Firebird"] = connectionString => new FirebirdDbSchemaLoader(connectionString, []),
        };

    // An in-memory SQLite database gets a generated name per normalization. Normalize once so the seed and the loader share it.
    private static DbSchemaLoader ProvisionSqlite(string connectionString, string[] scriptFiles)
    {
        var normalized = SqliteDbInstance.NormalizeConnectionString(connectionString);
        return Provision(
            () => new SqliteSeedDbInstance(normalized, scriptFiles),
            () => new SqliteDbSchemaLoader(normalized, scriptFiles));
    }

    // The DbInstance constructor runs the provisioning, so it is created for its side effect before the loader is returned.
    private static DbSchemaLoader Provision(Func<object> provision, Func<DbSchemaLoader> createLoader)
    {
        provision();
        return createLoader();
    }

    private static void Register(string name, Func<ISqlDialect> createDialect, IReadOnlyList<string>? aliases = null)
        => SqlDialectRegistry.Register(new SqlDialectRegistration(
            name,
            createDialect,
            DbInstanceFactories.GetValueOrDefault(name),
            aliases,
            SchemaLoaderFactories.GetValueOrDefault(name)));
}

// Sqlite seed scripts attach in-memory schemas themselves. The loader used to strip those ATTACH statements before seeding,
// because the seeding connection already has the schemas attached.
internal sealed class SqliteSeedDbInstance(string connectionString, string[] scriptFiles)
    : SqliteDbInstance(connectionString, scriptFiles)
{
    protected override string PrepareInitializationScript(string script)
        => MemoryDatabaseAttachment.Replace(script, string.Empty);
}
