// Raw result of one SQL statement, read straight from a DataReader. It is not an OQuery result: there is no entity,
// key, or type metadata, and the rows are capped at RowLimit. Truncated is true when more rows existed than were returned.
// A null cell is a database NULL. RecordsAffected is the reader's count for statements that return no columns.
public record SqlQueryResultDto(string[] Columns, string?[][] Rows, bool Truncated, int RowLimit, int RecordsAffected);
