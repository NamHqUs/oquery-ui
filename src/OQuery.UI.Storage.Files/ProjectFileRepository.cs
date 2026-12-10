using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Repositories;
using OQuery.UI.Storage.Files.FileStorage;
using System.Security.Cryptography;
using System.Text.Json;

namespace OQuery.UI.Storage.Files;

/// <summary>
/// Stores each project in <c>projects/{projectId}</c>: <c>project.json</c>, <c>SqlDomains/{domainId}.json</c> for SQL-mode domains,
/// and <c>oQueryDomains/{domainId}.json</c> for oQuery-mode domains. A domain is identified by its mode and ID together,
/// so both folders may hold a domain named <c>main</c>. Files in any other layout are not read.
/// </summary>
public sealed class ProjectFileRepository(FilePathResolver filePathResolver) : IProjectRepository
{
    private const string PROJECT_FILE = "project.json";
    private const string SQL_DOMAINS_FOLDER = "SqlDomains";
    private const string OQUERY_DOMAINS_FOLDER = "oQueryDomains";
    private const string ID_CHARACTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    private static readonly JsonSerializerOptions WriteOptions = new() { WriteIndented = true };

    public IReadOnlyList<ProjectFileDto> GetAll(string userSectionId)
    {
        var root = filePathResolver.GetProjectsFolder(userSectionId);
        if (!Directory.Exists(root))
            return [];

        return Directory.EnumerateDirectories(root)
            .Select(dir => Path.Combine(dir, PROJECT_FILE))
            .Where(File.Exists)
            .Select(ReadProject)
            .OrderBy(project => project.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    public ProjectFileDto? Get(string userSectionId, string projectId)
    {
        var path = Path.Combine(ProjectFolder(userSectionId, projectId), PROJECT_FILE);
        return File.Exists(path) ? ReadProject(path) : null;
    }

    public string CreateId(string userSectionId)
    {
        string id;
        do
        {
            id = RandomNumberGenerator.GetString(ID_CHARACTERS, 8);
        }
        while (Directory.Exists(ProjectFolder(userSectionId, id)));

        return id;
    }

    public void Save(string userSectionId, ProjectFileDto project)
    {
        ArgumentNullException.ThrowIfNull(project);
        if (string.IsNullOrWhiteSpace(project.Name))
            throw new ArgumentException("Project name is required.", nameof(project));
        if (GetAll(userSectionId).Any(existing =>
            !existing.Id.Equals(project.Id, StringComparison.OrdinalIgnoreCase)
            && existing.Name.Equals(project.Name, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException($"A project named '{project.Name}' already exists.");

        var folder = ProjectFolder(userSectionId, project.Id);
        Directory.CreateDirectory(folder);
        WriteJson(Path.Combine(folder, PROJECT_FILE), project with { LastUpdatedAt = null });
    }

    public bool Delete(string userSectionId, string projectId)
    {
        var folder = ProjectFolder(userSectionId, projectId);
        if (!Directory.Exists(folder))
            return false;

        Directory.Delete(folder, recursive: true);
        return true;
    }

    public IReadOnlyList<DomainDto> GetDomains(string userSectionId, string projectId)
        => ReadDomains(DomainFolder(userSectionId, projectId, DomainDto.SqlMode), DomainDto.SqlMode)
            .Concat(ReadDomains(DomainFolder(userSectionId, projectId, DomainDto.OQueryMode), DomainDto.OQueryMode))
            .ToArray();

    public DomainDto? GetDomain(string userSectionId, string projectId, string mode, string domainId)
    {
        var path = DomainPath(userSectionId, projectId, mode, domainId);
        return File.Exists(path) ? ReadDomain(path, NormalizeMode(mode)) : null;
    }

    public void SaveDomain(string userSectionId, string projectId, DomainDto domain)
    {
        ArgumentNullException.ThrowIfNull(domain);
        var path = DomainPath(userSectionId, projectId, domain.Mode, domain.Id);
        var stored = new DomainDto
        {
            Id = domain.Id,
            Name = domain.Name,
            Description = domain.Description,
            Mode = NormalizeMode(domain.Mode),
            Entities = domain.Entities,
            Relations = domain.Relations,
        };
        var json = JsonSerializer.Serialize(stored, WriteOptions);
        // Skip the write when the file already holds identical content, so unchanged domains are not rewritten.
        if (File.Exists(path) && File.ReadAllText(path) == json)
            return;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, json);
    }

    public bool DeleteDomain(string userSectionId, string projectId, string mode, string domainId)
    {
        var path = DomainPath(userSectionId, projectId, mode, domainId);
        if (!File.Exists(path))
            return false;

        File.Delete(path);
        return true;
    }

    private string ProjectFolder(string userSectionId, string projectId)
        => Path.Combine(filePathResolver.GetProjectsFolder(userSectionId), ValidFileName(projectId, "Project ID"));

    private string DomainFolder(string userSectionId, string projectId, string mode)
        => Path.Combine(ProjectFolder(userSectionId, projectId),
            NormalizeMode(mode) == DomainDto.SqlMode ? SQL_DOMAINS_FOLDER : OQUERY_DOMAINS_FOLDER);

    private string DomainPath(string userSectionId, string projectId, string mode, string domainId)
        => Path.Combine(DomainFolder(userSectionId, projectId, mode), $"{ValidFileName(domainId, "Domain ID")}.json");

    private static string NormalizeMode(string? mode)
        => string.Equals(mode, DomainDto.SqlMode, StringComparison.OrdinalIgnoreCase) ? DomainDto.SqlMode : DomainDto.OQueryMode;

    private static IEnumerable<DomainDto> ReadDomains(string folder, string mode)
    {
        if (!Directory.Exists(folder))
            return [];

        return Directory.EnumerateFiles(folder, "*.json")
            .OrderBy(Path.GetFileName, StringComparer.OrdinalIgnoreCase)
            .Select(path => ReadDomain(path, mode))
            .ToArray();
    }

    private static string ValidFileName(string value, string label)
    {
        if (string.IsNullOrWhiteSpace(value) || Path.GetFileName(value) != value)
            throw new ArgumentException($"{label} is not a valid folder or file name.", nameof(value));
        return value;
    }

    private static ProjectFileDto ReadProject(string path)
    {
        var project = ReadOptional<ProjectFileDto>(path)
            ?? throw new InvalidDataException($"Project file '{path}' is missing.");
        return project with { LastUpdatedAt = LastWriteTime(Path.GetDirectoryName(path)!) };
    }

    /// <summary>
    /// The newest write time of the folder and everything under it. Covering folders catches deleted files,
    /// because removing an entry updates its parent folder's write time.
    /// </summary>
    private static DateTimeOffset LastWriteTime(string folder)
    {
        var root = new DirectoryInfo(folder);
        var newest = root.LastWriteTimeUtc;
        foreach (var entry in root.EnumerateFileSystemInfos("*", SearchOption.AllDirectories))
            if (entry.LastWriteTimeUtc > newest)
                newest = entry.LastWriteTimeUtc;
        return new DateTimeOffset(newest, TimeSpan.Zero);
    }

    /// <summary>The folder decides the mode, so a domain's file name and location always agree with its mode.</summary>
    private static DomainDto ReadDomain(string path, string mode)
    {
        var domain = ReadOptional<DomainDto>(path)
            ?? throw new InvalidDataException($"Domain file '{path}' is missing.");
        if (string.IsNullOrWhiteSpace(domain.Id))
            domain.Id = Path.GetFileNameWithoutExtension(path);
        domain.Mode = mode;
        return domain;
    }

    private static T? ReadOptional<T>(string path) where T : class
    {
        if (!File.Exists(path))
            return null;
        return JsonSerializer.Deserialize<T>(File.ReadAllText(path))
            ?? throw new InvalidDataException($"Failed to deserialize '{path}'.");
    }

    private static void WriteJson<T>(string path, T value)
        => File.WriteAllText(path, JsonSerializer.Serialize(value, WriteOptions));

}
