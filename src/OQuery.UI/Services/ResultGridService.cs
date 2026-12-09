using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Text.Json;
using OQuery;
using OQuery.Database;
using OQuery.Operations.Modify;
using OQuery.QueryDefinitions.Parsers;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;
using OQuery.UI.Parsing;

namespace OQuery.UI.Services;

public sealed class ResultGridService(
    IDbConnectionService connectionService,
    IProjectService projectService,
    IDatabaseService databaseService,
    IDynamicQueryService dynamicQueryService,
    ILogger<ResultGridService> logger) : IResultGridService
{
    public Task<ResultGridUpdateResponse> UpdateAsync(ResultGridUpdateRequest request, CancellationToken cancellationToken)
    {
        var context = Resolve(request.ProjectId, request.DomainId, request.EntityName);
        if (request.Rows.Count == 0)
            throw new ResultGridValidationException("At least one row is required.");
        if (request.Rows.Any(row => row.Values.Count == 0))
            throw new ResultGridValidationException("At least one projected cell is required.");
        // One OQuery Update per changed row. Each statement selects its row by key and relation keys; all statements share one transaction.
        var statements = request.Rows
            .Select(row => QueryDefinitionOQueryParser.ParseUpdate(BuildUpdateText(context, row)))
            .ToList();

        try
        {
            dynamicQueryService.ExecuteUpdateBatch(statements, request.ProjectId, request.DomainId, affected =>
            {
                if (affected.Any(count => count == 0))
                    throw new ResultGridConcurrencyException("One or more rows changed or were deleted. No changes were committed.");
            });
        }
        catch (UpdateConfirmationRequiredException exception)
        {
            throw new ResultGridValidationException(exception.Message);
        }

        logger.LogInformation("Updated {UpdatedRows} result-grid rows for entity {EntityName}.", request.Rows.Count, request.EntityName);
        return Task.FromResult(new ResultGridUpdateResponse(request.Rows.Count));
    }

    public DeleteResultPreview PreviewDelete(DeleteStament request)
    {
        using var connection = connectionService.CreateConnection();
        connection.Open();
        var plan = BuildCascadePlan(request, connection, null);
        return new DeleteResultPreview(
            plan.Entities.Select(entity => new DeleteResultEntity(
                entity.Entity.Name,
                entity.Rows.Count,
                entity.Entity.Fields.Select(field => field.Name).ToList())).ToList(),
            plan.Entities.Sum(entity => entity.Rows.Count),
            plan.Roots.Select(ToTreeNode).ToList());
    }

    private static DeleteResultNode ToTreeNode(CascadeNode node)
        => new(RecordKey(node.Entity, node.Row), node.Entity.Entity.Name, node.Relation, ToKey(node.Entity, node.Row),
            ToValues(node.Entity, node.Row), node.Status, node.Children.Select(ToTreeNode).ToList());

    public async Task<DeleteResultResponse> DeleteAsync(DeleteStament request, CancellationToken cancellationToken)
    {
        using var connection = connectionService.CreateConnection();
        connection.Open();
        using var transaction = connection.BeginTransaction();
        try
        {
            // The cascade is read inside the transaction, so the rows deleted are the rows read at that moment.
            var plan = BuildCascadePlan(request, connection, transaction);
            var deleted = 0;
            foreach (var entity in plan.DeleteOrder)
                foreach (var batch in entity.Rows.Chunk(BatchSize(entity.KeyColumns.Count)))
                {
                    using var command = connection.CreateCommand();
                    command.Transaction = transaction;
                    command.CommandText = $"DELETE FROM {QuoteTable(plan.Dialect, entity.Table)} WHERE " +
                        BuildTuplePredicate(command, plan.Dialect, entity.KeyColumns, batch.Select(row => row.Key.ToArray()));
                    deleted += await ExecuteNonQueryAsync(command, cancellationToken);
                }
            transaction.Commit();
            logger.LogInformation("Deleted {DeletedRows} result-grid records for entity {EntityName}.", deleted, request.EntityName);
            return new DeleteResultResponse(deleted);
        }
        catch
        {
            try { transaction.Rollback(); } catch { }
            throw;
        }
    }

    private Context Resolve(string projectId, string domainId, string entityName)
    {
        var domain = projectService.GetDomain(projectId, domainId);
        var entity = domain.Entities.FirstOrDefault(item => string.Equals(item.Name, entityName, StringComparison.OrdinalIgnoreCase))
            ?? throw new ResultGridValidationException($"Entity '{entityName}' is not in the selected domain.");
        if (entity.IsRawSql || string.IsNullOrWhiteSpace(entity.DbTable))
            throw new ResultGridValidationException($"Entity '{entityName}' is not updateable because it has no physical table.");
        var table = FindTable(databaseService.GetDatabaseSchema(), entity);
        foreach (var relation in domain.Relations)
        {
            var source = domain.Entities.FirstOrDefault(item => string.Equals(item.Name, relation.SourceEntity, StringComparison.OrdinalIgnoreCase));
            var target = domain.Entities.FirstOrDefault(item => string.Equals(item.Name, relation.TargetEntity, StringComparison.OrdinalIgnoreCase));
            if (source is null || target is null || relation.SourceFields.Count != relation.TargetFields.Count ||
                relation.SourceFields.Count == 0 ||
                relation.SourceFields.Any(column => !source.Fields.Any(field => string.Equals(field.DbColumn ?? field.Name, column, StringComparison.OrdinalIgnoreCase))) ||
                relation.TargetFields.Any(column => !target.Fields.Any(field => string.Equals(field.DbColumn ?? field.Name, column, StringComparison.OrdinalIgnoreCase))))
                throw new ResultGridValidationException($"Relation '{relation.SourceRelationName}' is not valid for cascade traversal.");
        }
        return new Context(domain, entity, table, SqlDialectFactory.ForProvider(connectionService.GetCurrentProvider()
            ?? throw new ResultGridValidationException("A database provider is not configured.")),
            projectService.ResolveMetadata(projectId, domainId));
    }

    private static IReadOnlyList<ValidatedColumn> ValidateColumns(Context context, IEnumerable<string> names, string label)
    {
        var result = new List<ValidatedColumn>();
        foreach (var name in names)
        {
            var field = context.Entity.Fields.FirstOrDefault(item => string.Equals(item.Name, name, StringComparison.OrdinalIgnoreCase))
                ?? throw new ResultGridValidationException($"{label} '{name}' is not projected by the entity metadata.");
            var databaseName = field.DbColumn ?? field.Name;
            var databaseColumn = context.Table.Columns.FirstOrDefault(item => string.Equals(item.Name, databaseName, StringComparison.OrdinalIgnoreCase))
                ?? throw new ResultGridValidationException($"Column '{name}' is not present in database metadata.");
            if (result.Any(item => string.Equals(item.DatabaseName, databaseColumn.Name, StringComparison.OrdinalIgnoreCase)))
                throw new ResultGridValidationException($"Column '{name}' is specified more than once.");
            result.Add(new ValidatedColumn(field.Name, databaseColumn.Name, field.DataType, databaseColumn.IsNullable));
        }
        return result;
    }

    private static IReadOnlyList<ValidatedColumn> ValidateKeyColumns(Context context, IEnumerable<string> names)
    {
        var columns = ValidateColumns(context, names, "Key column");
        var primaryKeys = context.Table.Columns.Where(column => column.IsPrimaryKey).ToArray();
        if (primaryKeys.Length == 0)
            throw new ResultGridValidationException($"Table '{context.Table.Name}' has no primary-key metadata.");
        if (columns.Count != primaryKeys.Length ||
            primaryKeys.Any(primary => !columns.Any(column => string.Equals(column.DatabaseName, primary.Name, StringComparison.OrdinalIgnoreCase))))
            throw new ResultGridValidationException("Every selected row must provide exactly the database primary-key columns.");
        return columns;
    }

    private static string BuildRootPredicate(Context context, IReadOnlyList<ValidatedColumn> keys,
        IReadOnlyList<IReadOnlyDictionary<string, JsonElement?>> rows)
        => string.Join(" OR ", rows.Select((_, rowIndex) =>
            "(" + string.Join(" AND ", keys.Select((key, keyIndex) =>
                $"{context.Dialect.QuoteIdentifier(key.DatabaseName)} = @root_{rowIndex}_{keyIndex}")) + ")"));

    // Builds "User:/Where .../Update .../<assignments>" for one row. The Where selects the row by its keys and the
    // foreign keys of every related entity the row edits. Root columns are assigned by name; related columns by Relation.Field.
    private static string BuildUpdateText(Context context, ResultGridUpdateRow row)
    {
        var keys = ValidateKeyColumns(context, row.KeyValues.Keys);
        var assignments = row.Values.Keys.Select(name => ResolveAssignment(context, name)).ToList();

        var where = keys.Select(key => $"{key.Name} = {Literal(key, row.KeyValues[key.Name])}").ToList();
        foreach (var relation in assignments.Where(item => item.Relation is not null).Select(item => item.Relation!).Distinct())
        {
            foreach (var foreignKeyColumn in relation.ForeignKeys)
            {
                var foreignKey = context.Entity.Fields.First(field =>
                    string.Equals(field.DbColumn ?? field.Name, foreignKeyColumn, StringComparison.OrdinalIgnoreCase));
                if (!row.RowValues.TryGetValue(foreignKey.Name, out var foreignValue) || IsEmpty(foreignValue))
                    throw new ResultGridValidationException(
                        $"Related cells of '{relation.RelationName}' cannot be saved because this row has no '{foreignKey.Name}'.");
                where.Add($"{foreignKey.Name} = {Literal(new ValidatedColumn(foreignKey.Name, foreignKey.DbColumn ?? foreignKey.Name, foreignKey.DataType, false), foreignValue)}");
            }
        }

        // Clause and assignment lines are indented: an unindented line containing ':' is read as a header, and a datetime literal contains ':'.
        // Clause and assignment lines are indented: an unindented line containing ':' is read as a header, and a datetime literal contains ':'.
        var lines = new List<string> { $"{context.Entity.Name}:", $"  Where {string.Join(" and ", where.Distinct())}", "  Update" };
        lines.AddRange(assignments.Select(item => $"  {item.Path} = {Literal(item.Column, row.Values[item.Name])}"));
        return string.Join("\n", lines);
    }

    private static (string Name, string Path, ValidatedColumn Column, LookupRelation? Relation) ResolveAssignment(Context context, string name)
    {
        var dot = name.IndexOf('.');
        if (dot < 0)
        {
            var column = ValidateColumns(context, [name], "Projected column")[0];
            return (name, column.Name, column, null);
        }

        var relationName = name[..dot];
        var relation = FindLookupRelation(context, relationName)
            ?? throw new ResultGridValidationException(
                $"Relation '{relationName}' is not a lookup relation of entity '{context.Entity.Name}'. Only lookup (many-to-one) cells can be saved.");
        var target = context.Domain.Entities.First(item => string.Equals(item.Name, relation.ReferencedEntity, StringComparison.OrdinalIgnoreCase));
        var fieldName = name[(dot + 1)..];
        var field = target.Fields.FirstOrDefault(item => string.Equals(item.Name, fieldName, StringComparison.OrdinalIgnoreCase))
            ?? throw new ResultGridValidationException($"Projected column '{name}' is not a field of entity '{target.Name}'.");
        return ($"{relationName}.{field.Name}", $"{relationName}.{field.Name}", new ValidatedColumn(field.Name, field.DbColumn ?? field.Name, field.DataType, true), relation);
    }

    // The lookup is the foreign-key holder's relation of type Lookup, as classified by ProjectMetadataResolver.
    private static LookupRelation? FindLookupRelation(Context context, string relationName)
    {
        var relation = context.Metadata.First(entity => string.Equals(entity.Name, context.Entity.Name, StringComparison.OrdinalIgnoreCase))
            .Relations!.FirstOrDefault(item => item.Type == RelationType.Lookup &&
                string.Equals(item.Name, relationName, StringComparison.OrdinalIgnoreCase));
        return relation is null
            ? null
            : new LookupRelation(relation.Name, relation.RefEntity,
                relation.RefKeys.Select(key => key.DbColumn).ToList(), relation.RefKeys.Select(key => key.RefDbColumn).ToList());
    }

    // OQuery literal: numbers and booleans bare, text in angle brackets, null bare. Text containing '>' or a line break would break the statement text.
    private static string Literal(ValidatedColumn column, JsonElement? value)
    {
        if (IsEmpty(value))
        {
            if (!column.Nullable)
                throw new ResultGridValidationException($"Column '{column.Name}' is not nullable.");
            return "null";
        }

        var text = value!.Value.ValueKind == JsonValueKind.String ? value.Value.GetString()! : value.Value.ToString();
        if (text.IndexOfAny(['>', '\r', '\n']) >= 0)
            throw new ResultGridValidationException($"Value for column '{column.Name}' cannot contain '>' or line breaks.");
        return column.DataType switch
        {
            DataType.Number when decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var number)
                => number.ToString(CultureInfo.InvariantCulture),
            DataType.Boolean when bool.TryParse(text, out var boolean) => boolean ? "true" : "false",
            DataType.Number or DataType.Boolean
                => throw new ResultGridValidationException($"Value for column '{column.Name}' has the wrong type."),
            _ => $"<{text}>"
        };
    }

    private static bool IsEmpty(JsonElement? value)
        => value is null || value.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined ||
           (value.Value.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(value.Value.GetString()));

    // Reads the cascade from real rows. Each record is visited once, keyed by its primary key, so a relation cycle
    // terminates when no new record is found. Entities are returned root first; DeleteOrder lists children before parents.
    private CascadePlan BuildCascadePlan(DeleteStament request, IDbConnection connection, IDbTransaction? transaction)
    {
        var context = Resolve(request.ProjectId, request.DomainId, request.EntityName);
        if (request.Rows.Count == 0)
            throw new ResultGridValidationException("At least one row is required.");
        var keys = ValidateKeyColumns(context, request.Rows[0].Keys);
        foreach (var row in request.Rows)
            ValidateKeyColumns(context, row.Keys);
        var schema = databaseService.GetDatabaseSchema();
        // Only collection relations cascade: their rows reference this entity. Lookups point to a parent and are never deleted.
        var edges = context.Metadata
            .SelectMany(entity => entity.Relations!
                .Where(relation => relation.Type == RelationType.Collection)
                .Select(relation => new CascadeEdge(relation.RefEntity,
                    relation.RefKeys.Select(key => key.RefDbColumn).ToList(),
                    entity.Name,
                    relation.RefKeys.Select(key => key.DbColumn).ToList(),
                    relation.Name)))
            .ToList();
        // Dialects with recursive CTEs read the cascade in set statements. The others read it level by level below.
        if (context.Dialect.SupportsRecursiveCte)
            return ReadCascadeBySet(context, connection, transaction, keys, request.Rows, edges, schema);
        var byName = new Dictionary<string, CascadeEntity>(StringComparer.OrdinalIgnoreCase);
        var discovered = new List<CascadeEntity>();

        CascadeEntity Materialize(string entityName) => MaterializeEntity(context, schema, byName, discovered, entityName);

        // Phase 1 reads the closure level by level: one SELECT per relation per level, with all parent values in one IN list.
        // It records each parent-to-child link. Phase 2 walks those links depth-first in memory to build the tree.
        var records = new Dictionary<string, CascadeRecord>(StringComparer.Ordinal);
        var links = new Dictionary<string, List<(string Relation, string ChildKey)>>(StringComparer.Ordinal);

        var root = Materialize(context.Entity.Name);
        var rootKeys = new List<string>();
        var frontier = new List<CascadeRecord>();
        foreach (var row in SelectRows(connection, transaction, context.Dialect, root, command =>
                     {
                         AddRootParameters(command, keys, request.Rows);
                         return BuildRootPredicate(context, keys, request.Rows);
                     }))
        {
            var record = new CascadeRecord(RecordKey(root, row), root, row);
            rootKeys.Add(record.Key);
            if (records.TryAdd(record.Key, record))
            {
                root.Rows.Add(row);
                frontier.Add(record);
            }
        }

        while (frontier.Count > 0)
        {
            var next = new List<CascadeRecord>();
            foreach (var level in frontier.GroupBy(record => record.Entity.Entity.Name, StringComparer.OrdinalIgnoreCase))
            {
                foreach (var edge in edges.Where(item => string.Equals(item.ParentEntity, level.Key, StringComparison.OrdinalIgnoreCase)))
                {
                    var child = Materialize(edge.ChildEntity);
                    // Parents grouped by their key value. A null foreign key matches no child row.
                    var parentsByValue = new Dictionary<string, List<CascadeRecord>>(StringComparer.Ordinal);
                    var values = new List<object?[]>();
                    foreach (var parent in level)
                    {
                        var tuple = edge.ParentColumns.Select(column => parent.Row.Values[column]).ToArray();
                        if (tuple.Any(value => value is null))
                            continue;
                        var identity = MatchIdentity(tuple);
                        if (!parentsByValue.TryGetValue(identity, out var group))
                        {
                            group = [];
                            parentsByValue[identity] = group;
                            values.Add(tuple);
                        }
                        group.Add(parent);
                    }

                    foreach (var chunk in values.Chunk(BatchSize(edge.ChildColumns.Count)))
                    {
                        foreach (var childRow in SelectRows(connection, transaction, context.Dialect, child,
                                     command => BuildTuplePredicate(command, context.Dialect, edge.ChildColumns, chunk)))
                        {
                            var childRecord = new CascadeRecord(RecordKey(child, childRow), child, childRow);
                            if (records.TryAdd(childRecord.Key, childRecord))
                            {
                                child.Rows.Add(childRow);
                                next.Add(childRecord);
                            }
                            var childIdentity = MatchIdentity(edge.ChildColumns.Select(column => childRow.Values[column]).ToArray());
                            if (!parentsByValue.TryGetValue(childIdentity, out var parents))
                                continue;
                            foreach (var parent in parents)
                            {
                                if (!links.TryGetValue(parent.Key, out var parentLinks))
                                {
                                    parentLinks = [];
                                    links[parent.Key] = parentLinks;
                                }
                                parentLinks.Add((edge.RelationName, childRecord.Key));
                            }
                        }
                    }
                }
            }
            frontier = next;
        }

        return ArrangePlan(discovered, byName, records, links, rootKeys, edges, context.Dialect);
    }

    // Builds the tree and the delete order from the records and their parent-to-child links. Both cascade readers end here.
    private static CascadePlan ArrangePlan(IReadOnlyList<CascadeEntity> discovered, IReadOnlyDictionary<string, CascadeEntity> byName,
        IReadOnlyDictionary<string, CascadeRecord> records, IReadOnlyDictionary<string, List<(string Relation, string ChildKey)>> links,
        IReadOnlyList<string> rootKeys, IReadOnlyList<CascadeEdge> edges, ISqlDialect dialect)
    {
        // Three states per record: not yet expanded, on the current path, and finished. A record reached again while
        // finished is a repeat (same record, another path). Reached while on the path, it is a cycle, and its links are not followed.
        var onPath = new HashSet<string>(StringComparer.Ordinal);
        var finished = new HashSet<string>(StringComparer.Ordinal);

        CascadeNode Expand(string key, string? relation)
        {
            var record = records[key];
            if (onPath.Contains(key))
                return new CascadeNode(record.Entity, record.Row, relation, CascadeNodeStatus.Cycle);
            if (finished.Contains(key))
                return new CascadeNode(record.Entity, record.Row, relation, CascadeNodeStatus.Repeated);

            var node = new CascadeNode(record.Entity, record.Row, relation, CascadeNodeStatus.New);
            onPath.Add(key);
            if (links.TryGetValue(key, out var childLinks))
                foreach (var (childRelation, childKey) in childLinks)
                    node.Children.Add(Expand(childKey, childRelation));
            onPath.Remove(key);
            finished.Add(key);
            return node;
        }

        var roots = rootKeys.Select(key => Expand(key, null)).ToList();

        var order = new List<CascadeEntity>();
        var done = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var visiting = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        // A back edge closes a relation cycle. It is skipped here, so the cycle cannot recurse forever.
        void Visit(CascadeEntity entity)
        {
            var name = entity.Entity.Name;
            if (done.Contains(name) || !visiting.Add(name))
                return;
            foreach (var edge in edges.Where(item => string.Equals(item.ParentEntity, name, StringComparison.OrdinalIgnoreCase)))
                if (byName.TryGetValue(edge.ChildEntity, out var child))
                    Visit(child);
            visiting.Remove(name);
            done.Add(name);
            order.Add(entity);
        }
        foreach (var entity in discovered)
            Visit(entity);

        return new CascadePlan(discovered, order, dialect, roots);
    }

    private static CascadeEntity MaterializeEntity(Context context, DatabaseSchema schema, Dictionary<string, CascadeEntity> byName,
        List<CascadeEntity> discovered, string entityName)
    {
        if (byName.TryGetValue(entityName, out var existing))
            return existing;
        var entity = context.Domain.Entities.FirstOrDefault(item => string.Equals(item.Name, entityName, StringComparison.OrdinalIgnoreCase))
            ?? throw new ResultGridValidationException($"Relation references unknown entity '{entityName}'.");
        if (entity.IsRawSql || string.IsNullOrWhiteSpace(entity.DbTable))
            throw new ResultGridValidationException($"Related entity '{entityName}' has no physical table, so its rows cannot be read.");
        var table = FindTable(schema, entity);
        var keyColumns = table.Columns.Where(column => column.IsPrimaryKey).Select(column => column.Name).ToList();
        if (keyColumns.Count == 0)
            throw new ResultGridValidationException($"Table '{table.Name}' has no primary-key metadata, so its related rows cannot be identified.");
        var fields = entity.Fields.Select(field => new CascadeField(field.Name, field.DbColumn ?? field.Name)).ToList();
        var selectColumns = keyColumns.Concat(fields.Select(field => field.DbColumn)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var cascade = new CascadeEntity(entity, table, fields, keyColumns, selectColumns);
        byName[entity.Name] = cascade;
        discovered.Add(cascade);
        return cascade;
    }

    // Reads the cascade with set statements that never recurse, so UNION drops repeated records on every dialect (SQL Server
    // allows only UNION ALL in a recursive CTE). Level 0 is the selected rows. Level k is one CTE per entity holding the records
    // that a walk of k collection edges reaches. Each level joins to the level before it, so no key list is sent. A level that
    // adds no new record ends the walks: every later level only revisits records already found.
    // Each edge's rows are read joined to their parent, which gives the links the tree and the delete order use.
    private static CascadePlan ReadCascadeBySet(Context context, IDbConnection connection, IDbTransaction? transaction,
        IReadOnlyList<ValidatedColumn> keys, IReadOnlyList<IReadOnlyDictionary<string, JsonElement?>> selected,
        IReadOnlyList<CascadeEdge> edges, DatabaseSchema schema)
    {
        var dialect = context.Dialect;
        var byName = new Dictionary<string, CascadeEntity>(StringComparer.OrdinalIgnoreCase);
        var discovered = new List<CascadeEntity>();
        var root = MaterializeEntity(context, schema, byName, discovered, context.Entity.Name);
        // Entities are discovered breadth-first from the root, so index 0 is the selected entity.
        for (var next = 0; next < discovered.Count; next++)
            foreach (var edge in edges.Where(item => string.Equals(item.ParentEntity, discovered[next].Entity.Name, StringComparison.OrdinalIgnoreCase)))
                if (!byName.ContainsKey(edge.ChildEntity))
                    MaterializeEntity(context, schema, byName, discovered, edge.ChildEntity);
        var index = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (var position = 0; position < discovered.Count; position++)
            index[discovered[position].Entity.Name] = position;

        // Edges leaving an entity the cascade never reaches cannot add records, so they take no part in the statements.
        var reachable = edges.Where(edge => index.ContainsKey(edge.ParentEntity)).ToList();

        // An entity's CTE columns: its primary key, plus the columns that the edges leaving it reference.
        var nodeColumns = discovered
            .Select(entity => entity.KeyColumns
                .Concat(reachable.Where(edge => string.Equals(edge.ParentEntity, entity.Entity.Name, StringComparison.OrdinalIgnoreCase))
                    .SelectMany(edge => edge.ParentColumns))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList())
            .ToList();

        string Quote(string name) => dialect.QuoteIdentifier(name);
        string Cte(int level, int entityIndex) => dialect.RenderCteIdentifier($"oq_level{level}_{entityIndex}");
        string Header(int entityIndex) => string.Join(", ", nodeColumns[entityIndex].Select(Quote));
        string Qualified(IEnumerable<string> columns, string alias) => string.Join(", ", columns.Select(column => $"{alias}.{Quote(column)}"));
        // oq_c is the child table, and oq_p the parent's level CTE.
        string JoinOn(CascadeEdge edge) => string.Join(" AND ", edge.ChildColumns.Select((column, position) =>
            $"oq_c.{Quote(column)} = oq_p.{Quote(edge.ParentColumns[position])}"));

        // The WITH clause grows by one level at a time. Level 0 is the selected rows, with the root predicate.
        var definitions = new List<string>
        {
            $"{Cte(0, 0)}({Header(0)}) AS (SELECT {Header(0)} FROM {QuoteTable(dialect, root.Table)} WHERE {BuildRootPredicate(context, keys, selected)})",
        };
        var reached = new HashSet<(int Level, int Entity)> { (0, 0) };
        // Each statement carries the whole WITH clause; the root keys are the statement's own parameters.
        string BuildWith(IDbCommand command)
        {
            AddRootParameters(command, keys, selected);
            return $"WITH {string.Join(",\n", definitions)}\n";
        }

        var records = new Dictionary<string, CascadeRecord>(StringComparer.Ordinal);
        var links = new Dictionary<string, List<(string Relation, string ChildKey)>>(StringComparer.Ordinal);
        var linkKeys = new HashSet<(string Parent, string Relation, string Child)>();
        var rootKeys = new List<string>();
        foreach (var row in SelectRows(connection, transaction, dialect, root, command =>
                     {
                         AddRootParameters(command, keys, selected);
                         return BuildRootPredicate(context, keys, selected);
                     }))
        {
            var record = new CascadeRecord(RecordKey(root, row), root, row);
            rootKeys.Add(record.Key);
            if (records.TryAdd(record.Key, record))
                root.Rows.Add(row);
        }

        for (var level = 1; ; level++)
        {
            var added = 0;
            foreach (var edge in reachable.Where(candidate => reached.Contains((level - 1, index[candidate.ParentEntity]))))
            {
                var parent = byName[edge.ParentEntity];
                var child = byName[edge.ChildEntity];
                using var command = connection.CreateCommand();
                command.Transaction = transaction;
                var with = BuildWith(command);
                command.CommandText = $"{with}SELECT {Qualified(child.SelectColumns, "oq_c")}, {Qualified(parent.KeyColumns, "oq_p")} " +
                    $"FROM {Cte(level - 1, index[parent.Entity.Name])} oq_p INNER JOIN {QuoteTable(dialect, child.Table)} oq_c ON {JoinOn(edge)}";
                using var reader = command.ExecuteReader();
                while (reader.Read())
                {
                    var values = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
                    for (var column = 0; column < child.SelectColumns.Count; column++)
                        values[child.SelectColumns[column]] = reader.IsDBNull(column) ? null : reader.GetValue(column);
                    var childRow = new CascadeRow(child.KeyColumns.Select(key => values[key]).ToList(), values);
                    var childRecord = new CascadeRecord(RecordKey(child, childRow), child, childRow);
                    if (records.TryAdd(childRecord.Key, childRecord))
                    {
                        child.Rows.Add(childRow);
                        added++;
                    }

                    var parentOffset = child.SelectColumns.Count;
                    var parentValues = parent.KeyColumns
                        .Select((_, key) => reader.IsDBNull(parentOffset + key) ? null : reader.GetValue(parentOffset + key))
                        .ToList();
                    var parentKey = KeyOf(parent.Entity.Name, parentValues);
                    // A record reached at several levels is read again at each, so each link is kept once.
                    if (!linkKeys.Add((parentKey, edge.RelationName, childRecord.Key)))
                        continue;
                    if (!links.TryGetValue(parentKey, out var parentLinks))
                    {
                        parentLinks = [];
                        links[parentKey] = parentLinks;
                    }
                    parentLinks.Add((edge.RelationName, childRecord.Key));
                }
            }
            if (added == 0)
                break;

            // Level `level` has an entity when an edge from an entity reached at the level before leads to it.
            for (var entityIndex = 0; entityIndex < discovered.Count; entityIndex++)
            {
                var target = entityIndex;
                var members = reachable
                    .Where(edge => index[edge.ChildEntity] == target && reached.Contains((level - 1, index[edge.ParentEntity])))
                    .Select(edge => $"SELECT {Qualified(nodeColumns[target], "oq_c")} FROM {QuoteTable(dialect, discovered[target].Table)} oq_c " +
                        $"INNER JOIN {Cte(level - 1, index[edge.ParentEntity])} oq_p ON {JoinOn(edge)}")
                    .ToList();
                if (members.Count == 0)
                    continue;
                reached.Add((level, target));
                definitions.Add($"{Cte(level, target)}({Header(target)}) AS (\n{string.Join("\nUNION\n", members)}\n)");
            }
        }

        return ArrangePlan(discovered, byName, records, links, rootKeys, reachable, dialect);
    }

    private static DatabaseTable FindTable(DatabaseSchema schema, EntityDto entity)
        => schema.Tables.FirstOrDefault(item =>
            string.Equals(item.Name, entity.DbTable, StringComparison.OrdinalIgnoreCase) &&
            (string.IsNullOrWhiteSpace(entity.DbSchema) || string.Equals(item.Schema, entity.DbSchema, StringComparison.OrdinalIgnoreCase)))
            ?? throw new ResultGridValidationException($"Table for entity '{entity.Name}' was not found in database metadata.");

    private static List<CascadeRow> SelectRows(IDbConnection connection, IDbTransaction? transaction, ISqlDialect dialect,
        CascadeEntity entity, Func<IDbCommand, string> buildPredicate)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        var predicate = buildPredicate(command);
        command.CommandText = $"SELECT {string.Join(", ", entity.SelectColumns.Select(column => dialect.QuoteIdentifier(column)))} " +
            $"FROM {QuoteTable(dialect, entity.Table)} WHERE {predicate}";
        using var reader = command.ExecuteReader();
        var rows = new List<CascadeRow>();
        while (reader.Read())
        {
            var values = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
            for (var index = 0; index < entity.SelectColumns.Count; index++)
                values[entity.SelectColumns[index]] = reader.IsDBNull(index) ? null : reader.GetValue(index);
            rows.Add(new CascadeRow(entity.KeyColumns.Select(key => values[key]).ToList(), values));
        }
        return rows;
    }

    private static string BuildTuplePredicate(IDbCommand command, ISqlDialect dialect, IReadOnlyList<string> columns, IEnumerable<object?[]> tuples)
        => string.Join(" OR ", tuples.Select(tuple => "(" + string.Join(" AND ", columns.Select((column, index) =>
            $"{dialect.QuoteIdentifier(column)} = {AddParameter(command, tuple[index])}")) + ")"));

    private static string AddParameter(IDbCommand command, object? value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = $"@p{command.Parameters.Count}";
        parameter.Value = value ?? DBNull.Value;
        command.Parameters.Add(parameter);
        return parameter.ParameterName;
    }

    // Every field of the record by field name, as text, so the client can filter and sort the preview without a request.
    private static IReadOnlyDictionary<string, string?> ToValues(CascadeEntity entity, CascadeRow row)
        => entity.Fields.ToDictionary(field => field.Name, field => row.Values.TryGetValue(field.DbColumn, out var value) && value is not null
            ? Convert.ToString(value, CultureInfo.InvariantCulture)
            : null, StringComparer.OrdinalIgnoreCase);

    // The primary key by field name, so the client can read the record back through the entity's metadata.
    private static IReadOnlyDictionary<string, string?> ToKey(CascadeEntity entity, CascadeRow row)
        => entity.KeyColumns.Select((column, index) => new KeyValuePair<string, string?>(
                entity.Fields.First(field => string.Equals(field.DbColumn, column, StringComparison.OrdinalIgnoreCase)).Name,
                row.Key[index] is { } value ? Convert.ToString(value, CultureInfo.InvariantCulture) : null))
            .ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.OrdinalIgnoreCase);

    private static string RecordIdentity(IEnumerable<object?> values)
        => string.Join('\u001f', values.Select(value => Convert.ToString(value, CultureInfo.InvariantCulture)));

    private static string RecordKey(CascadeEntity entity, CascadeRow row)
        => KeyOf(entity.Entity.Name, row.Key);

    private static string KeyOf(string entityName, IEnumerable<object?> key)
        => entityName + "\u001e" + RecordIdentity(key);

    // Matches a child row to the parent value that selected it. Text is compared case-insensitively, as most collations do.
    private static string MatchIdentity(IEnumerable<object?> values)
        => string.Join('\u001f', values.Select(value => value is string text
            ? text.ToUpperInvariant()
            : Convert.ToString(value, CultureInfo.InvariantCulture)));

    private static int BatchSize(int parametersPerRow) => Math.Max(1, MaxParameters / parametersPerRow);

    private static string QuoteTable(ISqlDialect dialect, DatabaseTable table)
        => string.IsNullOrWhiteSpace(table.Schema)
            ? dialect.QuoteIdentifier(table.Name)
            : $"{dialect.QuoteIdentifier(table.Schema)}.{dialect.QuoteIdentifier(table.Name)}";



    private static void AddRootParameters(IDbCommand command, IReadOnlyList<ValidatedColumn> keys,
            IReadOnlyList<IReadOnlyDictionary<string, JsonElement?>> rows)
    {
        for (var rowIndex = 0; rowIndex < rows.Count; rowIndex++)
            for (var keyIndex = 0; keyIndex < keys.Count; keyIndex++)
            {
                var parameter = command.CreateParameter();
                parameter.ParameterName = $"@root_{rowIndex}_{keyIndex}";
                parameter.DbType = keys[keyIndex].DataType switch
                {
                    DataType.Number => DbType.Decimal,
                    DataType.Boolean => DbType.Boolean,
                    DataType.Datetime => DbType.DateTimeOffset,
                    _ => DbType.String
                };
                parameter.Value = ConvertValue(rows[rowIndex][keys[keyIndex].Name], keys[keyIndex]);
                command.Parameters.Add(parameter);
            }
    }

    private static object ConvertValue(JsonElement? value, ValidatedColumn column)
    {
        if (value is null || value.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined ||
            (value.Value.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(value.Value.GetString())))
        {
            if (!column.Nullable)
                throw new ResultGridValidationException($"Column '{column.Name}' is not nullable.");
            return DBNull.Value;
        }
        var text = value.Value.ValueKind == JsonValueKind.String ? value.Value.GetString()! : value.Value.ToString();
        return column.DataType switch
        {
            DataType.Number when decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var number) => number,
            DataType.Boolean when bool.TryParse(text, out var boolean) => boolean,
            DataType.Datetime when DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var date) => date,
            DataType.String => text,
            _ => throw new ResultGridValidationException($"Value for column '{column.Name}' has the wrong type.")
        };
    }

    private static async Task<int> ExecuteNonQueryAsync(IDbCommand command, CancellationToken cancellationToken)
    {
        if (command is DbCommand dbCommand)
            return await dbCommand.ExecuteNonQueryAsync(cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
        return command.ExecuteNonQuery();
    }

    private const int MaxParameters = 500;

    private sealed record Context(DomainDto Domain, EntityDto Entity, DatabaseTable Table, ISqlDialect Dialect, IReadOnlyList<OQuery.Entity> Metadata);
    private sealed record CascadeField(string Name, string DbColumn);
    // Child rows reference parent rows: ChildColumns of ChildEntity hold the ParentColumns values of ParentEntity.
    // RelationName is the collection on the parent that the tree shows.
    private sealed record CascadeEdge(string ChildEntity, IReadOnlyList<string> ChildColumns, string ParentEntity, IReadOnlyList<string> ParentColumns, string RelationName);
    private sealed record CascadeRow(IReadOnlyList<object?> Key, IReadOnlyDictionary<string, object?> Values);
    // A row of one entity, identified by Key ("entity" + primary-key values).
    private sealed record CascadeRecord(string Key, CascadeEntity Entity, CascadeRow Row);
    private sealed record CascadePlan(IReadOnlyList<CascadeEntity> Entities, IReadOnlyList<CascadeEntity> DeleteOrder, ISqlDialect Dialect,
        IReadOnlyList<CascadeNode> Roots);

    // One occurrence of a record in the delete tree. A "repeated" or "cycle" node points at a record that has its own node elsewhere.
    private sealed class CascadeNode(CascadeEntity entity, CascadeRow row, string? relation, string status)
    {
        public CascadeEntity Entity { get; } = entity;
        public CascadeRow Row { get; } = row;
        public string? Relation { get; } = relation;
        public string Status { get; } = status;
        public List<CascadeNode> Children { get; } = [];
    }

    private static class CascadeNodeStatus
    {
        public const string New = "new";
        public const string Repeated = "repeated";
        public const string Cycle = "cycle";
    }

    private sealed class CascadeEntity(EntityDto entity, DatabaseTable table, IReadOnlyList<CascadeField> fields,
        IReadOnlyList<string> keyColumns, IReadOnlyList<string> selectColumns)
    {
        public EntityDto Entity { get; } = entity;
        public DatabaseTable Table { get; } = table;
        public IReadOnlyList<CascadeField> Fields { get; } = fields;
        public IReadOnlyList<string> KeyColumns { get; } = keyColumns;
        public IReadOnlyList<string> SelectColumns { get; } = selectColumns;
        public List<CascadeRow> Rows { get; } = [];
    }
    private sealed record ValidatedColumn(string Name, string DatabaseName, DataType DataType = DataType.String, bool Nullable = true);
    // A many-to-one relation of the context entity: ForeignKeys are on the context entity, ReferencedKeys on ReferencedEntity.
    private sealed record LookupRelation(string RelationName, string ReferencedEntity, IReadOnlyList<string> ForeignKeys, IReadOnlyList<string> ReferencedKeys);
}

public sealed class ResultGridValidationException(string message) : Exception(message);
public sealed class ResultGridConcurrencyException(string message) : Exception(message);
