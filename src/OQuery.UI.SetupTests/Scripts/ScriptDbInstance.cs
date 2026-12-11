using System.Data;
namespace OQuery.Database.Scripts;

/// <summary>
/// Runs a database's initialization scripts when it is constructed. Each script owns its reset: it drops and recreates
/// what it creates, so every run starts from the same data.
/// </summary>
public abstract class ScriptDbInstance
{
    public readonly string Provider;
    protected readonly string ConnectionString;
    protected readonly string[] InitializationScripts;

    protected virtual int ConnectionAttempts => 1;
    protected virtual int ConnectionRetryDelayMilliseconds => 1000;

    // Connections created during bootstrap are disposed unless a subclass hands out shared connections.
    protected virtual bool DisposeCreatedConnections => true;

    protected ScriptDbInstance(string provider, string connectionString, string[] scriptFiles)
    {
        Provider = provider;
        ConnectionString = connectionString;
        InitializationScripts = scriptFiles;

        WaitForConnection();
        EnsureDatabaseExists();
        RunInitializationScripts();
    }

    public abstract IDbConnection CreateDbConnection();

    public virtual bool TestConnection()
    {
        try
        {
            var connection = CreateDbConnection();
            try
            {
                connection.Open();
                return true;
            }
            finally
            {
                if (DisposeCreatedConnections)
                    connection.Dispose();
            }
        }
        catch
        {
            return false;
        }
    }

    protected virtual string PrepareInitializationScript(string script) => script;

    /// <summary>Splits a script into the batches that run one at a time. Most providers run the whole script as one batch.</summary>
    protected virtual IEnumerable<string> SplitBatches(string script) => [script];

    /// <summary>Creates the target database when the provider can and it is missing. The default does nothing.</summary>
    protected virtual void EnsureDatabaseExists()
    {
    }

    protected virtual string ResolveScriptPath(string fileName)
        => Path.IsPathRooted(fileName)
            ? fileName
            : Path.Combine(Environment.CurrentDirectory, fileName);

    private void WaitForConnection()
    {
        for (var attempt = 1; attempt <= ConnectionAttempts; attempt++)
        {
            if (TestConnection())
                return;

            if (attempt < ConnectionAttempts)
                Thread.Sleep(ConnectionRetryDelayMilliseconds);
        }
    }

    private void RunInitializationScripts()
    {
        if (InitializationScripts.Length == 0)
            return;

        var cn = CreateDbConnection();
        try
        {
            foreach (var fileName in InitializationScripts)
            {
                var script = PrepareInitializationScript(File.ReadAllText(ResolveScriptPath(fileName)));
                foreach (var batch in SplitBatches(script).Where(batch => !string.IsNullOrWhiteSpace(batch)))
                    ExecuteNonQuery(cn, batch);
            }
        }
        finally
        {
            if (DisposeCreatedConnections)
                cn.Dispose();
        }
    }

    private static void ExecuteNonQuery(IDbConnection cn, string sql)
    {
        using var command = cn.CreateCommand();
        command.CommandText = sql;
        if (cn.State != ConnectionState.Open)
            cn.Open();
        command.ExecuteNonQuery();
    }
}
