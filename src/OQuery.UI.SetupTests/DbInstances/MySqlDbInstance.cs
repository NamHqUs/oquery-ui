using System.Data;
using MySqlConnector;
using OQuery.Database.Scripts;

namespace OQuery.UnitTest.Setup.DbInstances;

public sealed class MySqlDbInstance(string connectionString, string[] scriptFiles)
    : DbInstance("MySql", connectionString, scriptFiles)
{
    public override IDbConnection CreateDbConnection()
        => GetOrCreateConnection(() => new MySqlConnection(ConnectionString));
}
