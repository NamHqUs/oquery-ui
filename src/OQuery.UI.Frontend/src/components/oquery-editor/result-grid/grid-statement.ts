import * as dynamicQueryService from "../../../services/dynamic-query-service";
import type { GridSort, QueryResult, QueryStatementJson } from "../../../services/dynamic-query-service";
import { normalizedType, parseColumnFilter, splitFilterValues } from "./grid-format";
import { dateRangeOf, datePartsOf, parseDatePattern, type DatePart, type DatePattern, type DateRange } from "./datetime-filter";

// Integer values of OQuery's BinaryOperator enum, as the server reads them from JSON.
const BINARY_OPERATOR: Record<string, number> = {
  "=": 0,
  "<>": 1,
  LIKE: 2,
  "NOT LIKE": 3,
  ">": 4,
  "<": 5,
  ">=": 6,
  "<=": 7,
  BETWEEN: 8,
  "NOT BETWEEN": 9,
  IN: 10,
  "NOT IN": 11,
  "IS NULL": 12,
  "IS NOT NULL": 13,
  "STARTS WITH": 2,
  "ENDS WITH": 2,
};

const LOGICAL_AND = 0;
const LOGICAL_OR = 1;
const SORT_ASCENDING = 0;

const SORT_DESCENDING = 1;

/**
 * The grid's own view of a result: column filter text, sort keys, the page being shown, and the OQuery type of each
 * column. The type decides how a filter value is read, for example "2025-11" on a Datetime column is a month.
 */
export type GridView = { filters: Record<string, string>; sorts: GridSort[]; page: number; pageSize: number; columnTypes?: Record<string, string> };

type ConditionJson = Record<string, unknown>;

/** The column types of a result, keyed by column name. */
export function columnTypesOf(result: { columns: string[]; columnTypes?: string[] } | null | undefined): Record<string, string> {
  if (!result) return {};
  return Object.fromEntries(result.columns.map((column, index) => [column, result.columnTypes?.[index] ?? "String"]));
}

function statementCondition(column: string, operation: number, right: unknown): ConditionJson {
  return { logicalOperator: null, left: { kind: "field", field: column }, operation, right, parameterized: true };
}

function comparison(left: ConditionJson, operator: string, right: unknown): ConditionJson {
  return { logicalOperator: null, left, operation: BINARY_OPERATOR[operator], right, parameterized: true };
}

function group(logicalOperation: number, filters: ConditionJson[]): ConditionJson {
  return { logicalOperation, filters };
}

function partField(column: string, part: DatePart): ConditionJson {
  return { kind: "function", function: part.fn, arguments: [{ kind: "field", field: column }] };
}

/** A datetime value as conditions: a range compares the column with its start and end, a wildcard pattern its date parts. */
function rangeCondition(column: string, operator: string, range: DateRange): ConditionJson {
  const left = { kind: "field", field: column };
  switch (operator) {
    case "=": return group(LOGICAL_AND, [comparison(left, ">=", valueOperand(range.start)), comparison(left, "<", valueOperand(range.end))]);
    case "<>": return group(LOGICAL_OR, [comparison(left, "<", valueOperand(range.start)), comparison(left, ">=", valueOperand(range.end))]);
    case ">": return comparison(left, ">=", valueOperand(range.end));
    case ">=": return comparison(left, ">=", valueOperand(range.start));
    case "<": return comparison(left, "<", valueOperand(range.start));
    default: return comparison(left, "<", valueOperand(range.end));
  }
}

function partsCondition(column: string, operator: string, parts: DatePart[]): ConditionJson {
  const each = parts.map((part) => comparison(partField(column, part), operator === "<>" ? "<>" : "=", { kind: "value", value: part.value }));
  return operator === "<>" ? group(LOGICAL_OR, each) : group(LOGICAL_AND, each);
}

const DATETIME_OPERATORS = new Set(["=", "<>", ">", ">=", "<", "<=", "BETWEEN", "NOT BETWEEN"]);

/**
 * The condition for a Datetime column filter, or undefined when the value is not a datetime pattern and the column is
 * filtered as text. Throws for an invalid pattern and for a comparison that needs a range, such as "> *-12".
 */
