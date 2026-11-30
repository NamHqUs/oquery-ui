namespace OQuery.UI.Abstracts.Dto;

/// <summary>One sort key from the grid. Keys are applied in list order, so the first key is the primary sort.</summary>
public sealed record ColumnSortRequest(string Column, bool Descending);
