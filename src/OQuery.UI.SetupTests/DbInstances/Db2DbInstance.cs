using IBM.Data.Db2;
using System.Data;
using OQuery.Database.Scripts;

namespace OQuery.UnitTest.Setup.DbInstances;

public sealed class Db2DbInstance(string connectionString, string[] scriptFiles)
    : DbInstance("Db2", connectionString, scriptFiles)
{
    protected override void EnsureDatabaseExists()
    {
    }

    public override IDbConnection CreateDbConnection()
        => GetOrCreateConnection(() => new DB2Connection(ConnectionString));
}