function datetimeCondition(column: string, operator: string, operand: string): ConditionJson | undefined {
  if (!DATETIME_OPERATORS.has(operator) || operand === "") return undefined;

  if (operator === "BETWEEN" || operator === "NOT BETWEEN") {
    const values = splitFilterValues(operand);
    if (values.length !== 2) return undefined;
    const [low, high] = values.map((value) => parseDatePattern(value));
    if (!low || !high) return undefined;
    const lowRange = contiguousRange(column, operator, low);
    const highRange = contiguousRange(column, operator, high);
    const left = { kind: "field", field: column };
    return operator === "BETWEEN"
      ? group(LOGICAL_AND, [comparison(left, ">=", valueOperand(lowRange.start)), comparison(left, "<", valueOperand(highRange.end))])
      : group(LOGICAL_OR, [comparison(left, "<", valueOperand(lowRange.start)), comparison(left, ">=", valueOperand(highRange.end))]);
  }

  const pattern = parseDatePattern(operand);
  if (!pattern) return undefined;
  const range = dateRangeOf(pattern);
  if (range) return rangeCondition(column, operator, range);
  if (operator === "=" || operator === "<>") return partsCondition(column, operator, datePartsOf(pattern));
  throw new Error(`Filter [${column}] ${operator} needs a full date such as 2025-11, not a value with * before it.`);
}

function contiguousRange(column: string, operator: string, pattern: DatePattern): DateRange {
  const range = dateRangeOf(pattern);
  if (!range) throw new Error(`Filter [${column}] ${operator} needs full dates such as 2025-11, not a value with * before it.`);
  return range;
}

function valueOperand(value: string): ConditionJson {
  return { kind: "value", value };
}

function listOperand(values: string[]): ConditionJson {
  return { kind: "group", fields: values.map(valueOperand) };
}

/** One column filter as a condition. Throws when a BETWEEN has not exactly two values. */
export function conditionForColumnFilter(column: string, text: string, type = "String"): ConditionJson | null {
  const { operator, operand } = parseColumnFilter(text);
  if (normalizedType(type) === "Datetime") {
    const condition = datetimeCondition(column, operator, operand);
    if (condition) return condition;
  }
  if (operator === "IS NULL" || operator === "IS NOT NULL")
    return statementCondition(column, BINARY_OPERATOR[operator], null);
  if (operand === "") return null;

  switch (operator) {
    case "LIKE":
      return statementCondition(column, BINARY_OPERATOR.LIKE, valueOperand(`%${operand}%`));
    case "NOT LIKE":
      return statementCondition(column, BINARY_OPERATOR["NOT LIKE"], valueOperand(`%${operand}%`));
    case "STARTS WITH":
      return statementCondition(column, BINARY_OPERATOR.LIKE, valueOperand(`${operand}%`));
    case "ENDS WITH":
      return statementCondition(column, BINARY_OPERATOR.LIKE, valueOperand(`%${operand}`));
    case "BETWEEN":
    case "NOT BETWEEN": {
      const values = splitFilterValues(operand);
      if (values.length !== 2)
        throw new Error(`Filter [${column}] BETWEEN needs two values separated by a comma.`);
      return statementCondition(column, BINARY_OPERATOR[operator], listOperand(values));
    }
    case "IN":
    case "NOT IN": {
      const values = splitFilterValues(operand);
      if (values.length === 0) throw new Error(`Filter [${column}] ${operator} needs at least one value.`);
      return statementCondition(column, BINARY_OPERATOR[operator], listOperand(values));
    }
    default:
      return statementCondition(column, BINARY_OPERATOR[operator], valueOperand(operand));
  }
}

