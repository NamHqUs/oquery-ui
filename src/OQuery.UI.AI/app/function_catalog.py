"""OQuery function definitions offered to the LLM, selected per question.

Signatures and descriptions mirror oquery/src/OQuery.Core/Contracts/FunctionDefintions/BuiltinSqlFunctions.cs.
Aggregates and collection predicates are always offered; the other groups are added when the question
matches one of their trigger words.
"""

from dataclasses import dataclass

from app.oquery_tools import tokens


@dataclass(frozen=True)
class FunctionEntry:
    signature: str
    description: str


ALWAYS: tuple[FunctionEntry, ...] = (
    FunctionEntry("Count(value)", "Counts rows or non-null values; with no argument counts rows. Items.Count() counts related rows."),
    FunctionEntry("Sum(expression)", "Sum of numeric values."),
    FunctionEntry("Avg(expression)", "Average of numeric values."),
    FunctionEntry("Max(expression) / Min(expression)", "Largest / smallest value."),
    FunctionEntry("CountIf(expression, predicate)", "Counts related rows matching a predicate, e.g. Items.CountIf(Quantity > <2>)."),
    FunctionEntry("SumIf(expression, predicate)", "Sums related values matching a predicate."),
    FunctionEntry("AvgIf(expression, predicate)", "Averages related values matching a predicate."),
    FunctionEntry("Any() / NotAny()", "True when a related collection has (or has no) matching row. Use as a predicate on a relation."),
)

_GROUPS: tuple[tuple[frozenset[str], tuple[FunctionEntry, ...]], ...] = (
    (
        frozenset({"year", "month", "day", "date", "week", "age", "ago", "since", "old", "period"}),
        (
            FunctionEntry("Year(extractDate) / Month(extractDate) / Day(extractDate)", "Extracts one part of a date."),
            FunctionEntry("MonthKey(value)", "Formats a date as a year-month text key."),
            FunctionEntry("YearsToNow(startDate) / MonthsToNow(startDate) / DaysToNow(startDate)", "Completed years, months or days from startDate until now."),
            FunctionEntry("YearsTo(startDate, endDate) / MonthsTo(startDate, endDate) / DaysTo(startDate, endDate)", "Completed years, months or days between two dates."),
            FunctionEntry("DateAdd(value, n) / MonthAdd(value, n) / YearAdd(value, n)", "Adds n days, months or years to a date."),
        ),
    ),
    (
        frozenset({"name", "text", "upper", "lower", "length", "concat", "letter", "character", "string"}),
        (
            FunctionEntry("Length(value)", "Number of characters in a text value."),
            FunctionEntry("Upper(value) / Lower(value)", "Converts text to upper or lower case."),
            FunctionEntry("Concat(first, separator, last)", "Concatenates three text values."),
            FunctionEntry("ToString(value)", "Converts a number to text."),
        ),
    ),
    (
        frozenset({"null", "missing", "empty", "blank", "default", "fallback", "unknown"}),
        (
            FunctionEntry("IfNull(value, fallback)", "First non-null value of the same type."),
            FunctionEntry("NullIf(value, otherValue)", "Null when the two values are equal, otherwise the first value."),
        ),
    ),
    (
        frozenset({"rank", "top", "first", "previous", "prior", "running", "cumulative", "row", "lag", "order"}),
        (
            FunctionEntry("Rank(partitionBy, orderBy)", "Ranks rows within each partition, descending."),
            FunctionEntry("RowNumber(partitionBy, orderBy)", "Numbers rows within each partition, descending."),
            FunctionEntry("Lag(expression, offset, orderBy)", "Previous row's value in ascending order."),
            FunctionEntry("WindowSum(expression, orderBy)", "Running total in ascending order."),
        ),
    ),
)


def select_functions(question: str) -> list[FunctionEntry]:
    """Always-on functions plus each group whose trigger word appears in the question."""
    question_tokens = tokens(question)
    selected = list(ALWAYS)
    for triggers, entries in _GROUPS:
        if question_tokens & triggers:
            selected.extend(entries)
    return selected
