using Npgsql;
using System.Data;
using OQuery.Database.Scripts;

namespace OQuery.UnitTest.Setup.DbInstances;

public class PostgresDbInstance(string connectionString, string[] scriptFiles)
    : DbInstance("Postgres", connectionString, scriptFiles)
{
    public override IDbConnection CreateDbConnection()
        => GetOrCreateConnection(() => new NpgsqlConnection(ConnectionString));
}
