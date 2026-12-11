using OQuery;
using System.Text.Json;
using static OQuery.SqlFunctionDefintion;

namespace OQuery.UI.Abstracts.Dto;

public sealed class FunctionDefinitionDto
{
    public string Name { get; set; } = "";
    public List<FunctionArgumentDefinitionDto> Arguments { get; set; } = [];
    public string ResultType { get; set; } = "";
    public bool CanDelete { get; set; }
    public bool IsBuiltin { get; set; }
    public bool IsAggregate => BuiltinSqlFunctions.IsAggregate(Name);
    public int? ApplyFor { get; set; }
    public bool BindArgumentsFromEnd { get; set; }
    public string? WindowOf { get; set; }
    public bool NegatesCollection { get; set; }
    public string Description { get; set; } = "";
    public Dictionary<string, string> SqlTemplates { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public SqlFunctionDefintion ToFunctionDefinition()
    {
        if (string.IsNullOrWhiteSpace(ResultType))
            throw new ArgumentException("A result type is required.", nameof(ResultType));
        if (!TryParseResultType(ResultType, out var resultType))
            throw new ArgumentException($"Unsupported result type [{ResultType}].", nameof(ResultType));

        var arguments = Arguments.Select(argument =>
        {
            var defaultValue = argument.DefaultValue is { } value
                ? ToValue(value, argument.DataType)
                : null;
            return new SqlFunctionArgumentDefinition(argument.Name, argument.DataType, defaultValue);
        }).ToArray();

        return new SqlFunctionDefintion(
            Name,
            arguments,
            resultType,
            Description,
            SqlTemplates,
            BindArgumentsFromEnd,
            (FunctionApplyFor)(ApplyFor ?? (int)InferApplyFor(Name, arguments)),
            WindowOf,
            NegatesCollection);
    }

    public static FunctionDefinitionDto FromFunctionDefinition(SqlFunctionDefintion definition)
        => new()
        {
            Name = definition.Name,
            Arguments = definition.Arguments.Select(argument => new FunctionArgumentDefinitionDto
            {
                Name = argument.Name,
                DataType = argument.DataType,
                DefaultValue = argument.DefaultValue is null
                    ? null
                    : JsonSerializer.SerializeToElement(argument.DefaultValue)
            }).ToList(),
            ResultType = definition.ResultType.ToString(),
            ApplyFor = (int)definition.FunctionApplyFor,
            BindArgumentsFromEnd = definition.BindArgumentsFromEnd,
            WindowOf = definition.WindowOf,
            NegatesCollection = definition.NegatesCollection,
            Description = definition.Description,
            SqlTemplates = new Dictionary<string, string>(definition.SqlTemplates, StringComparer.OrdinalIgnoreCase)
        };

    private static object ToValue(JsonElement value, DataType dataType)
        => value.ValueKind == JsonValueKind.String && value.GetString() == "*"
            ? "*"
            : dataType switch
        {
            DataType.String when value.ValueKind == JsonValueKind.String => value.GetString()!,
            DataType.Number when value.ValueKind == JsonValueKind.Number => value.GetDecimal(),
            DataType.Datetime when value.ValueKind == JsonValueKind.String &&
                value.TryGetDateTime(out var dateTime) => dateTime,
            DataType.Boolean when value.ValueKind is JsonValueKind.True or JsonValueKind.False =>
                value.GetBoolean(),
            DataType.Any => value.ValueKind switch
            {
                JsonValueKind.String => value.GetString()!,
                JsonValueKind.Number => value.GetDecimal(),
                JsonValueKind.True or JsonValueKind.False => value.GetBoolean(),
                _ => throw new ArgumentException($"The default value must match argument data type [{dataType}].")
            },
            _ => throw new ArgumentException($"The default value must match argument data type [{dataType}].")
        };

    private static bool TryParseResultType(string resultType, out DataType dataType)
        => ResultTypes.TryGetValue(resultType, out dataType);

    private static FunctionApplyFor InferApplyFor(
        string name,
        IReadOnlyList<SqlFunctionArgumentDefinition> arguments)
    {
        if (BuiltinSqlFunctions.IsAggregate(name))
            return FunctionApplyFor.DataSet;
        var firstArgument = arguments.FirstOrDefault();
        return firstArgument?.DataType switch
        {
            DataType.String => FunctionApplyFor.Text,
            DataType.Number => FunctionApplyFor.Number,
            DataType.Datetime => FunctionApplyFor.DateTime,
            DataType.Boolean => FunctionApplyFor.Boolean,
            _ => FunctionApplyFor.DataSet
        };
    }

    private static readonly IReadOnlyDictionary<string, DataType> ResultTypes =
        new Dictionary<string, DataType>(StringComparer.OrdinalIgnoreCase)
        {
            ["String"] = DataType.String,
            ["Number"] = DataType.Number,
            ["Datetime"] = DataType.Datetime,
            ["Boolean"] = DataType.Boolean,
            ["Any"] = DataType.Any,
            ["int"] = DataType.Number,
            ["long"] = DataType.Number,
            ["decimal"] = DataType.Number,
            ["double"] = DataType.Number,
            ["bool"] = DataType.Boolean
        };
}

/// <summary>Represents an argument accepted by a SQL function.</summary>
public sealed class FunctionArgumentDefinitionDto
{
    public string Name { get; set; } = "";
    public DataType DataType { get; set; }
    public JsonElement? DefaultValue { get; set; }
}
