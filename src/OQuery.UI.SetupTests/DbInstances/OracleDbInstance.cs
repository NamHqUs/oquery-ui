using System.Data;
using Oracle.ManagedDataAccess.Client;
using OQuery.Database.Scripts;

namespace OQuery.UnitTest.Setup.DbInstances;

public sealed class OracleDbInstance(string connectionString, string[] scriptFiles)
    : DbInstance("Oracle", connectionString, scriptFiles)
{
    protected override void EnsureDatabaseExists()
    {
    }

    public override IDbConnection CreateDbConnection()
        => GetOrCreateConnection(() => new OracleConnection(ConnectionString));
}
