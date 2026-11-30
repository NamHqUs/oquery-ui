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

    public ResultGridDeletePreview PreviewDelete(ResultGridDeleteRequest request)
    {
        var context = Resolve(request.ProjectId, request.DomainId, request.EntityName);
        if (request.Rows.Count == 0)
            throw new ResultGridValidationException("At least one row is required.");
        var keys = ValidateKeyColumns(context, request.Rows[0].Keys);
        foreach (var row in request.Rows)
            ValidateKeyColumns(context, row.Keys);
        var steps = new List<ResultGridDeleteStep>();
        var visiting = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var rootPredicate = BuildRootPredicate(context, keys, request.Rows);
        BuildDeleteSteps(context, context.Entity.Name, rootPredicate, visiting,
            new HashSet<string>(StringComparer.OrdinalIgnoreCase), steps);
        return new ResultGridDeletePreview(steps);
    }

    public async Task<ResultGridDeleteResponse> DeleteAsync(ResultGridDeleteRequest request, CancellationToken cancellationToken)
    {
        var context = Resolve(request.ProjectId, request.DomainId, request.EntityName);
        if (request.Rows.Count == 0)
            throw new ResultGridValidationException("At least one row is required.");
        var keys = ValidateKeyColumns(context, request.Rows[0].Keys);
        var preview = PreviewDelete(request);
        using var connection = connectionService.CreateConnection();
        connection.Open();
        using var transaction = connection.BeginTransaction();
        try
        {
            var deleted = 0;
            foreach (var step in preview.Steps)
            {
                using var command = connection.CreateCommand();
                command.Transaction = transaction;
                command.CommandText = step.Sql;
                AddRootParameters(command, keys, request.Rows);
                deleted += await ExecuteNonQueryAsync(command, cancellationToken);
            }
            transaction.Commit();
            logger.LogInformation("Deleted {DeletedRows} result-grid records for entity {EntityName}.", deleted, request.EntityName);
            return new ResultGridDeleteResponse(deleted);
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
        var table = databaseService.GetDatabaseSchema().Tables.FirstOrDefault(item =>
            string.Equals(item.Name, entity.DbTable, StringComparison.OrdinalIgnoreCase) &&
            (string.IsNullOrWhiteSpace(entity.DbSchema) || string.Equals(item.Schema, entity.DbSchema, StringComparison.OrdinalIgnoreCase)))
            ?? throw new ResultGridValidationException($"Table for entity '{entityName}' was not found in database metadata.");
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
            ?? throw new ResultGridValidationException("A database provider is not configured.")));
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

        var lines = new List<string> { $"{context.Entity.Name}:", $"Where {string.Join(" and ", where.Distinct())}", "Update" };
        lines.AddRange(assignments.Select(item => $"{item.Path} = {Literal(item.Column, row.Values[item.Name])}"));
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

    // A lookup is a relation whose foreign key sits on the context entity. The relation can be stored on either side,
    // so both sides are checked. A key that is the entity's primary key means a collection, not a lookup.
    private static LookupRelation? FindLookupRelation(Context context, string relationName)
    {
        foreach (var relation in context.Domain.Relations)
        {
            if (string.Equals(relation.SourceEntity, context.Entity.Name, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(relation.SourceRelationName, relationName, StringComparison.OrdinalIgnoreCase) &&
                IsLookupKey(context, relation.SourceFields))
                return new LookupRelation(relation.SourceRelationName, relation.TargetEntity, relation.SourceFields, relation.TargetFields);

            if (string.Equals(relation.TargetEntity, context.Entity.Name, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(relation.TargetRelationName, relationName, StringComparison.OrdinalIgnoreCase) &&
                IsLookupKey(context, relation.TargetFields))
                return new LookupRelation(relation.TargetRelationName, relation.SourceEntity, relation.TargetFields, relation.SourceFields);
        }
        return null;
    }

    private static bool IsLookupKey(Context context, IReadOnlyList<string> foreignKeys)
    {
        if (foreignKeys.Count == 0 || foreignKeys.Any(column => !context.Entity.Fields.Any(field =>
                string.Equals(field.DbColumn ?? field.Name, column, StringComparison.OrdinalIgnoreCase))))
            return false;
        var primaryKeys = context.Table.Columns.Where(column => column.IsPrimaryKey).Select(column => column.Name).ToArray();
        return !(primaryKeys.Length == foreignKeys.Count &&
            foreignKeys.All(column => primaryKeys.Contains(column, StringComparer.OrdinalIgnoreCase)));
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

    private void BuildDeleteSteps(Context context, string entityName, string predicate,
        HashSet<string> visiting, HashSet<string> completed, List<ResultGridDeleteStep> steps)
    {
        if (!visiting.Add(entityName))
            throw new ResultGridCycleException($"Cascade delete relation cycle detected at entity '{entityName}'.");
        if (completed.Contains(entityName))
            return;
        var entity = context.Domain.Entities.First(item => string.Equals(item.Name, entityName, StringComparison.OrdinalIgnoreCase));
        foreach (var relation in context.Domain.Relations.Where(item => string.Equals(item.TargetEntity, entityName, StringComparison.OrdinalIgnoreCase)))
        {
            var child = context.Domain.Entities.FirstOrDefault(item => string.Equals(item.Name, relation.SourceEntity, StringComparison.OrdinalIgnoreCase));
            if (child is null)
                throw new ResultGridValidationException($"Relation '{relation.SourceRelationName}' references an unknown entity.");
            if (relation.SourceFields.Count != relation.TargetFields.Count || relation.SourceFields.Count == 0)
                throw new ResultGridValidationException($"Relation '{relation.SourceRelationName}' must map at least one pair of columns.");
            var parentTable = QuoteEntity(context, entity);
            var childTable = QuoteEntity(context, child);
            var childPredicate = string.Join(" AND ", relation.SourceFields.Zip(relation.TargetFields,
                (childColumn, parentColumn) =>
                    $"{context.Dialect.QuoteIdentifier(childColumn)} IN (SELECT {context.Dialect.QuoteIdentifier(parentColumn)} FROM {parentTable} WHERE {predicate})"));
            BuildDeleteSteps(context, child.Name, childPredicate, visiting, completed, steps);
        }
        visiting.Remove(entityName);
        completed.Add(entityName);
        steps.Add(new ResultGridDeleteStep(entityName,
            $"DELETE FROM {QuoteEntity(context, entity)} WHERE {predicate}"));
    }

    private static string QuoteEntity(Context context, EntityDto entity)
        => string.IsNullOrWhiteSpace(entity.DbSchema)
            ? context.Dialect.QuoteIdentifier(entity.DbTable!)
            : $"{context.Dialect.QuoteIdentifier(entity.DbSchema)}.{context.Dialect.QuoteIdentifier(entity.DbTable!)}";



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

    private sealed record Context(DomainDto Domain, EntityDto Entity, DatabaseTable Table, ISqlDialect Dialect);
    private sealed record ValidatedColumn(string Name, string DatabaseName, DataType DataType = DataType.String, bool Nullable = true);
    // A many-to-one relation of the context entity: ForeignKeys are on the context entity, ReferencedKeys on ReferencedEntity.
    private sealed record LookupRelation(string RelationName, string ReferencedEntity, IReadOnlyList<string> ForeignKeys, IReadOnlyList<string> ReferencedKeys);
}

public sealed class ResultGridValidationException(string message) : Exception(message);
public sealed class ResultGridConcurrencyException(string message) : Exception(message);
public sealed class ResultGridCycleException(string message) : Exception(message);
