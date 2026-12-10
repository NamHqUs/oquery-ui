using OQuery.UI.Abstracts.Services;
using OQuery.UI.Abstracts.Dto;
using OQuery.Database;
using OQuery;
using OQuery.Operations.Modify;
using OQuery.QueryDefinitions.Parsers;
using OQuery.UI.Parsing;
using System.Data;
using System.Globalization;

namespace OQuery.UI.Services;

public sealed class DynamicQueryService(
    IDbConnectionService dbConnectionService,
    IProjectService projectService,
    IFunctionDefinitionService functionDefinitionService,
    IDatabaseService databaseService,
    ILogger<DynamicQueryService> logger) : IDynamicQueryService
{
    public const int SqlRowLimit = 100;

    public string GetQueryRequestString(QueryStatement query)
        => QueryDefinitionOQueryParser.Write(query);

    public QueryStatement ParseQueryRequestString(string text)
    {
        logger.LogInformation($"\n---\n{text}\n---");
        return QueryDefinitionOQueryParser.Parse(text);
    }

    public string GetSqlQueryString(QueryStatement query, string projectId, string domainId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(projectId);
        ArgumentException.ThrowIfNullOrWhiteSpace(domainId);
        using var connection = dbConnectionService.CreateConnection();
        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var dialect = SqlDialectFactory.ForProvider(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        ValidateQueryEntities(query, metadataProvider, domainId);
        using var context = new OQueryEngine(
            connection,
            metadataProvider,
            CreateFunctionProvider(dialect),
            dialect);
        var preparedQuery = EnsureDefaultProjection(PrepareQuery(query, metadataProvider), metadataProvider);
        return context.Query(preparedQuery).ToSql().CommandText;
    }

    public async Task<TableDataDto> ExecuteQueryAsync(
        QueryStatement query,
        string projectId,
        string domainId,
        CancellationToken cancellationToken = default)
    {
        logger.LogInformation("\n---\n{query}\n---", query.ToText());

        using var connection = dbConnectionService.CreateConnection();
        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var dialect = SqlDialectFactory.ForProvider(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        ValidateQueryEntities(query, metadataProvider, domainId);
        using var context = new OQueryEngine(
            connection,
            metadataProvider,
            CreateFunctionProvider(dialect),
            dialect);
        var preparedQuery = EnsureDefaultProjection(PrepareQuery(query, metadataProvider), metadataProvider);
        var result = await context.Query(preparedQuery)
            .ToListWithTotalRecordsAndColumnsAsync(cancellationToken);
       
        logger.LogInformation("Dynamic query returned {TotalRecords} total records.", result.TotalRecords);

        var resultEntity = metadataProvider.GetEntity(ResolveResultEntityName(preparedQuery));
        var resultTable = databaseService.GetDatabaseSchema().Tables
            .FirstOrDefault(table => string.Equals(table.Name, resultEntity.DbTable, StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrWhiteSpace(resultEntity.DbSchema)
                    || string.Equals(table.Schema, resultEntity.DbSchema, StringComparison.OrdinalIgnoreCase)));
        var resultFields = metadataProvider.GetFields(resultEntity);
        var keyColumns = resultTable?.Columns
            .Where(column => column.IsPrimaryKey)
            .Select(column => resultFields.FirstOrDefault(field =>
                string.Equals(field.DbColumn ?? field.Name, column.Name, StringComparison.OrdinalIgnoreCase)))
            .Where(field => field is not null)
            .Select(field => field!.Name)
            .ToArray();

        var columnTypes = result.Columns
            .Select(column => resultFields.FirstOrDefault(field => string.Equals(field.Name, column, StringComparison.OrdinalIgnoreCase))?.DataType.ToString() ?? nameof(DataType.String))
            .ToArray();

        var data = new TableDataDto(
            Name: preparedQuery.Entity,
            Columns: result.Columns.ToArray(),
            Rows: result.Records.Select(row => row.Select(value => value.Value?.ToString()).ToArray()).ToArray(),
            Page: query.Skip is { } skip && query.Take is { } take
                ? skip / take + 1
                : null,
            PageSize: query.Take,
            TotalRecords: result.TotalRecords,
            KeyColumns: keyColumns,
            ColumnTypes: columnTypes);

        logger.LogInformation(data.ToString());
        return data;
    }

    // A raw SQL run is independent of OQuery metadata: it reads the DataReader directly and keeps the first SqlRowLimit rows.
    public Task<SqlQueryResultDto> ExecuteSqlAsync(string sql, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(sql);

        using var connection = dbConnectionService.CreateConnection();
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        using var reader = command.ExecuteReader();

        var columns = Enumerable.Range(0, reader.FieldCount).Select(reader.GetName).ToArray();
        var rows = new List<string?[]>();
        var truncated = false;
        while (columns.Length > 0 && reader.Read())
        {
            if (rows.Count == SqlRowLimit)
            {
                truncated = true;
                break;
            }

            var row = new string?[columns.Length];
            for (var index = 0; index < row.Length; index++)
                row[index] = reader.IsDBNull(index) ? null : Convert.ToString(reader.GetValue(index), CultureInfo.InvariantCulture);
            rows.Add(row);
        }

        reader.Close();
        logger.LogInformation("Raw SQL returned {RowCount} rows (truncated: {Truncated}).", rows.Count, truncated);
        return Task.FromResult(new SqlQueryResultDto(columns, rows.ToArray(), truncated, SqlRowLimit, reader.RecordsAffected));
    }

    public async Task<OQueryRunResultDto> RunTextAsync(
        string text,
        string? contextName,
        string projectId,
        string domainId,
        int? page = null,
        int? pageSize = null,
        CancellationToken cancellationToken = default)
    {
        var parsed = QueryDefinitionOQueryParser.ParseText(text, contextName);
        if (parsed.Update is { } update)
            return OQueryRunResultDto.ForUpdate(update);
        if (parsed.Delete is { } delete)
            return await DeleteRunAsync(delete, page, pageSize, projectId, domainId, cancellationToken);
        if (parsed.Insert is { } insert)
            return OQueryRunResultDto.ForInsert(ExecuteInsert(insert, projectId, domainId));

        var statement = QueryPaging.Apply(parsed.Query!, page, pageSize);
        var data = await ExecuteQueryAsync(statement, projectId, domainId, cancellationToken);
        return OQueryRunResultDto.Query(statement, data);
    }

    // An insert runs in one transaction inside the engine; the returned keys are the generated Id of each row.
    private InsertResult ExecuteInsert(InsertStatement insert, string projectId, string domainId)
    {
        using var connection = dbConnectionService.CreateConnection();
        var (_, _, engine) = CreateEngine(connection, projectId, domainId);
        var result = engine.Insert(insert);

        logger.LogInformation("Dynamic insert wrote {RowCount} rows.", result.Ids.Count);
        return result;
    }

    public string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null)
        => GetSqlQueryString(ColumnSort.Apply(ColumnFilter.Apply(QueryDefinitionOQueryParser.Parse(text, contextName), columnFilters), sorts), projectId, domainId);

    public int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false)
    {
        using var connection = dbConnectionService.CreateConnection();
        var (dialect, metadataProvider, engine) = CreateEngine(connection, projectId, domainId);

        // An update selects its rows by Where only, so projection, sorting, and paging are never applied.
        var plans = UpdatePlanner.Compile(engine, metadataProvider, dialect, PrepareUpdateSelection(update, metadataProvider, domainId), update.Update, PrimaryKeyLookup(metadataProvider));
        var affected = UpdateExecutor.Execute(connection, dialect, plans, confirmMultipleRows).Sum();

        logger.LogInformation("Dynamic update affected {AffectedRows} rows.", affected);
        return affected;
    }

    // All statements share one connection and one transaction. verify runs before commit; throwing from it rolls everything back.
    public IReadOnlyList<int> ExecuteUpdateBatch(
        IReadOnlyList<UpdateStatement> updates,
        string projectId,
        string domainId,
        Action<IReadOnlyList<int>>? verify = null)
    {
        using var connection = dbConnectionService.CreateConnection();
        var (dialect, metadataProvider, engine) = CreateEngine(connection, projectId, domainId);

        var primaryKeys = PrimaryKeyLookup(metadataProvider);
        var plans = updates
            .SelectMany(update => UpdatePlanner.Compile(engine, metadataProvider, dialect, PrepareUpdateSelection(update, metadataProvider, domainId), update.Update, primaryKeys))
            .ToList();
        var counts = UpdateExecutor.Execute(connection, dialect, plans, confirmMultipleRows: false, verify);

        logger.LogInformation("Dynamic update batch affected {AffectedRows} rows in {Statements} statements.", counts.Sum(), counts.Count);
        return counts;
    }

    // Runs a Delete text's selection: the rows shown as a query (paged, for the editor's result), and every row it selects by
    // primary key (for the delete). Nothing is removed here; the client previews and deletes through the result-grid delete.
    private async Task<OQueryRunResultDto> DeleteRunAsync(
        DeleteStatement delete,
        int? page,
        int? pageSize,
        string projectId,
        string domainId,
        CancellationToken cancellationToken)
    {
        var query = new QueryStatement(delete.Entity)
        {
            Projections = delete.Projections,
            Filter = delete.Filter,
            Sorts = delete.Sorts,
            Joins = delete.Joins,
            Skip = delete.Skip,
            Take = delete.Take,
            Contexts = delete.Contexts
        };
        var statement = QueryPaging.Apply(query, page, pageSize);
        var data = await ExecuteQueryAsync(statement, projectId, domainId, cancellationToken);

        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        var entity = metadataProvider.GetEntity(delete.Entity);
        // The engine's key rule: the schema's primary key, else an "Id" field.
        var keyFields = PrimaryKeyLookup(metadataProvider)(entity)
            ?? (metadataProvider.GetFields(entity).Any(field => string.Equals(field.Name, "Id", StringComparison.OrdinalIgnoreCase)) ? new[] { "Id" } : null)
            ?? throw new InvalidOperationException($"Entity '{delete.Entity}' needs a primary key before its rows can be deleted.");

        var keySelection = query with
        {
            Projections = keyFields.Select(field => new ProjectionDefinition(field)).ToList(),
            Skip = delete.Skip,
            Take = delete.Take
        };
        var keys = await ExecuteQueryAsync(keySelection, projectId, domainId, cancellationToken);
        var keyRows = keys.Rows
            .Select(row => keys.Columns.Zip(row).ToDictionary(pair => pair.First, pair => pair.Second))
            .ToArray();

        logger.LogInformation("Dynamic delete selected {KeyRows} rows of {Entity}.", keyRows.Length, delete.Entity);
        return OQueryRunResultDto.ForDelete(statement, data, new DeleteSelectionDto(delete.Entity, keyRows, delete.Cascade, delete.Confirm));
    }

    // Primary keys are read from the loaded database schema; the engine's metadata does not carry them.
    private Func<IEntity, IReadOnlyList<string>?> PrimaryKeyLookup(MetadataProvider metadataProvider)
    {
        var schema = databaseService.GetDatabaseSchema();
        return entity =>
        {
            var table = schema.Tables.FirstOrDefault(table => string.Equals(table.Name, entity.DbTable, StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrWhiteSpace(entity.DbSchema)
                    || string.Equals(table.Schema, entity.DbSchema, StringComparison.OrdinalIgnoreCase)));
            var keyColumns = table?.Columns.Where(column => column.IsPrimaryKey).Select(column => column.Name).ToArray() ?? [];
            if (keyColumns.Length == 0)
                return null;

            var fields = metadataProvider.GetFields(entity);
            var keyFields = new List<string>(keyColumns.Length);
            foreach (var column in keyColumns)
            {
                var fieldName = fields.FirstOrDefault(field => string.Equals(field.DbColumn ?? field.Name, column, StringComparison.OrdinalIgnoreCase))?.Name;
                if (fieldName is null)
                    return null;
                keyFields.Add(fieldName);
            }
            return keyFields;
        };
    }

    private (ISqlDialect Dialect, MetadataProvider Metadata, OQueryEngine Engine) CreateEngine(
        IDbConnection connection,
        string projectId,
        string domainId)
    {
        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var dialect = SqlDialectFactory.ForProvider(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        var engine = new OQueryEngine(connection, metadataProvider, CreateFunctionProvider(dialect), dialect);
        return (dialect, metadataProvider, engine);
    }

    private QueryStatement PrepareUpdateSelection(UpdateStatement update, MetadataProvider metadataProvider, string domainId)
    {
        var selection = update.ToSelection();
        ValidateQueryEntities(selection, metadataProvider, domainId);
        return PrepareQuery(selection, metadataProvider);
    }

    private IFunctionProvider CreateFunctionProvider(ISqlDialect dialect)
        => new FunctionProvider(
            dialect,
            functionDefinitionService.GetAll().Select(definition => definition.ToFunctionDefinition()));

    private static QueryStatement EnsureDefaultProjection(
        QueryStatement query,
        IMetadataProvider metadataProvider)
    {
        if (query.Projections is { Count: > 0 })
            return query;

        var entity = metadataProvider.GetEntity(query.Entity);
        var projection = metadataProvider.GetFields(entity)
            .Select(field => new ProjectionDefinition(field.Name))
            .ToList();
        return query with { Projections = projection };
    }

    private MetadataProvider CreateMetadataProvider(string projectId, string domainId, string? provider)
    {
        var entities = projectService.ResolveMetadata(projectId, domainId).ToList();
        if (!string.Equals(provider, "Sqlite", StringComparison.OrdinalIgnoreCase))
            return new MetadataProvider(entities);

        return new MetadataProvider(entities
            .Select(entity => string.Equals(entity.DbSchema, "dbo", StringComparison.OrdinalIgnoreCase)
                ? entity with { DbSchema = null }
                : entity)
            .ToArray());
    }

    // A context root (such as a Select stage) has no metadata entity of its own; its rows come from the entity it reads.
    private static string ResolveResultEntityName(QueryStatement query)
    {
        var entityName = query.Entity;
        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (query.Contexts is { } contexts
            && contexts.TryGetValue(entityName, out var context)
            && visited.Add(entityName))
            entityName = context.Entity;
        return entityName;
    }

    private static void ValidateQueryEntities(
        QueryStatement query,
        MetadataProvider metadataProvider,
        string domainId)
    {
        var entities = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var contextNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (query.Contexts is not null)
            contextNames.UnionWith(query.Contexts.Keys);
        var pending = new Queue<QueryStatementBase>([query]);
        while (pending.Count > 0)
        {
            var current = pending.Dequeue();
            if (!entities.Add(current.Entity))
                continue;

            // A Select stage's source is a context of the query, not a metadata entity.
            if (!contextNames.Contains(current.Entity))
                try
                {
                    metadataProvider.GetEntity(current.Entity);
                }
                catch (EntityNotFoundException)
                {
                    throw new ArgumentException(
                        $"Entity [{current.Entity}] does not exist in domain [{domainId}].",
                        nameof(query));
                }

            if (current is QueryStatement { Contexts: { } contexts })
                foreach (var context in contexts.Values)
                    pending.Enqueue(context);
        }
    }

    private static bool IsEntityName(IMetadataProvider metadataProvider, string name)
    {
        try
        {
            metadataProvider.GetEntity(name);
            return true;
        }
        catch (EntityNotFoundException)
        {
            return false;
        }
    }

    private QueryStatement PrepareQuery(QueryStatement query, IMetadataProvider metadataProvider)
    {
        ArgumentNullException.ThrowIfNull(query);
        QueryDefinitionJsonParser.ValidateContextReferences(query, name => IsEntityName(metadataProvider, name));
        if (query.Filter is null
            && query.Contexts is not { Count: > 0 }
            && query.Joins is not { Count: > 0 })
            return query;

        ConditionDefinition PrepareGroup(ConditionDefinition group)
            => new(group.LogicalOperation, System.Linq.Enumerable.Select<IConditionDefintion, IConditionDefintion>(
                group.Filters,
                PrepareCondition).ToArray())
            {
                Note = group.Note
            };

        IConditionDefintion PrepareCondition(IConditionDefintion condition)
            => condition switch
            {
                ConditionDefinition nested => PrepareGroup(nested),
                ConditionStatementDefinition item => item,
                FunctionCondition function => function,
                _ => throw new NotSupportedException(
                    $"Unsupported filter definition [{condition.GetType().Name}].")
            };

        QueryStatementBase PrepareContext(QueryStatementBase context)
            => new QueryStatementBase(context.Entity)
            {
                Projections = context.Projections,
                Filter = context.Filter is null ? null : PrepareGroup(context.Filter),
                Sorts = context.Sorts,
                Skip = context.Skip,
                Take = context.Take,
                Joins = context.Joins?
                    .Select(relation => relation with
                    {
                        Condition = relation.Condition is null ? null : PrepareCondition(relation.Condition)
                    })
                    .ToList() ?? []
            };

        return new QueryStatement(query.Entity)
        {
            Projections = query.Projections,
            IsDistinct = query.IsDistinct,
            Filter = query.Filter is null ? null : PrepareGroup(query.Filter),
            Sorts = query.Sorts,
            Skip = query.Skip,
            Take = query.Take,
            Stages = query.Stages?.Select(stage => stage with
            {
                Filter = stage.Filter is null ? null : PrepareGroup(stage.Filter)
            }).ToList(),
            Contexts = query.Contexts?.ToDictionary(
                context => context.Key,
                context => PrepareContext(context.Value)),
            Joins = query.Joins?
                .Select(relation => relation with
                {
                    Condition = relation.Condition is null ? null : PrepareCondition(relation.Condition)
                })
                .ToList() ?? []
        };
    }
}
