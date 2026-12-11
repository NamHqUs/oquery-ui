namespace OQuery.UI.Hosting;

/// <summary>
/// Backend settings. <c>AddOQuery</c> binds the "OQuery" configuration section first, then applies the caller's lambda.
/// The property shape mirrors the configuration keys, so a key such as "OQuery:DataSets:unit-test:Seeds:BasePath" maps to <see cref="DataSetSeedOptions.BasePath"/>.
/// </summary>
public sealed class OQueryOptions
{
    public const string ConfigurationSection = "OQuery";

    /// <summary>When enabled, user data is isolated by a section ID under the UserData folder.</summary>
    public bool MultiTenancy { get; set; } = true;

    public RepositoryOptions Repositories { get; set; } = new();
    public ApiOptions Api { get; set; } = new();

    /// <summary>Data sets keyed by name. Each one is a database, the DBMS that runs its scripts, and the folder with its queries and scripts.</summary>
    public Dictionary<string, DataSetOptions> DataSets { get; set; } = new(StringComparer.OrdinalIgnoreCase);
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
        /// <summary>Folder that stores user data. Relative paths resolve against the current directory.</summary>
        public string? UserData { get; set; }
    }

    public sealed class DataSetOptions
    {
        /// <summary>DBMS that runs this data set's scripts, for example "SqlServer" or "Sqlite". Selects the scripts/*.{Dbms}.sql files.</summary>
        public string? Dbms { get; set; }

        /// <summary>Connection string of the database that receives this data set's scripts.</summary>
        public string? ConnectionString { get; set; }

        public DataSetSeedOptions Seeds { get; set; } = new();
    }

    public sealed class DataSetSeedOptions
    {
        /// <summary>When true, the API runs this data set's scripts once at startup.</summary>
        public bool Enabled { get; set; }

        /// <summary>Folder of the data set. It holds the data set's queries/ and scripts/ folders.</summary>
        public string? BasePath { get; set; }
    }
}
