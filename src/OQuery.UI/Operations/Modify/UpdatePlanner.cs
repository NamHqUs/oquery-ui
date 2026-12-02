using OQuery.Operations.Common;

namespace OQuery.Operations.Modify;

/// <summary>
/// Compiles an Update into one <c>UPDATE</c> per target entity. Each statement changes the target rows whose keys
/// match the selection, and the keys come from the engine's own query, so Where, joins and contexts behave as in reads.
/// </summary>
internal static class UpdatePlanner
{
    private const string KeyAliasPrefix = "k";
    private const string KeySubqueryAlias = "__keys";

    public static IReadOnlyList<ModifyPlan> Compile(
        OQueryEngine engine,
        IMetadataProvider metaProvider,
        ISqlDialect dialect,
        QueryStatement selection,
        IReadOnlyDictionary<string, object?> values,
        Func<IEntity, IReadOnlyList<string>?> primaryKeys)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(metaProvider);
        ArgumentNullException.ThrowIfNull(dialect);
        ArgumentNullException.ThrowIfNull(selection);
        ArgumentNullException.ThrowIfNull(values);

        if (values.Count == 0)
            throw new ArgumentException("Update requires at least one field value.", nameof(values));

        var root = metaProvider.GetEntity(selection.Entity);
        return OperationTarget.ResolveAll(metaProvider, root, values.Keys.ToArray(), primaryKeys)
            .Select(target => CompileTarget(engine, metaProvider, dialect, selection, target, values))
            .ToArray();
    }

    private static ModifyPlan CompileTarget(
        OQueryEngine engine,
        IMetadataProvider metaProvider,
        ISqlDialect dialect,
        QueryStatement selection,
        OperationTarget target,
        IReadOnlyDictionary<string, object?> values)
    {
        var keySelect = new QueryStatement(selection.Entity)
        {
            Projections = target.KeyPaths
                .Select((path, index) => new ProjectionDefinition(path, KeyAlias(index)))
                .ToList(),
            Filter = selection.Filter,
            Joins = selection.Joins,
            Contexts = selection.Contexts
        };
        var keyQuery = engine.Query(keySelect).ToSql();
        var keySql = BareSql(dialect, keyQuery.CommandText, keyQuery.Parameters);

        var table = dialect.RenderTable((Entity)target.Entity);
        var keyAlias = dialect.QuoteIdentifier(KeySubqueryAlias);
        var keyMatch = target.KeyFields.Select((keyField, index) =>
            $"{keyAlias}.{dialect.QuoteIdentifier(KeyAlias(index))} = " +
            $"{table}.{dialect.QuoteIdentifier(ColumnName(metaProvider.GetField(target.Entity, keyField)))}");

        var parameters = new List<SqlParameter>(keyQuery.Parameters);
        var assignments = new List<string>();
        foreach (var (path, value) in values.Where(pair => target.Fields.ContainsKey(pair.Key)))
        {
            var name = $"@u{parameters.Count}";
            assignments.Add($"{dialect.QuoteIdentifier(ColumnName(target.Fields[path]))} = {name}");
            parameters.Add(new SqlParameter(name, value));
        }

        var statement = $"UPDATE {table} SET {string.Join(", ", assignments)} " +
            $"WHERE EXISTS (SELECT 1 FROM ({keySql}) {keyAlias} " +
            $"WHERE {string.Join(" AND ", keyMatch)})";

        return new ModifyPlan(
            target.Entity.Name,
            statement,
            parameters,
            ConfirmationReasons(selection, target));
    }

    // Confirmation is structural, not based on a row count: a write without a Where can change every row of its
    // target, and a collection relation changes rows under each matched parent.
    private static IReadOnlyList<string> ConfirmationReasons(QueryStatement selection, OperationTarget target)
    {
        var reasons = new List<string>();
        if (selection.Filter is null)
            reasons.Add($"No Where clause: every row of '{target.Entity.Name}' will be updated.");
        if (target.IsCollection)
            reasons.Add($"'{target.RelationPath}' is a collection relation: each matched parent updates all of its related '{target.Entity.Name}' rows.");
        return reasons;
    }

    // The engine renders parameters into its SQL text: SQL Server prepends a DECLARE block, other dialects append a
    // parameter comment that would swallow the closing parenthesis. A subquery needs only the SELECT, with the
    // parameters bound once, so the dialect's rendering is removed. A marker rendered with the same parameters
    // reveals the exact prefix and suffix to strip.
    private static string BareSql(ISqlDialect dialect, string renderedText, IReadOnlyList<SqlParameter> parameters)
    {
        const string marker = "\u0001";
        var values = parameters.Select(parameter => (parameter.Name, parameter.Value)).ToArray();
        var wrapped = dialect.RenderQueryWithParameters(marker, values);
        var markerIndex = wrapped.IndexOf(marker, StringComparison.Ordinal);
        var prefix = wrapped[..markerIndex];
        var suffix = wrapped[(markerIndex + marker.Length)..];
        return renderedText[prefix.Length..^suffix.Length];
    }

    private static string KeyAlias(int index) => $"{KeyAliasPrefix}{index}";

    private static string ColumnName(Field field) => field.DbColumn ?? field.Name;
}
