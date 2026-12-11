using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using OQuery;

// Usage:
//   harvest  <dataset-root> <out.jsonl>            Build candidates from saved queries (rawText).
//   validate <data-storage-root> <in.jsonl> <out.jsonl>
//                                                  Run each candidate through the real engine.
//   check    <domain.json>                         Read OQuery text from stdin, print one JSON result line.
// A candidate is valid only if QueryOqr(text).ToSql() succeeds against its domain metadata.

var jsonOptions = new JsonSerializerOptions
{
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    PropertyNameCaseInsensitive = true,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
};


if (args.Length == 3 && args[0] == "harvest")
    return Harvest(args[1], args[2]);

if (args.Length == 4 && args[0] == "validate")
    return Validate(args[1], args[2], args[3]);

if (args.Length == 2 && args[0] == "check")
    return CheckStdin(args[1]);

Console.Error.WriteLine("usage: harvest <dataset-root> <out.jsonl> | validate <data-storage-root> <in.jsonl> <out.jsonl> | check <domain.json> (OQuery text on stdin)");
return 2;

// Reads one OQuery statement from stdin (UTF-8) and prints {"valid","error","sql"} as one JSON line.
int CheckStdin(string domainPath)
{
    Console.InputEncoding = Encoding.UTF8;
    Console.OutputEncoding = new UTF8Encoding(false);
    var oquery = Console.In.ReadToEnd();
    var result = Check(CreateEngine(domainPath), oquery);
    Console.WriteLine(JsonSerializer.Serialize(result, jsonOptions));
    return 0;
}

int Harvest(string datasetRoot, string outPath)
{
    var datasetName = Path.GetFileName(Path.GetFullPath(datasetRoot).TrimEnd('\\', '/'));
    var domainPathById = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    foreach (var file in Directory.GetFiles(Path.Combine(datasetRoot, "domains"), "*.json"))
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(file));
        if (doc.RootElement.TryGetProperty("Id", out var id) && id.ValueKind == JsonValueKind.String)
            domainPathById[id.GetString()!] = $"{datasetName}/domains/{Path.GetFileName(file)}";
    }

    var written = 0;
    var skipped = 0;
    using var writer = new StreamWriter(outPath, false, new UTF8Encoding(false));
    foreach (var file in Directory.GetFiles(Path.Combine(datasetRoot, "queries"), "*.json"))
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(file));
        var root = doc.RootElement;
        var rawText = root.TryGetProperty("rawText", out var raw) ? raw.GetString() : null;
        var domainId = root.TryGetProperty("domainId", out var did) ? did.GetString() : null;

        if (string.IsNullOrWhiteSpace(rawText) || domainId is null || !domainPathById.TryGetValue(domainId, out var domainPath))
        {
            skipped++;
            continue;
        }

        var candidate = new Candidate(ExtractQuestion(rawText), NormalizeOrderKeyword(rawText), domainPath, "saved-query");
        writer.WriteLine(JsonSerializer.Serialize(candidate, jsonOptions));
        written++;
    }

    Console.WriteLine($"harvested={written} skipped={skipped} output={outPath}");
    return 0;
}

int Validate(string dataRoot, string inPath, string outPath)
{
    // Engines are metadata-only (no database connection), so they hold no resources to dispose.
    var engines = new Dictionary<string, OQueryEngine>(StringComparer.OrdinalIgnoreCase);
    var total = 0;
    var valid = 0;
    using var writer = new StreamWriter(outPath, false, new UTF8Encoding(false));
    foreach (var line in File.ReadLines(inPath))
    {
        if (string.IsNullOrWhiteSpace(line))
            continue;

        var candidate = JsonSerializer.Deserialize<Candidate>(line, jsonOptions)
            ?? throw new InvalidDataException($"Bad candidate line: {line}");

        if (!engines.TryGetValue(candidate.Domain, out var engine))
        {
            engine = CreateEngine(Path.Combine(dataRoot, candidate.Domain));
            engines[candidate.Domain] = engine;
        }

        var result = Check(engine, candidate.Oquery);
        total++;
        if (result.Valid)
            valid++;

        writer.WriteLine(JsonSerializer.Serialize(
            candidate with { Valid = result.Valid, Error = result.Error, Sql = result.Sql },
            jsonOptions));
    }

    Console.WriteLine($"validated={total} valid={valid} invalid={total - valid} output={outPath}");
    return 0;
}

