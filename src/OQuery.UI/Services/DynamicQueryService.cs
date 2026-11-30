using OQuery.UI.Abstracts.Services;
using OQuery.UI.Abstracts.Dto;
using OQuery.Database;
using OQuery;
using OQuery.QueryDefinitions.Parsers;

namespace OQuery.UI.Services;

public sealed class DynamicQueryService(
    IDbConnectionService dbConnectionService,
    IProjectService projectService,
    IFunctionDefinitionService functionDefinitionService,
    IDatabaseService databaseService,
    ILogger<DynamicQueryService> logger) : IDynamicQueryService
{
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

        var resultEntity = metadataProvider.GetEntity(preparedQuery.Entity);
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

    public async Task<OQueryExecutionResultDto> ExecuteTextAsync(
        string text,
        string? contextName,
        string projectId,
        string domainId,
        bool confirmMultipleRows = false,
        int? page = null,
        int? pageSize = null,
        IReadOnlyDictionary<string, string>? columnFilters = null,
        IReadOnlyList<ColumnSortRequest>? sorts = null,
        CancellationToken cancellationToken = default)
    {
        var parsed = QueryDefinitionOQueryParser.ParseText(text, contextName);
        if (parsed.Update is { } update)
            return OQueryExecutionResultDto.Update(ExecuteUpdate(update, projectId, domainId, confirmMultipleRows));

        var definition = ColumnSort.Apply(ColumnFilter.Apply(parsed.Query!, columnFilters), sorts);

        if (page is not null || pageSize is not null)
        {
            var size = pageSize is > 0 and <= 500 ? pageSize.Value : 20;
            var number = page is > 0 ? page.Value : 1;
            definition = definition with { Take = size, Skip = (number - 1) * size };
        }
        return OQueryExecutionResultDto.Query(await ExecuteQueryAsync(definition, projectId, domainId, cancellationToken));
    }

    public string GetContextSqlQueryString(string text, string contextName, string projectId, string domainId, IReadOnlyDictionary<string, string>? columnFilters = null, IReadOnlyList<ColumnSortRequest>? sorts = null)
        => GetSqlQueryString(ColumnSort.Apply(ColumnFilter.Apply(QueryDefinitionOQueryParser.Parse(text, contextName), columnFilters), sorts), projectId, domainId);

    public int ExecuteUpdate(UpdateStatement update, string projectId, string domainId, bool confirmMultipleRows = false)
    {
        using var connection = dbConnectionService.CreateConnection();
        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var dialect = SqlDialectFactory.ForProvider(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        var selection = update.ToSelection();
        ValidateQueryEntities(selection, metadataProvider, domainId);
        using var context = new OQueryEngine(
            connection,
            metadataProvider,
            CreateFunctionProvider(dialect),
            dialect);

        // An update selects its rows by Where only, so projection, sorting, and paging are never applied.
        var writeQuery = PrepareQuery(selection, metadataProvider);
        var affected = context.Query(writeQuery)
            .Update(update.Update, confirmMultipleRows);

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
        var provider = dbConnectionService.GetCurrentProvider();
        ArgumentException.ThrowIfNullOrWhiteSpace(provider);
        var dialect = SqlDialectFactory.ForProvider(provider);
        var metadataProvider = CreateMetadataProvider(projectId, domainId, provider);
        using var context = new OQueryEngine(
            connection,
            metadataProvider,
            CreateFunctionProvider(dialect),
            dialect);

        var items = updates.Select(update =>
        {
            var selection = update.ToSelection();
            ValidateQueryEntities(selection, metadataProvider, domainId);
            return ((IOQuery)context.Query(PrepareQuery(selection, metadataProvider)), (IReadOnlyDictionary<string, object?>)update.Update);
        }).ToList();

        var counts = FluentQueryExtensions.UpdateBatch(items, confirmMultipleRows: false, verify);
        logger.LogInformation("Dynamic update batch affected {AffectedRows} rows in {Statements} statements.", counts.Sum(), counts.Count);
        return counts;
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

    private static void ValidateQueryEntities(
        QueryStatement query,
        MetadataProvider metadataProvider,
        string domainId)
    {
        var entities = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var pending = new Queue<QueryStatementBase>([query]);
        while (pending.Count > 0)
        {
            var current = pending.Dequeue();
            if (!entities.Add(current.Entity))
                continue;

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
            Filter = query.Filter is null ? null : PrepareGroup(query.Filter),
            Sorts = query.Sorts,
            Skip = query.Skip,
            Take = query.Take,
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
