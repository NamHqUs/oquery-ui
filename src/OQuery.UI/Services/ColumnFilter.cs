using System.Globalization;
using System.Text.RegularExpressions;
using OQuery.QueryDefinitions.Parsers;

namespace OQuery.UI.Services;

/// <summary>
/// Turns per-column grid filters into server-side Where conditions. A value without an operator becomes
/// <c>Column LIKE &lt;%value%&gt;</c>; an explicit operator such as <c>BETWEEN 1,5</c> or <c>IN a,b</c> is used as typed.
/// The conditions are AND-ed with the statement's own Where.
/// </summary>
public static partial class ColumnFilter
{
    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)*$")]
    private static partial Regex ColumnName();

    /// <summary>True for a column name or a relation path such as <c>Students.Name</c>.</summary>
    public static bool IsColumnName(string column) => ColumnName().IsMatch(column);

    public static QueryStatement Apply(QueryStatement query, IReadOnlyDictionary<string, string>? filters)
    {
        var conditions = Build(filters);
        if (conditions is null)
            return query;

        var filter = query.Filter is null
            ? conditions
            : new ConditionDefinition(LogicalOperator.And, [query.Filter, conditions]);
        return query with { Filter = filter };
    }

    public static ConditionDefinition? Build(IReadOnlyDictionary<string, string>? filters)
    {
        if (filters is null || filters.Count == 0)
            return null;

        var conditions = new List<IConditionDefintion>();
        foreach (var (column, value) in filters)
        {
            if (!IsColumnName(column))
                throw new ArgumentException($"Filter column [{column}] is not a valid column name.", nameof(filters));
            if (value.Length == 0)
                continue;

            var (operatorText, operand) = ParseOperator(value);
            if (operatorText is "BETWEEN" or "NOT BETWEEN" or "IN" or "NOT IN")
            {
                conditions.Add(ListCondition(column, operatorText, operand!));
                continue;
            }
            if (operatorText is "IS NULL" or "IS NOT NULL")
                operand = null;
            if (operand is not null && (operand.Contains('<') || operand.Contains('>')))
                throw new ArgumentException($"Filter value for [{column}] cannot contain < or >.", nameof(filters));
            var expression = operatorText switch
            {
                "LIKE" => $"{column} LIKE <%{operand}%>",
                "NOT LIKE" => $"{column} NOT LIKE <%{operand}%>",
                "STARTS WITH" => $"{column} LIKE <{operand}%>",
                "ENDS WITH" => $"{column} LIKE <%{operand}>",
                "IS NULL" or "IS NOT NULL" => $"{column} {operatorText}",
                "!=" => $"{column} <> <{operand}>",
                _ => $"{column} {operatorText} <{operand}>",
            };
            var condition = QueryDefinitionJsonParser.ParseFilter(expression);
            if (condition is not null)
                conditions.Add(condition);
        }

        return conditions.Count == 0
            ? null
            : new ConditionDefinition(LogicalOperator.And, conditions.ToArray());
    }

    // A list is built from its split values rather than from <a,b> text, because the OQuery text parser splits <...> on every comma.
    private static ConditionStatementDefinition ListCondition(string column, string operatorText, string operand)
    {
        var values = SplitValues(operand);
        if (values.Count == 0)
            throw new ArgumentException($"Filter [{column}] {operatorText} needs at least one value.");
        if (operatorText is "BETWEEN" or "NOT BETWEEN" && values.Count != 2)
            throw new ArgumentException($"Filter [{column}] BETWEEN needs two values separated by a comma.");

        var fields = values.Select(text => (IFieldDefinition)new ConstFieldDefinition(ParseValue(text))).ToArray();
        var @operator = operatorText switch
        {
            "BETWEEN" => BinaryOperator.Between,
            "NOT BETWEEN" => BinaryOperator.NotBetween,
            "IN" => BinaryOperator.In,
            _ => BinaryOperator.NotIn,
        };
        return new ConditionStatementDefinition(new FieldDefinition(column), @operator, new GroupFieldDefintion(fields));
    }

    // A comma separates values. A value wrapped in "..." or <...> is one value and may contain commas; an unwrapped value is trimmed,
    // and an empty one is dropped. A wrapped value cannot contain < or >, as an unwrapped one cannot.
    private static List<string> SplitValues(string operand)
    {
        var values = new List<string>();
        var index = 0;
        while (index < operand.Length)
        {
            while (index < operand.Length && char.IsWhiteSpace(operand[index]))
                index++;
            if (index >= operand.Length)
                break;

            if (operand[index] is '"' or '<')
            {
                var close = operand[index] == '"' ? '"' : '>';
                var end = operand.IndexOf(close, index + 1);
                if (end < 0)
                    throw new ArgumentException("Unterminated quoted filter value.");
                values.Add(operand[(index + 1)..end]);
                index = end + 1;
                while (index < operand.Length && char.IsWhiteSpace(operand[index]))
                    index++;
                if (index < operand.Length && operand[index] != ',')
                    throw new ArgumentException("A quoted filter value must be followed by a comma or the end of the list.");
            }
            else
            {
                var end = operand.IndexOf(',', index);
                if (end < 0)
                    end = operand.Length;
                var value = operand[index..end].Trim();
                if (value.Length > 0)
                    values.Add(value);
                index = end;
            }
            index++;
        }

        if (values.Any(value => value.Contains('<') || value.Contains('>')))
            throw new ArgumentException("Filter values cannot contain < or >.");
        return values;
    }

    // Typed the way the OQuery filter parser types a constant, so a list reads the same as its text form.
    private static object? ParseValue(string value)
        => int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var integer)
            ? integer
            : decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out var number)
                ? number
                : bool.TryParse(value, out var boolean)
                    ? boolean
                    : value.Equals("null", StringComparison.OrdinalIgnoreCase)
                        ? null
                        : value;

    // Word operators must be followed by whitespace or the end, so a contains value such as "Likely" or "Include" is not read as an operator.
    private static (string Operator, string? Operand) ParseOperator(string value)
    {
        foreach (var operatorText in OperatorOrder)
        {
            if (!value.StartsWith(operatorText, StringComparison.OrdinalIgnoreCase))
                continue;
            var rest = value[operatorText.Length..];
            if (char.IsLetter(operatorText[^1]) && rest.Length > 0 && !char.IsWhiteSpace(rest[0]))
                continue;
            return (operatorText, rest.Trim());
        }
        return ("LIKE", value);
    }

    private static readonly string[] OperatorOrder =
    [
        "IS NOT NULL", "IS NULL", "NOT BETWEEN", "NOT IN", "NOT LIKE", "BETWEEN", "IN", "STARTS WITH", "ENDS WITH", "LIKE",
        ">=", "<=", "<>", "!=", ">", "<", "=",
    ];
}