const COLLECTION_COUNT_COLUMN = /^Count\(([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\)$/;

// The grid names a collection count by its projection text, Count(Members.Members). A filter must use the expression form the statement itself uses, Members.Members.Count().
export function filterFieldOf(column: string): string {
  const match = COLLECTION_COUNT_COLUMN.exec(column);
  return match ? `${match[1]}.Count()` : column;
}

/**
 * Returns a copy of the base statement with the grid view applied: column filters are AND-ed with the statement's
 * own Filter, sort keys replace its Sorts when the user has sorted, and Take/Skip select the page. The base is not changed.
 */
export function applyGridView(base: QueryStatementJson, view: GridView): QueryStatementJson {
  const conditions = Object.entries(view.filters)
    .map(([column, text]) => conditionForColumnFilter(filterFieldOf(column), text, view.columnTypes?.[column]))
    .filter((condition): condition is ConditionJson => condition !== null);

  const gridFilter = conditions.length > 0 ? { logicalOperation: LOGICAL_AND, filters: conditions } : null;
  const filter = gridFilter === null
    ? base.filter ?? null
    : base.filter ? { logicalOperation: LOGICAL_AND, filters: [base.filter, gridFilter] } : gridFilter;

  const sorts = view.sorts.length > 0
    ? view.sorts.map((sort) => ({
      field: { kind: "field", field: sort.column },
      direction: sort.descending ? SORT_DESCENDING : SORT_ASCENDING,
    }))
    : base.sorts ?? null;

  return { ...base, filter, sorts, take: view.pageSize, skip: (view.page - 1) * view.pageSize };
}

/**
 * Returns the statement the SQL view shows: the grid view applied without paging, so the SQL matches what the grid
 * filters and sorts select.
 */
export function statementForSql(base: QueryStatementJson, view: Omit<GridView, "page" | "pageSize">): QueryStatementJson {
  return { ...applyGridView(base, { ...view, page: 1, pageSize: 1 }), take: null, skip: null };
}

/** The view with only the filters and sorts whose column the statement still shows. A column that a change removed leaves the view. */
export function viewOnColumns(view: GridView, statement: QueryStatementJson): GridView {
  const shown = new Set(projectionsOf(statement).map(projectionColumn));
  return {
    ...view,
    filters: Object.fromEntries(Object.entries(view.filters).filter(([column]) => shown.has(column))),
    sorts: view.sorts.filter((sort) => shown.has(sort.column)),
  };
}

type ProjectionJson = { field?: { kind?: string; field?: string; function?: string; arguments?: unknown[] } | null; alias?: string | null; [key: string]: unknown };

// The server reads "projection" before "projections", and the statement it returns carries "projection". The list is read and written under the key the statement has.
function projectionKey(statement: QueryStatementJson): "projection" | "projections" {
  return "projection" in statement ? "projection" : "projections";
}

export function projectionsOf(statement: QueryStatementJson): unknown[] {
  const list = statement[projectionKey(statement)];
  return Array.isArray(list) ? list : [];
}

function withProjections(statement: QueryStatementJson, projections: unknown[]): QueryStatementJson {
  return { ...statement, [projectionKey(statement)]: projections };
}

// The column a projection shows in the grid: its alias, the path of a field projection, or the Members.Count() name of a collection count.
export function projectionColumn(projection: unknown): string | undefined {
  const item = projection as ProjectionJson;
  if (item.alias) return item.alias;
  const field = item.field;
  if (field?.kind === "field") return field.field;
  if (field?.kind === "function" && field.function === "Count" && field.arguments?.length === 1) {
    const [argument] = field.arguments as [{ kind?: string; field?: string }];
    if (argument.kind === "field" && typeof argument.field === "string") return `${argument.field}.Count()`;
  }
  return undefined;
}

// The dotted prefixes of every field and function name inside a projection, so `Round(Employees.PerformanceReviews.AvgIf(Rating, ...), 2)` gives
// Employees and Employees.PerformanceReviews. The caller keeps the ones that are collections.
export function relationPrefixesOf(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) relationPrefixesOf(item, out);
    return out;
  }
  const item = node as { kind?: unknown; field?: unknown; function?: unknown };
  const name = item.kind === "field" && typeof item.field === "string"
    ? item.field
    : item.kind === "function" && typeof item.function === "string" ? item.function : undefined;
  if (name !== undefined) {
    const parts = name.split(".");
    for (let count = 1; count < parts.length; count += 1) out.push(parts.slice(0, count).join("."));
  }
  for (const value of Object.values(node)) relationPrefixesOf(value, out);
  return out;
}

// The key a projection matches a grid column by, so a count shown as Count(Orders) and as Orders.Count() are the same column.
function columnKeyOf(projection: unknown): string | undefined {
  const column = projectionColumn(projection);
  return column === undefined ? undefined : filterFieldOf(column);
}

// The columns a statement returns, read from its projections without running it. Undefined when a projection is a wildcard or has
// no name the grid can show, because the server expands or names those only when it runs.
export function predictedColumnsOf(statement: QueryStatementJson): string[] | undefined {
  const projections = projectionsOf(statement);
  if (projections.length === 0) return undefined;
  const columns = projections.map((projection) => (wildcardPrefix(projection) === undefined ? projectionColumn(projection) : undefined));
  return columns.every((column): column is string => column !== undefined) ? columns : undefined;
}

function fieldProjection(column: string): { field: { kind: string; field: string } } {
  return { field: { kind: "field", field: column } };
}

