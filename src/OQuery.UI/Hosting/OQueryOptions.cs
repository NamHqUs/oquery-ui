namespace OQuery.UI.Hosting;

/// <summary>
/// Backend settings. <c>AddOQuery</c> binds the "OQuery" configuration section first, then applies the caller's lambda.
/// The property shape mirrors the configuration keys, so a key such as "OQuery:DbProvider:Provider" maps to <see cref="DbProviderOptions.Provider"/>.
/// </summary>
public sealed class OQueryOptions
{
    public const string ConfigurationSection = "OQuery";

    public RepositoryOptions Repositories { get; set; } = new();
    public ApiOptions Api { get; set; } = new();
    public DbProviderOptions DbProvider { get; set; } = new();
    public SeedOptions Seeds { get; set; } = new();
    public AnalyticsOptions Analytics { get; set; } = new();
    public SecurityOptions Security { get; set; } = new();

    public sealed class SecurityOptions
    {
        /// <summary>Key used to encrypt project connection strings. Required; set it with the OQuery__Security__EncryptionKey environment variable or user secrets.</summary>
        public string? EncryptionKey { get; set; }
    }

    public sealed class ApiOptions
    {
        /// <summary>Path prefix of every API route, for example "/oquery-api". Empty serves the API at the root. Must not be inside the UI base path.</summary>
        public string? BasePath { get; set; }
    }

    public sealed class RepositoryOptions
    {
        public FileRepositoryOptions Files { get; set; } = new();
    }

    public sealed class FileRepositoryOptions
    {
        /// <summary>Folder that stores each user section's domains, queries and function definitions. Relative paths resolve against the current directory.</summary>
        public string? UserData { get; set; }
    }

    public sealed class DbProviderOptions
    {
        /// <summary>Provider name of the default database, for example "SqlServer" or "Sqlite".</summary>
        public string? Provider { get; set; }

        /// <summary>Connection string of the default database. Both <see cref="Provider"/> and this value must be set to connect on startup.</summary>
        public string? ConnectionString { get; set; }
    }

    public sealed class SeedOptions
    {
        public bool Enabled { get; set; }
        public string? DBVersion { get; set; }

        /// <summary>Folder that contains the built-in seed data sets.</summary>
        public string? BasePath { get; set; }

        /// <summary>Each item provisions one database. Scripts from different data sets may create tables with the same name, so they never share a database.</summary>
        public DataSetOptions[]? DataSets { get; set; }

        /// <summary>Names of the data sets whose target is the given connection string. Provider-specific scripts are filtered later.</summary>
        public IReadOnlyList<string> DataSetNamesFor(string connectionString)
            => (DataSets ?? [])
                .Where(dataSet => IsSameTarget(dataSet.ConnectionString, connectionString))
                .Select(dataSet => dataSet.Name!)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();

        public IReadOnlyList<string> AllDataSetNames()
            => (DataSets ?? [])
                .Select(dataSet => dataSet.Name!)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();

        // In-memory SQLite connection strings differ in options but always name the same kind of target, so they match each other.
        private static bool IsSameTarget(string? dataSetConnectionString, string connectionString)
        {
            if (string.IsNullOrWhiteSpace(dataSetConnectionString))
                return false;
            if (string.Equals(dataSetConnectionString.Trim(), connectionString.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;
            return dataSetConnectionString.Contains(":memory:", StringComparison.OrdinalIgnoreCase)
                && connectionString.Contains(":memory:", StringComparison.OrdinalIgnoreCase);
        }
    }

    public sealed class DataSetOptions
    {
        /// <summary>Folder under <see cref="SeedOptions.BasePath"/> that holds the data set's queries and scripts.</summary>
        public string? Name { get; set; }

        /// <summary>Connection string of the database that receives this data set's scripts. The provider is <see cref="DbProviderOptions.Provider"/>.</summary>
        public string? ConnectionString { get; set; }
    }

    public sealed class AnalyticsOptions
    {
        /// <summary>Connection string of the analytics store. Falls back to ConnectionStrings:Analytics. Analytics is disabled when empty.</summary>
        public string? ConnectionString { get; set; }

        public int FlushIntervalSeconds { get; set; } = 60;

        public bool IsEnabled => !string.IsNullOrWhiteSpace(ConnectionString);
    }
}
