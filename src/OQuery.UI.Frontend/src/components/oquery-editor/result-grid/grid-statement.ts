import * as dynamicQueryService from "../../../services/dynamic-query-service";
import type { GridSort, QueryResult, QueryStatementJson } from "../../../services/dynamic-query-service";
import { parseColumnFilter } from "./grid-format";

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
const SORT_ASCENDING = 0;
const SORT_DESCENDING = 1;

/** The grid's own view of a result: column filter text, sort keys, and the page being shown. */
export type GridView = { filters: Record<string, string>; sorts: GridSort[]; page: number; pageSize: number };

type ConditionJson = Record<string, unknown>;

function statementCondition(column: string, operation: number, right: unknown): ConditionJson {
  return { logicalOperator: null, left: { kind: "field", field: column }, operation, right, parameterized: true };
}

function valueOperand(value: string): ConditionJson {
  return { kind: "value", value };
}

function listOperand(values: string[]): ConditionJson {
  return { kind: "group", fields: values.map(valueOperand) };
}

/** One column filter as a condition. Throws when a BETWEEN has not exactly two values. */
export function conditionForColumnFilter(column: string, text: string): ConditionJson | null {
  const { operator, operand } = parseColumnFilter(text);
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
      const values = operand.split(",").map((value) => value.trim());
      if (values.length !== 2 || values.some((value) => value === ""))
        throw new Error(`Filter [${column}] BETWEEN needs two values separated by a comma.`);
      return statementCondition(column, BINARY_OPERATOR[operator], listOperand(values));
    }
    case "IN":
    case "NOT IN": {
      const values = operand.split(",").map((value) => value.trim()).filter((value) => value !== "");
      if (values.length === 0) throw new Error(`Filter [${column}] ${operator} needs at least one value.`);
      return statementCondition(column, BINARY_OPERATOR[operator], listOperand(values));
    }
    default:
      return statementCondition(column, BINARY_OPERATOR[operator], valueOperand(operand));
  }
}

/**
 * Returns a copy of the base statement with the grid view applied: column filters are AND-ed with the statement's
 * own Filter, sort keys replace its Sorts when the user has sorted, and Take/Skip select the page. The base is not changed.
 */
export function applyGridView(base: QueryStatementJson, view: GridView): QueryStatementJson {
  const conditions = Object.entries(view.filters)
    .map(([column, text]) => conditionForColumnFilter(column, text))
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

/**
 * Returns one page of rows for OQuery text (such as a lookup's `Entity: *`) with the grid view applied to its statement.
 * The text is parsed on the server, not executed, so the rows come from a single query.
 */
export async function requestGridPage(text: string, projectId: string, domainId: string, view: GridView, signal?: AbortSignal): Promise<QueryResult> {
  const statement = await dynamicQueryService.parseOQuery(text) as QueryStatementJson;
  const data = await dynamicQueryService.requeryStatement(applyGridView(statement, view), projectId, domainId, view.page, view.pageSize, signal);
  return dynamicQueryService.toQueryResult(data);
}
