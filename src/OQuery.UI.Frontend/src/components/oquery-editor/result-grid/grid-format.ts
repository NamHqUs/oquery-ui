// Pure value and filter rules of the result grid. Column types are the OQuery DataType names: String, Number, Datetime, Boolean.

const DATETIME_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

export function normalizedType(type: string | undefined): "String" | "Number" | "Datetime" | "Boolean" {
  switch (type?.trim().toLowerCase()) {
    case "number": return "Number";
    case "datetime": return "Datetime";
    case "boolean": return "Boolean";
    default: return "String";
  }
}

export function isDateTimeLocal(value: string): boolean {
  return DATETIME_LOCAL.test(value);
}

// Splits a datetime-local value into the date and time parts the datetime editor's two inputs show.
export function splitDateTimeLocal(value: string | null): { date: string; time: string } {
  if (value === null) return { date: "", time: "" };
  const [date = "", time = ""] = value.split("T");
  return { date, time };
}

// Joins the date and time the datetime editor reads back into a datetime-local value. An empty date is NULL; an empty
// time is midnight.
export function joinDateTimeLocal(date: string, time: string): string | null {
  if (date === "") return null;
  return `${date}T${time === "" ? "00:00" : time}`;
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

// The text Ctrl+C copies for a cell. A Datetime keeps its seconds here, so the copied value is the whole value, not the shorter display.
export function copyValueOf(type: string, value: string | null): string {
  if (value === null) return "";
  if (normalizedType(type) === "Datetime") {
    const local = isDateTimeLocal(value) ? value : toDateTimeLocal(value);
    if (isDateTimeLocal(local)) return `${local.replace("T", " ")}${local.length === 16 ? ":00" : ""}`;
  }
  return displayValue(type, value);
}

const DATETIME_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

// The edit value a pasted text becomes in a cell of this type, in the form the cell editor produces. Null is NULL, and
// undefined means the text is not valid for the type and the paste is ignored. Only the first line is used.
export function pasteValueOf(type: string, text: string): string | null | undefined {
  const line = (text.split(/\r?\n/)[0] ?? "");
  const value = line.trim();
  switch (normalizedType(type)) {
    case "Boolean": {
      if (value === "") return null;
      const lower = value.toLowerCase();
      return lower === "true" || lower === "false" ? lower : undefined;
    }
    case "Number":
      if (value === "") return null;
      return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value) ? value : undefined;
    case "Datetime": return pasteDateTime(value);
    default: return line;
  }
}

// Accepts yyyy-mm-dd with an optional hh:mm[:ss], separated by a space or T, and checks the date exists.
function pasteDateTime(value: string): string | undefined | null {
  if (value === "") return null;
  const match = DATETIME_TEXT.exec(value);
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const hour = match[4] ?? "00";
  const minute = match[5] ?? "00";
  const second = match[6];
  const date = new Date(year, month - 1, day, Number(hour), Number(minute), Number(second ?? 0));
  const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  if (!exists || Number(hour) > 23 || Number(minute) > 59 || Number(second ?? 0) > 59) return undefined;
  return `${match[1]}-${match[2]}-${match[3]}T${hour}:${minute}${second === undefined ? "" : `:${second}`}`;
}

export function alignOf(type: string): "start" | "end" | "center" {
  if (type === "Number") return "end";
  if (type === "Boolean") return "center";
  return "start";
}

// The data-type icon shown beside a field name in the sort and filter menus.
export function typeIconName(type: string): "type" | "type-number" | "type-boolean" | "type-datetime" {
  switch (normalizedType(type)) {
    case "Number": return "type-number";
    case "Boolean": return "type-boolean";
    case "Datetime": return "type-datetime";
    default: return "type";
  }
}

// `short` is the compact text shown in the operator dropdown; `label` is the full name used in descriptions and tooltips.
export type GridFilterOperator = { symbol: string; label: string; short: string; needsValue: boolean; types: readonly string[] };

const ALL = ["String", "Number", "Datetime", "Boolean"] as const;
const ORDERED = ["Number", "Datetime"] as const;
const TEXT = ["String"] as const;

