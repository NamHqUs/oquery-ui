using System.Data;

namespace OQuery.Operations.Modify;

/// <summary>
/// Executes compiled writes on one connection inside one transaction. Nothing is written when a plan needs
/// confirmation that was not given, and any failure, including one thrown by <c>verify</c>, rolls everything back.
/// </summary>
internal static class UpdateExecutor
{
    public static IReadOnlyList<int> Execute(
        IDbConnection connection,
        ISqlDialect dialect,
        IReadOnlyList<ModifyPlan> plans,
        bool confirmMultipleRows,
        Action<IReadOnlyList<int>>? verify = null)
    {
        ArgumentNullException.ThrowIfNull(connection);
        ArgumentNullException.ThrowIfNull(dialect);

        var reasons = plans.SelectMany(plan => plan.ConfirmationReasons).ToArray();
        if (reasons.Length > 0 && !confirmMultipleRows)
            throw new UpdateConfirmationRequiredException(reasons);

        if (connection.State != ConnectionState.Open)
            connection.Open();

        using var transaction = connection.BeginTransaction();
        try
        {
            var counts = plans
                .Select(plan => ExecutePlan(connection, transaction, dialect, plan))
                .ToArray();
            verify?.Invoke(counts);
            transaction.Commit();
            return counts;
        }
        catch
        {
            transaction.Rollback();
            throw;
        }
    }

    private static int ExecutePlan(IDbConnection connection, IDbTransaction transaction, ISqlDialect dialect, ModifyPlan plan)
    {
        var prepared = dialect.PrepareCommand(
            plan.StatementSql,
            plan.Parameters.Select(parameter => (parameter.Name, parameter.Value)).ToArray());

        using var command = connection.CreateCommand();
        dialect.ConfigureCommand(command);
        command.Transaction = transaction;
        command.CommandText = prepared.CommandText;

        foreach (var (name, value) in prepared.Parameters)
        {
            var parameter = command.CreateParameter();
            parameter.ParameterName = name;
            dialect.ConfigureParameter(parameter, value);
            command.Parameters.Add(parameter);
        }

        return command.ExecuteNonQuery();
    }
}
