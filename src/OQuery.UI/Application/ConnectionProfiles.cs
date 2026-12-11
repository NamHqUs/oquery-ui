using OQuery.UI.Hosting;

namespace OQuery.UI.Application;

/// <summary>
/// Connections offered in the Studio, built from <c>OQuery:DataSets</c>. Each item is one database,
/// so the list reflects the databases the app provisions. Callers may expose names and database names, but never the connection string.
/// </summary>
public static class ConnectionProfiles
{
    private static readonly string[] DatabaseKeys = ["database", "initial catalog", "dbname", "filename", "data source"];

    public sealed record ConnectionProfile(string Name, string Dbms, string ConnectionString);

    /// <summary>Profile name is "{Dbms}-{database}", for example "SqlServer-AdventureWorks". Without a database name it uses the data set name. Duplicate names keep the first item.</summary>
    public static IReadOnlyList<ConnectionProfile> FromDataSets(IEnumerable<KeyValuePair<string, OQueryOptions.DataSetOptions>> dataSets)
        => dataSets
            .Where(dataSet => !string.IsNullOrWhiteSpace(dataSet.Value.Dbms) && !string.IsNullOrWhiteSpace(dataSet.Value.ConnectionString))
            .Select(dataSet =>
            {
                var dbms = dataSet.Value.Dbms!.Trim();
                var database = DatabaseName(dataSet.Value.ConnectionString!);
                var name = $"{dbms}-{(string.IsNullOrEmpty(database) ? dataSet.Key : database)}";
                return new ConnectionProfile(name, dbms, dataSet.Value.ConnectionString!);
            })
            .GroupBy(profile => profile.Name, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.First())
            .ToArray();

    /// <summary>Returns the database name from a key=value connection string, without any directory part. Empty when none is found.</summary>
    public static string DatabaseName(string connectionString)
    {
        foreach (var part in connectionString.Split(';'))
        {
            var separator = part.IndexOf('=');
            if (separator < 0) continue;
            var key = part[..separator].Trim().ToLowerInvariant();
            if (!DatabaseKeys.Contains(key)) continue;
            return part[(separator + 1)..].Trim().Split('/', '\\').Last();
        }
        return string.Empty;
    }
}