// Menu order. A filter without an operator is "contains" on the server, so LIKE is the default for text.
// BETWEEN and IN take a comma-separated operand, for example "BETWEEN 10,20" or "IN 1,2,3".
export const GRID_FILTER_OPERATORS: readonly GridFilterOperator[] = [
  { symbol: "LIKE", label: "Contains", short: "Contains", needsValue: true, types: TEXT },
  { symbol: "NOT LIKE", label: "Does not contain", short: "Not contains", needsValue: true, types: TEXT },
  { symbol: "STARTS WITH", label: "Starts with", short: "Starts", needsValue: true, types: TEXT },
  { symbol: "ENDS WITH", label: "Ends with", short: "Ends", needsValue: true, types: TEXT },
  { symbol: "=", label: "Equals", short: "=", needsValue: true, types: ALL },
  { symbol: "<>", label: "Not equals", short: "<>", needsValue: true, types: ALL },
  { symbol: ">", label: "Greater than", short: ">", needsValue: true, types: ORDERED },
  { symbol: ">=", label: "Greater than or equal", short: ">=", needsValue: true, types: ORDERED },
  { symbol: "<", label: "Less than", short: "<", needsValue: true, types: ORDERED },
  { symbol: "<=", label: "Less than or equal", short: "<=", needsValue: true, types: ORDERED },
  { symbol: "BETWEEN", label: "Between", short: "Between", needsValue: true, types: ORDERED },
  { symbol: "NOT BETWEEN", label: "Not between", short: "Not between", needsValue: true, types: ORDERED },
  { symbol: "IN", label: "In list", short: "In", needsValue: true, types: ALL },
  { symbol: "NOT IN", label: "Not in list", short: "Not in", needsValue: true, types: ALL },
  { symbol: "IS NULL", label: "Is null", short: "Null", needsValue: false, types: ALL },
  { symbol: "IS NOT NULL", label: "Is not null", short: "Not null", needsValue: false, types: ALL },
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

// A value typed without an operator is Equals on non-text columns, so "true" on a Boolean column is sent as "= true".
// Text columns keep the Contains default, and an empty value stays empty.
export function withDefaultOperator(text: string, type: string): string {
  const value = text.trim();
  if (value === "" || normalizedType(type) === "String" || operatorAt(value.toUpperCase())) return value;
  return `= ${value}`;
}

export function parseColumnFilter(text: string): { operator: string; operand: string } {
  const value = text.trim();
  const operator = operatorAt(value.toUpperCase());
  if (!operator) return { operator: "LIKE", operand: value };
  return { operator: operator === "!=" ? "<>" : operator, operand: value.slice(operator.length).trim() };
}

// The list operators take comma-separated values. A value wrapped in "…" or <…> is one value and may contain commas.
const LIST_OPERATORS = new Set(["IN", "NOT IN", "BETWEEN", "NOT BETWEEN"]);

// Splits a list operand the way the server's ColumnFilter does: an unwrapped value is trimmed and an empty one is dropped.
export function splitFilterValues(operand: string): string[] {
  const values: string[] = [];
  let index = 0;
  while (index < operand.length) {
    while (index < operand.length && /\s/.test(operand[index]!)) index += 1;
    if (index >= operand.length) break;
    const first = operand[index];
    if (first === '"' || first === "<") {
      const close = first === '"' ? '"' : ">";
      const end = operand.indexOf(close, index + 1);
      if (end < 0) throw new Error("Unterminated quoted filter value.");
      values.push(operand.slice(index + 1, end));
      index = end + 1;
      while (index < operand.length && /\s/.test(operand[index]!)) index += 1;
      if (index < operand.length && operand[index] !== ",") throw new Error("A quoted filter value must be followed by a comma or the end of the list.");
    } else {
      const end = operand.indexOf(",", index);
      const stop = end < 0 ? operand.length : end;
      const value = operand.slice(index, stop).trim();
      if (value !== "") values.push(value);
      index = stop;
    }
    index += 1;
  }
  return values;
}

// Wraps a value only when it would not read back as itself: a comma, surrounding spaces, or a leading quote or angle bracket.
// A value that contains a double quote is wrapped in angle brackets instead.
export function formatFilterValue(value: string): string {
  const needsWrap = /[,]/.test(value) || value !== value.trim() || /^["<]/.test(value);
  if (!needsWrap) return value;
  return value.includes('"') ? `<${value}>` : `"${value}"`;
}

// The filter text sent to the server, or "" when the filter is empty and should be removed.
// A list operand is re-encoded value by value, so typed text and generated text give the same filter.
export function formatColumnFilter(operator: string, operand: string): string {
  const definition = GRID_FILTER_OPERATORS.find((candidate) => candidate.symbol === operator);
  if (definition && !definition.needsValue) return operator;
  if (LIST_OPERATORS.has(operator)) {
    const values = splitFilterValues(operand);
    return values.length === 0 ? "" : `${operator} ${values.map(formatFilterValue).join(",")}`;
  }
  const value = operand.trim();
  return value === "" ? "" : `${operator} ${value}`;
}

export function describeColumnFilter(text: string): string {
  const { operator, operand } = parseColumnFilter(text);
  const label = GRID_FILTER_OPERATORS.find((candidate) => candidate.symbol === operator)?.label ?? operator;
  return operand ? `${label} ${operand}` : label;
}

// The filter text for the selected cells of one column (Alt+F). NULL cells are skipped; a column whose selected cells
// are all NULL becomes IS NULL. One value gives "=", several give "IN" with each value encoded. Null means no filter.
export function filterTextForCells(values: (string | null)[]): string | null {
  if (values.length === 0) return null;
  const present = [...new Set(values.filter((value): value is string => value !== null))];
  if (present.length === 0) return "IS NULL";
  if (present.length === 1) return `= ${present[0]}`;
  return `IN ${present.map(formatFilterValue).join(",")}`;
}