static CheckResult Check(OQueryEngine engine, string oquery)
{
    try
    {
        var sql = engine.QueryOqr(oquery).ToSql().CommandText;
        return new CheckResult(true, null, sql);
    }
    catch (Exception exception)
    {
        return new CheckResult(false, exception.Message, null);
    }
}

// Mirrors the domain loader used by the OQuery unit tests (NorthStarDomainTests.LoadDomain).
static OQueryEngine CreateEngine(string domainPath)
{
    var entities = LoadDomain(domainPath)
        .Select(entity => entity with { DbSchema = null })
        .ToList();

    var dialect = new SqliteDialect();
    return new OQueryEngine(null!, new MetadataProvider(entities), new FunctionProvider(dialect), dialect);
}

static List<Entity> LoadDomain(string path)
{
    var domain = JsonSerializer.Deserialize<DomainFile>(File.ReadAllText(path), DomainJson.Options)
        ?? throw new InvalidDataException($"Domain file '{path}' is empty.");

    var entities = domain.Entities.ToDictionary(
        entity => entity.Name,
        entity => new Entity(
            entity.Name,
            entity.Fields.Select(field => new Field(field.Name, field.DbColumn, field.DataType, field.IsRawSql)).ToList(),
            entity.DbSchema,
            entity.DbTable ?? entity.RawSql,
            [],
            entity.IsRawSql),
        StringComparer.OrdinalIgnoreCase);

    foreach (var relation in domain.Relations)
    {
        if (!entities.TryGetValue(relation.SourceEntity, out var source)
            || !entities.TryGetValue(relation.TargetEntity, out var target))
            continue;

        source.Relations?.Add(new Relation(
            relation.SourceRelationName,
            relation.TargetEntity,
            RelationType.Lookup,
            relation.SourceFields.Zip(relation.TargetFields, (sourceField, targetField) => new RelationItem(sourceField, targetField)).ToList()));
        target.Relations?.Add(new Relation(
            relation.TargetRelationName,
            relation.SourceEntity,
            RelationType.Collection,
            relation.TargetFields.Zip(relation.SourceFields, (targetField, sourceField) => new RelationItem(targetField, sourceField)).ToList()));
    }

    return entities.Values.ToList();
}

// The parser rejects a bare "Order X" clause and requires "Order By X" (see StatementTextParser clause keywords).
static string NormalizeOrderKeyword(string text)
    => Regex.Replace(text, @"(?im)^(\s*)Order\s+(?!By\b)", "$1Order By ");

// The question is the first "#" comment line, without the "Question:" label.
static string ExtractQuestion(string rawText)
{
    foreach (var line in rawText.Split('\n'))
    {
        var text = line.Trim();
        if (!text.StartsWith('#'))
            break;

        text = text.TrimStart('#').Trim();
        if (text.Length == 0 || text.StartsWith("____") || text.StartsWith("Answer:", StringComparison.OrdinalIgnoreCase))
            continue;

        if (text.StartsWith("Question:", StringComparison.OrdinalIgnoreCase))
            text = text["Question:".Length..].Trim();

        return text;
    }

    return string.Empty;
}

internal static class DomainJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() },
    };
}

internal sealed record Candidate(
    string Question,
    string Oquery,
    string Domain,
    string Source,
    bool? Valid = null,
    string? Error = null,
    string? Sql = null);

internal sealed record CheckResult(bool Valid, string? Error, string? Sql);

internal sealed class DomainFile
{
    public string Id { get; set; } = string.Empty;
    public List<EntityFile> Entities { get; set; } = [];
    public List<RelationFile> Relations { get; set; } = [];
}

internal sealed class EntityFile
{
    public string Name { get; set; } = string.Empty;
    public string? DbSchema { get; set; }
    public string? DbTable { get; set; }
    public string? RawSql { get; set; }
    public bool IsRawSql { get; set; }
    public List<FieldFile> Fields { get; set; } = [];
}

internal sealed class FieldFile
{
    public string Name { get; set; } = string.Empty;
    public string? DbColumn { get; set; }
    public DataType DataType { get; set; }
    public bool IsRawSql { get; set; }
}

internal sealed class RelationFile
{
    public string SourceEntity { get; set; } = string.Empty;
    public string TargetEntity { get; set; } = string.Empty;
    public string SourceRelationName { get; set; } = string.Empty;
    public string TargetRelationName { get; set; } = string.Empty;
    public List<string> SourceFields { get; set; } = [];
    public List<string> TargetFields { get; set; } = [];
}