// The prefix of the columns a wildcard projection stands for: "" for "*" (the root fields) or "Path." for "Path.*". Undefined for any other projection.
function wildcardPrefix(projection: unknown): string | undefined {
  const field = (projection as ProjectionJson).field;
  if (field?.kind !== "field" || typeof field.field !== "string") return undefined;
  if (field.field === "*") return "";
  return field.field.endsWith(".*") ? field.field.slice(0, -1) : undefined;
}

/**
 * A copy of the statement whose projections list the given columns. A statement with no projection list shows every field,
 * so it is listed before an edit. A wildcard projection is replaced in place by the grid columns it shows (direct fields of
 * its entity that no other projection lists), so a column such as JobTitle from `Sellers: *, Orders.Id` can be removed.
 */
export function withExplicitProjections(base: QueryStatementJson, columns: string[]): QueryStatementJson {
  const projections = projectionsOf(base);
  if (projections.length === 0) return withProjections(base, columns.map(fieldProjection));
  if (!projections.some((projection) => wildcardPrefix(projection) !== undefined)) return base;

  const listed = new Set(projections.map(projectionColumn));
  const claimed = new Set<string>();
  const fieldsOf = (prefix: string) => columns.filter((column) => {
    if (listed.has(column) || claimed.has(column) || !column.startsWith(prefix) || column.slice(prefix.length).includes(".")) return false;
    claimed.add(column);
    return true;
  });
  const expanded = projections.flatMap((projection) => {
    const prefix = wildcardPrefix(projection);
    return prefix === undefined ? [projection] : fieldsOf(prefix).map(fieldProjection);
  });
  return withProjections(base, expanded);
}

/**
 * A copy of the statement with its projections in the grid's column order. `currentColumns` are the grid's columns as shown now, in
 * projection order, so a column is matched by its position. That also covers a function projection, which has no name of its own.
 * Without them, columns are matched by name. A function projection with no alias gets its shown name as its alias, because the
 * server names such a projection differently when the statement is run again (Orders.Count() comes back as Count(Orders)).
 * Null when a column has no projection.
 */
export function reorderStatementProjections(base: QueryStatementJson, columns: string[], currentColumns: string[] = []): QueryStatementJson | null {
  const projections = projectionsOf(base);
  const byPosition = currentColumns.length === projections.length;
  const pinned = byPosition ? projections.map((projection, index) => withShownName(projection, currentColumns[index]!)) : projections;
  const indexOf = (column: string): number => byPosition
    ? currentColumns.indexOf(column)
    : projections.findIndex((projection) => columnKeyOf(projection) === filterFieldOf(column));
  const picked = new Set<number>();
  const ordered: unknown[] = [];
  for (const column of columns) {
    const index = indexOf(column);
    if (index < 0) return null;
    picked.add(index);
    ordered.push(pinned[index]);
  }
  const rest = pinned.filter((_, index) => !picked.has(index));
  return withProjections(base, [...ordered, ...rest]);
}

// A function projection without an alias, given the name the grid shows it under. Other projections are returned unchanged.
function withShownName(projection: unknown, column: string): unknown {
  const item = projection as ProjectionJson;
  if (item.alias || item.field?.kind !== "function") return projection;
  return { ...item, alias: column };
}

/** The column a projection's source shows without its alias: the field path, or the Members.Count() name. Undefined when no projection shows the column. */
export function sourceColumnOf(statement: QueryStatementJson, column: string): string | undefined {
  const projection = projectionsOf(statement).find((item) => columnKeyOf(item) === filterFieldOf(column));
  return projection === undefined ? undefined : projectionColumn({ ...(projection as ProjectionJson), alias: null });
}

/** A copy of the statement where the projection that shows `column` is named `alias`. An alias equal to its source is dropped. Null when no projection shows it. */
export function aliasStatementProjection(base: QueryStatementJson, column: string, alias: string): QueryStatementJson | null {
  const projections = [...projectionsOf(base)];
  const index = projections.findIndex((item) => columnKeyOf(item) === filterFieldOf(column));
  if (index < 0) return null;
  const item = projections[index] as ProjectionJson;
  const source = projectionColumn({ ...item, alias: null });
  projections[index] = { ...item, alias: alias === source ? null : alias };
  return withProjections(base, projections);
}

