// Pure value and filter rules of the result grid. Column types are the OQuery DataType names: String, Number, Datetime, Boolean.

const DATETIME_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

export function normalizedType(type: string | undefined): "String" | "Number" | "Datetime" | "Boolean" {
  return type === "Number" || type === "Datetime" || type === "Boolean" ? type : "String";
}

export function isDateTimeLocal(value: string): boolean {
  return DATETIME_LOCAL.test(value);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDate(text: string): Date | null {
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Turns a server datetime such as "1/1/1993 12:00:00 AM" into the value a datetime-local input takes. Seconds are omitted
// when zero, as the input itself reports them. Unparsed text is returned as is.
export function toDateTimeLocal(text: string): string {
  const date = parseDate(text);
  if (!date) return text;
  const seconds = date.getSeconds() === 0 ? "" : `:${pad(date.getSeconds())}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}${seconds}`;
}

// The value a cell edits, in the form its editor produces: "true", "false", or null for Boolean; a datetime-local value for
// Datetime; text otherwise.
export function editValueOf(type: string, raw: string | null): string | null {
  if (type === "Boolean") return raw === null ? null : raw.toLowerCase() === "true" ? "true" : "false";
  if (type === "Datetime") return raw === null ? null : toDateTimeLocal(raw);
  return raw ?? "";
}

// The text a read-only cell shows. Datetimes are shown in one sortable, locale-independent form.
export function displayValue(type: string, value: string | null): string {
  if (value === null) return "NULL";
  if (type === "Datetime") {
    const local = isDateTimeLocal(value) ? value : toDateTimeLocal(value);
    return isDateTimeLocal(local) ? local.replace("T", " ") : value;
  }
  if (type === "Boolean") return value.toLowerCase() === "true" ? "true" : value.toLowerCase() === "false" ? "false" : value;
  return value;
}

export function alignOf(type: string): "start" | "end" | "center" {
  if (type === "Number") return "end";
  if (type === "Boolean") return "center";
  return "start";
}

export type GridFilterOperator = { symbol: string; label: string; needsValue: boolean; types: readonly string[] };

const ALL = ["String", "Number", "Datetime", "Boolean"] as const;
const ORDERED = ["Number", "Datetime"] as const;
const TEXT = ["String"] as const;

// Menu order. A filter without an operator is "contains" on the server, so LIKE is the default for text.
// BETWEEN and IN take a comma-separated operand, for example "BETWEEN 10,20" or "IN 1,2,3".
export const GRID_FILTER_OPERATORS: readonly GridFilterOperator[] = [
  { symbol: "LIKE", label: "Contains", needsValue: true, types: TEXT },
  { symbol: "NOT LIKE", label: "Does not contain", needsValue: true, types: TEXT },
  { symbol: "STARTS WITH", label: "Starts with", needsValue: true, types: TEXT },
  { symbol: "ENDS WITH", label: "Ends with", needsValue: true, types: TEXT },
  { symbol: "=", label: "Equals", needsValue: true, types: ALL },
  { symbol: "<>", label: "Not equals", needsValue: true, types: ALL },
  { symbol: ">", label: "Greater than", needsValue: true, types: ORDERED },
  { symbol: ">=", label: "Greater than or equal", needsValue: true, types: ORDERED },
  { symbol: "<", label: "Less than", needsValue: true, types: ORDERED },
  { symbol: "<=", label: "Less than or equal", needsValue: true, types: ORDERED },
  { symbol: "BETWEEN", label: "Between (a,b)", needsValue: true, types: ORDERED },
  { symbol: "NOT BETWEEN", label: "Not between (a,b)", needsValue: true, types: ORDERED },
  { symbol: "IN", label: "In list (a,b,…)", needsValue: true, types: ALL },
  { symbol: "NOT IN", label: "Not in list (a,b,…)", needsValue: true, types: ALL },
  { symbol: "IS NULL", label: "Is null", needsValue: false, types: ALL },
  { symbol: "IS NOT NULL", label: "Is not null", needsValue: false, types: ALL },
];

// Same order as ColumnFilter.OperatorOrder on the server, so the grid reads a filter exactly as the server applies it.
// "!=" is accepted when typed and read as "<>".
const PARSE_ORDER = [
  "IS NOT NULL", "IS NULL", "NOT BETWEEN", "NOT IN", "NOT LIKE", "BETWEEN", "IN", "STARTS WITH", "ENDS WITH", "LIKE",
  ">=", "<=", "<>", "!=", ">", "<", "=",
];

// A word operator must be followed by whitespace or the end, so a contains value such as "Likely" is not read as LIKE.
function operatorAt(upper: string): string | undefined {
  return PARSE_ORDER.find((candidate) => {
    if (!upper.startsWith(candidate)) return false;
    const next = upper[candidate.length];
    return !/[A-Z]$/.test(candidate) || next === undefined || /\s/.test(next);
  });
}

export function operatorsFor(type: string): GridFilterOperator[] {
  const normalized = normalizedType(type);
  return GRID_FILTER_OPERATORS.filter((operator) => operator.types.includes(normalized));
}

export function defaultOperatorFor(type: string): string {
  return normalizedType(type) === "String" ? "LIKE" : "=";
}

export function parseColumnFilter(text: string): { operator: string; operand: string } {
  const value = text.trim();
  const operator = operatorAt(value.toUpperCase());
  if (!operator) return { operator: "LIKE", operand: value };
  return { operator: operator === "!=" ? "<>" : operator, operand: value.slice(operator.length).trim() };
}

// The filter text sent to the server, or "" when the filter is empty and should be removed.
export function formatColumnFilter(operator: string, operand: string): string {
  const definition = GRID_FILTER_OPERATORS.find((candidate) => candidate.symbol === operator);
  if (definition && !definition.needsValue) return operator;
  const value = operand.trim();
  return value === "" ? "" : `${operator} ${value}`;
}

export function describeColumnFilter(text: string): string {
  const { operator, operand } = parseColumnFilter(text);
  const label = GRID_FILTER_OPERATORS.find((candidate) => candidate.symbol === operator)?.label ?? operator;
  return operand ? `${label} ${operand}` : label;
}
