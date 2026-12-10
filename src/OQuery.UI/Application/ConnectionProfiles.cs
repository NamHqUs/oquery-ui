using Microsoft.Extensions.Configuration;

namespace OQuery.UI.Application;

/// <summary>Reads the named ConnectionStrings entries. Callers may expose names and database names, but never the connection string.</summary>
public static class ConnectionProfiles
{
    private static readonly string[] DatabaseKeys = ["database", "initial catalog", "dbname", "filename", "data source"];

    public static IReadOnlyList<string> Names(IConfiguration configuration)
        => configuration.GetSection("ConnectionStrings").GetChildren().Select(section => section.Key).ToArray();

    public static string? ConnectionString(IConfiguration configuration, string name)
        => string.IsNullOrWhiteSpace(name) ? null : configuration.GetConnectionString(name.Trim());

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