/** The view with its filters and sorts moved to the new names of renamed columns. */
export function renameViewColumns(view: GridView, renames: Record<string, string>): GridView {
  const renamed = (column: string) => renames[column] ?? column;
  return {
    ...view,
    filters: Object.fromEntries(Object.entries(view.filters).map(([column, text]) => [renamed(column), text])),
    sorts: view.sorts.map((sort) => ({ ...sort, column: renamed(sort.column) })),
    ...(view.columnTypes ? { columnTypes: Object.fromEntries(Object.entries(view.columnTypes).map(([column, type]) => [renamed(column), type])) } : {}),
  };
}

/** A copy of the statement without the projection that shows the column. Null when no projection shows it, or it is the last one. */
export function removeStatementProjection(base: QueryStatementJson, column: string): QueryStatementJson | null {
  const projections = projectionsOf(base);
  const kept = projections.filter((projection) => columnKeyOf(projection) !== filterFieldOf(column));
  return kept.length === projections.length || kept.length === 0 ? null : withProjections(base, kept);
}

/**
 * A copy of the statement with each expression added as a field projection right after the anchor column, or at the end
 * when that column is absent (a wildcard). A dotted anchor (Orders.Id, School.Name) keeps its path together, so the fields go
 * after the last projection of that path. Null when the statement has no explicit projections to extend.
 */
export function attachStatementProjections(base: QueryStatementJson, fkColumn: string, expressions: string[]): QueryStatementJson | null {
  const projections = [...projectionsOf(base)];
  if (projections.length === 0) return null;
  const added = expressions.map((expression) => ({ field: { kind: "field", field: expression } }));
  projections.splice(attachIndex(projections, fkColumn), 0, ...added);
  return withProjections(base, projections);
}

function attachIndex(projections: unknown[], anchorColumn: string): number {
  const anchor = projections.findIndex((projection) => projectionColumn(projection) === anchorColumn);
  const dot = anchorColumn.lastIndexOf(".");
  if (dot > 0) {
    const prefix = anchorColumn.slice(0, dot + 1).toLowerCase();
    let last = -1;
    projections.forEach((projection, index) => {
      if (projectionColumn(projection)?.toLowerCase().startsWith(prefix)) last = index;
    });
    if (last >= 0) return last + 1;
  }
  return anchor < 0 ? projections.length : anchor + 1;
}

type FunctionNode = { kind: "function"; function: string; arguments: unknown[] };

function isFunctionNode(node: unknown): node is FunctionNode {
  return typeof node === "object" && node !== null && (node as { kind?: unknown }).kind === "function" && Array.isArray((node as { arguments?: unknown }).arguments);
}

/**
 * The statement with each collection count in a projection written as the dotted call the server reads back. The server's parse
 * writes Members.Count() as Count(Members), which a collection function such as Members.Sum(...) or an expression such as
 * `... + Members.Count()` cannot resolve, and a re-run renames the column. Every projection is written in the dotted form, so the
 * statement the grid posts back has one spelling for a count.
 */
export function readableStatement(statement: QueryStatementJson, isCollection: (path: string) => boolean): QueryStatementJson {
  const dottedCount = (node: unknown): FunctionNode | undefined => {
    if (!isFunctionNode(node) || node.function !== "Count" || node.arguments.length !== 1) return undefined;
    const [argument] = node.arguments as [{ kind?: string; field?: string }];
    if (argument.kind !== "field" || typeof argument.field !== "string" || !isCollection(argument.field)) return undefined;
    return { kind: "function", function: `${argument.field}.Count`, arguments: [] };
  };
  const readable = (node: unknown): unknown => {
    const count = dottedCount(node);
    if (count) return count;
    if (Array.isArray(node)) return node.map(readable);
    if (typeof node !== "object" || node === null) return node;
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, readable(value)]));
  };
  const projections = projectionsOf(statement).map((projection) => {
    const item = projection as ProjectionJson;
    return { ...item, field: readable(item.field) };
  });
  return withProjections(statement, projections);
}

/**
 * Returns one page of rows for OQuery text (such as a lookup's `Entity: *`) with the grid view applied to its statement.
 * The text is parsed on the server, not executed, so the rows come from a single query.
 */
export async function requestGridPage(text: string, projectId: string, domainId: string, view: GridView, signal?: AbortSignal): Promise<QueryResult> {
  const statement = await dynamicQueryService.parseOQuery(text) as QueryStatementJson;
  const data = await dynamicQueryService.requeryStatement(applyGridView(statement, view), projectId, domainId, view.page, view.pageSize, signal);
  return dynamicQueryService.toQueryResult(data);
}
