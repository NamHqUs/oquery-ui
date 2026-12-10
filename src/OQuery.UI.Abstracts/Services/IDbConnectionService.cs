using System.Data;

namespace OQuery.UI.Abstracts.Services;
public interface IDbConnectionService
{
    IDbConnection CreateConnection();
    DatabaseConnectionOptionsDto GetConnectionOptions();

    string? GetCurrentProvider();

    void UpdateDbConnection(string provider, string connectionString);
    void Disconnect();
}

public sealed record DatabaseConnectionOptionsDto(IReadOnlyList<string> Providers);

/// <summary>A configured ConnectionStrings entry. It carries the name, the matched provider and the database name, never the connection string.</summary>
public sealed record ConnectionProfileDto(string Name, string? Provider, string Database);
