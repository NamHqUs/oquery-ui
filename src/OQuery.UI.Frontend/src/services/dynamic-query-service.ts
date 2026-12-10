import { apiUrls } from "../const/api-urls";
import { ApiHttpError, requestJson, requestText } from "./api-client";

// Query execution and OQuery/SQL conversion. Redux thunks only store the results of these calls.

function jsonBody(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function textBody(text: string): RequestInit {
  return { method: "POST", headers: { "Content-Type": "text/plain" }, body: text };
}

function withScope(url: string, projectId: string, domainId: string, page?: number, pageSize?: number, columnFilters?: Record<string, string>, sorts?: GridSort[]) {
  const query = new URLSearchParams({ projectId, domainId });
  if (page !== undefined) query.set("page", String(page));
  if (pageSize !== undefined) query.set("pageSize", String(pageSize));
  if (columnFilters && Object.keys(columnFilters).length > 0) query.set("columnFilters", JSON.stringify(columnFilters));
  if (sorts && sorts.length > 0) query.set("sorts", JSON.stringify(sorts.map(({ column, descending }) => ({ column, descending }))));
  return `${url}?${query.toString()}`;
}

export function executeDefinition(definition: object, projectId: string, domainId: string) {
  return requestJson(withScope(apiUrls.dynamicQuery.execute, projectId, domainId), jsonBody(definition));
}

/** Raised when an update needs confirmation (no Where, or a collection relation) and the user has not confirmed it yet. */
export class ConfirmationRequiredError extends Error {
  constructor(readonly reasons: string[], message: string) {
    super(message);
    this.name = "ConfirmationRequiredError";
  }
}

/** One grid sort key. Keys apply in array order, so the first key is the primary sort. */
export type GridSort = { column: string; descending: boolean };

/** A QueryStatement as the server serializes it. The grid edits a copy of this model and posts it back. */
export type QueryStatementJson = {
  entity: string;
  projections?: unknown[] | null;
  filter?: unknown;
  sorts?: unknown[] | null;
  take?: number | null;
  skip?: number | null;
  joins?: unknown[] | null;
  contexts?: Record<string, unknown> | null;
  [key: string]: unknown;
};

export type UpdateStatementJson = Record<string, unknown>;

export type TableDataJson = {
  name: string;
  columns: string[];
  rows: (string | null)[][];
  totalRecords: number;
  page?: number | null;
  pageSize?: number | null;
  keyColumns?: string[];
  columnTypes?: string[];
};

export type OQueryDeleteSelectionJson = {
  entity: string;
  keyRows: Record<string, string | null>[];
  cascade: boolean;
  confirm: boolean;
};

/** Result of running OQuery text. A query returns the statement the grid binds to and its data; an Update returns the parsed update to post; a Delete returns the rows it selects, which the playground previews and deletes through the grid; an Insert is executed and returns the generated keys of its rows. */
export type OQueryRunResponse =
  | { kind: "query"; statement: QueryStatementJson; data: TableDataJson }
  | { kind: "update"; update: UpdateStatementJson }
  | { kind: "delete"; statement: QueryStatementJson; data: TableDataJson; delete: OQueryDeleteSelectionJson }
  | { kind: "insert"; insert: { ids: Record<string, unknown>[] } };


export type RunOptions = { context?: string; page?: number; pageSize?: number; signal?: AbortSignal };

/** Parses OQuery text on the server. The client decides whether to requery a statement or post an update. */
export function runOQueryText(text: string, projectId: string, domainId: string, options: RunOptions = {}): Promise<OQueryRunResponse> {
  const query = new URLSearchParams({ projectId, domainId });
  if (options.context) query.set("context", options.context);
  if (options.page !== undefined) query.set("page", String(options.page));
  if (options.pageSize !== undefined) query.set("pageSize", String(options.pageSize));
  return requestJson<OQueryRunResponse>(`${apiUrls.dynamicQuery.run}?${query.toString()}`, { ...textBody(text), signal: options.signal });
}

/** Raw SQL result for SQL mode. It is deliberately separate from TableDataJson: no lookups, filters, sorts, or paging. */
export type SqlQueryResultJson = {
  columns: string[];
  rows: (string | null)[][];
  truncated: boolean;
  rowLimit: number;
  recordsAffected: number;
};

/** Runs one raw SQL statement against the current database. The server reads at most `rowLimit` rows. */
export function runSqlText(sql: string, signal?: AbortSignal): Promise<SqlQueryResultJson> {
  return requestJson<SqlQueryResultJson>(apiUrls.dynamicQuery.sqlRun, { ...textBody(sql), signal });
}

/** Posts the grid's statement and returns the requested page of rows. */
export function requeryStatement(statement: QueryStatementJson, projectId: string, domainId: string, page: number, pageSize: number, signal?: AbortSignal): Promise<TableDataJson> {
  const query = new URLSearchParams({ projectId, domainId, page: String(page), pageSize: String(pageSize) });
  return requestJson<TableDataJson>(`${apiUrls.dynamicQuery.execute}?${query.toString()}`, { ...jsonBody(statement), signal });
}

/** Posts a parsed Update and returns the affected row count. Throws ConfirmationRequiredError when the server needs confirmation. */
export async function executeUpdateStatement(update: UpdateStatementJson, projectId: string, domainId: string, confirmMultipleRows = false): Promise<number> {
  const query = new URLSearchParams({ projectId, domainId, confirmMultipleRows: String(confirmMultipleRows) });
  try {
    const response = await requestJson<{ affectedRows: number }>(`${apiUrls.dynamicQuery.update}?${query.toString()}`, jsonBody(update));
    return response.affectedRows;
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 409) {
      const body = JSON.parse(error.body) as { code?: string; reasons?: string[]; message?: string };
      if (body.code === "confirmation_required" && Array.isArray(body.reasons))
        throw new ConfirmationRequiredError(body.reasons, body.message ?? "This update needs confirmation.");
    }
    throw error;
  }
}

