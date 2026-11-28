using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Text.Json;
using OQuery.Database;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Abstracts.Services;

namespace OQuery.UI.Services;

public sealed class ResultGridService(
    IDbConnectionService connectionService,
    IProjectService projectService,
    IDatabaseService databaseService,
    ILogger<ResultGridService> logger) : IResultGridService
{
    public async Task<ResultGridUpdateResponse> UpdateAsync(ResultGridUpdateRequest request, CancellationToken cancellationToken)
    {
        var context = Resolve(request.ProjectId, request.DomainId, request.EntityName);
        if (request.Rows.Count == 0)
            throw new ResultGridValidationException("At least one row is required.");
        if (request.Rows.Any(row => row.Values.Count == 0))
            throw new ResultGridValidationException("At least one projected cell is required.");
        var keys = ValidateKeyColumns(context, request.Rows[0].KeyValues.Keys);
        foreach (var row in request.Rows)
        {
            ValidateKeyColumns(context, row.KeyValues.Keys);
            var columns = ValidateColumns(context, row.Values.Keys, "Projected column");
            foreach (var column in columns)
                if (!row.OriginalValues.ContainsKey(column.Name))
                    throw new ResultGridValidationException($"Projected column '{column.Name}' must include its original value.");
        }

        using var connection = connectionService.CreateConnection();
        connection.Open();
        using var transaction = connection.BeginTransaction();
        try
        {
            var affected = 0;
            foreach (var row in request.Rows)
            {
                var columns = ValidateColumns(context, row.Values.Keys, "Projected column");
                var original = ValidateColumns(context, row.OriginalValues.Keys, "Original column");
                using var command = connection.CreateCommand();
                command.Transaction = transaction;
                command.CommandText = BuildUpdateSql(context, columns, keys, original);
                AddParameters(command, columns.Select(column => (column, row.Values[column.Name])).ToList(), "set");
                AddParameters(command, keys.Select(column => (column, row.KeyValues[column.Name])).ToList(), "key");
                AddParameters(command, original.Select(column => (column, row.OriginalValues[column.Name])).ToList(), "old");
                if (await ExecuteNonQueryAsync(command, cancellationToken) != 1)
                    throw new ResultGridConcurrencyException("One or more rows changed or were deleted. No changes were committed.");
                affected++;
            }
            transaction.Commit();
            logger.LogInformation("Updated {UpdatedRows} result-grid rows for entity {EntityName}.", affected, request.EntityName);
            return new ResultGridUpdateResponse(affected);
        }
        catch
        {
            try { transaction.Rollback(); } catch { /* preserve the original error */ }
            throw;
        }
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

    private string BuildUpdateSql(Context context, IReadOnlyList<ValidatedColumn> columns, IReadOnlyList<ValidatedColumn> keys, IReadOnlyList<ValidatedColumn> original)
    {
        var table = QuoteTable(context);
        var set = string.Join(", ", columns.Select((column, index) => $"{context.Dialect.QuoteIdentifier(column.DatabaseName)} = @set{index}"));
        var predicates = new List<string>();
        predicates.AddRange(keys.Select((column, index) => Equality(context.Dialect, column.DatabaseName, $"@key{index}")));
        predicates.AddRange(original.Select((column, index) => Equality(context.Dialect, column.DatabaseName, $"@old{index}")));
        return $"UPDATE {table} SET {set} WHERE {string.Join(" AND ", predicates)}";
    }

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

    private static string QuoteTable(Context context)
        => QuoteEntity(context, context.Entity);

    private static string QuoteEntity(Context context, EntityDto entity)
        => string.IsNullOrWhiteSpace(entity.DbSchema)
            ? context.Dialect.QuoteIdentifier(entity.DbTable!)
            : $"{context.Dialect.QuoteIdentifier(entity.DbSchema)}.{context.Dialect.QuoteIdentifier(entity.DbTable!)}";

    private static string Equality(ISqlDialect dialect, string column, string parameter)
        => $"{dialect.QuoteIdentifier(column)} = {parameter}";

    private static void AddParameters(IDbCommand command, IReadOnlyList<(ValidatedColumn Column, JsonElement? Value)> values, string prefix)
    {
        for (var index = 0; index < values.Count; index++)
        {
            var parameter = command.CreateParameter();
            parameter.ParameterName = $"@{prefix}{index}";
            parameter.DbType = values[index].Column.DataType switch
            {
                DataType.Number => DbType.Decimal,
                DataType.Boolean => DbType.Boolean,
                DataType.Datetime => DbType.DateTimeOffset,
                _ => DbType.String
            };
            parameter.Value = ConvertValue(values[index].Value, values[index].Column);
            command.Parameters.Add(parameter);
        }
    }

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
}

public sealed class ResultGridValidationException(string message) : Exception(message);
public sealed class ResultGridConcurrencyException(string message) : Exception(message);
public sealed class ResultGridCycleException(string message) : Exception(message);
