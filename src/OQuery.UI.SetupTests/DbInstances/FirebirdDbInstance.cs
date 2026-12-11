using System.Data;
using FirebirdSql.Data.FirebirdClient;
using OQuery.Database.Scripts;

namespace OQuery.UnitTest.Setup.DbInstances;

public sealed class FirebirdDbInstance(string connectionString, string[] scriptFiles)
    : DbInstance("Firebird", connectionString, scriptFiles)
{
    protected override void EnsureDatabaseExists()
    {
    }

    public override IDbConnection CreateDbConnection()
        => GetOrCreateConnection(() => new FbConnection(ConnectionString));
}
