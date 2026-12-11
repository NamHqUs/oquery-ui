using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OQuery.Database;
using OQuery.UI.Hosting;

namespace OQuery.UI.Services;

/// <summary>
/// Seeds every <c>OQuery:Seeds:DataSets</c> database once, when the API starts and <c>Seeds:Enabled</c> is true.
/// Items that share a DBMS and connection string become one run of the scripts, in the order they are listed.
/// A failed database is logged and the others still run; the API keeps starting.
/// </summary>
public sealed class DatabaseSeedHostedService(
    IOptions<OQueryOptions> options,
    ILogger<DatabaseSeedHostedService> logger) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        var seeds = options.Value.Seeds;
        if (!seeds.Enabled)
            return Task.CompletedTask;

        var targets = (seeds.DataSets ?? [])
            .GroupBy(dataSet => (Dbms: dataSet.Dbms!.Trim(), ConnectionString: dataSet.ConnectionString!.Trim()));

        foreach (var target in targets)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var dataSetNames = target.Select(dataSet => dataSet.Name!).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
            var label = $"{target.Key.Dbms} data sets [{string.Join(", ", dataSetNames)}]";
            try
            {
                var scripts = BuiltinDataLoader.GetScripts(seeds.BasePath, dataSetNames, target.Key.Dbms).ToArray();
                var instance = SqlDialectRegistry.CreateDbInstance(target.Key.Dbms, target.Key.ConnectionString, scripts);
                (instance as IDisposable)?.Dispose();
                logger.LogInformation("Seeded {DataSets} with {ScriptCount} script(s).", label, scripts.Length);
            }
            catch (Exception exception)
            {
                // The connection string is never logged.
                logger.LogError(exception, "Seeding {DataSets} failed.", label);
            }
        }

        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