export function definitionToSql(definition: object, projectId: string, domainId: string): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toString, projectId, domainId), jsonBody(definition));
}

export function queryToCsv(statement: QueryStatementJson, projectId: string, domainId: string): Promise<string> {
  const query = new URLSearchParams({ projectId, domainId });
  return requestText(`${apiUrls.dynamicQuery.csv}?${query.toString()}`, { ...jsonBody({ ...statement, take: null, skip: null }) });
}

export function oqueryTextToSql(text: string, projectId: string, domainId: string, columnFilters?: Record<string, string>, sorts?: GridSort[]): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringText, projectId, domainId, undefined, undefined, columnFilters, sorts), textBody(text));
}

export function oqueryContextToSql(text: string, context: string, projectId: string, domainId: string, columnFilters?: Record<string, string>, sorts?: GridSort[]): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringContextText(context), projectId, domainId, undefined, undefined, columnFilters, sorts), textBody(text));
}

export function definitionToOQuery(definition: object): Promise<string> {
  return requestText(apiUrls.dynamicQuery.toOQuery, jsonBody(definition));
}

export function parseOQuery(text: string) {
  return requestJson(apiUrls.dynamicQuery.fromOQuery, jsonBody({ text }));
}

export type QueryResult = {
  name: string;
  columns: string[];
  // A null cell is a database NULL; an empty string is an empty value.
  rows: (string | null)[][];
  totalRecords: number;
  page?: number | null;
  pageSize?: number | null;
  keyColumns?: string[];
  // One data type name per column (String, Number, Boolean, Datetime), used to pick the cell editor.
  columnTypes?: string[];
};

/** Runs OQuery text that must be a query and returns its result rows. Update text is rejected here; the playground posts it to /update. */
export async function requestQueryResultFromText(text: string, projectId: string, domainId: string, options: RunOptions = {}): Promise<QueryResult> {
  const response = await runOQueryText(text, projectId, domainId, options);
  if (response.kind !== "query") throw new Error("This OQuery text is an update, not a query.");
  return toQueryResult(response.data);
}

/** Runs one OQuery context and returns its result rows. */
export function requestContextResultFromText(text: string, context: string, projectId: string, domainId: string): Promise<QueryResult> {
  return requestQueryResultFromText(text, projectId, domainId, { context });
}

export function toQueryResult(payload: TableDataJson): QueryResult {
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || payload.rows.some((row: unknown) => !isCellRow(row)) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number" || !Number.isFinite(payload.totalRecords) || payload.totalRecords < -1) {
    throw new Error("Query API must return a name, column names, an array of string rows, and a valid total record count.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
    page: payload.page,
    pageSize: payload.pageSize,
    keyColumns: payload.keyColumns,
    columnTypes: payload.columnTypes,
  };
}

function isCellRow(row: unknown): row is (string | null)[] {
  return Array.isArray(row) && row.every((value) => value === null || typeof value === "string");
}

/** Returns the engine-generated SQL for OQuery text. */
export function requestSqlStatementFromText(text: string, projectId: string, domainId: string): Promise<string> {
  return oqueryTextToSql(text, projectId, domainId);
}
