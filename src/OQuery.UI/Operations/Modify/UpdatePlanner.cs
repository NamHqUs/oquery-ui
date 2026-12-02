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
    private const string ParameterMarker = "\n-- Parameters: ";

    public static IReadOnlyList<ModifyPlan> Compile(
        OQueryEngine engine,
        IMetadataProvider metaProvider,
        ISqlDialect dialect,
        QueryDefinition selection,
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
        QueryDefinition selection,
        OperationTarget target,
        IReadOnlyDictionary<string, object?> values)
    {
        var keySelect = new QueryDefinition(selection.Entity)
        {
            Projections = target.KeyPaths
                .Select((path, index) => new ProjectionDefinition(path, KeyAlias(index)))
                .ToList(),
            Filter = selection.Filter,
            Joins = selection.Joins,
            Contexts = selection.Contexts
        };
        var keyQuery = engine.Query(keySelect).ToSql();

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
            $"WHERE EXISTS (SELECT 1 FROM ({StripParameterComment(keyQuery.CommandText)}) {keyAlias} " +
            $"WHERE {string.Join(" AND ", keyMatch)})";

        return new ModifyPlan(
            target.Entity.Name,
            statement,
            parameters,
            ConfirmationReasons(selection, target));
    }

    // Confirmation is structural, not based on a row count: a write without a Where can change every row of its
    // target, and a collection relation changes rows under each matched parent.
    private static IReadOnlyList<string> ConfirmationReasons(QueryDefinition selection, OperationTarget target)
    {
        var reasons = new List<string>();
        if (selection.Filter is null)
            reasons.Add($"No Where clause: every row of '{target.Entity.Name}' will be updated.");
        if (target.IsCollection)
            reasons.Add($"'{target.RelationPath}' is a collection relation: each matched parent updates all of its related '{target.Entity.Name}' rows.");
        return reasons;
    }

    // The engine appends a parameter listing as a SQL comment; it would swallow the closing parenthesis of the subquery.
    private static string StripParameterComment(string commandText)
    {
        var index = commandText.IndexOf(ParameterMarker, StringComparison.Ordinal);
        return index < 0 ? commandText : commandText[..index];
    }

    private static string KeyAlias(int index) => $"{KeyAliasPrefix}{index}";

    private static string ColumnName(Field field) => field.DbColumn ?? field.Name;
}
