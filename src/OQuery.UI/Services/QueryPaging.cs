namespace OQuery.UI.Services;

/// <summary>Applies grid paging to a statement. Without page or pageSize the statement is returned unchanged.</summary>
public static class QueryPaging
{
    public static QueryStatement Apply(QueryStatement query, int? page, int? pageSize)
    {
        if (page is null && pageSize is null)
            return query;

        var size = pageSize is > 0 and <= 500 ? pageSize.Value : 20;
        var number = page is > 0 ? page.Value : 1;
        return query.WithFinalPaging(skip: (number - 1) * size, take: size);
    }
}
