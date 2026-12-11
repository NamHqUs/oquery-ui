using System.Diagnostics;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OQuery.Database;
using OQuery.Database.Scripts;
using OQuery.UI.Hosting;

namespace OQuery.UI.Services;

/// <summary>
/// Seeds every enabled <c>OQuery:DataSets</c> item once, when the API starts. Each item runs its own scripts on its own database.
/// A failed item is logged and the others still run; the API keeps starting.
/// </summary>
public sealed class DatabaseSeedHostedService(
    IOptions<OQueryOptions> options,
    ILogger<DatabaseSeedHostedService> logger) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        var seeded = 0;
        var failed = 0;
        var skipped = 0;

        foreach (var (name, dataSet) in options.Value.DataSets)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!dataSet.Seeds.Enabled)
            {
                skipped++;
                logger.LogInformation("Skipping data set {DataSet}: seeding is disabled.", name);
                continue;
            }

            var dbms = dataSet.Dbms!.Trim();
            var stopwatch = Stopwatch.StartNew();
            ScriptProgress.Current = step => logger.LogInformation("Data set {DataSet}: {Step}", name, step);
            try
            {
                var scripts = BuiltinDataLoader.GetScripts(dataSet.Seeds.BasePath, dbms).ToArray();
                logger.LogInformation("Seeding data set {DataSet} ({Dbms}): {ScriptCount} script(s).", name, dbms, scripts.Length);

                var instance = SqlDialectRegistry.CreateDbInstance(dbms, dataSet.ConnectionString!.Trim(), scripts);
                (instance as IDisposable)?.Dispose();
                seeded++;
                logger.LogInformation("Seeded data set {DataSet} ({Dbms}) in {ElapsedMs} ms.", name, dbms, stopwatch.ElapsedMilliseconds);
            }
            catch (Exception exception)
            {
                failed++;
                // The connection string is never logged.
                logger.LogError(exception, "Seeding data set {DataSet} ({Dbms}) failed after {ElapsedMs} ms.", name, dbms, stopwatch.ElapsedMilliseconds);
            }
            finally
            {
                ScriptProgress.Current = null;
            }
        }

        logger.LogInformation("Seeding finished: {Seeded} seeded, {Failed} failed, {Skipped} skipped.", seeded, failed, skipped);
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
