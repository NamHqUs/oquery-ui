namespace OQuery.Operations.Modify;

/// <summary>
/// Compiled write for one target entity: the statement that changes its rows, its own
/// parameters, and the reasons it needs confirmation (empty when none).
/// </summary>
internal sealed record ModifyPlan(
    string Target,
    string StatementSql,
    IReadOnlyList<SqlParameter> Parameters,
    IReadOnlyList<string> ConfirmationReasons);
